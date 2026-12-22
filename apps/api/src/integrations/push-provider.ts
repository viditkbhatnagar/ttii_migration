import { readFile } from 'node:fs/promises';

import { JWT } from 'google-auth-library';

/**
 * Push notifications to the TTII mobile apps (Android + iOS).
 *
 * Firebase Cloud Messaging (FCM, HTTP v1 API) only DELIVERS the notification:
 * the device tokens live in our own database (`users.notification_token`) and
 * nothing is stored in Firebase. Android phones can only receive push through
 * FCM; for iPhones, FCM hands the message to Apple (APNs) with the APNs key
 * uploaded to the Firebase project ("TTII App", project id `ttii-app`).
 *
 * The service-account key for that project is a secret: it lives on the
 * server OUTSIDE git (this repo is public) and is pointed to by
 * FCM_SERVICE_ACCOUNT_FILE.
 */

export interface PushMessage {
  title: string;
  body: string;
  /** Extra data delivered with the notification. FCM only accepts string values. */
  data?: Record<string, string>;
}

export interface PushSendResult {
  token: string;
  ok: boolean;
  /**
   * FCM says this token will never work again for this Firebase project: the
   * app was uninstalled, the token was replaced, or the token was issued by a
   * different Firebase project (e.g. the old one the previous vendor set up).
   * Such tokens should be cleared so we stop sending to them.
   */
  invalidToken: boolean;
  error?: string;
}

export interface PushProvider {
  readonly name: string;
  /** False when push is switched off on this server (PUSH_PROVIDER=noop). */
  readonly enabled: boolean;
  send(tokens: readonly string[], message: PushMessage): Promise<PushSendResult[]>;
}

export class NoopPushProvider implements PushProvider {
  readonly name = 'noop-push';
  readonly enabled = false;

  send(tokens: readonly string[], message: PushMessage): Promise<PushSendResult[]> {
    void message;
    return Promise.resolve(
      tokens.map((token) => ({
        token,
        ok: false,
        invalidToken: false,
        error: 'Push notifications are switched off on this server.',
      })),
    );
  }
}

/** The part of google-auth-library's JWT client used here (lets tests fake it). */
export interface AccessTokenSource {
  getAccessToken(): Promise<{ token?: string | null }>;
}

export interface FcmCredentials {
  projectId: string;
  tokenSource: AccessTokenSource;
}

export interface FcmPushProviderOptions {
  /** Path to the Firebase service-account key JSON (kept on the server, outside git). */
  serviceAccountFile?: string;
  /** Ready-made credentials instead of a key file (used by tests). */
  credentials?: FcmCredentials;
  fetchImpl?: typeof fetch;
  /** How many phones to send to at the same time. */
  concurrency?: number;
  timeoutMs?: number;
}

interface ServiceAccountKey {
  project_id?: string;
  client_email?: string;
  private_key?: string;
}

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

// Must match the channel the app creates (and sets as Firebase's default).
const ANDROID_CHANNEL_ID = 'high_importance_channel';

// FCM error codes that mean "this token is dead for this project".
const DEAD_TOKEN_CODES = new Set(['UNREGISTERED', 'SENDER_ID_MISMATCH']);

export class FcmPushProvider implements PushProvider {
  readonly name = 'fcm';
  readonly enabled = true;

  private credentials: FcmCredentials | undefined;
  private readonly fetchImpl: typeof fetch;
  private readonly concurrency: number;
  private readonly timeoutMs: number;

  constructor(private readonly options: FcmPushProviderOptions) {
    this.credentials = options.credentials;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.concurrency = Math.max(1, options.concurrency ?? 10);
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  async send(tokens: readonly string[], message: PushMessage): Promise<PushSendResult[]> {
    const unique = [...new Set(tokens.map((token) => token.trim()).filter((token) => token !== ''))];
    if (unique.length === 0) {
      return [];
    }

    const { projectId, tokenSource } = await this.loadCredentials();
    const { token: accessToken } = await tokenSource.getAccessToken();
    if (!accessToken) {
      throw new Error('Could not get a Google access token for Firebase Cloud Messaging.');
    }

    const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`;
    const results: PushSendResult[] = [];
    for (let start = 0; start < unique.length; start += this.concurrency) {
      const batch = unique.slice(start, start + this.concurrency);
      results.push(...(await Promise.all(batch.map((token) => this.sendOne(url, accessToken, token, message)))));
    }
    return results;
  }

  private async loadCredentials(): Promise<FcmCredentials> {
    if (this.credentials) {
      return this.credentials;
    }
    if (!this.options.serviceAccountFile) {
      throw new Error('FCM_SERVICE_ACCOUNT_FILE is not set.');
    }

    const key = JSON.parse(await readFile(this.options.serviceAccountFile, 'utf8')) as ServiceAccountKey;
    if (!key.project_id || !key.client_email || !key.private_key) {
      throw new Error('The FCM service-account file is missing project_id, client_email or private_key.');
    }

    this.credentials = {
      projectId: key.project_id,
      tokenSource: new JWT({ email: key.client_email, key: key.private_key, scopes: [FCM_SCOPE] }),
    };
    return this.credentials;
  }

  private async sendOne(url: string, accessToken: string, token: string, message: PushMessage): Promise<PushSendResult> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ message: buildFcmMessage(token, message) }),
        signal: controller.signal,
      });
      if (response.ok) {
        return { token, ok: true, invalidToken: false };
      }

      const { errorCode, errorMessage } = parseFcmError(await response.text());
      return {
        token,
        ok: false,
        invalidToken:
          DEAD_TOKEN_CODES.has(errorCode) ||
          (errorCode === 'INVALID_ARGUMENT' && /registration token/i.test(errorMessage)),
        error: `${response.status} ${errorCode || 'error'}: ${errorMessage}`.trim(),
      };
    } catch (error: unknown) {
      return {
        token,
        ok: false,
        invalidToken: false,
        error: error instanceof Error ? error.message : String(error),
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}

/** The FCM v1 `message` for one phone. */
export function buildFcmMessage(token: string, message: PushMessage): Record<string, unknown> {
  return {
    token,
    notification: { title: message.title, body: message.body },
    ...(message.data && Object.keys(message.data).length > 0 ? { data: message.data } : {}),
    android: {
      priority: 'high',
      notification: { channel_id: ANDROID_CHANNEL_ID, sound: 'default' },
    },
    apns: {
      payload: { aps: { sound: 'default' } },
    },
  };
}

function parseFcmError(text: string): { errorCode: string; errorMessage: string } {
  try {
    const body = JSON.parse(text) as {
      error?: { status?: string; message?: string; details?: Array<{ errorCode?: string }> };
    };
    const detailCode = body.error?.details?.find((detail) => typeof detail.errorCode === 'string')?.errorCode;
    return {
      errorCode: detailCode ?? body.error?.status ?? '',
      errorMessage: body.error?.message ?? '',
    };
  } catch {
    return { errorCode: '', errorMessage: text.slice(0, 200) };
  }
}

export interface PushProviderConfig {
  provider: 'fcm' | 'noop';
  serviceAccountFile: string | undefined;
}

export function createPushProvider(config: PushProviderConfig): PushProvider {
  if (config.provider === 'fcm' && config.serviceAccountFile) {
    return new FcmPushProvider({ serviceAccountFile: config.serviceAccountFile });
  }
  return new NoopPushProvider();
}

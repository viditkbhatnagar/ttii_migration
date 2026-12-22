import { describe, expect, it } from 'vitest';

import {
  FcmPushProvider,
  NoopPushProvider,
  buildFcmMessage,
  createPushProvider,
} from '../../src/integrations/push-provider.js';

interface CapturedRequest {
  url: string;
  authorization: string;
  body: { message: Record<string, unknown> & { token: string } };
}

function fcmError(status: number, statusText: string, errorCode?: string, message = 'error'): Response {
  return new Response(
    JSON.stringify({
      error: {
        code: status,
        status: statusText,
        message,
        details: errorCode
          ? [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode }]
          : [],
      },
    }),
    { status },
  );
}

function makeProvider(respond: (token: string) => Response) {
  const requests: CapturedRequest[] = [];
  const fetchImpl = ((url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(init?.body as string) as CapturedRequest['body'];
    const headers = init?.headers as Record<string, string>;
    const href = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
    requests.push({ url: href, authorization: headers.authorization ?? '', body });
    return Promise.resolve(respond(body.message.token));
  }) as typeof fetch;

  const provider = new FcmPushProvider({
    credentials: { projectId: 'ttii-app', tokenSource: { getAccessToken: () => Promise.resolve({ token: 'access-123' }) } },
    fetchImpl,
    concurrency: 2,
  });
  return { provider, requests };
}

describe('FcmPushProvider', () => {
  it('sends one FCM v1 request per unique token, authorised with the service-account access token', async () => {
    const { provider, requests } = makeProvider(() => new Response('{}', { status: 200 }));

    const results = await provider.send(['tok-a', ' tok-b ', 'tok-a', ''], { title: 'Hello', body: 'World' });

    expect(results).toEqual([
      { token: 'tok-a', ok: true, invalidToken: false },
      { token: 'tok-b', ok: true, invalidToken: false },
    ]);
    expect(requests).toHaveLength(2);
    expect(requests[0]?.url).toBe('https://fcm.googleapis.com/v1/projects/ttii-app/messages:send');
    expect(requests[0]?.authorization).toBe('Bearer access-123');
    expect(requests[0]?.body.message).toMatchObject({
      token: 'tok-a',
      notification: { title: 'Hello', body: 'World' },
      android: { priority: 'high', notification: { channel_id: 'high_importance_channel' } },
    });
  });

  it('marks tokens Firebase will never accept again, so they can be cleared', async () => {
    const { provider } = makeProvider((token) => {
      switch (token) {
        case 'uninstalled':
          return fcmError(404, 'NOT_FOUND', 'UNREGISTERED', 'Requested entity was not found.');
        case 'old-project':
          return fcmError(403, 'PERMISSION_DENIED', 'SENDER_ID_MISMATCH', 'SenderId mismatch');
        case 'garbage':
          return fcmError(400, 'INVALID_ARGUMENT', 'INVALID_ARGUMENT', 'The registration token is not a valid FCM registration token');
        default:
          return fcmError(503, 'UNAVAILABLE', 'UNAVAILABLE', 'The service is currently unavailable.');
      }
    });

    const results = await provider.send(['uninstalled', 'old-project', 'garbage', 'flaky'], { title: 't', body: 'b' });

    expect(results.map((r) => [r.token, r.ok, r.invalidToken])).toEqual([
      ['uninstalled', false, true],
      ['old-project', false, true],
      ['garbage', false, true],
      ['flaky', false, false],
    ]);
    expect(results[3]?.error).toContain('UNAVAILABLE');
  });

  it('does not call Firebase when there are no tokens', async () => {
    const { provider, requests } = makeProvider(() => new Response('{}', { status: 200 }));
    expect(await provider.send([], { title: 't', body: 'b' })).toEqual([]);
    expect(requests).toHaveLength(0);
  });

  it('reports a network failure for that phone without throwing', async () => {
    const provider = new FcmPushProvider({
      credentials: { projectId: 'ttii-app', tokenSource: { getAccessToken: () => Promise.resolve({ token: 'x' }) } },
      fetchImpl: (() => Promise.reject(new Error('socket hang up'))) as typeof fetch,
    });
    const [result] = await provider.send(['tok'], { title: 't', body: 'b' });
    expect(result).toMatchObject({ token: 'tok', ok: false, invalidToken: false, error: 'socket hang up' });
  });
});

describe('buildFcmMessage', () => {
  it('only includes data when there is some', () => {
    expect(buildFcmMessage('t', { title: 'a', body: 'b' })).not.toHaveProperty('data');
    expect(buildFcmMessage('t', { title: 'a', body: 'b', data: { type: 'notification' } })).toMatchObject({
      data: { type: 'notification' },
    });
  });
});

describe('createPushProvider', () => {
  it('stays switched off unless FCM is chosen and a key file is configured', async () => {
    expect(createPushProvider({ provider: 'noop', serviceAccountFile: '/x.json' }).enabled).toBe(false);
    expect(createPushProvider({ provider: 'fcm', serviceAccountFile: undefined }).enabled).toBe(false);
    expect(createPushProvider({ provider: 'fcm', serviceAccountFile: '/x.json' }).enabled).toBe(true);

    const [result] = await new NoopPushProvider().send(['tok'], { title: 't', body: 'b' });
    expect(result).toMatchObject({ ok: false, invalidToken: false });
  });
});

import { access } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import type { IntegrationLogger } from '../../src/integrations/contracts.js';
import {
  DeleteGuardedStorageProvider,
  LocalStorageProvider,
} from '../../src/integrations/storage-provider.js';

const logger: IntegrationLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

describe('storage integrations', () => {
  it('supports local storage upload/delete and signed download URL generation', async () => {
    const root = `/tmp/ttii-storage-test-${Date.now()}`;
    const provider = new LocalStorageProvider(root, 'ttii-local-storage-sign-key', logger);

    const uploaded = await provider.uploadObject({
      key: 'phase-05/contracts/readme.txt',
      body: 'integration-storage-test',
      contentType: 'text/plain',
    });

    expect(uploaded.provider).toBe('local-storage');
    expect(uploaded.location.startsWith('file://')).toBe(true);
    expect(uploaded.etag).toBeTruthy();

    const signedUrl = await provider.createSignedDownloadUrl({
      key: 'phase-05/contracts/readme.txt',
      expiresInSeconds: 300,
    });

    expect(signedUrl.startsWith('local://download/')).toBe(true);
    expect(signedUrl.includes('signature=')).toBe(true);

    const filePath = uploaded.location.slice('file://'.length);
    await expect(access(filePath)).resolves.toBeUndefined();

    await provider.deleteObject({
      key: 'phase-05/contracts/readme.txt',
    });

    await expect(access(filePath)).rejects.toThrow();
    await provider.clearAll();
  });

  it('delete guard (test site) keeps files, logs the skipped delete and passes everything else through', async () => {
    const root = `/tmp/ttii-storage-guard-test-${Date.now()}`;
    const inner = new LocalStorageProvider(root, 'ttii-local-storage-sign-key', logger);
    const warnings: Array<{ event: string; fields: Record<string, unknown> | undefined }> = [];
    const guarded = new DeleteGuardedStorageProvider(inner, {
      ...logger,
      warn: (event: string, fields?: Record<string, unknown>) => {
        warnings.push({ event, fields });
      },
    });

    expect(guarded.name).toBe(inner.name);
    const uploaded = await guarded.uploadObject({
      key: 'live/credential.pdf',
      body: 'pdf-bytes',
      contentType: 'application/pdf',
    });
    const filePath = uploaded.location.slice('file://'.length);

    await guarded.deleteObject({ key: 'live/credential.pdf' });

    await expect(access(filePath)).resolves.toBeUndefined();
    expect(warnings).toEqual([
      {
        event: 'integration.storage.delete_skipped',
        fields: {
          provider: 'local-storage',
          key: 'live/credential.pdf',
          reason: 'STORAGE_DELETES_DISABLED',
        },
      },
    ]);
    expect((await guarded.downloadObject('live/credential.pdf'))?.toString()).toBe('pdf-bytes');
    expect(
      await guarded.createSignedDownloadUrl({ key: 'live/credential.pdf', expiresInSeconds: 60 }),
    ).toMatch(/^local:\/\/download\//);
    await inner.clearAll();
  });
});

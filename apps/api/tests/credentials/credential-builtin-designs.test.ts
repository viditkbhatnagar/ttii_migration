import Fastify from 'fastify';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, test } from 'vitest';

import { requireLegacyAuth, requireLegacyRoles } from '../../src/auth/middleware.js';
import { ADMIN_PORTAL_SURFACE_ROLES } from '../../src/auth/roles.js';
import { listBuiltInTemplates } from '../../src/integrations/credential-builtin-designs.js';
import type { CredentialDesignAssets } from '../../src/integrations/credential-design-assets.js';
import type { CredentialSettingsService } from '../../src/operations/credential-settings-service.js';
import { registerCredentialSettingsRoutes } from '../../src/routes/credential-settings-routes.js';

async function blankA4(): Promise<Buffer> {
  const d = await PDFDocument.create();
  d.addPage([595.28, 841.89]);
  return Buffer.from(await d.save());
}
const FONTS = { medium: 'Helvetica', semibold: 'Helvetica-Bold', serif: 'Times-Roman' };
const withArtwork = async (): Promise<CredentialDesignAssets> => {
  const art = await blankA4();
  return { artwork: () => Promise.resolve(art), fonts: () => Promise.resolve(FONTS) };
};
const withoutArtwork: CredentialDesignAssets = { artwork: () => Promise.resolve(null), fonts: () => Promise.resolve(null) };
const throwing: CredentialDesignAssets = { artwork: () => Promise.reject(new Error('io')), fonts: () => Promise.reject(new Error('io')) };

function authService() {
  return {
    authenticateAuthToken: (token: string) => Promise.resolve(token === 'super' ? { user: { id: 1, role_id: 1, name: 'super' } } : null),
    logAuthDenied: () => Promise.resolve(), logRbacDenied: () => Promise.resolve(),
  } as never;
}
function makeApp(designAssets: CredentialDesignAssets) {
  const service = { list: () => Promise.resolve({ ready: true, message: '', rows: [] }) } as unknown as CredentialSettingsService;
  const app = Fastify({ logger: false });
  registerCredentialSettingsRoutes(app, {
    requireAuth: requireLegacyAuth(authService()),
    requireAdminOnlyRole: requireLegacyRoles(authService(), ADMIN_PORTAL_SURFACE_ROLES),
    service, designAssets,
  });
  return app;
}

describe('built-in template entries', () => {
  test('four read-only entries, available only when artwork and fonts exist', async () => {
    const list = await listBuiltInTemplates(await withArtwork());
    expect(list.map((b) => b.id)).toEqual(['ttii-certificate', 'ttii-certificate-completion', 'ttii-marksheet-diploma', 'ttii-marksheet-pg-diploma']);
    expect(list.every((b) => b.builtIn && b.active && b.available)).toBe(true);
    expect(list[0]?.name).toBe('TTII Certificate (built-in design)');
    expect((await listBuiltInTemplates(withoutArtwork)).every((b) => !b.available)).toBe(true);
  });
  test('the Certificate of Completion also needs the serif font (Gloock); the others do not', async () => {
    const art = await blankA4();
    const noSerif: CredentialDesignAssets = { artwork: () => Promise.resolve(art), fonts: () => Promise.resolve({ medium: 'Helvetica', semibold: 'Helvetica-Bold' }) };
    const list = await listBuiltInTemplates(noSerif);
    expect(list.filter((b) => !b.available).map((b) => b.id)).toEqual(['ttii-certificate-completion']);
  });
  test('an unreadable asset directory never throws', async () => {
    expect((await listBuiltInTemplates(throwing)).every((b) => !b.available)).toBe(true);
  });
});

describe('settings routes: built-in designs', () => {
  test('the template list carries them; other categories do not', async () => {
    const app = makeApp(await withArtwork());
    const tpl = (await app.inject({ method: 'GET', url: '/admin/credentials/settings/list?category=template&auth_token=super' })).json<{ data: { builtIn: unknown[]; rows: unknown[] } }>();
    expect(tpl.data.builtIn).toHaveLength(4);
    expect(tpl.data.rows).toEqual([]);
    const other = (await app.inject({ method: 'GET', url: '/admin/credentials/settings/list?category=grading&auth_token=super' })).json<{ data: Record<string, unknown> }>();
    expect(other.data.builtIn).toBeUndefined();
  });
  test('the sample streams a PDF; unknown id, missing artwork and no auth are refused', async () => {
    const app = makeApp(await withArtwork());
    const ok = await app.inject({ method: 'GET', url: '/admin/credentials/settings/builtin_sample?id=ttii-marksheet-pg-diploma&auth_token=super' });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['content-type']).toBe('application/pdf');
    expect(ok.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    const bad = (await app.inject({ method: 'GET', url: '/admin/credentials/settings/builtin_sample?id=nope&auth_token=super' })).json<{ status: number }>();
    expect(bad.status).toBe(0);
    const missing = await makeApp(withoutArtwork).inject({ method: 'GET', url: '/admin/credentials/settings/builtin_sample?id=ttii-certificate&auth_token=super' });
    expect(missing.json<{ status: number }>().status).toBe(0);
    expect((await app.inject({ method: 'GET', url: '/admin/credentials/settings/builtin_sample?id=ttii-certificate' })).statusCode).toBe(401);
  });
});

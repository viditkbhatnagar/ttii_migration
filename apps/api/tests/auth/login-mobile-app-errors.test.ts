import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AuthService } from '../../src/auth/auth-service.js';
import { AuthError } from '../../src/auth/types.js';
import { registerAuthRoutes } from '../../src/routes/auth.js';

// The mobile app versions in the stores only read the body of an HTTP 200 and
// spin forever on anything else, so failed logins from the app ("Dart/..."
// user agent) keep the legacy shape: HTTP 200 with status 0 and the message.
describe('POST /login/index error responses', () => {
  const app = Fastify();

  beforeAll(async () => {
    const authService = {
      login: () => Promise.reject(new AuthError(401, 'Invalid credentials.', 'invalid_credentials')),
    } as unknown as AuthService;
    await app.register(registerAuthRoutes, { prefix: '/api', authService });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers the mobile app with HTTP 200 and status 0, so it shows the message', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/login/index',
      headers: { 'user-agent': 'Dart/3.10 (dart:io)' },
      payload: { phone: '9000000001', code: '91', password: 'wrong' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 0, message: 'Invalid credentials.' });
  });

  it('keeps the real status code for the web portals', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/login/index',
      headers: { 'user-agent': 'Mozilla/5.0' },
      payload: { email: 'someone@example.test', password: 'wrong' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ status: 0, message: 'Invalid credentials.' });
  });
});

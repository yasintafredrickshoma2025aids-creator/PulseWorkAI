const request = require('supertest');
const app = require('../server');
const { getAllowedOrigins, isOriginAllowed } = require('../middleware/security');
const { getSessionCookieOptions, clearSessionCookie, COOKIE_NAME } = require('../utils/sessionCookie');

describe('Production Deployment Security (HTTPS, CORS, Cookies, Runtime Config)', () => {
  const originalEnv = {
    NODE_ENV: process.env.NODE_ENV,
    FORCE_HTTPS: process.env.FORCE_HTTPS,
    FRONTEND_URL: process.env.FRONTEND_URL,
    CLIENT_ORIGINS: process.env.CLIENT_ORIGINS,
    COOKIE_SAME_SITE: process.env.COOKIE_SAME_SITE,
  };

  afterEach(() => {
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  describe('enforceHttps middleware', () => {
    it('allows /api/health without HTTPS header in production so platform health checks succeed', async () => {
      process.env.NODE_ENV = 'production';
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
    });

    it('redirects insecure GET requests to HTTPS with 301 in production', async () => {
      process.env.NODE_ENV = 'production';
      const res = await request(app)
        .get('/api/tasks?status=todo')
        .set('Host', 'pulseworks-api.onrender.com');

      expect(res.status).toBe(301);
      expect(res.headers.location).toBe('https://pulseworks-api.onrender.com/api/tasks?status=todo');
    });

    it('does not redirect when x-forwarded-proto is https (avoids redirect loops behind proxy)', async () => {
      process.env.NODE_ENV = 'production';
      const res = await request(app)
        .get('/')
        .set('X-Forwarded-Proto', 'https');

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
    });

    it('rejects insecure non-GET/HEAD requests with 403', async () => {
      process.env.NODE_ENV = 'production';
      process.env.FRONTEND_URL = 'https://pulseworks-ai.vercel.app';

      const res = await request(app)
        .post('/api/auth/login')
        .set('Origin', 'https://pulseworks-ai.vercel.app')
        .send({ email: 'user@example.com', password: 'Password123!' });

      expect(res.status).toBe(403);
      expect(res.body.message).toBe('HTTPS is required.');
    });
  });

  describe('Strict production CORS and origin validation', () => {
    it('excludes localhost origins when NODE_ENV is production', () => {
      const prodEnv = {
        NODE_ENV: 'production',
        FRONTEND_URL: 'https://pulseworks-ai.vercel.app/',
        CLIENT_ORIGINS: 'https://preview.pulseworks.example.com',
      };

      const origins = getAllowedOrigins(prodEnv);
      expect(origins).toEqual([
        'https://preview.pulseworks.example.com',
        'https://pulseworks-ai.vercel.app',
      ]);
      expect(isOriginAllowed('http://localhost:5173', prodEnv)).toBe(false);
      expect(isOriginAllowed('https://pulseworks-ai.vercel.app', prodEnv)).toBe(true);
    });

    it('allows credentialed preflight for configured HTTPS origin and omits header for untrusted origins', async () => {
      process.env.NODE_ENV = 'production';
      process.env.FRONTEND_URL = 'https://pulseworks-ai.vercel.app';
      process.env.CLIENT_ORIGINS = '';

      const allowedPreflight = await request(app)
        .options('/api/tasks')
        .set('X-Forwarded-Proto', 'https')
        .set('Origin', 'https://pulseworks-ai.vercel.app')
        .set('Access-Control-Request-Method', 'POST');

      expect(allowedPreflight.status).toBe(204);
      expect(allowedPreflight.headers['access-control-allow-origin']).toBe('https://pulseworks-ai.vercel.app');
      expect(allowedPreflight.headers['access-control-allow-credentials']).toBe('true');

      const blockedPreflight = await request(app)
        .options('/api/tasks')
        .set('X-Forwarded-Proto', 'https')
        .set('Origin', 'https://evil.example.com')
        .set('Access-Control-Request-Method', 'POST');

      expect(blockedPreflight.headers['access-control-allow-origin']).toBeUndefined();

      const localhostPreflight = await request(app)
        .options('/api/tasks')
        .set('X-Forwarded-Proto', 'https')
        .set('Origin', 'http://localhost:5173')
        .set('Access-Control-Request-Method', 'POST');

      expect(localhostPreflight.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('rejects POST requests from untrusted or missing origins with 403', async () => {
      process.env.NODE_ENV = 'production';
      process.env.FRONTEND_URL = 'https://pulseworks-ai.vercel.app';
      process.env.CLIENT_ORIGINS = '';

      const untrustedRes = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-Proto', 'https')
        .set('Origin', 'https://untrusted.example.com')
        .send({ email: 'user@example.com', password: 'Password123!' });

      expect(untrustedRes.status).toBe(403);
      expect(untrustedRes.body.message).toBe('Request origin is not allowed.');

      const missingOriginRes = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-Proto', 'https')
        .send({ email: 'user@example.com', password: 'Password123!' });

      expect(missingOriginRes.status).toBe(403);
      expect(missingOriginRes.body.message).toBe('Request origin is not allowed.');
    });
  });

  describe('Cross-site session cookie attributes', () => {
    it('sets httpOnly, secure, sameSite=none when configured for cross-site production auth', () => {
      process.env.NODE_ENV = 'production';
      process.env.COOKIE_SAME_SITE = 'none';

      const options = getSessionCookieOptions();
      expect(options).toEqual(
        expect.objectContaining({
          httpOnly: true,
          secure: true,
          sameSite: 'none',
          path: '/',
        })
      );

      let clearedName = null;
      let clearedOptions = null;
      clearSessionCookie({
        clearCookie(name, opts) {
          clearedName = name;
          clearedOptions = opts;
        },
      });

      expect(clearedName).toBe(COOKIE_NAME);
      expect(clearedOptions).toEqual({
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        path: '/',
      });
    });
  });

  describe('validateRuntimeConfig', () => {
    it('requires strong JWT_SECRET, DB URI, and HTTPS production origins', () => {
      expect(() =>
        app.validateRuntimeConfig({
          NODE_ENV: 'production',
          JWT_SECRET: 'short',
          MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/pulseworks',
          FRONTEND_URL: 'https://pulseworks-ai.vercel.app',
        })
      ).toThrow(/JWT_SECRET/);

      expect(() =>
        app.validateRuntimeConfig({
          NODE_ENV: 'production',
          JWT_SECRET: 'a'.repeat(32),
          FRONTEND_URL: 'https://pulseworks-ai.vercel.app',
        })
      ).toThrow(/MONGODB_URI/);

      expect(() =>
        app.validateRuntimeConfig({
          NODE_ENV: 'production',
          JWT_SECRET: 'a'.repeat(32),
          MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/pulseworks',
        })
      ).toThrow(/FRONTEND_URL/);

      expect(() =>
        app.validateRuntimeConfig({
          NODE_ENV: 'production',
          JWT_SECRET: 'a'.repeat(32),
          MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/pulseworks',
          FRONTEND_URL: 'http://pulseworks-ai.vercel.app',
        })
      ).toThrow(/HTTPS/);

      expect(() =>
        app.validateRuntimeConfig({
          NODE_ENV: 'production',
          JWT_SECRET: 'a'.repeat(32),
          MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/pulseworks',
          FRONTEND_URL: 'https://pulseworks-ai.vercel.app',
          COOKIE_SAME_SITE: 'none',
        })
      ).not.toThrow();
    });
  });
});

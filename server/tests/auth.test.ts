import crypto from 'crypto';
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { createApp } from '../src/app';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { resetEnvCache } from '../src/config/env';
import { clearTenantContextCache } from '../src/middleware/tenantContext';
import { DairySettings, User } from '../src/models';
import { bootstrapAdmin } from '../src/seed/seedAdmin';

describe('Authentication, JWT session revocation, and Admin/Operator RBAC', () => {
  let mongoServer: MongoMemoryServer;
  const app = createApp({ clientOrigin: 'http://localhost:5173', loginRateLimitMax: 100 });

  const adminEmail = 'chief.admin@dairy.test';
  const adminPassword = 'Str0ng!DairyAdmin#2026';

  const savedEnv = { ...process.env };

  before(async () => {
    mongoServer = await MongoMemoryServer.create({
      instance: { launchTimeout: 30000 },
    });

    process.env.NODE_ENV = 'test';
    process.env.PORT = '5000';
    process.env.CLIENT_ORIGIN = 'http://localhost:5173';
    process.env.MONGODB_URI = mongoServer.getUri();
    process.env.JWT_ACCESS_SECRET = 'test_access_secret_minimum_32_chars_long_123';
    process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_minimum_32_chars_long_456';
    process.env.JWT_ACCESS_EXPIRES_IN = '15m';
    process.env.JWT_REFRESH_EXPIRES_IN = '7d';
    process.env.FIELD_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    resetEnvCache();

    await connectDatabase(mongoServer.getUri());
    await Promise.all([DairySettings.init(), User.init()]);
  });

  after(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
    process.env = savedEnv;
    resetEnvCache();
  });

  beforeEach(async () => {
    clearTenantContextCache();
    await Promise.all([User.deleteMany({}), DairySettings.deleteMany({})]);
    await bootstrapAdmin({
      name: 'Chief Admin',
      email: adminEmail,
      password: adminPassword,
    });
  });

  it('logs in admin, sets httpOnly refresh cookie, and serves /auth/me without exposing passwordHash', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: adminPassword });

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.ok(res.body.data.accessToken);
    assert.equal(res.body.data.user.email, adminEmail);
    assert.equal(res.body.data.user.role, 'admin');
    assert.equal(res.body.data.user.passwordHash, undefined);
    assert.equal(res.body.data.user.activeSessions, undefined);

    const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    assert.equal(
      cookies.some((c) => c.startsWith('dairy_refresh_token=') && c.includes('HttpOnly')),
      true
    );

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${res.body.data.accessToken}`);

    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.email, adminEmail);
  });

  it('rejects unauthenticated /auth/me and wrong login credentials', async () => {
    const unauth = await request(app).get('/api/v1/auth/me');
    assert.equal(unauth.status, 401);

    const badPass = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: 'WrongPassword!123' });
    assert.equal(badPass.status, 401);
    assert.equal(badPass.body.code, 'INVALID_CREDENTIALS');

    const unknownEmail = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@dairy.test', password: adminPassword });
    assert.equal(unknownEmail.status, 401);
    assert.equal(unknownEmail.body.code, 'INVALID_CREDENTIALS');
  });

  it('revokes access and refresh sessions immediately on logout', async () => {
    const agent = request.agent(app);

    const loginRes = await agent
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: adminPassword });

    const accessToken = loginRes.body.data.accessToken as string;

    const logoutRes = await agent
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${accessToken}`);
    assert.equal(logoutRes.status, 200);

    // Same unexpired access token must fail immediately after logout
    const afterLogoutMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    assert.equal(afterLogoutMe.status, 401);
    assert.equal(afterLogoutMe.body.code, 'SESSION_REVOKED');

    // Refresh cookie must also be rejected
    const afterLogoutRefresh = await agent.post('/api/v1/auth/refresh');
    assert.equal(afterLogoutRefresh.status, 401);
  });

  it('rotates refresh tokens and revokes session on refresh token reuse', async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: adminPassword });

    const firstCookies = ([] as string[]).concat(loginRes.headers['set-cookie'] ?? []);
    const firstAccess = loginRes.body.data.accessToken as string;

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookies);

    assert.equal(refreshRes.status, 200);
    assert.ok(refreshRes.body.data.accessToken);

    // Replay the old refresh cookie -> reuse detected, session revoked
    const replayRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookies);
    assert.equal(replayRes.status, 401);
    assert.equal(replayRes.body.code, 'TOKEN_REUSE');

    // Access token from that revoked session is also immediately invalid
    const meAfterReuse = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${firstAccess}`);
    assert.equal(meAfterReuse.status, 401);
  });

  it('invalidates all active sessions on password change and requires new password', async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: adminPassword });

    const oldToken = loginRes.body.data.accessToken as string;
    const oldCookies = ([] as string[]).concat(loginRes.headers['set-cookie'] ?? []);
    const newPassword = 'N3w!Str0ngDairyPass#2026';

    const wrongCurrent = await request(app)
      .patch('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${oldToken}`)
      .send({ currentPassword: 'WrongPassword!123', newPassword });
    assert.equal(wrongCurrent.status, 401);

    const changeRes = await request(app)
      .patch('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${oldToken}`)
      .send({ currentPassword: adminPassword, newPassword });
    assert.equal(changeRes.status, 200);

    // Old access and refresh tokens must both fail
    const oldMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldToken}`);
    assert.equal(oldMe.status, 401);

    const oldRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', oldCookies);
    assert.equal(oldRefresh.status, 401);

    // Old password rejected, new password succeeds
    const oldLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: adminPassword });
    assert.equal(oldLogin.status, 401);

    const newLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: newPassword });
    assert.equal(newLogin.status, 200);
  });

  it('enforces Admin vs Operator RBAC and instant revocation on user deactivation', async () => {
    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: adminPassword });
    const adminToken = adminLogin.body.data.accessToken as string;
    const adminId = adminLogin.body.data.user.id as string;

    // Admin creates an operator
    const opPassword = 'Oper@torStrongPass#2026';
    const createOp = await request(app)
      .post('/api/v1/auth/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Morning Operator',
        email: 'operator@dairy.test',
        password: opPassword,
        role: 'operator',
      });
    assert.equal(createOp.status, 201);
    const operatorId = createOp.body.data.id as string;

    // Operator logs in
    const opLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'operator@dairy.test', password: opPassword });
    assert.equal(opLogin.status, 200);
    const opToken = opLogin.body.data.accessToken as string;

    // Operator can access /me
    const opMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${opToken}`);
    assert.equal(opMe.status, 200);

    // Operator blocked from admin-only user endpoints
    const opList = await request(app)
      .get('/api/v1/auth/users')
      .set('Authorization', `Bearer ${opToken}`);
    assert.equal(opList.status, 403);

    const opCreate = await request(app)
      .post('/api/v1/auth/users')
      .set('Authorization', `Bearer ${opToken}`)
      .send({
        name: 'Unauthorized',
        email: 'unauth@dairy.test',
        password: opPassword,
        role: 'operator',
      });
    assert.equal(opCreate.status, 403);

    // Admin cannot deactivate self
    const selfDeactivate = await request(app)
      .patch(`/api/v1/auth/users/${adminId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    assert.equal(selfDeactivate.status, 422);

    // Admin deactivates operator -> operator token immediately rejected + login blocked
    const deactivateOp = await request(app)
      .patch(`/api/v1/auth/users/${operatorId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    assert.equal(deactivateOp.status, 200);
    assert.equal(deactivateOp.body.data.isActive, false);

    const opMeAfter = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${opToken}`);
    assert.equal(opMeAfter.status, 403);

    const opRelogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'operator@dairy.test', password: opPassword });
    assert.equal(opRelogin.status, 403);
  });

  it('rate-limits repeated login attempts with 429', async () => {
    const strictApp = createApp({
      clientOrigin: 'http://localhost:5173',
      loginRateLimitMax: 2,
    });

    await request(strictApp)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: 'bad1' });
    await request(strictApp)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: 'bad2' });

    const third = await request(strictApp)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: 'bad3' });

    assert.equal(third.status, 429);
    assert.equal(third.body.code, 'RATE_LIMIT_EXCEEDED');
  });
});

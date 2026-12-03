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

describe('Phase 10 Settings, Admin Profile & Session Security', () => {
  let mongoServer: MongoMemoryServer;
  const app = createApp({ clientOrigin: 'http://localhost:5173', loginRateLimitMax: 100 });

  const adminEmail = 'admin@dairy.test';
  const adminPassword = 'Str0ng!DairyAdmin#2026';
  const opEmail = 'operator@dairy.test';
  const opPassword = 'Oper@torStrongPass#2026';

  const savedEnv = { ...process.env };
  let adminToken = '';
  let adminRefreshCookies: string[] = [];
  let operatorToken = '';
  let operatorId = '';
  let dairyId = '';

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

    const bootstrapped = await bootstrapAdmin({
      name: 'Chief Admin',
      email: adminEmail,
      password: adminPassword,
      dairyName: 'Sunrise Dairy Co-op',
    });
    dairyId = bootstrapped.dairyId;

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: adminPassword });
    adminToken = adminLogin.body.data.accessToken as string;
    adminRefreshCookies = ([] as string[]).concat(adminLogin.headers['set-cookie'] ?? []);

    const createOp = await request(app)
      .post('/api/v1/auth/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Shift Operator',
        email: opEmail,
        password: opPassword,
        role: 'operator',
      });
    operatorId = createOp.body.data.id as string;

    const opLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: opEmail, password: opPassword });
    operatorToken = opLogin.body.data.accessToken as string;
  });

  it('allows Admin to read and partially update Dairy Profile and Session Cutoffs while preserving unedited & protected fields', async () => {
    // Unauthenticated rejected
    assert.equal((await request(app).get('/api/v1/settings')).status, 401);
    assert.equal((await request(app).patch('/api/v1/settings').send({ dairyName: 'X' })).status, 401);

    // Operator rejected with 403
    assert.equal(
      (await request(app).get('/api/v1/settings').set('Authorization', `Bearer ${operatorToken}`))
        .status,
      403
    );
    assert.equal(
      (
        await request(app)
          .patch('/api/v1/settings')
          .set('Authorization', `Bearer ${operatorToken}`)
          .send({ dairyName: 'Blocked' })
      ).status,
      403
    );

    // Admin reads initial settings
    const getRes = await request(app)
      .get('/api/v1/settings')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(getRes.status, 200);
    assert.equal(getRes.body.data.dairyName, 'Sunrise Dairy Co-op');
    assert.equal(getRes.body.data.morningCutoffTime, '11:00');
    assert.equal(getRes.body.data.eveningCutoffTime, '20:00');
    assert.equal(getRes.body.data.currencyCode, 'INR');
    assert.equal(getRes.body.data.allowOverpayment, false);

    // Partial update of Dairy Profile + attempt to tamper protected fields (_id, currencyCode, allowOverpayment, duplicateCollectionPolicy)
    const patchProfile = await request(app)
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        _id: new crypto.randomBytes(12).toString('hex'),
        currencyCode: 'USD',
        currencySymbol: '$',
        allowOverpayment: true,
        duplicateCollectionPolicy: 'merge',
        dairyName: 'Sunrise Agro Dairy',
        registrationNumber: 'REG-KA-2026-88',
        phone: '+91-9876543210',
        email: 'contact@sunrisedairy.in',
        address: 'Plot 12, Milk Union Road',
      });
    assert.equal(patchProfile.status, 200);
    assert.equal(patchProfile.body.data.id, dairyId);
    assert.equal(patchProfile.body.data.dairyName, 'Sunrise Agro Dairy');
    assert.equal(patchProfile.body.data.registrationNumber, 'REG-KA-2026-88');
    // Unedited cutoffs & protected system fields preserved intact
    assert.equal(patchProfile.body.data.morningCutoffTime, '11:00');
    assert.equal(patchProfile.body.data.eveningCutoffTime, '20:00');
    assert.equal(patchProfile.body.data.currencyCode, 'INR');
    assert.equal(patchProfile.body.data.currencySymbol, '₹');
    assert.equal(patchProfile.body.data.allowOverpayment, false);
    assert.equal(patchProfile.body.data.duplicateCollectionPolicy, 'strict');

    // Partial update of only morningCutoffTime preserves previous eveningCutoffTime & clears optional phone
    const patchCutoff = await request(app)
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        morningSessionLabel: 'AM Shift',
        morningCutoffTime: '10:30',
        phone: '',
      });
    assert.equal(patchCutoff.status, 200);
    assert.equal(patchCutoff.body.data.morningSessionLabel, 'AM Shift');
    assert.equal(patchCutoff.body.data.morningCutoffTime, '10:30');
    assert.equal(patchCutoff.body.data.eveningCutoffTime, '20:00');
    assert.equal(patchCutoff.body.data.dairyName, 'Sunrise Agro Dairy');
    assert.equal(patchCutoff.body.data.phone, undefined);
  });

  it('rejects invalid HH:MM cutoffs, empty updates, and morningCutoffTime >= eveningCutoffTime across full & partial patches', async () => {
    const emptyBody = await request(app)
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    assert.equal(emptyBody.status, 400);

    const badTime = await request(app)
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ morningCutoffTime: '25:99' });
    assert.equal(badTime.status, 400);

    const invertedBoth = await request(app)
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ morningCutoffTime: '18:00', eveningCutoffTime: '18:00' });
    assert.equal(invertedBoth.status, 400);

    // Partial patch setting morningCutoffTime >= persisted eveningCutoffTime (20:00)
    const invertedPartial = await request(app)
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ morningCutoffTime: '21:00' });
    assert.equal(invertedPartial.status, 400);
    assert.equal(invertedPartial.body.code, 'INVALID_SESSION_CUTOFF_ORDER');

    // OpenAPI includes /settings and /auth/profile
    const docsRes = await request(app).get('/api/v1/docs.json');
    assert.equal(docsRes.status, 200);
    assert.ok(docsRes.body.paths['/settings']);
    assert.ok(docsRes.body.paths['/auth/profile']);
  });

  it('updates Admin profile cleanly without invalidating active sessions and rejects duplicate emails or Operator edits', async () => {
    // Unauthenticated & Operator rejected
    assert.equal(
      (await request(app).patch('/api/v1/auth/profile').send({ name: 'X' })).status,
      401
    );
    const opProfileAttempt = await request(app)
      .patch('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ name: 'Hacked Operator Name' });
    assert.equal(opProfileAttempt.status, 403);
    assert.equal(opProfileAttempt.body.code, 'INSUFFICIENT_PERMISSIONS');

    // Duplicate email against existing operator rejected with 409
    const dupRes = await request(app)
      .patch('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: opEmail });
    assert.equal(dupRes.status, 409);
    assert.equal(dupRes.body.code, 'EMAIL_ALREADY_EXISTS');

    const beforeUser = await User.findOne({ dairyId, email: adminEmail }).select('+activeSessions');
    assert.ok(beforeUser);
    const beforeTokenVersion = beforeUser.tokenVersion;
    const beforeSessionsCount = beforeUser.activeSessions.length;

    // Valid Admin profile update
    const updateRes = await request(app)
      .patch('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Updated Chief Admin', email: 'chief.admin@dairy.test' });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.data.name, 'Updated Chief Admin');
    assert.equal(updateRes.body.data.email, 'chief.admin@dairy.test');
    assert.equal(updateRes.body.data.passwordHash, undefined);
    assert.equal(updateRes.body.data.activeSessions, undefined);

    // Existing tokenVersion & activeSessions remain preserved and usable!
    const afterUser = await User.findById(beforeUser._id).select('+activeSessions');
    assert.ok(afterUser);
    assert.equal(afterUser.tokenVersion, beforeTokenVersion);
    assert.equal(afterUser.activeSessions.length, beforeSessionsCount);

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.email, 'chief.admin@dairy.test');

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', adminRefreshCookies);
    assert.equal(refreshRes.status, 200);
  });

  it('preserves Operator own-password update session revocation and Admin user-management RBAC', async () => {
    // Second operator login simulating another device session
    const opLogin2 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: opEmail, password: opPassword });
    const opToken2 = opLogin2.body.data.accessToken as string;
    const opRefreshCookies2 = ([] as string[]).concat(opLogin2.headers['set-cookie'] ?? []);

    // Operator updates own password -> revokes ALL previous access & refresh sessions
    const newOpPass = 'N3w!Oper@torPass#2026';
    const changeRes = await request(app)
      .patch('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ currentPassword: opPassword, newPassword: newOpPass });
    assert.equal(changeRes.status, 200);

    assert.equal(
      (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${operatorToken}`))
        .status,
      401
    );
    assert.equal(
      (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${opToken2}`))
        .status,
      401
    );
    assert.equal(
      (await request(app).post('/api/v1/auth/refresh').set('Cookie', opRefreshCookies2)).status,
      401
    );

    // Operator login works with new password, still blocked from user-management endpoints
    const newOpLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: opEmail, password: newOpPass });
    assert.equal(newOpLogin.status, 200);
    const freshOpToken = newOpLogin.body.data.accessToken as string;

    assert.equal(
      (await request(app).get('/api/v1/auth/users').set('Authorization', `Bearer ${freshOpToken}`))
        .status,
      403
    );

    // Admin retains full user-management RBAC
    const listRes = await request(app)
      .get('/api/v1/auth/users')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.length, 2);

    const deactivateRes = await request(app)
      .patch(`/api/v1/auth/users/${operatorId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    assert.equal(deactivateRes.status, 200);
    assert.equal(deactivateRes.body.data.isActive, false);
  });
});

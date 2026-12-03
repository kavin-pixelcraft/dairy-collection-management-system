import crypto from 'crypto';
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { resetEnvCache } from '../src/config/env';
import { clearTenantContextCache } from '../src/middleware/tenantContext';
import {
  DairySettings,
  Farmer,
  MilkCollection,
  MilkRate,
  Payment,
  User,
} from '../src/models';
import { bootstrapAdmin } from '../src/seed/seedAdmin';
import { runDemoSeed } from '../src/seed/seedDemo';
import { normalizeUtcDateKey } from '../src/utils/date';
import { signAccessToken } from '../src/utils/jwt';

describe('Phase 11 Security Audit — CORS, Rate Limits, OWASP, Tenant Isolation & RBAC', () => {
  let mongoServer: MongoMemoryServer;
  const app = createApp({ clientOrigin: 'http://localhost:5173', loginRateLimitMax: 100 });

  const adminEmail = 'admin@dairyA.test';
  const adminPassword = 'Str0ng!DairyAdmin#2026';
  const opEmail = 'operator@dairyA.test';
  const opPassword = 'Oper@torStrongPass#2026';

  const savedEnv = { ...process.env };
  let dairyAId!: Types.ObjectId;
  let adminToken = '';
  let operatorToken = '';
  let farmerAId = '';
  let collectionAId = '';
  let paymentAId = '';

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
    await Promise.all([
      DairySettings.init(),
      User.init(),
      Farmer.init(),
      MilkRate.init(),
      MilkCollection.init(),
      Payment.init(),
    ]);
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
    await Promise.all([
      Payment.deleteMany({}),
      MilkCollection.deleteMany({}),
      MilkRate.deleteMany({}),
      Farmer.deleteMany({}),
      User.deleteMany({}),
      DairySettings.deleteMany({}),
    ]);

    const bootstrapped = await bootstrapAdmin({
      name: 'Dairy A Admin',
      email: adminEmail,
      password: adminPassword,
      dairyName: 'Dairy A Co-op',
    });
    dairyAId = new Types.ObjectId(bootstrapped.dairyId);

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: adminPassword });
    adminToken = adminLogin.body.data.accessToken as string;

    await request(app)
      .post('/api/v1/auth/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Dairy A Operator',
        email: opEmail,
        password: opPassword,
        role: 'operator',
      });

    const opLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: opEmail, password: opPassword });
    operatorToken = opLogin.body.data.accessToken as string;

    await request(app)
      .post('/api/v1/rates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        milkType: 'cow',
        effectiveFrom: '2026-01-01',
        baseRate: '40.00',
        baseFat: '3.5',
        baseSnf: '8.5',
        fatStepRate: '0.30',
        snfStepRate: '0.20',
        minFat: '2.0',
        maxFat: '7.0',
        minSnf: '6.5',
        maxSnf: '10.5',
        minRatePerLitre: '25.00',
      });

    const fRes = await request(app)
      .post('/api/v1/farmers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Farmer One',
        villageOrAddress: 'Green Lane',
        milkTypes: ['cow'],
        bankDetails: {
          accountHolder: 'Farmer One',
          bankName: 'State Bank',
          accountNumber: '123456789012',
          ifscCode: 'SBIN0001234',
        },
      });
    farmerAId = fRes.body.data.farmer.id as string;

    const colRes = await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmerAId,
        collectionDate: '2026-12-01',
        session: 'morning',
        milkType: 'cow',
        quantityLitres: '10.00',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      });
    collectionAId = colRes.body.data.id as string;

    const payRes = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmerAId,
        amount: '150.00',
        paymentDate: '2026-12-01',
        method: 'cash',
        idempotencyKey: crypto.randomUUID(),
      });
    paymentAId = payRes.body.data.payment.id as string;
  });

  it('exposes Content-Disposition over CORS for allowed origin and blocks disallowed origins', async () => {
    const preflight = await request(app)
      .options('/api/v1/reports/daily-collections/export')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'GET');
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers['access-control-allow-origin'], 'http://localhost:5173');
    assert.equal(preflight.headers['access-control-allow-credentials'], 'true');

    const csvRes = await request(app)
      .get('/api/v1/reports/daily-collections/export')
      .set('Origin', 'http://localhost:5173')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.headers['access-control-allow-origin'], 'http://localhost:5173');
    assert.match(csvRes.headers['access-control-expose-headers'] ?? '', /Content-Disposition/i);

    const evilCors = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://evil.example.com');
    assert.equal(evilCors.headers['access-control-allow-origin'], undefined);
  });

  it('enforces scoped rate limits (429) on login, refresh, and change-password without disrupting normal flows', async () => {
    const strictApp = createApp({
      clientOrigin: 'http://localhost:5173',
      loginRateLimitMax: 2,
      refreshRateLimitMax: 2,
      changePasswordRateLimitMax: 2,
    });

    // Normal refresh rotation succeeds twice before 3rd call hits 429
    const login1 = await request(strictApp)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: adminPassword });
    assert.equal(login1.status, 200);
    const cookie1 = ([] as string[]).concat(login1.headers['set-cookie'] ?? []);

    const refresh1 = await request(strictApp).post('/api/v1/auth/refresh').set('Cookie', cookie1);
    assert.equal(refresh1.status, 200);
    const cookie2 = ([] as string[]).concat(refresh1.headers['set-cookie'] ?? []);

    const refresh2 = await request(strictApp).post('/api/v1/auth/refresh').set('Cookie', cookie2);
    assert.equal(refresh2.status, 200);

    const refresh3 = await request(strictApp).post('/api/v1/auth/refresh').set('Cookie', cookie2);
    assert.equal(refresh3.status, 429);
    assert.equal(refresh3.body.code, 'RATE_LIMIT_EXCEEDED');

    // Login rate limit (max 2)
    const login2 = await request(strictApp)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: 'WrongPassword!123' });
    assert.equal(login2.status, 401);

    const login3 = await request(strictApp)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: 'WrongPassword!123' });
    assert.equal(login3.status, 429);
    assert.equal(login3.body.code, 'RATE_LIMIT_EXCEEDED');

    // Change-password rate limit (max 2): valid change works, then re-login & exceed limit -> 429
    const activeToken = refresh2.body.data.accessToken as string;
    const newPass = 'N3w!Str0ngDairyPass#2026';
    const cp1 = await request(strictApp)
      .patch('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${activeToken}`)
      .send({ currentPassword: adminPassword, newPassword: newPass });
    assert.equal(cp1.status, 200);

    // Log in with new password cleanly (using a second app instance for login or fresh login within limit)
    const loginNew = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: newPass });
    const freshToken = loginNew.body.data.accessToken as string;

    const cp2 = await request(strictApp)
      .patch('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${freshToken}`)
      .send({ currentPassword: 'Wrong!Password1', newPassword: 'Another!StrongPass#2026' });
    assert.equal(cp2.status, 401);

    const cp3 = await request(strictApp)
      .patch('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${freshToken}`)
      .send({ currentPassword: newPass, newPassword: 'Another!StrongPass#2026' });
    assert.equal(cp3.status, 429);
    assert.equal(cp3.body.code, 'RATE_LIMIT_EXCEEDED');
  });

  it('enforces strict cross-tenant HTTP isolation between Dairy A and Dairy B', async () => {
    const dairyB = await DairySettings.create({ dairyName: 'Dairy B Co-op' });
    const sessionBId = crypto.randomUUID();
    const adminB = await User.create({
      dairyId: dairyB._id,
      name: 'Dairy B Admin',
      email: 'admin@dairyB.test',
      passwordHash: 'hashed_placeholder',
      role: 'admin',
      isActive: true,
      tokenVersion: 0,
      activeSessions: [
        {
          sessionId: sessionBId,
          tokenHash: 'unused_in_access_jwt_test',
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      ],
    });

    const farmerB = await Farmer.create({
      dairyId: dairyB._id,
      farmerCode: 'FRM-B001',
      name: 'Dairy B Confidential Farmer',
      villageOrAddress: 'Secret Valley',
      joiningDate: normalizeUtcDateKey('2026-01-01'),
      milkTypes: ['cow'],
      status: 'active',
    });

    const rateB = await MilkRate.create({
      dairyId: dairyB._id,
      milkType: 'cow',
      effectiveFrom: normalizeUtcDateKey('2026-01-01'),
      isActive: true,
      baseRatePaise: 5000,
      baseFatTenths: 35,
      baseSnfTenths: 85,
      fatStepPaise: 30,
      snfStepPaise: 20,
      minFatTenths: 20,
      maxFatTenths: 70,
      minSnfTenths: 65,
      maxSnfTenths: 105,
      minRatePaise: 2500,
      createdBy: adminB._id,
    });

    const colB = await MilkCollection.create({
      dairyId: dairyB._id,
      farmer: farmerB._id,
      farmerCodeSnapshot: farmerB.farmerCode,
      farmerNameSnapshot: farmerB.name,
      collectionDate: normalizeUtcDateKey('2026-12-01'),
      session: 'morning',
      milkType: 'cow',
      quantityCentilitres: 1000,
      fatTenths: 35,
      snfTenths: 85,
      ratePerLitrePaise: 5000,
      totalAmountPaise: 50000,
      rateRuleId: rateB._id,
      pricingSnapshot: {
        baseRatePaise: 5000,
        baseFatTenths: 35,
        baseSnfTenths: 85,
        fatStepPaise: 30,
        snfStepPaise: 20,
        minRatePaise: 2500,
      },
      status: 'recorded',
      recordedBy: adminB._id,
    });

    const payB = await Payment.create({
      dairyId: dairyB._id,
      paymentNumber: 'PAY-B001',
      idempotencyKey: crypto.randomUUID(),
      farmer: farmerB._id,
      amountPaise: 10000,
      paymentDate: normalizeUtcDateKey('2026-12-01'),
      method: 'cash',
      status: 'completed',
      recordedBy: adminB._id,
    });

    const adminBToken = signAccessToken(
      {
        sub: String(adminB._id),
        dairyId: String(dairyB._id),
        role: 'admin',
        sessionId: sessionBId,
        tokenVersion: 0,
      },
      {
        accessSecret: process.env.JWT_ACCESS_SECRET!,
        accessExpiresIn: '15m',
      }
    );

    // Dairy A Admin CANNOT read or mutate Dairy B's records across any resource
    assert.equal(
      (
        await request(app)
          .get(`/api/v1/farmers/${String(farmerB._id)}`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
      404
    );
    assert.equal(
      (
        await request(app)
          .get(`/api/v1/collections/${String(colB._id)}`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
      404
    );
    assert.equal(
      (
        await request(app)
          .get(`/api/v1/payments/${String(payB._id)}`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
      404
    );
    assert.equal(
      (
        await request(app)
          .post(`/api/v1/payments/${String(payB._id)}/reverse`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ reversalReason: 'Cross-tenant attempt' })
      ).status,
      404
    );
    assert.equal(
      (
        await request(app)
          .get(`/api/v1/rates/matrix?milkType=cow&rateRuleId=${String(rateB._id)}`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
      404
    );
    assert.equal(
      (
        await request(app)
          .patch(`/api/v1/auth/users/${String(adminB._id)}/status`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ isActive: false })
      ).status,
      404
    );

    // Dairy B Admin CANNOT access Dairy A records and sees only Dairy B in settings & ledger
    assert.equal(
      (
        await request(app)
          .get(`/api/v1/farmers/${farmerAId}`)
          .set('Authorization', `Bearer ${adminBToken}`)
      ).status,
      404
    );
    const settingsB = await request(app)
      .get('/api/v1/settings')
      .set('Authorization', `Bearer ${adminBToken}`);
    assert.equal(settingsB.status, 200);
    assert.equal(settingsB.body.data.dairyName, 'Dairy B Co-op');

    const ledgerB = await request(app)
      .get('/api/v1/payments/ledger')
      .set('Authorization', `Bearer ${adminBToken}`);
    assert.equal(ledgerB.status, 200);
    assert.equal(ledgerB.body.data.items.length, 1);
    assert.equal(ledgerB.body.data.items[0].farmerCode, 'FRM-B001');
  });

  it('enforces comprehensive Admin vs Operator RBAC boundaries across Phase 1-10 Admin-only endpoints', async () => {
    const adminOnlyRequests = [
      request(app).patch(`/api/v1/farmers/${farmerAId}/status`).set('Authorization', `Bearer ${operatorToken}`).send({ status: 'inactive' }),
      request(app).post('/api/v1/farmers').set('Authorization', `Bearer ${operatorToken}`).send({
        name: 'Blocked Bank',
        villageOrAddress: 'North Village',
        milkTypes: ['cow'],
        bankDetails: { accountNumber: '999988887777' },
      }),
      request(app).patch(`/api/v1/collections/${collectionAId}/void`).set('Authorization', `Bearer ${operatorToken}`).send({ voidReason: 'Operator void' }),
      request(app).post('/api/v1/rates/init-defaults').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/payments').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/payments/ledger').set('Authorization', `Bearer ${operatorToken}`),
      request(app).post('/api/v1/payments').set('Authorization', `Bearer ${operatorToken}`).send({
        farmerId: farmerAId,
        amount: '10.00',
        paymentDate: '2026-12-01',
        method: 'cash',
        idempotencyKey: crypto.randomUUID(),
      }),
      request(app).post(`/api/v1/payments/${paymentAId}/reverse`).set('Authorization', `Bearer ${operatorToken}`).send({ reversalReason: 'Blocked' }),
      request(app).get('/api/v1/reports/payments').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/reports/pending-payments').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/reports/payments/export').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/reports/pending-payments/export').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/settings').set('Authorization', `Bearer ${operatorToken}`),
      request(app).patch('/api/v1/settings').set('Authorization', `Bearer ${operatorToken}`).send({ dairyName: 'Hacked' }),
      request(app).patch('/api/v1/auth/profile').set('Authorization', `Bearer ${operatorToken}`).send({ name: 'Hacked' }),
      request(app).get('/api/v1/auth/users').set('Authorization', `Bearer ${operatorToken}`),
      request(app).post('/api/v1/auth/users').set('Authorization', `Bearer ${operatorToken}`).send({
        name: 'Blocked User',
        email: 'blocked@dairy.test',
        password: opPassword,
        role: 'operator',
      }),
    ];

    const responses = await Promise.all(adminOnlyRequests);
    for (const res of responses) {
      assert.equal(res.status, 403);
      assert.ok(
        res.body.code === 'INSUFFICIENT_PERMISSIONS' ||
          res.body.code === 'BANK_DETAILS_FORBIDDEN'
      );
    }

    // Operator is allowed operational endpoints with financial PII omitted
    const [opDash, opFarmerDetail, opReport] = await Promise.all([
      request(app).get('/api/v1/dashboard/summary').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get(`/api/v1/farmers/${farmerAId}`).set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/reports/daily-collections').set('Authorization', `Bearer ${operatorToken}`),
    ]);
    assert.equal(opDash.status, 200);
    assert.equal(opDash.body.data.financials, null);
    assert.equal(opFarmerDetail.status, 200);
    assert.equal(opFarmerDetail.body.data.farmer.bankDetails, undefined);
    assert.equal(opReport.status, 200);
  });

  it('blocks NoSQL operator injection, malformed ObjectIds, malformed JSON, oversized payloads, and exposes Helmet headers', async () => {
    // 1. NoSQL $ne / $gt injection on login rejected with 400 VALIDATION_ERROR
    const nosqlLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: { $ne: null }, password: { $gt: '' } });
    assert.equal(nosqlLogin.status, 400);
    assert.equal(nosqlLogin.body.code, 'VALIDATION_ERROR');

    // NoSQL object query injection on farmerId filter rejected with 400
    const nosqlQuery = await request(app)
      .get('/api/v1/collections?farmerId[$ne]=1')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(nosqlQuery.status, 400);
    assert.equal(nosqlQuery.body.code, 'VALIDATION_ERROR');

    // 2. Malformed ObjectIds rejected with 400
    const badIds = await Promise.all([
      request(app).get('/api/v1/farmers/not-a-valid-objectid').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/collections/invalid123').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/payments/bad-id').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/payments/farmers/bad-id/statement').set('Authorization', `Bearer ${adminToken}`),
    ]);
    for (const res of badIds) {
      assert.equal(res.status, 400);
    }

    // 3. Malformed JSON rejected cleanly with 400 INVALID_JSON
    const badJson = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "admin@dairyA.test", bad}');
    assert.equal(badJson.status, 400);
    assert.equal(badJson.body.code, 'INVALID_JSON');

    // 4. Oversized JSON payload (>1 MB limit) rejected cleanly with 413 PAYLOAD_TOO_LARGE
    const largePayload = JSON.stringify({ dairyName: 'A'.repeat(1_200_000) });
    const tooLarge = await request(app)
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Content-Type', 'application/json')
      .send(largePayload);
    assert.equal(tooLarge.status, 413);
    assert.equal(tooLarge.body.code, 'PAYLOAD_TOO_LARGE');

    // 5. Helmet security headers active
    const healthRes = await request(app).get('/api/v1/health');
    assert.equal(healthRes.headers['x-content-type-options'], 'nosniff');
    assert.equal(healthRes.headers['x-frame-options'], 'SAMEORIGIN');
    assert.equal(healthRes.headers['x-powered-by'], undefined);
  });

  it('never leaks encrypted secrets/hashes, neutralizes CSV formulas over HTTP, and hides stack traces in production', async () => {
    // 1. Admin farmer list masks bank account; none of the responses expose sensitive internal fields
    const [farmersList, usersList, meRes] = await Promise.all([
      request(app).get('/api/v1/farmers').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/auth/users').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${adminToken}`),
    ]);

    const combinedText = JSON.stringify([farmersList.body, usersList.body, meRes.body]);
    assert.doesNotMatch(combinedText, /passwordHash/);
    assert.doesNotMatch(combinedText, /activeSessions/);
    assert.doesNotMatch(combinedText, /accountNumberEncrypted/);
    assert.doesNotMatch(combinedText, /123456789012/); // raw account number masked in list view
    assert.match(JSON.stringify(farmersList.body), /XXXXXX9012/);

    // 2. CSV formula injection over HTTP
    await Farmer.create({
      dairyId: dairyAId,
      farmerCode: 'FRM-EVIL',
      name: '=HYPERLINK("http://evil","Click")',
      villageOrAddress: '@SUM(1+1)',
      joiningDate: normalizeUtcDateKey('2026-01-01'),
      milkTypes: ['cow'],
      status: 'active',
    });
    const pendingCsv = await request(app)
      .get('/api/v1/reports/pending-payments/export?onlyPending=false')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(pendingCsv.status, 200);
    assert.match(pendingCsv.text, /'=HYPERLINK\(""http:\/\/evil"",""Click""\)/);
    assert.match(pendingCsv.text, /'@SUM\(1\+1\)/);

    // 3. Production mode omits stack traces on errors & blocks demo seed
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const prodNotFound = await request(app).get('/api/v1/non-existent-route');
      assert.equal(prodNotFound.status, 404);
      assert.equal(prodNotFound.body.stack, undefined);

      const prodTooLarge = await request(app)
        .post('/api/v1/auth/login')
        .set('Content-Type', 'application/json')
        .send('{"x":"' + 'a'.repeat(1_150_000) + '"}');
      assert.equal(prodTooLarge.status, 413);
      assert.equal(prodTooLarge.body.stack, undefined);

      await assert.rejects(
        () =>
          runDemoSeed({
            nodeEnv: 'production',
            dairyId: dairyAId,
            adminId: dairyAId,
            encryptionKey: process.env.FIELD_ENCRYPTION_KEY!,
          }),
        /strictly blocked in production/i
      );
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }
  });
});

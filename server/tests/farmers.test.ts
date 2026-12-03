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
import { normalizeUtcDateKey } from '../src/utils/date';

describe('Farmer Management APIs, encryption, RBAC, and history preservation', () => {
  let mongoServer: MongoMemoryServer;
  const app = createApp({ clientOrigin: 'http://localhost:5173', loginRateLimitMax: 100 });

  const adminEmail = 'admin@dairy.test';
  const adminPassword = 'Str0ng!DairyAdmin#2026';
  const opEmail = 'operator@dairy.test';
  const opPassword = 'Oper@torStrongPass#2026';

  const savedEnv = { ...process.env };
  let adminToken = '';
  let operatorToken = '';
  let dairyId!: Types.ObjectId;
  let adminId!: Types.ObjectId;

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

    const seeded = await bootstrapAdmin({
      name: 'Chief Admin',
      email: adminEmail,
      password: adminPassword,
    });
    dairyId = new Types.ObjectId(seeded.dairyId);
    adminId = new Types.ObjectId(seeded.adminId);

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: adminPassword });
    adminToken = adminLogin.body.data.accessToken as string;

    await request(app)
      .post('/api/v1/auth/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Shift Operator',
        email: opEmail,
        password: opPassword,
        role: 'operator',
      });

    const opLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: opEmail, password: opPassword });
    operatorToken = opLogin.body.data.accessToken as string;
  });

  it('requires authentication and auto-generates unique farmer codes with optional/shared phones', async () => {
    const unauth = await request(app).get('/api/v1/farmers');
    assert.equal(unauth.status, 401);

    // 1. Optional blank phone -> FRM-0001
    const first = await request(app)
      .post('/api/v1/farmers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Suresh Patel',
        phone: '',
        villageOrAddress: 'East Dairy Road',
        milkTypes: ['cow'],
      });
    assert.equal(first.status, 201);
    assert.equal(first.body.data.farmer.farmerCode, 'FRM-0001');
    assert.equal(first.body.data.farmer.phone, undefined);
    assert.equal(first.body.data.warning, undefined);

    // 2. Shared household phone across two farmers -> FRM-0002 & FRM-0003
    const second = await request(app)
      .post('/api/v1/farmers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Ramesh Kumar',
        phone: '9876543210',
        villageOrAddress: 'Kaveri Nagar',
        milkTypes: ['cow', 'buffalo'],
      });
    assert.equal(second.status, 201);
    assert.equal(second.body.data.farmer.farmerCode, 'FRM-0002');

    const third = await request(app)
      .post('/api/v1/farmers')
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({
        name: 'Lakshmi Devi',
        phone: '9876543210',
        villageOrAddress: 'Kaveri Nagar',
        milkTypes: ['buffalo'],
      });
    assert.equal(third.status, 201);
    assert.equal(third.body.data.farmer.farmerCode, 'FRM-0003');
    assert.match(third.body.data.warning, /shared|linked/i);

    // Duplicate custom farmerCode rejected with 409
    const dupCode = await request(app)
      .post('/api/v1/farmers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerCode: 'FRM-0001',
        name: 'Duplicate',
        villageOrAddress: 'Nowhere',
        milkTypes: ['cow'],
      });
    assert.equal(dupCode.status, 409);

    // Dashboard farmer counts reflect real DB state
    const dash = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.deepEqual(dash.body.data.farmers, { total: 3, active: 3 });
  });

  it('encrypts bank details at rest, masks in list view, and enforces Admin-only access', async () => {
    // Operator blocked from sending bankDetails
    const opAttempt = await request(app)
      .post('/api/v1/farmers')
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({
        name: 'Blocked Bank',
        villageOrAddress: 'Block A',
        milkTypes: ['cow'],
        bankDetails: { accountNumber: '123456789012' },
      });
    assert.equal(opAttempt.status, 403);

    const created = await request(app)
      .post('/api/v1/farmers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Meena Kumari',
        phone: '9123456780',
        villageOrAddress: 'South Sector',
        milkTypes: ['cow'],
        bankDetails: {
          accountHolder: 'Meena Kumari',
          bankName: 'State Bank of India',
          accountNumber: '112233445566',
          ifscCode: 'SBIN0004321',
        },
      });
    assert.equal(created.status, 201);
    const farmerId = created.body.data.farmer.id as string;

    // DB stores encrypted value, not plaintext
    const dbFarmer = await Farmer.findById(farmerId).select('+bankDetails.accountNumberEncrypted');
    assert.ok(dbFarmer?.bankDetails?.accountNumberEncrypted?.startsWith('v1:'));
    assert.equal(dbFarmer?.bankDetails?.accountNumberLast4, '5566');

    // List endpoint returns masked account only for Admin, and omits bankDetails for Operator
    const adminList = await request(app)
      .get('/api/v1/farmers')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(adminList.body.data[0].bankDetails.accountNumberMasked, 'XXXXXX5566');
    assert.equal(adminList.body.data[0].bankDetails.accountNumber, undefined);

    const opList = await request(app)
      .get('/api/v1/farmers')
      .set('Authorization', `Bearer ${operatorToken}`);
    assert.equal(opList.body.data[0].bankDetails, undefined);

    // Detail endpoint decrypts for Admin and hides for Operator
    const adminDetail = await request(app)
      .get(`/api/v1/farmers/${farmerId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(adminDetail.body.data.farmer.bankDetails.accountNumber, '112233445566');

    const opDetail = await request(app)
      .get(`/api/v1/farmers/${farmerId}`)
      .set('Authorization', `Bearer ${operatorToken}`);
    assert.equal(opDetail.body.data.farmer.bankDetails, undefined);
  });

  it('supports search, status/milkType filters, pagination, and safe deactivation preserving history', async () => {
    const f1Res = await request(app)
      .post('/api/v1/farmers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Arun Verma', villageOrAddress: 'North Village', milkTypes: ['cow'] });
    const f1Id = f1Res.body.data.farmer.id as string;

    await request(app)
      .post('/api/v1/farmers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Bhavna Singh', villageOrAddress: 'West Hamlet', milkTypes: ['buffalo'] });

    await request(app)
      .post('/api/v1/farmers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Chetan Rao', villageOrAddress: 'East Block', milkTypes: ['cow', 'buffalo'] });

    // Seed collection & payment for Arun before deactivation
    const rate = await MilkRate.create({
      dairyId,
      milkType: 'cow',
      effectiveFrom: normalizeUtcDateKey('2026-01-01'),
      isActive: true,
      baseRatePaise: 4000,
      baseFatTenths: 35,
      baseSnfTenths: 85,
      fatStepPaise: 30,
      snfStepPaise: 20,
      minFatTenths: 20,
      maxFatTenths: 70,
      minSnfTenths: 65,
      maxSnfTenths: 105,
      minRatePaise: 2500,
      createdBy: adminId,
    });

    const todayKey = normalizeUtcDateKey(new Date());
    await MilkCollection.create({
      dairyId,
      farmer: new Types.ObjectId(f1Id),
      farmerCodeSnapshot: 'FRM-0001',
      farmerNameSnapshot: 'Arun Verma',
      collectionDate: todayKey,
      session: 'morning',
      milkType: 'cow',
      quantityCentilitres: 1000,
      fatTenths: 35,
      snfTenths: 85,
      ratePerLitrePaise: 4000,
      totalAmountPaise: 40000,
      rateRuleId: rate._id,
      pricingSnapshot: {
        baseRatePaise: 4000,
        baseFatTenths: 35,
        baseSnfTenths: 85,
        fatStepPaise: 30,
        snfStepPaise: 20,
        minRatePaise: 2500,
      },
      status: 'recorded',
      recordedBy: adminId,
    });

    await Payment.create({
      dairyId,
      paymentNumber: 'PAY-F1-01',
      idempotencyKey: 'idem-f1-01',
      farmer: new Types.ObjectId(f1Id),
      amountPaise: 15000,
      paymentDate: todayKey,
      method: 'cash',
      status: 'completed',
      recordedBy: adminId,
    });

    // Operator cannot deactivate farmer
    const opDeact = await request(app)
      .patch(`/api/v1/farmers/${f1Id}/status`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ status: 'inactive' });
    assert.equal(opDeact.status, 403);

    // Admin deactivates Arun
    const adminDeact = await request(app)
      .patch(`/api/v1/farmers/${f1Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'inactive' });
    assert.equal(adminDeact.status, 200);
    assert.equal(adminDeact.body.data.status, 'inactive');

    // Dashboard reflects 3 total, 2 active
    const dash = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.deepEqual(dash.body.data.farmers, { total: 3, active: 2 });

    // Search + filter + pagination
    const inactiveList = await request(app)
      .get('/api/v1/farmers?status=inactive')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(inactiveList.body.data.length, 1);
    assert.equal(inactiveList.body.data[0].farmerCode, 'FRM-0001');

    const buffaloSearch = await request(app)
      .get('/api/v1/farmers?milkType=buffalo&limit=1&page=1')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(buffaloSearch.body.data.length, 1);
    assert.equal(buffaloSearch.body.meta.total, 2);
    assert.equal(buffaloSearch.body.meta.totalPages, 2);

    // Detail still preserves collections & payments after deactivation
    const detail = await request(app)
      .get(`/api/v1/farmers/${f1Id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(detail.status, 200);
    assert.deepEqual(detail.body.data.summary, {
      totalCollectionsCount: 1,
      totalLitresCentilitres: 1000,
      totalEarnedPaise: 40000,
      totalPaidPaise: 15000,
      pendingBalancePaise: 25000,
    });
    assert.equal(detail.body.data.recentCollections.length, 1);
    assert.equal(detail.body.data.recentPayments.length, 1);

    // Operator detail hides financial ledger totals & payments
    const opDetail = await request(app)
      .get(`/api/v1/farmers/${f1Id}`)
      .set('Authorization', `Bearer ${operatorToken}`);
    assert.equal(opDetail.body.data.summary.totalEarnedPaise, null);
    assert.equal(opDetail.body.data.recentPayments.length, 0);

    // Admin updates profile & reactivates
    const updateRes = await request(app)
      .patch(`/api/v1/farmers/${f1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ villageOrAddress: 'North Village Block 2', notes: 'Morning priority' });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.data.farmer.villageOrAddress, 'North Village Block 2');

    const reactivateRes = await request(app)
      .patch(`/api/v1/farmers/${f1Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'active' });
    assert.equal(reactivateRes.status, 200);
    assert.equal(reactivateRes.body.data.status, 'active');
  });
});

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

describe('Dashboard summary aggregation API', () => {
  let mongoServer: MongoMemoryServer;
  const app = createApp({ clientOrigin: 'http://localhost:5173', loginRateLimitMax: 100 });

  const adminEmail = 'admin@dairy.test';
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
  });

  it('requires authentication and returns real zeroed empty state when no collections exist', async () => {
    const unauth = await request(app).get('/api/v1/dashboard/summary');
    assert.equal(unauth.status, 401);

    await bootstrapAdmin({
      name: 'Chief Admin',
      email: adminEmail,
      password: adminPassword,
      dairyName: 'Sunrise Dairy Center',
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: adminPassword });
    const token = loginRes.body.data.accessToken as string;

    const summaryRes = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${token}`);

    assert.equal(summaryRes.status, 200);
    assert.equal(summaryRes.body.data.dairy.dairyName, 'Sunrise Dairy Center');
    assert.deepEqual(summaryRes.body.data.farmers, { total: 0, active: 0 });
    assert.deepEqual(summaryRes.body.data.today, {
      totalCentilitres: 0,
      morningCentilitres: 0,
      eveningCentilitres: 0,
      totalAmountPaise: 0,
      entryCount: 0,
    });
    assert.deepEqual(summaryRes.body.data.financials, {
      totalPayablePaise: 0,
      totalPaidPaise: 0,
      pendingBalancePaise: 0,
    });
    assert.deepEqual(summaryRes.body.data.dailyTrend, []);
    assert.deepEqual(summaryRes.body.data.monthlyPerformance, []);
    assert.deepEqual(summaryRes.body.data.recentCollections, []);
  });

  it('aggregates integer centilitres and paise accurately and hides financials from operators', async () => {
    const seeded = await bootstrapAdmin({
      name: 'Chief Admin',
      email: adminEmail,
      password: adminPassword,
    });
    const dairyId = new Types.ObjectId(seeded.dairyId);
    const adminId = new Types.ObjectId(seeded.adminId);

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: adminPassword });
    const adminToken = adminLogin.body.data.accessToken as string;

    const opPassword = 'Oper@torStrongPass#2026';
    await request(app)
      .post('/api/v1/auth/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Operator',
        email: 'op@dairy.test',
        password: opPassword,
        role: 'operator',
      });

    const opLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'op@dairy.test', password: opPassword });
    const opToken = opLogin.body.data.accessToken as string;

    const [activeFarmer, inactiveFarmer] = await Farmer.create([
      {
        dairyId,
        farmerCode: 'FRM-0001',
        name: 'Ramesh',
        villageOrAddress: 'Block A',
        joiningDate: normalizeUtcDateKey('2026-01-01'),
        milkTypes: ['cow', 'buffalo'],
        status: 'active',
      },
      {
        dairyId,
        farmerCode: 'FRM-0002',
        name: 'Kiran',
        villageOrAddress: 'Block B',
        joiningDate: normalizeUtcDateKey('2026-01-01'),
        milkTypes: ['cow'],
        status: 'inactive',
      },
    ]);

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
    const snapshot = {
      baseRatePaise: 4000,
      baseFatTenths: 35,
      baseSnfTenths: 85,
      fatStepPaise: 30,
      snfStepPaise: 20,
      minRatePaise: 2500,
    };

    await MilkCollection.create([
      {
        dairyId,
        farmer: activeFarmer!._id,
        farmerCodeSnapshot: activeFarmer!.farmerCode,
        farmerNameSnapshot: activeFarmer!.name,
        collectionDate: todayKey,
        session: 'morning',
        milkType: 'cow',
        quantityCentilitres: 1050,
        fatTenths: 35,
        snfTenths: 85,
        ratePerLitrePaise: 4000,
        totalAmountPaise: 42000,
        rateRuleId: rate._id,
        pricingSnapshot: snapshot,
        status: 'recorded',
        recordedBy: adminId,
      },
      {
        dairyId,
        farmer: activeFarmer!._id,
        farmerCodeSnapshot: activeFarmer!.farmerCode,
        farmerNameSnapshot: activeFarmer!.name,
        collectionDate: todayKey,
        session: 'evening',
        milkType: 'buffalo',
        quantityCentilitres: 500,
        fatTenths: 60,
        snfTenths: 90,
        ratePerLitrePaise: 5400,
        totalAmountPaise: 27000,
        rateRuleId: rate._id,
        pricingSnapshot: snapshot,
        status: 'recorded',
        recordedBy: adminId,
      },
      {
        // Voided entry must NOT be counted
        dairyId,
        farmer: inactiveFarmer!._id,
        farmerCodeSnapshot: inactiveFarmer!.farmerCode,
        farmerNameSnapshot: inactiveFarmer!.name,
        collectionDate: todayKey,
        session: 'morning',
        milkType: 'cow',
        quantityCentilitres: 9999,
        fatTenths: 35,
        snfTenths: 85,
        ratePerLitrePaise: 4000,
        totalAmountPaise: 399960,
        rateRuleId: rate._id,
        pricingSnapshot: snapshot,
        status: 'voided',
        voidReason: 'Test voided record',
        recordedBy: adminId,
      },
    ]);

    await Payment.create([
      {
        dairyId,
        paymentNumber: 'PAY-0001',
        idempotencyKey: 'idem-dash-1',
        farmer: activeFarmer!._id,
        amountPaise: 20000,
        paymentDate: todayKey,
        method: 'cash',
        status: 'completed',
        recordedBy: adminId,
      },
      {
        // Reversed payment must NOT reduce pending balance
        dairyId,
        paymentNumber: 'PAY-0002',
        idempotencyKey: 'idem-dash-2',
        farmer: activeFarmer!._id,
        amountPaise: 15000,
        paymentDate: todayKey,
        method: 'cash',
        status: 'reversed',
        reversalReason: 'Duplicate check',
        recordedBy: adminId,
      },
    ]);

    const adminRes = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(adminRes.status, 200);
    assert.deepEqual(adminRes.body.data.farmers, { total: 2, active: 1 });
    assert.deepEqual(adminRes.body.data.today, {
      totalCentilitres: 1550,
      morningCentilitres: 1050,
      eveningCentilitres: 500,
      totalAmountPaise: 69000,
      entryCount: 2,
    });
    assert.deepEqual(adminRes.body.data.financials, {
      totalPayablePaise: 69000,
      totalPaidPaise: 20000,
      pendingBalancePaise: 49000,
    });
    assert.equal(adminRes.body.data.dailyTrend.length, 1);
    assert.equal(adminRes.body.data.monthlyPerformance.length, 1);
    assert.equal(adminRes.body.data.recentCollections.length, 2);

    // Operator sees operational metrics only; financials is null
    const opRes = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${opToken}`);
    assert.equal(opRes.status, 200);
    assert.equal(opRes.body.data.financials, null);
    assert.equal(opRes.body.data.today.totalCentilitres, 1550);
  });

  it('decreases active suppliers immediately on deactivation and restores on reactivation while preserving total farmers', async () => {
    await bootstrapAdmin({
      name: 'Chief Admin',
      email: adminEmail,
      password: adminPassword,
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: adminPassword });
    const token = loginRes.body.data.accessToken as string;

    const f1 = await request(app)
      .post('/api/v1/farmers')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Farmer A', villageOrAddress: 'Village A', milkTypes: ['cow'] });
    const f2 = await request(app)
      .post('/api/v1/farmers')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Farmer B', villageOrAddress: 'Village B', milkTypes: ['buffalo'] });

    const f1Id = f1.body.data.farmer.id as string;
    assert.equal(f2.status, 201);

    // 1. Initial state: 2 total, 2 active; no-store cache headers enforced
    const initialDash = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(initialDash.status, 200);
    assert.match(initialDash.headers['cache-control'] ?? '', /no-store/);
    assert.equal(initialDash.headers['etag'], undefined);
    assert.deepEqual(initialDash.body.data.farmers, { total: 2, active: 2 });

    // 2. Deactivate Farmer A -> total stays 2, active drops to 1
    const deactivateRes = await request(app)
      .patch(`/api/v1/farmers/${f1Id}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'inactive' });
    assert.equal(deactivateRes.status, 200);
    assert.equal(deactivateRes.body.data.status, 'inactive');

    const dbFarmerAfterDeactivate = await Farmer.findById(f1Id).lean();
    assert.equal(dbFarmerAfterDeactivate?.status, 'inactive');

    const dashAfterDeactivate = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${token}`);
    assert.deepEqual(dashAfterDeactivate.body.data.farmers, { total: 2, active: 1 });

    // 3. Reactivate Farmer A -> total stays 2, active returns to 2
    const reactivateRes = await request(app)
      .patch(`/api/v1/farmers/${f1Id}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'active' });
    assert.equal(reactivateRes.status, 200);
    assert.equal(reactivateRes.body.data.status, 'active');

    const dashAfterReactivate = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${token}`);
    assert.deepEqual(dashAfterReactivate.body.data.farmers, { total: 2, active: 2 });
  });
});

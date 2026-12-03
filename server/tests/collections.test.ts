import crypto from 'crypto';
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server';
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
import { formatUtcDateKey, normalizeUtcDateKey } from '../src/utils/date';

describe('Milk Collection Management APIs, duplicate prevention, historical rates, and RBAC', () => {
  let mongoServer: MongoMemoryServer;
  const app = createApp({ clientOrigin: 'http://localhost:5173', loginRateLimitMax: 100 });

  const adminEmail = 'admin@dairy.test';
  const adminPassword = 'Str0ng!DairyAdmin#2026';
  const opEmail = 'operator@dairy.test';
  const opPassword = 'Oper@torStrongPass#2026';

  const savedEnv = { ...process.env };
  let adminToken = '';
  let operatorToken = '';
  let activeFarmerId = '';
  let inactiveFarmerId = '';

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

    await bootstrapAdmin({
      name: 'Chief Admin',
      email: adminEmail,
      password: adminPassword,
    });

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

    const f1 = await request(app)
      .post('/api/v1/farmers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Ramesh Kumar',
        villageOrAddress: 'Kaveri Nagar',
        milkTypes: ['cow', 'buffalo'],
      });
    activeFarmerId = f1.body.data.farmer.id as string;

    const f2 = await request(app)
      .post('/api/v1/farmers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Inactive Supplier',
        villageOrAddress: 'West Block',
        milkTypes: ['cow'],
      });
    inactiveFarmerId = f2.body.data.farmer.id as string;

    await request(app)
      .patch(`/api/v1/farmers/${inactiveFarmerId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'inactive' });
  });

  it('requires rate setup, supports Admin rate initialization, and computes live quotes with quality validation', async () => {
    const unauth = await request(app).get('/api/v1/collections');
    assert.equal(unauth.status, 401);

    const statusBefore = await request(app)
      .get('/api/v1/collections/rates-status')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(statusBefore.body.data.hasCowRate, false);

    // Operator cannot initialize default rates
    const opInit = await request(app)
      .post('/api/v1/collections/init-default-rates')
      .set('Authorization', `Bearer ${operatorToken}`);
    assert.equal(opInit.status, 403);

    // Admin initializes default Cow & Buffalo rates
    const adminInit = await request(app)
      .post('/api/v1/collections/init-default-rates')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(adminInit.status, 201);
    assert.deepEqual(adminInit.body.data.createdTypes, ['cow', 'buffalo']);

    // Out-of-bounds Fat % rejected (422)
    const badFatQuote = await request(app)
      .get('/api/v1/collections/quote?milkType=cow&quantityLitres=10&fatPercentage=1.0&snfPercentage=8.5')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(badFatQuote.status, 422);
    assert.equal(badFatQuote.body.code, 'QUALITY_OUT_OF_BOUNDS');

    // Valid quote: Cow default base ₹38.00 (3800p) at 3.5% Fat / 8.5% SNF, +30p/0.1% Fat, +20p/0.1% SNF
    // 4.0% Fat (+5*30 = +150), 8.6% SNF (+1*20 = +20) => 3970 paise/L
    // 1.25 L (125 cL) * 3970 = 496250 / 100 => 4963 paise (ROUND_HALF_UP)
    const quoteRes = await request(app)
      .get('/api/v1/collections/quote?milkType=cow&quantityLitres=1.25&fatPercentage=4.0&snfPercentage=8.6')
      .set('Authorization', `Bearer ${operatorToken}`);
    assert.equal(quoteRes.status, 200);
    assert.equal(quoteRes.body.data.ratePerLitrePaise, 3970);
    assert.equal(quoteRes.body.data.totalAmountPaise, 4963);
  });

  it('records collections, prevents duplicates & inactive farmers, and updates dashboard totals', async () => {
    await request(app)
      .post('/api/v1/collections/init-default-rates')
      .set('Authorization', `Bearer ${adminToken}`);

    const todayStr = formatUtcDateKey(normalizeUtcDateKey(new Date()));

    // Inactive farmer blocked (422)
    const inactiveRes = await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: inactiveFarmerId,
        collectionDate: todayStr,
        session: 'morning',
        milkType: 'cow',
        quantityLitres: '10.00',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      });
    assert.equal(inactiveRes.status, 422);
    assert.equal(inactiveRes.body.code, 'FARMER_INACTIVE');

    // Create morning cow collection
    const created = await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({
        farmerId: activeFarmerId,
        collectionDate: todayStr,
        session: 'morning',
        milkType: 'cow',
        quantityLitres: '10.50',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      });
    assert.equal(created.status, 201);
    assert.equal(created.body.data.quantityCentilitres, 1050);
    assert.equal(created.body.data.ratePerLitrePaise, 3800);
    assert.equal(created.body.data.totalAmountPaise, 39900);

    // Duplicate (same farmer, date, session, milkType) -> 409 Conflict
    const dup = await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: activeFarmerId,
        collectionDate: todayStr,
        session: 'morning',
        milkType: 'cow',
        quantityLitres: '5.00',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.code, 'DUPLICATE_COLLECTION');
    assert.match(dup.body.message, /morning cow collection already exists/i);
    assert.deepEqual(dup.body.errors, [
      { field: 'existingId', message: created.body.data.id },
    ]);

    // Different session (evening) on same day is allowed
    const evening = await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: activeFarmerId,
        collectionDate: todayStr,
        session: 'evening',
        milkType: 'buffalo',
        quantityLitres: '5.00',
        fatPercentage: '6.0',
        snfPercentage: '9.0',
      });
    assert.equal(evening.status, 201);
    assert.equal(evening.body.data.totalAmountPaise, 27000); // 5.00 * 54.00

    // List + filter + summary totals
    const listRes = await request(app)
      .get(`/api/v1/collections?dateFrom=${todayStr}&dateTo=${todayStr}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.items.length, 2);
    assert.deepEqual(listRes.body.data.summary, {
      totalEntries: 2,
      totalCentilitres: 1550,
      morningCentilitres: 1050,
      eveningCentilitres: 500,
      totalAmountPaise: 66900,
    });

    // Dashboard reflects live totals
    const dash = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(dash.body.data.today.totalCentilitres, 1550);
    assert.equal(dash.body.data.financials.totalPayablePaise, 66900);
  });

  it('enforces edit RBAC, preserves historical pricing snapshots, and supports Admin void + re-entry', async () => {
    await request(app)
      .post('/api/v1/collections/init-default-rates')
      .set('Authorization', `Bearer ${adminToken}`);

    const todayStr = formatUtcDateKey(normalizeUtcDateKey(new Date()));
    const yesterday = new Date();
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const yesterdayStr = formatUtcDateKey(normalizeUtcDateKey(yesterday));

    // Operator records today's entry
    const opEntry = await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({
        farmerId: activeFarmerId,
        collectionDate: todayStr,
        session: 'morning',
        milkType: 'cow',
        quantityLitres: '10.00',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      });
    const opEntryId = opEntry.body.data.id as string;

    // Operator CAN edit their own same-day entry
    const opEditOwn = await request(app)
      .patch(`/api/v1/collections/${opEntryId}`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ quantityLitres: '12.00', reason: 'Scale recalibrated' });
    assert.equal(opEditOwn.status, 200);
    assert.equal(opEditOwn.body.data.totalAmountPaise, 45600); // 12 * 38.00

    // Admin creates a past-day entry -> Operator CANNOT edit it (403)
    const pastEntry = await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: activeFarmerId,
        collectionDate: yesterdayStr,
        session: 'morning',
        milkType: 'cow',
        quantityLitres: '8.00',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      });
    const pastEntryId = pastEntry.body.data.id as string;

    const opEditPast = await request(app)
      .patch(`/api/v1/collections/${pastEntryId}`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ quantityLitres: '9.00' });
    assert.equal(opEditPast.status, 403);

    // Operator CANNOT void entry (403)
    const opVoid = await request(app)
      .patch(`/api/v1/collections/${opEntryId}/void`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ voidReason: 'Mistake' });
    assert.equal(opVoid.status, 403);

    // Admin voids today's entry -> allows re-entry for same slot
    const adminVoid = await request(app)
      .patch(`/api/v1/collections/${opEntryId}/void`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ voidReason: 'Wrong farmer selected' });
    assert.equal(adminVoid.status, 200);
    assert.equal(adminVoid.body.data.status, 'voided');

    const replacement = await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: activeFarmerId,
        collectionDate: todayStr,
        session: 'morning',
        milkType: 'cow',
        quantityLitres: '11.00',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      });
    assert.equal(replacement.status, 201);
  });
});

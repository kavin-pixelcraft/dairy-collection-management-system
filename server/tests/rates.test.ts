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
import { listMilkRates } from '../src/services/rateCalculationService';
import { formatUtcDateKey, normalizeUtcDateKey } from '../src/utils/date';

describe('Configurable Milk Pricing Engine, Rate Chart Matrix, and Historical Preservation', () => {
  let mongoServer: MongoMemoryServer;
  const app = createApp({ clientOrigin: 'http://localhost:5173', loginRateLimitMax: 100 });

  const adminEmail = 'admin@dairy.test';
  const adminPassword = 'Str0ng!DairyAdmin#2026';
  const opEmail = 'operator@dairy.test';
  const opPassword = 'Oper@torStrongPass#2026';

  const savedEnv = { ...process.env };
  let adminToken = '';
  let operatorToken = '';
  let farmerId = '';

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

    const fRes = await request(app)
      .post('/api/v1/farmers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Sita Devi',
        villageOrAddress: 'North Dairy Block',
        milkTypes: ['cow', 'buffalo'],
      });
    farmerId = fRes.body.data.farmer.id as string;
  });

  it('enforces RBAC and quality/floor validation when configuring milk rates', async () => {
    const unauth = await request(app).get('/api/v1/rates');
    assert.equal(unauth.status, 401);

    const opPublish = await request(app)
      .post('/api/v1/rates')
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({
        milkType: 'cow',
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
    assert.equal(opPublish.status, 403);

    // Reject minRatePerLitre > baseRate
    const invalidFloor = await request(app)
      .post('/api/v1/rates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        milkType: 'cow',
        baseRate: '30.00',
        baseFat: '3.5',
        baseSnf: '8.5',
        fatStepRate: '0.30',
        snfStepRate: '0.20',
        minFat: '2.0',
        maxFat: '7.0',
        minSnf: '6.5',
        maxSnf: '10.5',
        minRatePerLitre: '35.00',
      });
    assert.equal(invalidFloor.status, 400);

    // Reject baseFat outside [minFat, maxFat]
    const invalidBounds = await request(app)
      .post('/api/v1/rates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        milkType: 'cow',
        baseRate: '40.00',
        baseFat: '8.0',
        baseSnf: '8.5',
        fatStepRate: '0.30',
        snfStepRate: '0.20',
        minFat: '2.0',
        maxFat: '7.0',
        minSnf: '6.5',
        maxSnf: '10.5',
        minRatePerLitre: '25.00',
      });
    assert.equal(invalidBounds.status, 400);
  });

  it('publishes Cow & Buffalo rate policies, generates matrix, and preserves historical collection rates', async () => {
    const todayStr = formatUtcDateKey(normalizeUtcDateKey(new Date()));

    // 1. Publish Cow Rate v1: ₹38.00 at 3.5/8.5, +0.30/0.1% Fat, +0.20/0.1% SNF, floor ₹25.00
    const cowV1 = await request(app)
      .post('/api/v1/rates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        milkType: 'cow',
        effectiveFrom: todayStr,
        baseRate: '38.00',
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
    assert.equal(cowV1.status, 201);
    assert.equal(cowV1.body.data.baseRatePaise, 3800);

    // 2. Record a Cow collection under v1 (10.00 L @ 3.5/8.5 = ₹380.00)
    const col1 = await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId,
        collectionDate: todayStr,
        session: 'morning',
        milkType: 'cow',
        quantityLitres: '10.00',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      });
    assert.equal(col1.status, 201);
    const col1Id = col1.body.data.id as string;
    assert.equal(col1.body.data.ratePerLitrePaise, 3800);
    assert.equal(col1.body.data.totalAmountPaise, 38000);

    // 3. Publish Cow Rate v2: ₹45.00 base rate
    const cowV2 = await request(app)
      .post('/api/v1/rates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        milkType: 'cow',
        effectiveFrom: todayStr,
        baseRate: '45.00',
        baseFat: '3.5',
        baseSnf: '8.5',
        fatStepRate: '0.35',
        snfStepRate: '0.25',
        minFat: '2.0',
        maxFat: '7.0',
        minSnf: '6.5',
        maxSnf: '10.5',
        minRatePerLitre: '30.00',
      });
    assert.equal(cowV2.status, 201);

    // Verify historical collection col1 is UNCHANGED
    const col1AfterRateChange = await request(app)
      .get(`/api/v1/collections/${col1Id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(col1AfterRateChange.body.data.ratePerLitrePaise, 3800);
    assert.equal(col1AfterRateChange.body.data.totalAmountPaise, 38000);
    assert.equal(col1AfterRateChange.body.data.pricingSnapshot.baseRatePaise, 3800);

    // Editing col1 quantity preserves its historical v1 rate rule (12.00 * 38.00 = 456.00)
    const col1Edited = await request(app)
      .patch(`/api/v1/collections/${col1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ quantityLitres: '12.00' });
    assert.equal(col1Edited.status, 200);
    assert.equal(col1Edited.body.data.ratePerLitrePaise, 3800);
    assert.equal(col1Edited.body.data.totalAmountPaise, 45600);

    // New evening collection automatically uses Cow Rate v2 (₹45.00)
    const col2 = await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId,
        collectionDate: todayStr,
        session: 'evening',
        milkType: 'cow',
        quantityLitres: '5.00',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      });
    assert.equal(col2.status, 201);
    assert.equal(col2.body.data.ratePerLitrePaise, 4500);
    assert.equal(col2.body.data.totalAmountPaise, 22500);

    // Operator can read rate list (1 active + 1 historical) & matrix
    const listRes = await request(app)
      .get('/api/v1/rates?milkType=cow')
      .set('Authorization', `Bearer ${operatorToken}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.active.cow.baseRatePaise, 4500);
    assert.equal(listRes.body.data.history.length, 2);

    const matrixRes = await request(app)
      .get('/api/v1/rates/matrix?milkType=cow')
      .set('Authorization', `Bearer ${operatorToken}`);
    assert.equal(matrixRes.status, 200);
    assert.ok(matrixRes.body.data.fatLevelsTenths.includes(35));
    assert.ok(matrixRes.body.data.snfLevelsTenths.includes(85));
    const fatIdx = matrixRes.body.data.fatLevelsTenths.indexOf(35);
    const snfIdx = matrixRes.body.data.snfLevelsTenths.indexOf(85);
    assert.equal(matrixRes.body.data.cells[fatIdx][snfIdx], 4500);
  });

  it('supports future-effective scheduled rates without overriding today rate', async () => {
    const todayKey = normalizeUtcDateKey(new Date());
    const todayStr = formatUtcDateKey(todayKey);
    const tomorrow = new Date(todayKey);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const tomorrowStr = formatUtcDateKey(tomorrow);

    // Current Buffalo rate: ₹54.00
    await request(app)
      .post('/api/v1/rates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        milkType: 'buffalo',
        effectiveFrom: todayStr,
        baseRate: '54.00',
        baseFat: '6.0',
        baseSnf: '9.0',
        fatStepRate: '0.40',
        snfStepRate: '0.25',
        minFat: '4.0',
        maxFat: '12.0',
        minSnf: '7.0',
        maxSnf: '11.5',
        minRatePerLitre: '35.00',
      });

    // Future Buffalo rate starting tomorrow: ₹58.00
    await request(app)
      .post('/api/v1/rates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        milkType: 'buffalo',
        effectiveFrom: tomorrowStr,
        baseRate: '58.00',
        baseFat: '6.0',
        baseSnf: '9.0',
        fatStepRate: '0.40',
        snfStepRate: '0.25',
        minFat: '4.0',
        maxFat: '12.0',
        minSnf: '7.0',
        maxSnf: '11.5',
        minRatePerLitre: '35.00',
      });

    const quoteToday = await request(app)
      .get(`/api/v1/collections/quote?milkType=buffalo&collectionDate=${todayStr}&quantityLitres=1&fatPercentage=6.0&snfPercentage=9.0`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(quoteToday.body.data.ratePerLitrePaise, 5400);

    const quoteTomorrow = await request(app)
      .get(`/api/v1/collections/quote?milkType=buffalo&collectionDate=${tomorrowStr}&quantityLitres=1&fatPercentage=6.0&snfPercentage=9.0`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(quoteTomorrow.body.data.ratePerLitrePaise, 5800);
  });

  it('transitions policyStatus (Active/Scheduled/Historical) and quote rules cleanly before, on, and after effectiveFrom without mutating collection snapshots', async () => {
    const todayKey = normalizeUtcDateKey(new Date());
    const todayStr = formatUtcDateKey(todayKey);

    const tomorrowKey = new Date(todayKey);
    tomorrowKey.setUTCDate(tomorrowKey.getUTCDate() + 1);
    const tomorrowStr = formatUtcDateKey(tomorrowKey);

    const dayAfterKey = new Date(todayKey);
    dayAfterKey.setUTCDate(dayAfterKey.getUTCDate() + 2);
    const dayAfterStr = formatUtcDateKey(dayAfterKey);

    // Publish current Cow rule (₹38.00)
    const currentRuleRes = await request(app)
      .post('/api/v1/rates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        milkType: 'cow',
        effectiveFrom: todayStr,
        baseRate: '38.00',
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
    assert.equal(currentRuleRes.status, 201);
    const currentRuleId = currentRuleRes.body.data.id as string;
    assert.equal(currentRuleRes.body.data.policyStatus, 'active');

    // Record existing collection under today's ₹38.00 rule
    const existingColRes = await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId,
        collectionDate: todayStr,
        session: 'morning',
        milkType: 'cow',
        quantityLitres: '10.00',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      });
    assert.equal(existingColRes.status, 201);
    const existingColId = existingColRes.body.data.id as string;

    // Schedule future Cow rule (₹40.00 effective tomorrow)
    const scheduledRuleRes = await request(app)
      .post('/api/v1/rates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        milkType: 'cow',
        effectiveFrom: tomorrowStr,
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
    assert.equal(scheduledRuleRes.status, 201);
    const scheduledRuleId = scheduledRuleRes.body.data.id as string;
    assert.equal(scheduledRuleRes.body.data.policyStatus, 'scheduled');

    // 1. Before effective date (today): Policy History shows Scheduled vs Active
    const ratesTodayRes = await request(app)
      .get('/api/v1/rates?milkType=cow')
      .set('Authorization', `Bearer ${operatorToken}`);
    assert.equal(ratesTodayRes.status, 200);
    assert.equal(ratesTodayRes.body.data.active.cow.id, currentRuleId);
    assert.equal(ratesTodayRes.body.data.active.cow.policyStatus, 'active');

    const scheduledEntryToday = ratesTodayRes.body.data.history.find(
      (r: { id: string }) => r.id === scheduledRuleId
    );
    const currentEntryToday = ratesTodayRes.body.data.history.find(
      (r: { id: string }) => r.id === currentRuleId
    );
    assert.equal(scheduledEntryToday.policyStatus, 'scheduled');
    assert.equal(currentEntryToday.policyStatus, 'active');

    // Before effective date: quote selects ₹38.00 rule
    const quoteBefore = await request(app)
      .get(`/api/v1/collections/quote?milkType=cow&collectionDate=${todayStr}&quantityLitres=10.00&fatPercentage=3.5&snfPercentage=8.5`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(quoteBefore.status, 200);
    assert.equal(quoteBefore.body.data.rateRuleId, currentRuleId);
    assert.equal(quoteBefore.body.data.ratePerLitrePaise, 3800);
    assert.equal(quoteBefore.body.data.pricingSnapshot.baseRatePaise, 3800);

    // 2. On effective date (tomorrow): quote selects ₹40.00 rule
    const quoteOnDate = await request(app)
      .get(`/api/v1/collections/quote?milkType=cow&collectionDate=${tomorrowStr}&quantityLitres=10.00&fatPercentage=3.5&snfPercentage=8.5`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(quoteOnDate.status, 200);
    assert.equal(quoteOnDate.body.data.rateRuleId, scheduledRuleId);
    assert.equal(quoteOnDate.body.data.ratePerLitrePaise, 4000);
    assert.equal(quoteOnDate.body.data.pricingSnapshot.baseRatePaise, 4000);

    // 3. After effective date (day after tomorrow): quote continues selecting ₹40.00 rule
    const quoteAfter = await request(app)
      .get(`/api/v1/collections/quote?milkType=cow&collectionDate=${dayAfterStr}&quantityLitres=10.00&fatPercentage=3.5&snfPercentage=8.5`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(quoteAfter.status, 200);
    assert.equal(quoteAfter.body.data.rateRuleId, scheduledRuleId);
    assert.equal(quoteAfter.body.data.ratePerLitrePaise, 4000);
    assert.equal(quoteAfter.body.data.pricingSnapshot.baseRatePaise, 4000);

    // Policy History transitions automatically on & after effectiveFrom
    const dairy = await DairySettings.findOne({});
    assert.ok(dairy);
    const ratesOnDate = await listMilkRates(dairy._id, 'cow', tomorrowKey);
    assert.equal(ratesOnDate.active.cow?.id, scheduledRuleId);
    assert.equal(ratesOnDate.active.cow?.policyStatus, 'active');
    assert.equal(
      ratesOnDate.history.find((r) => r.id === scheduledRuleId)?.policyStatus,
      'active'
    );
    assert.equal(
      ratesOnDate.history.find((r) => r.id === currentRuleId)?.policyStatus,
      'historical'
    );

    const ratesAfterDate = await listMilkRates(dairy._id, 'cow', dayAfterKey);
    assert.equal(ratesAfterDate.active.cow?.id, scheduledRuleId);
    assert.equal(
      ratesAfterDate.history.find((r) => r.id === scheduledRuleId)?.policyStatus,
      'active'
    );
    assert.equal(
      ratesAfterDate.history.find((r) => r.id === currentRuleId)?.policyStatus,
      'historical'
    );

    // 4. Existing collection snapshot remains completely unchanged
    const existingColAfter = await request(app)
      .get(`/api/v1/collections/${existingColId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(existingColAfter.status, 200);
    assert.equal(existingColAfter.body.data.rateRuleId, currentRuleId);
    assert.equal(existingColAfter.body.data.ratePerLitrePaise, 3800);
    assert.equal(existingColAfter.body.data.totalAmountPaise, 38000);
    assert.equal(existingColAfter.body.data.pricingSnapshot.baseRatePaise, 3800);
  });
});

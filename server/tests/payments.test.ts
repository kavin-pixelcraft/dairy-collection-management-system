import crypto from 'crypto';
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { createApp } from '../src/app';
import { connectDatabase, disconnectDatabase, supportsTransactions } from '../src/config/database';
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

describe('Phase 8 Payment Management, Integer Ledger, Idempotency & Atomic Reversals', () => {
  let mongoServer: MongoMemoryServer;
  const app = createApp({ clientOrigin: 'http://localhost:5173', loginRateLimitMax: 100 });

  const adminEmail = 'admin@dairy.test';
  const adminPassword = 'Str0ng!DairyAdmin#2026';
  const opEmail = 'operator@dairy.test';
  const opPassword = 'Oper@torStrongPass#2026';

  const savedEnv = { ...process.env };
  let adminToken = '';
  let operatorToken = '';
  let farmer1Id = '';
  let farmer2Id = '';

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

    const f1Res = await request(app)
      .post('/api/v1/farmers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Kaveri Patil',
        villageOrAddress: 'East Canal Road',
        milkTypes: ['cow'],
      });
    farmer1Id = f1Res.body.data.farmer.id as string;

    const f2Res = await request(app)
      .post('/api/v1/farmers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Suresh Gowda',
        villageOrAddress: 'South Hill Farm',
        milkTypes: ['cow'],
      });
    farmer2Id = f2Res.body.data.farmer.id as string;
  });

  it('enforces strict Admin-only RBAC across all payment, ledger, statement, and reversal endpoints', async () => {
    const fakeId = new crypto.randomBytes(12).toString('hex');

    const unauth = await request(app).get('/api/v1/payments');
    assert.equal(unauth.status, 401);

    const checks = await Promise.all([
      request(app).get('/api/v1/payments').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/payments/ledger').set('Authorization', `Bearer ${operatorToken}`),
      request(app)
        .get(`/api/v1/payments/farmers/${farmer1Id}/statement`)
        .set('Authorization', `Bearer ${operatorToken}`),
      request(app).get(`/api/v1/payments/${fakeId}`).set('Authorization', `Bearer ${operatorToken}`),
      request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${operatorToken}`)
        .send({
          farmerId: farmer1Id,
          amount: '100.00',
          paymentDate: '2026-12-03',
          method: 'cash',
          idempotencyKey: crypto.randomUUID(),
        }),
      request(app)
        .post(`/api/v1/payments/${fakeId}/reverse`)
        .set('Authorization', `Bearer ${operatorToken}`)
        .send({ reversalReason: 'Unauthorized reversal attempt' }),
    ]);

    for (const res of checks) {
      assert.equal(res.status, 403);
      assert.equal(res.body.code, 'INSUFFICIENT_PERMISSIONS');
    }
  });

  it('tracks exact integer-paise farmer ledger, blocks overpayment, validates bank transfer ref, and syncs Dashboard', async () => {
    const todayStr = formatUtcDateKey(normalizeUtcDateKey(new Date()));

    // 12.55 L * 40.00 = 50200 paise (₹502.00); 5.33 L * 40.00 = 21320 paise (₹213.20) => total 71520 paise (₹715.20)
    const c1 = await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmer1Id,
        collectionDate: todayStr,
        session: 'morning',
        milkType: 'cow',
        quantityLitres: '12.55',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      });
    assert.equal(c1.status, 201);
    assert.equal(c1.body.data.totalAmountPaise, 50200);

    const c2 = await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmer1Id,
        collectionDate: todayStr,
        session: 'evening',
        milkType: 'cow',
        quantityLitres: '5.33',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      });
    assert.equal(c2.status, 201);
    assert.equal(c2.body.data.totalAmountPaise, 21320);

    // Ledger shows 71520 paise pending
    const ledgerBefore = await request(app)
      .get('/api/v1/payments/ledger')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(ledgerBefore.status, 200);
    const f1RowBefore = ledgerBefore.body.data.items.find(
      (i: { farmerId: string }) => i.farmerId === farmer1Id
    );
    assert.equal(f1RowBefore.totalEarnedPaise, 71520);
    assert.equal(f1RowBefore.totalPaidPaise, 0);
    assert.equal(f1RowBefore.pendingBalancePaise, 71520);

    // Bank transfer without referenceNumber -> 400
    const missingRef = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmer1Id,
        amount: '100.00',
        paymentDate: todayStr,
        method: 'bank_transfer',
        idempotencyKey: crypto.randomUUID(),
      });
    assert.equal(missingRef.status, 400);

    // Overpayment by 1 paise (₹715.21 > ₹715.20) -> 422 OVERPAYMENT_NOT_ALLOWED
    const overpay = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmer1Id,
        amount: '715.21',
        paymentDate: todayStr,
        method: 'cash',
        idempotencyKey: crypto.randomUUID(),
      });
    assert.equal(overpay.status, 422);
    assert.equal(overpay.body.code, 'OVERPAYMENT_NOT_ALLOWED');
    assert.equal(await Payment.countDocuments({}), 0);

    // Partial Cash payout: ₹300.00 (30000 paise)
    const pay1 = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmer1Id,
        amount: '300.00',
        paymentDate: todayStr,
        method: 'cash',
        notes: 'Partial advance payout',
        idempotencyKey: crypto.randomUUID(),
      });
    assert.equal(pay1.status, 201);
    assert.equal(pay1.body.data.payment.paymentNumber, 'PAY-0001');
    assert.equal(pay1.body.data.payment.amountPaise, 30000);
    assert.equal(pay1.body.data.farmerLedger.pendingBalancePaise, 41520);

    // Deactivate farmer and verify historical pending dues (₹415.20) can still be settled via bank transfer
    const deactRes = await request(app)
      .patch(`/api/v1/farmers/${farmer1Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'inactive' });
    assert.equal(deactRes.status, 200);

    const pay2 = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmer1Id,
        amount: '415.20',
        paymentDate: todayStr,
        method: 'bank_transfer',
        referenceNumber: 'UTR-HDFC-998877',
        idempotencyKey: crypto.randomUUID(),
      });
    assert.equal(pay2.status, 201);
    assert.equal(pay2.body.data.payment.paymentNumber, 'PAY-0002');
    assert.equal(pay2.body.data.farmerLedger.pendingBalancePaise, 0);

    // Dashboard financials match exactly (71520 earned - 71520 paid = 0 pending)
    const dashRes = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.body.data.financials.totalPayablePaise, 71520);
    assert.equal(dashRes.body.data.financials.totalPaidPaise, 71520);
    assert.equal(dashRes.body.data.financials.pendingBalancePaise, 0);
  });

  it('prevents double deductions on idempotent retries and rejects mismatched idempotencyKey reuse', async () => {
    const todayStr = formatUtcDateKey(normalizeUtcDateKey(new Date()));

    await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmer1Id,
        collectionDate: todayStr,
        session: 'morning',
        milkType: 'cow',
        quantityLitres: '10.00',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      }); // 40000 paise earned

    const idemKey = `idem-${crypto.randomUUID()}`;
    const payload = {
      farmerId: farmer1Id,
      amount: '250.00',
      paymentDate: todayStr,
      method: 'cash',
      idempotencyKey: idemKey,
    };

    const first = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(payload);
    assert.equal(first.status, 201);
    assert.equal(first.body.data.idempotentReplay, false);

    // Duplicate retry with identical key & payload -> 200 replay, single DB document
    const replay = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(payload);
    assert.equal(replay.status, 200);
    assert.equal(replay.body.data.idempotentReplay, true);
    assert.equal(replay.body.data.payment.id, first.body.data.payment.id);
    assert.equal(replay.body.data.farmerLedger.pendingBalancePaise, 15000);
    assert.equal(await Payment.countDocuments({}), 1);

    // Mismatched amount reusing same key -> 409 IDEMPOTENCY_KEY_MISMATCH
    const mismatchAmount = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        ...payload,
        amount: '100.00',
      });
    assert.equal(mismatchAmount.status, 409);
    assert.equal(mismatchAmount.body.code, 'IDEMPOTENCY_KEY_MISMATCH');

    // Mismatched farmer reusing same key -> 409 IDEMPOTENCY_KEY_MISMATCH
    const mismatchFarmer = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        ...payload,
        farmerId: farmer2Id,
      });
    assert.equal(mismatchFarmer.status, 409);
    assert.equal(mismatchFarmer.body.code, 'IDEMPOTENCY_KEY_MISMATCH');
    assert.equal(await Payment.countDocuments({}), 1);
  });

  it('reverses payments atomically with audit trail, restores exact pending balance, and blocks concurrent double reversal', async () => {
    const todayStr = formatUtcDateKey(normalizeUtcDateKey(new Date()));

    await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmer1Id,
        collectionDate: todayStr,
        session: 'morning',
        milkType: 'cow',
        quantityLitres: '10.00',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      }); // ₹400.00 earned (40000 paise)

    const payRes = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmer1Id,
        amount: '325.75',
        paymentDate: todayStr,
        method: 'bank_transfer',
        referenceNumber: 'NEFT-112233',
        idempotencyKey: crypto.randomUUID(),
      });
    assert.equal(payRes.status, 201);
    const paymentId = payRes.body.data.payment.id as string;
    assert.equal(payRes.body.data.farmerLedger.pendingBalancePaise, 7425);

    // Missing/short reversal reason rejected
    const badReverse = await request(app)
      .post(`/api/v1/payments/${paymentId}/reverse`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reversalReason: 'no' });
    assert.equal(badReverse.status, 400);

    // Concurrent reversal requests: exactly one succeeds (200) and one conflicts (409)
    const [revA, revB] = await Promise.all([
      request(app)
        .post(`/api/v1/payments/${paymentId}/reverse`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reversalReason: 'Bank NEFT bounced due to wrong IFSC' }),
      request(app)
        .post(`/api/v1/payments/${paymentId}/reverse`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reversalReason: 'Duplicate concurrent reversal check' }),
    ]);

    const statuses = [revA.status, revB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);

    const winner = revA.status === 200 ? revA : revB;
    assert.equal(winner.body.data.payment.status, 'reversed');
    assert.equal(winner.body.data.payment.reversalReason, 'Bank NEFT bounced due to wrong IFSC');
    assert.equal(winner.body.data.farmerLedger.totalPaidPaise, 0);
    assert.equal(winner.body.data.farmerLedger.pendingBalancePaise, 40000);
    assert.equal(winner.body.data.payment.auditLog.length, 2);
    assert.equal(winner.body.data.payment.auditLog[1].action, 'reversed');
    assert.equal(winner.body.data.payment.auditLog[1].changes.amountPaise, 32575);

    // Dashboard and Farmer Detail both reflect restored ₹400.00 balance
    const [dashRes, farmerRes] = await Promise.all([
      request(app).get('/api/v1/dashboard/summary').set('Authorization', `Bearer ${adminToken}`),
      request(app).get(`/api/v1/farmers/${farmer1Id}`).set('Authorization', `Bearer ${adminToken}`),
    ]);
    assert.equal(dashRes.body.data.financials.totalPaidPaise, 0);
    assert.equal(dashRes.body.data.financials.pendingBalancePaise, 40000);
    assert.equal(farmerRes.body.data.summary.pendingBalancePaise, 40000);
    assert.equal(farmerRes.body.data.recentPayments[0].status, 'reversed');
  });

  it('reconciles monthly farmer statements across opening balance, collections, completed payouts, reversed payouts, and closing balance', async () => {
    // October 2026: earned ₹400.00 (10L), paid ₹150.00 -> October closing / November opening = ₹250.00 (25000 paise)
    await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmer1Id,
        collectionDate: '2026-10-15',
        session: 'morning',
        milkType: 'cow',
        quantityLitres: '10.00',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      });
    await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmer1Id,
        amount: '150.00',
        paymentDate: '2026-10-20',
        method: 'cash',
        idempotencyKey: crypto.randomUUID(),
      });

    // November 2026: earned ₹600.00 (15L), completed payout ₹500.00, reversed payout ₹100.00 -> closing = 25000 + 60000 - 50000 = 35000 paise
    await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmer1Id,
        collectionDate: '2026-11-05',
        session: 'morning',
        milkType: 'cow',
        quantityLitres: '15.00',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      });
    await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmer1Id,
        amount: '500.00',
        paymentDate: '2026-11-18',
        method: 'bank_transfer',
        referenceNumber: 'UTR-NOV-001',
        idempotencyKey: crypto.randomUUID(),
      });
    const revTarget = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmer1Id,
        amount: '100.00',
        paymentDate: '2026-11-22',
        method: 'cash',
        idempotencyKey: crypto.randomUUID(),
      });
    await request(app)
      .post(`/api/v1/payments/${revTarget.body.data.payment.id}/reverse`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reversalReason: 'Entered against wrong shift' });

    // December 2026: earned ₹200.00 (5L) -> cumulative pending = 35000 + 20000 = 55000 paise
    await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmer1Id,
        collectionDate: '2026-12-01',
        session: 'morning',
        milkType: 'cow',
        quantityLitres: '5.00',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      });

    const stmtRes = await request(app)
      .get(`/api/v1/payments/farmers/${farmer1Id}/statement?month=2026-11`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(stmtRes.status, 200);
    const { summary, collections, payments } = stmtRes.body.data;
    assert.equal(summary.openingBalancePaise, 25000);
    assert.equal(summary.monthEarnedPaise, 60000);
    assert.equal(summary.monthTotalCentilitres, 1500);
    assert.equal(summary.monthCompletedPaidPaise, 50000);
    assert.equal(summary.monthReversedPaise, 10000);
    assert.equal(summary.closingBalancePaise, 35000);
    assert.equal(summary.currentPendingBalancePaise, 55000);
    assert.equal(collections.length, 1);
    assert.equal(payments.length, 2);
  });

  it('handles standalone transaction detection cleanly and respects DairySettings allowOverpayment policy', async () => {
    const todayStr = formatUtcDateKey(normalizeUtcDateKey(new Date()));
    const txSupported = await supportsTransactions();
    assert.equal(txSupported, false); // Standalone MongoMemoryServer falls back safely to atomic conditional queries

    await DairySettings.updateMany({}, { $set: { allowOverpayment: true } });

    // Record ₹100.00 collection
    await request(app)
      .post('/api/v1/collections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmer1Id,
        collectionDate: todayStr,
        session: 'morning',
        milkType: 'cow',
        quantityLitres: '2.50',
        fatPercentage: '3.5',
        snfPercentage: '8.5',
      }); // 10000 paise earned

    // Advance payment of ₹150.00 allowed only when allowOverpayment === true -> pending = -5000 paise (-₹50.00 advance)
    const advancePay = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        farmerId: farmer1Id,
        amount: '150.00',
        paymentDate: todayStr,
        method: 'cash',
        notes: 'Festival advance allowed by dairy policy',
        idempotencyKey: crypto.randomUUID(),
      });
    assert.equal(advancePay.status, 201);
    assert.equal(advancePay.body.data.farmerLedger.pendingBalancePaise, -5000);
  });
});

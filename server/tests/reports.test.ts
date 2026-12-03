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
import * as reportService from '../src/services/reportService';
import { ApiError } from '../src/utils/ApiError';
import { buildCsv, formatCsvCell, sanitizeCsvCellText } from '../src/utils/csv';
import { normalizeUtcDateKey } from '../src/utils/date';
import { calculateCollectionTotalPaise } from '../src/utils/money';
import {
  collectionReportQuerySchema,
  paymentReportQuerySchema,
  pendingPaymentReportQuerySchema,
  reportTypeParamSchema,
} from '../src/validators/reportValidator';

describe('Phase 9 Reports & Analytics — CSV Utility, Validators & Backend Aggregations', () => {
  let mongoServer: MongoMemoryServer;
  const app = createApp({ clientOrigin: 'http://localhost:5173', loginRateLimitMax: 100 });
  const savedEnv = { ...process.env };

  const adminEmail = 'admin@dairy.test';
  const adminPassword = 'Str0ng!DairyAdmin#2026';
  const opEmail = 'operator@dairy.test';
  const opPassword = 'Oper@torStrongPass#2026';

  let dairyId!: Types.ObjectId;
  let adminId!: Types.ObjectId;
  let adminToken = '';
  let operatorToken = '';
  let farmer1Id!: Types.ObjectId;
  let farmer2Id!: Types.ObjectId;
  let farmer3InactiveId!: Types.ObjectId;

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
      name: 'Chief Admin',
      email: adminEmail,
      password: adminPassword,
    });
    dairyId = new Types.ObjectId(bootstrapped.dairyId);
    adminId = new Types.ObjectId(bootstrapped.adminId);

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

    const cowRate = await MilkRate.create({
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

    const f1 = await Farmer.create({
      dairyId,
      farmerCode: 'FRM-0001',
      name: 'Ramesh Nair',
      villageOrAddress: 'North Creek, Block A',
      joiningDate: normalizeUtcDateKey('2026-01-01'),
      milkTypes: ['cow', 'buffalo'],
      status: 'active',
    });
    farmer1Id = f1._id as Types.ObjectId;

    const f2 = await Farmer.create({
      dairyId,
      farmerCode: 'FRM-0002',
      name: '=CMD("danger") Lakshmi', // intentional CSV injection test name
      villageOrAddress: 'South Meadow',
      joiningDate: normalizeUtcDateKey('2026-01-01'),
      milkTypes: ['buffalo'],
      status: 'active',
    });
    farmer2Id = f2._id as Types.ObjectId;

    const f3 = await Farmer.create({
      dairyId,
      farmerCode: 'FRM-0003',
      name: 'Meena Devi',
      villageOrAddress: 'East Canal',
      joiningDate: normalizeUtcDateKey('2026-01-01'),
      milkTypes: ['cow'],
      status: 'inactive',
    });
    farmer3InactiveId = f3._id as Types.ObjectId;

    const snapshotCow = {
      baseRatePaise: 4000,
      baseFatTenths: 35,
      baseSnfTenths: 85,
      fatStepPaise: 30,
      snfStepPaise: 20,
      minRatePaise: 2500,
    };

    // Collections:
    // 1. 2026-10-15 morning Cow (farmer1): 10.00 L (1000 cL), Fat 3.5 (35), SNF 8.5 (85), rate 4000 -> 40000 paise
    // 2. 2026-11-01 morning Cow (farmer1): 12.55 L (1255 cL), Fat 4.0 (40), SNF 8.7 (87), rate 4190 -> 52585 paise
    // 3. 2026-11-01 evening Buffalo (farmer2): 8.00 L (800 cL), Fat 6.5 (65), SNF 9.2 (92), rate 5600 -> 44800 paise
    // 4. 2026-11-02 morning Cow (farmer3 inactive): 5.00 L (500 cL), Fat 3.2 (32), SNF 8.2 (82), rate 3850 -> 19250 paise
    // 5. 2026-11-02 evening Cow (farmer1) VOIDED: 20.00 L -> MUST BE EXCLUDED from all collection reports
    const q2 = calculateCollectionTotalPaise(1255, 4190); // 52585
    const q3 = calculateCollectionTotalPaise(800, 5600);  // 44800
    const q4 = calculateCollectionTotalPaise(500, 3850);  // 19250

    await MilkCollection.create([
      {
        dairyId,
        farmer: farmer1Id,
        farmerCodeSnapshot: f1.farmerCode,
        farmerNameSnapshot: f1.name,
        collectionDate: normalizeUtcDateKey('2026-10-15'),
        session: 'morning',
        milkType: 'cow',
        quantityCentilitres: 1000,
        fatTenths: 35,
        snfTenths: 85,
        ratePerLitrePaise: 4000,
        totalAmountPaise: 40000,
        rateRuleId: cowRate._id,
        pricingSnapshot: snapshotCow,
        status: 'recorded',
        recordedBy: adminId,
      },
      {
        dairyId,
        farmer: farmer1Id,
        farmerCodeSnapshot: f1.farmerCode,
        farmerNameSnapshot: f1.name,
        collectionDate: normalizeUtcDateKey('2026-11-01'),
        session: 'morning',
        milkType: 'cow',
        quantityCentilitres: 1255,
        fatTenths: 40,
        snfTenths: 87,
        ratePerLitrePaise: 4190,
        totalAmountPaise: q2,
        rateRuleId: cowRate._id,
        pricingSnapshot: snapshotCow,
        status: 'recorded',
        recordedBy: adminId,
      },
      {
        dairyId,
        farmer: farmer2Id,
        farmerCodeSnapshot: f2.farmerCode,
        farmerNameSnapshot: f2.name,
        collectionDate: normalizeUtcDateKey('2026-11-01'),
        session: 'evening',
        milkType: 'buffalo',
        quantityCentilitres: 800,
        fatTenths: 65,
        snfTenths: 92,
        ratePerLitrePaise: 5600,
        totalAmountPaise: q3,
        rateRuleId: cowRate._id,
        pricingSnapshot: snapshotCow,
        status: 'recorded',
        recordedBy: adminId,
      },
      {
        dairyId,
        farmer: farmer3InactiveId,
        farmerCodeSnapshot: f3.farmerCode,
        farmerNameSnapshot: f3.name,
        collectionDate: normalizeUtcDateKey('2026-11-02'),
        session: 'morning',
        milkType: 'cow',
        quantityCentilitres: 500,
        fatTenths: 32,
        snfTenths: 82,
        ratePerLitrePaise: 3850,
        totalAmountPaise: q4,
        rateRuleId: cowRate._id,
        pricingSnapshot: snapshotCow,
        status: 'recorded',
        recordedBy: adminId,
      },
      {
        dairyId,
        farmer: farmer1Id,
        farmerCodeSnapshot: f1.farmerCode,
        farmerNameSnapshot: f1.name,
        collectionDate: normalizeUtcDateKey('2026-11-02'),
        session: 'evening',
        milkType: 'cow',
        quantityCentilitres: 2000,
        fatTenths: 35,
        snfTenths: 85,
        ratePerLitrePaise: 4000,
        totalAmountPaise: 80000,
        rateRuleId: cowRate._id,
        pricingSnapshot: snapshotCow,
        status: 'voided',
        voidReason: 'Entered in error',
        recordedBy: adminId,
      },
    ]);

    // Payments:
    // 1. farmer1: ₹400.00 (40000) completed Cash on 2026-10-25
    // 2. farmer2: ₹448.00 (44800) completed Bank Transfer on 2026-11-05 (fully settles farmer2!)
    // 3. farmer1: ₹200.00 (20000) REVERSED Cash on 2026-11-06
    // => Pending balances: farmer1 = 40000 + 52585 - 40000 = 52585 paise; farmer2 = 0; farmer3 = 19250
    await Payment.create([
      {
        dairyId,
        paymentNumber: 'PAY-0001',
        idempotencyKey: `key-1-${crypto.randomUUID()}`,
        farmer: farmer1Id,
        amountPaise: 40000,
        paymentDate: normalizeUtcDateKey('2026-10-25'),
        method: 'cash',
        status: 'completed',
        recordedBy: adminId,
      },
      {
        dairyId,
        paymentNumber: 'PAY-0002',
        idempotencyKey: `key-2-${crypto.randomUUID()}`,
        farmer: farmer2Id,
        amountPaise: 44800,
        paymentDate: normalizeUtcDateKey('2026-11-05'),
        method: 'bank_transfer',
        referenceNumber: 'UTR-998877',
        status: 'completed',
        recordedBy: adminId,
      },
      {
        dairyId,
        paymentNumber: 'PAY-0003',
        idempotencyKey: `key-3-${crypto.randomUUID()}`,
        farmer: farmer1Id,
        amountPaise: 20000,
        paymentDate: normalizeUtcDateKey('2026-11-06'),
        method: 'cash',
        notes: '+badformula',
        status: 'reversed',
        reversalReason: 'Duplicate cash slip',
        reversedBy: adminId,
        reversedAt: new Date(),
        recordedBy: adminId,
      },
    ]);

    // Separate tenant (Dairy B) record to verify strict dairyId isolation
    const otherDairy = await DairySettings.create({ dairyName: 'Other Dairy' });
    const otherFarmer = await Farmer.create({
      dairyId: otherDairy._id,
      farmerCode: 'FRM-9999',
      name: 'Tenant B Farmer',
      villageOrAddress: 'Other Valley',
      joiningDate: normalizeUtcDateKey('2026-01-01'),
      milkTypes: ['cow'],
      status: 'active',
    });
    await MilkCollection.create({
      dairyId: otherDairy._id,
      farmer: otherFarmer._id,
      farmerCodeSnapshot: otherFarmer.farmerCode,
      farmerNameSnapshot: otherFarmer.name,
      collectionDate: normalizeUtcDateKey('2026-11-01'),
      session: 'morning',
      milkType: 'cow',
      quantityCentilitres: 9999,
      fatTenths: 40,
      snfTenths: 90,
      ratePerLitrePaise: 5000,
      totalAmountPaise: 499950,
      rateRuleId: cowRate._id,
      pricingSnapshot: snapshotCow,
      status: 'recorded',
      recordedBy: adminId,
    });
  });

  it('escapes RFC 4180 CSV cells and neutralizes spreadsheet formula injection safely', () => {
    assert.equal(sanitizeCsvCellText('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(sanitizeCsvCellText('+cmd|calc'), "'+cmd|calc");
    assert.equal(sanitizeCsvCellText('@evil()'), "'@evil()");
    assert.equal(sanitizeCsvCellText('\t=1+1'), "'\t=1+1");
    assert.equal(sanitizeCsvCellText('-cmd|calc'), "'-cmd|calc");
    // Genuine negative numeric value remains numeric string
    assert.equal(sanitizeCsvCellText('-250.00'), '-250.00');

    assert.equal(formatCsvCell('North, "Block A"'), '"North, ""Block A"""');
    const csv = buildCsv(
      [
        { header: 'Name', getValue: (r: { name: string; amount: string }) => r.name },
        { header: 'Amount', getValue: (r: { name: string; amount: string }) => r.amount },
      ],
      [{ name: '=IMPORTXML()', amount: '-50.00' }]
    );
    assert.equal(csv, "Name,Amount\r\n'=IMPORTXML(),-50.00\r\n");
  });

  it('validates report filters including payment status, pending-payment params, and inverted date ranges', () => {
    assert.equal(
      collectionReportQuerySchema.safeParse({ dateFrom: '2026-11-10', dateTo: '2026-11-01' }).success,
      false
    );

    const parsedPay = paymentReportQuerySchema.parse({
      status: 'reversed',
      method: 'cash',
      dateFrom: '2026-11-01',
      dateTo: '2026-11-30',
    });
    assert.equal(parsedPay.status, 'reversed');
    assert.equal(parsedPay.method, 'cash');

    const pendingDefaults = pendingPaymentReportQuerySchema.parse({});
    assert.equal(pendingDefaults.onlyPending, true);
    assert.equal(pendingDefaults.farmerStatus, 'all');
    assert.equal(pendingDefaults.search, undefined);

    const pendingFalse = pendingPaymentReportQuerySchema.parse({
      search: '  Ramesh ',
      farmerStatus: 'active',
      onlyPending: 'false',
    });
    assert.equal(pendingFalse.onlyPending, false);
    assert.equal(pendingFalse.search, 'Ramesh');
    assert.equal(pendingFalse.farmerStatus, 'active');

    assert.equal(reportTypeParamSchema.safeParse({ reportType: 'unknown-report' }).success, false);
    assert.equal(reportTypeParamSchema.safeParse({ reportType: 'pending-payments' }).success, true);
  });

  it('computes Daily, Monthly, Farmer-wise, Cow vs. Buffalo, and Milk Quality reports in strict integer units', async () => {
    // 1. Daily Collection Report filtered to Nov 2026
    const dailyNov = await reportService.getDailyCollectionReport(dairyId, {
      dateFrom: '2026-11-01',
      dateTo: '2026-11-30',
      milkType: 'all',
    });
    assert.equal(dailyNov.summary.totalPeriods, 2);
    assert.equal(dailyNov.summary.totalEntries, 3); // voided entry excluded
    assert.equal(dailyNov.summary.totalCentilitres, 2555); // 1255 + 800 + 500
    assert.equal(dailyNov.summary.totalAmountPaise, 116635); // 52585 + 44800 + 19250
    assert.equal(dailyNov.rows[0].period, '2026-11-01');
    assert.equal(dailyNov.rows[0].morningCentilitres, 1255);
    assert.equal(dailyNov.rows[0].eveningCentilitres, 800);

    // 2. Monthly Collection Report (all dates)
    const monthly = await reportService.getMonthlyCollectionReport(dairyId, {
      milkType: 'all',
    });
    assert.equal(monthly.summary.totalPeriods, 2);
    assert.deepEqual(
      monthly.rows.map((r) => ({ month: r.period, totalCentilitres: r.totalCentilitres, totalAmountPaise: r.totalAmountPaise })),
      [
        { month: '2026-10', totalCentilitres: 1000, totalAmountPaise: 40000 },
        { month: '2026-11', totalCentilitres: 2555, totalAmountPaise: 116635 },
      ]
    );

    // 3. Farmer-wise Collection Report
    const farmerWise = await reportService.getFarmerWiseCollectionReport(dairyId, {
      milkType: 'all',
    });
    assert.equal(farmerWise.summary.totalFarmers, 3);
    assert.equal(farmerWise.rows[0].farmerCode, 'FRM-0001'); // highest volume: 2255 cL
    assert.equal(farmerWise.rows[0].totalCentilitres, 2255);
    assert.equal(farmerWise.rows[0].totalAmountPaise, 92585);
    // Weighted Fat for farmer1: (35*1000 + 40*1255) / 2255 = 85200 / 2255 = 37.78 -> half-up 38 (3.8%)
    assert.equal(farmerWise.rows[0].weightedFatTenths, 38);

    // 4. Cow vs. Buffalo Comparison
    const comparison = await reportService.getCowVsBuffaloReport(dairyId, {});
    const cowRow = comparison.comparison.find((c) => c.milkType === 'cow')!;
    const buffaloRow = comparison.comparison.find((c) => c.milkType === 'buffalo')!;
    assert.equal(cowRow.totalCentilitres, 2755);
    assert.equal(cowRow.totalAmountPaise, 111835);
    assert.equal(buffaloRow.totalCentilitres, 800);
    assert.equal(buffaloRow.totalAmountPaise, 44800);
    assert.equal(cowRow.volumeShareBasisPoints + buffaloRow.volumeShareBasisPoints, 10000);
    assert.equal(cowRow.amountShareBasisPoints + buffaloRow.amountShareBasisPoints, 10000);

    // 5. Milk Quality Report (Cow only)
    const qualityCow = await reportService.getMilkQualityReport(dairyId, {
      milkType: 'cow',
    });
    assert.equal(qualityCow.overall.entryCount, 3);
    assert.equal(qualityCow.overall.minFatTenths, 32);
    assert.equal(qualityCow.overall.maxFatTenths, 40);
    assert.equal(qualityCow.overall.minSnfTenths, 82);
    assert.equal(qualityCow.overall.maxSnfTenths, 87);
    assert.equal(qualityCow.byMilkType.length, 1);
  });

  it('computes Payment & Pending Payment reports accurately with filters, exclusions, and integer math', async () => {
    const allPayments = await reportService.getPaymentReport(
      dairyId,
      { method: 'all', status: 'all' },
      'admin'
    );
    assert.equal(allPayments.summary.totalEntries, 3);
    assert.equal(allPayments.summary.completedCount, 2);
    assert.equal(allPayments.summary.reversedCount, 1);
    assert.equal(allPayments.summary.completedAmountPaise, 84800); // 40000 + 44800
    assert.equal(allPayments.summary.reversedAmountPaise, 20000);
    assert.equal(allPayments.summary.cashCompletedPaise, 40000);
    assert.equal(allPayments.summary.bankTransferCompletedPaise, 44800);

    const reversedOnly = await reportService.getPaymentReport(
      dairyId,
      { method: 'cash', status: 'reversed', dateFrom: '2026-11-01', dateTo: '2026-11-30' },
      'admin'
    );
    assert.equal(reversedOnly.rows.length, 1);
    assert.equal(reversedOnly.rows[0].paymentNumber, 'PAY-0003');
    assert.equal(reversedOnly.summary.reversedAmountPaise, 20000);
    assert.equal(reversedOnly.summary.completedAmountPaise, 0);

    // Pending Payment Report: onlyPending=true excludes settled FRM-0002, keeps active FRM-0001 & inactive FRM-0003
    const pendingOnly = await reportService.getPendingPaymentReport(
      dairyId,
      { farmerStatus: 'all', onlyPending: true },
      'admin'
    );
    assert.equal(pendingOnly.summary.farmersCount, 2);
    assert.equal(pendingOnly.summary.totalPendingPaise, 52585 + 19250); // 71835
    assert.deepEqual(
      pendingOnly.rows.map((r) => ({ code: r.farmerCode, pending: r.pendingBalancePaise })),
      [
        { code: 'FRM-0001', pending: 52585 },
        { code: 'FRM-0003', pending: 19250 },
      ]
    );

    // Pending Payment Report: onlyPending=false + farmerStatus=active includes FRM-0001 and settled FRM-0002
    const allActivePendingView = await reportService.getPendingPaymentReport(
      dairyId,
      { farmerStatus: 'active', onlyPending: false },
      'admin'
    );
    assert.equal(allActivePendingView.summary.farmersCount, 2);
    assert.equal(allActivePendingView.rows.some((r) => r.farmerCode === 'FRM-0002' && r.pendingBalancePaise === 0), true);
  });

  it('enforces Admin vs Operator RBAC and exports formula-safe integer-formatted CSV across all 7 reports', async () => {
    // Operator CAN export Reports 1-5
    const opAllowed = await Promise.all([
      reportService.exportReportCsv(dairyId, 'operator', 'daily-collections', {}),
      reportService.exportReportCsv(dairyId, 'operator', 'monthly-collections', {}),
      reportService.exportReportCsv(dairyId, 'operator', 'farmer-wise-collections', {}),
      reportService.exportReportCsv(dairyId, 'operator', 'cow-vs-buffalo', {}),
      reportService.exportReportCsv(dairyId, 'operator', 'milk-quality', {}),
    ]);
    assert.equal(opAllowed.length, 5);
    // Farmer 2's dangerous name ('=CMD("danger") Lakshmi') must be CSV-injection escaped!
    assert.match(opAllowed[2].csv, /'=CMD\(""danger""\) Lakshmi/);
    // Integer-paise formatting preserved (e.g., 925.85 for 92585 paise earned)
    assert.match(opAllowed[2].csv, /925\.85/);

    // Operator MUST receive 403 on Reports 6 & 7 (both JSON service calls & CSV export)
    await assert.rejects(
      () => reportService.getPaymentReport(dairyId, { method: 'all', status: 'all' }, 'operator'),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'INSUFFICIENT_PERMISSIONS'
    );
    await assert.rejects(
      () =>
        reportService.getPendingPaymentReport(
          dairyId,
          { farmerStatus: 'all', onlyPending: true },
          'operator'
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'INSUFFICIENT_PERMISSIONS'
    );
    await assert.rejects(
      () => reportService.exportReportCsv(dairyId, 'operator', 'payments', {}),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'INSUFFICIENT_PERMISSIONS'
    );
    await assert.rejects(
      () => reportService.exportReportCsv(dairyId, 'operator', 'pending-payments', {}),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'INSUFFICIENT_PERMISSIONS'
    );

    // Admin CAN export Reports 6 & 7, and notes starting with '+' are escaped
    const adminPaymentsCsv = await reportService.exportReportCsv(dairyId, 'admin', 'payments', {});
    assert.match(adminPaymentsCsv.csv, /PAY-0001/);
    assert.match(adminPaymentsCsv.csv, /'\+badformula/);

    const adminPendingCsv = await reportService.exportReportCsv(
      dairyId,
      'admin',
      'pending-payments',
      { onlyPending: 'true' }
    );
    assert.match(adminPendingCsv.csv, /525\.85/);
    assert.doesNotMatch(adminPendingCsv.csv, /FRM-0002/);
  });

  it('HTTP routes enforce authentication and Admin vs Operator RBAC across all 7 JSON and CSV endpoints', async () => {
    // 1. Unauthenticated requests rejected with 401
    const [unauthJson, unauthCsv] = await Promise.all([
      request(app).get('/api/v1/reports/daily-collections'),
      request(app).get('/api/v1/reports/daily-collections/export'),
    ]);
    assert.equal(unauthJson.status, 401);
    assert.equal(unauthCsv.status, 401);

    // 2. Admin can access all 7 JSON reports and OpenAPI docs expose all 8 paths
    const adminJsonResponses = await Promise.all([
      request(app).get('/api/v1/reports/daily-collections').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/reports/monthly-collections').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/reports/farmer-wise-collections').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/reports/cow-vs-buffalo').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/reports/milk-quality').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/reports/payments').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/reports/pending-payments').set('Authorization', `Bearer ${adminToken}`),
    ]);
    for (const res of adminJsonResponses) {
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
    }

    const docsRes = await request(app).get('/api/v1/docs.json');
    assert.equal(docsRes.status, 200);
    const reportPaths = Object.keys(docsRes.body.paths).filter((p) => p.startsWith('/reports/'));
    assert.equal(reportPaths.length, 8);

    // 3. Operator CAN access Reports 1-5 JSON and CSV exports
    const opAllowedJson = await Promise.all([
      request(app).get('/api/v1/reports/daily-collections').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/reports/monthly-collections').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/reports/farmer-wise-collections').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/reports/cow-vs-buffalo').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/reports/milk-quality').set('Authorization', `Bearer ${operatorToken}`),
    ]);
    for (const res of opAllowedJson) {
      assert.equal(res.status, 200);
    }

    const opAllowedCsv = await Promise.all([
      request(app).get('/api/v1/reports/daily-collections/export').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/reports/monthly-collections/export').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/reports/farmer-wise-collections/export').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/reports/cow-vs-buffalo/export').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/reports/milk-quality/export').set('Authorization', `Bearer ${operatorToken}`),
    ]);
    for (const res of opAllowedCsv) {
      assert.equal(res.status, 200);
      assert.match(res.headers['content-type'] ?? '', /^text\/csv;\s*charset=utf-8/i);
    }

    // 4. Operator MUST receive 403 for Reports 6-7 (JSON and CSV)
    const opForbidden = await Promise.all([
      request(app).get('/api/v1/reports/payments').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/reports/pending-payments').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/reports/payments/export').set('Authorization', `Bearer ${operatorToken}`),
      request(app).get('/api/v1/reports/pending-payments/export').set('Authorization', `Bearer ${operatorToken}`),
    ]);
    for (const res of opForbidden) {
      assert.equal(res.status, 403);
      assert.equal(res.body.code, 'INSUFFICIENT_PERMISSIONS');
    }
  });

  it('HTTP routes validate query params, reject unknown reportType, and set safe CSV headers & formula escaping', async () => {
    // Invalid date range & filter parameters -> 400 VALIDATION_ERROR
    const badRange = await request(app)
      .get('/api/v1/reports/daily-collections?dateFrom=2026-11-20&dateTo=2026-11-01')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(badRange.status, 400);
    assert.equal(badRange.body.code, 'VALIDATION_ERROR');

    const badPayStatus = await request(app)
      .get('/api/v1/reports/payments?status=pending')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(badPayStatus.status, 400);
    assert.equal(badPayStatus.body.code, 'VALIDATION_ERROR');

    const badCsvQuery = await request(app)
      .get('/api/v1/reports/daily-collections/export?dateFrom=bad-date')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(badCsvQuery.status, 400);
    assert.equal(badCsvQuery.body.code, 'VALIDATION_ERROR');

    // Unknown reportType rejected with 400
    const unknownType = await request(app)
      .get('/api/v1/reports/not-a-report/export')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(unknownType.status, 400);
    assert.equal(unknownType.body.code, 'VALIDATION_ERROR');

    // CSV Content-Type, Content-Disposition filename, and formula-injection protection over HTTP
    const csvRes = await request(app)
      .get('/api/v1/reports/farmer-wise-collections/export?dateFrom=2026-11-01&dateTo=2026-11-30')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.headers['content-type'], 'text/csv; charset=utf-8');
    assert.match(
      csvRes.headers['content-disposition'] ?? '',
      /^attachment; filename="farmer-wise-collections-\d{4}-\d{2}-\d{2}\.csv"$/
    );
    assert.match(csvRes.text, /'=CMD\(""danger""\) Lakshmi/);
    assert.match(csvRes.text, /525\.85/);
  });
});

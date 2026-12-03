import crypto from 'crypto';
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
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

describe('Mongoose models, indexes, and seed scripts', () => {
  let mongoServer: MongoMemoryServer;
  const encryptionKey = crypto.randomBytes(32).toString('hex');

  before(async () => {
    mongoServer = await MongoMemoryServer.create({
      instance: { launchTimeout: 30000 },
    });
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
  });

  beforeEach(async () => {
    await Promise.all([
      Payment.deleteMany({}),
      MilkCollection.deleteMany({}),
      MilkRate.deleteMany({}),
      Farmer.deleteMany({}),
      User.deleteMany({}),
      DairySettings.deleteMany({}),
    ]);
  });

  it('bootstraps initial admin securely and prevents weak passwords or duplicate admins', async () => {
    await assert.rejects(
      bootstrapAdmin({
        name: 'Admin User',
        email: 'admin@dairy.test',
        password: 'weak',
      }),
      /at least 12 characters/
    );

    const created = await bootstrapAdmin({
      name: 'Chief Admin',
      email: 'admin@dairy.test',
      password: 'Str0ng!DairyPassword#2026',
    });

    assert.equal(created.email, 'admin@dairy.test');

    const storedUser = await User.findById(created.adminId).select('+passwordHash');
    assert.notEqual(storedUser, null);
    assert.notEqual(storedUser?.passwordHash, 'Str0ng!DairyPassword#2026');

    await assert.rejects(
      bootstrapAdmin({
        name: 'Second Admin',
        email: 'admin2@dairy.test',
        password: 'An0ther!StrongPassword#2026',
      }),
      /already exists/
    );
  });

  it('blocks demo seeding in production and seeds cleanly in development/test', async () => {
    const adminInfo = await bootstrapAdmin({
      name: 'Chief Admin',
      email: 'admin@dairy.test',
      password: 'Str0ng!DairyPassword#2026',
    });

    await assert.rejects(
      runDemoSeed({
        nodeEnv: 'production',
        dairyId: new Types.ObjectId(adminInfo.dairyId),
        adminId: new Types.ObjectId(adminInfo.adminId),
        encryptionKey,
      }),
      /strictly blocked in production/
    );

    const summary = await runDemoSeed({
      nodeEnv: 'test',
      dairyId: new Types.ObjectId(adminInfo.dairyId),
      adminId: new Types.ObjectId(adminInfo.adminId),
      encryptionKey,
    });

    assert.equal(summary.ratesCreated, 2);
    assert.equal(summary.farmersCreated, 3);
    assert.equal(summary.collectionsCreated, 2);
    assert.equal(summary.paymentsCreated, 1);
  });

  it('allows optional and shared household phone numbers while keeping farmerCode unique per dairy', async () => {
    const dairy = await DairySettings.create({ dairyName: 'Test Dairy' });

    const f1 = await Farmer.create({
      dairyId: dairy._id,
      farmerCode: 'FRM-0001',
      name: 'Farmer One',
      phone: '', // blank normalized to undefined
      villageOrAddress: 'Village A',
      joiningDate: new Date('2026-01-01'),
      milkTypes: ['cow'],
    });
    assert.equal(f1.phone, undefined);

    const f2 = await Farmer.create({
      dairyId: dairy._id,
      farmerCode: 'FRM-0002',
      name: 'Farmer Two',
      phone: '9998887776',
      villageOrAddress: 'Village A',
      joiningDate: new Date('2026-01-01'),
      milkTypes: ['cow'],
    });

    // Shared household phone is permitted
    const f3 = await Farmer.create({
      dairyId: dairy._id,
      farmerCode: 'FRM-0003',
      name: 'Farmer Three',
      phone: '9998887776',
      villageOrAddress: 'Village A',
      joiningDate: new Date('2026-01-01'),
      milkTypes: ['buffalo'],
    });
    assert.equal(f2.phone, f3.phone);

    // Duplicate farmerCode within the same dairy is blocked
    await assert.rejects(
      Farmer.create({
        dairyId: dairy._id,
        farmerCode: 'FRM-0001',
        name: 'Duplicate Code',
        villageOrAddress: 'Village B',
        joiningDate: new Date('2026-01-02'),
        milkTypes: ['cow'],
      }),
      /duplicate key/i
    );
  });

  it('enforces partial unique index on active milk collections and allows re-entry after voiding', async () => {
    const adminInfo = await bootstrapAdmin({
      name: 'Admin',
      email: 'admin@dairy.test',
      password: 'Str0ng!DairyPassword#2026',
    });
    const dairyId = new Types.ObjectId(adminInfo.dairyId);
    const adminId = new Types.ObjectId(adminInfo.adminId);

    const farmer = await Farmer.create({
      dairyId,
      farmerCode: 'FRM-0010',
      name: 'Anita',
      villageOrAddress: 'North Block',
      joiningDate: new Date('2026-01-01'),
      milkTypes: ['cow'],
    });

    const rate = await MilkRate.create({
      dairyId,
      milkType: 'cow',
      effectiveFrom: normalizeUtcDateKey('2026-01-01'),
      isActive: true,
      baseRatePaise: 3800,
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

    const collectionPayload = {
      dairyId,
      farmer: farmer._id,
      farmerCodeSnapshot: farmer.farmerCode,
      farmerNameSnapshot: farmer.name,
      collectionDate: normalizeUtcDateKey('2026-03-01'),
      session: 'morning' as const,
      milkType: 'cow' as const,
      quantityCentilitres: 1000,
      fatTenths: 35,
      snfTenths: 85,
      ratePerLitrePaise: 3800,
      totalAmountPaise: 38000,
      rateRuleId: rate._id,
      pricingSnapshot: {
        baseRatePaise: 3800,
        baseFatTenths: 35,
        baseSnfTenths: 85,
        fatStepPaise: 30,
        snfStepPaise: 20,
        minRatePaise: 2500,
      },
      recordedBy: adminId,
    };

    const first = await MilkCollection.create(collectionPayload);

    // Duplicate active entry rejected
    await assert.rejects(MilkCollection.create(collectionPayload), /duplicate key/i);

    // Void first entry -> re-entry allowed
    first.status = 'voided';
    first.voidReason = 'Entered wrong quantity';
    await first.save();

    const replacement = await MilkCollection.create(collectionPayload);
    assert.equal(replacement.status, 'recorded');
  });

  it('validates bank transfer reference numbers and reversal reasons on Payment', async () => {
    const dairy = await DairySettings.create({ dairyName: 'Test Dairy' });
    const farmer = await Farmer.create({
      dairyId: dairy._id,
      farmerCode: 'FRM-0020',
      name: 'Mohan',
      villageOrAddress: 'South Block',
      joiningDate: new Date('2026-01-01'),
      milkTypes: ['cow'],
    });
    const recorderId = new Types.ObjectId();

    await assert.rejects(
      Payment.create({
        dairyId: dairy._id,
        paymentNumber: 'PAY-001',
        idempotencyKey: 'idem-1',
        farmer: farmer._id,
        amountPaise: 10000,
        paymentDate: new Date(),
        method: 'bank_transfer',
        recordedBy: recorderId,
      }),
      /Reference number is required/
    );

    await assert.rejects(
      Payment.create({
        dairyId: dairy._id,
        paymentNumber: 'PAY-002',
        idempotencyKey: 'idem-2',
        farmer: farmer._id,
        amountPaise: 10000,
        paymentDate: new Date(),
        method: 'cash',
        status: 'reversed',
        recordedBy: recorderId,
      }),
      /Reversal reason is required/
    );
  });
});

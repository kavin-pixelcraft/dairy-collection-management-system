import crypto from 'crypto';
import { Types } from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { getEnv } from '../config/env';
import { DEFAULT_QUALITY_BOUNDS } from '../constants';
import { DairySettings, Farmer, MilkCollection, MilkRate, Payment, User } from '../models';
import { encryptField, extractAccountLast4 } from '../utils/crypto';
import { normalizeUtcDateKey } from '../utils/date';
import {
  calculateCollectionTotalPaise,
  calculateMilkRatePaise,
} from '../utils/money';

export interface DemoSeedOptions {
  nodeEnv: string;
  dairyId: Types.ObjectId;
  adminId: Types.ObjectId;
  encryptionKey: string;
}

export interface DemoSeedSummary {
  ratesCreated: number;
  farmersCreated: number;
  collectionsCreated: number;
  paymentsCreated: number;
}

export async function runDemoSeed(options: DemoSeedOptions): Promise<DemoSeedSummary> {
  if (options.nodeEnv === 'production') {
    throw new Error('Demo data seeding is strictly blocked in production environments.');
  }

  const { dairyId, adminId, encryptionKey } = options;

  // 1. Seed Cow & Buffalo MilkRate rules if none active
  let cowRate = await MilkRate.findOne({ dairyId, milkType: 'cow', isActive: true });
  let buffaloRate = await MilkRate.findOne({ dairyId, milkType: 'buffalo', isActive: true });
  let ratesCreated = 0;

  if (!cowRate) {
    cowRate = await MilkRate.create({
      dairyId,
      milkType: 'cow',
      effectiveFrom: normalizeUtcDateKey('2026-01-01'),
      isActive: true,
      baseRatePaise: 3800, // ₹38.00/L
      baseFatTenths: DEFAULT_QUALITY_BOUNDS.cow.baseFatTenths,
      baseSnfTenths: DEFAULT_QUALITY_BOUNDS.cow.baseSnfTenths,
      fatStepPaise: 30, // ₹0.30 per 0.1% Fat
      snfStepPaise: 20, // ₹0.20 per 0.1% SNF
      minFatTenths: DEFAULT_QUALITY_BOUNDS.cow.minFatTenths,
      maxFatTenths: DEFAULT_QUALITY_BOUNDS.cow.maxFatTenths,
      minSnfTenths: DEFAULT_QUALITY_BOUNDS.cow.minSnfTenths,
      maxSnfTenths: DEFAULT_QUALITY_BOUNDS.cow.maxSnfTenths,
      minRatePaise: 2500, // ₹25.00/L floor
      createdBy: adminId,
    });
    ratesCreated += 1;
  }

  if (!buffaloRate) {
    buffaloRate = await MilkRate.create({
      dairyId,
      milkType: 'buffalo',
      effectiveFrom: normalizeUtcDateKey('2026-01-01'),
      isActive: true,
      baseRatePaise: 5400, // ₹54.00/L
      baseFatTenths: DEFAULT_QUALITY_BOUNDS.buffalo.baseFatTenths,
      baseSnfTenths: DEFAULT_QUALITY_BOUNDS.buffalo.baseSnfTenths,
      fatStepPaise: 40, // ₹0.40 per 0.1% Fat
      snfStepPaise: 25, // ₹0.25 per 0.1% SNF
      minFatTenths: DEFAULT_QUALITY_BOUNDS.buffalo.minFatTenths,
      maxFatTenths: DEFAULT_QUALITY_BOUNDS.buffalo.maxFatTenths,
      minSnfTenths: DEFAULT_QUALITY_BOUNDS.buffalo.minSnfTenths,
      maxSnfTenths: DEFAULT_QUALITY_BOUNDS.buffalo.maxSnfTenths,
      minRatePaise: 3500, // ₹35.00/L floor
      createdBy: adminId,
    });
    ratesCreated += 1;
  }

  // 2. Seed sample farmers (demonstrates optional phone + shared household phone + encrypted bank details)
  const existingFarmerCount = await Farmer.countDocuments({ dairyId });
  let farmersCreated = 0;

  if (existingFarmerCount === 0) {
    const sampleAccount = '123456789012';
    await Farmer.create([
      {
        dairyId,
        farmerCode: 'FRM-0001',
        name: 'Ramesh Kumar',
        phone: '9876543210',
        villageOrAddress: 'Kaveri Nagar, Block A',
        joiningDate: normalizeUtcDateKey('2025-04-10'),
        milkTypes: ['cow', 'buffalo'],
        bankDetails: {
          accountHolder: 'Ramesh Kumar',
          bankName: 'State Bank of India',
          accountNumberEncrypted: encryptField(sampleAccount, encryptionKey),
          accountNumberLast4: extractAccountLast4(sampleAccount),
          ifscCode: 'SBIN0001234',
        },
        status: 'active',
      },
      {
        dairyId,
        farmerCode: 'FRM-0002',
        name: 'Lakshmi Devi',
        phone: '9876543210', // Shared household phone
        villageOrAddress: 'Kaveri Nagar, Block A',
        joiningDate: normalizeUtcDateKey('2025-05-15'),
        milkTypes: ['cow'],
        status: 'active',
      },
      {
        dairyId,
        farmerCode: 'FRM-0003',
        name: 'Suresh Patel',
        // Intentionally omitted phone
        villageOrAddress: 'East Dairy Road',
        joiningDate: normalizeUtcDateKey('2025-07-01'),
        milkTypes: ['buffalo'],
        status: 'active',
      },
    ]);
    farmersCreated = 3;
  }

  // 3. Seed sample collections & payments if empty
  const existingCollections = await MilkCollection.countDocuments({ dairyId });
  let collectionsCreated = 0;
  let paymentsCreated = 0;

  if (existingCollections === 0) {
    const farmer1 = await Farmer.findOne({ dairyId, farmerCode: 'FRM-0001' });
    const farmer3 = await Farmer.findOne({ dairyId, farmerCode: 'FRM-0003' });

    if (farmer1 && farmer3) {
      const todayKey = normalizeUtcDateKey(new Date());

      const rateCalc1 = calculateMilkRatePaise({
        baseRatePaise: cowRate.baseRatePaise,
        baseFatTenths: cowRate.baseFatTenths,
        baseSnfTenths: cowRate.baseSnfTenths,
        fatStepPaise: cowRate.fatStepPaise,
        snfStepPaise: cowRate.snfStepPaise,
        minRatePaise: cowRate.minRatePaise,
        fatTenths: 40, // 4.0%
        snfTenths: 86, // 8.6%
      });
      const qty1 = 1550; // 15.50 L
      const total1 = calculateCollectionTotalPaise(qty1, rateCalc1.effectiveRatePaise);

      const rateCalc2 = calculateMilkRatePaise({
        baseRatePaise: buffaloRate.baseRatePaise,
        baseFatTenths: buffaloRate.baseFatTenths,
        baseSnfTenths: buffaloRate.baseSnfTenths,
        fatStepPaise: buffaloRate.fatStepPaise,
        snfStepPaise: buffaloRate.snfStepPaise,
        minRatePaise: buffaloRate.minRatePaise,
        fatTenths: 65, // 6.5%
        snfTenths: 92, // 9.2%
      });
      const qty2 = 1225; // 12.25 L
      const total2 = calculateCollectionTotalPaise(qty2, rateCalc2.effectiveRatePaise);

      await MilkCollection.create([
        {
          dairyId,
          farmer: farmer1._id,
          farmerCodeSnapshot: farmer1.farmerCode,
          farmerNameSnapshot: farmer1.name,
          collectionDate: todayKey,
          session: 'morning',
          milkType: 'cow',
          quantityCentilitres: qty1,
          fatTenths: 40,
          snfTenths: 86,
          ratePerLitrePaise: rateCalc1.effectiveRatePaise,
          totalAmountPaise: total1,
          rateRuleId: cowRate._id,
          pricingSnapshot: {
            baseRatePaise: cowRate.baseRatePaise,
            baseFatTenths: cowRate.baseFatTenths,
            baseSnfTenths: cowRate.baseSnfTenths,
            fatStepPaise: cowRate.fatStepPaise,
            snfStepPaise: cowRate.snfStepPaise,
            minRatePaise: cowRate.minRatePaise,
          },
          status: 'recorded',
          auditLog: [
            {
              action: 'created',
              actorId: adminId,
              actorRole: 'admin',
              timestamp: new Date(),
            },
          ],
          recordedBy: adminId,
        },
        {
          dairyId,
          farmer: farmer3._id,
          farmerCodeSnapshot: farmer3.farmerCode,
          farmerNameSnapshot: farmer3.name,
          collectionDate: todayKey,
          session: 'morning',
          milkType: 'buffalo',
          quantityCentilitres: qty2,
          fatTenths: 65,
          snfTenths: 92,
          ratePerLitrePaise: rateCalc2.effectiveRatePaise,
          totalAmountPaise: total2,
          rateRuleId: buffaloRate._id,
          pricingSnapshot: {
            baseRatePaise: buffaloRate.baseRatePaise,
            baseFatTenths: buffaloRate.baseFatTenths,
            baseSnfTenths: buffaloRate.baseSnfTenths,
            fatStepPaise: buffaloRate.fatStepPaise,
            snfStepPaise: buffaloRate.snfStepPaise,
            minRatePaise: buffaloRate.minRatePaise,
          },
          status: 'recorded',
          auditLog: [
            {
              action: 'created',
              actorId: adminId,
              actorRole: 'admin',
              timestamp: new Date(),
            },
          ],
          recordedBy: adminId,
        },
      ]);
      collectionsCreated = 2;

      await Payment.create({
        dairyId,
        paymentNumber: 'PAY-DEMO-0001',
        idempotencyKey: `demo-${crypto.randomUUID()}`,
        farmer: farmer1._id,
        amountPaise: 30000, // ₹300.00 partial payout
        paymentDate: todayKey,
        method: 'cash',
        notes: 'Demo advance settlement',
        status: 'completed',
        auditLog: [
          {
            action: 'created',
            actorId: adminId,
            actorRole: 'admin',
            timestamp: new Date(),
          },
        ],
        recordedBy: adminId,
      });
      paymentsCreated = 1;
    }
  }

  return {
    ratesCreated,
    farmersCreated,
    collectionsCreated,
    paymentsCreated,
  };
}

async function runCli(): Promise<void> {
  const env = getEnv();
  if (env.NODE_ENV === 'production') {
    throw new Error('Demo data seeding is strictly blocked in production environments.');
  }

  await connectDatabase(env.MONGODB_URI);

  try {
    const dairy = await DairySettings.findOne();
    if (!dairy) {
      throw new Error('DairySettings not found. Run npm run seed:admin first.');
    }
    const admin = await User.findOne({ dairyId: dairy._id, role: 'admin' });
    if (!admin) {
      throw new Error('Admin user not found. Run npm run seed:admin first.');
    }

    const summary = await runDemoSeed({
      nodeEnv: env.NODE_ENV,
      dairyId: dairy._id as Types.ObjectId,
      adminId: admin._id as Types.ObjectId,
      encryptionKey: env.FIELD_ENCRYPTION_KEY,
    });
    console.log('[seed:demo] Completed:', summary);
  } finally {
    await disconnectDatabase();
  }
}

if (require.main === module) {
  runCli().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[seed:demo] Failed: ${message}`);
    process.exit(1);
  });
}

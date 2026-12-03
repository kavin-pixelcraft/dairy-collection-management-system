import { Types } from 'mongoose';
import { UserRole } from '../constants';
import { DairySettings, Farmer, MilkCollection, Payment } from '../models';
import { ApiError } from '../utils/ApiError';
import { formatUtcDateKey, normalizeUtcDateKey } from '../utils/date';

export interface DailyTrendPoint {
  date: string;
  morningCentilitres: number;
  eveningCentilitres: number;
  totalCentilitres: number;
  totalAmountPaise: number;
}

export interface MonthlyPerformancePoint {
  month: string;
  cowCentilitres: number;
  buffaloCentilitres: number;
  totalCentilitres: number;
  totalAmountPaise: number;
}

export interface RecentCollectionItem {
  id: string;
  farmerId: string;
  farmerCode: string;
  farmerName: string;
  collectionDate: string;
  session: 'morning' | 'evening';
  milkType: 'cow' | 'buffalo';
  quantityCentilitres: number;
  fatTenths: number;
  snfTenths: number;
  ratePerLitrePaise: number;
  totalAmountPaise: number;
}

export interface DashboardSummary {
  dairy: {
    dairyName: string;
    currencyCode: string;
    currencySymbol: string;
    timezone: string;
    morningSessionLabel: string;
    eveningSessionLabel: string;
  };
  asOfDate: string;
  farmers: {
    total: number;
    active: number;
  };
  today: {
    totalCentilitres: number;
    morningCentilitres: number;
    eveningCentilitres: number;
    totalAmountPaise: number;
    entryCount: number;
  };
  financials: {
    totalPayablePaise: number;
    totalPaidPaise: number;
    pendingBalancePaise: number;
  } | null;
  dailyTrend: DailyTrendPoint[];
  monthlyPerformance: MonthlyPerformancePoint[];
  recentCollections: RecentCollectionItem[];
}

export async function getDashboardSummary(
  dairyId: Types.ObjectId,
  role: UserRole,
  referenceDate: Date = new Date()
): Promise<DashboardSummary> {
  const todayKey = normalizeUtcDateKey(referenceDate);

  const fourteenDaysAgoKey = new Date(todayKey);
  fourteenDaysAgoKey.setUTCDate(fourteenDaysAgoKey.getUTCDate() - 13);

  const sixMonthsStartKey = new Date(
    Date.UTC(todayKey.getUTCFullYear(), todayKey.getUTCMonth() - 5, 1)
  );

  const [
    dairy,
    totalFarmers,
    activeFarmers,
    todayAgg,
    dailyTrendAgg,
    monthlyAgg,
    recentDocs,
    totalPayableAgg,
    totalPaidAgg,
  ] = await Promise.all([
    DairySettings.findById(dairyId)
      .select(
        'dairyName currencyCode currencySymbol timezone morningSessionLabel eveningSessionLabel'
      )
      .lean(),
    Farmer.countDocuments({ dairyId }),
    Farmer.countDocuments({ dairyId, status: 'active' }),
    MilkCollection.aggregate<{
      _id: 'morning' | 'evening';
      centilitres: number;
      amountPaise: number;
      count: number;
    }>([
      {
        $match: {
          dairyId,
          status: 'recorded',
          collectionDate: todayKey,
        },
      },
      {
        $group: {
          _id: '$session',
          centilitres: { $sum: '$quantityCentilitres' },
          amountPaise: { $sum: '$totalAmountPaise' },
          count: { $sum: 1 },
        },
      },
    ]),
    MilkCollection.aggregate<{
      _id: string;
      morningCentilitres: number;
      eveningCentilitres: number;
      totalCentilitres: number;
      totalAmountPaise: number;
    }>([
      {
        $match: {
          dairyId,
          status: 'recorded',
          collectionDate: { $gte: fourteenDaysAgoKey, $lte: todayKey },
        },
      },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$collectionDate' } },
          morningCentilitres: {
            $sum: { $cond: [{ $eq: ['$session', 'morning'] }, '$quantityCentilitres', 0] },
          },
          eveningCentilitres: {
            $sum: { $cond: [{ $eq: ['$session', 'evening'] }, '$quantityCentilitres', 0] },
          },
          totalCentilitres: { $sum: '$quantityCentilitres' },
          totalAmountPaise: { $sum: '$totalAmountPaise' },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    MilkCollection.aggregate<{
      _id: string;
      cowCentilitres: number;
      buffaloCentilitres: number;
      totalCentilitres: number;
      totalAmountPaise: number;
    }>([
      {
        $match: {
          dairyId,
          status: 'recorded',
          collectionDate: { $gte: sixMonthsStartKey, $lte: todayKey },
        },
      },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$collectionDate' } },
          cowCentilitres: {
            $sum: { $cond: [{ $eq: ['$milkType', 'cow'] }, '$quantityCentilitres', 0] },
          },
          buffaloCentilitres: {
            $sum: { $cond: [{ $eq: ['$milkType', 'buffalo'] }, '$quantityCentilitres', 0] },
          },
          totalCentilitres: { $sum: '$quantityCentilitres' },
          totalAmountPaise: { $sum: '$totalAmountPaise' },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    MilkCollection.find({ dairyId, status: 'recorded' })
      .sort({ collectionDate: -1, createdAt: -1 })
      .limit(8)
      .lean(),
    role === 'admin'
      ? MilkCollection.aggregate<{ totalPaise: number }>([
          { $match: { dairyId, status: 'recorded' } },
          { $group: { _id: null, totalPaise: { $sum: '$totalAmountPaise' } } },
        ])
      : Promise.resolve([]),
    role === 'admin'
      ? Payment.aggregate<{ totalPaise: number }>([
          { $match: { dairyId, status: 'completed' } },
          { $group: { _id: null, totalPaise: { $sum: '$amountPaise' } } },
        ])
      : Promise.resolve([]),
  ]);

  if (!dairy) {
    throw ApiError.notFound('Dairy settings not found', 'DAIRY_NOT_FOUND');
  }

  let morningCentilitres = 0;
  let eveningCentilitres = 0;
  let todayAmountPaise = 0;
  let entryCount = 0;

  for (const row of todayAgg) {
    if (row._id === 'morning') {
      morningCentilitres = row.centilitres;
    } else if (row._id === 'evening') {
      eveningCentilitres = row.centilitres;
    }
    todayAmountPaise += row.amountPaise;
    entryCount += row.count;
  }

  const financials =
    role === 'admin'
      ? (() => {
          const totalPayablePaise = totalPayableAgg[0]?.totalPaise ?? 0;
          const totalPaidPaise = totalPaidAgg[0]?.totalPaise ?? 0;
          return {
            totalPayablePaise,
            totalPaidPaise,
            pendingBalancePaise: totalPayablePaise - totalPaidPaise,
          };
        })()
      : null;

  return {
    dairy: {
      dairyName: dairy.dairyName,
      currencyCode: dairy.currencyCode,
      currencySymbol: dairy.currencySymbol,
      timezone: dairy.timezone,
      morningSessionLabel: dairy.morningSessionLabel,
      eveningSessionLabel: dairy.eveningSessionLabel,
    },
    asOfDate: formatUtcDateKey(todayKey),
    farmers: {
      total: totalFarmers,
      active: activeFarmers,
    },
    today: {
      totalCentilitres: morningCentilitres + eveningCentilitres,
      morningCentilitres,
      eveningCentilitres,
      totalAmountPaise: todayAmountPaise,
      entryCount,
    },
    financials,
    dailyTrend: dailyTrendAgg.map((d) => ({
      date: d._id,
      morningCentilitres: d.morningCentilitres,
      eveningCentilitres: d.eveningCentilitres,
      totalCentilitres: d.totalCentilitres,
      totalAmountPaise: d.totalAmountPaise,
    })),
    monthlyPerformance: monthlyAgg.map((m) => ({
      month: m._id,
      cowCentilitres: m.cowCentilitres,
      buffaloCentilitres: m.buffaloCentilitres,
      totalCentilitres: m.totalCentilitres,
      totalAmountPaise: m.totalAmountPaise,
    })),
    recentCollections: recentDocs.map((c) => ({
      id: String(c._id),
      farmerId: String(c.farmer),
      farmerCode: c.farmerCodeSnapshot,
      farmerName: c.farmerNameSnapshot,
      collectionDate: formatUtcDateKey(c.collectionDate),
      session: c.session,
      milkType: c.milkType,
      quantityCentilitres: c.quantityCentilitres,
      fatTenths: c.fatTenths,
      snfTenths: c.snfTenths,
      ratePerLitrePaise: c.ratePerLitrePaise,
      totalAmountPaise: c.totalAmountPaise,
    })),
  };
}

import {
  AlertTriangle,
  Ban,
  Droplets,
  IndianRupee,
  Moon,
  Pencil,
  Plus,
  Sun,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  getRatesStatusRequest,
  initDefaultRatesRequest,
  listCollectionsRequest,
} from '../api/collections';
import { listFarmersRequest } from '../api/farmers';
import { extractApiErrorMessage } from '../api/http';
import { CollectionFormModal } from '../components/collections/CollectionFormModal';
import { VoidCollectionModal } from '../components/collections/VoidCollectionModal';
import { AppShell } from '../components/layout/AppShell';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Pagination } from '../components/ui/Pagination';
import { Skeleton } from '../components/ui/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type {
  CollectionListSummary,
  CollectionSession,
  CollectionStatus,
  Farmer,
  MilkCollectionRecord,
  MilkType,
  PaginationMeta,
  RatesStatusResponse,
} from '../types/api';
import {
  formatLitresFromCentilitres,
  formatPercentFromTenths,
  formatRupeesFromPaise,
  formatShortDate,
} from '../utils/format';

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function getMonthStartIso(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

export function CollectionsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isAdmin = user?.role === 'admin';

  const [records, setRecords] = useState<MilkCollectionRecord[]>([]);
  const [summary, setSummary] = useState<CollectionListSummary>({
    totalEntries: 0,
    totalCentilitres: 0,
    morningCentilitres: 0,
    eveningCentilitres: 0,
    totalAmountPaise: 0,
  });
  const [meta, setMeta] = useState<PaginationMeta>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [activeFarmers, setActiveFarmers] = useState<Farmer[]>([]);
  const [ratesStatus, setRatesStatus] = useState<RatesStatusResponse | null>(null);
  const [initializingRates, setInitializingRates] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sessionFilter, setSessionFilter] = useState<'all' | CollectionSession>('all');
  const [milkTypeFilter, setMilkTypeFilter] = useState<'all' | MilkType>('all');
  const [farmerFilter, setFarmerFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CollectionStatus>('recorded');
  const [page, setPage] = useState(1);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<MilkCollectionRecord | null>(null);
  const [voidTarget, setVoidTarget] = useState<MilkCollectionRecord | null>(null);

  const loadMetadata = useCallback(async () => {
    try {
      const [farmersRes, ratesRes] = await Promise.all([
        listFarmersRequest({ status: 'active', page: 1, limit: 50 }),
        getRatesStatusRequest(),
      ]);
      setActiveFarmers(farmersRes.items);
      setRatesStatus(ratesRes);
    } catch {
      // Non-fatal; main table handles connectivity errors
    }
  }, []);

  const loadCollections = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listCollectionsRequest({
        page,
        limit: 10,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        session: sessionFilter,
        milkType: milkTypeFilter,
        farmerId: farmerFilter || undefined,
        status: statusFilter,
      });
      setRecords(res.items);
      setSummary(res.summary);
      setMeta(res.meta);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load milk collection records.'));
    } finally {
      setLoading(false);
    }
  }, [page, dateFrom, dateTo, sessionFilter, milkTypeFilter, farmerFilter, statusFilter]);

  useEffect(() => {
    void loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    void loadCollections();
  }, [loadCollections]);

  async function handleInitDefaultRates() {
    setInitializingRates(true);
    try {
      await initDefaultRatesRequest();
      showToast('Standard Cow & Buffalo milk rates initialized', 'success');
      await loadMetadata();
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Failed to initialize default rates'), 'error');
    } finally {
      setInitializingRates(false);
    }
  }

  function canEditRecord(record: MilkCollectionRecord): boolean {
    if (record.status === 'voided') return false;
    if (isAdmin) return true;
    return record.recordedBy === user?.id && record.collectionDate === getTodayIso();
  }

  const missingRates =
    ratesStatus !== null && (!ratesStatus.hasCowRate || !ratesStatus.hasBuffaloRate);

  return (
    <AppShell
      title="Milk Collections"
      subtitle="Record daily morning & evening collections with automatic Fat/SNF rate calculation"
      actions={
        <Button
          size="sm"
          onClick={() => {
            setEditingRecord(null);
            setIsFormOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Record Collection
        </Button>
      }
    >
      {missingRates && (
        <div className="mb-6 flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <p className="text-sm font-semibold text-amber-900">
                Active milk rate rules are not configured yet
              </p>
              <p className="mt-0.5 text-xs text-amber-800">
                {isAdmin
                  ? 'Initialize standard Cow (₹38.00/L base) and Buffalo (₹54.00/L base) rate rules to start recording collections.'
                  : 'Ask an administrator to initialize or configure Cow and Buffalo milk rate rules.'}
              </p>
            </div>
          </div>
          {isAdmin && (
            <Button
              size="sm"
              onClick={() => void handleInitDefaultRates()}
              isLoading={initializingRates}
              className="shrink-0"
            >
              Initialize Standard Rates
            </Button>
          )}
        </div>
      )}

      {/* Real Filtered Summary Strip */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Filtered Total Volume</p>
            <Droplets className="h-4 w-4 text-dairy-700" />
          </div>
          <p className="mt-1.5 text-xl font-semibold text-slate-900 tabular-nums">
            {formatLitresFromCentilitres(summary.totalCentilitres)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {summary.totalEntries} recorded {summary.totalEntries === 1 ? 'entry' : 'entries'}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Morning Shift</p>
            <Sun className="h-4 w-4 text-navy-700" />
          </div>
          <p className="mt-1.5 text-xl font-semibold text-slate-900 tabular-nums">
            {formatLitresFromCentilitres(summary.morningCentilitres)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Active filter total</p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Evening Shift</p>
            <Moon className="h-4 w-4 text-slate-600" />
          </div>
          <p className="mt-1.5 text-xl font-semibold text-slate-900 tabular-nums">
            {formatLitresFromCentilitres(summary.eveningCentilitres)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Active filter total</p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Total Collection Value</p>
            <IndianRupee className="h-4 w-4 text-dairy-700" />
          </div>
          <p className="mt-1.5 text-xl font-semibold text-slate-900 tabular-nums">
            {formatRupeesFromPaise(summary.totalAmountPaise)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Integer-paise total</p>
        </Card>
      </div>

      <Card>
        {/* Filter Controls */}
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant={dateFrom === getTodayIso() && dateTo === getTodayIso() ? 'primary' : 'secondary'}
                onClick={() => {
                  const t = getTodayIso();
                  setDateFrom(t);
                  setDateTo(t);
                  setPage(1);
                }}
              >
                Today
              </Button>
              <Button
                size="sm"
                variant={dateFrom === getMonthStartIso() && dateTo === getTodayIso() ? 'primary' : 'secondary'}
                onClick={() => {
                  setDateFrom(getMonthStartIso());
                  setDateTo(getTodayIso());
                  setPage(1);
                }}
              >
                This Month
              </Button>
              {(dateFrom || dateTo || sessionFilter !== 'all' || milkTypeFilter !== 'all' || farmerFilter || statusFilter !== 'recorded') && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setDateFrom('');
                    setDateTo('');
                    setSessionFilter('all');
                    setMilkTypeFilter('all');
                    setFarmerFilter('');
                    setStatusFilter('recorded');
                    setPage(1);
                  }}
                >
                  Reset Filters
                </Button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
            <input
              type="date"
              aria-label="Date from"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700"
            />
            <input
              type="date"
              aria-label="Date to"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700"
            />
            <select
              aria-label="Filter by farmer"
              value={farmerFilter}
              onChange={(e) => {
                setFarmerFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700"
            >
              <option value="">All Farmers</option>
              {activeFarmers.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.farmerCode} — {f.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by session"
              value={sessionFilter}
              onChange={(e) => {
                setSessionFilter(e.target.value as 'all' | CollectionSession);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700"
            >
              <option value="all">All Sessions</option>
              <option value="morning">Morning</option>
              <option value="evening">Evening</option>
            </select>
            <select
              aria-label="Filter by milk type"
              value={milkTypeFilter}
              onChange={(e) => {
                setMilkTypeFilter(e.target.value as 'all' | MilkType);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700"
            >
              <option value="all">All Milk Types</option>
              <option value="cow">Cow Milk</option>
              <option value="buffalo">Buffalo Milk</option>
            </select>
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'all' | CollectionStatus);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700"
            >
              <option value="recorded">Recorded Only</option>
              <option value="voided">Voided Only</option>
              <option value="all">All Statuses</option>
            </select>
          </div>
        </div>

        {error && (
          <div className="p-4">
            <ErrorBanner message={error} onRetry={() => void loadCollections()} />
          </div>
        )}

        {loading ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </div>
        ) : records.length === 0 ? (
          <EmptyState
            icon={Droplets}
            title="No milk collection records found"
            description="Record your first morning or evening milk collection entry or adjust your active filters."
            action={
              <Button
                size="sm"
                onClick={() => {
                  setEditingRecord(null);
                  setIsFormOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Record Collection
              </Button>
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <th className="px-5 py-3">Date</th>
                    <th className="px-5 py-3">Farmer</th>
                    <th className="px-5 py-3">Shift</th>
                    <th className="px-5 py-3">Type</th>
                    <th className="px-5 py-3 text-right">Quantity</th>
                    <th className="px-5 py-3 text-right">Fat / SNF</th>
                    <th className="px-5 py-3 text-right">Rate/L</th>
                    <th className="px-5 py-3 text-right">Total</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {records.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3 text-xs text-slate-600 tabular-nums">
                        {formatShortDate(rec.collectionDate)}
                      </td>
                      <td className="px-5 py-3">
                        <span className="font-medium text-slate-900">{rec.farmerName}</span>
                        <span className="ml-2 text-xs text-slate-500">{rec.farmerCode}</span>
                      </td>
                      <td className="px-5 py-3">
                        <Badge variant={rec.session === 'morning' ? 'navy' : 'neutral'}>
                          {rec.session === 'morning' ? 'Morning' : 'Evening'}
                        </Badge>
                      </td>
                      <td className="px-5 py-3">
                        <Badge variant={rec.milkType === 'buffalo' ? 'green' : 'neutral'}>
                          {rec.milkType === 'buffalo' ? 'Buffalo' : 'Cow'}
                        </Badge>
                      </td>
                      <td className="px-5 py-3 text-right font-medium text-slate-900 tabular-nums">
                        {formatLitresFromCentilitres(rec.quantityCentilitres)}
                      </td>
                      <td className="px-5 py-3 text-right text-xs text-slate-600 tabular-nums">
                        {formatPercentFromTenths(rec.fatTenths)} /{' '}
                        {formatPercentFromTenths(rec.snfTenths)}
                      </td>
                      <td className="px-5 py-3 text-right text-slate-600 tabular-nums">
                        {formatRupeesFromPaise(rec.ratePerLitrePaise)}
                      </td>
                      <td className="px-5 py-3 text-right font-semibold text-slate-900 tabular-nums">
                        {formatRupeesFromPaise(rec.totalAmountPaise)}
                      </td>
                      <td className="px-5 py-3">
                        <Badge variant={rec.status === 'recorded' ? 'green' : 'red'}>
                          {rec.status}
                        </Badge>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {canEditRecord(rec) && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setEditingRecord(rec);
                                setIsFormOpen(true);
                              }}
                              title="Edit collection"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          {isAdmin && rec.status === 'recorded' && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setVoidTarget(rec)}
                              title="Void collection"
                            >
                              <Ban className="h-3.5 w-3.5 text-red-600" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination meta={meta} onPageChange={setPage} />
          </>
        )}
      </Card>

      <CollectionFormModal
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        farmers={activeFarmers}
        initialRecord={editingRecord}
        onSaved={() => void loadCollections()}
        onOpenExistingById={(existingId) => {
          const found = records.find((r) => r.id === existingId);
          if (found) {
            setEditingRecord(found);
          } else {
            setIsFormOpen(false);
            showToast('Switch filters to view and edit that existing entry.', 'info');
          }
        }}
      />

      <VoidCollectionModal
        record={voidTarget}
        onClose={() => setVoidTarget(null)}
        onVoided={() => void loadCollections()}
      />
    </AppShell>
  );
}

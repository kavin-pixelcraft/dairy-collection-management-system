import {
  FileText,
  IndianRupee,
  Plus,
  Receipt,
  Search,
  Users,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/http';
import { getFarmerLedgerRequest, listPaymentsRequest } from '../api/payments';
import { AppShell } from '../components/layout/AppShell';
import { MonthlyStatementModal } from '../components/payments/MonthlyStatementModal';
import { RecordPaymentModal } from '../components/payments/RecordPaymentModal';
import { ReversePaymentModal } from '../components/payments/ReversePaymentModal';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Pagination } from '../components/ui/Pagination';
import { Skeleton } from '../components/ui/Skeleton';
import { useDebounce } from '../hooks/useDebounce';
import type {
  FarmerLedgerItem,
  FarmerLedgerSummary,
  FarmerStatus,
  ListPaymentsResponse,
  PaginationMeta,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
} from '../types/api';
import { formatRupeesFromPaise, formatShortDate } from '../utils/format';

export function PaymentsPage() {
  const [activeTab, setActiveTab] = useState<'ledger' | 'history'>('ledger');

  // Ledger state
  const [ledger, setLedger] = useState<FarmerLedgerSummary | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(true);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebounce(searchInput, 250);
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'pending' | 'settled'>('all');
  const [farmerStatusFilter, setFarmerStatusFilter] = useState<'all' | FarmerStatus>('all');

  // Payment history state
  const [historyData, setHistoryData] = useState<ListPaymentsResponse | null>(null);
  const [historyMeta, setHistoryMeta] = useState<PaginationMeta | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<'all' | PaymentStatus>('all');
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [farmerFilter, setFarmerFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Modal state
  const [recordOpen, setRecordOpen] = useState(false);
  const [preselectedFarmerId, setPreselectedFarmerId] = useState<string | undefined>(undefined);
  const [selectedPayment, setSelectedPayment] = useState<PaymentRecord | null>(null);
  const [statementTarget, setStatementTarget] = useState<FarmerLedgerItem | null>(null);

  const loadLedger = useCallback(async () => {
    setLedgerLoading(true);
    setLedgerError(null);
    try {
      const data = await getFarmerLedgerRequest({
        ...(debouncedSearch.trim() ? { search: debouncedSearch.trim() } : {}),
        balanceStatus: balanceFilter,
        farmerStatus: farmerStatusFilter,
      });
      setLedger(data);
    } catch (err) {
      setLedgerError(extractApiErrorMessage(err, 'Failed to load farmer ledger.'));
    } finally {
      setLedgerLoading(false);
    }
  }, [debouncedSearch, balanceFilter, farmerStatusFilter]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await listPaymentsRequest({
        page,
        limit: 10,
        status: statusFilter,
        method: methodFilter,
        ...(farmerFilter ? { farmerId: farmerFilter } : {}),
        ...(dateFrom ? { dateFrom } : {}),
        ...(dateTo ? { dateTo } : {}),
      });
      setHistoryData(res.data);
      setHistoryMeta(res.meta);
    } catch (err) {
      setHistoryError(extractApiErrorMessage(err, 'Failed to load payment history.'));
    } finally {
      setHistoryLoading(false);
    }
  }, [page, statusFilter, methodFilter, farmerFilter, dateFrom, dateTo]);

  useEffect(() => {
    void loadLedger();
  }, [loadLedger]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  function refreshAll() {
    void loadLedger();
    void loadHistory();
  }

  function openPayModal(farmerId?: string) {
    setPreselectedFarmerId(farmerId);
    setRecordOpen(true);
  }

  return (
    <AppShell
      title="Payments & Settlements"
      subtitle="Integer-paise supplier ledger, payouts with idempotency protection, atomic reversals, and monthly statements"
      actions={
        <Button size="sm" onClick={() => openPayModal(undefined)}>
          <Plus className="h-4 w-4" />
          Record Payment
        </Button>
      }
    >
      {/* Top KPI Cards */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Total Earned (Recorded)</p>
            <IndianRupee className="h-4 w-4 text-navy-700" />
          </div>
          <p className="mt-2 text-xl font-semibold text-slate-900 tabular-nums">
            {ledger ? formatRupeesFromPaise(ledger.totals.totalEarnedPaise) : '—'}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Total Settled (Completed)</p>
            <Receipt className="h-4 w-4 text-dairy-700" />
          </div>
          <p className="mt-2 text-xl font-semibold text-dairy-700 tabular-nums">
            {ledger ? formatRupeesFromPaise(ledger.totals.totalPaidPaise) : '—'}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Pending Balance Due</p>
            <Wallet className="h-4 w-4 text-amber-700" />
          </div>
          <p className="mt-2 text-xl font-semibold text-amber-700 tabular-nums">
            {ledger ? formatRupeesFromPaise(ledger.totals.totalPendingPaise) : '—'}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Farmers With Dues</p>
            <Users className="h-4 w-4 text-slate-500" />
          </div>
          <p className="mt-2 text-xl font-semibold text-slate-900 tabular-nums">
            {ledger ? ledger.totals.farmersWithPendingCount : '—'}
          </p>
        </Card>
      </div>

      {/* Tabs Card */}
      <Card>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 pt-3">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('ledger')}
              className={`border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors ${
                activeTab === 'ledger'
                  ? 'border-navy-800 text-navy-800'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Farmer Running Ledger ({ledger?.items.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors ${
                activeTab === 'history'
                  ? 'border-navy-800 text-navy-800'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Payment History ({historyMeta?.total ?? 0})
            </button>
          </div>
        </div>

        {activeTab === 'ledger' ? (
          <div>
            {/* Ledger Filters */}
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 bg-slate-50/50 p-4">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search farmer name, code, phone, village..."
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm"
                />
              </div>
              <select
                value={balanceFilter}
                onChange={(e) =>
                  setBalanceFilter(e.target.value as 'all' | 'pending' | 'settled')
                }
                aria-label="Filter by balance status"
                className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="all">All Balances</option>
                <option value="pending">Pending Dues Only</option>
                <option value="settled">Settled / Zero Due</option>
              </select>
              <select
                value={farmerStatusFilter}
                onChange={(e) =>
                  setFarmerStatusFilter(e.target.value as 'all' | FarmerStatus)
                }
                aria-label="Filter by farmer status"
                className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="all">All Suppliers</option>
                <option value="active">Active Suppliers</option>
                <option value="inactive">Inactive Suppliers</option>
              </select>
            </div>

            {ledgerError && (
              <div className="p-4">
                <ErrorBanner message={ledgerError} onRetry={() => void loadLedger()} />
              </div>
            )}

            {ledgerLoading ? (
              <div className="space-y-3 p-5">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : !ledger || ledger.items.length === 0 ? (
              <EmptyState
                icon={Wallet}
                title="No matching farmer balances"
                description="Adjust your filters or record milk collections to start tracking farmer payables."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <th className="px-5 py-3">Farmer</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Earned</th>
                      <th className="px-5 py-3 text-right">Paid</th>
                      <th className="px-5 py-3 text-right">Pending Due</th>
                      <th className="px-5 py-3">Last Payout</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ledger.items.map((item) => (
                      <tr key={item.farmerId} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3">
                          <Link
                            to={`/farmers/${item.farmerId}`}
                            className="font-medium text-navy-800 hover:underline"
                          >
                            {item.name}
                          </Link>
                          <p className="text-xs text-slate-500">
                            {item.farmerCode} · {item.villageOrAddress}
                          </p>
                        </td>
                        <td className="px-5 py-3">
                          <Badge variant={item.status === 'active' ? 'green' : 'neutral'}>
                            {item.status}
                          </Badge>
                        </td>
                        <td className="px-5 py-3 text-right text-slate-700 tabular-nums">
                          {formatRupeesFromPaise(item.totalEarnedPaise)}
                        </td>
                        <td className="px-5 py-3 text-right text-dairy-700 tabular-nums">
                          {formatRupeesFromPaise(item.totalPaidPaise)}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold tabular-nums">
                          <span
                            className={
                              item.pendingBalancePaise > 0
                                ? 'text-amber-700'
                                : 'text-slate-600'
                            }
                          >
                            {formatRupeesFromPaise(item.pendingBalancePaise)}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-500 tabular-nums">
                          {item.lastPaymentDate ? formatShortDate(item.lastPaymentDate) : '—'}
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex justify-end gap-2">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setStatementTarget(item)}
                            >
                              <FileText className="h-3.5 w-3.5" />
                              Statement
                            </Button>
                            {item.pendingBalancePaise > 0 && (
                              <Button
                                size="sm"
                                onClick={() => openPayModal(item.farmerId)}
                              >
                                Settle
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div>
            {/* Payment History Filters */}
            <div className="grid grid-cols-1 gap-3 border-b border-slate-100 bg-slate-50/50 p-4 sm:grid-cols-2 lg:grid-cols-5">
              <select
                value={farmerFilter}
                onChange={(e) => {
                  setFarmerFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter payments by farmer"
                className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="">All Farmers</option>
                {(ledger?.items ?? []).map((f) => (
                  <option key={f.farmerId} value={f.farmerId}>
                    {f.farmerCode} — {f.name}
                  </option>
                ))}
              </select>

              <select
                value={methodFilter}
                onChange={(e) => {
                  setMethodFilter(e.target.value as 'all' | PaymentMethod);
                  setPage(1);
                }}
                aria-label="Filter payments by method"
                className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="all">All Methods</option>
                <option value="cash">Cash</option>
                <option value="bank_transfer">Bank Transfer</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as 'all' | PaymentStatus);
                  setPage(1);
                }}
                aria-label="Filter payments by status"
                className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="all">All Statuses</option>
                <option value="completed">Completed</option>
                <option value="reversed">Reversed</option>
              </select>

              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
                aria-label="Payment date from"
                className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
              />
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                aria-label="Payment date to"
                className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
              />
            </div>

            {historyData && (
              <div className="flex flex-wrap gap-4 border-b border-slate-100 bg-white px-5 py-2.5 text-xs text-slate-600">
                <span>
                  Completed ({historyData.summary.completedCount}):{' '}
                  <strong className="text-dairy-700 tabular-nums">
                    {formatRupeesFromPaise(historyData.summary.completedAmountPaise)}
                  </strong>
                </span>
                <span>
                  Reversed ({historyData.summary.reversedCount}):{' '}
                  <strong className="text-red-700 tabular-nums">
                    {formatRupeesFromPaise(historyData.summary.reversedAmountPaise)}
                  </strong>
                </span>
              </div>
            )}

            {historyError && (
              <div className="p-4">
                <ErrorBanner message={historyError} onRetry={() => void loadHistory()} />
              </div>
            )}

            {historyLoading ? (
              <div className="space-y-3 p-5">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : !historyData || historyData.items.length === 0 ? (
              <EmptyState
                icon={Receipt}
                title="No payments found"
                description="Completed or reversed payouts matching your filters will appear here."
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        <th className="px-5 py-3">Voucher #</th>
                        <th className="px-5 py-3">Date</th>
                        <th className="px-5 py-3">Farmer</th>
                        <th className="px-5 py-3">Method &amp; Ref</th>
                        <th className="px-5 py-3 text-right">Amount</th>
                        <th className="px-5 py-3">Status</th>
                        <th className="px-5 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {historyData.items.map((p) => (
                        <tr key={p.id} className="hover:bg-slate-50/60">
                          <td className="px-5 py-3 font-medium text-navy-800 tabular-nums">
                            {p.paymentNumber}
                          </td>
                          <td className="px-5 py-3 text-xs text-slate-600 tabular-nums">
                            {formatShortDate(p.paymentDate)}
                          </td>
                          <td className="px-5 py-3">
                            <Link
                              to={`/farmers/${p.farmerId}`}
                              className="font-medium text-slate-900 hover:underline"
                            >
                              {p.farmerName ?? 'Farmer'}
                            </Link>
                            {p.farmerCode && (
                              <p className="text-xs text-slate-500">{p.farmerCode}</p>
                            )}
                          </td>
                          <td className="px-5 py-3 text-xs text-slate-700">
                            <span className="capitalize">
                              {p.method === 'bank_transfer' ? 'Bank Transfer' : 'Cash'}
                            </span>
                            {p.referenceNumber && (
                              <p className="text-slate-500">{p.referenceNumber}</p>
                            )}
                          </td>
                          <td className="px-5 py-3 text-right font-semibold tabular-nums">
                            {formatRupeesFromPaise(p.amountPaise)}
                          </td>
                          <td className="px-5 py-3">
                            <Badge variant={p.status === 'completed' ? 'green' : 'red'}>
                              {p.status}
                            </Badge>
                          </td>
                          <td className="px-5 py-3 text-right">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setSelectedPayment(p)}
                            >
                              {p.status === 'completed' ? 'View / Reverse' : 'Audit Log'}
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {historyMeta && (
                  <Pagination meta={historyMeta} onPageChange={(nextPage) => setPage(nextPage)} />
                )}
              </>
            )}
          </div>
        )}
      </Card>

      <RecordPaymentModal
        isOpen={recordOpen}
        onClose={() => setRecordOpen(false)}
        ledgerItems={ledger?.items ?? []}
        preselectedFarmerId={preselectedFarmerId}
        onRecorded={refreshAll}
      />

      <ReversePaymentModal
        payment={selectedPayment}
        onClose={() => setSelectedPayment(null)}
        onReversed={refreshAll}
      />

      <MonthlyStatementModal
        farmerId={statementTarget?.farmerId ?? null}
        farmerLabel={
          statementTarget ? `${statementTarget.farmerCode} · ${statementTarget.name}` : undefined
        }
        onClose={() => setStatementTarget(null)}
      />
    </AppShell>
  );
}

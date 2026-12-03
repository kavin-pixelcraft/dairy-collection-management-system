import { useCallback, useEffect, useState } from 'react';
import { extractApiErrorMessage } from '../../api/http';
import { getFarmerMonthlyStatementRequest } from '../../api/payments';
import type { MonthlyStatementResponse } from '../../types/api';
import {
  formatLitresFromCentilitres,
  formatMonthLabel,
  formatRupeesFromPaise,
  formatShortDate,
} from '../../utils/format';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/ErrorBanner';
import { Modal } from '../ui/Modal';
import { Skeleton } from '../ui/Skeleton';

interface MonthlyStatementModalProps {
  farmerId: string | null;
  farmerLabel?: string;
  onClose: () => void;
}

function getCurrentMonthIso(): string {
  return new Date().toISOString().slice(0, 7);
}

export function MonthlyStatementModal({
  farmerId,
  farmerLabel,
  onClose,
}: MonthlyStatementModalProps) {
  const [month, setMonth] = useState(getCurrentMonthIso);
  const [statement, setStatement] = useState<MonthlyStatementResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStatement = useCallback(async () => {
    if (!farmerId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getFarmerMonthlyStatementRequest(farmerId, month);
      setStatement(data);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load monthly statement.'));
    } finally {
      setLoading(false);
    }
  }, [farmerId, month]);

  useEffect(() => {
    if (farmerId) {
      void loadStatement();
    }
  }, [farmerId, loadStatement]);

  return (
    <Modal
      isOpen={Boolean(farmerId)}
      onClose={onClose}
      title="Monthly Farmer Settlement Statement"
      subtitle={farmerLabel}
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
          <div>
            <p className="text-xs font-medium text-slate-600">Statement Month</p>
            <p className="text-sm font-semibold text-navy-800">{formatMonthLabel(month)}</p>
          </div>
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            aria-label="Statement month"
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
          />
        </div>

        {error && <ErrorBanner message={error} onRetry={() => void loadStatement()} />}

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-44 w-full" />
          </div>
        ) : statement ? (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-[11px] text-slate-500">Opening Bal.</p>
                <p className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                  {formatRupeesFromPaise(statement.summary.openingBalancePaise)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-[11px] text-slate-500">Month Milk</p>
                <p className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                  {formatLitresFromCentilitres(statement.summary.monthTotalCentilitres)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-[11px] text-slate-500">Month Earned</p>
                <p className="mt-1 text-sm font-semibold text-navy-800 tabular-nums">
                  {formatRupeesFromPaise(statement.summary.monthEarnedPaise)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-[11px] text-slate-500">Completed Paid</p>
                <p className="mt-1 text-sm font-semibold text-dairy-700 tabular-nums">
                  {formatRupeesFromPaise(statement.summary.monthCompletedPaidPaise)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-[11px] text-slate-500">Month Reversed</p>
                <p className="mt-1 text-sm font-semibold text-red-700 tabular-nums">
                  {formatRupeesFromPaise(statement.summary.monthReversedPaise)}
                </p>
              </div>
              <div className="rounded-lg border border-dairy-200 bg-dairy-50/70 p-3">
                <p className="text-[11px] text-dairy-800">Closing Bal.</p>
                <p className="mt-1 text-sm font-bold text-dairy-800 tabular-nums">
                  {formatRupeesFromPaise(statement.summary.closingBalancePaise)}
                </p>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Payments in {formatMonthLabel(statement.month)} ({statement.payments.length})
              </h3>
              {statement.payments.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                  No payment vouchers recorded in this month.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Payment #</th>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Method</th>
                        <th className="px-3 py-2 text-right">Amount</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {statement.payments.map((p) => (
                        <tr key={p.id}>
                          <td className="px-3 py-2 font-medium text-navy-800">{p.paymentNumber}</td>
                          <td className="px-3 py-2 tabular-nums">
                            {formatShortDate(p.paymentDate)}
                          </td>
                          <td className="px-3 py-2 capitalize">
                            {p.method === 'bank_transfer' ? 'Bank Transfer' : 'Cash'}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">
                            {formatRupeesFromPaise(p.amountPaise)}
                          </td>
                          <td className="px-3 py-2">
                            <Badge variant={p.status === 'completed' ? 'green' : 'red'}>
                              {p.status}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Milk Deliveries in {formatMonthLabel(statement.month)} ({statement.collections.length})
              </h3>
              {statement.collections.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                  No milk deliveries recorded in this month.
                </p>
              ) : (
                <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Shift / Type</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Amount</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {statement.collections.map((c) => (
                        <tr key={c.id}>
                          <td className="px-3 py-2 tabular-nums">
                            {formatShortDate(c.collectionDate)}
                          </td>
                          <td className="px-3 py-2 capitalize">
                            {c.session} · {c.milkType}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatLitresFromCentilitres(c.quantityCentilitres)}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">
                            {formatRupeesFromPaise(c.totalAmountPaise)}
                          </td>
                          <td className="px-3 py-2">
                            <Badge variant={c.status === 'recorded' ? 'green' : 'red'}>
                              {c.status}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : null}

        <div className="flex justify-end border-t border-slate-100 pt-3">
          <Button type="button" variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
}

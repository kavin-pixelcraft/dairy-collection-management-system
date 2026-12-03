import { AlertTriangle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { extractApiErrorMessage } from '../../api/http';
import { reversePaymentRequest } from '../../api/payments';
import { useToast } from '../../context/ToastContext';
import type { PaymentRecord } from '../../types/api';
import { notifyDashboardDataChanged } from '../../utils/dashboardEvents';
import { formatRupeesFromPaise, formatShortDate } from '../../utils/format';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/ErrorBanner';
import { Modal } from '../ui/Modal';

interface ReversePaymentModalProps {
  payment: PaymentRecord | null;
  onClose: () => void;
  onReversed: () => void;
}

export function ReversePaymentModal({
  payment,
  onClose,
  onReversed,
}: ReversePaymentModalProps) {
  const { showToast } = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setReason('');
    setError(null);
  }, [payment]);

  if (!payment) return null;

  const isCompleted = payment.status === 'completed';

  async function handleReverse(e: React.FormEvent) {
    e.preventDefault();
    if (!payment) return;
    if (reason.trim().length < 3) {
      setError('Enter a clear reversal reason (at least 3 characters).');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await reversePaymentRequest(payment.id, reason.trim());
      notifyDashboardDataChanged();
      showToast(
        `${res.payment.paymentNumber} reversed (${formatRupeesFromPaise(res.payment.amountPaise)} restored to pending balance)`,
        'info'
      );
      onReversed();
      onClose();
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to reverse payment.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      isOpen={Boolean(payment)}
      onClose={onClose}
      title={`${payment.paymentNumber} — Payment Details & Audit`}
      subtitle={
        payment.farmerName
          ? `${payment.farmerCode ?? ''} · ${payment.farmerName}`
          : undefined
      }
    >
      <div className="space-y-4">
        {error && <ErrorBanner message={error} />}

        <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-4">
          <div>
            <p className="text-slate-500">Amount</p>
            <p className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
              {formatRupeesFromPaise(payment.amountPaise)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Date</p>
            <p className="mt-1 text-sm font-medium text-slate-800 tabular-nums">
              {formatShortDate(payment.paymentDate)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Method</p>
            <p className="mt-1 text-sm font-medium capitalize text-slate-800">
              {payment.method === 'bank_transfer' ? 'Bank Transfer' : 'Cash'}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Status</p>
            <div className="mt-1">
              <Badge variant={isCompleted ? 'green' : 'red'}>
                {isCompleted ? 'Completed' : 'Reversed'}
              </Badge>
            </div>
          </div>
        </div>

        {(payment.referenceNumber || payment.notes || payment.reversalReason) && (
          <div className="space-y-2 rounded-lg border border-slate-200 p-3.5 text-xs">
            {payment.referenceNumber && (
              <p>
                <span className="font-medium text-slate-600">Reference: </span>
                <span className="text-slate-900">{payment.referenceNumber}</span>
              </p>
            )}
            {payment.notes && (
              <p>
                <span className="font-medium text-slate-600">Notes: </span>
                <span className="text-slate-900">{payment.notes}</span>
              </p>
            )}
            {payment.reversalReason && (
              <p className="text-red-700">
                <span className="font-semibold">Reversal Reason: </span>
                <span>{payment.reversalReason}</span>
              </p>
            )}
          </div>
        )}

        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Audit Trail
          </h3>
          <div className="space-y-2">
            {payment.auditLog.map((entry, idx) => (
              <div
                key={`${entry.action}-${idx}`}
                className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-semibold capitalize text-navy-800">{entry.action}</span>{' '}
                  <span className="text-slate-500">by {entry.actorRole}</span>
                  {entry.reason && <p className="mt-0.5 text-slate-700">{entry.reason}</p>}
                </div>
                <span className="shrink-0 text-[11px] text-slate-400 tabular-nums">
                  {new Date(entry.timestamp).toLocaleString('en-IN')}
                </span>
              </div>
            ))}
          </div>
        </div>

        {isCompleted ? (
          <form onSubmit={handleReverse} className="space-y-3 border-t border-slate-200 pt-4">
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <p>
                Reversing this payout atomically marks it <strong>Reversed</strong> and restores{' '}
                <strong>{formatRupeesFromPaise(payment.amountPaise)}</strong> back into the
                farmer&apos;s pending balance.
              </p>
            </div>
            <div>
              <label
                htmlFor="reversalReason"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Reversal Reason (Required)
              </label>
              <input
                id="reversalReason"
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Bank NEFT bounced or duplicate voucher"
                className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={onClose}>
                Close
              </Button>
              <Button type="submit" variant="danger" isLoading={submitting}>
                Reverse Payment
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex justify-end border-t border-slate-100 pt-3">
            <Button type="button" variant="secondary" onClick={onClose}>
              Close
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}

import { useEffect, useState } from 'react';
import { voidCollectionRequest } from '../../api/collections';
import { extractApiErrorMessage } from '../../api/http';
import { useToast } from '../../context/ToastContext';
import type { MilkCollectionRecord } from '../../types/api';
import { formatLitresFromCentilitres, formatRupeesFromPaise } from '../../utils/format';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/ErrorBanner';
import { Modal } from '../ui/Modal';

interface VoidCollectionModalProps {
  record: MilkCollectionRecord | null;
  onClose: () => void;
  onVoided: () => void;
}

export function VoidCollectionModal({ record, onClose, onVoided }: VoidCollectionModalProps) {
  const { showToast } = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setReason('');
    setError(null);
  }, [record]);

  if (!record) return null;

  async function handleVoid() {
    if (!record) return;
    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      setError('Please enter a reason (at least 3 characters).');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await voidCollectionRequest(record.id, trimmed);
      showToast('Milk collection voided cleanly', 'info');
      onVoided();
      onClose();
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to void collection record.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      isOpen={Boolean(record)}
      onClose={onClose}
      title="Void Milk Collection"
      subtitle="Voided records stay in the audit trail and do not count toward payable balances"
      maxWidthClass="max-w-md"
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
          <p className="font-semibold text-slate-900">
            {record.farmerName} ({record.farmerCode})
          </p>
          <p className="mt-1">
            {record.collectionDate} · <span className="capitalize">{record.session}</span> ·{' '}
            <span className="capitalize">{record.milkType}</span> ·{' '}
            <span className="font-medium tabular-nums">
              {formatLitresFromCentilitres(record.quantityCentilitres)}
            </span>{' '}
            ({formatRupeesFromPaise(record.totalAmountPaise)})
          </p>
        </div>

        {error && <ErrorBanner title="Cannot void" message={error} />}

        <div>
          <label htmlFor="voidReason" className="mb-1 block text-xs font-medium text-slate-700">
            Reason for Voiding *
          </label>
          <textarea
            id="voidReason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Wrong farmer selected or duplicate paper slip"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
          />
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => void handleVoid()}
            isLoading={submitting}
          >
            Confirm Void
          </Button>
        </div>
      </div>
    </Modal>
  );
}

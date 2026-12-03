import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { extractApiErrorMessage } from '../../api/http';
import { createPaymentRequest } from '../../api/payments';
import { useToast } from '../../context/ToastContext';
import type { FarmerLedgerItem } from '../../types/api';
import { notifyDashboardDataChanged } from '../../utils/dashboardEvents';
import { formatRupeesFromPaise } from '../../utils/format';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/ErrorBanner';
import { Modal } from '../ui/Modal';

const positiveRupeeRegex = /^\d+(?:\.\d{1,2})?$/;

const recordPaymentSchema = z
  .object({
    farmerId: z.string().min(1, 'Select a farmer'),
    amount: z
      .string()
      .trim()
      .regex(positiveRupeeRegex, 'Enter a valid rupee amount (max 2 decimals)')
      .refine((v) => Number(v) > 0, 'Amount must be greater than ₹0.00'),
    paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid payment date'),
    method: z.enum(['cash', 'bank_transfer']),
    referenceNumber: z.string().trim().max(100).optional(),
    periodFrom: z.string().optional(),
    periodTo: z.string().optional(),
    notes: z.string().trim().max(400).optional(),
  })
  .superRefine((d, ctx) => {
    if (d.method === 'bank_transfer' && !d.referenceNumber?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['referenceNumber'],
        message: 'UTR / Transaction reference is required for bank transfers',
      });
    }
    if (d.periodFrom && d.periodTo && d.periodFrom > d.periodTo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['periodTo'],
        message: 'Period end date cannot be earlier than start date',
      });
    }
  });

type RecordPaymentValues = z.infer<typeof recordPaymentSchema>;

interface RecordPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  ledgerItems: FarmerLedgerItem[];
  preselectedFarmerId?: string;
  onRecorded: () => void;
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function paiseToRupeeInput(paise: number): string {
  return (Math.max(0, paise) / 100).toFixed(2);
}

export function RecordPaymentModal({
  isOpen,
  onClose,
  ledgerItems,
  preselectedFarmerId,
  onRecorded,
}: RecordPaymentModalProps) {
  const { showToast } = useToast();
  const [serverError, setServerError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const {
    register,
    handleSubmit,
    watch,
    reset,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<RecordPaymentValues>({
    resolver: zodResolver(recordPaymentSchema),
    defaultValues: {
      farmerId: preselectedFarmerId ?? '',
      amount: '',
      paymentDate: getTodayIso(),
      method: 'cash',
      referenceNumber: '',
      periodFrom: '',
      periodTo: '',
      notes: '',
    },
  });

  const watchedFarmerId = watch('farmerId');
  const watchedMethod = watch('method');
  const selectedLedger = ledgerItems.find((item) => item.farmerId === watchedFarmerId);

  useEffect(() => {
    if (!isOpen) return;
    setServerError(null);
    setIdempotencyKey(crypto.randomUUID());
    const initialFarmerId =
      preselectedFarmerId ??
      ledgerItems.find((i) => i.pendingBalancePaise > 0)?.farmerId ??
      ledgerItems[0]?.farmerId ??
      '';
    const initialFarmer = ledgerItems.find((i) => i.farmerId === initialFarmerId);

    reset({
      farmerId: initialFarmerId,
      amount:
        initialFarmer && initialFarmer.pendingBalancePaise > 0
          ? paiseToRupeeInput(initialFarmer.pendingBalancePaise)
          : '',
      paymentDate: getTodayIso(),
      method: 'cash',
      referenceNumber: '',
      periodFrom: '',
      periodTo: '',
      notes: '',
    });
  }, [isOpen, preselectedFarmerId, ledgerItems, reset]);

  async function onSubmit(values: RecordPaymentValues) {
    setServerError(null);
    try {
      const result = await createPaymentRequest({
        farmerId: values.farmerId,
        amount: values.amount.trim(),
        paymentDate: values.paymentDate,
        method: values.method,
        ...(values.referenceNumber?.trim()
          ? { referenceNumber: values.referenceNumber.trim() }
          : {}),
        ...(values.periodFrom ? { periodFrom: values.periodFrom } : {}),
        ...(values.periodTo ? { periodTo: values.periodTo } : {}),
        ...(values.notes?.trim() ? { notes: values.notes.trim() } : {}),
        idempotencyKey,
      });

      notifyDashboardDataChanged();
      showToast(
        result.idempotentReplay
          ? `Payment ${result.payment.paymentNumber} already recorded`
          : `Payment ${result.payment.paymentNumber} recorded`,
        'success'
      );
      onRecorded();
      onClose();
    } catch (err) {
      setServerError(extractApiErrorMessage(err, 'Failed to record payment.'));
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Record Farmer Payment"
      subtitle="Settle supplier milk dues strictly in integer paise with idempotent double-submit protection"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {serverError && <ErrorBanner message={serverError} />}

        <div>
          <label htmlFor="payFarmer" className="mb-1 block text-xs font-medium text-slate-700">
            Farmer
          </label>
          <select
            id="payFarmer"
            {...register('farmerId')}
            disabled={Boolean(preselectedFarmerId)}
            onChange={(e) => {
              const id = e.target.value;
              setValue('farmerId', id, { shouldValidate: true });
              const found = ledgerItems.find((i) => i.farmerId === id);
              if (found && found.pendingBalancePaise > 0) {
                setValue('amount', paiseToRupeeInput(found.pendingBalancePaise));
              }
            }}
            className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-50"
          >
            <option value="">Select farmer...</option>
            {ledgerItems.map((item) => (
              <option key={item.farmerId} value={item.farmerId}>
                {item.farmerCode} — {item.name} (Pending:{' '}
                {formatRupeesFromPaise(item.pendingBalancePaise)})
              </option>
            ))}
          </select>
          {errors.farmerId && (
            <p className="mt-1 text-xs text-red-600">{errors.farmerId.message}</p>
          )}
        </div>

        {selectedLedger && (
          <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <div>
              <p className="text-slate-500">Total Earned</p>
              <p className="mt-0.5 font-semibold text-slate-900 tabular-nums">
                {formatRupeesFromPaise(selectedLedger.totalEarnedPaise)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Total Settled</p>
              <p className="mt-0.5 font-semibold text-dairy-700 tabular-nums">
                {formatRupeesFromPaise(selectedLedger.totalPaidPaise)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Pending Due</p>
              <p className="mt-0.5 font-semibold text-navy-800 tabular-nums">
                {formatRupeesFromPaise(selectedLedger.pendingBalancePaise)}
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="payAmount" className="text-xs font-medium text-slate-700">
                Amount (₹)
              </label>
              {selectedLedger && selectedLedger.pendingBalancePaise > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setValue('amount', paiseToRupeeInput(selectedLedger.pendingBalancePaise), {
                      shouldValidate: true,
                    })
                  }
                  className="text-[11px] font-medium text-dairy-700 hover:underline"
                >
                  Pay full pending
                </button>
              )}
            </div>
            <input
              id="payAmount"
              type="text"
              placeholder="0.00"
              {...register('amount')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
            />
            {errors.amount && (
              <p className="mt-1 text-xs text-red-600">{errors.amount.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="payDate" className="mb-1 block text-xs font-medium text-slate-700">
              Payment Date
            </label>
            <input
              id="payDate"
              type="date"
              {...register('paymentDate')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            {errors.paymentDate && (
              <p className="mt-1 text-xs text-red-600">{errors.paymentDate.message}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="payMethod" className="mb-1 block text-xs font-medium text-slate-700">
              Payment Method
            </label>
            <select
              id="payMethod"
              {...register('method')}
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="cash">Cash</option>
              <option value="bank_transfer">Bank Transfer (NEFT / IMPS / UPI)</option>
            </select>
          </div>

          {watchedMethod === 'bank_transfer' && (
            <div>
              <label htmlFor="payRef" className="mb-1 block text-xs font-medium text-slate-700">
                UTR / Reference Number
              </label>
              <input
                id="payRef"
                type="text"
                placeholder="e.g. UTR-HDFC-123456"
                {...register('referenceNumber')}
                className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
              {errors.referenceNumber && (
                <p className="mt-1 text-xs text-red-600">{errors.referenceNumber.message}</p>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="periodFrom" className="mb-1 block text-xs font-medium text-slate-700">
              Settlement Period From (Optional)
            </label>
            <input
              id="periodFrom"
              type="date"
              {...register('periodFrom')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="periodTo" className="mb-1 block text-xs font-medium text-slate-700">
              Settlement Period To (Optional)
            </label>
            <input
              id="periodTo"
              type="date"
              {...register('periodTo')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            {errors.periodTo && (
              <p className="mt-1 text-xs text-red-600">{errors.periodTo.message}</p>
            )}
          </div>
        </div>

        <div>
          <label htmlFor="payNotes" className="mb-1 block text-xs font-medium text-slate-700">
            Notes (Optional)
          </label>
          <input
            id="payNotes"
            type="text"
            placeholder="Cycle remarks or voucher note"
            {...register('notes')}
            className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
          />
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isSubmitting}>
            Confirm Payout
          </Button>
        </div>
      </form>
    </Modal>
  );
}

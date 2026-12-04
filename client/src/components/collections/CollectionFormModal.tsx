import { zodResolver } from '@hookform/resolvers/zod';
import axios from 'axios';
import { Calculator } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  createCollectionRequest,
  quoteCollectionRequest,
  updateCollectionRequest,
} from '../../api/collections';
import { extractApiErrorMessage } from '../../api/http';
import { useToast } from '../../context/ToastContext';
import { useDebounce } from '../../hooks/useDebounce';
import type {
  ApiErrorResponse,
  CollectionQuoteResult,
  Farmer,
  MilkCollectionRecord,
} from '../../types/api';
import { formatRupeesFromPaise } from '../../utils/format';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/ErrorBanner';
import { Modal } from '../ui/Modal';

const twoDecimalRegex = /^\d+(?:\.\d{1,2})?$/;
const oneDecimalRegex = /^\d+(?:\.\d{1})?$/;

const collectionFormSchema = z.object({
  farmerId: z.string().min(1, 'Select an active farmer'),
  collectionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date'),
  session: z.enum(['morning', 'evening']),
  milkType: z.enum(['cow', 'buffalo']),
  quantityLitres: z
    .string()
    .trim()
    .regex(twoDecimalRegex, 'Enter quantity with up to 2 decimals (e.g. 12.50)')
    .refine((val) => {
      const n = Number(val);
      return Number.isFinite(n) && n >= 0.1 && n <= 10000;
    }, 'Quantity must be between 0.10 L and 10,000.00 L'),
  fatPercentage: z
    .string()
    .trim()
    .regex(oneDecimalRegex, 'Enter Fat % to 1 decimal place (e.g. 3.8)'),
  snfPercentage: z
    .string()
    .trim()
    .regex(oneDecimalRegex, 'Enter SNF % to 1 decimal place (e.g. 8.5)'),
  reason: z.string().trim().max(300).optional(),
});

type CollectionFormValues = z.infer<typeof collectionFormSchema>;

interface CollectionFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  farmers: Farmer[];
  initialRecord?: MilkCollectionRecord | null;
  onSaved: () => void;
  onOpenExistingById?: (existingId: string) => void;
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatCentilitresInput(cl: number): string {
  return (cl / 100).toFixed(2);
}

function formatTenthsInput(tenths: number): string {
  return (tenths / 10).toFixed(1);
}

export function CollectionFormModal({
  isOpen,
  onClose,
  farmers,
  initialRecord,
  onSaved,
  onOpenExistingById,
}: CollectionFormModalProps) {
  const { showToast } = useToast();
  const isEdit = Boolean(initialRecord);

  const [serverError, setServerError] = useState<string | null>(null);
  const [serverErrorTitle, setServerErrorTitle] = useState<string>('Collection error');
  const [duplicateExistingId, setDuplicateExistingId] = useState<string | null>(null);
  const [quote, setQuote] = useState<CollectionQuoteResult | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CollectionFormValues>({
    resolver: zodResolver(collectionFormSchema),
    defaultValues: {
      farmerId: '',
      collectionDate: getTodayIso(),
      session: 'morning',
      milkType: 'cow',
      quantityLitres: '',
      fatPercentage: '3.5',
      snfPercentage: '8.5',
      reason: '',
    },
  });

  useEffect(() => {
    if (!isOpen) return;
    setServerError(null);
    setServerErrorTitle('Collection error');
    setDuplicateExistingId(null);
    setQuote(null);
    setQuoteError(null);

    if (initialRecord) {
      reset({
        farmerId: initialRecord.farmerId,
        collectionDate: initialRecord.collectionDate,
        session: initialRecord.session,
        milkType: initialRecord.milkType,
        quantityLitres: formatCentilitresInput(initialRecord.quantityCentilitres),
        fatPercentage: formatTenthsInput(initialRecord.fatTenths),
        snfPercentage: formatTenthsInput(initialRecord.snfTenths),
        reason: '',
      });
    } else {
      const firstActive = farmers[0];
      const defaultType = firstActive?.milkTypes[0] ?? 'cow';
      reset({
        farmerId: firstActive?.id ?? '',
        collectionDate: getTodayIso(),
        session: new Date().getHours() < 14 ? 'morning' : 'evening',
        milkType: defaultType,
        quantityLitres: '',
        fatPercentage: defaultType === 'buffalo' ? '6.0' : '3.5',
        snfPercentage: defaultType === 'buffalo' ? '9.0' : '8.5',
        reason: '',
      });
    }
  }, [isOpen, initialRecord, farmers, reset]);

  const watchedFarmerId = watch('farmerId');
  const watchedMilkType = watch('milkType');
  const watchedDate = watch('collectionDate');
  const watchedQty = watch('quantityLitres');
  const watchedFat = watch('fatPercentage');
  const watchedSnf = watch('snfPercentage');

  // Auto-suggest farmer's primary milk type when selecting a new farmer
  useEffect(() => {
    if (isEdit || !watchedFarmerId) return;
    const selected = farmers.find((f) => f.id === watchedFarmerId);
    if (selected && selected.milkTypes.length > 0 && !selected.milkTypes.includes(watchedMilkType)) {
      const nextType = selected.milkTypes[0]!;
      setValue('milkType', nextType);
    }
  }, [watchedFarmerId, farmers, isEdit, watchedMilkType, setValue]);

  const quoteParams = useMemo(
    () => ({
      milkType: watchedMilkType,
      collectionDate: watchedDate,
      quantityLitres: watchedQty,
      fatPercentage: watchedFat,
      snfPercentage: watchedSnf,
    }),
    [watchedMilkType, watchedDate, watchedQty, watchedFat, watchedSnf]
  );

  const debouncedQuoteParams = useDebounce(quoteParams, 250);

  useEffect(() => {
    if (!isOpen) {
      setQuoting(false);
      return;
    }
    const qtyValid =
      twoDecimalRegex.test(debouncedQuoteParams.quantityLitres.trim()) &&
      Number(debouncedQuoteParams.quantityLitres) >= 0.1;
    const fatValid = oneDecimalRegex.test(debouncedQuoteParams.fatPercentage.trim());
    const snfValid = oneDecimalRegex.test(debouncedQuoteParams.snfPercentage.trim());

    if (!qtyValid || !fatValid || !snfValid) {
      setQuoting(false);
      setQuote(null);
      setQuoteError(null);
      return;
    }

    let cancelled = false;
    setQuoting(true);
    setQuoteError(null);

    quoteCollectionRequest({
      milkType: debouncedQuoteParams.milkType,
      collectionDate: debouncedQuoteParams.collectionDate,
      quantityLitres: debouncedQuoteParams.quantityLitres.trim(),
      fatPercentage: debouncedQuoteParams.fatPercentage.trim(),
      snfPercentage: debouncedQuoteParams.snfPercentage.trim(),
    })
      .then((res) => {
        if (!cancelled) {
          setQuote(res);
          setQuoteError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setQuote(null);
          setQuoteError(extractApiErrorMessage(err, 'Unable to compute rate preview'));
        }
      })
      .finally(() => {
        if (!cancelled) setQuoting(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, debouncedQuoteParams]);

  async function onSubmit(values: CollectionFormValues) {
    setServerError(null);
    setServerErrorTitle('Collection error');
    setDuplicateExistingId(null);
    try {
      if (isEdit && initialRecord) {
        const updated = await updateCollectionRequest(initialRecord.id, {
          milkType: values.milkType,
          quantityLitres: values.quantityLitres.trim(),
          fatPercentage: values.fatPercentage.trim(),
          snfPercentage: values.snfPercentage.trim(),
          reason: values.reason?.trim() || undefined,
        });
        showToast(
          `Updated collection for ${updated.farmerName} (${formatRupeesFromPaise(
            updated.totalAmountPaise
          )})`,
          'success'
        );
      } else {
        const created = await createCollectionRequest({
          farmerId: values.farmerId,
          collectionDate: values.collectionDate,
          session: values.session,
          milkType: values.milkType,
          quantityLitres: values.quantityLitres.trim(),
          fatPercentage: values.fatPercentage.trim(),
          snfPercentage: values.snfPercentage.trim(),
        });
        showToast(
          `Recorded ${created.farmerName}: ${formatRupeesFromPaise(created.totalAmountPaise)}`,
          'success'
        );
      }
      onSaved();
      onClose();
    } catch (err) {
      if (axios.isAxiosError<ApiErrorResponse>(err) && err.response?.status === 409) {
        const isDuplicate = err.response.data.code === 'DUPLICATE_COLLECTION';
        setServerErrorTitle(isDuplicate ? 'Duplicate collection entry' : 'Collection conflict');
        const existingId = err.response.data.errors?.find((e) => e.field === 'existingId')?.message;
        if (existingId) {
          setDuplicateExistingId(existingId);
        }
      } else {
        setServerErrorTitle('Collection error');
      }
      setServerError(extractApiErrorMessage(err, 'Failed to save milk collection record.'));
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        isEdit
          ? `Edit Collection — ${initialRecord?.farmerName} (${initialRecord?.farmerCode})`
          : 'Record Daily Milk Collection'
      }
      subtitle={
        isEdit
          ? `Recorded on ${initialRecord?.collectionDate} (${initialRecord?.session} shift)`
          : 'Rate and payable amount are computed automatically from active Fat/SNF rate rules'
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {serverError && (
          <div className="space-y-2">
            <ErrorBanner title={serverErrorTitle} message={serverError} />
            {duplicateExistingId && onOpenExistingById && (
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => onOpenExistingById(duplicateExistingId)}
                >
                  Open Existing Entry to Edit
                </Button>
              </div>
            )}
          </div>
        )}

        {!isEdit && (
          <div>
            <label htmlFor="farmerId" className="mb-1 block text-xs font-medium text-slate-700">
              Active Farmer *
            </label>
            <select
              id="farmerId"
              {...register('farmerId')}
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-700 focus:outline-none"
            >
              {farmers.length === 0 ? (
                <option value="">No active farmers available</option>
              ) : (
                farmers.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.farmerCode} — {f.name} ({f.villageOrAddress})
                  </option>
                ))
              )}
            </select>
            {errors.farmerId && (
              <p className="mt-1 text-xs text-red-600">{errors.farmerId.message}</p>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label
              htmlFor="collectionDate"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Date *
            </label>
            <input
              id="collectionDate"
              type="date"
              disabled={isEdit}
              {...register('collectionDate')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-100"
            />
            {errors.collectionDate && (
              <p className="mt-1 text-xs text-red-600">{errors.collectionDate.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="session" className="mb-1 block text-xs font-medium text-slate-700">
              Session *
            </label>
            <select
              id="session"
              disabled={isEdit}
              {...register('session')}
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100"
            >
              <option value="morning">Morning</option>
              <option value="evening">Evening</option>
            </select>
          </div>

          <div>
            <label htmlFor="milkType" className="mb-1 block text-xs font-medium text-slate-700">
              Milk Type *
            </label>
            <select
              id="milkType"
              {...register('milkType')}
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="cow">Cow Milk</option>
              <option value="buffalo">Buffalo Milk</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label
              htmlFor="quantityLitres"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Quantity (Litres) *
            </label>
            <input
              id="quantityLitres"
              type="text"
              inputMode="decimal"
              placeholder="e.g. 12.50"
              {...register('quantityLitres')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums focus:border-navy-700 focus:outline-none"
            />
            {errors.quantityLitres && (
              <p className="mt-1 text-xs text-red-600">{errors.quantityLitres.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="fatPercentage" className="mb-1 block text-xs font-medium text-slate-700">
              Fat % *
            </label>
            <input
              id="fatPercentage"
              type="text"
              inputMode="decimal"
              placeholder="e.g. 4.2"
              {...register('fatPercentage')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums focus:border-navy-700 focus:outline-none"
            />
            {errors.fatPercentage && (
              <p className="mt-1 text-xs text-red-600">{errors.fatPercentage.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="snfPercentage" className="mb-1 block text-xs font-medium text-slate-700">
              SNF % *
            </label>
            <input
              id="snfPercentage"
              type="text"
              inputMode="decimal"
              placeholder="e.g. 8.6"
              {...register('snfPercentage')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums focus:border-navy-700 focus:outline-none"
            />
            {errors.snfPercentage && (
              <p className="mt-1 text-xs text-red-600">{errors.snfPercentage.message}</p>
            )}
          </div>
        </div>

        {/* Live Pricing Preview */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Calculator className="h-3.5 w-3.5 text-navy-700" />
              Live Rate Calculation Preview
            </span>
            {quoting && <span className="text-xs text-slate-400">Calculating...</span>}
          </div>

          {quoteError ? (
            <p className="mt-2 text-xs font-medium text-red-600">{quoteError}</p>
          ) : quote ? (
            <div className="mt-3 grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-slate-500">Rate Per Litre</p>
                <p className="mt-0.5 text-lg font-semibold text-navy-800 tabular-nums">
                  {formatRupeesFromPaise(quote.ratePerLitrePaise)} / L
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Total Payable Amount</p>
                <p className="mt-0.5 text-lg font-semibold text-dairy-700 tabular-nums">
                  {formatRupeesFromPaise(quote.totalAmountPaise)}
                </p>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-500">
              Enter valid Quantity, Fat %, and SNF % to preview the exact payable total.
            </p>
          )}
        </div>

        {isEdit && (
          <div>
            <label htmlFor="editReason" className="mb-1 block text-xs font-medium text-slate-700">
              Edit Reason (Optional Audit Note)
            </label>
            <input
              id="editReason"
              type="text"
              placeholder="e.g. Corrected lactometer reading"
              {...register('reason')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-navy-700 focus:outline-none"
            />
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            isLoading={isSubmitting}
            disabled={(!isEdit && farmers.length === 0) || Boolean(quoteError)}
          >
            {isSubmitting ? 'Saving...' : isEdit ? 'Save Changes' : 'Save Collection'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { extractApiErrorMessage } from '../../api/http';
import { publishRateRequest } from '../../api/rates';
import { useToast } from '../../context/ToastContext';
import type { MilkRateRule, MilkType } from '../../types/api';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/ErrorBanner';
import { Modal } from '../ui/Modal';

const twoDecRegex = /^-?\d+(?:\.\d{1,2})?$/;
const nonNegTwoDecRegex = /^\d+(?:\.\d{1,2})?$/;
const oneDecRegex = /^\d+(?:\.\d{1})?$/;

const rateFormSchema = z
  .object({
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid effective date'),
    baseRate: z.string().trim().regex(nonNegTwoDecRegex, 'Enter rupees (e.g. 38.00)'),
    baseFat: z.string().trim().regex(oneDecRegex, '1 decimal (e.g. 3.5)'),
    baseSnf: z.string().trim().regex(oneDecRegex, '1 decimal (e.g. 8.5)'),
    fatStepRate: z.string().trim().regex(twoDecRegex, 'Rupees per 0.1% Fat (e.g. 0.30)'),
    snfStepRate: z.string().trim().regex(twoDecRegex, 'Rupees per 0.1% SNF (e.g. 0.20)'),
    minFat: z.string().trim().regex(oneDecRegex, '1 decimal (e.g. 2.0)'),
    maxFat: z.string().trim().regex(oneDecRegex, '1 decimal (e.g. 7.0)'),
    minSnf: z.string().trim().regex(oneDecRegex, '1 decimal (e.g. 6.5)'),
    maxSnf: z.string().trim().regex(oneDecRegex, '1 decimal (e.g. 10.5)'),
    minRatePerLitre: z.string().trim().regex(nonNegTwoDecRegex, 'Enter rupees (e.g. 25.00)'),
  })
  .superRefine((d, ctx) => {
    const minFat = Number(d.minFat);
    const baseFat = Number(d.baseFat);
    const maxFat = Number(d.maxFat);
    const minSnf = Number(d.minSnf);
    const baseSnf = Number(d.baseSnf);
    const maxSnf = Number(d.maxSnf);
    const baseRate = Number(d.baseRate);
    const minRate = Number(d.minRatePerLitre);

    if (minFat > baseFat || baseFat > maxFat) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['baseFat'],
        message: 'Base Fat must be within [Min Fat, Max Fat]',
      });
    }
    if (minSnf > baseSnf || baseSnf > maxSnf) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['baseSnf'],
        message: 'Base SNF must be within [Min SNF, Max SNF]',
      });
    }
    if (minRate > baseRate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['minRatePerLitre'],
        message: 'Minimum floor rate cannot exceed base rate',
      });
    }
  });

type RateFormValues = z.infer<typeof rateFormSchema>;

interface RateConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  milkType: MilkType;
  currentRule: MilkRateRule | null;
  onPublished: () => void;
}

function paiseToInput(paise: number): string {
  return (paise / 100).toFixed(2);
}

function tenthsToInput(tenths: number): string {
  return (tenths / 10).toFixed(1);
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function RateConfigModal({
  isOpen,
  onClose,
  milkType,
  currentRule,
  onPublished,
}: RateConfigModalProps) {
  const { showToast } = useToast();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<RateFormValues>({
    resolver: zodResolver(rateFormSchema),
  });

  useEffect(() => {
    if (!isOpen) return;
    setServerError(null);
    if (currentRule) {
      reset({
        effectiveFrom: getTodayIso(),
        baseRate: paiseToInput(currentRule.baseRatePaise),
        baseFat: tenthsToInput(currentRule.baseFatTenths),
        baseSnf: tenthsToInput(currentRule.baseSnfTenths),
        fatStepRate: paiseToInput(currentRule.fatStepPaise),
        snfStepRate: paiseToInput(currentRule.snfStepPaise),
        minFat: tenthsToInput(currentRule.minFatTenths),
        maxFat: tenthsToInput(currentRule.maxFatTenths),
        minSnf: tenthsToInput(currentRule.minSnfTenths),
        maxSnf: tenthsToInput(currentRule.maxSnfTenths),
        minRatePerLitre: paiseToInput(currentRule.minRatePaise),
      });
    } else if (milkType === 'buffalo') {
      reset({
        effectiveFrom: getTodayIso(),
        baseRate: '54.00',
        baseFat: '6.0',
        baseSnf: '9.0',
        fatStepRate: '0.40',
        snfStepRate: '0.25',
        minFat: '4.0',
        maxFat: '12.0',
        minSnf: '7.0',
        maxSnf: '11.5',
        minRatePerLitre: '35.00',
      });
    } else {
      reset({
        effectiveFrom: getTodayIso(),
        baseRate: '38.00',
        baseFat: '3.5',
        baseSnf: '8.5',
        fatStepRate: '0.30',
        snfStepRate: '0.20',
        minFat: '2.0',
        maxFat: '7.0',
        minSnf: '6.5',
        maxSnf: '10.5',
        minRatePerLitre: '25.00',
      });
    }
  }, [isOpen, milkType, currentRule, reset]);

  async function onSubmit(values: RateFormValues) {
    setServerError(null);
    try {
      await publishRateRequest({
        milkType,
        ...values,
      });
      showToast(
        `Published new ${milkType === 'buffalo' ? 'Buffalo' : 'Cow'} milk rate policy`,
        'success'
      );
      onPublished();
      onClose();
    } catch (err) {
      setServerError(extractApiErrorMessage(err, 'Failed to publish milk rate policy.'));
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Configure ${milkType === 'buffalo' ? 'Buffalo' : 'Cow'} Milk Rate`}
      subtitle="Publishing a new policy preserves all previously recorded milk collection amounts"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {serverError && <ErrorBanner title="Rate policy error" message={serverError} />}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="effectiveFrom" className="mb-1 block text-xs font-medium text-slate-700">
              Effective From *
            </label>
            <input
              id="effectiveFrom"
              type="date"
              {...register('effectiveFrom')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            {errors.effectiveFrom && (
              <p className="mt-1 text-xs text-red-600">{errors.effectiveFrom.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="baseRate" className="mb-1 block text-xs font-medium text-slate-700">
              Base Rate (₹/L) *
            </label>
            <input
              id="baseRate"
              type="text"
              inputMode="decimal"
              {...register('baseRate')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
            />
            {errors.baseRate && (
              <p className="mt-1 text-xs text-red-600">{errors.baseRate.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="minRatePerLitre" className="mb-1 block text-xs font-medium text-slate-700">
              Min Floor Rate (₹/L) *
            </label>
            <input
              id="minRatePerLitre"
              type="text"
              inputMode="decimal"
              {...register('minRatePerLitre')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
            />
            {errors.minRatePerLitre && (
              <p className="mt-1 text-xs text-red-600">{errors.minRatePerLitre.message}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <label htmlFor="baseFat" className="mb-1 block text-xs font-medium text-slate-700">
              Reference Fat % *
            </label>
            <input
              id="baseFat"
              type="text"
              inputMode="decimal"
              {...register('baseFat')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
            />
            {errors.baseFat && (
              <p className="mt-1 text-xs text-red-600">{errors.baseFat.message}</p>
            )}
          </div>
          <div>
            <label htmlFor="baseSnf" className="mb-1 block text-xs font-medium text-slate-700">
              Reference SNF % *
            </label>
            <input
              id="baseSnf"
              type="text"
              inputMode="decimal"
              {...register('baseSnf')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
            />
            {errors.baseSnf && (
              <p className="mt-1 text-xs text-red-600">{errors.baseSnf.message}</p>
            )}
          </div>
          <div>
            <label htmlFor="fatStepRate" className="mb-1 block text-xs font-medium text-slate-700">
              Fat Step (₹ / 0.1%) *
            </label>
            <input
              id="fatStepRate"
              type="text"
              inputMode="decimal"
              {...register('fatStepRate')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
            />
            {errors.fatStepRate && (
              <p className="mt-1 text-xs text-red-600">{errors.fatStepRate.message}</p>
            )}
          </div>
          <div>
            <label htmlFor="snfStepRate" className="mb-1 block text-xs font-medium text-slate-700">
              SNF Step (₹ / 0.1%) *
            </label>
            <input
              id="snfStepRate"
              type="text"
              inputMode="decimal"
              {...register('snfStepRate')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
            />
            {errors.snfStepRate && (
              <p className="mt-1 text-xs text-red-600">{errors.snfStepRate.message}</p>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
          <p className="mb-2.5 text-xs font-semibold text-slate-700">
            Accepted Quality Validation Bounds
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label htmlFor="minFat" className="mb-1 block text-xs text-slate-600">
                Min Fat %
              </label>
              <input
                id="minFat"
                type="text"
                {...register('minFat')}
                className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="maxFat" className="mb-1 block text-xs text-slate-600">
                Max Fat %
              </label>
              <input
                id="maxFat"
                type="text"
                {...register('maxFat')}
                className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="minSnf" className="mb-1 block text-xs text-slate-600">
                Min SNF %
              </label>
              <input
                id="minSnf"
                type="text"
                {...register('minSnf')}
                className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="maxSnf" className="mb-1 block text-xs text-slate-600">
                Max SNF %
              </label>
              <input
                id="maxSnf"
                type="text"
                {...register('maxSnf')}
                className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm tabular-nums"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isSubmitting}>
            {isSubmitting ? 'Publishing...' : 'Publish Rate Policy'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

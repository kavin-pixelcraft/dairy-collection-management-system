import { zodResolver } from '@hookform/resolvers/zod';
import { Building2, Clock } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { extractApiErrorMessage } from '../../api/http';
import { getDairySettingsRequest, updateDairySettingsRequest } from '../../api/settings';
import { useToast } from '../../context/ToastContext';
import type { DairySettingsDto } from '../../types/api';
import { notifyDashboardDataChanged } from '../../utils/dashboardEvents';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { ErrorBanner } from '../ui/ErrorBanner';
import { Skeleton } from '../ui/Skeleton';

const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const dairySettingsSchema = z
  .object({
    dairyName: z
      .string()
      .trim()
      .min(2, 'Dairy name must be at least 2 characters')
      .max(120, 'Dairy name cannot exceed 120 characters'),
    registrationNumber: z.string().trim().max(60, 'Cannot exceed 60 characters'),
    phone: z.string().trim().max(25, 'Cannot exceed 25 characters'),
    email: z
      .string()
      .trim()
      .max(120, 'Cannot exceed 120 characters')
      .refine((v) => v === '' || z.string().email().safeParse(v).success, 'Enter a valid email'),
    address: z.string().trim().max(300, 'Cannot exceed 300 characters'),
    timezone: z.string().trim().min(2, 'Timezone is required').max(60),
    morningSessionLabel: z
      .string()
      .trim()
      .min(2, 'Morning label must be at least 2 characters')
      .max(40),
    morningCutoffTime: z
      .string()
      .trim()
      .regex(hhmmRegex, 'Use 24-hour HH:MM format (e.g. 11:00)'),
    eveningSessionLabel: z
      .string()
      .trim()
      .min(2, 'Evening label must be at least 2 characters')
      .max(40),
    eveningCutoffTime: z
      .string()
      .trim()
      .regex(hhmmRegex, 'Use 24-hour HH:MM format (e.g. 20:00)'),
  })
  .superRefine((data, ctx) => {
    if (data.morningCutoffTime >= data.eveningCutoffTime) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['morningCutoffTime'],
        message: 'Morning cutoff must be earlier than evening cutoff',
      });
    }
  });

type DairySettingsFormValues = z.infer<typeof dairySettingsSchema>;

export function DairySettingsSection() {
  const { showToast } = useToast();
  const [settings, setSettings] = useState<DairySettingsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<DairySettingsFormValues>({
    resolver: zodResolver(dairySettingsSchema),
  });

  const applySettingsToForm = useCallback(
    (data: DairySettingsDto) => {
      setSettings(data);
      reset({
        dairyName: data.dairyName,
        registrationNumber: data.registrationNumber ?? '',
        phone: data.phone ?? '',
        email: data.email ?? '',
        address: data.address ?? '',
        timezone: data.timezone,
        morningSessionLabel: data.morningSessionLabel,
        morningCutoffTime: data.morningCutoffTime,
        eveningSessionLabel: data.eveningSessionLabel,
        eveningCutoffTime: data.eveningCutoffTime,
      });
    },
    [reset]
  );

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await getDairySettingsRequest();
      applySettingsToForm(data);
    } catch (err) {
      setLoadError(extractApiErrorMessage(err, 'Failed to load dairy settings.'));
    } finally {
      setLoading(false);
    }
  }, [applySettingsToForm]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  async function onSubmit(values: DairySettingsFormValues) {
    setSaveError(null);
    try {
      const updated = await updateDairySettingsRequest({
        dairyName: values.dairyName.trim(),
        registrationNumber: values.registrationNumber.trim(),
        phone: values.phone.trim(),
        email: values.email.trim(),
        address: values.address.trim(),
        timezone: values.timezone.trim(),
        morningSessionLabel: values.morningSessionLabel.trim(),
        morningCutoffTime: values.morningCutoffTime.trim(),
        eveningSessionLabel: values.eveningSessionLabel.trim(),
        eveningCutoffTime: values.eveningCutoffTime.trim(),
      });
      applySettingsToForm(updated);
      notifyDashboardDataChanged();
      showToast('Dairy profile and session cutoffs saved', 'success');
    } catch (err) {
      setSaveError(extractApiErrorMessage(err, 'Failed to update dairy settings.'));
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-56 w-full" />
        <Skeleton className="h-44 w-full" />
      </div>
    );
  }

  if (loadError) {
    return <ErrorBanner message={loadError} onRetry={() => void loadSettings()} />;
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
      {saveError && <ErrorBanner title="Could not save settings" message={saveError} />}

      <Card>
        <CardHeader
          title="Dairy Business Profile"
          subtitle="Organization details shown on dashboards and collection operations"
          action={<Building2 className="h-4 w-4 text-slate-400" />}
        />
        <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="dairyName" className="mb-1 block text-xs font-medium text-slate-700">
              Dairy Name
            </label>
            <input
              id="dairyName"
              type="text"
              {...register('dairyName')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-navy-700 focus:outline-none focus:ring-2 focus:ring-navy-700/15"
            />
            {errors.dairyName && (
              <p className="mt-1 text-xs text-red-600">{errors.dairyName.message}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="registrationNumber"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Registration Number (Optional)
            </label>
            <input
              id="registrationNumber"
              type="text"
              placeholder="e.g. COOP-KA-2026-01"
              {...register('registrationNumber')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            {errors.registrationNumber && (
              <p className="mt-1 text-xs text-red-600">{errors.registrationNumber.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="timezone" className="mb-1 block text-xs font-medium text-slate-700">
              Timezone (IANA)
            </label>
            <input
              id="timezone"
              type="text"
              {...register('timezone')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            {errors.timezone && (
              <p className="mt-1 text-xs text-red-600">{errors.timezone.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="dairyPhone" className="mb-1 block text-xs font-medium text-slate-700">
              Contact Phone (Optional)
            </label>
            <input
              id="dairyPhone"
              type="text"
              placeholder="+91-9876543210"
              {...register('phone')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            {errors.phone && <p className="mt-1 text-xs text-red-600">{errors.phone.message}</p>}
          </div>

          <div>
            <label htmlFor="dairyEmail" className="mb-1 block text-xs font-medium text-slate-700">
              Contact Email (Optional)
            </label>
            <input
              id="dairyEmail"
              type="email"
              placeholder="contact@dairy.in"
              {...register('email')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="dairyAddress" className="mb-1 block text-xs font-medium text-slate-700">
              Dairy Address (Optional)
            </label>
            <input
              id="dairyAddress"
              type="text"
              placeholder="Village, Taluk, District"
              {...register('address')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            {errors.address && (
              <p className="mt-1 text-xs text-red-600">{errors.address.message}</p>
            )}
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Morning & Evening Session Cutoffs"
          subtitle="Shift labels and 24-hour HH:MM cutoff schedule (morning must precede evening)"
          action={<Clock className="h-4 w-4 text-slate-400" />}
        />
        <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="morningSessionLabel"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Morning Session Label
            </label>
            <input
              id="morningSessionLabel"
              type="text"
              {...register('morningSessionLabel')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            {errors.morningSessionLabel && (
              <p className="mt-1 text-xs text-red-600">{errors.morningSessionLabel.message}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="morningCutoffTime"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Morning Cutoff Time (24h HH:MM)
            </label>
            <input
              id="morningCutoffTime"
              type="time"
              {...register('morningCutoffTime')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
            />
            {errors.morningCutoffTime && (
              <p className="mt-1 text-xs text-red-600">{errors.morningCutoffTime.message}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="eveningSessionLabel"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Evening Session Label
            </label>
            <input
              id="eveningSessionLabel"
              type="text"
              {...register('eveningSessionLabel')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            {errors.eveningSessionLabel && (
              <p className="mt-1 text-xs text-red-600">{errors.eveningSessionLabel.message}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="eveningCutoffTime"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Evening Cutoff Time (24h HH:MM)
            </label>
            <input
              id="eveningCutoffTime"
              type="time"
              {...register('eveningCutoffTime')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
            />
            {errors.eveningCutoffTime && (
              <p className="mt-1 text-xs text-red-600">{errors.eveningCutoffTime.message}</p>
            )}
          </div>

          {settings && (
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 text-xs text-slate-600 sm:col-span-2">
              <span className="font-medium text-slate-500">System Policies:</span>
              <Badge variant="neutral">
                Currency: {settings.currencyCode} ({settings.currencySymbol})
              </Badge>
              <Badge variant="neutral">
                Duplicate Entry Policy: {settings.duplicateCollectionPolicy}
              </Badge>
              <Badge variant="neutral">
                Overpayment: {settings.allowOverpayment ? 'Allowed' : 'Blocked'}
              </Badge>
            </div>
          )}
        </div>
      </Card>

      <div className="flex items-center justify-end gap-3">
        <Button type="submit" isLoading={isSubmitting} disabled={!isDirty && !saveError}>
          {isSubmitting ? 'Saving...' : 'Save Dairy Settings'}
        </Button>
      </div>
    </form>
  );
}

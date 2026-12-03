import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { createFarmerRequest, updateFarmerRequest } from '../../api/farmers';
import { extractApiErrorMessage } from '../../api/http';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { Farmer, FarmerMutationPayload, MilkType } from '../../types/api';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/ErrorBanner';
import { Modal } from '../ui/Modal';

const farmerFormSchema = z.object({
  farmerCode: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => !val || /^[A-Za-z0-9_-]{3,30}$/.test(val),
      'Farmer ID must be 3–30 letters, digits, hyphens, or underscores'
    ),
  name: z.string().trim().min(2, 'Farmer name must be at least 2 characters').max(120),
  phone: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => !val || /^[0-9+\-\s]{7,20}$/.test(val),
      'Phone must be 7–20 characters (digits, +, -, or spaces)'
    ),
  villageOrAddress: z
    .string()
    .trim()
    .min(2, 'Village or address must be at least 2 characters')
    .max(250),
  joiningDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid joining date'),
  milkTypes: z.array(z.enum(['cow', 'buffalo'])).min(1, 'Select at least one milk type'),
  notes: z.string().trim().max(500).optional(),
  accountHolder: z.string().trim().max(120).optional(),
  bankName: z.string().trim().max(120).optional(),
  accountNumber: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => !val || /^[0-9\s]{6,25}$/.test(val),
      'Account number must be 6–22 digits'
    ),
  ifscCode: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => !val || /^[A-Za-z0-9]{4,20}$/.test(val),
      'IFSC must be 4–20 alphanumeric characters'
    ),
});

type FarmerFormValues = z.infer<typeof farmerFormSchema>;

interface FarmerFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialFarmer?: Farmer | null;
  onSaved: (saved: Farmer) => void;
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function FarmerFormModal({
  isOpen,
  onClose,
  initialFarmer,
  onSaved,
}: FarmerFormModalProps) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isAdmin = user?.role === 'admin';
  const isEdit = Boolean(initialFarmer);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FarmerFormValues>({
    resolver: zodResolver(farmerFormSchema),
    defaultValues: {
      farmerCode: '',
      name: '',
      phone: '',
      villageOrAddress: '',
      joiningDate: getTodayIso(),
      milkTypes: ['cow'],
      notes: '',
      accountHolder: '',
      bankName: '',
      accountNumber: '',
      ifscCode: '',
    },
  });

  useEffect(() => {
    if (!isOpen) return;
    setServerError(null);
    if (initialFarmer) {
      reset({
        farmerCode: initialFarmer.farmerCode,
        name: initialFarmer.name,
        phone: initialFarmer.phone ?? '',
        villageOrAddress: initialFarmer.villageOrAddress,
        joiningDate: initialFarmer.joiningDate,
        milkTypes: initialFarmer.milkTypes,
        notes: initialFarmer.notes ?? '',
        accountHolder: initialFarmer.bankDetails?.accountHolder ?? '',
        bankName: initialFarmer.bankDetails?.bankName ?? '',
        accountNumber: initialFarmer.bankDetails?.accountNumber ?? '',
        ifscCode: initialFarmer.bankDetails?.ifscCode ?? '',
      });
    } else {
      reset({
        farmerCode: '',
        name: '',
        phone: '',
        villageOrAddress: '',
        joiningDate: getTodayIso(),
        milkTypes: ['cow'],
        notes: '',
        accountHolder: '',
        bankName: '',
        accountNumber: '',
        ifscCode: '',
      });
    }
  }, [isOpen, initialFarmer, reset]);

  const selectedMilkTypes = watch('milkTypes');

  function toggleMilkType(type: MilkType) {
    const current = new Set(selectedMilkTypes);
    if (current.has(type)) {
      current.delete(type);
    } else {
      current.add(type);
    }
    setValue('milkTypes', Array.from(current) as MilkType[], { shouldValidate: true });
  }

  async function onSubmit(values: FarmerFormValues) {
    setServerError(null);
    try {
      const payload: FarmerMutationPayload = {
        ...(!isEdit && values.farmerCode?.trim()
          ? { farmerCode: values.farmerCode.trim().toUpperCase() }
          : {}),
        name: values.name.trim(),
        phone: values.phone?.trim() ?? '',
        villageOrAddress: values.villageOrAddress.trim(),
        joiningDate: values.joiningDate,
        milkTypes: values.milkTypes,
        notes: values.notes?.trim() ?? '',
      };

      if (isAdmin) {
        const cleanAccount = values.accountNumber?.replace(/\s+/g, '').trim();
        const hasAnyBank =
          values.accountHolder?.trim() ||
          values.bankName?.trim() ||
          cleanAccount ||
          values.ifscCode?.trim();

        if (hasAnyBank) {
          payload.bankDetails = {
            accountHolder: values.accountHolder?.trim() || undefined,
            bankName: values.bankName?.trim() || undefined,
            ...(cleanAccount ? { accountNumber: cleanAccount } : {}),
            ifscCode: values.ifscCode?.trim().toUpperCase() || undefined,
          };
        }
      }

      const result = isEdit && initialFarmer
        ? await updateFarmerRequest(initialFarmer.id, payload)
        : await createFarmerRequest(payload);

      showToast(
        isEdit
          ? `Updated ${result.farmer.name} (${result.farmer.farmerCode})`
          : `Registered ${result.farmer.name} (${result.farmer.farmerCode})`,
        'success'
      );
      if (result.warning) {
        showToast(result.warning, 'info');
      }

      onSaved(result.farmer);
      onClose();
    } catch (err) {
      setServerError(extractApiErrorMessage(err, 'Failed to save farmer record.'));
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEdit ? `Edit Farmer — ${initialFarmer?.farmerCode}` : 'Register New Farmer'}
      subtitle={
        isEdit
          ? 'Update contact, address, milk types, and payout settings'
          : 'Leave Farmer ID blank to auto-generate the next sequential code'
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {serverError && <ErrorBanner title="Save failed" message={serverError} />}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {!isEdit && (
            <div>
              <label
                htmlFor="farmerCode"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Farmer ID (Optional)
              </label>
              <input
                id="farmerCode"
                type="text"
                placeholder="Auto (e.g. FRM-0001)"
                {...register('farmerCode')}
                className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm uppercase focus:border-navy-700 focus:outline-none focus:ring-2 focus:ring-navy-700/15"
              />
              {errors.farmerCode && (
                <p className="mt-1 text-xs text-red-600">{errors.farmerCode.message}</p>
              )}
            </div>
          )}

          <div className={isEdit ? 'sm:col-span-2' : ''}>
            <label htmlFor="farmerName" className="mb-1 block text-xs font-medium text-slate-700">
              Full Name *
            </label>
            <input
              id="farmerName"
              type="text"
              placeholder="e.g. Ramesh Kumar"
              {...register('name')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-navy-700 focus:outline-none focus:ring-2 focus:ring-navy-700/15"
            />
            {errors.name && <p className="mt-1 text-xs text-red-600">{errors.name.message}</p>}
          </div>

          <div>
            <label htmlFor="farmerPhone" className="mb-1 block text-xs font-medium text-slate-700">
              Phone Number (Optional)
            </label>
            <input
              id="farmerPhone"
              type="tel"
              placeholder="Shared or blank allowed"
              {...register('phone')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-navy-700 focus:outline-none focus:ring-2 focus:ring-navy-700/15"
            />
            {errors.phone && <p className="mt-1 text-xs text-red-600">{errors.phone.message}</p>}
          </div>

          <div>
            <label htmlFor="joiningDate" className="mb-1 block text-xs font-medium text-slate-700">
              Joining Date *
            </label>
            <input
              id="joiningDate"
              type="date"
              {...register('joiningDate')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-navy-700 focus:outline-none focus:ring-2 focus:ring-navy-700/15"
            />
            {errors.joiningDate && (
              <p className="mt-1 text-xs text-red-600">{errors.joiningDate.message}</p>
            )}
          </div>
        </div>

        <div>
          <label
            htmlFor="villageOrAddress"
            className="mb-1 block text-xs font-medium text-slate-700"
          >
            Village / Collection Address *
          </label>
          <input
            id="villageOrAddress"
            type="text"
            placeholder="e.g. Kaveri Nagar, Block A"
            {...register('villageOrAddress')}
            className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-navy-700 focus:outline-none focus:ring-2 focus:ring-navy-700/15"
          />
          {errors.villageOrAddress && (
            <p className="mt-1 text-xs text-red-600">{errors.villageOrAddress.message}</p>
          )}
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-medium text-slate-700">Milk Types *</span>
          <div className="flex flex-wrap gap-3">
            {(['cow', 'buffalo'] as const).map((type) => {
              const checked = selectedMilkTypes.includes(type);
              return (
                <label
                  key={type}
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${
                    checked
                      ? 'border-navy-700 bg-navy-50 text-navy-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleMilkType(type)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-navy-800"
                  />
                  <span className="capitalize">{type} Milk</span>
                </label>
              );
            })}
          </div>
          {errors.milkTypes && (
            <p className="mt-1 text-xs text-red-600">{errors.milkTypes.message}</p>
          )}
        </div>

        {isAdmin && (
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <p className="text-xs font-semibold text-slate-800">
              Bank Payout Details (Admin Only · Encrypted at Rest)
            </p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="accountHolder"
                  className="mb-1 block text-xs font-medium text-slate-600"
                >
                  Account Holder
                </label>
                <input
                  id="accountHolder"
                  type="text"
                  {...register('accountHolder')}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-navy-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="bankName" className="mb-1 block text-xs font-medium text-slate-600">
                  Bank Name
                </label>
                <input
                  id="bankName"
                  type="text"
                  {...register('bankName')}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-navy-700 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="accountNumber"
                  className="mb-1 block text-xs font-medium text-slate-600"
                >
                  Account Number
                </label>
                <input
                  id="accountNumber"
                  type="text"
                  placeholder={
                    initialFarmer?.bankDetails?.accountNumberMasked
                      ? `Current: ${initialFarmer.bankDetails.accountNumberMasked}`
                      : '6–22 digits'
                  }
                  {...register('accountNumber')}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums focus:border-navy-700 focus:outline-none"
                />
                {errors.accountNumber && (
                  <p className="mt-1 text-xs text-red-600">{errors.accountNumber.message}</p>
                )}
              </div>
              <div>
                <label htmlFor="ifscCode" className="mb-1 block text-xs font-medium text-slate-600">
                  IFSC Code
                </label>
                <input
                  id="ifscCode"
                  type="text"
                  placeholder="e.g. SBIN0001234"
                  {...register('ifscCode')}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm uppercase focus:border-navy-700 focus:outline-none"
                />
                {errors.ifscCode && (
                  <p className="mt-1 text-xs text-red-600">{errors.ifscCode.message}</p>
                )}
              </div>
            </div>
          </div>
        )}

        <div>
          <label htmlFor="farmerNotes" className="mb-1 block text-xs font-medium text-slate-700">
            Notes (Optional)
          </label>
          <textarea
            id="farmerNotes"
            rows={2}
            placeholder="Route notes or collection instructions"
            {...register('notes')}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none focus:ring-2 focus:ring-navy-700/15"
          />
          {errors.notes && <p className="mt-1 text-xs text-red-600">{errors.notes.message}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isSubmitting}>
            {isSubmitting ? 'Saving...' : isEdit ? 'Save Changes' : 'Register Farmer'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

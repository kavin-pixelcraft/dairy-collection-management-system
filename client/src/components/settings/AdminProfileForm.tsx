import { zodResolver } from '@hookform/resolvers/zod';
import { UserCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { updateProfileRequest } from '../../api/auth';
import { extractApiErrorMessage } from '../../api/http';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { ErrorBanner } from '../ui/ErrorBanner';

const adminProfileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(100, 'Name cannot exceed 100 characters'),
  email: z.string().trim().email('Enter a valid email address').max(150),
});

type AdminProfileValues = z.infer<typeof adminProfileSchema>;

export function AdminProfileForm() {
  const { user, refreshUser } = useAuth();
  const { showToast } = useToast();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<AdminProfileValues>({
    resolver: zodResolver(adminProfileSchema),
    defaultValues: {
      name: user?.name ?? '',
      email: user?.email ?? '',
    },
  });

  useEffect(() => {
    if (user) {
      reset({
        name: user.name,
        email: user.email,
      });
    }
  }, [user, reset]);

  async function onSubmit(values: AdminProfileValues) {
    setServerError(null);
    try {
      const updated = await updateProfileRequest({
        name: values.name.trim(),
        email: values.email.trim(),
      });
      await refreshUser();
      reset({
        name: updated.name,
        email: updated.email,
      });
      showToast('Admin profile updated cleanly without logging out active sessions', 'success');
    } catch (err) {
      setServerError(extractApiErrorMessage(err, 'Failed to update profile.'));
    }
  }

  return (
    <Card>
      <CardHeader
        title="Administrator Profile"
        subtitle="Update your name or login email without invalidating your current session"
        action={
          <Badge variant="navy">
            <UserCheck className="mr-1 h-3 w-3" />
            Administrator
          </Badge>
        }
      />
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 p-5" noValidate>
        {serverError && <ErrorBanner title="Profile update failed" message={serverError} />}

        <div>
          <label htmlFor="adminName" className="mb-1 block text-xs font-medium text-slate-700">
            Full Name
          </label>
          <input
            id="adminName"
            type="text"
            {...register('name')}
            className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-navy-700 focus:outline-none focus:ring-2 focus:ring-navy-700/15"
          />
          {errors.name && <p className="mt-1 text-xs text-red-600">{errors.name.message}</p>}
        </div>

        <div>
          <label htmlFor="adminEmail" className="mb-1 block text-xs font-medium text-slate-700">
            Email Address
          </label>
          <input
            id="adminEmail"
            type="email"
            {...register('email')}
            className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-navy-700 focus:outline-none focus:ring-2 focus:ring-navy-700/15"
          />
          {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
        </div>

        <dl className="grid grid-cols-2 gap-4 border-t border-slate-100 pt-3 text-xs">
          <div>
            <dt className="text-slate-500">Account Status</dt>
            <dd className="mt-0.5 font-medium text-dairy-700">
              {user?.isActive ? 'Active' : 'Inactive'}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Last Login</dt>
            <dd className="mt-0.5 font-medium text-slate-800 tabular-nums">
              {user?.lastLoginAt
                ? new Date(user.lastLoginAt).toLocaleString('en-IN')
                : 'Current session'}
            </dd>
          </div>
        </dl>

        <div className="pt-1">
          <Button type="submit" isLoading={isSubmitting} disabled={!isDirty}>
            {isSubmitting ? 'Saving...' : 'Save Profile'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

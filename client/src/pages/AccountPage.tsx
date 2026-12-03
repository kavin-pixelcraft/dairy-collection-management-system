import { zodResolver } from '@hookform/resolvers/zod';
import { Building2, KeyRound, ShieldCheck, UserCheck, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { changePasswordRequest } from '../api/auth';
import { extractApiErrorMessage } from '../api/http';
import { AppShell } from '../components/layout/AppShell';
import { AdminProfileForm } from '../components/settings/AdminProfileForm';
import { DairySettingsSection } from '../components/settings/DairySettingsSection';
import { UserManagementSection } from '../components/settings/UserManagementSection';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardHeader } from '../components/ui/Card';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z
      .string()
      .min(12, 'New password must be at least 12 characters')
      .regex(/[A-Z]/, 'Include at least one uppercase letter')
      .regex(/[a-z]/, 'Include at least one lowercase letter')
      .regex(/[0-9]/, 'Include at least one digit')
      .regex(/[^A-Za-z0-9]/, 'Include at least one special character'),
    confirmPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

type ChangePasswordValues = z.infer<typeof changePasswordSchema>;
type AdminSettingsTab = 'dairy' | 'profile' | 'users';

export function AccountPage() {
  const { user, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const isAdmin = user?.role === 'admin';

  const [serverError, setServerError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AdminSettingsTab>(() =>
    location.pathname === '/settings' ? 'dairy' : 'profile'
  );

  useEffect(() => {
    if (!isAdmin) return;
    setActiveTab(location.pathname === '/settings' ? 'dairy' : 'profile');
  }, [location.pathname, isAdmin]);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
  });

  async function onSubmit(values: ChangePasswordValues) {
    setServerError(null);
    try {
      const msg = await changePasswordRequest({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      reset();
      showToast(msg, 'success');
      await logout();
      navigate('/login', { replace: true });
    } catch (err) {
      setServerError(extractApiErrorMessage(err, 'Failed to update password'));
    }
  }

  const changePasswordCard = (
    <Card>
      <CardHeader
        title="Change Password"
        subtitle="Updating your password revokes all active sessions immediately"
        action={<KeyRound className="h-4 w-4 text-slate-400" />}
      />
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 p-5" noValidate>
        {serverError && <ErrorBanner title="Password update failed" message={serverError} />}

        <div>
          <label
            htmlFor="currentPassword"
            className="mb-1 block text-xs font-medium text-slate-700"
          >
            Current Password
          </label>
          <input
            id="currentPassword"
            type="password"
            autoComplete="current-password"
            {...register('currentPassword')}
            className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-navy-700 focus:outline-none focus:ring-2 focus:ring-navy-700/15"
          />
          {errors.currentPassword && (
            <p className="mt-1 text-xs text-red-600">{errors.currentPassword.message}</p>
          )}
        </div>

        <div>
          <label
            htmlFor="newPassword"
            className="mb-1 block text-xs font-medium text-slate-700"
          >
            New Password (12+ chars, upper/lower/digit/symbol)
          </label>
          <input
            id="newPassword"
            type="password"
            autoComplete="new-password"
            {...register('newPassword')}
            className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-navy-700 focus:outline-none focus:ring-2 focus:ring-navy-700/15"
          />
          {errors.newPassword && (
            <p className="mt-1 text-xs text-red-600">{errors.newPassword.message}</p>
          )}
        </div>

        <div>
          <label
            htmlFor="confirmPassword"
            className="mb-1 block text-xs font-medium text-slate-700"
          >
            Confirm New Password
          </label>
          <input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            {...register('confirmPassword')}
            className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-navy-700 focus:outline-none focus:ring-2 focus:ring-navy-700/15"
          />
          {errors.confirmPassword && (
            <p className="mt-1 text-xs text-red-600">{errors.confirmPassword.message}</p>
          )}
        </div>

        <div className="pt-1">
          <Button type="submit" isLoading={isSubmitting}>
            {isSubmitting ? 'Updating...' : 'Update Password'}
          </Button>
        </div>
      </form>
    </Card>
  );

  const readOnlyProfileCard = (
    <Card>
      <CardHeader
        title="Signed-In Profile"
        subtitle="Verified directly from your active JWT session"
        action={
          <Badge variant={isAdmin ? 'navy' : 'green'}>
            {isAdmin ? 'Administrator' : 'Operator'}
          </Badge>
        }
      />
      <div className="space-y-4 p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-navy-50 text-navy-800">
            <UserCheck className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">{user?.name}</p>
            <p className="text-xs text-slate-500">{user?.email}</p>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 text-xs">
          <div>
            <dt className="text-slate-500">Account Status</dt>
            <dd className="mt-1 font-medium text-dairy-700">
              {user?.isActive ? 'Active' : 'Inactive'}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Last Login</dt>
            <dd className="mt-1 font-medium text-slate-800 tabular-nums">
              {user?.lastLoginAt
                ? new Date(user.lastLoginAt).toLocaleString('en-IN')
                : 'Current session'}
            </dd>
          </div>
        </dl>
      </div>
    </Card>
  );

  return (
    <AppShell
      title={isAdmin ? 'Settings & Account' : 'Account & Security'}
      subtitle={
        isAdmin
          ? 'Configure dairy profile, shift cutoffs, administrator profile, user accounts, and password security'
          : 'View your profile details and update your password'
      }
    >
      {isAdmin ? (
        <div className="space-y-6">
          <Card className="p-2">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setActiveTab('dairy')}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                  activeTab === 'dairy'
                    ? 'bg-navy-800 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Building2 className="h-3.5 w-3.5" />
                Dairy Profile &amp; Cutoffs
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('users')}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                  activeTab === 'users'
                    ? 'bg-navy-800 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                User Management
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('profile')}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                  activeTab === 'profile'
                    ? 'bg-navy-800 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Admin Profile &amp; Password
              </button>
            </div>
          </Card>

          {activeTab === 'dairy' && <DairySettingsSection />}
          {activeTab === 'users' && <UserManagementSection />}
          {activeTab === 'profile' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <AdminProfileForm />
              {changePasswordCard}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {readOnlyProfileCard}
          {changePasswordCard}
        </div>
      )}
    </AppShell>
  );
}

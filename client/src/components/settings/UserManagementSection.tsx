import { zodResolver } from '@hookform/resolvers/zod';
import { Shield, UserCheck, UserMinus, UserPlus, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  createUserRequest,
  listUsersRequest,
  updateUserStatusRequest,
} from '../../api/auth';
import { extractApiErrorMessage } from '../../api/http';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { AuthUser } from '../../types/api';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState } from '../ui/EmptyState';
import { ErrorBanner } from '../ui/ErrorBanner';
import { Modal } from '../ui/Modal';
import { Skeleton } from '../ui/Skeleton';

const createUserSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Valid email is required').max(150),
  role: z.enum(['operator', 'admin']),
  password: z
    .string()
    .min(12, 'Password must be at least 12 characters')
    .regex(/[A-Z]/, 'Include at least one uppercase letter')
    .regex(/[a-z]/, 'Include at least one lowercase letter')
    .regex(/[0-9]/, 'Include at least one digit')
    .regex(/[^A-Za-z0-9]/, 'Include at least one special character'),
});

type CreateUserValues = z.infer<typeof createUserSchema>;

export function UserManagementSection() {
  const { user: currentUser } = useAuth();
  const { showToast } = useToast();

  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [statusTarget, setStatusTarget] = useState<AuthUser | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateUserValues>({
    resolver: zodResolver(createUserSchema),
    defaultValues: {
      name: '',
      email: '',
      role: 'operator',
      password: '',
    },
  });

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listUsersRequest();
      setUsers(data);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load user accounts.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  async function onCreateUser(values: CreateUserValues) {
    setCreateError(null);
    try {
      const created = await createUserRequest({
        name: values.name.trim(),
        email: values.email.trim(),
        password: values.password,
        role: values.role,
      });
      showToast(`Created ${created.role} account for ${created.name}`, 'success');
      setIsCreateOpen(false);
      reset({ name: '', email: '', role: 'operator', password: '' });
      await loadUsers();
    } catch (err) {
      setCreateError(extractApiErrorMessage(err, 'Failed to create user.'));
    }
  }

  async function handleConfirmStatus() {
    if (!statusTarget) return;
    const nextActive = !statusTarget.isActive;
    setUpdatingStatus(true);
    try {
      await updateUserStatusRequest(statusTarget.id, nextActive);
      showToast(
        nextActive
          ? `${statusTarget.name} reactivated`
          : `${statusTarget.name} deactivated and sessions revoked`,
        nextActive ? 'success' : 'info'
      );
      setStatusTarget(null);
      await loadUsers();
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Unable to update user status'), 'error');
    } finally {
      setUpdatingStatus(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Team & User Accounts"
          subtitle="Manage Administrator and Shift Operator accounts inside your dairy"
          action={
            <Button
              size="sm"
              onClick={() => {
                setCreateError(null);
                reset({ name: '', email: '', role: 'operator', password: '' });
                setIsCreateOpen(true);
              }}
            >
              <UserPlus className="h-3.5 w-3.5" />
              Add User
            </Button>
          }
        />

        {error && (
          <div className="p-4">
            <ErrorBanner message={error} onRetry={() => void loadUsers()} />
          </div>
        )}

        {loading ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : users.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No user accounts found"
            description="Create an Operator or Administrator account to get started."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-3">User</th>
                  <th className="px-5 py-3">Role</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Last Login</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => {
                  const isSelf = u.id === currentUser?.id;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900">
                          {u.name} {isSelf && <span className="text-xs text-slate-500">(You)</span>}
                        </p>
                        <p className="text-xs text-slate-500">{u.email}</p>
                      </td>
                      <td className="px-5 py-3">
                        <Badge variant={u.role === 'admin' ? 'navy' : 'green'}>
                          <Shield className="mr-1 h-3 w-3" />
                          {u.role === 'admin' ? 'Administrator' : 'Operator'}
                        </Badge>
                      </td>
                      <td className="px-5 py-3">
                        <Badge variant={u.isActive ? 'green' : 'neutral'}>
                          {u.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-500 tabular-nums">
                        {u.lastLoginAt
                          ? new Date(u.lastLoginAt).toLocaleString('en-IN')
                          : 'Never'}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Button
                          size="sm"
                          variant={u.isActive ? 'secondary' : 'primary'}
                          disabled={isSelf}
                          onClick={() => setStatusTarget(u)}
                        >
                          {u.isActive ? (
                            <>
                              <UserMinus className="h-3.5 w-3.5" />
                              Deactivate
                            </>
                          ) : (
                            <>
                              <UserCheck className="h-3.5 w-3.5" />
                              Reactivate
                            </>
                          )}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Add Team User"
        subtitle="Create an Administrator or Operator login within your dairy"
      >
        <form onSubmit={handleSubmit(onCreateUser)} className="space-y-4" noValidate>
          {createError && <ErrorBanner message={createError} />}

          <div>
            <label htmlFor="newUserName" className="mb-1 block text-xs font-medium text-slate-700">
              Full Name
            </label>
            <input
              id="newUserName"
              type="text"
              {...register('name')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            {errors.name && <p className="mt-1 text-xs text-red-600">{errors.name.message}</p>}
          </div>

          <div>
            <label htmlFor="newUserEmail" className="mb-1 block text-xs font-medium text-slate-700">
              Email Address
            </label>
            <input
              id="newUserEmail"
              type="email"
              {...register('email')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
          </div>

          <div>
            <label htmlFor="newUserRole" className="mb-1 block text-xs font-medium text-slate-700">
              Role
            </label>
            <select
              id="newUserRole"
              {...register('role')}
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="operator">Operator (Collections, Farmers, Rates, Collection Reports)</option>
              <option value="admin">Administrator (Full Access)</option>
            </select>
          </div>

          <div>
            <label htmlFor="newUserPass" className="mb-1 block text-xs font-medium text-slate-700">
              Initial Password (12+ chars, upper/lower/digit/symbol)
            </label>
            <input
              id="newUserPass"
              type="password"
              autoComplete="new-password"
              {...register('password')}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            {errors.password && (
              <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <Button type="button" variant="secondary" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={isSubmitting}>
              Create User
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        onConfirm={handleConfirmStatus}
        title={statusTarget?.isActive ? 'Deactivate User Account' : 'Reactivate User Account'}
        description={
          statusTarget?.isActive
            ? `Deactivating ${statusTarget.name} immediately revokes all active access and refresh sessions.`
            : `Reactivating ${statusTarget?.name ?? ''} allows them to log in again.`
        }
        confirmLabel={statusTarget?.isActive ? 'Deactivate' : 'Reactivate'}
        confirmVariant={statusTarget?.isActive ? 'danger' : 'primary'}
        isLoading={updatingStatus}
      />
    </div>
  );
}

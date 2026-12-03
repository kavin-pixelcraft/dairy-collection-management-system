import {
  Eye,
  Pencil,
  Plus,
  Search,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { listFarmersRequest, updateFarmerStatusRequest } from '../api/farmers';
import { extractApiErrorMessage } from '../api/http';
import { FarmerFormModal } from '../components/farmers/FarmerFormModal';
import { AppShell } from '../components/layout/AppShell';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Pagination } from '../components/ui/Pagination';
import { Skeleton } from '../components/ui/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useDebounce } from '../hooks/useDebounce';
import type { Farmer, FarmerStatus, MilkType, PaginationMeta } from '../types/api';
import { formatShortDate } from '../utils/format';

export function FarmersPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isAdmin = user?.role === 'admin';

  const [farmers, setFarmers] = useState<Farmer[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebounce(searchInput, 300);
  const [statusFilter, setStatusFilter] = useState<'all' | FarmerStatus>('all');
  const [milkTypeFilter, setMilkTypeFilter] = useState<'all' | MilkType>('all');
  const [page, setPage] = useState(1);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingFarmer, setEditingFarmer] = useState<Farmer | null>(null);
  const [statusTarget, setStatusTarget] = useState<Farmer | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const loadFarmers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listFarmersRequest({
        page,
        limit: 10,
        search: debouncedSearch || undefined,
        status: statusFilter,
        milkType: milkTypeFilter,
      });
      setFarmers(res.items);
      setMeta(res.meta);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load farmer directory.'));
    } finally {
      setLoading(false);
    }
  }, [page, debouncedSearch, statusFilter, milkTypeFilter]);

  useEffect(() => {
    void loadFarmers();
  }, [loadFarmers]);

  function handleFilterResetPage() {
    setPage(1);
  }

  async function handleConfirmStatusToggle() {
    if (!statusTarget) return;
    const nextStatus: FarmerStatus = statusTarget.status === 'active' ? 'inactive' : 'active';
    setUpdatingStatus(true);
    try {
      await updateFarmerStatusRequest(statusTarget.id, nextStatus);
      showToast(
        `${statusTarget.name} marked as ${nextStatus}`,
        nextStatus === 'active' ? 'success' : 'info'
      );
      setStatusTarget(null);
      await loadFarmers();
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Unable to update farmer status'), 'error');
    } finally {
      setUpdatingStatus(false);
    }
  }

  return (
    <AppShell
      title="Farmers"
      subtitle="Manage registered milk suppliers, profiles, and active status"
      actions={
        <Button
          size="sm"
          onClick={() => {
            setEditingFarmer(null);
            setIsFormOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Add Farmer
        </Button>
      }
    >
      <Card>
        {/* Search & Filters Bar */}
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                handleFilterResetPage();
              }}
              placeholder="Search name, FRM ID, phone, or village..."
              className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-navy-700 focus:outline-none focus:ring-2 focus:ring-navy-700/15"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'all' | FarmerStatus);
                handleFilterResetPage();
              }}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 focus:border-navy-700 focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active Only</option>
              <option value="inactive">Inactive Only</option>
            </select>

            <select
              aria-label="Filter by milk type"
              value={milkTypeFilter}
              onChange={(e) => {
                setMilkTypeFilter(e.target.value as 'all' | MilkType);
                handleFilterResetPage();
              }}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 focus:border-navy-700 focus:outline-none"
            >
              <option value="all">All Milk Types</option>
              <option value="cow">Cow Milk</option>
              <option value="buffalo">Buffalo Milk</option>
            </select>
          </div>
        </div>

        {error && (
          <div className="p-4">
            <ErrorBanner message={error} onRetry={() => void loadFarmers()} />
          </div>
        )}

        {loading ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </div>
        ) : farmers.length === 0 ? (
          <EmptyState
            icon={Users}
            title={
              searchInput || statusFilter !== 'all' || milkTypeFilter !== 'all'
                ? 'No matching farmers found'
                : 'No farmers registered yet'
            }
            description={
              searchInput || statusFilter !== 'all' || milkTypeFilter !== 'all'
                ? 'Try clearing or adjusting your search query and filters.'
                : 'Register your first dairy farmer to begin tracking daily milk collections.'
            }
            action={
              !searchInput && statusFilter === 'all' && milkTypeFilter === 'all' ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingFarmer(null);
                    setIsFormOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Add First Farmer
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <th className="px-5 py-3">Farmer ID</th>
                    <th className="px-5 py-3">Name &amp; Village</th>
                    <th className="px-5 py-3">Phone</th>
                    <th className="px-5 py-3">Milk Types</th>
                    <th className="px-5 py-3">Joined</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {farmers.map((farmer) => (
                    <tr key={farmer.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3 font-semibold text-navy-800 tabular-nums">
                        <Link
                          to={`/farmers/${farmer.id}`}
                          className="inline-flex scroll-mt-20 items-center rounded px-1.5 py-0.5 -mx-1.5 hover:bg-navy-50 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-700"
                        >
                          {farmer.farmerCode}
                        </Link>
                      </td>
                      <td className="px-5 py-3">
                        <Link
                          to={`/farmers/${farmer.id}`}
                          className="inline-block scroll-mt-20 font-medium text-slate-900 hover:text-navy-800 hover:underline"
                        >
                          {farmer.name}
                        </Link>
                        <p className="text-xs text-slate-500">{farmer.villageOrAddress}</p>
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-600 tabular-nums">
                        {farmer.phone ?? <span className="text-slate-400">Not provided</span>}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex flex-wrap gap-1">
                          {farmer.milkTypes.map((type) => (
                            <Badge
                              key={type}
                              variant={type === 'buffalo' ? 'green' : 'navy'}
                            >
                              {type === 'buffalo' ? 'Buffalo' : 'Cow'}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-600 tabular-nums">
                        {formatShortDate(farmer.joiningDate)}
                      </td>
                      <td className="px-5 py-3">
                        <Badge variant={farmer.status === 'active' ? 'green' : 'neutral'}>
                          {farmer.status === 'active' ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <Link
                            to={`/farmers/${farmer.id}`}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            View
                          </Link>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setEditingFarmer(farmer);
                              setIsFormOpen(true);
                            }}
                            title="Edit farmer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          {isAdmin && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setStatusTarget(farmer)}
                              title={
                                farmer.status === 'active'
                                  ? 'Deactivate farmer'
                                  : 'Reactivate farmer'
                              }
                            >
                              {farmer.status === 'active' ? (
                                <UserMinus className="h-3.5 w-3.5 text-amber-700" />
                              ) : (
                                <UserCheck className="h-3.5 w-3.5 text-dairy-700" />
                              )}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination meta={meta} onPageChange={setPage} />
          </>
        )}
      </Card>

      <FarmerFormModal
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        initialFarmer={editingFarmer}
        onSaved={() => void loadFarmers()}
      />

      <ConfirmDialog
        isOpen={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        onConfirm={handleConfirmStatusToggle}
        title={
          statusTarget?.status === 'active' ? 'Deactivate Farmer' : 'Reactivate Farmer'
        }
        description={
          statusTarget?.status === 'active'
            ? `Deactivating ${statusTarget.name} (${statusTarget.farmerCode}) blocks new milk collections while preserving all historical collections and payment balances.`
            : `Reactivating ${statusTarget?.name} (${statusTarget?.farmerCode}) allows recording new milk collections for this supplier.`
        }
        confirmLabel={statusTarget?.status === 'active' ? 'Deactivate' : 'Reactivate'}
        confirmVariant={statusTarget?.status === 'active' ? 'danger' : 'primary'}
        isLoading={updatingStatus}
      />
    </AppShell>
  );
}

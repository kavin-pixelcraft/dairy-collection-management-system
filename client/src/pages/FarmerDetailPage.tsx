import {
  ArrowLeft,
  Calendar,
  Droplets,
  FileText,
  IndianRupee,
  Landmark,
  MapPin,
  Pencil,
  Phone,
  Plus,
  UserCheck,
  UserMinus,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getFarmerDetailRequest, updateFarmerStatusRequest } from '../api/farmers';
import { extractApiErrorMessage } from '../api/http';
import { FarmerFormModal } from '../components/farmers/FarmerFormModal';
import { AppShell } from '../components/layout/AppShell';
import { MonthlyStatementModal } from '../components/payments/MonthlyStatementModal';
import { RecordPaymentModal } from '../components/payments/RecordPaymentModal';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardHeader } from '../components/ui/Card';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Skeleton } from '../components/ui/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type {
  FarmerDetailResponse,
  FarmerLedgerItem,
  FarmerStatus,
} from '../types/api';
import {
  formatLitresFromCentilitres,
  formatPercentFromTenths,
  formatRupeesFromPaise,
  formatShortDate,
} from '../utils/format';

export function FarmerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { showToast } = useToast();
  const isAdmin = user?.role === 'admin';

  const [detail, setDetail] = useState<FarmerDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'collections' | 'payments'>('collections');
  const [showFullAccount, setShowFullAccount] = useState(false);

  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isStatusOpen, setIsStatusOpen] = useState(false);
  const [isPayOpen, setIsPayOpen] = useState(false);
  const [isStatementOpen, setIsStatementOpen] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getFarmerDetailRequest(id);
      setDetail(data);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load farmer profile.'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  async function handleToggleStatus() {
    if (!detail) return;
    const nextStatus: FarmerStatus =
      detail.farmer.status === 'active' ? 'inactive' : 'active';
    setUpdatingStatus(true);
    try {
      await updateFarmerStatusRequest(detail.farmer.id, nextStatus);
      showToast(`Farmer marked as ${nextStatus}`, 'success');
      setIsStatusOpen(false);
      await loadDetail();
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Failed to update farmer status'), 'error');
    } finally {
      setUpdatingStatus(false);
    }
  }

  const farmer = detail?.farmer;

  return (
    <AppShell
      title={farmer ? `${farmer.name} (${farmer.farmerCode})` : 'Farmer Profile'}
      subtitle={farmer ? farmer.villageOrAddress : 'Supplier profile and transaction history'}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/farmers"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Farmers
          </Link>
          {farmer && (
            <>
              <Button variant="secondary" size="sm" onClick={() => setIsEditOpen(true)}>
                <Pencil className="h-3.5 w-3.5" />
                Edit Profile
              </Button>
              {isAdmin && (
                <>
                  <Button variant="secondary" size="sm" onClick={() => setIsStatementOpen(true)}>
                    <FileText className="h-3.5 w-3.5" />
                    Statement
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => setIsPayOpen(true)}
                    disabled={(detail?.summary.pendingBalancePaise ?? 0) <= 0}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Record Payment
                  </Button>
                  <Button
                    variant={farmer.status === 'active' ? 'danger' : 'primary'}
                    size="sm"
                    onClick={() => setIsStatusOpen(true)}
                  >
                    {farmer.status === 'active' ? (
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
                </>
              )}
            </>
          )}
        </div>
      }
    >
      {error && (
        <div className="mb-6">
          <ErrorBanner message={error} onRetry={() => void loadDetail()} />
        </div>
      )}

      {loading ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      ) : detail && farmer ? (
        <div className="space-y-6">
          {/* Profile & Bank Row */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader
                title="Supplier Information"
                action={
                  <Badge variant={farmer.status === 'active' ? 'green' : 'neutral'}>
                    {farmer.status === 'active' ? 'Active Supplier' : 'Inactive'}
                  </Badge>
                }
              />
              <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
                <div className="flex items-start gap-2.5">
                  <Phone className="mt-0.5 h-4 w-4 text-slate-400" />
                  <div>
                    <p className="text-xs text-slate-500">Phone</p>
                    <p className="mt-0.5 text-sm font-medium text-slate-900 tabular-nums">
                      {farmer.phone ?? 'Not provided'}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <Calendar className="mt-0.5 h-4 w-4 text-slate-400" />
                  <div>
                    <p className="text-xs text-slate-500">Joining Date</p>
                    <p className="mt-0.5 text-sm font-medium text-slate-900 tabular-nums">
                      {formatShortDate(farmer.joiningDate)}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <MapPin className="mt-0.5 h-4 w-4 text-slate-400" />
                  <div>
                    <p className="text-xs text-slate-500">Village / Address</p>
                    <p className="mt-0.5 text-sm font-medium text-slate-900">
                      {farmer.villageOrAddress}
                    </p>
                  </div>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Supplied Milk Types</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {farmer.milkTypes.map((t) => (
                      <Badge key={t} variant={t === 'buffalo' ? 'green' : 'navy'}>
                        {t === 'buffalo' ? 'Buffalo' : 'Cow'}
                      </Badge>
                    ))}
                  </div>
                </div>
                {farmer.notes && (
                  <div className="border-t border-slate-100 pt-3 sm:col-span-2">
                    <p className="text-xs text-slate-500">Notes</p>
                    <p className="mt-0.5 text-sm text-slate-700">{farmer.notes}</p>
                  </div>
                )}
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Payout Account"
                subtitle={isAdmin ? 'Encrypted AES-256-GCM' : 'Restricted to Admin'}
                action={<Landmark className="h-4 w-4 text-slate-400" />}
              />
              <div className="p-5">
                {!isAdmin ? (
                  <p className="text-xs leading-relaxed text-slate-500">
                    Bank account details are hidden for Operator accounts to protect supplier PII.
                  </p>
                ) : farmer.bankDetails ? (
                  <dl className="space-y-2.5 text-xs">
                    <div>
                      <dt className="text-slate-500">Account Holder</dt>
                      <dd className="mt-0.5 text-sm font-medium text-slate-900">
                        {farmer.bankDetails.accountHolder ?? '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Bank &amp; IFSC</dt>
                      <dd className="mt-0.5 text-sm font-medium text-slate-900">
                        {farmer.bankDetails.bankName ?? '—'}{' '}
                        {farmer.bankDetails.ifscCode ? `(${farmer.bankDetails.ifscCode})` : ''}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Account Number</dt>
                      <dd className="mt-0.5 flex items-center justify-between gap-2 text-sm font-medium text-slate-900 tabular-nums">
                        <span>
                          {showFullAccount
                            ? farmer.bankDetails.accountNumber ??
                              farmer.bankDetails.accountNumberMasked ??
                              '—'
                            : farmer.bankDetails.accountNumberMasked ?? '—'}
                        </span>
                        {farmer.bankDetails.accountNumber && (
                          <button
                            type="button"
                            onClick={() => setShowFullAccount((prev) => !prev)}
                            className="text-xs font-medium text-navy-700 hover:underline"
                          >
                            {showFullAccount ? 'Mask' : 'Reveal'}
                          </button>
                        )}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="text-xs text-slate-500">
                    No bank account details added yet. Click Edit Profile to add payout details.
                  </p>
                )}
              </div>
            </Card>
          </div>

          {/* Lifetime Summary Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">Total Collections</p>
                <Droplets className="h-4 w-4 text-navy-700" />
              </div>
              <p className="mt-2 text-xl font-semibold text-slate-900 tabular-nums">
                {formatLitresFromCentilitres(detail.summary.totalLitresCentilitres)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {detail.summary.totalCollectionsCount} recorded entries
              </p>
            </Card>

            {isAdmin && detail.summary.totalEarnedPaise !== null && (
              <>
                <Card className="p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-slate-500">Total Earned</p>
                    <IndianRupee className="h-4 w-4 text-dairy-700" />
                  </div>
                  <p className="mt-2 text-xl font-semibold text-slate-900 tabular-nums">
                    {formatRupeesFromPaise(detail.summary.totalEarnedPaise)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Lifetime milk value</p>
                </Card>

                <Card className="p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-slate-500">Total Paid</p>
                    <IndianRupee className="h-4 w-4 text-navy-700" />
                  </div>
                  <p className="mt-2 text-xl font-semibold text-slate-900 tabular-nums">
                    {formatRupeesFromPaise(detail.summary.totalPaidPaise ?? 0)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Completed settlements</p>
                </Card>

                <Card className="p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-slate-500">Pending Balance</p>
                    <Wallet className="h-4 w-4 text-amber-700" />
                  </div>
                  <p className="mt-2 text-xl font-semibold text-slate-900 tabular-nums">
                    {formatRupeesFromPaise(detail.summary.pendingBalancePaise ?? 0)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Payable to farmer</p>
                </Card>
              </>
            )}
          </div>

          {/* Collection & Payment History Tabs */}
          <Card>
            <div className="flex items-center gap-1 border-b border-slate-100 px-5 pt-3">
              <button
                type="button"
                onClick={() => setActiveTab('collections')}
                className={`border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors ${
                  activeTab === 'collections'
                    ? 'border-navy-800 text-navy-800'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Collection History ({detail.recentCollections.length})
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setActiveTab('payments')}
                  className={`border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors ${
                    activeTab === 'payments'
                      ? 'border-navy-800 text-navy-800'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Payment History ({detail.recentPayments.length})
                </button>
              )}
            </div>

            {activeTab === 'collections' ? (
              detail.recentCollections.length === 0 ? (
                <EmptyState
                  icon={Droplets}
                  title="No collection history yet"
                  description="Milk deliveries recorded for this farmer will appear here."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        <th className="px-5 py-3">Date</th>
                        <th className="px-5 py-3">Shift</th>
                        <th className="px-5 py-3">Type</th>
                        <th className="px-5 py-3 text-right">Quantity</th>
                        <th className="px-5 py-3 text-right">Fat / SNF</th>
                        <th className="px-5 py-3 text-right">Rate/L</th>
                        <th className="px-5 py-3 text-right">Total</th>
                        <th className="px-5 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {detail.recentCollections.map((c) => (
                        <tr key={c.id}>
                          <td className="px-5 py-3 text-xs text-slate-600 tabular-nums">
                            {formatShortDate(c.collectionDate)}
                          </td>
                          <td className="px-5 py-3 capitalize">{c.session}</td>
                          <td className="px-5 py-3 capitalize">{c.milkType}</td>
                          <td className="px-5 py-3 text-right font-medium tabular-nums">
                            {formatLitresFromCentilitres(c.quantityCentilitres)}
                          </td>
                          <td className="px-5 py-3 text-right text-xs text-slate-600 tabular-nums">
                            {formatPercentFromTenths(c.fatTenths)} /{' '}
                            {formatPercentFromTenths(c.snfTenths)}
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums">
                            {formatRupeesFromPaise(c.ratePerLitrePaise)}
                          </td>
                          <td className="px-5 py-3 text-right font-semibold tabular-nums">
                            {formatRupeesFromPaise(c.totalAmountPaise)}
                          </td>
                          <td className="px-5 py-3">
                            <Badge variant={c.status === 'recorded' ? 'green' : 'red'}>
                              {c.status}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : detail.recentPayments.length === 0 ? (
              <EmptyState
                icon={Wallet}
                title="No payment history yet"
                description="Completed or reversed settlements for this farmer will appear here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <th className="px-5 py-3">Payment #</th>
                      <th className="px-5 py-3">Date</th>
                      <th className="px-5 py-3">Method</th>
                      <th className="px-5 py-3">Reference</th>
                      <th className="px-5 py-3 text-right">Amount</th>
                      <th className="px-5 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {detail.recentPayments.map((p) => (
                      <tr key={p.id}>
                        <td className="px-5 py-3 font-medium text-navy-800 tabular-nums">
                          {p.paymentNumber}
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-600 tabular-nums">
                          {formatShortDate(p.paymentDate)}
                        </td>
                        <td className="px-5 py-3 capitalize">
                          {p.method === 'bank_transfer' ? 'Bank Transfer' : 'Cash'}
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-600">
                          {p.referenceNumber ?? '—'}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold tabular-nums">
                          {formatRupeesFromPaise(p.amountPaise)}
                        </td>
                        <td className="px-5 py-3">
                          <Badge variant={p.status === 'completed' ? 'green' : 'red'}>
                            {p.status}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {farmer && (
        <>
          <FarmerFormModal
            isOpen={isEditOpen}
            onClose={() => setIsEditOpen(false)}
            initialFarmer={farmer}
            onSaved={() => void loadDetail()}
          />
          <ConfirmDialog
            isOpen={isStatusOpen}
            onClose={() => setIsStatusOpen(false)}
            onConfirm={handleToggleStatus}
            title={farmer.status === 'active' ? 'Deactivate Farmer' : 'Reactivate Farmer'}
            description={
              farmer.status === 'active'
                ? `Deactivating ${farmer.name} (${farmer.farmerCode}) blocks future collections while keeping all historical records intact.`
                : `Reactivating ${farmer.name} (${farmer.farmerCode}) allows logging milk collections again.`
            }
            confirmLabel={farmer.status === 'active' ? 'Deactivate' : 'Reactivate'}
            confirmVariant={farmer.status === 'active' ? 'danger' : 'primary'}
            isLoading={updatingStatus}
          />
          {isAdmin && detail && (
            <>
              <RecordPaymentModal
                isOpen={isPayOpen}
                onClose={() => setIsPayOpen(false)}
                ledgerItems={[
                  {
                    farmerId: farmer.id,
                    farmerCode: farmer.farmerCode,
                    name: farmer.name,
                    villageOrAddress: farmer.villageOrAddress,
                    status: farmer.status,
                    milkTypes: farmer.milkTypes,
                    totalEarnedPaise: detail.summary.totalEarnedPaise ?? 0,
                    totalPaidPaise: detail.summary.totalPaidPaise ?? 0,
                    pendingBalancePaise: detail.summary.pendingBalancePaise ?? 0,
                    completedPaymentsCount: detail.recentPayments.filter(
                      (p) => p.status === 'completed'
                    ).length,
                  } satisfies FarmerLedgerItem,
                ]}
                preselectedFarmerId={farmer.id}
                onRecorded={() => void loadDetail()}
              />
              <MonthlyStatementModal
                farmerId={isStatementOpen ? farmer.id : null}
                farmerLabel={`${farmer.farmerCode} · ${farmer.name}`}
                onClose={() => setIsStatementOpen(false)}
              />
            </>
          )}
        </>
      )}
    </AppShell>
  );
}

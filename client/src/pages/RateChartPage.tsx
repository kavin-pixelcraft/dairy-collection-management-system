import {
  Calculator,
  History,
  Settings2,
  SlidersHorizontal,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { quoteCollectionRequest } from '../api/collections';
import { extractApiErrorMessage } from '../api/http';
import {
  getRateMatrixRequest,
  initDefaultRateRulesRequest,
  listRatesRequest,
} from '../api/rates';
import { AppShell } from '../components/layout/AppShell';
import { RateConfigModal } from '../components/rates/RateConfigModal';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardHeader } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Skeleton } from '../components/ui/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type {
  CollectionQuoteResult,
  ListRatesResponse,
  MilkRatePolicyStatus,
  MilkRateRule,
  MilkType,
  RateMatrixResponse,
} from '../types/api';
import {
  formatPercentFromTenths,
  formatRupeesFromPaise,
  formatShortDate,
} from '../utils/format';

const POLICY_STATUS_BADGE: Record<
  MilkRatePolicyStatus,
  { variant: 'green' | 'amber' | 'neutral'; label: string }
> = {
  active: { variant: 'green', label: 'Active' },
  scheduled: { variant: 'amber', label: 'Scheduled' },
  historical: { variant: 'neutral', label: 'Historical' },
};

function getPolicyStatus(
  rule: MilkRateRule,
  activeForType: MilkRateRule | null
): MilkRatePolicyStatus {
  if (rule.policyStatus) {
    return rule.policyStatus;
  }
  const todayIso = new Date().toISOString().slice(0, 10);
  if (!rule.isActive) {
    return 'historical';
  }
  if (rule.effectiveFrom > todayIso) {
    return 'scheduled';
  }
  if (activeForType && rule.id === activeForType.id) {
    return 'active';
  }
  return 'historical';
}

export function RateChartPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isAdmin = user?.role === 'admin';

  const [ratesData, setRatesData] = useState<ListRatesResponse | null>(null);
  const [selectedMatrixType, setSelectedMatrixType] = useState<MilkType>('cow');
  const [matrix, setMatrix] = useState<RateMatrixResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [initializing, setInitializing] = useState(false);

  const [configMilkType, setConfigMilkType] = useState<MilkType | null>(null);

  // Simulator state
  const [simType, setSimType] = useState<MilkType>('cow');
  const [simQty, setSimQty] = useState('10.00');
  const [simFat, setSimFat] = useState('3.5');
  const [simSnf, setSimSnf] = useState('8.5');
  const [simQuote, setSimQuote] = useState<CollectionQuoteResult | null>(null);
  const [simError, setSimError] = useState<string | null>(null);
  const [simLoading, setSimLoading] = useState(false);

  const loadRates = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listRatesRequest('all');
      setRatesData(data);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load milk rate policies.'));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMatrix = useCallback(async () => {
    if (!ratesData?.active[selectedMatrixType]) {
      setMatrix(null);
      return;
    }
    try {
      const m = await getRateMatrixRequest(selectedMatrixType);
      setMatrix(m);
    } catch {
      setMatrix(null);
    }
  }, [ratesData, selectedMatrixType]);

  useEffect(() => {
    void loadRates();
  }, [loadRates]);

  useEffect(() => {
    void loadMatrix();
  }, [loadMatrix]);

  async function handleInitDefaults() {
    setInitializing(true);
    try {
      await initDefaultRateRulesRequest();
      showToast('Standard Cow & Buffalo rate rules initialized', 'success');
      await loadRates();
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Unable to initialize rates'), 'error');
    } finally {
      setInitializing(false);
    }
  }

  async function handleSimulate(e: React.FormEvent) {
    e.preventDefault();
    setSimLoading(true);
    setSimError(null);
    try {
      const res = await quoteCollectionRequest({
        milkType: simType,
        quantityLitres: simQty.trim(),
        fatPercentage: simFat.trim(),
        snfPercentage: simSnf.trim(),
      });
      setSimQuote(res);
    } catch (err) {
      setSimQuote(null);
      setSimError(extractApiErrorMessage(err, 'Simulation failed'));
    } finally {
      setSimLoading(false);
    }
  }

  function renderPolicyCard(type: MilkType, rule: MilkRateRule | null) {
    const label = type === 'buffalo' ? 'Buffalo Milk' : 'Cow Milk';
    return (
      <Card>
        <CardHeader
          title={`${label} Pricing Policy`}
          subtitle={
            rule
              ? `Effective from ${formatShortDate(rule.effectiveFrom)}`
              : 'Not configured yet'
          }
          action={
            <div className="flex items-center gap-2">
              {rule && (() => {
                const badge = POLICY_STATUS_BADGE[getPolicyStatus(rule, rule)];
                return <Badge variant={badge.variant}>{badge.label}</Badge>;
              })()}
              {isAdmin && (
                <Button
                  size="sm"
                  variant={rule ? 'secondary' : 'primary'}
                  onClick={() => setConfigMilkType(type)}
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  {rule ? 'Update Rule' : 'Configure'}
                </Button>
              )}
            </div>
          }
        />
        {rule ? (
          <div className="grid grid-cols-2 gap-4 p-5 text-xs sm:grid-cols-3">
            <div>
              <p className="text-slate-500">Base Rate</p>
              <p className="mt-1 text-base font-semibold text-navy-800 tabular-nums">
                {formatRupeesFromPaise(rule.baseRatePaise)} / L
              </p>
              <p className="mt-0.5 text-slate-500">
                at {formatPercentFromTenths(rule.baseFatTenths)} Fat ·{' '}
                {formatPercentFromTenths(rule.baseSnfTenths)} SNF
              </p>
            </div>
            <div>
              <p className="text-slate-500">Quality Step Adjustments</p>
              <p className="mt-1 text-sm font-medium text-slate-900 tabular-nums">
                Fat: {formatRupeesFromPaise(rule.fatStepPaise)} / 0.1%
              </p>
              <p className="mt-0.5 text-sm font-medium text-slate-900 tabular-nums">
                SNF: {formatRupeesFromPaise(rule.snfStepPaise)} / 0.1%
              </p>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <p className="text-slate-500">Bounds &amp; Floor</p>
              <p className="mt-1 font-medium text-slate-800 tabular-nums">
                Floor: {formatRupeesFromPaise(rule.minRatePaise)} / L
              </p>
              <p className="mt-0.5 text-slate-500 tabular-nums">
                Fat {formatPercentFromTenths(rule.minFatTenths)}–
                {formatPercentFromTenths(rule.maxFatTenths)} · SNF{' '}
                {formatPercentFromTenths(rule.minSnfTenths)}–
                {formatPercentFromTenths(rule.maxSnfTenths)}
              </p>
            </div>
          </div>
        ) : (
          <EmptyState
            icon={SlidersHorizontal}
            title={`No active ${label.toLowerCase()} rate`}
            description="Configure a base rate, Fat/SNF steps, and validation bounds to enable pricing."
          />
        )}
      </Card>
    );
  }

  const noRatesAtAll =
    ratesData && !ratesData.active.cow && !ratesData.active.buffalo;

  return (
    <AppShell
      title="Milk Rate Chart"
      subtitle="Configurable Cow & Buffalo Fat/SNF pricing engine with historical snapshot preservation"
      actions={
        isAdmin && noRatesAtAll ? (
          <Button size="sm" onClick={() => void handleInitDefaults()} isLoading={initializing}>
            Initialize Standard Rates
          </Button>
        ) : undefined
      }
    >
      {error && (
        <div className="mb-6">
          <ErrorBanner message={error} onRetry={() => void loadRates()} />
        </div>
      )}

      {loading ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Skeleton className="h-44 w-full" />
            <Skeleton className="h-44 w-full" />
          </div>
          <Skeleton className="h-72 w-full" />
        </div>
      ) : ratesData ? (
        <div className="space-y-6">
          {/* Active Policy Cards */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {renderPolicyCard('cow', ratesData.active.cow)}
            {renderPolicyCard('buffalo', ratesData.active.buffalo)}
          </div>

          {/* Fat x SNF Rate Matrix + Quick Simulator */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader
                title="Fat × SNF Rate Chart (₹ / Litre)"
                subtitle="Generated directly from the active integer-paise pricing formula"
                action={
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant={selectedMatrixType === 'cow' ? 'primary' : 'secondary'}
                      onClick={() => setSelectedMatrixType('cow')}
                    >
                      Cow
                    </Button>
                    <Button
                      size="sm"
                      variant={selectedMatrixType === 'buffalo' ? 'primary' : 'secondary'}
                      onClick={() => setSelectedMatrixType('buffalo')}
                    >
                      Buffalo
                    </Button>
                  </div>
                }
              />
              {matrix ? (
                <div className="overflow-x-auto p-4">
                  <table className="w-full text-center text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50">
                        <th className="px-3 py-2 text-left font-semibold text-slate-600">
                          Fat \ SNF
                        </th>
                        {matrix.snfLevelsTenths.map((snf) => (
                          <th
                            key={snf}
                            className={`px-2.5 py-2 font-semibold ${
                              snf === matrix.rateRule.baseSnfTenths
                                ? 'text-navy-800'
                                : 'text-slate-600'
                            }`}
                          >
                            {formatPercentFromTenths(snf)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {matrix.fatLevelsTenths.map((fat, fIdx) => (
                        <tr key={fat}>
                          <th
                            className={`bg-slate-50/70 px-3 py-2 text-left font-semibold ${
                              fat === matrix.rateRule.baseFatTenths
                                ? 'text-navy-800'
                                : 'text-slate-700'
                            }`}
                          >
                            {formatPercentFromTenths(fat)}
                          </th>
                          {(matrix.cells[fIdx] ?? []).map((paise, sIdx) => {
                            const isRef =
                              fat === matrix.rateRule.baseFatTenths &&
                              matrix.snfLevelsTenths[sIdx] === matrix.rateRule.baseSnfTenths;
                            return (
                              <td
                                key={sIdx}
                                className={`px-2.5 py-2 ${
                                  isRef
                                    ? 'bg-dairy-50 font-semibold text-dairy-800'
                                    : 'text-slate-700'
                                }`}
                              >
                                {formatRupeesFromPaise(paise, '')}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState
                  icon={SlidersHorizontal}
                  title={`No active ${selectedMatrixType} rate rule`}
                  description="Configure an active rate rule above to generate the Fat × SNF lookup matrix."
                />
              )}
            </Card>

            <Card>
              <CardHeader
                title="Rate Simulator"
                subtitle="Verify payable math before recording"
                action={<Calculator className="h-4 w-4 text-slate-400" />}
              />
              <form onSubmit={handleSimulate} className="space-y-3.5 p-5">
                <div>
                  <label htmlFor="simType" className="mb-1 block text-xs font-medium text-slate-700">
                    Milk Type
                  </label>
                  <select
                    id="simType"
                    value={simType}
                    onChange={(e) => {
                      const next = e.target.value as MilkType;
                      setSimType(next);
                      setSimFat(next === 'buffalo' ? '6.0' : '3.5');
                      setSimSnf(next === 'buffalo' ? '9.0' : '8.5');
                    }}
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="cow">Cow Milk</option>
                    <option value="buffalo">Buffalo Milk</option>
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label htmlFor="simQty" className="mb-1 block text-xs text-slate-600">
                      Litres
                    </label>
                    <input
                      id="simQty"
                      type="text"
                      value={simQty}
                      onChange={(e) => setSimQty(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="simFat" className="mb-1 block text-xs text-slate-600">
                      Fat %
                    </label>
                    <input
                      id="simFat"
                      type="text"
                      value={simFat}
                      onChange={(e) => setSimFat(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="simSnf" className="mb-1 block text-xs text-slate-600">
                      SNF %
                    </label>
                    <input
                      id="simSnf"
                      type="text"
                      value={simSnf}
                      onChange={(e) => setSimSnf(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-sm tabular-nums"
                    />
                  </div>
                </div>

                <Button type="submit" size="sm" isLoading={simLoading} className="w-full">
                  Calculate Rate
                </Button>

                {simError && <p className="text-xs font-medium text-red-600">{simError}</p>}

                {simQuote && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Rate / Litre</span>
                      <span className="font-semibold text-navy-800 tabular-nums">
                        {formatRupeesFromPaise(simQuote.ratePerLitrePaise)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex justify-between border-t border-slate-200 pt-1.5">
                      <span className="text-slate-600">Rounded Payable</span>
                      <span className="font-semibold text-dairy-700 tabular-nums">
                        {formatRupeesFromPaise(simQuote.totalAmountPaise)}
                      </span>
                    </div>
                  </div>
                )}
              </form>
            </Card>
          </div>

          {/* Rate Policy Version History */}
          <Card>
            <CardHeader
              title="Pricing Policy History"
              subtitle="Historical rate rules remain immutable for previously recorded collections"
              action={<History className="h-4 w-4 text-slate-400" />}
            />
            {ratesData.history.length === 0 ? (
              <EmptyState
                icon={History}
                title="No rate policies published yet"
                description="Rate policy versions will appear here once configured."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <th className="px-5 py-3">Milk Type</th>
                      <th className="px-5 py-3">Effective From</th>
                      <th className="px-5 py-3 text-right">Base Rate</th>
                      <th className="px-5 py-3 text-right">Ref Fat / SNF</th>
                      <th className="px-5 py-3 text-right">Fat / SNF Steps</th>
                      <th className="px-5 py-3 text-right">Floor Rate</th>
                      <th className="px-5 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ratesData.history.map((rule) => (
                      <tr key={rule.id}>
                        <td className="px-5 py-3">
                          <Badge variant={rule.milkType === 'buffalo' ? 'green' : 'navy'}>
                            {rule.milkType === 'buffalo' ? 'Buffalo' : 'Cow'}
                          </Badge>
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-600 tabular-nums">
                          {formatShortDate(rule.effectiveFrom)}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold tabular-nums">
                          {formatRupeesFromPaise(rule.baseRatePaise)}
                        </td>
                        <td className="px-5 py-3 text-right text-xs text-slate-600 tabular-nums">
                          {formatPercentFromTenths(rule.baseFatTenths)} /{' '}
                          {formatPercentFromTenths(rule.baseSnfTenths)}
                        </td>
                        <td className="px-5 py-3 text-right text-xs text-slate-600 tabular-nums">
                          {formatRupeesFromPaise(rule.fatStepPaise)} /{' '}
                          {formatRupeesFromPaise(rule.snfStepPaise)}
                        </td>
                        <td className="px-5 py-3 text-right text-xs text-slate-600 tabular-nums">
                          {formatRupeesFromPaise(rule.minRatePaise)}
                        </td>
                        <td className="px-5 py-3">
                          {(() => {
                            const status = getPolicyStatus(
                              rule,
                              ratesData.active[rule.milkType]
                            );
                            const badge = POLICY_STATUS_BADGE[status];
                            return <Badge variant={badge.variant}>{badge.label}</Badge>;
                          })()}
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

      {configMilkType && (
        <RateConfigModal
          isOpen={Boolean(configMilkType)}
          onClose={() => setConfigMilkType(null)}
          milkType={configMilkType}
          currentRule={ratesData?.active[configMilkType] ?? null}
          onPublished={() => void loadRates()}
        />
      )}
    </AppShell>
  );
}

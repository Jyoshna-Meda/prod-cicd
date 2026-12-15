import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Database,
  ExternalLink,
  Info,
  Save,
  Trash2,
} from 'lucide-react';
import { Layout } from '../../components/Layout';
import { ServiceLogo } from '../../components/cd/ServiceLogos';
import { useGitOps } from '../../context/GitOpsContext';
import {
  APP_DEPENDENCY_CATALOG,
  AppDependencySelection,
  AppDependencyServiceType,
  AppDependencyTargetEnv,
  getDependencyDefinition,
  mapEnvironmentToTier,
} from '../../types/appDependencies';
import { buildPaaSProvisioningUrl } from '../../services/gitops/paasConfig';
import {
  clearDependenciesDraft,
  createDependenciesDraftId,
  loadDependenciesDraft,
  saveDependenciesDraft,
} from '../../services/gitops/dependenciesDraftService';
import { createId } from '../../utils/formatters';

interface EnvOption {
  key: string;
  name: string;
  tier: AppDependencyTargetEnv;
  defaultClusterId: string;
  defaultNamespace: string;
}

const DEFAULT_ENV_OPTIONS: EnvOption[] = [
  { key: 'env-dev', name: 'Dev', tier: 'Dev', defaultClusterId: '', defaultNamespace: 'default' },
  { key: 'env-staging', name: 'Staging', tier: 'Staging', defaultClusterId: '', defaultNamespace: 'default' },
  { key: 'env-production', name: 'Production', tier: 'Production', defaultClusterId: '', defaultNamespace: 'default' },
];

const ENV_TIER_OPTIONS: AppDependencyTargetEnv[] = ['Dev', 'Staging', 'Production'];

export const GitOpsDependenciesPage: React.FC = () => {
  const navigate = useNavigate();
  const { gitops } = useGitOps();

  const initialDraft = useMemo(() => loadDependenciesDraft(), []);
  const [draftId, setDraftId] = useState<string>(
    () => initialDraft?.draftId || createDependenciesDraftId()
  );
  const [savedAt, setSavedAt] = useState<string | null>(initialDraft?.savedAt || null);
  const [applicationName, setApplicationName] = useState<string>(
    initialDraft?.applicationName || ''
  );
  const [dependencies, setDependencies] = useState<AppDependencySelection[]>(
    () => (Array.isArray(initialDraft?.dependencies) ? initialDraft.dependencies : [])
  );
  const [showAllEnvs, setShowAllEnvs] = useState(false);

  const envOptions = useMemo<EnvOption[]>(() => {
    if (gitops.environments.length > 0) {
      return gitops.environments.map((env) => {
        const binding = env.clusterBindings[0];
        const cluster =
          gitops.clusters.find((c) => c.id === binding?.clusterId) || gitops.clusters[0];
        return {
          key: env.id,
          name: env.name,
          tier: mapEnvironmentToTier(env.type, env.name),
          defaultClusterId: binding?.clusterId || cluster?.id || '',
          defaultNamespace:
            binding?.namespace ||
            env.defaultNamespace ||
            cluster?.allowedNamespaces[0] ||
            'default',
        };
      });
    }
    return DEFAULT_ENV_OPTIONS.map((opt) => ({
      ...opt,
      defaultClusterId: gitops.clusters[0]?.id || '',
      defaultNamespace: gitops.clusters[0]?.allowedNamespaces[0] || 'default',
    }));
  }, [gitops.clusters, gitops.environments]);

  const [activeEnvKey, setActiveEnvKey] = useState<string>(() => envOptions[0]?.key || 'env-dev');
  const [clusterOverrideByEnv, setClusterOverrideByEnv] = useState<Record<string, string>>({});
  const [namespaceOverrideByEnv, setNamespaceOverrideByEnv] = useState<Record<string, string>>({});
  const [configError, setConfigError] = useState<{
    serviceName: string;
    message: string;
    missingKeys: string[];
  } | null>(null);
  const [redirectNotice, setRedirectNotice] = useState<string | null>(null);

  const activeEnv = useMemo(
    () => envOptions.find((e) => e.key === activeEnvKey) || envOptions[0],
    [activeEnvKey, envOptions]
  );

  const activeClusterId =
    clusterOverrideByEnv[activeEnv.key] ?? activeEnv.defaultClusterId ?? '';
  const activeNamespace =
    namespaceOverrideByEnv[activeEnv.key] ?? activeEnv.defaultNamespace ?? 'default';

  const getClusterLabel = (clusterId: string): string => {
    if (!clusterId) return '—';
    return gitops.clusters.find((c) => c.id === clusterId)?.name || clusterId;
  };

  const persistDraft = (
    nextDeps: AppDependencySelection[] = dependencies,
    nextAppName: string = applicationName
  ): string => {
    const rec = saveDependenciesDraft({
      draftId: draftId || createDependenciesDraftId(),
      applicationName: nextAppName,
      dependencies: nextDeps,
    });
    setDraftId(rec.draftId);
    setSavedAt(rec.savedAt);
    return rec.draftId;
  };

  const activeEnvDeps = useMemo(
    () => dependencies.filter((d) => d.environmentKey === activeEnv.key),
    [activeEnv.key, dependencies]
  );

  const displayedDeps = showAllEnvs ? dependencies : activeEnvDeps;

  const selectedTypesForActiveEnv = useMemo(
    () => new Set(activeEnvDeps.map((d) => d.serviceType)),
    [activeEnvDeps]
  );

  const handleToggleService = (serviceType: AppDependencyServiceType) => {
    setConfigError(null);
    setRedirectNotice(null);

    const existing = dependencies.find(
      (d) => d.environmentKey === activeEnv.key && d.serviceType === serviceType
    );

    const nextDeps = existing
      ? dependencies.filter((d) => d.id !== existing.id)
      : [
          ...dependencies,
          {
            id: createId('dep'),
            serviceType,
            environmentKey: activeEnv.key,
            environmentName: activeEnv.name,
            environmentTier: activeEnv.tier,
            clusterId: activeClusterId,
            clusterName: getClusterLabel(activeClusterId),
            namespace: activeNamespace.trim() || 'default',
            addedAt: new Date().toISOString(),
          },
        ];

    setDependencies(nextDeps);
    persistDraft(nextDeps);
  };

  const handleUpdateDep = (depId: string, patch: Partial<AppDependencySelection>) => {
    const nextDeps = dependencies.map((d) => {
      if (d.id !== depId) return d;
      const merged = { ...d, ...patch };
      if (patch.clusterId !== undefined) {
        merged.clusterName = getClusterLabel(patch.clusterId);
      }
      return merged;
    });
    setDependencies(nextDeps);
    persistDraft(nextDeps);
  };

  const handleRemoveDep = (depId: string) => {
    setConfigError(null);
    const nextDeps = dependencies.filter((d) => d.id !== depId);
    setDependencies(nextDeps);
    persistDraft(nextDeps);
  };

  const handleClearDraft = () => {
    clearDependenciesDraft();
    setDependencies([]);
    setApplicationName('');
    setDraftId(createDependenciesDraftId());
    setSavedAt(null);
    setConfigError(null);
    setRedirectNotice(null);
  };

  const handleProvisionOnPaaS = (dep: AppDependencySelection) => {
    setConfigError(null);
    setRedirectNotice(null);

    const persistedDraftId = persistDraft(dependencies, applicationName);
    const def = getDependencyDefinition(dep.serviceType);

    const resolution = buildPaaSProvisioningUrl({
      applicationName: applicationName.trim() || 'unnamed-app',
      serviceType: dep.serviceType,
      environment: dep.environmentTier,
      clusterId: dep.clusterId,
      namespace: dep.namespace.trim() || 'default',
      draftApplicationId: persistedDraftId,
    });

    if (!resolution.ok) {
      setConfigError({
        serviceName: def.name,
        message: resolution.reason,
        missingKeys: resolution.missingConfigKeys,
      });
      return;
    }

    const redirectedAt = new Date().toISOString();
    const nextDeps = dependencies.map((item) =>
      item.id === dep.id ? { ...item, lastRedirectedAt: redirectedAt } : item
    );
    setDependencies(nextDeps);
    persistDraft(nextDeps);

    window.open(resolution.url, '_blank', 'noopener,noreferrer');
    setRedirectNotice(
      `Saved draft (${persistedDraftId}) and opened ${def.name} provisioning for ${dep.environmentTier} in a new browser tab. Provisioning status is tracked in the PaaS platform.`
    );
  };

  return (
    <Layout
      breadcrumbs={[{ label: 'CD (GitOps)', to: '/cd' }, { label: 'App Dependencies' }]}
      headerActions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              persistDraft();
              setRedirectNotice('Dependencies draft saved locally.');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] hover:bg-[#EDF2F7] text-xs font-medium text-[#0C3346] cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Draft</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/cd/applications')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0C3346] hover:bg-[#134760] text-xs font-semibold text-white cursor-pointer"
          >
            <span>Go to Applications</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      }
    >
      <div className="space-y-5 max-w-7xl mx-auto">
        <div className="rounded-lg border border-[#CBD5E1] bg-white p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Database className="w-4 h-4 text-[#0C3346]" />
              <h1 className="text-base font-bold text-[#0C3346]">
                Application Dependencies (Prerequisites)
              </h1>
              <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#EBF2F7] text-[#0C3346] text-[10px] font-semibold uppercase tracking-wide">
                Optional Pre-Deploy
              </span>
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold tabular-nums ${
                  dependencies.length > 0
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-[#F4F7FA] text-[#64748B] border border-[#CBD5E1]'
                }`}
              >
                {dependencies.length} selected
              </span>
            </div>
            <p className="text-xs text-[#64748B]">
              Pre-select and launch provisioning for managed databases, caches, streaming, and secrets in your external PaaS platform before creating or deploying GitOps applications.
            </p>
            {savedAt && (
              <div className="text-[11px] text-[#475569] pt-0.5">
                Draft <span className="font-mono font-medium">{draftId}</span> saved at{' '}
                {new Date(savedAt).toLocaleString()}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-2.5 shrink-0">
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#64748B] mb-1">
                Application Name (Context)
              </label>
              <input
                type="text"
                value={applicationName}
                onChange={(e) => {
                  const val = e.target.value;
                  setApplicationName(val);
                  persistDraft(dependencies, val);
                }}
                placeholder="e.g. orders-api"
                className="w-52 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1.5 text-xs font-mono text-[#0C3346] focus:outline-none focus:border-[#0C3346]"
              />
            </div>
            {dependencies.length > 0 && (
              <button
                type="button"
                onClick={handleClearDraft}
                className="px-3 py-1.5 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 text-xs font-medium text-[#475569] cursor-pointer"
              >
                Clear All
              </button>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-[#CBD5E1] bg-white p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-[#0C3346]">
              Target Environment Context
            </div>
            <span className="text-[11px] text-[#64748B]">
              Dependencies can be added or removed independently per environment
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {envOptions.map((env) => {
              const active = env.key === activeEnv.key;
              const count = dependencies.filter((d) => d.environmentKey === env.key).length;
              return (
                <button
                  key={env.key}
                  type="button"
                  onClick={() => {
                    setActiveEnvKey(env.key);
                    setConfigError(null);
                    setRedirectNotice(null);
                  }}
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-md border text-xs transition-colors cursor-pointer ${
                    active
                      ? 'border-[#0C3346] bg-[#EBF2F7] text-[#0C3346] font-semibold'
                      : 'border-[#CBD5E1] bg-[#F8FAFC] text-[#475569] hover:border-[#9EB5C9]'
                  }`}
                >
                  <span>{env.name}</span>
                  <span className="text-[10px] font-mono text-[#64748B]">({env.tier})</span>
                  {count > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-[#0C3346] text-white text-[10px] font-semibold tabular-nums">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 border-t border-[#E2E8F0]">
            <div>
              <label className="block text-[11px] font-medium text-[#0F2433] mb-1">
                Default Target Cluster ({activeEnv.name})
              </label>
              {gitops.clusters.length > 0 ? (
                <select
                  value={activeClusterId}
                  onChange={(e) =>
                    setClusterOverrideByEnv((prev) => ({
                      ...prev,
                      [activeEnv.key]: e.target.value,
                    }))
                  }
                  className="w-full rounded-md border border-[#CBD5E1] bg-[#F4F7FA] px-3 py-2 text-xs text-[#0C3346]"
                >
                  {gitops.clusters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.distribution})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={activeClusterId}
                  onChange={(e) =>
                    setClusterOverrideByEnv((prev) => ({
                      ...prev,
                      [activeEnv.key]: e.target.value,
                    }))
                  }
                  placeholder="Optional cluster ID (e.g. prod-cluster-01)"
                  className="w-full rounded-md border border-[#CBD5E1] bg-[#F4F7FA] px-3 py-2 text-xs font-mono text-[#0C3346]"
                />
              )}
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#0F2433] mb-1">
                Default Target Namespace ({activeEnv.name})
              </label>
              <input
                type="text"
                value={activeNamespace}
                onChange={(e) =>
                  setNamespaceOverrideByEnv((prev) => ({
                    ...prev,
                    [activeEnv.key]: e.target.value,
                  }))
                }
                placeholder="default"
                className="w-full rounded-md border border-[#CBD5E1] bg-[#F4F7FA] px-3 py-2 text-xs font-mono text-[#0C3346]"
              />
            </div>
          </div>
        </div>

        {configError && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold">{configError.message}</div>
              <p className="text-[11px] text-amber-800">
                Your draft has been saved, and no redirect was performed. Configure{' '}
                {configError.missingKeys.map((k, idx) => (
                  <React.Fragment key={k}>
                    <code className="px-1 py-0.5 rounded bg-amber-100 font-mono text-[10px]">
                      {k}
                    </code>
                    {idx < configError.missingKeys.length - 1 ? ' and ' : ''}
                  </React.Fragment>
                ))}{' '}
                to enable external PaaS redirection for {configError.serviceName}.
              </p>
            </div>
          </div>
        )}

        {redirectNotice && (
          <div className="rounded-lg border border-[#9EB5C9] bg-[#EBF2F7] px-4 py-3 text-xs text-[#0C3346] flex items-start gap-2.5">
            <ExternalLink className="w-4 h-4 text-[#0C3346] shrink-0 mt-0.5" />
            <span>{redirectNotice}</span>
          </div>
        )}

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-[#0C3346]">
              Managed Services Catalog — {activeEnv.name}
            </h2>
            <span className="text-[11px] text-[#64748B]">
              Click a service card to add or remove it for this environment
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {APP_DEPENDENCY_CATALOG.map((service) => {
              const isSelected = selectedTypesForActiveEnv.has(service.type);
              return (
                <button
                  key={service.type}
                  type="button"
                  onClick={() => handleToggleService(service.type)}
                  className={`rounded-lg border p-4 text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[#0C3346] bg-[#EBF2F7]/70 ring-1 ring-[#0C3346]'
                      : 'border-[#CBD5E1] bg-white hover:border-[#9EB5C9] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <ServiceLogo type={service.type} className="w-9 h-9 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#0C3346] truncate">
                          {service.name}
                        </div>
                        <div className="text-[11px] text-[#64748B] truncate mt-0.5">
                          {service.shortDescription}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border ${
                        isSelected
                          ? 'bg-[#0C3346] border-[#0C3346] text-white'
                          : 'bg-white border-[#CBD5E1] text-transparent'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-lg border border-[#CBD5E1] bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-[#CBD5E1] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-[#0C3346]">
              Configured Dependencies ({displayedDeps.length})
            </div>
            <div className="flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setShowAllEnvs(false)}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  !showAllEnvs ? 'bg-[#EBF2F7] text-[#0C3346] font-semibold' : 'text-[#64748B]'
                }`}
              >
                {activeEnv.name} ({activeEnvDeps.length})
              </button>
              <button
                type="button"
                onClick={() => setShowAllEnvs(true)}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  showAllEnvs ? 'bg-[#EBF2F7] text-[#0C3346] font-semibold' : 'text-[#64748B]'
                }`}
              >
                All Environments ({dependencies.length})
              </button>
            </div>
          </div>

          {displayedDeps.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[#64748B]">
              No services selected yet. Dependencies are optional — select cards above to prepare services on PaaS, or proceed straight to{' '}
              <button
                type="button"
                onClick={() => navigate('/cd/applications')}
                className="text-[#0C3346] font-semibold underline cursor-pointer"
              >
                Applications
              </button>
              .
            </div>
          ) : (
            <div className="divide-y divide-[#CBD5E1]">
              {displayedDeps.map((dep) => {
                const def = getDependencyDefinition(dep.serviceType);
                return (
                  <div
                    key={dep.id}
                    className="p-4 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                      <ServiceLogo type={dep.serviceType} className="w-8 h-8 shrink-0" />
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 flex-1 min-w-0 text-xs">
                        <div className="min-w-0">
                          <div className="text-[10px] uppercase tracking-wide text-[#64748B]">
                            Service
                          </div>
                          <div className="font-semibold text-[#0C3346] truncate mt-0.5">
                            {def.name}
                          </div>
                          {dep.lastRedirectedAt && (
                            <div className="text-[10px] text-[#475569] mt-0.5">
                              Opened in PaaS · {new Date(dep.lastRedirectedAt).toLocaleTimeString()}
                            </div>
                          )}
                        </div>

                        <div>
                          <label className="block text-[10px] uppercase tracking-wide text-[#64748B] mb-0.5">
                            Environment
                          </label>
                          <select
                            value={dep.environmentTier}
                            onChange={(e) =>
                              handleUpdateDep(dep.id, {
                                environmentTier: e.target.value as AppDependencyTargetEnv,
                              })
                            }
                            className="w-full rounded border border-[#CBD5E1] bg-[#F4F7FA] px-2 py-1 text-xs text-[#0C3346]"
                          >
                            {ENV_TIER_OPTIONS.map((tier) => (
                              <option key={tier} value={tier}>
                                {tier}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] uppercase tracking-wide text-[#64748B] mb-0.5">
                            Target Cluster
                          </label>
                          {gitops.clusters.length > 0 ? (
                            <select
                              value={dep.clusterId}
                              onChange={(e) =>
                                handleUpdateDep(dep.id, { clusterId: e.target.value })
                              }
                              className="w-full rounded border border-[#CBD5E1] bg-[#F4F7FA] px-2 py-1 text-xs text-[#0C3346]"
                            >
                              {gitops.clusters.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="text"
                              value={dep.clusterId}
                              onChange={(e) =>
                                handleUpdateDep(dep.id, {
                                  clusterId: e.target.value,
                                  clusterName: e.target.value,
                                })
                              }
                              placeholder="cluster-id"
                              className="w-full rounded border border-[#CBD5E1] bg-[#F4F7FA] px-2 py-1 text-xs font-mono text-[#0C3346]"
                            />
                          )}
                        </div>

                        <div>
                          <label className="block text-[10px] uppercase tracking-wide text-[#64748B] mb-0.5">
                            Target Namespace
                          </label>
                          <input
                            type="text"
                            value={dep.namespace}
                            onChange={(e) =>
                              handleUpdateDep(dep.id, { namespace: e.target.value })
                            }
                            placeholder="default"
                            className="w-full rounded border border-[#CBD5E1] bg-[#F4F7FA] px-2 py-1 text-xs font-mono text-[#0C3346]"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleProvisionOnPaaS(dep)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0C3346] hover:bg-[#134760] text-xs font-semibold text-white cursor-pointer"
                      >
                        <span>Provision on PaaS</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveDep(dep.id)}
                        title={`Remove ${def.name}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 text-xs text-[#475569] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span className="sm:hidden">Remove</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-md border border-[#CBD5E1] bg-[#F4F7FA] px-3.5 py-2.5 text-[11px] text-[#475569] flex items-start gap-2">
          <Info className="w-3.5 h-3.5 text-[#0C3346] shrink-0 mt-0.5" />
          <span>
            Clicking &ldquo;Provision on PaaS&rdquo; saves your selection as a draft and opens the external PaaS portal in a new tab with only non-sensitive context (application name, service type, environment, cluster ID, namespace, and draft ID). Service provisioning is managed in the PaaS platform and is not marked provisioned here.
          </span>
        </div>
      </div>
    </Layout>
  );
};

import {
  AppDependencyServiceType,
  AppDependencyTargetEnv,
  PaaSUrlResolution,
  getDependencyDefinition,
} from '../../types/appDependencies';

interface RuntimePaasConfig {
  paasBaseUrl?: string;
  paasServiceRoutes?: Partial<Record<AppDependencyServiceType, string>>;
}

declare global {
  interface Window {
    __APP_CONFIG__?: RuntimePaasConfig;
  }
}

const ENV_ROUTE_MAP: Record<AppDependencyServiceType, string | undefined> = {
  postgresql: import.meta.env.VITE_PAAS_ROUTE_POSTGRESQL,
  mysql: import.meta.env.VITE_PAAS_ROUTE_MYSQL,
  sqlserver: import.meta.env.VITE_PAAS_ROUTE_SQLSERVER,
  mongodb: import.meta.env.VITE_PAAS_ROUTE_MONGODB,
  redis: import.meta.env.VITE_PAAS_ROUTE_REDIS,
  kafka: import.meta.env.VITE_PAAS_ROUTE_KAFKA,
  vault: import.meta.env.VITE_PAAS_ROUTE_VAULT,
};

function parseJsonRoutes(): Partial<Record<AppDependencyServiceType, string>> {
  const raw = String(import.meta.env.VITE_PAAS_SERVICE_ROUTES || '').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Partial<Record<AppDependencyServiceType, string>>;
    }
  } catch {
    // Ignore malformed optional JSON override; explicit error is shown when route is missing.
  }
  return {};
}

export function getPaasBaseUrl(): string {
  const runtimeVal =
    typeof window !== 'undefined' ? window.__APP_CONFIG__?.paasBaseUrl : undefined;
  return String(runtimeVal || import.meta.env.VITE_PAAS_BASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
}

export function getPaasServiceRoute(serviceType: AppDependencyServiceType): string {
  const runtimeRoutes =
    typeof window !== 'undefined' ? window.__APP_CONFIG__?.paasServiceRoutes : undefined;
  const jsonRoutes = parseJsonRoutes();
  const route =
    runtimeRoutes?.[serviceType] ||
    ENV_ROUTE_MAP[serviceType] ||
    jsonRoutes[serviceType] ||
    '';
  return String(route).trim();
}

export interface PaaSRedirectContext {
  applicationName: string;
  serviceType: AppDependencyServiceType;
  environment: AppDependencyTargetEnv;
  clusterId: string;
  namespace: string;
  draftApplicationId: string;
}

export function buildPaaSProvisioningUrl(context: PaaSRedirectContext): PaaSUrlResolution {
  const def = getDependencyDefinition(context.serviceType);
  const baseUrl = getPaasBaseUrl();
  const route = getPaasServiceRoute(context.serviceType);
  const missingConfigKeys: string[] = [];

  if (!baseUrl) {
    missingConfigKeys.push('VITE_PAAS_BASE_URL');
  }
  if (!route) {
    missingConfigKeys.push(def.routeEnvKey);
  }

  if (missingConfigKeys.length > 0) {
    return {
      ok: false,
      reason: `PaaS provisioning URL is not configured for ${def.name}.`,
      missingConfigKeys,
    };
  }

  let parsedBase: URL;
  try {
    parsedBase = new URL(baseUrl);
  } catch {
    return {
      ok: false,
      reason: `Configured VITE_PAAS_BASE_URL ("${baseUrl}") is not a valid URL.`,
      missingConfigKeys: ['VITE_PAAS_BASE_URL'],
    };
  }

  if (parsedBase.protocol !== 'https:' && parsedBase.protocol !== 'http:') {
    return {
      ok: false,
      reason: 'VITE_PAAS_BASE_URL must use http:// or https:// protocol.',
      missingConfigKeys: ['VITE_PAAS_BASE_URL'],
    };
  }

  if (/^\/\//.test(route) || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(route)) {
    return {
      ok: false,
      reason: `Configured route ${def.routeEnvKey} must be a relative path starting with "/".`,
      missingConfigKeys: [def.routeEnvKey],
    };
  }

  const normalizedRoute = route.startsWith('/') ? route : `/${route}`;
  let finalUrl: URL;
  try {
    finalUrl = new URL(
      `${parsedBase.origin}${parsedBase.pathname.replace(/\/+$/, '')}${normalizedRoute}`
    );
  } catch {
    return {
      ok: false,
      reason: `Could not construct a valid provisioning URL for ${def.name}.`,
      missingConfigKeys: ['VITE_PAAS_BASE_URL', def.routeEnvKey],
    };
  }

  // Strictly non-sensitive context parameters only (never tokens, credentials, or secrets).
  const safeParams: Record<string, string> = {
    applicationName: context.applicationName.trim(),
    serviceType: context.serviceType,
    environment: context.environment,
    clusterId: context.clusterId.trim(),
    namespace: context.namespace.trim(),
    draftApplicationId: context.draftApplicationId.trim(),
  };

  Object.entries(safeParams).forEach(([key, value]) => {
    if (value) {
      finalUrl.searchParams.set(key, value);
    }
  });

  return {
    ok: true,
    url: finalUrl.toString(),
  };
}

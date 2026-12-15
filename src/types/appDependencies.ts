export type AppDependencyServiceType =
  | 'postgresql'
  | 'mysql'
  | 'sqlserver'
  | 'mongodb'
  | 'redis'
  | 'kafka'
  | 'vault';

export type AppDependencyTargetEnv = 'Dev' | 'Staging' | 'Production';

export interface AppDependencyServiceDefinition {
  type: AppDependencyServiceType;
  name: string;
  shortDescription: string;
  category: string;
  routeEnvKey: string;
}

export interface AppDependencySelection {
  id: string;
  serviceType: AppDependencyServiceType;
  environmentKey: string;
  environmentName: string;
  environmentTier: AppDependencyTargetEnv;
  clusterId: string;
  clusterName: string;
  namespace: string;
  addedAt: string;
  /** Records only that the user clicked "Provision on PaaS" (never indicates provisioning success). */
  lastRedirectedAt?: string;
}

export interface DependenciesDraftRecord {
  draftId: string;
  savedAt: string;
  applicationName: string;
  dependencies: AppDependencySelection[];
}

export interface PaaSProvisioningUrlResult {
  ok: true;
  url: string;
}

export interface PaaSProvisioningUrlError {
  ok: false;
  reason: string;
  missingConfigKeys: string[];
}

export type PaaSUrlResolution = PaaSProvisioningUrlResult | PaaSProvisioningUrlError;

export const APP_DEPENDENCY_CATALOG: AppDependencyServiceDefinition[] = [
  {
    type: 'postgresql',
    name: 'PostgreSQL',
    shortDescription: 'Relational Database',
    category: 'Database',
    routeEnvKey: 'VITE_PAAS_ROUTE_POSTGRESQL',
  },
  {
    type: 'mysql',
    name: 'MySQL',
    shortDescription: 'Relational Database',
    category: 'Database',
    routeEnvKey: 'VITE_PAAS_ROUTE_MYSQL',
  },
  {
    type: 'sqlserver',
    name: 'Microsoft SQL Server',
    shortDescription: 'Relational Database',
    category: 'Database',
    routeEnvKey: 'VITE_PAAS_ROUTE_SQLSERVER',
  },
  {
    type: 'mongodb',
    name: 'MongoDB',
    shortDescription: 'Document Database',
    category: 'Database',
    routeEnvKey: 'VITE_PAAS_ROUTE_MONGODB',
  },
  {
    type: 'redis',
    name: 'Redis',
    shortDescription: 'In-memory Data Store',
    category: 'Cache',
    routeEnvKey: 'VITE_PAAS_ROUTE_REDIS',
  },
  {
    type: 'kafka',
    name: 'Apache Kafka',
    shortDescription: 'Event Streaming',
    category: 'Messaging',
    routeEnvKey: 'VITE_PAAS_ROUTE_KAFKA',
  },
  {
    type: 'vault',
    name: 'HashiCorp Vault',
    shortDescription: 'Secrets Management',
    category: 'Security',
    routeEnvKey: 'VITE_PAAS_ROUTE_VAULT',
  },
];

export function getDependencyDefinition(
  serviceType: AppDependencyServiceType
): AppDependencyServiceDefinition {
  return (
    APP_DEPENDENCY_CATALOG.find((item) => item.type === serviceType) ||
    APP_DEPENDENCY_CATALOG[0]
  );
}

export function mapEnvironmentToTier(
  envType?: string,
  envName?: string
): AppDependencyTargetEnv {
  const combined = `${envType || ''} ${envName || ''}`.toLowerCase();
  if (combined.includes('prod') && !combined.includes('pre-prod') && !combined.includes('preprod')) {
    return 'Production';
  }
  if (
    combined.includes('stag') ||
    combined.includes('pre-prod') ||
    combined.includes('preprod') ||
    combined.includes('uat') ||
    combined.includes('qa')
  ) {
    return 'Staging';
  }
  return 'Dev';
}

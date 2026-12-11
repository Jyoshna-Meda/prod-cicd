import { ApplicationType, InfraProvider, PipelineStage, PipelineStep, StageTemplate } from '../types/cicd';
import {
  createDefaultInfrastructureStages,
  createEmptyStage,
  createStepFromCatalog,
} from './stepCatalog';
import { createId, slugifyIdentifier } from '../utils/formatters';

export interface TemplateResolutionContext {
  appName: string;
  branchName: string;
  buildNumber?: string | number;
  environment?: string;
}

function buildConfiguredStep(
  stepType: Parameters<typeof createStepFromCatalog>[0],
  customName: string,
  configPatch: Record<string, unknown> = {},
  envVariables: Array<{ key: string; value: string; isSecret?: boolean }> = []
): PipelineStep {
  const base = createStepFromCatalog(stepType, customName);
  return {
    ...base,
    config: {
      ...base.config,
      ...configPatch,
    },
    envVariables: envVariables.map((v) => ({ ...v })),
  };
}

/**
 * Deep-clones all stages and steps inside a StageTemplate folder with fresh IDs
 * so importing into a branch produces a completely independent editable copy.
 */
export function cloneStagesForImport(template: StageTemplate): PipelineStage[] {
  const stageGroupMap = new Map<string, string>();

  return (template.stages || []).map((origStage) => {
    const stageCopy: PipelineStage = JSON.parse(JSON.stringify(origStage));
    const stepGroupMap = new Map<string, string>();

    let nextParallelGroupId: string | undefined;
    if (stageCopy.parallelGroupId) {
      const existing = stageGroupMap.get(stageCopy.parallelGroupId);
      if (existing) {
        nextParallelGroupId = existing;
      } else {
        nextParallelGroupId = createId('pstage');
        stageGroupMap.set(stageCopy.parallelGroupId, nextParallelGroupId);
      }
    }

    const clonedSteps: PipelineStep[] = (stageCopy.steps || []).map((origStep) => {
      const stepCopy: PipelineStep = JSON.parse(JSON.stringify(origStep));
      let nextStepGroupId: string | undefined;
      if (stepCopy.parallelGroupId) {
        const existing = stepGroupMap.get(stepCopy.parallelGroupId);
        if (existing) {
          nextStepGroupId = existing;
        } else {
          nextStepGroupId = createId('pstep');
          stepGroupMap.set(stepCopy.parallelGroupId, nextStepGroupId);
        }
      }
      return {
        ...stepCopy,
        id: createId('step'),
        parallelGroupId: nextStepGroupId,
      };
    });

    const { templateRef: _unusedRef, ...restStage } = stageCopy;

    return {
      ...restStage,
      id: createId('stage'),
      parallelGroupId: nextParallelGroupId,
      steps: clonedSteps,
    };
  });
}

/**
 * Used when auto-onboarding new branches via Multibranch default templates.
 */
export function instantiateStagesFromTemplateFolder(
  template: StageTemplate,
  _ctx?: TemplateResolutionContext
): PipelineStage[] {
  return cloneStagesForImport(template);
}

export function createEmptyStageTemplate(params: {
  name: string;
  description?: string;
  applicationType?: ApplicationType;
  infraProvider?: InfraProvider;
  stages?: PipelineStage[];
}): StageTemplate {
  const nowIso = new Date().toISOString();
  const cleanName = params.name.trim() || 'Untitled Stage Template';
  return {
    id: createId('stpl'),
    name: cleanName,
    identifier: slugifyIdentifier(cleanName),
    description: params.description?.trim() || '',
    ...(params.applicationType ? { applicationType: params.applicationType } : {}),
    ...(params.applicationType === 'Infrastructure' && params.infraProvider
      ? { infraProvider: params.infraProvider }
      : {}),
    stages: params.stages ? JSON.parse(JSON.stringify(params.stages)) : [],
    isBuiltIn: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

const SECRET_CREDENTIAL_CONFIG_KEYS = new Set([
  'credentialsRef',
  'uploadCredentialsRef',
  'repoCredentialsRef',
  'awsCredentialsId',
  'awsConnectorRef',
  'awsSecretRef',
  'teamsCredentialId',
  'gitCredentialsRef',
  'password',
  'token',
  'secret',
  'apiToken',
  'apiKey',
  'accessKeyId',
  'secretAccessKey',
  'webhookUrl',
  'registryCredentials',
]);

const LITERAL_SECRET_VALUE_PATTERNS: RegExp[] = [
  /ghp_[A-Za-z0-9]{10,}/,
  /github_pat_[A-Za-z0-9_]{10,}/,
  /AKIA[0-9A-Z]{16}/,
  /-----BEGIN [A-Z ]+ PRIVATE KEY-----/,
];

function containsLiteralSecret(val: unknown): boolean {
  if (typeof val !== 'string') return false;
  return LITERAL_SECRET_VALUE_PATTERNS.some((re) => re.test(val));
}

function sanitizeEnvVariablesForTemplate(
  envVariables: Array<{ key: string; value: string; isSecret?: boolean }>
): Array<{ key: string; value: string; isSecret?: boolean }> {
  return envVariables.map((v) => {
    const val = String(v?.value ?? '');
    if (v?.isSecret || containsLiteralSecret(val)) {
      const isPureRef = /^\$\{[A-Za-z0-9_.]+\}$/.test(val.trim());
      return {
        key: String(v?.key || ''),
        value: isPureRef ? val.trim() : '',
        isSecret: Boolean(v?.isSecret),
      };
    }
    return {
      key: String(v?.key || ''),
      value: val,
      ...(v?.isSecret !== undefined ? { isSecret: Boolean(v.isSecret) } : {}),
    };
  });
}

function sanitizeStepConfigForTemplate(
  rawConfig: Record<string, unknown> | undefined
): Record<string, unknown> {
  const cfg = JSON.parse(JSON.stringify(rawConfig || {})) as Record<string, any>;
  for (const key of Object.keys(cfg)) {
    if (SECRET_CREDENTIAL_CONFIG_KEYS.has(key)) {
      delete cfg[key];
      continue;
    }
    if (containsLiteralSecret(cfg[key])) {
      cfg[key] = '';
    }
  }
  if (cfg.customContainer && typeof cfg.customContainer === 'object') {
    const { registryCredentials: _scrubbedRegCred, ...safeCustomContainer } = cfg.customContainer;
    cfg.customContainer = safeCustomContainer;
  }
  if (Array.isArray(cfg.runtimeVars)) {
    cfg.runtimeVars = cfg.runtimeVars.map((rv: any) => {
      if (!rv || typeof rv !== 'object') return rv;
      if (rv.isSecret || containsLiteralSecret(rv.value)) {
        const { credentialRef: _scrubbedRef, ...rest } = rv;
        return { ...rest, value: '' };
      }
      return rv;
    });
  }
  return cfg;
}

export function sanitizeStageForTemplate(stage: PipelineStage): PipelineStage {
  const cloned: PipelineStage = JSON.parse(JSON.stringify(stage));
  delete cloned.templateRef;
  const clonedAny = cloned as Record<string, any>;
  if (clonedAny.customContainer && typeof clonedAny.customContainer === 'object') {
    const { registryCredentials: _scrubbedStageRegCred, ...safeStageCustomContainer } =
      clonedAny.customContainer as Record<string, any>;
    clonedAny.customContainer = safeStageCustomContainer;
  }
  if (Array.isArray(cloned.envVariables)) {
    cloned.envVariables = sanitizeEnvVariablesForTemplate(cloned.envVariables);
  }
  cloned.steps = (cloned.steps || []).map((step) => ({
    ...step,
    config: sanitizeStepConfigForTemplate(step.config as Record<string, unknown>),
    ...(Array.isArray(step.envVariables)
      ? { envVariables: sanitizeEnvVariablesForTemplate(step.envVariables) }
      : {}),
  }));
  return cloned;
}

export function sanitizeStagesForTemplate(stages: PipelineStage[]): PipelineStage[] {
  return (stages || []).map((st) => sanitizeStageForTemplate(st));
}

export function createStageTemplateFromStage(
  stage: PipelineStage,
  meta: {
    name: string;
    description: string;
    applicationType?: ApplicationType;
    infraProvider?: InfraProvider;
  }
): StageTemplate {
  const sanitized = sanitizeStageForTemplate(stage);
  const clonedStage: PipelineStage = {
    ...sanitized,
    id: createId('stage'),
    parallelGroupId: undefined,
    steps: (sanitized.steps || []).map((s) => ({
      ...s,
      id: createId('step'),
    })),
  };

  return createEmptyStageTemplate({
    name: meta.name,
    description: meta.description || stage.description || `Stage template created from ${stage.name}.`,
    applicationType: meta.applicationType,
    infraProvider: meta.infraProvider,
    stages: [clonedStage],
  });
}

export function getTemplateTotalSteps(template: StageTemplate): number {
  return (template.stages || []).reduce((acc, s) => acc + (s.steps?.length || 0), 0);
}

const seedJavaBuildStage: PipelineStage = {
  ...createEmptyStage('Build', 'Build', 'build', 'Compile Java source code and run unit tests with Maven.'),
  id: 'stpl_java_stage_build',
  steps: [
    {
      ...buildConfiguredStep(
        'MavenBuild',
        'Maven Build',
        {
          mavenGoals: ['clean', 'package'],
          skipTests: true,
          pomPath: 'pom.xml',
          jdkVersion: '21',
        },
        [{ key: 'MAVEN_OPTS', value: '-Xmx1024m' }]
      ),
      id: 'stpl_java_step_mvn_build',
    },
    {
      ...buildConfiguredStep('MavenBuild', 'Maven Test', {
        mavenGoals: ['test'],
        skipTests: false,
        pomPath: 'pom.xml',
        jdkVersion: '21',
      }),
      id: 'stpl_java_step_mvn_test',
    },
  ],
};

const seedJavaSecurityStage: PipelineStage = {
  ...createEmptyStage('Security', 'Security', 'security', 'Run SonarQube analysis and Trivy filesystem vulnerability scan.'),
  id: 'stpl_java_stage_security',
  steps: [
    {
      ...buildConfiguredStep('SonarQubeScan', 'SonarQube Scan', {
        connectorRef: 'sonarqube_prod',
        projectKey: 'java-microservice',
        projectName: 'Java Microservice',
        scannerConfig: 'maven',
        sourceDirectory: 'src',
      }),
      id: 'stpl_java_step_sonar',
    },
    {
      ...buildConfiguredStep('TrivyFSScan', 'Trivy Filesystem Scan', {
        scanType: 'fs',
        target: '.',
        reportName: 'trivy-fs-report.html',
      }),
      id: 'stpl_java_step_trivy_fs',
    },
  ],
};

const seedJavaArtifactStage: PipelineStage = {
  ...createEmptyStage(
    'ArtifactManagement',
    'Artifact Management',
    'artifact_management',
    'Publish Maven JAR/WAR artifacts to Sonatype Nexus.'
  ),
  id: 'stpl_java_stage_artifact',
  steps: [
    {
      ...buildConfiguredStep('MavenDeployNexus', 'Nexus Maven Publish', {
        connectorRef: 'nexus_releases',
        nexusRepo: 'maven-releases',
        nexusRepoUrl: '',
        mavenGoals: ['clean', 'deploy'],
      }),
      id: 'stpl_java_step_nexus',
    },
  ],
};

const seedJavaContainerStage: PipelineStage = {
  ...createEmptyStage(
    'Containerization',
    'Containerization',
    'containerization',
    'Build, tag, and push the microservice Docker container image.'
  ),
  id: 'stpl_java_stage_container',
  steps: [
    {
      ...buildConfiguredStep('DockerBuildAndTag', 'Docker Build & Tag', {
        dockerfilePath: 'Dockerfile',
        buildContext: '.',
        imageName: 'java-microservice',
        imageTag: '1.0.0',
      }),
      id: 'stpl_java_step_docker_build',
    },
    {
      ...buildConfiguredStep('DockerPush', 'Docker Push', {
        dockerfilePath: 'Dockerfile',
        buildContext: '.',
        imageName: 'java-microservice',
        imageTag: '1.0.0',
      }),
      id: 'stpl_java_step_docker_push',
    },
  ],
};

const seedJavaDeployStage: PipelineStage = {
  ...createEmptyStage(
    'Deployment',
    'Deployment',
    'deployment',
    'Deploy microservice manifests to Kubernetes cluster.'
  ),
  id: 'stpl_java_stage_deploy',
  steps: [
    {
      ...buildConfiguredStep('KubernetesDeploy', 'Kubernetes Deployment', {
        cluster: 'eks-prod-01',
        namespace: 'microservices',
        manifestPath: 'k8s/deployment.yaml',
        deploymentName: 'java-microservice',
        replicas: 3,
      }),
      id: 'stpl_java_step_k8s',
    },
  ],
};

const seedPythonBuildStage: PipelineStage = {
  ...createEmptyStage('Build', 'Build', 'build', 'Install Python dependencies and execute pytest suite.'),
  id: 'stpl_py_stage_build',
  steps: [
    {
      ...buildConfiguredStep('PythonDependencyInstall', 'Install Python Dependencies', {
        dependencyManager: 'pip',
        manifestFile: 'requirements.txt',
        buildCommand: '',
      }),
      id: 'stpl_py_step_deps',
    },
    {
      ...buildConfiguredStep('PythonUnitTests', 'Python Unit Tests', {
        testDirectory: 'tests',
        testCommand: '',
      }),
      id: 'stpl_py_step_test',
    },
  ],
};

const seedPythonSecurityStage: PipelineStage = {
  ...createEmptyStage('Security', 'Security', 'security', 'Static analysis and dependency vulnerability scan.'),
  id: 'stpl_py_stage_security',
  steps: [
    {
      ...buildConfiguredStep('SonarQubeScan', 'SonarQube Scan', {
        connectorRef: 'sonarqube_prod',
        projectKey: 'python-application',
        projectName: 'Python Application',
        scannerConfig: 'sonar-scanner',
        sourceDirectory: '.',
      }),
      id: 'stpl_py_step_sonar',
    },
    {
      ...buildConfiguredStep('TrivyFSScan', 'Trivy Filesystem Scan', {
        scanType: 'fs',
        target: '.',
        reportName: 'trivy-fs-python.html',
      }),
      id: 'stpl_py_step_trivy',
    },
  ],
};

const seedPythonDeployStage: PipelineStage = {
  ...createEmptyStage('Deployment', 'Deployment', 'deployment', 'Deploy Python service workload to Kubernetes.'),
  id: 'stpl_py_stage_deploy',
  steps: [
    {
      ...buildConfiguredStep('KubernetesDeploy', 'Kubernetes Deployment', {
        cluster: 'eks-staging-01',
        namespace: 'python-apps',
        manifestPath: 'k8s/deployment.yaml',
        deploymentName: 'python-app',
        replicas: 2,
      }),
      id: 'stpl_py_step_k8s',
    },
  ],
};

const seedDockerContainerStage: PipelineStage = {
  ...createEmptyStage(
    'Containerization',
    'Containerization',
    'containerization',
    'Build and push hardened Docker container image.'
  ),
  id: 'stpl_docker_stage_container',
  steps: [
    {
      ...buildConfiguredStep('DockerBuildAndTag', 'Docker Build & Tag', {
        dockerfilePath: 'Dockerfile',
        buildContext: '.',
        imageName: 'service-container',
        imageTag: 'latest',
      }),
      id: 'stpl_docker_step_build',
    },
    {
      ...buildConfiguredStep('DockerPush', 'Docker Push', {
        dockerfilePath: 'Dockerfile',
        buildContext: '.',
        imageName: 'service-container',
        imageTag: 'latest',
      }),
      id: 'stpl_docker_step_push',
    },
  ],
};

const seedDockerSecurityStage: PipelineStage = {
  ...createEmptyStage('Security', 'Security', 'security', 'Scan container image layers for CVEs with Trivy.'),
  id: 'stpl_docker_stage_security',
  steps: [
    {
      ...buildConfiguredStep('TrivyImageScan', 'Trivy Image Scan', {
        scanType: 'image',
        target: 'service-container:latest',
        reportName: 'trivy-image-report.html',
      }),
      id: 'stpl_docker_step_trivy',
    },
  ],
};

const seedNow = new Date(Date.now() - 86_400_000 * 2).toISOString();

export const INITIAL_STAGE_TEMPLATES: StageTemplate[] = [
  {
    id: 'stpl_java_microservice',
    name: 'Java Microservice',
    identifier: 'java_microservice',
    description:
      'Standard multi-stage template folder for Java Maven microservices covering build, security scans, Nexus publishing, Docker containerization, and Kubernetes deployment.',
    applicationType: 'WebApplication',
    stages: [
      seedJavaBuildStage,
      seedJavaSecurityStage,
      seedJavaArtifactStage,
      seedJavaContainerStage,
      seedJavaDeployStage,
    ],
    isBuiltIn: true,
    createdAt: seedNow,
    updatedAt: seedNow,
  },
  {
    id: 'stpl_python_application',
    name: 'Python Application',
    identifier: 'python_application',
    description:
      'Reusable template folder for Python services with dependency installation, pytest unit tests, SonarQube & Trivy checks, and Kubernetes rollout.',
    applicationType: 'WebApplication',
    stages: [seedPythonBuildStage, seedPythonSecurityStage, seedPythonDeployStage],
    isBuiltIn: true,
    createdAt: seedNow,
    updatedAt: seedNow,
  },
  {
    id: 'stpl_docker_pipeline',
    name: 'Docker Pipeline',
    identifier: 'docker_pipeline',
    description:
      'Lightweight container build, registry push, and Trivy image vulnerability scanning stages.',
    applicationType: 'WebApplication',
    stages: [seedDockerContainerStage, seedDockerSecurityStage],
    isBuiltIn: true,
    createdAt: seedNow,
    updatedAt: seedNow,
  },
  {
    id: 'stpl_terraform_aws_infra',
    name: 'Terraform AWS Infra',
    identifier: 'terraform_aws_infra',
    description:
      'End-to-end Terraform IaC pipeline folder covering Git checkout, terraform fmt, init & validate, IaC security scan, plan, manual approval, and apply.',
    applicationType: 'Infrastructure',
    infraProvider: 'Terraform',
    stages: createDefaultInfrastructureStages('Terraform'),
    isBuiltIn: true,
    createdAt: seedNow,
    updatedAt: seedNow,
  },
  {
    id: 'stpl_terraform_pr_plan',
    name: 'Terraform PR Validation & Plan',
    identifier: 'terraform_pr_validation_plan',
    description:
      'Non-destructive Terraform template folder for feature & PR branches: Git checkout, format check, init & validate, IaC security scan, and execution plan.',
    applicationType: 'Infrastructure',
    infraProvider: 'Terraform',
    stages: createDefaultInfrastructureStages('Terraform').slice(0, 5),
    isBuiltIn: true,
    createdAt: seedNow,
    updatedAt: seedNow,
  },
  {
    id: 'stpl_cloudformation_stack',
    name: 'AWS CloudFormation Stack',
    identifier: 'aws_cloudformation_stack',
    description:
      'Complete AWS CloudFormation IaC template folder covering Git checkout, template validation & cfn-lint, S3 packaging, security audit, change set preview, approval, and stack deploy.',
    applicationType: 'Infrastructure',
    infraProvider: 'CloudFormation',
    stages: createDefaultInfrastructureStages('CloudFormation'),
    isBuiltIn: true,
    createdAt: seedNow,
    updatedAt: seedNow,
  },
];


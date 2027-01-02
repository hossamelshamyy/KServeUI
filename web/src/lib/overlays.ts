// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import type { JsonObject } from './schemaPath'
import { schemaProperties } from './schemaPath'

export type Widget =
  | 'reference'
  | 'reference-array'
  | 'epp'
  | 'accelerator'
  | 'json'
  | 'textarea'
  | 'topology'
  | 'placement'

export interface VisibleWhen {
  path: string
  exists?: boolean
  equals?: unknown
  notEquals?: unknown
}

export interface FieldOverlay {
  label?: string
  help?: string
  widget?: Widget
  /** Reference registry id for widget "reference". */
  reference?: string
  /** Query parameter -> sibling field path for dependent reference fields. */
  referenceParams?: Record<string, string>
  /** Curated starter key for widget "json". */
  boilerplate?: string
  /** Curated descriptions for enum/reference option values. */
  optionDescriptions?: Record<string, string>
  /** Root path the widget writes to (accelerator picker, topology, placement). */
  targetPath?: string
  placeholder?: string
  hidden?: boolean
  visibleWhen?: VisibleWhen
}

export interface SectionOverlay {
  id: string
  title: string
  description?: string
  fields: string[]
  advanced?: boolean
  visibleWhen?: VisibleWhen
}

export function visibleWhenMatches(condition: VisibleWhen | undefined, root: unknown): boolean {
  if (!condition) {
    return true
  }
  const path = condition.path.split('.')
  let current: unknown = root
  for (const segment of path) {
    if (typeof current !== 'object' || current === null) {
      current = undefined
      break
    }
    current = (current as Record<string, unknown>)[segment]
  }
  const exists = current !== undefined && current !== null
  if (condition.exists !== undefined && exists !== condition.exists) {
    return false
  }
  if ('equals' in condition && JSON.stringify(current) !== JSON.stringify(condition.equals)) {
    return false
  }
  if ('notEquals' in condition && JSON.stringify(current) === JSON.stringify(condition.notEquals)) {
    return false
  }
  return true
}

export interface StepOverlay {
  id: string
  title: string
  sections: string[]
}

export interface Overlay {
  kind: string
  /** When true, only fields listed in sections are shown in the form. */
  hideUnlisted?: boolean
  /** Show the two Prometheus metrics annotation switches in the metadata section. */
  metricsAnnotations?: boolean
  sections: SectionOverlay[]
  steps?: StepOverlay[]
  fields: Record<string, FieldOverlay>
}

const basicSection = (namespaced: boolean): SectionOverlay => ({
  id: 'basic',
  title: 'Basics',
  fields: namespaced ? ['metadata.name', 'metadata.namespace'] : ['metadata.name'],
})

const inferenceService: Overlay = {
  kind: 'InferenceService',
  metricsAnnotations: true,
  sections: [
    { ...basicSection(true), fields: [...basicSection(true).fields, 'metadata.labels'] },
    {
      id: 'model',
      title: 'Model',
      description: 'What to serve and where the model comes from.',
      fields: [
        'spec.predictor.model.modelFormat.name',
        'spec.predictor.model.modelFormat.version',
        'spec.predictor.model.storageUri',
        'spec.predictor.model.runtime',
        'spec.predictor.model.runtimeVersion',
        'spec.predictor.storageContainerName',
      ],
    },
    {
      id: 'resources',
      title: 'Resources',
      description: 'Compute and accelerators for the predictor.',
      fields: ['spec.predictor.model.resources', 'spec.predictor.serviceAccountName'],
    },
    {
      id: 'placement',
      title: 'Placement and hardware',
      description: 'Where the predictor pods can run and which nodes they tolerate.',
      fields: ['spec.predictor.nodeSelector'],
    },
    {
      id: 'scaling',
      title: 'Autoscaling',
      fields: [
        'spec.predictor.minReplicas',
        'spec.predictor.maxReplicas',
        'spec.predictor.scaleMetric',
        'spec.predictor.scaleTarget',
      ],
    },
    {
      id: 'advanced',
      title: 'Advanced',
      advanced: true,
      fields: [
        'spec.predictor.canaryTrafficPercent',
        'spec.predictor.model.env',
        'spec.predictor.model.args',
        'spec.predictor.model.command',
      ],
    },
  ],
  steps: [
    { id: 'basics', title: 'Basics', sections: ['basic'] },
    { id: 'model', title: 'Model', sections: ['model'] },
    { id: 'resources', title: 'Resources', sections: ['resources', 'placement', 'scaling'] },
    { id: 'advanced', title: 'Advanced', sections: ['advanced'] },
  ],
  fields: {
    'metadata.name': { label: 'Name', help: 'Name of the InferenceService.' },
    'metadata.namespace': { label: 'Namespace' },
    'metadata.labels': { label: 'Labels' },
    'spec.predictor.model.modelFormat.name': {
      label: 'Model format',
      widget: 'reference',
      reference: 'modelFormats',
      help: 'Formats supported by the ServingRuntimes installed in the cluster.',
    },
    'spec.predictor.model.modelFormat.version': {
      label: 'Model format version',
      placeholder: '1',
      help: 'Optional version of the model format, for example 1.',
    },
    'spec.predictor.model.storageUri': {
      label: 'Model storage URI',
      placeholder: 'hf://meta-llama/Llama-3.1-8B-Instruct or s3://bucket/model',
      help: 'Where the model is stored. Hugging Face, S3, GCS, Azure, PVC and OCI URIs are supported by KServe storage containers.',
    },
    'spec.predictor.model.runtime': {
      label: 'Serving runtime',
      widget: 'reference',
      reference: 'servingRuntimes',
      help: 'Leave empty to let KServe pick a runtime for the model format.',
    },
    'spec.predictor.model.runtimeVersion': {
      label: 'Serving runtime version',
      placeholder: 'v0.21.0',
    },
    'spec.predictor.storageContainerName': {
      label: 'Storage container',
      widget: 'reference',
      reference: 'storageContainers',
      help: 'Optional explicit ClusterStorageContainer for downloading the model.',
    },
    'spec.predictor.model.resources': {
      label: 'Accelerators and compute',
      widget: 'accelerator',
      targetPath: 'spec.predictor.model.resources',
      help: 'Limits and requests for the predictor container, including GPUs.',
    },
    'spec.predictor.serviceAccountName': {
      label: 'Service account',
      widget: 'reference',
      reference: 'serviceAccounts',
    },
    'spec.predictor.minReplicas': {
      label: 'Minimum replicas',
      help: '0 enables scale-to-zero where supported.',
    },
    'spec.predictor.maxReplicas': { label: 'Maximum replicas' },
    'spec.predictor.scaleMetric': {
      label: 'Scale metric',
      placeholder: 'concurrency or rps',
      optionDescriptions: {
        cpu: 'Scale on CPU utilization.',
        memory: 'Scale on memory utilization.',
        concurrency: 'Scale on concurrent requests.',
        rps: 'Scale on requests per second.',
      },
    },
    'spec.predictor.scaleTarget': { label: 'Scale target' },
    'spec.predictor.canaryTrafficPercent': {
      label: 'Canary traffic percent',
      help: 'Percentage of traffic sent to the latest revision during a rollout.',
    },
    'spec.predictor.model.env': {
      label: 'Environment variables (JSON array)',
      widget: 'json',
      help: 'A JSON array of Kubernetes EnvVar objects.',
    },
    'spec.predictor.model.args': { label: 'Container arguments' },
    'spec.predictor.model.command': { label: 'Container command' },
    'spec.predictor.nodeSelector': {
      label: 'Placement and hardware',
      widget: 'placement',
      targetPath: 'spec.predictor',
      help: 'Choose a node or GPU model, node labels, and tolerations from the cluster. Existing scheduling fields are preserved.',
    },
    'spec.predictor.tolerations': { hidden: true },
  },
}

const llmWorkloadFields = [
  'spec.prefill',
  'spec.replicas',
  'spec.parallelism.tensor',
  'spec.parallelism.pipeline',
  'spec.parallelism.data',
  'spec.scaling.minReplicas',
  'spec.scaling.maxReplicas',
]

const llmFields: Record<string, FieldOverlay> = {
  'spec.baseRefs': {
    label: 'Base configurations',
    help: 'LLMInferenceServiceConfig objects merged into this service (for example a vLLM template).',
  },
  'spec.baseRefs[].name': {
    label: 'Configuration',
    widget: 'reference',
    reference: 'llmInferenceServiceConfigs',
  },
  'spec.model.uri': {
    label: 'Model URI',
    placeholder: 'hf://meta-llama/Llama-3.1-8B-Instruct',
    help: 'Required. Location of the model weights.',
  },
  'spec.model.name': {
    label: 'Served model name',
    help: 'Name exposed by the OpenAI-compatible endpoint. Defaults to the service name.',
  },
  'spec.storageInitializer.enabled': { label: 'Run storage initializer' },
  'spec.replicas': { label: 'Replicas' },
  'spec.prefill': {
    label: 'Workload topology',
    widget: 'topology',
    targetPath: 'spec.prefill',
    help: 'Single-node serves prefill and decode in one workload. Prefill/Decode disaggregated adds a separate prefill workload; changing this on an existing service requires recreating KServe-managed workloads.',
  },
  'spec.prefill.replicas': {
    label: 'Prefill replicas',
    help: 'Optional; KServe defaults it when empty. Replicas for the separate prefill workload.',
    visibleWhen: { path: 'spec.prefill', exists: true },
  },
  'spec.prefill.template': {
    label: 'Prefill pod template',
    widget: 'json',
    boilerplate: 'prefillPodTemplate',
    placeholder: '{}',
    help: 'Pod spec for the prefill workload (containers with image and resources, volumes, env). The bundled KServe prefill preset uses a CUDA image; set a CPU-compatible template on clusters without GPUs.',
    visibleWhen: { path: 'spec.prefill', exists: true },
  },
  'spec.prefill.worker': {
    label: 'Prefill worker pod template',
    widget: 'json',
    boilerplate: 'prefillWorkerPods',
    placeholder: '{}',
    help: 'Optional multi-node prefill worker pod template.',
    visibleWhen: { path: 'spec.prefill', exists: true },
  },
  'spec.prefill.scaling.minReplicas': {
    label: 'Prefill minimum replicas',
    help: 'Autoscaling floor for the prefill workload.',
    visibleWhen: { path: 'spec.prefill', exists: true },
  },
  'spec.prefill.scaling.maxReplicas': {
    label: 'Prefill maximum replicas',
    help: 'Autoscaling ceiling for the prefill workload.',
    visibleWhen: { path: 'spec.prefill', exists: true },
  },
  'spec.parallelism.tensor': { label: 'Tensor parallelism' },
  'spec.parallelism.pipeline': { label: 'Pipeline parallelism' },
  'spec.parallelism.data': { label: 'Data parallelism' },
  'spec.scaling.minReplicas': { label: 'Minimum replicas' },
  'spec.scaling.maxReplicas': { label: 'Maximum replicas' },
  'spec.router.gateway.refs': {
    label: 'Gateways',
    help: 'Gateways the router attaches routes to.',
  },
  'spec.router.gateway.refs[].name': {
    label: 'Gateway',
    widget: 'reference',
    reference: 'gateways',
    referenceParams: { namespace: 'namespace' },
    help: 'Gateway the router attaches routes to. Use the gateway namespace field to look in another namespace.',
  },
  'spec.router.gateway.refs[].namespace': {
    label: 'Gateway namespace',
    widget: 'reference',
    reference: 'namespaces',
    placeholder: 'Service namespace',
    help: 'Namespace of the referenced Gateway. Leave empty to use the service namespace.',
  },
  'spec.router.gateway.refs[].sectionName': {
    label: 'Gateway section',
    widget: 'reference',
    reference: 'gatewaySections',
    referenceParams: { gateway: 'name', gatewayNamespace: 'namespace' },
    placeholder: 'Optional listener section',
    help: 'Listener section inside the selected Gateway. Select the Gateway first to list its sections.',
  },
  'spec.router.route.http.refs': {
    label: 'HTTPRoutes',
    help: 'Existing HTTPRoutes the service should use instead of creating one.',
  },
  'spec.router.route.http.refs[].name': {
    label: 'HTTPRoute',
    widget: 'reference',
    reference: 'httpRoutes',
  },
  'spec.router.scheduler.pool.ref.name': {
    label: 'InferencePool',
    widget: 'reference',
    reference: 'inferencePools',
    help: 'Use an existing InferencePool for the scheduler.',
  },
  'spec.router.scheduler.config.ref.name': {
    label: 'Scheduler ConfigMap',
    widget: 'reference',
    reference: 'configMaps',
    help: 'ConfigMap holding the endpoint picker configuration.',
  },
  'spec.router.scheduler.config.ref.key': {
    label: 'Scheduler ConfigMap key',
    widget: 'reference',
    reference: 'configMapKeys',
    referenceParams: { configMap: 'name' },
    help: 'Data key inside the selected ConfigMap that holds the endpoint picker configuration.',
  },
  'spec.router.scheduler.config.inline': {
    label: 'Endpoint Picker (EPP) configuration',
    widget: 'epp',
    help: 'Inline EndpointPickerConfig read by EPP at startup. Leave empty to use the referenced ConfigMap or the KServe default.',
  },
  'spec.router.scheduler.replicas': { label: 'Scheduler replicas' },
  'spec.template': {
    label: 'Pod template (JSON object)',
    widget: 'json',
    boilerplate: 'podTemplate',
  },
  'spec.template.nodeSelector': {
    label: 'Main workload placement',
    widget: 'placement',
    targetPath: 'spec.template',
    help: 'Where the main (single-node or decode) workload can run: node, GPU model, node labels and tolerations.',
  },
  'spec.prefill.template.nodeSelector': {
    label: 'Prefill workload placement',
    widget: 'placement',
    targetPath: 'spec.prefill.template',
    help: 'Where the separate prefill workload can run in Prefill/Decode disaggregated mode.',
    visibleWhen: { path: 'spec.prefill', exists: true },
  },
  'spec.worker': {
    label: 'Worker pods (JSON object)',
    widget: 'json',
    boilerplate: 'workerPods',
  },
  'spec.router.route.http.spec': {
    label: 'HTTPRoute spec (JSON object)',
    widget: 'json',
    boilerplate: 'httpRouteSpec',
  },
  'spec.router.scheduler.pool.spec': {
    label: 'InferencePool spec (JSON object)',
    widget: 'json',
    boilerplate: 'inferencePoolSpec',
  },
}

const llmInferenceService: Overlay = {
  kind: 'LLMInferenceService',
  hideUnlisted: true,
  sections: [
    basicSection(true),
    {
      id: 'config',
      title: 'Configuration',
      description: 'Base configurations merged into this service.',
      fields: ['spec.baseRefs'],
    },
    {
      id: 'model',
      title: 'Model',
      fields: ['spec.model.uri', 'spec.model.name', 'spec.storageInitializer.enabled'],
    },
    {
      id: 'workload',
      title: 'Workload',
      description: 'Topology, replicas and parallelism.',
      fields: llmWorkloadFields,
    },
    {
      id: 'prefill',
      title: 'Prefill',
      description:
        'Settings for the separate prefill workload in Prefill/Decode disaggregated mode.',
      fields: [
        'spec.prefill.replicas',
        'spec.prefill.template',
        'spec.prefill.worker',
        'spec.prefill.scaling.minReplicas',
        'spec.prefill.scaling.maxReplicas',
      ],
      visibleWhen: { path: 'spec.prefill', exists: true },
    },
    {
      id: 'placement',
      title: 'Placement and hardware',
      description:
        'Node, GPU model, node labels and tolerations for the main and prefill workloads.',
      fields: ['spec.template.nodeSelector', 'spec.prefill.template.nodeSelector'],
    },
    {
      id: 'routing',
      title: 'Routing',
      description: 'Gateways, routes and the inference scheduler.',
      fields: [
        'spec.router.gateway.refs',
        'spec.router.route.http.refs',
        'spec.router.scheduler.pool.ref.name',
        'spec.router.scheduler.config.ref.name',
        'spec.router.scheduler.config.ref.key',
        'spec.router.scheduler.config.inline',
        'spec.router.scheduler.replicas',
      ],
    },
    {
      id: 'advanced',
      title: 'Advanced',
      advanced: true,
      fields: [
        'spec.template',
        'spec.worker',
        'spec.router.route.http.spec',
        'spec.router.scheduler.pool.spec',
      ],
    },
  ],
  steps: [
    { id: 'basics', title: 'Basics', sections: ['basic'] },
    { id: 'config', title: 'Configuration', sections: ['config'] },
    { id: 'model', title: 'Model', sections: ['model'] },
    { id: 'workload', title: 'Workload', sections: ['workload', 'prefill', 'placement'] },
    { id: 'routing', title: 'Routing', sections: ['routing'] },
    { id: 'advanced', title: 'Advanced', sections: ['advanced'] },
  ],
  fields: llmFields,
}

const inferenceGraph: Overlay = {
  kind: 'InferenceGraph',
  hideUnlisted: true,
  sections: [
    basicSection(true),
    {
      id: 'graph',
      title: 'Graph',
      description:
        'Nodes of the graph, keyed by node name. See the schema help in the YAML tab for a full example.',
      fields: [
        'spec.nodes',
        'spec.minReplicas',
        'spec.maxReplicas',
        'spec.serviceAccountName',
        'spec.timeout',
      ],
    },
  ],
  fields: {
    'spec.nodes': {
      label: 'Nodes (JSON object)',
      widget: 'json',
      help: 'Map of node name to router definition, for example {"root":{"routerType":"Sequence","steps":[{"serviceName":"my-isvc"}]}}.',
      placeholder:
        '{\n  "root": {\n    "routerType": "Sequence",\n    "steps": [{ "serviceName": "my-isvc" }]\n  }\n}',
    },
    'spec.minReplicas': { label: 'Minimum replicas' },
    'spec.maxReplicas': { label: 'Maximum replicas' },
    'spec.serviceAccountName': {
      label: 'Service account',
      widget: 'reference',
      reference: 'serviceAccounts',
    },
    'spec.timeout': { label: 'Timeout (seconds)' },
  },
}

const trainedModel: Overlay = {
  kind: 'TrainedModel',
  hideUnlisted: true,
  sections: [
    basicSection(true),
    {
      id: 'model',
      title: 'Trained model',
      fields: [
        'spec.inferenceService',
        'spec.model.framework',
        'spec.model.memory',
        'spec.model.storageUri',
      ],
    },
  ],
  fields: {
    'spec.inferenceService': {
      label: 'InferenceService',
      widget: 'reference',
      reference: 'inferenceServices',
      help: 'The InferenceService this model metadata belongs to.',
    },
    'spec.model.framework': {
      label: 'Framework',
      placeholder: 'sklearn, tensorflow, pytorch, xgboost, ...',
    },
    'spec.model.memory': { label: 'Memory', placeholder: '1Gi' },
    'spec.model.storageUri': { label: 'Storage URI', placeholder: 's3://bucket/model' },
  },
}

const runtimeFields: Record<string, FieldOverlay> = {
  'spec.supportedModelFormats': {
    label: 'Supported model formats',
    help: 'Model formats this runtime can serve. Used to suggest model formats in InferenceService forms.',
  },
  'spec.supportedModelFormats[].name': { label: 'Format name', placeholder: 'sklearn' },
  'spec.supportedModelFormats[].version': { label: 'Format version' },
  'spec.supportedModelFormats[].autoSelect': { label: 'Auto select' },
  'spec.supportedModelFormats[].priority': { label: 'Priority' },
  'spec.containers': {
    label: 'Containers',
    help: 'At least one container is required. The main one is usually named kserve-container.',
  },
  'spec.containers[].name': { label: 'Container name', placeholder: 'kserve-container' },
  'spec.containers[].image': { label: 'Image', placeholder: 'kserve/sklearnserver:v0.21.0' },
  'spec.containers[].args': { label: 'Arguments' },
  'spec.containers[].command': { label: 'Command' },
  'spec.containers[].resources': { label: 'Resources (JSON object)', widget: 'json' },
  'spec.disabled': { label: 'Disabled' },
  'spec.multiModel': { label: 'Multi-model' },
  'spec.protocolVersions': { label: 'Protocol versions', placeholder: 'v1, v2, grpc-v2' },
  'spec.replicas': { label: 'Replicas' },
}

const servingRuntimeSections = (namespaced: boolean): SectionOverlay[] => [
  basicSection(namespaced),
  {
    id: 'runtime',
    title: 'Runtime',
    fields: [
      'spec.supportedModelFormats',
      'spec.containers',
      'spec.disabled',
      'spec.multiModel',
      'spec.protocolVersions',
      'spec.replicas',
    ],
  },
]

const servingRuntime: Overlay = {
  kind: 'ServingRuntime',
  hideUnlisted: true,
  sections: servingRuntimeSections(true),
  fields: runtimeFields,
}

const clusterServingRuntime: Overlay = {
  kind: 'ClusterServingRuntime',
  hideUnlisted: true,
  sections: servingRuntimeSections(false),
  fields: runtimeFields,
}

const clusterStorageContainer: Overlay = {
  kind: 'ClusterStorageContainer',
  hideUnlisted: true,
  sections: [
    basicSection(false),
    {
      id: 'storage',
      title: 'Storage container',
      fields: [
        'spec.supportedUriFormats',
        'spec.workloadType',
        'spec.supportsMultiModelDownload',
        'spec.container',
      ],
    },
  ],
  fields: {
    'spec.supportedUriFormats': {
      label: 'Supported URI formats',
      help: 'URI prefixes or regular expressions this storage initializer handles, for example s3://.',
    },
    'spec.supportedUriFormats[].prefix': { label: 'Prefix', placeholder: 's3://' },
    'spec.supportedUriFormats[].regex': { label: 'Regular expression' },
    'spec.workloadType': { label: 'Workload type' },
    'spec.supportsMultiModelDownload': { label: 'Supports multi-model download' },
    'spec.container': { label: 'Container' },
    'spec.container.name': { label: 'Container name', placeholder: 'storage-initializer' },
    'spec.container.image': { label: 'Image', placeholder: 'kserve/storage-initializer:v0.21.0' },
    'spec.container.args': { label: 'Arguments' },
    'spec.container.command': { label: 'Command' },
  },
}

const llmInferenceServiceConfig: Overlay = {
  kind: 'LLMInferenceServiceConfig',
  hideUnlisted: true,
  sections: [
    basicSection(true),
    { id: 'config', title: 'Configuration', fields: ['spec.baseRefs'] },
    {
      id: 'model',
      title: 'Model',
      fields: ['spec.model.uri', 'spec.model.name', 'spec.storageInitializer.enabled'],
    },
    { id: 'workload', title: 'Workload', fields: llmWorkloadFields },
    {
      id: 'prefill',
      title: 'Prefill',
      description:
        'Settings for the separate prefill workload in Prefill/Decode disaggregated mode.',
      fields: [
        'spec.prefill.replicas',
        'spec.prefill.template',
        'spec.prefill.worker',
        'spec.prefill.scaling.minReplicas',
        'spec.prefill.scaling.maxReplicas',
      ],
      visibleWhen: { path: 'spec.prefill', exists: true },
    },
    {
      id: 'placement',
      title: 'Placement and hardware',
      description:
        'Node, GPU model, node labels and tolerations for the main and prefill workloads.',
      fields: ['spec.template.nodeSelector', 'spec.prefill.template.nodeSelector'],
    },
    {
      id: 'routing',
      title: 'Routing',
      description: 'Gateways, routes and the inference scheduler.',
      fields: [
        'spec.router.gateway.refs',
        'spec.router.route.http.refs',
        'spec.router.scheduler.pool.ref.name',
        'spec.router.scheduler.config.ref.name',
        'spec.router.scheduler.config.ref.key',
        'spec.router.scheduler.config.inline',
        'spec.router.scheduler.replicas',
      ],
    },
    {
      id: 'advanced',
      title: 'Advanced',
      advanced: true,
      fields: [
        'spec.template',
        'spec.worker',
        'spec.router.route.http.spec',
        'spec.router.scheduler.pool.spec',
      ],
    },
  ],
  fields: llmFields,
}

const localModelSections = (namespaced: boolean): SectionOverlay[] => [
  basicSection(namespaced),
  {
    id: 'model',
    title: 'Local model cache',
    fields: [
      'spec.sourceModelUri',
      'spec.modelSize',
      'spec.nodeGroups',
      'spec.serviceAccountName',
      'spec.storage',
    ],
  },
]

const localModelFields: Record<string, FieldOverlay> = {
  'spec.sourceModelUri': { label: 'Source model URI', placeholder: 's3://bucket/model' },
  'spec.modelSize': {
    label: 'Model size',
    placeholder: '10Gi',
    help: 'Estimated size of the model, for example 10Gi.',
  },
  'spec.nodeGroups': {
    label: 'Node groups',
    widget: 'reference-array',
    reference: 'localModelNodeGroups',
    help: 'LocalModelNodeGroups that cache the model. Select existing groups or type names to add.',
  },
  'spec.serviceAccountName': {
    label: 'Service account',
    widget: 'reference',
    reference: 'serviceAccounts',
  },
  'spec.storage': {
    label: 'Storage',
    widget: 'json',
    help: 'Optional storage credentials reference: a secret key and its parameters (for example key: s3, parameters: {bucket: ...}).',
  },
}

const kernelCacheNodeGroup: Overlay = {
  kind: 'KernelCacheNodeGroup',
  hideUnlisted: true,
  sections: [
    basicSection(false),
    {
      id: 'placement',
      title: 'Node selection',
      description:
        'Nodes selected by this group run the KernelCache agent and can prepare cache artifacts.',
      fields: ['spec.nodeSelector'],
    },
  ],
  fields: {
    'spec.nodeSelector': {
      label: 'Node selector',
      widget: 'placement',
      targetPath: 'spec',
      help: 'Choose a node or add node labels that identify the nodes in this group. Tolerations are written to spec.tolerations.',
    },
    'spec.tolerations': { hidden: true },
  },
}

const kernelCacheCapture: Overlay = {
  kind: 'KernelCacheCapture',
  hideUnlisted: true,
  sections: [
    basicSection(true),
    {
      id: 'source',
      title: 'Capture source',
      description:
        'The InferenceService workload whose runtime-generated GPU kernel cache is captured.',
      fields: ['spec.sourceRef.kind', 'spec.sourceRef.name', 'spec.targetImage'],
    },
    {
      id: 'paths',
      title: 'Cache paths and signing',
      fields: ['spec.cachePaths', 'spec.signing.profileRef.name'],
    },
  ],
  fields: {
    'spec.sourceRef.kind': {
      label: 'Source kind',
      help: 'KernelCacheCapture currently supports InferenceService workloads only.',
      optionDescriptions: {
        InferenceService: 'Capture kernels from an InferenceService predictor pod.',
      },
    },
    'spec.sourceRef.name': {
      label: 'Source InferenceService',
      widget: 'reference',
      reference: 'inferenceServices',
      help: 'InferenceService running the vLLM workload that produces the kernel cache.',
    },
    'spec.targetImage': {
      label: 'Target OCI image',
      placeholder: 'registry.example.com/team/vllm-kernels:capture',
      help: 'Optional registry/repository to push the captured OCI artifact to. Leave empty for automatic target generation when configured.',
    },
    'spec.cachePaths': {
      label: 'Cache paths',
      widget: 'json',
      boilerplate: 'kernelCachePaths',
      help: 'List of container paths and OCI paths to capture from the runtime container.',
    },
    'spec.signing.profileRef.name': {
      label: 'Signing profile',
      placeholder: 'Optional signing profile name',
      help: 'Optional signing profile used when the capture artifact is pushed.',
    },
  },
}

const kernelCache: Overlay = {
  kind: 'KernelCache',
  hideUnlisted: true,
  sections: [
    basicSection(true),
    {
      id: 'artifact',
      title: 'OCI artifact',
      description:
        'The immutable OCI artifact holding the captured GPU kernel cache and its compatibility identity.',
      fields: ['spec.artifact', 'spec.mountType'],
    },
    {
      id: 'target',
      title: 'Target node group',
      fields: ['spec.nodeGroupRef.name'],
    },
  ],
  fields: {
    'spec.artifact': {
      label: 'Artifact (JSON object)',
      widget: 'json',
      help: 'Required: imageReference (immutable digest reference), cachePaths and identity.footprints. spec.artifact is immutable after creation.',
    },
    'spec.mountType': {
      label: 'Mount type',
      help: 'How the cached artifact is materialized on nodes. Currently only OCI is supported.',
      optionDescriptions: {
        oci: 'Materialize the artifact as an OCI image volume with an init container.',
      },
    },
    'spec.nodeGroupRef.name': {
      label: 'Node group',
      widget: 'reference',
      reference: 'kernelCacheNodeGroups',
      help: 'KernelCacheNodeGroup whose nodes prepare and serve this artifact.',
    },
  },
}

const kernelCacheNode: Overlay = {
  kind: 'KernelCacheNode',
  hideUnlisted: true,
  sections: [basicSection(false)],
  fields: {},
}

const localModelCache: Overlay = {
  kind: 'LocalModelCache',
  hideUnlisted: true,
  sections: localModelSections(false),
  steps: [
    { id: 'basics', title: 'Basics', sections: ['basic'] },
    { id: 'model', title: 'Model and nodes', sections: ['model'] },
  ],
  fields: localModelFields,
}

const localModelNamespaceCache: Overlay = {
  kind: 'LocalModelNamespaceCache',
  hideUnlisted: true,
  sections: localModelSections(true),
  steps: [
    { id: 'basics', title: 'Basics', sections: ['basic'] },
    { id: 'model', title: 'Model and nodes', sections: ['model'] },
  ],
  fields: localModelFields,
}

const localModelNodeGroup: Overlay = {
  kind: 'LocalModelNodeGroup',
  hideUnlisted: true,
  sections: [
    basicSection(false),
    {
      id: 'storage',
      title: 'Storage',
      fields: ['spec.storageLimit', 'spec.persistentVolumeClaimSpec', 'spec.persistentVolumeSpec'],
    },
  ],
  fields: {
    'spec.storageLimit': { label: 'Storage limit', placeholder: '100Gi' },
    'spec.persistentVolumeClaimSpec': {
      label: 'PersistentVolumeClaim spec (JSON object)',
      widget: 'json',
      help: 'PVC template created for each LocalModelCache on every node in this group.',
      boilerplate: 'localModelPersistentVolumeClaimSpec',
    },
    'spec.persistentVolumeSpec': {
      label: 'PersistentVolume spec (JSON object)',
      widget: 'json',
      help: 'Local PersistentVolume template. Set nodeAffinity to the nodes that host the model directory.',
      boilerplate: 'localModelPersistentVolumeSpec',
    },
  },
}

const localModelNode: Overlay = {
  kind: 'LocalModelNode',
  hideUnlisted: true,
  sections: [
    basicSection(false),
    { id: 'models', title: 'Local models', fields: ['spec.localModels'] },
  ],
  fields: {
    'spec.localModels': {
      label: 'Local models (JSON object)',
      widget: 'json',
      help: 'Map of model name to local model information managed by the model cache controller.',
    },
  },
}

export const reusableEppOverlay: Overlay = {
  kind: 'LLMInferenceServiceConfig',
  hideUnlisted: true,
  sections: [
    basicSection(true),
    {
      id: 'epp',
      title: 'Reusable Endpoint Picker configuration',
      description:
        'This bounded LLMInferenceServiceConfig stores only an inline EndpointPickerConfig. Reference it from one or more LLMInferenceServices in spec.baseRefs.',
      fields: ['spec.router.scheduler.config.inline'],
    },
  ],
  fields: {
    'spec.router.scheduler.config.inline': {
      label: 'Endpoint Picker (EPP) configuration',
      widget: 'epp',
      help: 'Reusable inline EndpointPickerConfig consumed by EPP when an LLMInferenceService references this configuration through spec.baseRefs.',
    },
  },
}

export const overlays: Record<string, Overlay> = {
  InferenceService: inferenceService,
  LLMInferenceService: llmInferenceService,
  InferenceGraph: inferenceGraph,
  TrainedModel: trainedModel,
  ServingRuntime: servingRuntime,
  ClusterServingRuntime: clusterServingRuntime,
  ClusterStorageContainer: clusterStorageContainer,
  LLMInferenceServiceConfig: llmInferenceServiceConfig,
  LocalModelCache: localModelCache,
  LocalModelNamespaceCache: localModelNamespaceCache,
  LocalModelNodeGroup: localModelNodeGroup,
  LocalModelNode: localModelNode,
  KernelCache: kernelCache,
  KernelCacheCapture: kernelCacheCapture,
  KernelCacheNodeGroup: kernelCacheNodeGroup,
  KernelCacheNode: kernelCacheNode,
}

export function overlayFor(kind: string | undefined): Overlay | undefined {
  return kind ? overlays[kind] : undefined
}

/**
 * Fallback overlay for a kind without a curated overlay: one section with
 * every scalar top-level spec field, objects and arrays as JSON editors.
 */
export function defaultOverlay(schema: JsonObject, kind: string): Overlay {
  const specSchema = schemaProperties(schema).spec
  const fields = Object.keys(schemaProperties(specSchema)).map((name) => `spec.${name}`)
  return {
    kind,
    sections: [{ id: 'spec', title: 'Spec', fields }],
    fields: {},
  }
}

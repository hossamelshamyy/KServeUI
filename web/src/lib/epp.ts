// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

/**
 * Helpers for llm-d EndpointPickerConfig (EPP) inline configuration.
 *
 * The shapes mirror the llm-d v0.10 EndpointPickerConfig reference
 * (apiVersion llm-d.ai/v1alpha1, kind EndpointPickerConfig). Unknown fields
 * are always preserved by the editing helpers in this module.
 */

export type EppPluginRole = 'producer' | 'filter' | 'scorer' | 'picker' | 'other'

export interface EppCatalogEntry {
  type: string
  group: string
  role: EppPluginRole
  /** Guidance only: verify parameters against the EPP version you run. */
  description: string
}

export interface EppPlugin {
  name?: string
  type: string
  parameters?: Record<string, unknown>
  weight?: number
  [key: string]: unknown
}

export type EppProfilePlugin = EppPluginReference | string

export interface EppPluginReference {
  pluginRef: string
  weight?: number
  [key: string]: unknown
}

export interface EppSchedulingProfile {
  name: string
  plugins?: EppProfilePlugin[]
  [key: string]: unknown
}

export interface EppConfig {
  apiVersion?: string
  kind?: string
  plugins?: EppPlugin[]
  schedulingProfiles?: EppSchedulingProfile[]
  featureGates?: unknown
  requestHandler?: Record<string, unknown>
  flowControl?: Record<string, unknown>
  dataLayer?: Record<string, unknown>
  [key: string]: unknown
}

export interface EppValidationIssue {
  path: string
  message: string
  severity: 'error' | 'warning'
}

export interface EppFlowStep {
  id: string
  title: string
  detail: string
  items: string[]
  enabled: boolean
}

export interface EppSummary {
  headline: string
  summary: string
  steps: EppFlowStep[]
}

export const REUSABLE_EPP_LABEL = 'kserve-ui/reusable-epp'
export const EPP_API_VERSION = 'llm-d.ai/v1alpha1'
export const EPP_KIND = 'EndpointPickerConfig'

/** Curated list of common EPP plugins. Descriptions are guidance, not a schema. */
export const EPP_PLUGIN_CATALOG: EppCatalogEntry[] = [
  {
    type: 'approx-prefix-cache-producer',
    group: 'Request handling',
    role: 'producer',
    description:
      'Guidance: estimates approximate prefix-cache matches per endpoint from observed requests.',
  },
  {
    type: 'inflight-load-producer',
    group: 'Request handling',
    role: 'producer',
    description:
      'Guidance: tracks in-flight request and token load for each endpoint for downstream scorers.',
  },
  {
    type: 'precise-prefix-cache-producer',
    group: 'Request handling',
    role: 'producer',
    description:
      'Guidance: consumes KV-cache events to produce precise prefix matches (advanced setups).',
  },
  {
    type: 'predicted-latency-producer',
    group: 'Request handling',
    role: 'producer',
    description:
      'Guidance: predicts request latency so latency-aware admitters and scorers can use it.',
  },
  {
    type: 'latency-slo-admitter',
    group: 'Request handling',
    role: 'other',
    description: 'Guidance: admits or rejects requests early against a predicted-latency SLO.',
  },
  {
    type: 'openai-parser',
    group: 'Protocol',
    role: 'other',
    description: 'Guidance: built-in OpenAI-compatible request parser (e.g. /v1/chat/completions).',
  },
  {
    type: 'anthropic-parser',
    group: 'Protocol',
    role: 'other',
    description: 'Guidance: built-in Anthropic-compatible request parser (e.g. /v1/messages).',
  },
  {
    type: 'vllmhttp-parser',
    group: 'Protocol',
    role: 'other',
    description: 'Guidance: built-in vLLM HTTP request parser.',
  },
  {
    type: 'prefix-cache-affinity-filter',
    group: 'Scheduling',
    role: 'filter',
    description:
      'Guidance: filters out endpoints unlikely to benefit from their prefix cache compared to the best match.',
  },
  {
    type: 'prefill-filter',
    group: 'Scheduling',
    role: 'filter',
    description: 'Guidance: keeps prefill-role endpoints for prefill/decode disaggregation.',
  },
  {
    type: 'decode-filter',
    group: 'Scheduling',
    role: 'filter',
    description: 'Guidance: keeps decode-role endpoints for prefill/decode disaggregation.',
  },
  {
    type: 'label-selector-filter',
    group: 'Scheduling',
    role: 'filter',
    description: 'Guidance: keeps endpoints whose labels match a configured selector.',
  },
  {
    type: 'token-load-scorer',
    group: 'Scheduling',
    role: 'scorer',
    description: 'Guidance: scores endpoints by token load (lower load scores higher).',
  },
  {
    type: 'queue-depth-scorer',
    group: 'Scheduling',
    role: 'scorer',
    description: 'Guidance: scores endpoints by pending request queue depth.',
  },
  {
    type: 'kv-cache-utilization-scorer',
    group: 'Scheduling',
    role: 'scorer',
    description: 'Guidance: favors endpoints with lower KV-cache utilization.',
  },
  {
    type: 'lora-affinity-scorer',
    group: 'Scheduling',
    role: 'scorer',
    description:
      'Guidance: favors endpoints that host the requested LoRA adapter; the scheduler may inject it for LoRA models.',
  },
  {
    type: 'least-request-scorer',
    group: 'Scheduling',
    role: 'scorer',
    description: 'Guidance: favors endpoints with the fewest active requests.',
  },
  {
    type: 'load-aware-scorer',
    group: 'Scheduling',
    role: 'scorer',
    description: 'Guidance: composite load-based score for endpoint selection.',
  },
  {
    type: 'active-request-scorer',
    group: 'Scheduling',
    role: 'scorer',
    description: 'Guidance: scores endpoints by active request count (used in KServe PD defaults).',
  },
  {
    type: 'prefix-cache-scorer',
    group: 'Scheduling',
    role: 'scorer',
    description: 'Guidance: scores endpoints by prefix-cache match length or ratio.',
  },
  {
    type: 'max-score-picker',
    group: 'Scheduling',
    role: 'picker',
    description: 'Guidance: picks the endpoint with the highest weighted score.',
  },
  {
    type: 'random-picker',
    group: 'Scheduling',
    role: 'picker',
    description:
      'Guidance: picks a random candidate endpoint, useful for testing or uniform spread.',
  },
  {
    type: 'always-disagg-pd-decider',
    group: 'Scheduling',
    role: 'other',
    description: 'Guidance: always chooses disaggregated prefill/decode handling.',
  },
  {
    type: 'disagg-profile-handler',
    group: 'Scheduling',
    role: 'other',
    description:
      'Guidance: sends prefill and decode phases to their respective scheduling profiles.',
  },
  {
    type: 'utilization-detector',
    group: 'Flow control',
    role: 'other',
    description: 'Guidance: saturation detector based on endpoint utilization metrics.',
  },
  {
    type: 'fcfs-ordering-policy',
    group: 'Flow control',
    role: 'other',
    description: 'Guidance: first-come first-served ordering of queued requests within a band.',
  },
  {
    type: 'global-strict-fairness-policy',
    group: 'Flow control',
    role: 'other',
    description: 'Guidance: strict global fairness across flows within a priority band.',
  },
  {
    type: 'round-robin-fairness-policy',
    group: 'Flow control',
    role: 'other',
    description: 'Guidance: round-robin fairness across flows.',
  },
  {
    type: 'metrics-data-source',
    group: 'Data layer',
    role: 'other',
    description: 'Guidance: default metrics data source (injected by default unless disabled).',
  },
  {
    type: 'core-metrics-extractor',
    group: 'Data layer',
    role: 'other',
    description: 'Guidance: default extractor for core endpoint metrics.',
  },
]

export interface EppPreset {
  key: 'kserve-default' | 'kserve-pd' | 'prefix-cache' | 'flow-control' | 'empty'
  label: string
  description: string
  create: () => EppConfig
}

const baseConfig = (): EppConfig => ({
  apiVersion: EPP_API_VERSION,
  kind: EPP_KIND,
  plugins: [],
  schedulingProfiles: [],
})

const kserveDefault = (): EppConfig => ({
  apiVersion: EPP_API_VERSION,
  kind: EPP_KIND,
  plugins: [
    { type: 'approx-prefix-cache-producer' },
    { type: 'inflight-load-producer' },
    { type: 'prefix-cache-affinity-filter' },
    { type: 'token-load-scorer' },
  ],
  schedulingProfiles: [
    {
      name: 'default',
      plugins: [{ pluginRef: 'prefix-cache-affinity-filter' }, { pluginRef: 'token-load-scorer' }],
    },
  ],
})

const kservePd = (): EppConfig => ({
  apiVersion: EPP_API_VERSION,
  kind: EPP_KIND,
  plugins: [
    { type: 'always-disagg-pd-decider' },
    {
      type: 'disagg-profile-handler',
      parameters: {
        deciders: {
          prefill: 'always-disagg-pd-decider',
        },
      },
    },
    { type: 'prefill-filter' },
    { type: 'decode-filter' },
    { type: 'approx-prefix-cache-producer' },
    { type: 'inflight-load-producer' },
    { type: 'prefix-cache-affinity-filter' },
    { type: 'token-load-scorer' },
    { type: 'active-request-scorer' },
    { type: 'max-score-picker' },
  ],
  schedulingProfiles: [
    {
      name: 'prefill',
      plugins: [
        { pluginRef: 'prefill-filter' },
        { pluginRef: 'prefix-cache-affinity-filter' },
        { pluginRef: 'token-load-scorer' },
        { pluginRef: 'max-score-picker' },
      ],
    },
    {
      name: 'decode',
      plugins: [
        { pluginRef: 'decode-filter' },
        { pluginRef: 'active-request-scorer' },
        { pluginRef: 'max-score-picker' },
      ],
    },
  ],
})

const prefixCache = (): EppConfig => ({
  apiVersion: EPP_API_VERSION,
  kind: EPP_KIND,
  plugins: [
    { type: 'approx-prefix-cache-producer' },
    { type: 'inflight-load-producer' },
    { type: 'prefix-cache-affinity-filter' },
    { type: 'token-load-scorer' },
    { type: 'kv-cache-utilization-scorer' },
    { type: 'max-score-picker' },
  ],
  schedulingProfiles: [
    {
      name: 'default',
      plugins: [
        { pluginRef: 'prefix-cache-affinity-filter' },
        { pluginRef: 'token-load-scorer', weight: 1 },
        { pluginRef: 'kv-cache-utilization-scorer', weight: 1 },
        { pluginRef: 'max-score-picker' },
      ],
    },
  ],
})

const flowControl = (): EppConfig => ({
  apiVersion: EPP_API_VERSION,
  kind: EPP_KIND,
  featureGates: {
    flowControl: true,
  },
  plugins: [
    { type: 'round-robin-fairness-policy' },
    { type: 'fcfs-ordering-policy' },
    { type: 'global-strict-fairness-policy' },
    { type: 'utilization-detector' },
    { type: 'approx-prefix-cache-producer' },
    { type: 'inflight-load-producer' },
    { type: 'prefix-cache-affinity-filter' },
    { type: 'token-load-scorer' },
    { type: 'max-score-picker' },
  ],
  flowControl: {
    maxBytes: 0,
    maxRequests: 0,
    defaultRequestTTL: '60s',
    enableEviction: false,
    saturationDetector: {
      pluginRef: 'utilization-detector',
    },
    defaultPriorityBand: {
      maxBytes: '1Gi',
      maxRequests: 0,
      orderingPolicyRef: 'fcfs-ordering-policy',
      fairnessPolicyRef: 'global-strict-fairness-policy',
    },
    priorityBands: [
      {
        priority: 100,
        maxBytes: '5Gi',
        maxRequests: 500,
        fairnessPolicyRef: 'round-robin-fairness-policy',
      },
    ],
  },
  schedulingProfiles: [
    {
      name: 'default',
      plugins: [
        { pluginRef: 'prefix-cache-affinity-filter' },
        { pluginRef: 'token-load-scorer' },
        { pluginRef: 'max-score-picker' },
      ],
    },
  ],
})

export const EPP_PRESETS: EppPreset[] = [
  {
    key: 'kserve-default',
    label: 'KServe default',
    description:
      'The single-profile default shipped with KServe: prefix-cache affinity filtering and token-load scoring.',
    create: kserveDefault,
  },
  {
    key: 'kserve-pd',
    label: 'KServe prefill/decode',
    description:
      'Prefill/decode disaggregation with separate prefill and decode scheduling profiles, matching the KServe PD default.',
    create: kservePd,
  },
  {
    key: 'prefix-cache',
    label: 'Prefix-cache aware',
    description:
      'Prefix-cache affinity filtering plus token-load and KV-cache utilization scoring with a max-score picker.',
    create: prefixCache,
  },
  {
    key: 'flow-control',
    label: 'Flow control',
    description:
      'Enables the flowControl feature gate with global limits, default and priority band policies, and a utilization saturation detector.',
    create: flowControl,
  },
  {
    key: 'empty',
    label: 'Empty configuration',
    description: 'A valid EndpointPickerConfig skeleton with no plugins or scheduling profiles.',
    create: baseConfig,
  },
]

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Deep clone for plain JSON configs; returns a fresh object every time. */
export function cloneEppConfig(config: EppConfig): EppConfig {
  return JSON.parse(JSON.stringify(config)) as EppConfig
}

export function emptyEppConfig(): EppConfig {
  return baseConfig()
}

/** Effective plugin reference name: explicit name, otherwise the plugin type. */
export function pluginRefName(plugin: unknown): string {
  if (!isRecord(plugin)) {
    return ''
  }
  if (typeof plugin.name === 'string' && plugin.name.trim() !== '') {
    return plugin.name.trim()
  }
  return typeof plugin.type === 'string' ? plugin.type.trim() : ''
}

export function catalogEntry(type: unknown): EppCatalogEntry | undefined {
  if (typeof type !== 'string') {
    return undefined
  }
  return EPP_PLUGIN_CATALOG.find((entry) => entry.type === type)
}

export function pluginRole(type: unknown): EppPluginRole {
  const entry = catalogEntry(type)
  if (entry) {
    return entry.role
  }
  if (typeof type === 'string' && type.endsWith('-picker')) {
    return 'picker'
  }
  return 'other'
}

export function isPickerPluginType(type: unknown): boolean {
  return typeof type === 'string' && (type.endsWith('-picker') || pluginRole(type) === 'picker')
}

/** Returns true for both the array feature gate form and the `{flowControl: true}` form. */
export function isFlowControlEnabled(config: unknown): boolean {
  if (!isRecord(config)) {
    return false
  }
  const gates = config.featureGates
  if (Array.isArray(gates)) {
    return gates.some((gate) => {
      if (typeof gate !== 'string') {
        return false
      }
      const trimmed = gate.trim()
      return trimmed === 'flowControl' || trimmed === 'flowControl=true'
    })
  }
  if (isRecord(gates)) {
    return gates.flowControl === true || gates.FlowControl === true
  }
  return false
}

/** Sets the flowControl gate while preserving the existing featureGates shape. */
export function setFlowControlEnabled(config: EppConfig, enabled: boolean): EppConfig {
  const next = cloneEppConfig(config)
  const gates = next.featureGates
  if (Array.isArray(gates)) {
    const filtered = gates.filter((gate) => {
      if (typeof gate !== 'string') {
        return true
      }
      const trimmed = gate.trim()
      return trimmed !== 'flowControl' && !trimmed.startsWith('flowControl=')
    })
    if (enabled) {
      filtered.push('flowControl')
    }
    next.featureGates = filtered
    return next
  }
  if (isRecord(gates)) {
    const updated: Record<string, unknown> = { ...gates }
    if (enabled) {
      updated.flowControl = true
    } else {
      delete updated.flowControl
      delete updated.FlowControl
    }
    if (Object.keys(updated).length === 0) {
      delete next.featureGates
    } else {
      next.featureGates = updated
    }
    return next
  }
  if (enabled) {
    next.featureGates = { flowControl: true }
  } else {
    delete next.featureGates
  }
  return next
}

/** Reads spec.router.scheduler.config.inline from an LLMInferenceService-like object. */
export function readInlineEppConfig(root: unknown): EppConfig | undefined {
  if (!isRecord(root)) {
    return undefined
  }
  const spec = root.spec
  if (!isRecord(spec)) {
    return undefined
  }
  const router = spec.router
  if (!isRecord(router)) {
    return undefined
  }
  const scheduler = router.scheduler
  if (!isRecord(scheduler)) {
    return undefined
  }
  const config = scheduler.config
  if (!isRecord(config)) {
    return undefined
  }
  const inline = config.inline
  if (!isRecord(inline)) {
    return undefined
  }
  return inline as EppConfig
}

function setNested(
  root: Record<string, unknown>,
  keys: string[],
  value: unknown,
): Record<string, unknown> {
  const [head, ...rest] = keys
  const next: Record<string, unknown> = { ...root }
  if (rest.length === 0) {
    if (value === undefined) {
      delete next[head]
    } else {
      next[head] = value
    }
    return next
  }
  const child = isRecord(root[head]) ? { ...(root[head] as Record<string, unknown>) } : {}
  const updated = setNested(child, rest, value)
  if (Object.keys(updated).length === 0) {
    delete next[head]
  } else {
    next[head] = updated
  }
  return next
}

/**
 * Immutably writes spec.router.scheduler.config.inline, preserving sibling fields.
 * Returns undefined when removing the inline config leaves no root content.
 */
export function writeInlineEppConfig(
  root: unknown,
  config: EppConfig | undefined,
): Record<string, unknown> | undefined {
  const base: Record<string, unknown> = isRecord(root) ? { ...root } : {}
  const next = setNested(
    base,
    ['spec', 'router', 'scheduler', 'config', 'inline'],
    config === undefined ? undefined : cloneEppConfig(config),
  )
  return Object.keys(next).length === 0 ? undefined : next
}

function flowGateEnabled(config: Record<string, unknown>): boolean {
  return isFlowControlEnabled(config)
}

function refString(entry: unknown): string | undefined {
  if (typeof entry === 'string') {
    return entry
  }
  if (isRecord(entry) && typeof entry.pluginRef === 'string') {
    return entry.pluginRef
  }
  return undefined
}

/** Validates an EndpointPickerConfig. Unknown fields are allowed and ignored. */
export function validateEppConfig(config: unknown): EppValidationIssue[] {
  const issues: EppValidationIssue[] = []
  const add = (path: string, message: string, severity: EppValidationIssue['severity'] = 'error') =>
    issues.push({ path, message, severity })

  if (!isRecord(config)) {
    add('', 'Configuration must be a JSON object.', 'error')
    return issues
  }

  if (config.apiVersion !== EPP_API_VERSION) {
    add(
      'apiVersion',
      `apiVersion should be "${EPP_API_VERSION}" (found ${JSON.stringify(config.apiVersion)}).`,
      'warning',
    )
  }
  if (config.kind !== EPP_KIND) {
    add('kind', `kind should be "${EPP_KIND}" (found ${JSON.stringify(config.kind)}).`, 'warning')
  }

  const pluginTypes = new Map<string, string>()
  const pluginNames = new Set<string>()

  if (config.plugins !== undefined && !Array.isArray(config.plugins)) {
    add('plugins', 'plugins must be a list.', 'error')
  }
  const plugins = Array.isArray(config.plugins) ? config.plugins : []
  plugins.forEach((plugin, index) => {
    const path = `plugins[${index}]`
    if (!isRecord(plugin)) {
      add(path, 'Plugin entry must be an object.', 'error')
      return
    }
    const type = plugin.type
    if (typeof type !== 'string' || type.trim() === '') {
      add(`${path}.type`, 'Plugin type is required and must be a non-empty string.', 'error')
    }
    if (plugin.name !== undefined) {
      if (typeof plugin.name !== 'string' || plugin.name.trim() === '') {
        add(`${path}.name`, 'Plugin name must be a non-empty string when provided.', 'error')
      }
    }
    const effective = pluginRefName(plugin)
    if (effective !== '') {
      if (pluginNames.has(effective)) {
        add(`${path}.name`, `Duplicate plugin name "${effective}".`, 'error')
      } else {
        pluginNames.add(effective)
        if (typeof type === 'string' && type.trim() !== '') {
          pluginTypes.set(effective, type.trim())
        }
      }
    }
    if (plugin.weight !== undefined) {
      if (typeof plugin.weight !== 'number' || !Number.isFinite(plugin.weight)) {
        add(`${path}.weight`, 'Plugin weight must be a number when provided.', 'error')
      }
    }
    if (plugin.parameters !== undefined && !isRecord(plugin.parameters)) {
      add(`${path}.parameters`, 'Plugin parameters should be a JSON object.', 'warning')
    }
  })

  const checkRef = (raw: unknown, path: string, label: string) => {
    if (raw === undefined || raw === null || raw === '') {
      return
    }
    if (typeof raw !== 'string') {
      add(path, `${label} must be a plugin name string.`, 'error')
      return
    }
    if (!pluginNames.has(raw)) {
      add(path, `Unknown plugin reference "${raw}" (${label}).`, 'error')
    }
  }

  // Scheduling profiles.
  if (config.schedulingProfiles !== undefined && !Array.isArray(config.schedulingProfiles)) {
    add('schedulingProfiles', 'schedulingProfiles must be a list.', 'error')
  }
  const profiles = Array.isArray(config.schedulingProfiles) ? config.schedulingProfiles : []
  const profileNames = new Set<string>()
  profiles.forEach((profile, profileIndex) => {
    const basePath = `schedulingProfiles[${profileIndex}]`
    if (!isRecord(profile)) {
      add(basePath, 'Scheduling profile must be an object.', 'error')
      return
    }
    const name = profile.name
    if (typeof name !== 'string' || name.trim() === '') {
      add(`${basePath}.name`, 'Scheduling profile name must be a non-empty string.', 'error')
    } else {
      const trimmed = name.trim()
      if (profileNames.has(trimmed)) {
        add(`${basePath}.name`, `Duplicate scheduling profile name "${trimmed}".`, 'error')
      } else {
        profileNames.add(trimmed)
      }
    }
    if (profile.plugins !== undefined && !Array.isArray(profile.plugins)) {
      add(`${basePath}.plugins`, 'Scheduling profile plugins must be a list.', 'error')
      return
    }
    const entries = Array.isArray(profile.plugins) ? profile.plugins : []
    let pickerCount = 0
    entries.forEach((entry, entryIndex) => {
      const entryPath = `${basePath}.plugins[${entryIndex}]`
      let ref: unknown
      let weight: unknown
      if (typeof entry === 'string') {
        ref = entry
      } else if (isRecord(entry)) {
        ref = entry.pluginRef
        weight = entry.weight
      } else {
        add(entryPath, 'Scheduling plugin entry must be an object with pluginRef.', 'error')
        return
      }
      if (typeof ref !== 'string' || ref.trim() === '') {
        add(
          `${entryPath}.pluginRef`,
          'pluginRef is required and must be a non-empty string.',
          'error',
        )
      } else if (!pluginNames.has(ref)) {
        add(`${entryPath}.pluginRef`, `Unknown plugin reference "${ref}".`, 'error')
      } else {
        const type = pluginTypes.get(ref)
        if (isPickerPluginType(type)) {
          pickerCount += 1
        }
      }
      if (weight !== undefined) {
        if (typeof weight !== 'number' || !Number.isFinite(weight)) {
          add(
            `${entryPath}.weight`,
            'Scorer weight must be a finite number when provided.',
            'error',
          )
        }
      }
      // If the reference is unknown but looks like a picker, still count picker-like names.
      if (typeof ref === 'string' && !pluginNames.has(ref) && ref.endsWith('-picker')) {
        pickerCount += 1
      }
    })
    if (pickerCount > 1) {
      add(
        `${basePath}.plugins`,
        `Scheduling profile "${typeof name === 'string' && name.trim() !== '' ? name : profileIndex + 1}" references ${pickerCount} pickers; at most one picker is allowed.`,
        'error',
      )
    }
  })

  // Flow control.
  if (config.flowControl !== undefined) {
    if (!isRecord(config.flowControl)) {
      add('flowControl', 'flowControl must be an object.', 'error')
    } else {
      const flow = config.flowControl
      if (!flowGateEnabled(config)) {
        add(
          'flowControl',
          'flowControl configuration requires the flowControl feature gate to be enabled.',
          'error',
        )
      }
      if (flow.saturationDetector !== undefined) {
        if (!isRecord(flow.saturationDetector)) {
          add('flowControl.saturationDetector', 'saturationDetector must be an object.', 'error')
        } else {
          checkRef(
            flow.saturationDetector.pluginRef,
            'flowControl.saturationDetector.pluginRef',
            'Saturation detector',
          )
        }
      }
      checkRef(
        flow.usageLimitPolicyPluginRef,
        'flowControl.usageLimitPolicyPluginRef',
        'Usage limit policy',
      )
      checkRef(
        flow.bandSelectionPolicyPluginRef,
        'flowControl.bandSelectionPolicyPluginRef',
        'Band selection policy',
      )
      const checkBand = (band: unknown, path: string) => {
        if (band === undefined) {
          return
        }
        if (!isRecord(band)) {
          add(path, 'Priority band must be an object.', 'error')
          return
        }
        checkRef(band.orderingPolicyRef, `${path}.orderingPolicyRef`, 'Ordering policy')
        checkRef(band.fairnessPolicyRef, `${path}.fairnessPolicyRef`, 'Fairness policy')
      }
      checkBand(flow.defaultPriorityBand, 'flowControl.defaultPriorityBand')
      checkBand(flow.defaultNegativePriorityBand, 'flowControl.defaultNegativePriorityBand')
      if (flow.priorityBands !== undefined) {
        if (!Array.isArray(flow.priorityBands)) {
          add('flowControl.priorityBands', 'priorityBands must be a list.', 'error')
        } else {
          flow.priorityBands.forEach((band, index) =>
            checkBand(band, `flowControl.priorityBands[${index}]`),
          )
        }
      }
      if (flow.crossReplica !== undefined) {
        if (!isRecord(flow.crossReplica)) {
          add('flowControl.crossReplica', 'crossReplica must be an object.', 'error')
        } else {
          checkRef(
            flow.crossReplica.syncerPluginRef,
            'flowControl.crossReplica.syncerPluginRef',
            'Cross-replica syncer',
          )
        }
      }
    }
  }

  // Request handler references.
  if (config.requestHandler !== undefined) {
    if (!isRecord(config.requestHandler)) {
      add('requestHandler', 'requestHandler must be an object.', 'error')
    } else {
      const handler = config.requestHandler
      for (const key of ['parsers', 'dataProducers', 'admitters'] as const) {
        const list = handler[key]
        if (list === undefined) {
          continue
        }
        if (!Array.isArray(list)) {
          add(`requestHandler.${key}`, `${key} must be a list.`, 'error')
          continue
        }
        list.forEach((entry, index) => {
          const path = `requestHandler.${key}[${index}]`
          const ref = refString(entry)
          if (typeof ref !== 'string' || ref.trim() === '') {
            add(
              `${path}.pluginRef`,
              'pluginRef is required and must be a non-empty string.',
              'error',
            )
            return
          }
          checkRef(
            ref,
            `${path}.pluginRef`,
            key === 'parsers' ? 'Parser' : 'Request handler plugin',
          )
        })
      }
      if (
        handler.propagatePriority !== undefined &&
        typeof handler.propagatePriority !== 'boolean'
      ) {
        add('requestHandler.propagatePriority', 'propagatePriority must be a boolean.', 'warning')
      }
    }
  }

  // Data layer references.
  if (config.dataLayer !== undefined) {
    if (!isRecord(config.dataLayer)) {
      add('dataLayer', 'dataLayer must be an object.', 'error')
    } else {
      const dataLayer = config.dataLayer
      if (dataLayer.injectDefaults !== undefined && typeof dataLayer.injectDefaults !== 'boolean') {
        add('dataLayer.injectDefaults', 'injectDefaults must be a boolean.', 'warning')
      }
      if (dataLayer.sources !== undefined) {
        if (!Array.isArray(dataLayer.sources)) {
          add('dataLayer.sources', 'sources must be a list.', 'error')
        } else {
          dataLayer.sources.forEach((source, sourceIndex) => {
            const path = `dataLayer.sources[${sourceIndex}]`
            if (!isRecord(source)) {
              add(path, 'Data source entry must be an object.', 'error')
              return
            }
            if (typeof source.pluginRef !== 'string' || source.pluginRef.trim() === '') {
              add(`${path}.pluginRef`, 'Data source pluginRef is required.', 'error')
            } else {
              checkRef(source.pluginRef, `${path}.pluginRef`, 'Data source')
            }
            if (source.extractors !== undefined) {
              if (!Array.isArray(source.extractors)) {
                add(`${path}.extractors`, 'extractors must be a list.', 'error')
              } else {
                source.extractors.forEach((extractor, extractorIndex) => {
                  const extractorPath = `${path}.extractors[${extractorIndex}]`
                  if (!isRecord(extractor)) {
                    add(extractorPath, 'Extractor entry must be an object.', 'error')
                    return
                  }
                  if (
                    typeof extractor.pluginRef !== 'string' ||
                    extractor.pluginRef.trim() === ''
                  ) {
                    add(`${extractorPath}.pluginRef`, 'Extractor pluginRef is required.', 'error')
                  } else {
                    checkRef(extractor.pluginRef, `${extractorPath}.pluginRef`, 'Extractor')
                  }
                })
              }
            }
          })
        }
      }
      if (dataLayer.discovery !== undefined) {
        if (!isRecord(dataLayer.discovery)) {
          add('dataLayer.discovery', 'discovery must be an object.', 'error')
        } else {
          const { endpoints, peers } = dataLayer.discovery
          if (endpoints !== undefined) {
            if (!isRecord(endpoints)) {
              add('dataLayer.discovery.endpoints', 'endpoints must be an object.', 'error')
            } else {
              checkRef(
                endpoints.pluginRef,
                'dataLayer.discovery.endpoints.pluginRef',
                'Endpoint discovery',
              )
            }
          }
          if (peers !== undefined) {
            if (!isRecord(peers)) {
              add('dataLayer.discovery.peers', 'peers must be an object.', 'error')
            } else {
              checkRef(peers.pluginRef, 'dataLayer.discovery.peers.pluginRef', 'Peer discovery')
            }
          }
        }
      }
      if (dataLayer.crossReplica !== undefined) {
        if (!isRecord(dataLayer.crossReplica)) {
          add('dataLayer.crossReplica', 'crossReplica must be an object.', 'error')
        } else {
          checkRef(
            dataLayer.crossReplica.syncerPluginRef,
            'dataLayer.crossReplica.syncerPluginRef',
            'Cross-replica syncer',
          )
        }
      }
    }
  }

  return issues
}

function pluginMap(config: Record<string, unknown>): Map<string, Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>()
  const plugins = Array.isArray(config.plugins) ? config.plugins : []
  for (const plugin of plugins) {
    if (!isRecord(plugin)) {
      continue
    }
    const name = pluginRefName(plugin)
    if (name !== '') {
      map.set(name, plugin)
    }
  }
  return map
}

function profileRef(entry: unknown): string {
  if (typeof entry === 'string') {
    return entry
  }
  if (isRecord(entry) && typeof entry.pluginRef === 'string') {
    return entry.pluginRef
  }
  return ''
}

function profileWeight(entry: unknown): number | undefined {
  if (isRecord(entry) && typeof entry.weight === 'number' && Number.isFinite(entry.weight)) {
    return entry.weight
  }
  return undefined
}

/** Produces a request-flow summary for previews and plain-language explanations. */
export function summarizeEppConfig(config: unknown): EppSummary {
  const safe = isRecord(config) ? config : {}
  const plugins = pluginMap(safe)
  const explicitOrder = Array.isArray(safe.plugins)
    ? safe.plugins
        .filter(isRecord)
        .map((plugin) => pluginRefName(plugin))
        .filter(Boolean)
    : []

  const flowEnabled = isFlowControlEnabled(safe)

  const handler = isRecord(safe.requestHandler) ? safe.requestHandler : {}
  const parserRefs = Array.isArray(handler.parsers) ? handler.parsers.map(refString) : []
  const dataProducerRefs = Array.isArray(handler.dataProducers)
    ? handler.dataProducers.map(refString)
    : []
  const declaredProducers = explicitOrder.filter((name) => {
    const plugin = plugins.get(name)
    const type = plugin?.type
    return (
      pluginRole(type) === 'producer' || (typeof type === 'string' && type.endsWith('-producer'))
    )
  })
  const declaredAdmitters = explicitOrder.filter((name) => {
    const plugin = plugins.get(name)
    const type = plugin?.type
    return typeof type === 'string' && type.endsWith('-admitter')
  })
  const producers = Array.from(
    new Set([...declaredProducers, ...dataProducerRefs.filter((ref): ref is string => !!ref)]),
  )
  const parserNames = parserRefs.filter((ref): ref is string => !!ref)

  const requestItems: string[] = [
    `Parsers: ${parserNames.length > 0 ? parserNames.join(', ') : 'default parsers (openai, anthropic, vllmhttp)'}`,
    `Data producers: ${producers.length > 0 ? producers.join(', ') : 'none declared'}`,
    `Auto-bound admitters: ${declaredAdmitters.length > 0 ? declaredAdmitters.join(', ') : 'none declared'}`,
  ]
  if (handler.propagatePriority === true) {
    requestItems.push('Priority is propagated to the backend request')
  }

  const flow = isRecord(safe.flowControl) ? safe.flowControl : undefined
  const flowItems: string[] = []
  if (flow) {
    const detector =
      isRecord(flow.saturationDetector) && typeof flow.saturationDetector.pluginRef === 'string'
        ? flow.saturationDetector.pluginRef
        : 'default (utilization-detector)'
    flowItems.push(`Saturation detector: ${detector}`)
    const globalLimits: string[] = []
    if (flow.maxBytes !== undefined) {
      globalLimits.push(`maxBytes ${String(flow.maxBytes)}`)
    }
    if (flow.maxRequests !== undefined) {
      globalLimits.push(`maxRequests ${String(flow.maxRequests)}`)
    }
    if (flow.defaultRequestTTL !== undefined) {
      globalLimits.push(`defaultRequestTTL ${String(flow.defaultRequestTTL)}`)
    }
    if (flow.enableEviction === true) {
      globalLimits.push('eviction enabled')
    }
    flowItems.push(
      `Global limits: ${globalLimits.length > 0 ? globalLimits.join(', ') : 'unlimited / defaults'}`,
    )
    const describeBand = (band: unknown): string => {
      if (!isRecord(band)) {
        return 'defaults'
      }
      const parts: string[] = []
      if (typeof band.priority === 'number') {
        parts.push(`priority ${band.priority}`)
      }
      if (band.maxBytes !== undefined) {
        parts.push(`maxBytes ${String(band.maxBytes)}`)
      }
      if (band.maxRequests !== undefined) {
        parts.push(`maxRequests ${String(band.maxRequests)}`)
      }
      if (typeof band.orderingPolicyRef === 'string' && band.orderingPolicyRef !== '') {
        parts.push(`ordering ${band.orderingPolicyRef}`)
      }
      if (typeof band.fairnessPolicyRef === 'string' && band.fairnessPolicyRef !== '') {
        parts.push(`fairness ${band.fairnessPolicyRef}`)
      }
      return parts.length > 0 ? parts.join(', ') : 'inherits defaults'
    }
    if (flow.defaultPriorityBand !== undefined) {
      flowItems.push(`Default priority band: ${describeBand(flow.defaultPriorityBand)}`)
    }
    const bands = Array.isArray(flow.priorityBands) ? flow.priorityBands : []
    bands.forEach((band, index) => {
      flowItems.push(`Priority band ${index + 1}: ${describeBand(band)}`)
    })
  }
  if (!flowEnabled) {
    flowItems.push('Feature gate flowControl: disabled')
    if (flow) {
      flowItems.push('flowControl settings are configured but inactive until the gate is enabled')
    }
  }

  const profiles = Array.isArray(safe.schedulingProfiles)
    ? safe.schedulingProfiles.filter(isRecord)
    : []
  const schedulingItems: string[] = []
  const profileNames: string[] = []
  profiles.forEach((profile, index) => {
    const name =
      typeof profile.name === 'string' && profile.name.trim() !== ''
        ? profile.name.trim()
        : `profile-${index + 1}`
    profileNames.push(name)
    const entries = Array.isArray(profile.plugins) ? profile.plugins : []
    const filters: string[] = []
    const scorers: string[] = []
    const pickers: string[] = []
    for (const entry of entries) {
      const ref = profileRef(entry)
      if (ref === '') {
        continue
      }
      const type = plugins.get(ref)?.type
      const role = pluginRole(type ?? ref)
      if (role === 'picker' || isPickerPluginType(type ?? ref)) {
        pickers.push(ref)
      } else if (role === 'filter') {
        filters.push(ref)
      } else if (role === 'scorer') {
        const weight = profileWeight(entry)
        scorers.push(weight !== undefined ? `${ref} ×${weight}` : ref)
      } else {
        // Unknown or other role plugins in a profile behave like filters/handlers.
        filters.push(ref)
      }
    }
    const parts = [
      `filters: ${filters.length > 0 ? filters.join(', ') : 'none'}`,
      `scorers: ${scorers.length > 0 ? scorers.join(', ') : 'none'}`,
      `picker: ${pickers.length > 0 ? pickers.join(', ') : 'auto (max-score-picker)'}`,
    ]
    schedulingItems.push(`Profile "${name}" — ${parts.join(' → ')}`)
  })
  if (schedulingItems.length === 0) {
    schedulingItems.push('No scheduling profiles configured; EPP defaults apply')
  }

  const hasPd = profileNames.some((name) => /prefill/i.test(name) || /decode/i.test(name))
  const profileLabel =
    profileNames.length === 0
      ? 'no explicit profiles'
      : profileNames.length === 1
        ? `profile "${profileNames[0]}"`
        : `${profileNames.length} profiles (${profileNames.join(', ')})`

  const headline = `Endpoint Picker routes requests through ${profileLabel}${flowEnabled ? ' with flow control enabled' : ' with flow control disabled'}.`

  const summary =
    `Requests enter through the router and Endpoint Picker, are parsed and enriched by request handling` +
    ` (${parserNames.length > 0 ? parserNames.join(', ') : 'default parsers'}; producers: ${producers.length > 0 ? producers.join(', ') : 'none declared'}), ` +
    (flowEnabled
      ? 'pass through flow control admission, priority bands and queueing when the pool is saturated, '
      : 'skip flow control queueing because the flowControl feature gate is disabled, ') +
    `then reach scheduling (${profileLabel}) where filters narrow the candidates, scorers rank them by weighted score, ` +
    `and the picker chooses an endpoint${hasPd ? ' for the prefill and decode phases' : ''}. ` +
    'The chosen model server runs the request and the response is streamed back to the client.'

  const steps: EppFlowStep[] = [
    {
      id: 'router',
      title: 'Router / gateway',
      detail:
        'An inference request reaches the InferencePool gateway and is forwarded to the Endpoint Picker (EPP).',
      items: ['InferencePool gateway', 'Endpoint Picker (EPP)'],
      enabled: true,
    },
    {
      id: 'request-handling',
      title: 'Request handling',
      detail:
        'Parsers decode the protocol payload and data producers enrich each request before scheduling; admitter and producer plugins are auto-bound.',
      items: requestItems,
      enabled: true,
    },
    {
      id: 'flow-control',
      title: 'Flow control',
      detail: flowEnabled
        ? 'Requests are admitted, prioritized and queued in flow control while the pool is saturated.'
        : 'Disabled: requests bypass flow control admission and queueing because the flowControl feature gate is off.',
      items: flowItems,
      enabled: flowEnabled,
    },
    {
      id: 'scheduling',
      title: 'Scheduling profiles',
      detail:
        'Each request is routed to a scheduling profile that runs filters first, then weighted scorers, then a single picker.',
      items: schedulingItems,
      enabled: profiles.length > 0,
    },
    {
      id: 'backend',
      title: 'Backend model server',
      detail: hasPd
        ? 'The selected endpoint runs the request, with separate prefill and decode phases.'
        : 'The selected model server endpoint executes the request.',
      items: hasPd ? ['Prefill endpoint', 'Decode endpoint'] : ['Selected model server endpoint'],
      enabled: true,
    },
    {
      id: 'response',
      title: 'Response',
      detail: 'The model server response streams back through the router to the client.',
      items: ['Streamed response to the client'],
      enabled: true,
    },
  ]

  return { headline, summary, steps }
}

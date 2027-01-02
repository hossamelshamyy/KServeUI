// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import type { Condition, KubeResource } from '@/api/types'

export type ResourceStatusLevel = 'ready' | 'not-ready' | 'unknown'

export interface ResourceStatus {
  level: ResourceStatusLevel
  label: string
  condition?: Condition
}

export function getConditions(object: KubeResource | undefined): Condition[] {
  const conditions = object?.status?.conditions
  if (!Array.isArray(conditions)) {
    return []
  }
  return conditions.filter((c): c is Condition => typeof c === 'object' && c !== null)
}

export function getReadyCondition(object: KubeResource | undefined): Condition | undefined {
  return getConditions(object).find((condition) => condition.type === 'Ready')
}

/** Maps the Ready condition to a level the UI can style and count. */
export function resourceStatus(object: KubeResource | undefined): ResourceStatus {
  const condition = getReadyCondition(object)
  if (!condition) {
    return { level: 'unknown', label: 'Unknown' }
  }
  if (condition.status === 'True') {
    return { level: 'ready', label: 'Ready', condition }
  }
  if (condition.status === 'False') {
    return { level: 'not-ready', label: 'Not ready', condition }
  }
  return { level: 'unknown', label: 'Unknown', condition }
}

/** Human readable age of a resource, for example "5m" or "3d". */
export function resourceAge(object: KubeResource | undefined, now: number = Date.now()): string {
  const timestamp = object?.metadata?.creationTimestamp
  if (!timestamp) {
    return ''
  }
  const created = Date.parse(timestamp)
  if (Number.isNaN(created)) {
    return ''
  }
  const seconds = Math.max(0, Math.floor((now - created) / 1000))
  if (seconds < 60) {
    return `${seconds}s`
  }
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) {
    return `${minutes}m`
  }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) {
    return `${hours}h`
  }
  const days = Math.floor(hours / 24)
  return `${days}d`
}

export function resourceName(object: KubeResource | undefined): string {
  return object?.metadata?.name ?? ''
}

export function resourceNamespace(object: KubeResource | undefined): string {
  return object?.metadata?.namespace ?? ''
}

/** The service URL from status.url or the first status.addresses entry. */
export function resourceUrl(object: KubeResource | undefined): string | undefined {
  const status = object?.status
  if (!status) {
    return undefined
  }
  if (typeof status.url === 'string' && status.url !== '') {
    return status.url
  }
  const addresses = status.addresses
  if (Array.isArray(addresses)) {
    for (const address of addresses) {
      if (typeof address === 'object' && address !== null) {
        const url = (address as { url?: unknown }).url
        if (typeof url === 'string' && url !== '') {
          return url
        }
      }
    }
  }
  return undefined
}

function nestedString(value: unknown, ...path: string[]): string | undefined {
  let current: unknown = value
  for (const key of path) {
    if (typeof current !== 'object' || current === null) {
      return undefined
    }
    current = (current as Record<string, unknown>)[key]
  }
  return typeof current === 'string' && current !== '' ? current : undefined
}

function nestedStringArray(value: unknown, ...path: string[]): string[] {
  let current: unknown = value
  for (const key of path) {
    if (typeof current !== 'object' || current === null) {
      return []
    }
    current = (current as Record<string, unknown>)[key]
  }
  if (!Array.isArray(current)) {
    return []
  }
  return current
    .map((item) => {
      if (typeof item === 'string') {
        return item
      }
      return typeof item === 'object' && item !== null
        ? (item as { name?: unknown }).name
        : undefined
    })
    .filter((name): name is string => typeof name === 'string' && name !== '')
}

/** A short kind-specific summary for tables; empty when nothing is known. */
export function resourceSummary(kind: string, object: KubeResource): string {
  const url = resourceUrl(object)
  switch (kind) {
    case 'InferenceService': {
      const format = nestedString(object.spec, 'predictor', 'model', 'modelFormat', 'name')
      const runtime = nestedString(object.spec, 'predictor', 'model', 'runtime')
      return [format, runtime].filter(Boolean).join(' · ') || url || ''
    }
    case 'LLMInferenceService':
      return nestedString(object.spec, 'model', 'uri') ?? url ?? ''
    case 'ServingRuntime':
    case 'ClusterServingRuntime':
      return nestedStringArray(object.spec, 'supportedModelFormats').join(', ')
    case 'LLMInferenceServiceConfig':
      return nestedString(object.spec, 'model', 'uri') ?? ''
    case 'ClusterStorageContainer':
      return nestedStringArray(object.spec, 'supportedStorageTypes').join(', ')
    case 'TrainedModel':
    case 'InferenceGraph':
      return url ?? ''
    case 'LocalModelCache': {
      const models = object.spec?.models
      const count = Array.isArray(models) ? models.length : 0
      return count > 0 ? `${count} model${count === 1 ? '' : 's'}` : ''
    }
    case 'LocalModelNamespaceCache':
      return nestedString(object.spec, 'nodeGroup', 'name') ?? ''
    case 'LocalModelNodeGroup':
      return nestedString(object.spec, 'nodeSelector', 'nodeGroup') ?? ''
    case 'KernelCache':
      return nestedString(object.spec, 'artifact', 'imageReference') ?? ''
    case 'KernelCacheCapture': {
      const kind = nestedString(object.spec, 'sourceRef', 'kind')
      const name = nestedString(object.spec, 'sourceRef', 'name')
      return [kind, name].filter(Boolean).join('/')
    }
    case 'KernelCacheNodeGroup': {
      const selector = object.spec?.nodeSelector
      if (typeof selector === 'object' && selector !== null) {
        return Object.entries(selector as Record<string, unknown>)
          .map(([key, value]) => `${key}=${String(value)}`)
          .join(', ')
      }
      return ''
    }
    case 'KernelCacheNode': {
      const counts = object.status?.counts
      if (typeof counts === 'object' && counts !== null) {
        const record = counts as Record<string, unknown>
        return `${record.cachesReady ?? 0} ready · ${record.cachesPreparing ?? 0} preparing · ${record.cachesError ?? 0} errors`
      }
      return ''
    }
    default:
      return url ?? ''
  }
}

export interface CountSummary {
  total: number
  ready: number
  notReady: number
  unknown: number
}

export function countStatuses(items: KubeResource[]): CountSummary {
  const summary: CountSummary = { total: items.length, ready: 0, notReady: 0, unknown: 0 }
  for (const item of items) {
    switch (resourceStatus(item).level) {
      case 'ready':
        summary.ready += 1
        break
      case 'not-ready':
        summary.notReady += 1
        break
      default:
        summary.unknown += 1
        break
    }
  }
  return summary
}

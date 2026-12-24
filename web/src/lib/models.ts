// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import type { Allocations, KubeResource } from '@/api/types'
import { parseAccelerator, parseCpu, parseMemory } from './quantities'
import { resourceStatus, type ResourceStatus } from './resource'
import { isJsonObject } from './schemaPath'

export interface ModelRequests {
  cpu: number
  memory: number
  accelerators?: Record<string, number>
}

export interface ModelRow {
  kind: 'InferenceService' | 'LLMInferenceService'
  namespace: string
  name: string
  resource: KubeResource
  status: ResourceStatus
  pods: number
  readyPods: number
  requests: ModelRequests
  summary: string
  /** True when requests are estimated from the spec because pods cannot be listed. */
  estimated: boolean
}

function emptyRequests(): ModelRequests {
  return { cpu: 0, memory: 0 }
}

function addRequests(target: ModelRequests, source: ModelRequests): void {
  target.cpu += source.cpu
  target.memory += source.memory
  if (source.accelerators) {
    target.accelerators = { ...(target.accelerators ?? {}) }
    for (const [name, amount] of Object.entries(source.accelerators)) {
      target.accelerators[name] = (target.accelerators[name] ?? 0) + amount
    }
  }
}

function cleanRequests(requests: ModelRequests): ModelRequests {
  const accelerators = Object.fromEntries(
    Object.entries(requests.accelerators ?? {}).filter(([, amount]) => amount > 0),
  )
  return {
    cpu: requests.cpu,
    memory: requests.memory,
    ...(Object.keys(accelerators).length > 0 ? { accelerators } : {}),
  }
}

function scaleRequests(requests: ModelRequests, replicas: number): ModelRequests {
  if (replicas <= 0) {
    return emptyRequests()
  }
  const accelerators = Object.fromEntries(
    Object.entries(requests.accelerators ?? {}).map(([name, amount]) => [
      name,
      Math.round(amount * replicas),
    ]),
  )
  return cleanRequests({
    cpu: Math.round(requests.cpu * replicas),
    memory: Math.round(requests.memory * replicas),
    accelerators,
  })
}

/** Sums a Kubernetes resource request map (for example container.resources.requests). */
export function requestsFromMap(value: unknown): ModelRequests {
  const requests = emptyRequests()
  if (!isJsonObject(value)) {
    return requests
  }
  for (const [name, quantity] of Object.entries(value)) {
    if (name === 'cpu') {
      requests.cpu += parseCpu(quantity) ?? 0
    } else if (name === 'memory') {
      requests.memory += parseMemory(quantity) ?? 0
    } else if (name.includes('/')) {
      const amount = parseAccelerator(quantity) ?? 0
      if (amount > 0) {
        requests.accelerators = { ...(requests.accelerators ?? {}), [name]: amount }
      }
    }
  }
  return cleanRequests(requests)
}

function positiveNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function nestedString(value: unknown, ...path: string[]): string | undefined {
  let current: unknown = value
  for (const key of path) {
    if (!isJsonObject(current)) {
      return undefined
    }
    current = current[key]
  }
  return typeof current === 'string' && current !== '' ? current : undefined
}

/**
 * Estimates the requests of an InferenceService from
 * spec.predictor.model.resources.requests times spec.predictor.minReplicas.
 */
export function estimateInferenceServiceRequests(resource: KubeResource): ModelRequests {
  const spec = isJsonObject(resource.spec) ? resource.spec : {}
  const predictor = isJsonObject(spec.predictor) ? spec.predictor : {}
  const model = isJsonObject(predictor.model) ? predictor.model : {}
  const resources = isJsonObject(model.resources) ? model.resources : {}
  const requests = requestsFromMap(resources.requests)
  const minReplicas = positiveNumber(predictor.minReplicas) ?? 1
  return scaleRequests(requests, minReplicas)
}

/**
 * Estimates the requests of an LLMInferenceService from the container
 * requests under spec.template times spec.replicas.
 */
export function estimateLlmInferenceServiceRequests(resource: KubeResource): ModelRequests {
  const spec = isJsonObject(resource.spec) ? resource.spec : {}
  const template = isJsonObject(spec.template) ? spec.template : {}
  const containers = Array.isArray(template.containers) ? template.containers : []
  const perReplica = emptyRequests()
  for (const container of containers) {
    if (!isJsonObject(container)) {
      continue
    }
    const resources = isJsonObject(container.resources) ? container.resources : {}
    addRequests(perReplica, requestsFromMap(resources.requests))
  }
  const replicas = positiveNumber(spec.replicas) ?? 1
  return scaleRequests(cleanRequests(perReplica), replicas)
}

export function estimateModelRequests(
  kind: ModelRow['kind'],
  resource: KubeResource,
): ModelRequests {
  return kind === 'InferenceService'
    ? estimateInferenceServiceRequests(resource)
    : estimateLlmInferenceServiceRequests(resource)
}

function modelSummary(kind: ModelRow['kind'], resource: KubeResource): string {
  if (kind === 'InferenceService') {
    return (
      nestedString(resource.spec, 'predictor', 'model', 'modelFormat', 'name') ??
      nestedString(resource.spec, 'predictor', 'model', 'runtime') ??
      nestedString(resource.spec, 'predictor', 'model', 'storageUri') ??
      ''
    )
  }
  return (
    nestedString(resource.spec, 'model', 'uri') ??
    nestedString(resource.spec, 'model', 'name') ??
    ''
  )
}

function toRequests(requests: Allocations['allocated'] | undefined): ModelRequests {
  if (!requests) {
    return emptyRequests()
  }
  const accelerators = Object.fromEntries(
    Object.entries(requests.accelerators ?? {}).filter(([, amount]) => amount > 0),
  )
  return cleanRequests({
    cpu: requests.cpu ?? 0,
    memory: requests.memory ?? 0,
    ...(Object.keys(accelerators).length > 0 ? { accelerators } : {}),
  })
}

function workloadKey(kind: ModelRow['kind'], namespace: string, name: string): string {
  return `${kind}\u0000${namespace}\u0000${name}`
}

/**
 * Joins InferenceService and LLMInferenceService lists with the allocation
 * response, attributing pod requests through the workloads entry. A model
 * without a workload entry (for example scaled to zero) has no requests.
 */
export function buildModelRows(
  inferenceServices: KubeResource[],
  llmInferenceServices: KubeResource[],
  allocations: Allocations | undefined,
): ModelRow[] {
  const workloads = new Map<string, Allocations['workloads'][number]>()
  for (const workload of allocations?.workloads ?? []) {
    workloads.set(workloadKey(workload.kind, workload.namespace, workload.name), workload)
  }

  const rows: ModelRow[] = []
  const add = (kind: ModelRow['kind'], resource: KubeResource) => {
    const namespace = resource.metadata?.namespace ?? ''
    const name = resource.metadata?.name ?? ''
    if (name === '') {
      return
    }
    const workload = workloads.get(workloadKey(kind, namespace, name))
    rows.push({
      kind,
      namespace,
      name,
      resource,
      status: resourceStatus(resource),
      pods: workload?.pods ?? 0,
      readyPods: workload?.readyPods ?? 0,
      requests: toRequests(workload?.requests),
      summary: modelSummary(kind, resource),
      estimated: false,
    })
  }

  for (const resource of inferenceServices) {
    add('InferenceService', resource)
  }
  for (const resource of llmInferenceServices) {
    add('LLMInferenceService', resource)
  }
  return rows
}

/**
 * Replaces the pod-derived requests of rows with estimates computed from the
 * model specs and labels every row as estimated.
 */
export function withEstimatedRequests(rows: ModelRow[]): ModelRow[] {
  return rows.map((row) => ({
    ...row,
    pods: 0,
    readyPods: 0,
    requests: estimateModelRequests(row.kind, row.resource),
    estimated: true,
  }))
}

export function sumModelRequests(rows: ModelRow[]): ModelRequests {
  const total = emptyRequests()
  for (const row of rows) {
    addRequests(total, row.requests)
  }
  return cleanRequests(total)
}

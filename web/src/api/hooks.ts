// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { api } from './client'
import type {
  Allocations,
  Capacity,
  Catalog,
  CatalogResource,
  ClusterChecks,
  CRDList,
  DashboardOverview,
  Discovery,
  Gvr,
  KubeList,
  KubeResource,
  OpenAPISchema,
  OwnedGraph,
  OwnedResources,
  Placement,
  PrometheusResponse,
  Quotas,
  ReferenceResult,
  UiConfig,
  VersionInfo,
} from './types'
import { groupSegment, namespaceSegment } from './types'

export const queryKeys = {
  config: ['config'] as const,
  catalog: ['catalog'] as const,
  version: ['version'] as const,
  checks: ['cluster-checks'] as const,
  discovery: ['discovery'] as const,
  namespaces: ['namespaces'] as const,
  list: (gvr: Gvr, namespace: string, labelSelector: string, fieldSelector: string) =>
    [
      'resource-list',
      gvr.group,
      gvr.version,
      gvr.resource,
      namespace,
      labelSelector,
      fieldSelector,
    ] as const,
  resource: (gvr: Gvr, namespace: string, name: string) =>
    ['resource', gvr.group, gvr.version, gvr.resource, namespace, name] as const,
  events: (namespace: string, name: string, kind: string) =>
    ['events', namespace, name, kind] as const,
  owned: (gvr: Gvr, namespace: string, name: string) =>
    ['owned', gvr.group, gvr.version, gvr.resource, namespace, name] as const,
  ownedGraph: (gvr: Gvr, namespace: string, name: string) =>
    ['owned-graph', gvr.group, gvr.version, gvr.resource, namespace, name] as const,
  crds: ['cluster-crds'] as const,
  dashboard: (namespace: string) => ['dashboard-overview', namespace] as const,
}

function resourcePath(gvr: Gvr): string {
  return `/resources/${groupSegment(gvr.group)}/${gvr.version}/${gvr.resource}`
}

export function useUiConfig() {
  return useQuery({
    queryKey: queryKeys.config,
    queryFn: () => api.get<UiConfig>('/config'),
    staleTime: Infinity,
  })
}

export function useCatalog() {
  return useQuery({
    queryKey: queryKeys.catalog,
    queryFn: () => api.get<Catalog>('/catalog'),
    staleTime: Infinity,
  })
}

export function useVersion() {
  return useQuery({
    queryKey: queryKeys.version,
    queryFn: () => api.get<VersionInfo>('/version'),
    staleTime: 60_000,
  })
}

export function useClusterChecks() {
  return useQuery({
    queryKey: queryKeys.checks,
    queryFn: () => api.get<ClusterChecks>('/cluster/checks'),
    staleTime: 30_000,
  })
}

export function useCRDs(enabled = true) {
  return useQuery({
    queryKey: queryKeys.crds,
    queryFn: () => api.get<CRDList>('/cluster/crds'),
    staleTime: 60_000,
    enabled,
  })
}

export function useDashboardOverview(namespace: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.dashboard(namespace),
    queryFn: () =>
      api.get<DashboardOverview>('/dashboard/overview', {
        params: { namespace: namespace || undefined },
      }),
    staleTime: 15_000,
    enabled,
  })
}

export function useDiscovery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.discovery,
    queryFn: () => api.get<Discovery>('/discovery'),
    staleTime: 60_000,
    enabled,
  })
}

export function useNamespaces(enabled = true) {
  return useQuery({
    queryKey: queryKeys.namespaces,
    queryFn: () => api.get<KubeList>('/resources/core/v1/namespaces', { params: {} }),
    staleTime: 60_000,
    enabled,
  })
}

export function useResourceList(
  gvr: Gvr,
  options: {
    namespace?: string
    labelSelector?: string
    fieldSelector?: string
    enabled?: boolean
  } = {},
) {
  const namespace = options.namespace ?? ''
  const labelSelector = options.labelSelector ?? ''
  const fieldSelector = options.fieldSelector ?? ''
  return useQuery({
    queryKey: queryKeys.list(gvr, namespace, labelSelector, fieldSelector),
    queryFn: () =>
      api.get<KubeList>(resourcePath(gvr), {
        params: {
          namespace: namespace || undefined,
          labelSelector: labelSelector || undefined,
          fieldSelector: fieldSelector || undefined,
        },
      }),
    enabled: options.enabled ?? true,
  })
}

export function useResource(
  gvr: Gvr,
  namespace: string,
  name: string,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.resource(gvr, namespace, name),
    queryFn: () =>
      api.get<KubeResource>(
        `${resourcePath(gvr)}/${namespaceSegment(namespace)}/${encodeURIComponent(name)}`,
      ),
    enabled: options.enabled ?? true,
  })
}

export function useEvents(
  namespace: string,
  name: string,
  kind: string,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.events(namespace, name, kind),
    queryFn: () =>
      api.get<KubeList>(`/namespaces/${encodeURIComponent(namespace)}/events`, {
        params: { involvedObjectName: name, involvedObjectKind: kind || undefined },
      }),
    enabled: (options.enabled ?? true) && namespace !== '' && name !== '',
  })
}

export function useNamespaceEvents(namespace: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ['namespace-events', namespace],
    queryFn: () =>
      api.get<KubeList>(`/namespaces/${encodeURIComponent(namespace)}/events`, { params: {} }),
    enabled: (options.enabled ?? true) && namespace !== '',
  })
}

export function useOwned(
  gvr: Gvr,
  namespace: string,
  name: string,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.owned(gvr, namespace, name),
    queryFn: () =>
      api.get<OwnedResources>(
        `/owned/${groupSegment(gvr.group)}/${gvr.version}/${gvr.resource}/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`,
      ),
    enabled: (options.enabled ?? true) && namespace !== '' && name !== '',
  })
}

export function useOwnedGraph(
  gvr: Gvr,
  namespace: string,
  name: string,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.ownedGraph(gvr, namespace, name),
    queryFn: () =>
      api.get<OwnedGraph>(
        `/owned/${groupSegment(gvr.group)}/${gvr.version}/${gvr.resource}/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/graph`,
      ),
    enabled: (options.enabled ?? true) && namespace !== '' && name !== '',
  })
}

export function useSchema(resource: CatalogResource | undefined) {
  return useQuery({
    queryKey: ['schema', resource?.group, resource?.version, resource?.kind],
    queryFn: () =>
      api.get<OpenAPISchema>(
        `/schemas/${resource?.group === 'core' ? 'core' : resource?.group}/${resource?.version}/${resource?.kind}`,
      ),
    staleTime: Infinity,
    enabled: Boolean(resource),
  })
}

export interface ReferenceQueryOptions {
  /** Case-insensitive search term; the backend filters options when set. */
  search?: string
  /** Maximum number of options to return (backend default 500). */
  limit?: number
  /** Dependent parent parameters such as gateway or configMap. */
  params?: Record<string, string | undefined>
}

export function useReference(
  referenceId: string | undefined,
  namespace: string,
  options: ReferenceQueryOptions = {},
) {
  const search = options.search ?? ''
  const limit = options.limit
  const params = options.params ?? {}
  const paramKey = JSON.stringify(
    Object.fromEntries(
      Object.entries(params)
        .filter(([, value]) => value !== undefined && value !== '')
        .sort(([left], [right]) => left.localeCompare(right)),
    ),
  )
  return useQuery({
    queryKey: ['reference', referenceId, namespace, search, limit ?? 0, paramKey] as const,
    queryFn: () =>
      api.get<ReferenceResult>(`/references/${referenceId}`, {
        params: {
          namespace: namespace || undefined,
          search: search || undefined,
          limit,
          ...params,
        },
      }),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    enabled: Boolean(referenceId),
  })
}

export function useAllocations(enabled = true) {
  return useQuery({
    queryKey: ['allocations'] as const,
    queryFn: () => api.get<Allocations>('/cluster/allocations'),
    staleTime: 15_000,
    enabled,
  })
}

export function usePlacement(enabled = true) {
  return useQuery({
    queryKey: ['placement'] as const,
    queryFn: () => api.get<Placement>('/cluster/placement'),
    staleTime: 60_000,
    enabled,
  })
}

export function useCapacity(enabled = true) {
  return useQuery({
    queryKey: ['capacity'],
    queryFn: () => api.get<Capacity>('/cluster/capacity', { params: {} }),
    staleTime: 15_000,
    enabled,
  })
}

export function useQuotas(namespace: string, enabled = true) {
  return useQuery({
    queryKey: ['quotas', namespace],
    queryFn: () => api.get<Quotas>(`/namespaces/${encodeURIComponent(namespace)}/quotas`),
    staleTime: 15_000,
    enabled: enabled && namespace !== '',
  })
}

export function usePrometheusQuery(query: string, enabled = true) {
  return useQuery({
    queryKey: ['metrics', 'query', query],
    queryFn: () => api.get<PrometheusResponse>('/metrics/query', { params: { query } }),
    enabled: enabled && query !== '',
    refetchInterval: 30_000,
  })
}

export function usePrometheusRange(query: string, rangeSeconds = 3600, enabled = true) {
  return useQuery({
    queryKey: ['metrics', 'range', query, rangeSeconds],
    queryFn: () => {
      const end = Math.floor(Date.now() / 1000)
      return api.get<PrometheusResponse>('/metrics/query_range', {
        params: { query, start: end - rangeSeconds, end, step: 60 },
      })
    },
    enabled: enabled && query !== '',
    refetchInterval: 60_000,
  })
}

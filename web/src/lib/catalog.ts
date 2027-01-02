// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import type { Catalog, CatalogResource, CatalogSection, Discovery, Gvr } from '@/api/types'

export function normalizeGroup(group: string): string {
  return group === 'core' ? '' : group
}

/** Finds the catalog entry for a group/version/resource path. */
export function findCatalogResource(
  catalog: Catalog | undefined,
  gvr: Gvr,
): CatalogResource | undefined {
  if (!catalog) {
    return undefined
  }
  const group = normalizeGroup(gvr.group)
  for (const section of catalog.sections) {
    for (const resource of section.resources) {
      if (
        normalizeGroup(resource.group) === group &&
        resource.resource === gvr.resource &&
        resource.version === gvr.version
      ) {
        return resource
      }
    }
  }
  return undefined
}

/** Finds a KServe resource kind by kind name (for example "InferenceService"). */
export function findKserveResource(
  catalog: Catalog | undefined,
  kind: string,
): CatalogResource | undefined {
  if (!catalog) {
    return undefined
  }
  for (const section of catalog.sections) {
    for (const resource of section.resources) {
      if (resource.kserve && resource.kind === kind) {
        return resource
      }
    }
  }
  return undefined
}

export function sectionForResource(
  catalog: Catalog | undefined,
  gvr: Gvr,
): CatalogSection | undefined {
  if (!catalog) {
    return undefined
  }
  const group = normalizeGroup(gvr.group)
  return catalog.sections.find((section) =>
    section.resources.some(
      (resource) =>
        normalizeGroup(resource.group) === group &&
        resource.resource === gvr.resource &&
        resource.version === gvr.version,
    ),
  )
}

/** Returns the discovered resource record for a catalog resource, if present. */
export function findDiscovered(discovery: Discovery | undefined, group: string, resource: string) {
  if (!discovery) {
    return undefined
  }
  const normalized = normalizeGroup(group)
  return discovery.resources.find(
    (item) => normalizeGroup(item.group) === normalized && item.resource === resource,
  )
}

/** A cluster-scoped resource has no namespace; prefer discovery when available. */
export function isClusterScoped(
  entry: CatalogResource | undefined,
  discovered: { namespaced?: boolean } | undefined,
): boolean {
  if (discovered) {
    return discovered.namespaced === false
  }
  return entry?.scope === 'Cluster'
}

/** Kinds created and updated only by controllers and shown read-only in the UI. */
export function isSystemManagedKind(kind: string | undefined): boolean {
  return kind === 'KernelCacheNode'
}

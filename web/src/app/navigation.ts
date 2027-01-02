// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import type { Catalog, Discovery } from '@/api/types'
import { normalizeGroup } from '@/lib/catalog'

export interface NavItem {
  key: string
  label: string
  group: string
  version: string
  resource: string
  kserve: boolean
  description?: string
}

export interface NavSection {
  id: string
  title: string
  items: NavItem[]
}

/**
 * Builds the sidebar from the catalog, keeping only resources that discovery
 * reports as served by the cluster. The version comes from discovery, so the
 * links always open a served version.
 */
export function buildNavigation(
  catalog: Catalog | undefined,
  discovery: Discovery | undefined,
): NavSection[] {
  if (!catalog) {
    return []
  }
  const discovered = new Map<string, { group: string; version: string; resource: string }>()
  for (const item of discovery?.resources ?? []) {
    discovered.set(`${normalizeGroup(item.group)}/${item.resource}`, {
      group: item.group,
      version: item.version,
      resource: item.resource,
    })
  }

  const sections: NavSection[] = []
  for (const section of catalog.sections) {
    const items: NavItem[] = []
    for (const resource of section.resources) {
      const found = discovered.get(`${normalizeGroup(resource.group)}/${resource.resource}`)
      if (!found) {
        continue
      }
      items.push({
        key: `${found.group}/${found.version}/${found.resource}`,
        label: resource.kind,
        group: found.group,
        version: found.version,
        resource: found.resource,
        kserve: resource.kserve,
        description: resource.description,
      })
    }
    if (items.length > 0) {
      sections.push({ id: section.id, title: section.title, items: withDistinctLabels(items) })
    }
  }
  return sections
}

/** Adds the API group to labels that occur more than once (for example Service). */
function withDistinctLabels(items: NavItem[]): NavItem[] {
  const counts = new Map<string, number>()
  for (const item of items) {
    counts.set(item.label, (counts.get(item.label) ?? 0) + 1)
  }
  return items.map((item) =>
    (counts.get(item.label) ?? 0) > 1
      ? { ...item, label: `${item.label} (${item.group === 'core' ? 'core' : item.group})` }
      : item,
  )
}

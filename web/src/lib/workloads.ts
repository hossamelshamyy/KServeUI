// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { parseAccelerator } from './quantities'
import { isJsonObject, type JsonObject } from './schemaPath'

/** Container objects in a pod template. */
export function templateContainers(template: unknown): JsonObject[] {
  if (!isJsonObject(template) || !Array.isArray(template.containers)) {
    return []
  }
  return template.containers.filter((item): item is JsonObject => isJsonObject(item))
}

/**
 * Extended resource requests (for example nvidia.com/gpu) of a pod template.
 * Requests are summed over containers; limits are used when a container omits
 * the request for an extended resource.
 */
export function templateExtendedRequests(template: unknown): Record<string, number> {
  const totals: Record<string, number> = {}
  for (const container of templateContainers(template)) {
    const resources = isJsonObject(container.resources) ? container.resources : {}
    const requests = isJsonObject(resources.requests) ? resources.requests : {}
    const limits = isJsonObject(resources.limits) ? resources.limits : {}
    const keys = new Set<string>()
    for (const key of Object.keys(requests)) {
      if (key.includes('/')) {
        keys.add(key)
      }
    }
    for (const key of Object.keys(limits)) {
      if (key.includes('/')) {
        keys.add(key)
      }
    }
    for (const key of keys) {
      const quantity = key in requests ? requests[key] : limits[key]
      const amount = parseAccelerator(quantity) ?? 0
      if (amount > 0) {
        totals[key] = (totals[key] ?? 0) + amount
      }
    }
  }
  return totals
}

export function templateUsesCudaImage(template: unknown): boolean {
  return templateContainers(template).some((container) => {
    const image = container.image
    return typeof image === 'string' && image.toLowerCase().includes('cuda')
  })
}

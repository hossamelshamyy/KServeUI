// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import type { Capacity } from '@/api/types'
import { Alert } from '@/design-system/ui/alert'
import { isJsonObject } from '@/lib/schemaPath'
import {
  templateContainers,
  templateExtendedRequests,
  templateUsesCudaImage,
} from '@/lib/workloads'
import { useCapacity } from '@/api/hooks'

/**
 * Computes non-blocking compatibility warnings for a Prefill/Decode workload.
 * Exported for unit tests.
 */
export function prefillCompatibilityWarnings(
  values: Record<string, unknown>,
  capacity: Capacity | undefined,
): string[] {
  const spec = isJsonObject(values.spec) ? values.spec : undefined
  const prefill = spec && isJsonObject(spec.prefill) ? spec.prefill : undefined
  if (!prefill) {
    return []
  }
  const baseRefs =
    spec && Array.isArray(spec.baseRefs) ? spec.baseRefs.filter((item) => isJsonObject(item)) : []
  const template = isJsonObject(prefill.template) ? prefill.template : undefined
  const containers = templateContainers(template)
  const warnings: string[] = []

  if (containers.length === 0) {
    if (baseRefs.length === 0) {
      warnings.push(
        'No prefill pod template or base configuration is set. KServe will apply its default prefill preset (a CUDA image, ghcr.io/llm-d/llm-d-cuda:v0.9.0). Set a prefill template or baseRefs before saving.',
      )
    } else if (capacity && (capacity.resources ?? []).length === 0) {
      warnings.push(
        'The cluster has no GPU/accelerator resources. Confirm that the base configuration supplies a CPU-compatible prefill template.',
      )
    }
  }

  if (!capacity) {
    return warnings
  }
  const resources = capacity.resources ?? []
  if (resources.length === 0) {
    if (containers.length > 0 && templateUsesCudaImage(template)) {
      warnings.push(
        'The prefill template uses a CUDA image, but the cluster has no GPU/accelerator resources. Use a CPU-compatible prefill template image.',
      )
    }
  }

  const requested = templateExtendedRequests(template)
  for (const [name, amount] of Object.entries(requested)) {
    const resource = resources.find((candidate) => candidate.resource === name)
    if (!resource || resource.allocatable <= 0) {
      warnings.push(
        `The prefill template requests ${amount} ${name}, but no ${name} is allocatable on the cluster nodes.`,
      )
    } else if (amount > resource.free) {
      warnings.push(
        `The prefill template requests ${amount} ${name}, but only ${resource.free} of ${resource.allocatable} are free on the cluster nodes.`,
      )
    }
  }
  return warnings
}

/** Warning panel shown near the topology fields and in the review step. */
export function PrefillCompatibilityNotice({ values }: { values: Record<string, unknown> }) {
  const spec = isJsonObject(values.spec) ? values.spec : undefined
  const hasPrefill = Boolean(spec && isJsonObject(spec.prefill))
  const capacity = useCapacity(hasPrefill)
  const warnings = prefillCompatibilityWarnings(values, capacity.data)
  if (warnings.length === 0) {
    return null
  }
  return (
    <Alert variant="warning">
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="font-semibold">Prefill compatibility</p>
        <ul className="flex list-disc flex-col gap-1 pl-4">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      </div>
    </Alert>
  )
}

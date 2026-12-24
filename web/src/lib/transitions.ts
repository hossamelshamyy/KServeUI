// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { isJsonObject } from './schemaPath'

export interface WorkloadTransition {
  id: string
  title: string
  /** What changes and why a normal update is unsafe. */
  description: string
}

type TransitionRule = (
  original: Record<string, unknown>,
  edited: Record<string, unknown>,
) => WorkloadTransition[]

function fieldPresent(object: Record<string, unknown>, field: string): boolean {
  const spec = isJsonObject(object.spec) ? object.spec : undefined
  return Boolean(spec && spec[field] !== undefined && spec[field] !== null)
}

const llmInferenceServiceRule: TransitionRule = (original, edited) => {
  const transitions: WorkloadTransition[] = []
  const originalPrefill = fieldPresent(original, 'prefill')
  const editedPrefill = fieldPresent(edited, 'prefill')
  if (!originalPrefill && editedPrefill) {
    transitions.push({
      id: 'single-to-pd',
      title: 'Single-node → Prefill/Decode disaggregated',
      description:
        'Adding spec.prefill changes the selector of the main Deployment from llm-d.ai/role=both to decode. Deployment selectors are immutable, so KServe cannot update the existing Deployment in place; it must be deleted and recreated.',
    })
  } else if (originalPrefill && !editedPrefill) {
    transitions.push({
      id: 'pd-to-single',
      title: 'Prefill/Decode disaggregated → Single-node',
      description:
        'Removing spec.prefill changes the selector of the main Deployment from llm-d.ai/role=decode to both. Deployment selectors are immutable, so KServe cannot update the existing Deployment in place; it must be deleted and recreated.',
    })
  }

  const originalWorker = fieldPresent(original, 'worker')
  const editedWorker = fieldPresent(edited, 'worker')
  if (!originalWorker && editedWorker) {
    transitions.push({
      id: 'worker-added',
      title: 'Add multi-node worker topology',
      description:
        'Adding spec.worker moves the workload to a LeaderWorkerSet-based topology. Existing controller-owned workloads must be recreated.',
    })
  } else if (originalWorker && !editedWorker) {
    transitions.push({
      id: 'worker-removed',
      title: 'Remove multi-node worker topology',
      description:
        'Removing spec.worker moves the workload back from the LeaderWorkerSet topology. Existing controller-owned workloads must be recreated.',
    })
  }
  return transitions
}

const rules: Record<string, TransitionRule> = {
  LLMInferenceService: llmInferenceServiceRule,
}

/**
 * Detects edits that force KServe to recreate controller-owned workloads
 * because an immutable field (such as a Deployment selector) changes.
 * Returns an empty list when the edit can be applied with a normal update.
 */
export function detectTransitions(
  kind: string,
  original: Record<string, unknown>,
  edited: Record<string, unknown>,
): WorkloadTransition[] {
  const rule = rules[kind]
  return rule ? rule(original, edited) : []
}

// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

const IMMUTABLE_REMEDIATION =
  'KServe cannot change the selector of an existing workload. Recreate the service as new, or edit it and choose "Recreate workloads and apply" so KServe can recreate its Deployments with the new selector.'

function errorText(error: unknown): string {
  if (typeof error === 'string') {
    return error
  }
  if (error instanceof Error) {
    return error.message
  }
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message
    return typeof message === 'string' ? message : ''
  }
  return ''
}

/** True for a Kubernetes immutable-selector error from a controller-owned workload. */
export function isImmutableSelectorError(error: unknown): boolean {
  const message = errorText(error)
  if (!/field is immutable/i.test(message)) {
    return false
  }
  return (
    /spec\.selector/i.test(message) ||
    /\bDeployment\b/i.test(message) ||
    /\bStatefulSet\b/i.test(message) ||
    /\bLeaderWorkerSet\b/i.test(message)
  )
}

/** A user-facing explanation for an immutable-selector error, or null. */
export function immutableSelectorRemediation(error: unknown): string | null {
  return isImmutableSelectorError(error) ? IMMUTABLE_REMEDIATION : null
}

/** Rewrites an immutable-selector error into a clearer message, leaving others alone. */
export function explainKubeError(error: unknown): string {
  const message = errorText(error)
  const remediation = immutableSelectorRemediation(message)
  return remediation ? `${remediation} (${message})` : message
}

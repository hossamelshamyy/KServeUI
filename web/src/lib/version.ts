// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

/** "v0.21.1" or "0.21.1" becomes "0.21.1". */
export function normalizeVersion(version: string | undefined): string {
  return (version ?? '').trim().replace(/^v/, '')
}

/** "v0.21.1" becomes "0.21"; undefined for unparsable strings. */
export function minorVersion(version: string | undefined): string | undefined {
  const normalized = normalizeVersion(version)
  const match = /^(\d+)\.(\d+)/.exec(normalized)
  return match ? `${match[1]}.${match[2]}` : undefined
}

/**
 * KServe compatibility is decided on major.minor: UI 0.21.x targets KServe
 * 0.21.x. An unknown cluster version is treated as a mismatch.
 */
export function kserveMinorMatches(clusterVersion: string | undefined, target: string): boolean {
  const clusterMinor = minorVersion(clusterVersion)
  const targetMinor = minorVersion(target)
  return clusterMinor !== undefined && targetMinor !== undefined && clusterMinor === targetMinor
}

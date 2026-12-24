// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

/** Parses Kubernetes resource quantities into millicores, bytes or units. */

const SUFFIXES: Record<string, number> = {
  '': 1,
  n: 1e-9,
  u: 1e-6,
  m: 1e-3,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  P: 1e15,
  E: 1e18,
  Ki: 1024,
  Mi: 1024 ** 2,
  Gi: 1024 ** 3,
  Ti: 1024 ** 4,
  Pi: 1024 ** 5,
  Ei: 1024 ** 6,
}

const QUANTITY = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(Ki|Mi|Gi|Ti|Pi|Ei|[numkMGTPE]?)$/

/** Parses a Kubernetes quantity string to its value in the base unit. */
export function parseQuantity(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined
  }
  if (typeof value !== 'string') {
    return undefined
  }
  const match = QUANTITY.exec(value.trim())
  if (!match) {
    return undefined
  }
  const amount = Number(match[1])
  const multiplier = SUFFIXES[match[2]]
  if (!Number.isFinite(amount) || multiplier === undefined) {
    return undefined
  }
  return amount * multiplier
}

/** CPU quantity in millicores (1 core = 1000m). */
export function parseCpu(value: unknown): number | undefined {
  const base = parseQuantity(value)
  return base === undefined ? undefined : Math.round(base * 1000)
}

/** Memory (or storage) quantity in bytes. */
export function parseMemory(value: unknown): number | undefined {
  const base = parseQuantity(value)
  return base === undefined ? undefined : Math.round(base)
}

/** Extended resource (accelerator) quantity in whole units. */
export function parseAccelerator(value: unknown): number | undefined {
  const base = parseQuantity(value)
  return base === undefined ? undefined : Math.round(base)
}

function formatNumber(value: number, maximumFractionDigits = 2): string {
  return Number(value.toFixed(maximumFractionDigits)).toString()
}

export function formatCpu(millicores: number): string {
  if (!Number.isFinite(millicores)) {
    return '—'
  }
  const rounded = Math.max(0, Math.round(millicores))
  if (rounded >= 1000) {
    const cores = rounded / 1000
    return `${formatNumber(cores)} ${cores === 1 ? 'core' : 'cores'}`
  }
  return `${rounded}m`
}

export function formatMemory(bytes: number): string {
  if (!Number.isFinite(bytes)) {
    return '—'
  }
  const rounded = Math.max(0, Math.round(bytes))
  if (rounded < 1024) {
    return `${rounded} B`
  }
  const units = ['KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB']
  let value = rounded
  let unitIndex = -1
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return `${formatNumber(value)} ${units[unitIndex]}`
}

/** Formats accelerator requests such as "nvidia.com/gpu: 1". */
export function formatAccelerators(accelerators: Record<string, number> | undefined): string {
  const entries = Object.entries(accelerators ?? {}).filter(([, amount]) => amount > 0)
  if (entries.length === 0) {
    return '—'
  }
  return entries
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, amount]) => `${name}: ${amount}`)
    .join(', ')
}

export function acceleratorAmount(
  accelerators: Record<string, number> | undefined,
  name: string,
): number {
  return accelerators?.[name] ?? 0
}

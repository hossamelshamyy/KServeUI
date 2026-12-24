// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { Check, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { useCapacity, useQuotas } from '@/api/hooks'
import type { CapacityResource, Quotas } from '@/api/types'
import { Alert, Skeleton } from '@/design-system/ui/alert'
import { Badge } from '@/design-system/ui/badge'
import { Button } from '@/design-system/ui/button'
import { Input, Label } from '@/design-system/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/design-system/ui/table'
import { QueryError } from '@/features/common/QueryError'

interface AcceleratorPickerProps {
  namespace: string
  /** The current ResourceRequirements object (limits, requests, claims). */
  value: unknown
  onChange: (next: Record<string, unknown>) => void
}

function asObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

export function parseCount(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number(value.trim())
  }
  return undefined
}

/**
 * The smallest remaining allowance for an extended resource across the
 * namespace quotas (limits.x, requests.x or x). Undefined means unlimited.
 */
export function quotaRemaining(quotas: Quotas | undefined, resource: string): number | undefined {
  let remaining: number | undefined
  for (const quota of quotas?.quotas ?? []) {
    for (const key of [`limits.${resource}`, `requests.${resource}`, resource]) {
      const hard = parseCount(quota.hard?.[key])
      if (hard === undefined) {
        continue
      }
      const used = parseCount(quota.used?.[key]) ?? 0
      const left = Math.max(0, hard - used)
      remaining = remaining === undefined ? left : Math.min(remaining, left)
    }
  }
  return remaining
}

function isAcceleratorKey(key: string): boolean {
  return key.includes('/')
}

function taintText(resource: CapacityResource): string {
  return resource.taints?.length
    ? resource.taints
        .map((taint) => `${taint.key}${taint.value ? `=${taint.value}` : ''}:${taint.effect}`)
        .join(', ')
    : ''
}

/**
 * Shows the accelerators (extended resources) on the cluster nodes and writes
 * the chosen amount into resources.limits and resources.requests.
 */
export function AcceleratorPicker({ namespace, value, onChange }: AcceleratorPickerProps) {
  const capacity = useCapacity()
  const quotas = useQuotas(namespace, namespace !== '')
  const resources = capacity.data?.resources ?? []
  const base = asObject(value)
  const limits = asObject(base.limits)
  const requests = asObject(base.requests)

  const existingAccelerator = Object.keys(limits).find(isAcceleratorKey)
  const [selected, setSelected] = useState('')
  const [count, setCount] = useState(
    existingAccelerator ? String(limits[existingAccelerator]) : '1',
  )

  const activeName = selected || existingAccelerator || resources[0]?.resource || ''
  const active = resources.find((resource) => resource.resource === activeName)
  const numericCount = parseCount(count)
  const remaining = quotaRemaining(quotas.data, activeName)

  const apply = (resource: string, amount: number) => {
    if (!resource || amount < 0) {
      return
    }
    const nextLimits: Record<string, unknown> = { ...limits }
    const nextRequests: Record<string, unknown> = { ...requests }
    if (amount === 0) {
      delete nextLimits[resource]
      delete nextRequests[resource]
    } else {
      nextLimits[resource] = String(amount)
      nextRequests[resource] = String(amount)
    }
    const next: Record<string, unknown> = { ...base }
    if (Object.keys(nextLimits).length > 0) {
      next.limits = nextLimits
    } else {
      delete next.limits
    }
    if (Object.keys(nextRequests).length > 0) {
      next.requests = nextRequests
    } else {
      delete next.requests
    }
    onChange(next)
  }

  if (capacity.isPending) {
    return (
      <div
        className="flex flex-col gap-2"
        aria-busy="true"
        aria-label="Loading accelerator capacity"
      >
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-4/5" />
      </div>
    )
  }
  if (capacity.isError) {
    return (
      <QueryError
        error={capacity.error}
        subject="accelerator capacity"
        onRetry={() => void capacity.refetch()}
      />
    )
  }

  const currentLimits = Object.entries(limits)
  const draClasses = capacity.data?.dra.deviceClasses ?? []

  return (
    <div className="flex flex-col gap-3 rounded-card border border-border bg-neutral-light/40 p-3">
      {resources.length === 0 && (
        <p className="text-sm text-neutral-dark">
          No accelerator extended resources (such as nvidia.com/gpu) were found on the nodes.
          {draClasses.length > 0
            ? ' DRA device classes are available below; configure resource claims in the YAML tab.'
            : ' You can still set CPU and memory limits in the YAML tab.'}
        </p>
      )}

      {resources.length > 0 && (
        <div className="overflow-x-auto rounded-control border border-border bg-card">
          <Table aria-label="Accelerators">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Resource</TableHead>
                <TableHead>Model</TableHead>
                <TableHead>Allocatable</TableHead>
                <TableHead>Allocated</TableHead>
                <TableHead>Free</TableHead>
                <TableHead>Nodes</TableHead>
                <TableHead className="text-right">Choose</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {resources.map((resource) => (
                <TableRow key={resource.resource}>
                  <TableCell className="font-mono text-xs font-semibold">
                    {resource.resource}
                  </TableCell>
                  <TableCell className="text-neutral-dark">
                    {resource.products?.length ? resource.products.join(', ') : '—'}
                  </TableCell>
                  <TableCell>{resource.allocatable}</TableCell>
                  <TableCell>{resource.allocated}</TableCell>
                  <TableCell className="font-semibold text-success">{resource.free}</TableCell>
                  <TableCell className="text-neutral-dark" title={taintText(resource)}>
                    {resource.nodes.length}
                    {resource.taints?.length ? ' (tainted)' : ''}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      type="button"
                      size="sm"
                      variant={resource.resource === activeName ? 'default' : 'outline'}
                      onClick={() => {
                        setSelected(resource.resource)
                        setCount(
                          typeof limits[resource.resource] === 'string'
                            ? String(limits[resource.resource])
                            : '1',
                        )
                      }}
                    >
                      {resource.resource === activeName ? <Check aria-hidden="true" /> : null}
                      Use
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {active && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="accelerator-count" className="text-xs text-neutral-dark">
              {active.resource} count
            </Label>
            <Input
              id="accelerator-count"
              type="number"
              min={0}
              step={1}
              value={count}
              onChange={(event) => setCount(event.target.value)}
              className="h-8 w-28 text-sm"
            />
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              if (numericCount !== undefined) {
                apply(active.resource, numericCount)
              }
            }}
            disabled={numericCount === undefined}
          >
            Set in resources
          </Button>
          {active.taints && active.taints.length > 0 && (
            <p className="w-full text-xs text-neutral-dark">
              Nodes with {active.resource} carry taints ({taintText(active)}). Add matching
              tolerations in the YAML tab if your workload does not tolerate them.
            </p>
          )}
        </div>
      )}

      {active && numericCount !== undefined && numericCount > active.free && (
        <Alert variant="warning">
          Only {active.free} of {active.resource} are free on the nodes right now; the pod may stay
          pending until accelerators are released.
        </Alert>
      )}
      {active &&
        numericCount !== undefined &&
        remaining !== undefined &&
        numericCount > remaining && (
          <Alert variant="warning">
            The namespace quota {namespace ? `in ${namespace} ` : ''}allows at most {remaining} more{' '}
            {active.resource}.
          </Alert>
        )}

      {currentLimits.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-neutral-dark">Current limits:</span>
          {currentLimits.map(([key, amount]) => (
            <Badge
              key={key}
              variant={isAcceleratorKey(key) ? 'default' : 'secondary'}
              className="normal-case"
            >
              {key}={String(amount)}
            </Badge>
          ))}
          {existingAccelerator && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => apply(existingAccelerator, 0)}
              aria-label={`Remove accelerator ${existingAccelerator}`}
            >
              <Trash2 aria-hidden="true" />
              Remove accelerator
            </Button>
          )}
        </div>
      )}

      {draClasses.length > 0 && (
        <p className="text-xs text-neutral-dark">
          DRA device classes available:{' '}
          {draClasses.map((deviceClass) => deviceClass.name).join(', ')}.
        </p>
      )}
    </div>
  )
}

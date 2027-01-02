// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { Link } from '@tanstack/react-router'
import { ArrowDown, ArrowUp, ArrowUpDown, Database, RefreshCw, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { ApiError, errorMessage } from '@/api/errors'
import { useAllocations, useCatalog, useResourceList } from '@/api/hooks'
import { groupSegment, namespaceSegment, type Allocations, type Gvr } from '@/api/types'
import { Alert, Skeleton } from '@/design-system/ui/alert'
import { Badge } from '@/design-system/ui/badge'
import { Button } from '@/design-system/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/design-system/ui/card'
import {
  DonutChart,
  HorizontalBarList,
  type BarDatum,
  type ChartDatum,
} from '@/design-system/Charts'
import { Input, Label, Select } from '@/design-system/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/design-system/ui/table'
import { QueryError } from '@/features/common/QueryError'
import { useNamespace } from '@/features/namespaces/NamespaceContext'
import { StatusBadge } from '@/features/resources/StatusBadge'
import { findKserveResource } from '@/lib/catalog'
import {
  buildModelRows,
  sumModelRequests,
  withEstimatedRequests,
  type ModelRequests,
  type ModelRow,
} from '@/lib/models'
import { acceleratorAmount, formatAccelerators, formatCpu, formatMemory } from '@/lib/quantities'
import { resourceAge } from '@/lib/resource'

type SortKey =
  'kind' | 'name' | 'namespace' | 'status' | 'pods' | 'cpu' | 'memory' | 'accelerators' | 'age'

interface SortState {
  key: SortKey
  direction: 'asc' | 'desc'
}

function acceleratorTotal(requests: ModelRequests): number {
  return Object.values(requests.accelerators ?? {}).reduce((sum, amount) => sum + amount, 0)
}

function timestampOf(row: ModelRow): number {
  return Date.parse(row.resource.metadata?.creationTimestamp ?? '') || 0
}

function compareRows(a: ModelRow, b: ModelRow, key: SortKey): number {
  const byName = () => a.name.localeCompare(b.name) || a.namespace.localeCompare(b.namespace)
  switch (key) {
    case 'kind':
      return a.kind.localeCompare(b.kind) || byName()
    case 'name':
      return byName()
    case 'namespace':
      return a.namespace.localeCompare(b.namespace) || byName()
    case 'status':
      return a.status.label.localeCompare(b.status.label) || byName()
    case 'pods':
      return a.readyPods - b.readyPods || a.pods - b.pods || byName()
    case 'cpu':
      return a.requests.cpu - b.requests.cpu || byName()
    case 'memory':
      return a.requests.memory - b.requests.memory || byName()
    case 'accelerators':
      return acceleratorTotal(a.requests) - acceleratorTotal(b.requests) || byName()
    case 'age':
      return timestampOf(a) - timestampOf(b) || byName()
  }
}

function barPercent(used: number, total: number): number {
  if (!Number.isFinite(used) || !Number.isFinite(total) || total <= 0) {
    return 0
  }
  return Math.min(100, Math.max(0, (used / total) * 100))
}

function AllocationBar({
  label,
  used,
  total,
  format,
}: {
  label: string
  used: number
  total: number
  format: (value: number) => string
}) {
  const percent = barPercent(used, total)
  const free = Math.max(0, total - used)
  const text = `${format(used)} of ${format(total)} · ${format(free)} free`
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
        <span className="font-semibold">{label}</span>
        <span className="text-neutral-dark">{text}</span>
      </div>
      <div
        role="progressbar"
        aria-label={`${label} allocated`}
        aria-valuemin={0}
        aria-valuemax={total > 0 ? total : 0}
        aria-valuenow={total > 0 ? Math.min(used, total) : 0}
        aria-valuetext={text}
        className="h-2.5 w-full overflow-hidden rounded-badge bg-neutral-light"
      >
        <div className="h-full rounded-badge bg-primary" style={{ width: `${percent}%` }} />
      </div>
    </div>
  )
}

function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
  className,
}: {
  label: string
  sortKey: SortKey
  sort: SortState
  onSort: (key: SortKey) => void
  className?: string
}) {
  const active = sort.key === sortKey
  const ariaSort = active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'
  return (
    <TableHead aria-sort={ariaSort} className={className}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className="inline-flex items-center gap-1 text-left uppercase hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
      >
        {label}
        {active ? (
          sort.direction === 'asc' ? (
            <ArrowUp aria-hidden="true" className="size-3" />
          ) : (
            <ArrowDown aria-hidden="true" className="size-3" />
          )
        ) : (
          <ArrowUpDown aria-hidden="true" className="size-3 opacity-50" />
        )}
      </button>
    </TableHead>
  )
}

function quotaLines(hard: Record<string, string>, used: Record<string, string>): string[] {
  return Object.keys(hard)
    .sort()
    .map((key) => `${key}: ${used[key] ?? '0'} / ${hard[key]}`)
}

export function ModelsPage() {
  const { namespace } = useNamespace()
  const catalogQuery = useCatalog()
  const catalog = catalogQuery.data
  const isvcEntry = findKserveResource(catalog, 'InferenceService')
  const llmEntry = findKserveResource(catalog, 'LLMInferenceService')

  const isvcGvr = useMemo<Gvr>(
    () => ({
      group: isvcEntry?.group ?? '',
      version: isvcEntry?.version ?? '',
      resource: isvcEntry?.resource ?? '',
    }),
    [isvcEntry],
  )
  const llmGvr = useMemo<Gvr>(
    () => ({
      group: llmEntry?.group ?? '',
      version: llmEntry?.version ?? '',
      resource: llmEntry?.resource ?? '',
    }),
    [llmEntry],
  )

  const isvcQuery = useResourceList(isvcGvr, {
    namespace,
    enabled: Boolean(isvcEntry),
  })
  const llmQuery = useResourceList(llmGvr, {
    namespace,
    enabled: Boolean(llmEntry),
  })
  const allocationsQuery = useAllocations()

  const isvcItems = useMemo(() => isvcQuery.data?.items ?? [], [isvcQuery.data])
  const llmItems = useMemo(() => llmQuery.data?.items ?? [], [llmQuery.data])
  const allocations = allocationsQuery.data
  const estimated = allocationsQuery.isError

  const rows = useMemo(() => {
    const base = buildModelRows(isvcItems, llmItems, allocations)
    return estimated ? withEstimatedRequests(base) : base
  }, [isvcItems, llmItems, allocations, estimated])

  const totals = useMemo<ModelRequests>(() => {
    if (allocations && !estimated) {
      return {
        cpu: allocations.allocated.cpu,
        memory: allocations.allocated.memory,
        accelerators: allocations.allocated.accelerators,
      }
    }
    return sumModelRequests(rows)
  }, [allocations, estimated, rows])

  const capacity = allocations?.capacity
  const acceleratorNames = useMemo(() => {
    const names = new Set<string>([
      ...Object.keys(capacity?.accelerators ?? {}),
      ...Object.keys(totals.accelerators ?? {}),
    ])
    return Array.from(names).sort()
  }, [capacity, totals])

  const counts = useMemo(
    () => ({
      ready: rows.filter((row) => row.status.level === 'ready').length,
      notReady: rows.filter((row) => row.status.level === 'not-ready').length,
      unknown: rows.filter((row) => row.status.level === 'unknown').length,
    }),
    [rows],
  )

  const estimatedNamespaces = useMemo(() => {
    const namespaces = Array.from(new Set(rows.map((row) => row.namespace))).sort()
    return namespaces.map((name) => ({
      namespace: name,
      requests: sumModelRequests(rows.filter((row) => row.namespace === name)),
    }))
  }, [rows])

  const [search, setSearch] = useState('')
  const [namespaceFilter, setNamespaceFilter] = useState('')
  const [sort, setSort] = useState<SortState>({ key: 'namespace', direction: 'asc' })
  useEffect(() => {
    setNamespaceFilter('')
  }, [namespace])

  const modelNamespaces = useMemo(() => {
    const names = new Set(rows.map((row) => row.namespace).filter((name) => name !== ''))
    if (namespaceFilter !== '') {
      names.add(namespaceFilter)
    }
    return Array.from(names).sort()
  }, [rows, namespaceFilter])

  const visibleRows = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return rows
      .filter((row) => {
        if (namespaceFilter !== '' && row.namespace !== namespaceFilter) {
          return false
        }
        if (needle === '') {
          return true
        }
        return [row.name, row.namespace, row.kind, row.summary].some((value) =>
          value.toLowerCase().includes(needle),
        )
      })
      .sort((a, b) => {
        const compared = compareRows(a, b, sort.key)
        return sort.direction === 'asc' ? compared : -compared
      })
  }, [rows, namespaceFilter, search, sort])

  const toggleSort = (key: SortKey) => {
    setSort((previous) =>
      previous.key === key
        ? { key, direction: previous.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: 'asc' },
    )
  }

  const header = (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Deployed models</h1>
        <p className="text-sm text-neutral-dark">
          InferenceServices and LLMInferenceServices
          {namespace ? ` in namespace ${namespace}` : ' in all namespaces'} with their pods and
          requested CPU, memory and accelerators.
        </p>
      </div>
      <Button asChild variant="outline" size="sm">
        <Link to="/models/cache">
          <Database aria-hidden="true" />
          Local model cache
        </Link>
      </Button>
    </header>
  )

  if (
    catalogQuery.isPending ||
    isvcQuery.isPending ||
    llmQuery.isPending ||
    allocationsQuery.isPending
  ) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true">
          {Array.from({ length: 4 }, (_, index) => (
            <Card key={index}>
              <CardHeader>
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-8 w-20" />
              </CardHeader>
              <CardContent className="pt-0">
                <Skeleton className="h-4 w-32" />
              </CardContent>
            </Card>
          ))}
        </div>
        <Card>
          <CardContent className="flex flex-col gap-3 p-5" aria-busy="true">
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} className="h-7 w-full" />
            ))}
          </CardContent>
        </Card>
      </div>
    )
  }

  if (catalogQuery.isError) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <QueryError
          error={catalogQuery.error}
          subject="the resource catalog"
          onRetry={() => void catalogQuery.refetch()}
        />
      </div>
    )
  }

  const entryFor = (kind: ModelRow['kind']) => (kind === 'InferenceService' ? isvcEntry : llmEntry)
  const estimatedBadge = estimated ? <Badge variant="warning">Estimated</Badge> : null
  const allocationsError = allocationsQuery.error
  const forbidden = allocationsError instanceof ApiError && allocationsError.isForbidden

  return (
    <div className="flex flex-col gap-6">
      {header}

      {isvcQuery.isError && (
        <QueryError
          error={isvcQuery.error}
          subject="InferenceServices"
          onRetry={() => void isvcQuery.refetch()}
        />
      )}
      {llmQuery.isError && (
        <QueryError
          error={llmQuery.error}
          subject="LLMInferenceServices"
          onRetry={() => void llmQuery.refetch()}
        />
      )}

      <section
        aria-label="Model and resource summary"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Models</CardDescription>
            <CardTitle className="text-3xl">{rows.length}</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-sm">
            <p className="flex flex-wrap gap-x-3 gap-y-1">
              <span className="font-semibold text-success">{counts.ready} ready</span>
              <span className="font-semibold text-danger">{counts.notReady} not ready</span>
              {counts.unknown > 0 && (
                <span className="font-semibold text-neutral-dark">{counts.unknown} unknown</span>
              )}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardDescription>CPU requested</CardDescription>
              {estimatedBadge}
            </div>
            <CardTitle className="text-3xl">{formatCpu(totals.cpu)}</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-sm text-neutral-dark">
            {capacity && !estimated
              ? `of ${formatCpu(capacity.cpu)} cluster capacity`
              : 'requested by deployed models'}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardDescription>Memory requested</CardDescription>
              {estimatedBadge}
            </div>
            <CardTitle className="text-3xl">{formatMemory(totals.memory)}</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-sm text-neutral-dark">
            {capacity && !estimated
              ? `of ${formatMemory(capacity.memory)} cluster capacity`
              : 'requested by deployed models'}
          </CardContent>
        </Card>

        {acceleratorNames.length === 0 ? (
          <Card>
            <CardHeader className="pb-1">
              <div className="flex items-center justify-between gap-2">
                <CardDescription>Accelerators</CardDescription>
                {estimatedBadge}
              </div>
              <CardTitle className="text-3xl">None</CardTitle>
            </CardHeader>
            <CardContent className="pt-0 text-sm text-neutral-dark">
              No accelerator resources are installed or requested.
            </CardContent>
          </Card>
        ) : (
          acceleratorNames.map((name) => {
            const used = acceleratorAmount(totals.accelerators, name)
            const total = capacity?.accelerators?.[name]
            return (
              <Card key={name}>
                <CardHeader className="pb-1">
                  <div className="flex items-center justify-between gap-2">
                    <CardDescription>{name}</CardDescription>
                    {estimatedBadge}
                  </div>
                  <CardTitle className="text-3xl">
                    {used}
                    {!estimated && total !== undefined ? ` / ${total}` : ''}
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-0 text-sm text-neutral-dark">
                  {estimated
                    ? 'requested by deployed models'
                    : total !== undefined
                      ? `${Math.max(0, total - used)} free of cluster capacity`
                      : 'requested by deployed models'}
                </CardContent>
              </Card>
            )
          })
        )}
      </section>

      <ModelInsightsSection
        rows={rows}
        counts={counts}
        allocations={allocations}
        estimated={estimated}
        acceleratorNames={acceleratorNames}
      />

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <CardTitle>Allocations</CardTitle>
              <CardDescription>
                Requested resources against cluster capacity, by namespace and against quotas.
                Allocated means the resources the scheduler reserves for pods.
              </CardDescription>
            </div>
            {allocationsQuery.isFetching && (
              <RefreshCw aria-hidden="true" className="size-4 animate-spin text-neutral-dark" />
            )}
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-5 pt-0">
          {estimated ? (
            <>
              <Alert variant="warning">
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <p className="font-semibold">Showing estimated resource requests</p>
                  <p>
                    {forbidden
                      ? 'Your user needs permission to list pods and nodes in the cluster to compute allocations.'
                      : `Allocations could not be read: ${errorMessage(allocationsError)}`}{' '}
                    Estimates are computed from the model specs (requested resources times replicas)
                    and do not include init containers, sidecars or pods that are not models.
                  </p>
                  <div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-1"
                      onClick={() => void allocationsQuery.refetch()}
                    >
                      Try again
                    </Button>
                  </div>
                </div>
              </Alert>
              {estimatedNamespaces.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-bold">Estimated requests by namespace</h3>
                  <Table aria-label="Estimated requests by namespace">
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead>Namespace</TableHead>
                        <TableHead>CPU requested</TableHead>
                        <TableHead>Memory requested</TableHead>
                        <TableHead>Accelerators requested</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {estimatedNamespaces.map((item) => (
                        <TableRow key={item.namespace}>
                          <TableCell className="font-semibold">{item.namespace || '—'}</TableCell>
                          <TableCell>{formatCpu(item.requests.cpu)}</TableCell>
                          <TableCell>{formatMemory(item.requests.memory)}</TableCell>
                          <TableCell>{formatAccelerators(item.requests.accelerators)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </>
          ) : (
            allocations && (
              <>
                <div className="flex flex-col gap-4">
                  <AllocationBar
                    label="CPU"
                    used={allocations.allocated.cpu}
                    total={allocations.capacity.cpu}
                    format={formatCpu}
                  />
                  <AllocationBar
                    label="Memory"
                    used={allocations.allocated.memory}
                    total={allocations.capacity.memory}
                    format={formatMemory}
                  />
                  {acceleratorNames.length === 0 ? (
                    <p className="text-sm text-neutral-dark">
                      No accelerator resources are installed on the cluster nodes.
                    </p>
                  ) : (
                    acceleratorNames.map((name) => (
                      <AllocationBar
                        key={name}
                        label={name}
                        used={acceleratorAmount(allocations.allocated.accelerators, name)}
                        total={acceleratorAmount(allocations.capacity.accelerators, name)}
                        format={(value) => `${value}`}
                      />
                    ))
                  )}
                </div>

                {allocations.namespaces.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <h3 className="text-sm font-bold">By namespace</h3>
                    <Table aria-label="Allocations by namespace">
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead>Namespace</TableHead>
                          <TableHead>CPU</TableHead>
                          <TableHead>Memory</TableHead>
                          <TableHead>Accelerators</TableHead>
                          <TableHead>Share of cluster CPU</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {allocations.namespaces.map((item) => {
                          const share =
                            allocations.capacity.cpu > 0
                              ? `${((item.allocated.cpu / allocations.capacity.cpu) * 100).toFixed(0)}%`
                              : '—'
                          return (
                            <TableRow key={item.namespace}>
                              <TableCell className="font-semibold">
                                {item.namespace || '—'}
                              </TableCell>
                              <TableCell>{formatCpu(item.allocated.cpu)}</TableCell>
                              <TableCell>{formatMemory(item.allocated.memory)}</TableCell>
                              <TableCell>
                                {formatAccelerators(item.allocated.accelerators)}
                              </TableCell>
                              <TableCell>{share}</TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}

                {allocations.quotas.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <h3 className="text-sm font-bold">Resource quotas</h3>
                    <Table aria-label="Resource quotas">
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead>Namespace</TableHead>
                          <TableHead>Quota</TableHead>
                          <TableHead>Used / hard</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {allocations.quotas.map((quota) => (
                          <TableRow key={`${quota.namespace}/${quota.name}`}>
                            <TableCell className="align-top font-semibold">
                              {quota.namespace}
                            </TableCell>
                            <TableCell className="align-top">{quota.name}</TableCell>
                            <TableCell className="align-top">
                              <ul className="flex flex-col gap-0.5 text-xs">
                                {quotaLines(quota.hard, quota.used).map((line) => (
                                  <li key={line}>{line}</li>
                                ))}
                              </ul>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </>
            )
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <CardTitle className="flex flex-wrap items-center gap-2">
                Models
                {estimatedBadge}
              </CardTitle>
              <CardDescription>
                {estimated
                  ? 'Requests are estimated from the model specs.'
                  : 'Requests are the resources reserved for the pods of each model.'}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="models-search" className="text-xs text-neutral-dark">
                  Search
                </Label>
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-neutral-dark"
                  />
                  <Input
                    id="models-search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Name, namespace, model"
                    className="h-8 w-56 pl-8 text-xs"
                    spellCheck={false}
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="models-namespace" className="text-xs text-neutral-dark">
                  Namespace
                </Label>
                <Select
                  id="models-namespace"
                  value={namespaceFilter}
                  onChange={(event) => setNamespaceFilter(event.target.value)}
                  className="h-8 text-xs"
                >
                  <option value="">All namespaces</option>
                  {modelNamespaces.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 pt-0">
          {rows.length === 0 ? (
            <p className="text-sm text-neutral-dark">
              No deployed models were found
              {namespace ? ` in namespace ${namespace}` : ' in this cluster'}.
            </p>
          ) : visibleRows.length === 0 ? (
            <p className="text-sm text-neutral-dark">No models match these filters.</p>
          ) : (
            <Table aria-label="Deployed models">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <SortHeader label="Kind" sortKey="kind" sort={sort} onSort={toggleSort} />
                  <SortHeader label="Name" sortKey="name" sort={sort} onSort={toggleSort} />
                  <SortHeader
                    label="Namespace"
                    sortKey="namespace"
                    sort={sort}
                    onSort={toggleSort}
                  />
                  <SortHeader label="Status" sortKey="status" sort={sort} onSort={toggleSort} />
                  <SortHeader label="Ready pods" sortKey="pods" sort={sort} onSort={toggleSort} />
                  <TableHead>Model</TableHead>
                  <SortHeader label="CPU" sortKey="cpu" sort={sort} onSort={toggleSort} />
                  <SortHeader label="Memory" sortKey="memory" sort={sort} onSort={toggleSort} />
                  <SortHeader
                    label="Accelerators"
                    sortKey="accelerators"
                    sort={sort}
                    onSort={toggleSort}
                  />
                  <SortHeader label="Age" sortKey="age" sort={sort} onSort={toggleSort} />
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRows.map((row) => {
                  const entry = entryFor(row.kind)
                  return (
                    <TableRow key={`${row.kind}/${row.namespace}/${row.name}`}>
                      <TableCell className="whitespace-nowrap">{row.kind}</TableCell>
                      <TableCell className="font-semibold">
                        {entry ? (
                          <Link
                            to="/k/$group/$version/$resource/n/$namespace/$name"
                            params={{
                              group: groupSegment(entry.group),
                              version: entry.version,
                              resource: entry.resource,
                              namespace: namespaceSegment(row.namespace),
                              name: row.name,
                            }}
                            className="text-primary hover:underline"
                          >
                            {row.name}
                          </Link>
                        ) : (
                          row.name
                        )}
                      </TableCell>
                      <TableCell>{row.namespace || '—'}</TableCell>
                      <TableCell>
                        <StatusBadge resource={row.resource} />
                      </TableCell>
                      <TableCell>{row.estimated ? '—' : `${row.readyPods}/${row.pods}`}</TableCell>
                      <TableCell className="max-w-56 truncate" title={row.summary}>
                        {row.summary || '—'}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatCpu(row.requests.cpu)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatMemory(row.requests.memory)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatAccelerators(row.requests.accelerators)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {resourceAge(row.resource) || '—'}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
          <p className="text-xs text-neutral-dark">
            Showing {visibleRows.length} of {rows.length} models.
            {estimated ? ' Requests are estimates, marked with “Estimated”.' : ''}
          </p>
        </CardContent>
      </Card>
    </div>
  )
}

function ModelInsightsSection({
  rows,
  counts,
  allocations,
  estimated,
  acceleratorNames,
}: {
  rows: ModelRow[]
  counts: { ready: number; notReady: number; unknown: number }
  allocations: Allocations | undefined
  estimated: boolean
  acceleratorNames: string[]
}) {
  const statusData: ChartDatum[] = [
    { name: 'Ready', value: counts.ready, color: '#16a34a' },
    { name: 'Not ready', value: counts.notReady, color: '#dc2626' },
    { name: 'Unknown', value: counts.unknown, color: '#64748b' },
  ]
  const kindData: ChartDatum[] = [
    {
      name: 'InferenceService',
      value: rows.filter((row) => row.kind === 'InferenceService').length,
      color: '#2563eb',
    },
    {
      name: 'LLMInferenceService',
      value: rows.filter((row) => row.kind === 'LLMInferenceService').length,
      color: '#8b5cf6',
    },
  ]
  const namespaceTotals = new Map<string, number>()
  if (allocations && !estimated) {
    for (const item of allocations.namespaces) {
      namespaceTotals.set(item.namespace || '(cluster)', item.allocated.cpu)
    }
  } else {
    for (const row of rows) {
      namespaceTotals.set(
        row.namespace || '(cluster)',
        (namespaceTotals.get(row.namespace || '(cluster)') ?? 0) + row.requests.cpu,
      )
    }
  }
  const namespaceData: ChartDatum[] = Array.from(namespaceTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7)
    .map(([name, value]) => ({ name, value }))

  const topConsumers: BarDatum[] = [...rows]
    .sort((a, b) => b.requests.cpu - a.requests.cpu)
    .slice(0, 5)
    .filter((row) => row.requests.cpu > 0 || row.requests.memory > 0)
    .map((row) => ({
      name: `${row.name} (${row.namespace || '—'})`,
      value: row.requests.cpu,
      color: row.status.level === 'not-ready' ? '#dc2626' : '#2563eb',
      detail: `${formatCpu(row.requests.cpu)} CPU · ${formatMemory(row.requests.memory)} memory`,
    }))

  const insights: { variant: 'warning' | 'info' | 'success'; title: string; detail: string }[] = []
  if (rows.length === 0) {
    insights.push({
      variant: 'info',
      title: 'No models deployed in this scope',
      detail:
        'Create an InferenceService or LLMInferenceService to see status and capacity insights.',
    })
  }
  if (counts.notReady > 0) {
    insights.push({
      variant: 'warning',
      title: `${counts.notReady} model${counts.notReady === 1 ? '' : 's'} not ready`,
      detail: 'Open the model to inspect its conditions, events and pod logs.',
    })
  }
  if (estimated) {
    insights.push({
      variant: 'warning',
      title: 'Allocations are estimated from specs',
      detail: 'Cluster-wide pod and node permissions are needed to compute real pod requests.',
    })
  }
  if (allocations && !estimated) {
    for (const name of acceleratorNames) {
      const total = allocations.capacity.accelerators?.[name] ?? 0
      const used = allocations.allocated.accelerators?.[name] ?? 0
      if (total > 0 && used / total >= 0.9) {
        insights.push({
          variant: 'warning',
          title: `${name} is ${total > 0 ? Math.round((used / total) * 100) : 0}% allocated`,
          detail: `${used} of ${total} accelerators are reserved by pods. New replicas may stay pending.`,
        })
      }
    }
  }
  const namespaceEntries = Array.from(namespaceTotals.entries()).sort((a, b) => b[1] - a[1])
  const namespaceSum = namespaceEntries.reduce((sum, entry) => sum + entry[1], 0)
  if (
    namespaceEntries.length > 1 &&
    namespaceSum > 0 &&
    namespaceEntries[0][1] / namespaceSum >= 0.75
  ) {
    insights.push({
      variant: 'info',
      title: `${Math.round((namespaceEntries[0][1] / namespaceSum) * 100)}% of CPU is in ${namespaceEntries[0][0]}`,
      detail: 'Consider spreading models across namespaces if this concentration is unexpected.',
    })
  }
  if (counts.notReady === 0 && rows.length > 0) {
    insights.push({
      variant: 'success',
      title: 'All listed models are ready',
      detail: `${counts.ready} model${counts.ready === 1 ? '' : 's'} report a Ready condition.`,
    })
  }

  return (
    <section
      aria-label="Model charts and insights"
      className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]"
    >
      <Card>
        <CardHeader>
          <CardTitle>Model mix, health and allocation</CardTitle>
          <CardDescription>
            {estimated ? 'Estimated from model specs.' : 'Based on pod requests and model status.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 pt-0 md:grid-cols-3">
          <DonutChart
            title="Model health"
            data={statusData}
            emptyMessage="No deployed models in this scope."
          />
          <DonutChart
            title="Model kinds"
            data={kindData}
            emptyMessage="No deployed models in this scope."
          />
          <HorizontalBarList
            title="Top model consumers"
            description="Models with the largest CPU requests."
            data={topConsumers}
            emptyMessage="No model requests recorded yet."
          />
          <div className="md:col-span-3">
            <DonutChart
              title="CPU allocation share by namespace"
              data={namespaceData}
              valueFormatter={(value) => formatCpu(value)}
              emptyMessage="No model CPU requests recorded yet."
            />
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Key insights</CardTitle>
          <CardDescription>What needs attention in this model fleet.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2.5 pt-0">
          {insights.map((insight) => (
            <Alert key={insight.title} variant={insight.variant}>
              <div className="flex flex-col gap-0.5">
                <p className="font-semibold">{insight.title}</p>
                <p className="text-sm text-neutral-dark">{insight.detail}</p>
              </div>
            </Alert>
          ))}
        </CardContent>
      </Card>
    </section>
  )
}

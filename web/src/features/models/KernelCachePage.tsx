// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { Link } from '@tanstack/react-router'
import { Boxes, Database, HardDrive, RefreshCw } from 'lucide-react'
import { useMemo, useState } from 'react'

import { useCatalog, useClusterChecks, useDiscovery, useResourceList } from '@/api/hooks'
import type { KubeResource } from '@/api/types'
import { Alert, Skeleton } from '@/design-system/ui/alert'
import { Badge } from '@/design-system/ui/badge'
import { Button } from '@/design-system/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/design-system/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/design-system/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/design-system/ui/tabs'
import { QueryError } from '@/features/common/QueryError'
import { useNamespace } from '@/features/namespaces/NamespaceContext'
import { CheckStatusBadge, StatusBadge } from '@/features/resources/StatusBadge'
import { findKserveResource, normalizeGroup } from '@/lib/catalog'
import { countStatuses, resourceAge, resourceName } from '@/lib/resource'

const KERNEL_CACHE_KINDS = [
  'KernelCache',
  'KernelCacheCapture',
  'KernelCacheNodeGroup',
  'KernelCacheNode',
] as const

type KernelKind = (typeof KERNEL_CACHE_KINDS)[number]

function nested(value: unknown, ...path: string[]): unknown {
  let current: unknown = value
  for (const key of path) {
    if (typeof current !== 'object' || current === null) {
      return undefined
    }
    current = (current as Record<string, unknown>)[key]
  }
  return current
}

function scalar(value: unknown): string {
  if (value === undefined || value === null) {
    return ''
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

function conditionSummary(item: KubeResource): string {
  const conditions = nested(item.status, 'conditions')
  if (!Array.isArray(conditions)) {
    return ''
  }
  const condition = conditions.find((entry) => asRecord(entry).type === 'Ready')
  if (!condition) {
    return ''
  }
  const record = asRecord(condition)
  return scalar(record.reason) || scalar(record.message)
}

function LoadingRows({ label }: { label: string }) {
  return (
    <div className="flex flex-col gap-3 p-5" aria-busy="true" aria-label={`Loading ${label}`}>
      {Array.from({ length: 3 }, (_, index) => (
        <Skeleton key={index} className="h-6 w-full" />
      ))}
    </div>
  )
}

function SummaryCard({
  icon,
  label,
  value,
  detail,
}: {
  icon: React.ReactNode
  label: string
  value: string
  detail: string
}) {
  return (
    <Card>
      <CardHeader className="pb-1">
        <CardDescription className="flex items-center gap-1.5">
          {icon}
          {label}
        </CardDescription>
        <CardTitle className="text-3xl">{value}</CardTitle>
      </CardHeader>
      <CardContent className="pt-1 text-sm text-neutral-dark">{detail}</CardContent>
    </Card>
  )
}

export function KernelCachePage() {
  const { namespace } = useNamespace()
  const { data: catalog, isPending: catalogPending } = useCatalog()
  const { data: discovery, isPending: discoveryPending, error: discoveryError } = useDiscovery()
  const { data: checks } = useClusterChecks()
  const [tab, setTab] = useState<KernelKind>('KernelCache')

  const entries = useMemo(() => {
    const result = {} as Record<KernelKind, ReturnType<typeof findKserveResource>>
    for (const kind of KERNEL_CACHE_KINDS) {
      result[kind] = findKserveResource(catalog, kind)
    }
    return result
  }, [catalog])

  const installed = useMemo(() => {
    if (!discovery) {
      return undefined
    }
    const available = new Set(
      discovery.resources
        .filter((resource) => normalizeGroup(resource.group) === 'serving.kserve.io')
        .map((resource) => resource.resource),
    )
    return available.has('kernelcaches') || available.has('kernelcachecaptures')
  }, [discovery])

  const gvr = (kind: KernelKind) => {
    const entry = entries[kind]
    return {
      group: entry?.group ?? 'serving.kserve.io',
      version: entry?.version ?? 'v1alpha1',
      resource: entry?.resource ?? `${kind.toLowerCase()}s`,
    }
  }
  const enabled = installed === true
  const cacheQuery = useResourceList(gvr('KernelCache'), { namespace, enabled })
  const captureQuery = useResourceList(gvr('KernelCacheCapture'), { namespace, enabled })
  const groupQuery = useResourceList(gvr('KernelCacheNodeGroup'), { enabled })
  const nodeQuery = useResourceList(gvr('KernelCacheNode'), { enabled })

  const [refreshing, setRefreshing] = useState(false)
  const refreshAll = async () => {
    setRefreshing(true)
    try {
      await Promise.all([
        cacheQuery.refetch(),
        captureQuery.refetch(),
        groupQuery.refetch(),
        nodeQuery.refetch(),
      ])
    } finally {
      setRefreshing(false)
    }
  }

  const caches = cacheQuery.data?.items ?? []
  const captures = captureQuery.data?.items ?? []
  const groups = groupQuery.data?.items ?? []
  const nodes = nodeQuery.data?.items ?? []
  const cacheCounts = countStatuses(caches)
  const captureCounts = countStatuses(captures)
  const groupCounts = countStatuses(groups)
  const nodeCounts = countStatuses(nodes)
  const check = checks?.checks.find((item) => item.id === 'kernelcache')

  const createLink = (kind: KernelKind) => {
    if (kind === 'KernelCacheNode') {
      return null
    }
    const entry = entries[kind]
    if (!entry) {
      return null
    }
    return (
      <Link
        to="/k/$group/$version/$resource/new"
        params={{ group: entry.group, version: entry.version, resource: entry.resource }}
        className="inline-flex h-8 items-center gap-1 rounded-control border border-border px-3 text-sm font-semibold text-foreground no-underline hover:bg-neutral-light"
      >
        Create {kind}
      </Link>
    )
  }

  if (catalogPending || discoveryPending) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-8 w-64" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-28 w-full" />
          ))}
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    )
  }
  if (discoveryError) {
    return <QueryError error={discoveryError} subject="Kernel cache" />
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 text-sm text-neutral-dark">
            <Link to="/models" className="hover:text-primary hover:underline">
              Deployed models
            </Link>
            <span aria-hidden="true">/</span>
            <span className="text-foreground">Kernel cache</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Kernel cache</h1>
          <p className="max-w-4xl text-sm text-neutral-dark">
            Captures runtime-generated GPU kernel caches from vLLM InferenceService workloads into
            immutable OCI artifacts and prepares them on selected node groups to reduce compilation
            time during startup.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void refreshAll()} disabled={refreshing}>
          <RefreshCw aria-hidden="true" className={refreshing ? 'animate-spin' : undefined} />
          Refresh
        </Button>
      </header>

      {installed === false && (
        <Alert variant="warning">
          <div className="flex flex-col gap-1">
            <p className="font-semibold">KernelCache is not installed in this cluster</p>
            <p>
              KernelCache is supported only when the KServe v0.21 KernelCache CRDs and controllers
              are already installed. This page becomes active automatically once kernelcache
              resources are available.
            </p>
          </div>
        </Alert>
      )}
      {installed === true && check && check.status !== 'ok' && (
        <Alert variant={check.status === 'error' ? 'danger' : 'warning'}>
          <div className="flex items-start gap-2">
            <CheckStatusBadge status={check.status} />
            <div className="flex flex-col gap-0.5">
              <p className="font-semibold">{check.title}</p>
              <p>{check.message}</p>
            </div>
          </div>
        </Alert>
      )}

      <section
        aria-label="Kernel cache summary"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <SummaryCard
          icon={<Database aria-hidden="true" className="size-4 text-primary" />}
          label="Kernel caches"
          value={installed ? String(cacheCounts.total) : '—'}
          detail={
            installed
              ? `${cacheCounts.ready} ready · ${cacheCounts.notReady} not ready`
              : 'Not installed'
          }
        />
        <SummaryCard
          icon={<Boxes aria-hidden="true" className="size-4 text-primary" />}
          label="Captures"
          value={installed ? String(captureCounts.total) : '—'}
          detail={
            installed
              ? `${captureCounts.ready} completed · ${captureCounts.notReady} in progress/failed`
              : 'Not installed'
          }
        />
        <SummaryCard
          icon={<HardDrive aria-hidden="true" className="size-4 text-primary" />}
          label="Node groups"
          value={installed ? String(groupCounts.total) : '—'}
          detail={installed ? 'Nodes selected for kernel cache agents' : 'Not installed'}
        />
        <SummaryCard
          icon={<Boxes aria-hidden="true" className="size-4 text-primary" />}
          label="Kernel cache nodes"
          value={installed ? String(nodeCounts.total) : '—'}
          detail={installed ? 'Node agent reports' : 'Not installed'}
        />
      </section>

      {installed === true && (
        <Tabs value={tab} onValueChange={(value) => setTab(value as KernelKind)}>
          <TabsList aria-label="Kernel cache resource kinds">
            <TabsTrigger value="KernelCache">KernelCaches</TabsTrigger>
            <TabsTrigger value="KernelCacheCapture">Captures</TabsTrigger>
            <TabsTrigger value="KernelCacheNodeGroup">Node groups</TabsTrigger>
            <TabsTrigger value="KernelCacheNode">Nodes</TabsTrigger>
          </TabsList>

          <TabsContent value="KernelCache" className="flex flex-col gap-3">
            <SectionHeader
              title="KernelCaches"
              description="Immutable OCI artifacts and the node groups that prepare them."
              action={createLink('KernelCache')}
            />
            <Card>
              <CardContent className="p-0">
                {cacheQuery.isPending && <LoadingRows label="kernel caches" />}
                {cacheQuery.isError && (
                  <div className="p-5">
                    <QueryError
                      error={cacheQuery.error}
                      subject="KernelCaches"
                      onRetry={() => void cacheQuery.refetch()}
                    />
                  </div>
                )}
                {cacheQuery.isSuccess &&
                  (caches.length === 0 ? (
                    <Empty text="No KernelCaches found in this namespace." />
                  ) : (
                    <Table aria-label="KernelCaches">
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead>Name</TableHead>
                          <TableHead>Artifact</TableHead>
                          <TableHead>Mount</TableHead>
                          <TableHead>Node group</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Detail</TableHead>
                          <TableHead>Age</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {caches.map((item) => (
                          <TableRow key={resourceName(item)}>
                            <TableCell className="font-semibold break-all">
                              {resourceName(item)}
                            </TableCell>
                            <TableCell className="max-w-72 break-all font-mono text-xs">
                              {scalar(nested(item.spec, 'artifact', 'imageReference')) || '—'}
                            </TableCell>
                            <TableCell className="text-neutral-dark">
                              {scalar(nested(item.spec, 'mountType')) || 'oci'}
                            </TableCell>
                            <TableCell className="text-neutral-dark">
                              {scalar(nested(item.spec, 'nodeGroupRef', 'name')) || '—'}
                            </TableCell>
                            <TableCell>
                              <StatusBadge resource={item} />
                            </TableCell>
                            <TableCell className="text-neutral-dark">
                              {conditionSummary(item) ||
                                scalar(nested(item.status, 'state')) ||
                                '—'}
                            </TableCell>
                            <TableCell className="text-neutral-dark">{resourceAge(item)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ))}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="KernelCacheCapture" className="flex flex-col gap-3">
            <SectionHeader
              title="KernelCacheCaptures"
              description="Capture sessions for compatible InferenceService workloads."
              action={createLink('KernelCacheCapture')}
            />
            <Card>
              <CardContent className="p-0">
                {captureQuery.isPending && <LoadingRows label="kernel cache captures" />}
                {captureQuery.isError && (
                  <div className="p-5">
                    <QueryError
                      error={captureQuery.error}
                      subject="KernelCacheCaptures"
                      onRetry={() => void captureQuery.refetch()}
                    />
                  </div>
                )}
                {captureQuery.isSuccess &&
                  (captures.length === 0 ? (
                    <Empty text="No KernelCacheCaptures found in this namespace." />
                  ) : (
                    <Table aria-label="KernelCacheCaptures">
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead>Name</TableHead>
                          <TableHead>Source</TableHead>
                          <TableHead>Target image</TableHead>
                          <TableHead>Phase</TableHead>
                          <TableHead>Kernel cache</TableHead>
                          <TableHead>Age</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {captures.map((item) => (
                          <TableRow key={resourceName(item)}>
                            <TableCell className="font-semibold break-all">
                              {resourceName(item)}
                            </TableCell>
                            <TableCell className="text-neutral-dark">
                              {scalar(nested(item.spec, 'sourceRef', 'kind'))}/
                              {scalar(nested(item.spec, 'sourceRef', 'name'))}
                            </TableCell>
                            <TableCell className="max-w-72 break-all font-mono text-xs">
                              {scalar(nested(item.spec, 'targetImage')) || 'Auto'}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={
                                  scalar(nested(item.status, 'phase')) === 'Complete'
                                    ? 'success'
                                    : 'secondary'
                                }
                              >
                                {scalar(nested(item.status, 'phase')) || 'Pending'}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-neutral-dark">
                              {scalar(nested(item.status, 'kernelCacheRef', 'name')) || '—'}
                            </TableCell>
                            <TableCell className="text-neutral-dark">{resourceAge(item)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ))}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="KernelCacheNodeGroup" className="flex flex-col gap-3">
            <SectionHeader
              title="KernelCacheNodeGroups"
              description="Node selectors and tolerations that define the nodes able to prepare kernel caches."
              action={createLink('KernelCacheNodeGroup')}
            />
            <Card>
              <CardContent className="p-0">
                {groupQuery.isPending && <LoadingRows label="kernel cache node groups" />}
                {groupQuery.isError && (
                  <div className="p-5">
                    <QueryError
                      error={groupQuery.error}
                      subject="KernelCacheNodeGroups"
                      onRetry={() => void groupQuery.refetch()}
                    />
                  </div>
                )}
                {groupQuery.isSuccess &&
                  (groups.length === 0 ? (
                    <Empty text="No KernelCacheNodeGroups found." />
                  ) : (
                    <Table aria-label="KernelCacheNodeGroups">
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead>Name</TableHead>
                          <TableHead>Node selector</TableHead>
                          <TableHead>Tolerations</TableHead>
                          <TableHead>Age</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {groups.map((item) => {
                          const selector = asRecord(nested(item.spec, 'nodeSelector'))
                          const tolerations = Array.isArray(nested(item.spec, 'tolerations'))
                            ? (nested(item.spec, 'tolerations') as unknown[])
                            : []
                          return (
                            <TableRow key={resourceName(item)}>
                              <TableCell className="font-semibold break-all">
                                {resourceName(item)}
                              </TableCell>
                              <TableCell className="text-neutral-dark">
                                <div className="flex flex-wrap gap-1">
                                  {Object.entries(selector).map(([key, value]) => (
                                    <Badge key={key} variant="outline">
                                      {key}={scalar(value)}
                                    </Badge>
                                  ))}
                                </div>
                              </TableCell>
                              <TableCell className="text-neutral-dark">
                                {tolerations.length}
                              </TableCell>
                              <TableCell className="text-neutral-dark">
                                {resourceAge(item)}
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  ))}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="KernelCacheNode" className="flex flex-col gap-3">
            <SectionHeader
              title="KernelCacheNodes"
              description="Read-only node agent reports for prepared kernel caches."
            />
            <Card>
              <CardContent className="p-0">
                {nodeQuery.isPending && <LoadingRows label="kernel cache nodes" />}
                {nodeQuery.isError && (
                  <div className="p-5">
                    <QueryError
                      error={nodeQuery.error}
                      subject="KernelCacheNodes"
                      onRetry={() => void nodeQuery.refetch()}
                    />
                  </div>
                )}
                {nodeQuery.isSuccess &&
                  (nodes.length === 0 ? (
                    <Empty text="No KernelCacheNodes found." />
                  ) : (
                    <Table aria-label="KernelCacheNodes">
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead>Node</TableHead>
                          <TableHead>Ready</TableHead>
                          <TableHead>Preparing</TableHead>
                          <TableHead>Errors</TableHead>
                          <TableHead>Pods using</TableHead>
                          <TableHead>Age</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {nodes.map((item) => (
                          <TableRow key={resourceName(item)}>
                            <TableCell className="font-semibold break-all">
                              {resourceName(item)}
                            </TableCell>
                            <TableCell className="text-success">
                              {scalar(nested(item.status, 'counts', 'cachesReady')) || '0'}
                            </TableCell>
                            <TableCell className="text-warning">
                              {scalar(nested(item.status, 'counts', 'cachesPreparing')) || '0'}
                            </TableCell>
                            <TableCell className="text-danger">
                              {scalar(nested(item.status, 'counts', 'cachesError')) || '0'}
                            </TableCell>
                            <TableCell className="text-neutral-dark">
                              {scalar(nested(item.status, 'counts', 'totalPodsUsing')) || '0'}
                            </TableCell>
                            <TableCell className="text-neutral-dark">{resourceAge(item)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ))}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}

function SectionHeader({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 className="text-lg font-bold">{title}</h2>
        <p className="text-sm text-neutral-dark">{description}</p>
      </div>
      {action}
    </div>
  )
}

function Empty({ text }: { text: string }) {
  return <p className="p-6 text-center text-sm text-neutral-dark">{text}</p>
}

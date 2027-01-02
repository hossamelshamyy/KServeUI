// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { Link } from '@tanstack/react-router'
import { Boxes, Database, HardDrive, RefreshCw } from 'lucide-react'
import { useMemo, useState } from 'react'

import { useCatalog, useClusterChecks, useDiscovery, useResourceList } from '@/api/hooks'
import type { KubeResource } from '@/api/types'
import { Alert, Skeleton } from '@/design-system/ui/alert'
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
import { QueryError } from '@/features/common/QueryError'
import { useNamespace } from '@/features/namespaces/NamespaceContext'
import { StatusBadge, CheckStatusBadge } from '@/features/resources/StatusBadge'
import { findKserveResource, normalizeGroup } from '@/lib/catalog'
import { countStatuses, resourceAge, resourceName } from '@/lib/resource'

const CACHE_KINDS = [
  'LocalModelCache',
  'LocalModelNamespaceCache',
  'LocalModelNodeGroup',
  'LocalModelNode',
] as const

type CacheKind = (typeof CACHE_KINDS)[number]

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

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value
    .map((item) => {
      if (typeof item === 'string') {
        return item
      }
      if (typeof item === 'object' && item !== null) {
        const record = item as Record<string, unknown>
        return scalar(record.name ?? record.nodeGroup)
      }
      return ''
    })
    .filter((item) => item !== '')
}

function copies(object: KubeResource): { available: number; failed: number; total: number } {
  const value = nested(object.status, 'copies')
  const record =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  const number = (input: unknown) =>
    typeof input === 'number' && Number.isFinite(input) ? input : 0
  return {
    available: number(record.available),
    failed: number(record.failed),
    total: number(record.total),
  }
}

function localModels(
  object: KubeResource,
): { modelName: string; sourceModelUri: string; nodeGroup: string }[] {
  const models = nested(object.spec, 'localModels')
  if (!Array.isArray(models)) {
    return []
  }
  return models
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => ({
      modelName: scalar(item.modelName),
      sourceModelUri: scalar(item.sourceModelUri),
      nodeGroup: scalar(item.nodeGroup),
    }))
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

export function ModelCachePage() {
  const { namespace } = useNamespace()
  const { data: catalog, isPending: catalogPending } = useCatalog()
  const { data: discovery, isPending: discoveryPending, error: discoveryError } = useDiscovery()
  const { data: checks } = useClusterChecks()

  const entries = useMemo(() => {
    const result = {} as Record<CacheKind, ReturnType<typeof findKserveResource>>
    for (const kind of CACHE_KINDS) {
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
    return CACHE_KINDS.some((kind) => {
      const entry = entries[kind]
      return entry ? available.has(entry.resource) : false
    })
  }, [discovery, entries])

  const cacheQuery = useResourceList(
    entries.LocalModelCache
      ? {
          group: entries.LocalModelCache.group,
          version: entries.LocalModelCache.version,
          resource: entries.LocalModelCache.resource,
        }
      : { group: 'serving.kserve.io', version: 'v1alpha1', resource: 'localmodelcaches' },
    {
      enabled: installed === true,
    },
  )
  const namespaceCacheQuery = useResourceList(
    entries.LocalModelNamespaceCache
      ? {
          group: entries.LocalModelNamespaceCache.group,
          version: entries.LocalModelNamespaceCache.version,
          resource: entries.LocalModelNamespaceCache.resource,
        }
      : { group: 'serving.kserve.io', version: 'v1alpha1', resource: 'localmodelnamespacecaches' },
    {
      namespace,
      enabled: installed === true,
    },
  )
  const groupQuery = useResourceList(
    entries.LocalModelNodeGroup
      ? {
          group: entries.LocalModelNodeGroup.group,
          version: entries.LocalModelNodeGroup.version,
          resource: entries.LocalModelNodeGroup.resource,
        }
      : { group: 'serving.kserve.io', version: 'v1alpha1', resource: 'localmodelnodegroups' },
    {
      enabled: installed === true,
    },
  )
  const nodeQuery = useResourceList(
    entries.LocalModelNode
      ? {
          group: entries.LocalModelNode.group,
          version: entries.LocalModelNode.version,
          resource: entries.LocalModelNode.resource,
        }
      : { group: 'serving.kserve.io', version: 'v1alpha1', resource: 'localmodelnodes' },
    {
      enabled: installed === true,
    },
  )

  const [refreshing, setRefreshing] = useState(false)
  const refreshAll = async () => {
    setRefreshing(true)
    try {
      await Promise.all([
        cacheQuery.refetch(),
        namespaceCacheQuery.refetch(),
        groupQuery.refetch(),
        nodeQuery.refetch(),
      ])
    } finally {
      setRefreshing(false)
    }
  }

  const caches = cacheQuery.data?.items ?? []
  const namespaceCaches = namespaceCacheQuery.data?.items ?? []
  const groups = groupQuery.data?.items ?? []
  const nodes = nodeQuery.data?.items ?? []
  const cacheCounts = countStatuses(caches)
  const namespaceCounts = countStatuses(namespaceCaches)
  const nodesWithModels = nodes.filter((node) => localModels(node).length > 0).length

  const localModelCheck = checks?.checks.find((check) => check.id === 'localmodel')

  const createLink = (kind: CacheKind) => {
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
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (discoveryError) {
    return <QueryError error={discoveryError} subject="LocalModel cache" />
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
            <span className="text-foreground">Model cache</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Local model cache</h1>
          <p className="max-w-3xl text-sm text-neutral-dark">
            Models cached on node groups so pods can load them from local storage instead of
            downloading from remote storage on every start.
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
            <p className="font-semibold">LocalModel cache is not installed in this cluster</p>
            <p>
              Install the KServe v0.21 LocalModel addon (the{' '}
              <code>localmodel-full-install-with-manifests.sh</code> release asset) to enable
              LocalModelCache, LocalModelNamespaceCache, LocalModelNodeGroup and LocalModelNode.
              {localModelCheck?.message ? ` ${localModelCheck.message}` : ''}
            </p>
          </div>
        </Alert>
      )}

      {installed === true && localModelCheck && localModelCheck.status !== 'ok' && (
        <Alert variant={localModelCheck.status === 'error' ? 'danger' : 'warning'}>
          <div className="flex items-start gap-2">
            <CheckStatusBadge status={localModelCheck.status} />
            <div className="flex flex-col gap-0.5">
              <p className="font-semibold">{localModelCheck.title}</p>
              <p>{localModelCheck.message}</p>
            </div>
          </div>
        </Alert>
      )}

      <section
        aria-label="Model cache summary"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <SummaryCard
          icon={<Database aria-hidden="true" className="size-4 text-primary" />}
          label="Model caches"
          value={installed ? String(cacheCounts.total) : '—'}
          detail={
            installed
              ? `${cacheCounts.ready} ready · ${cacheCounts.notReady} not ready`
              : 'Addon not installed'
          }
        />
        <SummaryCard
          icon={<Boxes aria-hidden="true" className="size-4 text-primary" />}
          label="Namespace caches"
          value={installed ? String(namespaceCounts.total) : '—'}
          detail={installed ? `${namespaceCounts.ready} ready` : 'Addon not installed'}
        />
        <SummaryCard
          icon={<HardDrive aria-hidden="true" className="size-4 text-primary" />}
          label="Node groups"
          value={installed ? String(groups.length) : '—'}
          detail={installed ? 'Storage and node selection' : 'Addon not installed'}
        />
        <SummaryCard
          icon={<Boxes aria-hidden="true" className="size-4 text-primary" />}
          label="Nodes with models"
          value={installed ? `${nodesWithModels} / ${nodes.length}` : '—'}
          detail={installed ? 'LocalModelNode agents' : 'Addon not installed'}
        />
      </section>

      {installed === true && (
        <>
          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold">LocalModelCaches</h2>
                <p className="text-sm text-neutral-dark">
                  Cluster-wide model caches. Copy counts are reported by the cache controller.
                </p>
              </div>
              {createLink('LocalModelCache')}
            </div>
            <Card>
              <CardContent className="p-0">
                {cacheQuery.isPending && <LoadingRows label="model caches" />}
                {cacheQuery.isError && (
                  <div className="p-5">
                    <QueryError
                      error={cacheQuery.error}
                      subject="LocalModelCaches"
                      onRetry={() => void cacheQuery.refetch()}
                    />
                  </div>
                )}
                {cacheQuery.isSuccess && (
                  <CacheTable
                    items={caches}
                    showNamespace={false}
                    emptyMessage="No LocalModelCaches found in this cluster."
                  />
                )}
              </CardContent>
            </Card>
          </section>

          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold">LocalModelNamespaceCaches</h2>
                <p className="text-sm text-neutral-dark">
                  Namespaced caches
                  {namespace ? ` in namespace ${namespace}` : ' across all namespaces'}.
                </p>
              </div>
              {createLink('LocalModelNamespaceCache')}
            </div>
            <Card>
              <CardContent className="p-0">
                {namespaceCacheQuery.isPending && <LoadingRows label="namespace caches" />}
                {namespaceCacheQuery.isError && (
                  <div className="p-5">
                    <QueryError
                      error={namespaceCacheQuery.error}
                      subject="LocalModelNamespaceCaches"
                      onRetry={() => void namespaceCacheQuery.refetch()}
                    />
                  </div>
                )}
                {namespaceCacheQuery.isSuccess && (
                  <CacheTable
                    items={namespaceCaches}
                    showNamespace
                    emptyMessage="No LocalModelNamespaceCaches found in this scope."
                  />
                )}
              </CardContent>
            </Card>
          </section>

          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold">LocalModelNodeGroups</h2>
                <p className="text-sm text-neutral-dark">
                  Node membership and per-node storage templates (PersistentVolume and claim).
                </p>
              </div>
              {createLink('LocalModelNodeGroup')}
            </div>
            <Card>
              <CardContent className="p-0">
                {groupQuery.isPending && <LoadingRows label="node groups" />}
                {groupQuery.isError && (
                  <div className="p-5">
                    <QueryError
                      error={groupQuery.error}
                      subject="LocalModelNodeGroups"
                      onRetry={() => void groupQuery.refetch()}
                    />
                  </div>
                )}
                {groupQuery.isSuccess && <NodeGroupTable groups={groups} nodes={nodes} />}
              </CardContent>
            </Card>
          </section>

          <section className="flex flex-col gap-3">
            <div>
              <h2 className="text-lg font-bold">LocalModelNodes</h2>
              <p className="text-sm text-neutral-dark">
                Models each node agent reports as available locally.
              </p>
            </div>
            <Card>
              <CardContent className="p-0">
                {nodeQuery.isPending && <LoadingRows label="local model nodes" />}
                {nodeQuery.isError && (
                  <div className="p-5">
                    <QueryError
                      error={nodeQuery.error}
                      subject="LocalModelNodes"
                      onRetry={() => void nodeQuery.refetch()}
                    />
                  </div>
                )}
                {nodeQuery.isSuccess && <NodeTable nodes={nodes} />}
              </CardContent>
            </Card>
          </section>
        </>
      )}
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

function CacheTable({
  items,
  showNamespace,
  emptyMessage,
}: {
  items: KubeResource[]
  showNamespace: boolean
  emptyMessage: string
}) {
  if (items.length === 0) {
    return <p className="p-6 text-center text-sm text-neutral-dark">{emptyMessage}</p>
  }
  return (
    <Table aria-label="Model caches">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Name</TableHead>
          {showNamespace && <TableHead>Namespace</TableHead>}
          <TableHead>Source model</TableHead>
          <TableHead>Size</TableHead>
          <TableHead>Node groups</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Copies</TableHead>
          <TableHead>Age</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item, index) => {
          const copy = copies(item)
          return (
            <TableRow key={`${item.metadata?.namespace ?? ''}/${resourceName(item)}/${index}`}>
              <TableCell className="font-semibold break-all">{resourceName(item)}</TableCell>
              {showNamespace && (
                <TableCell className="text-neutral-dark">
                  {item.metadata?.namespace ?? '—'}
                </TableCell>
              )}
              <TableCell className="max-w-80 break-all font-mono text-xs">
                {scalar(nested(item.spec, 'sourceModelUri')) || '—'}
              </TableCell>
              <TableCell className="text-neutral-dark">
                {scalar(nested(item.spec, 'modelSize')) || '—'}
              </TableCell>
              <TableCell className="text-neutral-dark">
                {stringList(nested(item.spec, 'nodeGroups')).join(', ') || '—'}
              </TableCell>
              <TableCell>
                <StatusBadge resource={item} />
              </TableCell>
              <TableCell className="text-neutral-dark">
                {copy.available}/{copy.total}
                {copy.failed > 0 && <span className="text-danger"> · {copy.failed} failed</span>}
              </TableCell>
              <TableCell className="text-neutral-dark">{resourceAge(item)}</TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

function NodeGroupTable({ groups, nodes }: { groups: KubeResource[]; nodes: KubeResource[] }) {
  if (groups.length === 0) {
    return (
      <p className="p-6 text-center text-sm text-neutral-dark">No LocalModelNodeGroups found.</p>
    )
  }
  return (
    <Table aria-label="LocalModel node groups">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Name</TableHead>
          <TableHead>Storage limit</TableHead>
          <TableHead>Available</TableHead>
          <TableHead>Used</TableHead>
          <TableHead>Nodes</TableHead>
          <TableHead>Age</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {groups.map((group) => {
          const name = resourceName(group)
          const memberNodes = nodes.filter(
            (node) =>
              node.metadata?.name === name ||
              localModels(node).some((model) => model.nodeGroup === name),
          )
          return (
            <TableRow key={name}>
              <TableCell className="font-semibold break-all">{name}</TableCell>
              <TableCell className="text-neutral-dark">
                {scalar(nested(group.spec, 'storageLimit')) || '—'}
              </TableCell>
              <TableCell className="text-neutral-dark">
                {scalar(nested(group.status, 'available')) || '—'}
              </TableCell>
              <TableCell className="text-neutral-dark">
                {scalar(nested(group.status, 'used')) || '—'}
              </TableCell>
              <TableCell className="text-neutral-dark">{memberNodes.length}</TableCell>
              <TableCell className="text-neutral-dark">{resourceAge(group)}</TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

function NodeTable({ nodes }: { nodes: KubeResource[] }) {
  if (nodes.length === 0) {
    return <p className="p-6 text-center text-sm text-neutral-dark">No LocalModelNodes found.</p>
  }
  return (
    <Table aria-label="LocalModel nodes">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Node</TableHead>
          <TableHead>Models</TableHead>
          <TableHead>Node groups</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Age</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {nodes.map((node) => {
          const models = localModels(node)
          const groupNames = Array.from(
            new Set(models.map((model) => model.nodeGroup).filter(Boolean)),
          )
          return (
            <TableRow key={resourceName(node)}>
              <TableCell className="font-semibold break-all">{resourceName(node)}</TableCell>
              <TableCell className="text-neutral-dark">
                {models.length === 0 ? (
                  'No local models'
                ) : (
                  <ul className="flex flex-col gap-1">
                    {models.slice(0, 4).map((model, index) => (
                      <li key={`${model.nodeGroup}-${model.modelName}-${index}`}>
                        <span className="font-semibold text-foreground">
                          {model.modelName || 'model'}
                        </span>
                        {model.sourceModelUri && (
                          <span className="ml-1 break-all font-mono text-xs">
                            ({model.sourceModelUri})
                          </span>
                        )}
                      </li>
                    ))}
                    {models.length > 4 && <li>+{models.length - 4} more</li>}
                  </ul>
                )}
              </TableCell>
              <TableCell className="text-neutral-dark">
                {groupNames.length > 0 ? groupNames.join(', ') : '—'}
              </TableCell>
              <TableCell>
                <StatusBadge resource={node} />
              </TableCell>
              <TableCell className="text-neutral-dark">{resourceAge(node)}</TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

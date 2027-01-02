// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { Link } from '@tanstack/react-router'
import { Plus, RefreshCw, Recycle } from 'lucide-react'
import { useMemo, useState } from 'react'

import { useCatalog, useDiscovery, useResourceList } from '@/api/hooks'
import type { Gvr, KubeResource } from '@/api/types'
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
import { QueryError } from '@/features/common/QueryError'
import { useNamespace } from '@/features/namespaces/NamespaceContext'
import { StatusBadge } from '@/features/resources/StatusBadge'
import { findKserveResource } from '@/lib/catalog'
import { REUSABLE_EPP_LABEL, readInlineEppConfig, summarizeEppConfig } from '@/lib/epp'
import { resourceAge, resourceName } from '@/lib/resource'

function isReusableEpp(resource: KubeResource): boolean {
  return (
    resource.metadata?.labels?.[REUSABLE_EPP_LABEL] === 'true' ||
    readInlineEppConfig(resource) !== undefined
  )
}

function eppSummary(resource: KubeResource): string {
  const config = readInlineEppConfig(resource)
  return config ? summarizeEppConfig(config).headline : 'No inline EPP configuration'
}

export function EppConfigsPage() {
  const { namespace } = useNamespace()
  const { data: catalog, isPending: catalogPending } = useCatalog()
  const { data: discovery, isPending: discoveryPending } = useDiscovery()
  const entry = findKserveResource(catalog, 'LLMInferenceServiceConfig')
  const discovered = discovery?.resources.find(
    (item) => item.group === 'serving.kserve.io' && item.resource === 'llminferenceserviceconfigs',
  )
  const gvr: Gvr = {
    group: entry?.group ?? 'serving.kserve.io',
    version: discovered?.version ?? entry?.version ?? 'v1alpha2',
    resource: entry?.resource ?? 'llminferenceserviceconfigs',
  }
  const query = useResourceList(gvr, { namespace, enabled: Boolean(entry || discovered) })
  const [refreshing, setRefreshing] = useState(false)
  const items = useMemo(() => (query.data?.items ?? []).filter(isReusableEpp), [query.data])
  const createLink = `/k/${gvr.group}/${gvr.version}/${gvr.resource}/new?kind=epp`

  const refresh = async () => {
    setRefreshing(true)
    try {
      await query.refetch()
    } finally {
      setRefreshing(false)
    }
  }

  if (catalogPending || discoveryPending) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-56 w-full" />
      </div>
    )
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
            <span className="text-foreground">Reusable EPP configurations</span>
          </div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Recycle aria-hidden="true" className="size-5 text-primary" />
            Reusable EPP configurations
          </h1>
          <p className="max-w-4xl text-sm text-neutral-dark">
            Define an Endpoint Picker configuration once as an{' '}
            <code>LLMInferenceServiceConfig</code> and reference it from multiple{' '}
            <code>LLMInferenceService</code> resources through <code>spec.baseRefs</code>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={refreshing}>
            <RefreshCw aria-hidden="true" className={refreshing ? 'animate-spin' : undefined} />
            Refresh
          </Button>
          <Button asChild size="sm">
            <Link to={createLink}>
              <Plus aria-hidden="true" />
              Create reusable EPP
            </Link>
          </Button>
        </div>
      </header>

      <Alert variant="info">
        <div className="flex flex-col gap-1">
          <p className="font-semibold">How to use a reusable EPP configuration</p>
          <p>
            Create a configuration here, then open an LLMInferenceService and add it under{' '}
            <strong>Configuration → Base configurations</strong>. The KServe controller merges the
            referenced inline EPP into the service. Keep service-specific inline EPP overrides empty
            when using the shared configuration.
          </p>
        </div>
      </Alert>

      {query.isError && (
        <QueryError
          error={query.error}
          subject="LLMInferenceServiceConfigs"
          onRetry={() => void query.refetch()}
        />
      )}
      {query.isPending && (
        <Card>
          <CardContent className="flex flex-col gap-3 p-5" aria-busy="true">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-7 w-full" />
            ))}
          </CardContent>
        </Card>
      )}
      {query.isSuccess && (
        <Card>
          <CardHeader>
            <CardTitle>Saved configurations</CardTitle>
            <CardDescription>
              {items.length} reusable EPP configuration{items.length === 1 ? '' : 's'}
              {namespace ? ` in namespace ${namespace}` : ' across all namespaces'}.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {items.length === 0 ? (
              <div className="flex flex-col items-center gap-3 px-6 pb-8 text-center">
                <p className="text-sm text-neutral-dark">
                  No reusable EPP configurations found yet. Create one to reuse the same EPP
                  settings in multiple LLMInferenceServices.
                </p>
                <Button asChild size="sm" variant="outline">
                  <Link to={createLink}>
                    <Plus aria-hidden="true" />
                    Create reusable EPP
                  </Link>
                </Button>
              </div>
            ) : (
              <Table aria-label="Reusable EPP configurations">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Name</TableHead>
                    <TableHead>Namespace</TableHead>
                    <TableHead>EPP summary</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Age</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => {
                    const name = resourceName(item)
                    const itemNamespace = item.metadata?.namespace ?? ''
                    const detailParams = {
                      group: gvr.group,
                      version: gvr.version,
                      resource: gvr.resource,
                      namespace: itemNamespace || '-',
                      name,
                    }
                    return (
                      <TableRow key={`${itemNamespace}/${name}`}>
                        <TableCell>
                          <Link
                            to="/k/$group/$version/$resource/n/$namespace/$name"
                            params={detailParams}
                            className="font-semibold text-primary hover:underline"
                          >
                            {name}
                          </Link>
                          {item.metadata?.labels?.[REUSABLE_EPP_LABEL] === 'true' && (
                            <Badge variant="secondary" className="ml-2">
                              Reusable EPP
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-neutral-dark">{itemNamespace || '—'}</TableCell>
                        <TableCell className="max-w-md text-sm text-neutral-dark">
                          {eppSummary(item)}
                        </TableCell>
                        <TableCell>
                          <StatusBadge resource={item} />
                        </TableCell>
                        <TableCell className="text-neutral-dark">{resourceAge(item)}</TableCell>
                        <TableCell className="text-right">
                          <Button asChild variant="outline" size="sm">
                            <Link
                              to="/k/$group/$version/$resource/n/$namespace/$name/edit"
                              params={detailParams}
                              search={{ kind: 'epp' }}
                            >
                              Edit EPP
                            </Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

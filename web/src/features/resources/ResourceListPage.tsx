// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { Link, useParams } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Plus, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'

import { useCatalog, useDiscovery, useResourceList } from '@/api/hooks'
import { namespaceSegment, type Gvr, type KubeResource } from '@/api/types'
import { useWatch } from '@/api/watch'
import { Alert, Skeleton } from '@/design-system/ui/alert'
import { Badge } from '@/design-system/ui/badge'
import { Button } from '@/design-system/ui/button'
import { Card, CardContent } from '@/design-system/ui/card'
import { Input, Label } from '@/design-system/ui/input'
import { QueryError } from '@/features/common/QueryError'
import { useAuth } from '@/features/auth/AuthContext'
import { canDo } from '@/features/auth/permissions'
import { useNamespace } from '@/features/namespaces/NamespaceContext'
import {
  findCatalogResource,
  findDiscovered,
  isClusterScoped,
  isSystemManagedKind,
  sectionForResource,
} from '@/lib/catalog'
import { groupSegment } from '@/api/types'
import { ResourceTable } from './ResourceTable'

/** Lists one resource kind with namespace, label selector, sorting and live updates. */
export function ResourceListPage() {
  const params = useParams({ strict: false }) as
    { group: string; version: string; resource: string } | undefined
  const queryClient = useQueryClient()
  const { namespace } = useNamespace()

  const gvr = useMemo<Gvr>(
    () => ({
      group: params?.group === 'core' ? '' : (params?.group ?? ''),
      version: params?.version ?? '',
      resource: params?.resource ?? '',
    }),
    [params?.group, params?.version, params?.resource],
  )

  const { data: catalog } = useCatalog()
  const { data: discovery } = useDiscovery()
  const entry = findCatalogResource(catalog, gvr)
  const discovered = findDiscovered(discovery, gvr.group, gvr.resource)
  const clusterScoped = isClusterScoped(entry, discovered)
  const section = sectionForResource(catalog, gvr)
  const auth = useAuth()
  const targetRulesNamespace = clusterScoped ? 'default' : namespace || 'default'
  const rulesCurrent = auth.rulesNamespace === targetRulesNamespace
  const resourceKind = entry?.kind ?? discovered?.kind ?? gvr.resource
  const systemManaged = isSystemManagedKind(resourceKind)
  const creatable = Boolean(entry || discovered) && !systemManaged
  const canCreate =
    creatable &&
    rulesCurrent &&
    auth.rulesStatus !== 'error' &&
    canDo(auth.resourceRules, 'create', gvr.group, gvr.resource)
  const createHint = !rulesCurrent
    ? `Checking permissions for namespace ${targetRulesNamespace}…`
    : auth.rulesStatus === 'error'
      ? `Could not check permissions for namespace ${targetRulesNamespace}.`
      : `Create is disabled: your user needs the "create" verb on ${
          gvr.group === '' ? 'core' : gvr.group
        }/${gvr.resource} in namespace ${targetRulesNamespace}.`

  // If a permission refresh was missed (for example during the first login),
  // retry it when this page needs rules for another namespace.
  useEffect(() => {
    if (auth.status !== 'authenticated') {
      return
    }
    if (auth.rulesNamespace !== targetRulesNamespace && auth.rulesStatus !== 'loading') {
      void auth.refreshRules(targetRulesNamespace)
    }
  }, [auth.status, auth.rulesNamespace, auth.rulesStatus, auth.refreshRules, targetRulesNamespace])

  const [labelInput, setLabelInput] = useState('')
  const [labelSelector, setLabelSelector] = useState('')

  const effectiveNamespace = clusterScoped ? '' : namespace
  const query = useResourceList(gvr, {
    namespace: effectiveNamespace,
    labelSelector,
    enabled: gvr.version !== '' && gvr.resource !== '',
  })

  useWatch(
    {
      group: gvr.group,
      version: gvr.version,
      resource: gvr.resource,
      namespace: effectiveNamespace || undefined,
      labelSelector: labelSelector || undefined,
      enabled: gvr.version !== '' && gvr.resource !== '',
    },
    () => {
      // Any change: refresh the list (and the detail pages cached for it).
      void queryClient.invalidateQueries({
        queryKey: ['resource-list', gvr.group, gvr.version, gvr.resource],
      })
    },
  )

  const renderName = useCallback(
    (row: KubeResource) => {
      const rowNamespace = row.metadata?.namespace ?? ''
      const name = row.metadata?.name ?? ''
      return (
        <Link
          to="/k/$group/$version/$resource/n/$namespace/$name"
          params={{
            group: groupSegment(gvr.group),
            version: gvr.version,
            resource: gvr.resource,
            namespace: namespaceSegment(rowNamespace),
            name,
          }}
          className="font-semibold text-primary hover:underline"
        >
          {name}
        </Link>
      )
    },
    [gvr.group, gvr.resource, gvr.version],
  )

  const handleFilter = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setLabelSelector(labelInput.trim())
  }

  const kind = resourceKind
  const items = query.data?.items ?? []
  const showNamespace = !clusterScoped && namespace === ''

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-2">
        {section && (
          <p className="text-xs font-semibold tracking-wide text-neutral-dark uppercase">
            {section.title}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">{kind}</h1>
            <Badge variant="secondary">
              {gvr.group === '' ? 'core' : gvr.group}/{gvr.version}
            </Badge>
            {clusterScoped && <Badge variant="outline">Cluster-scoped</Badge>}
          </div>
          {creatable && (
            <Button
              asChild={canCreate}
              size="sm"
              disabled={!canCreate}
              title={canCreate ? undefined : createHint}
            >
              {canCreate ? (
                <Link
                  to="/k/$group/$version/$resource/new"
                  params={{
                    group: groupSegment(gvr.group),
                    version: gvr.version,
                    resource: gvr.resource,
                  }}
                >
                  <Plus aria-hidden="true" />
                  Create {kind}
                </Link>
              ) : (
                <>
                  <Plus aria-hidden="true" />
                  Create {kind}
                </>
              )}
            </Button>
          )}
        </div>
        {systemManaged && (
          <p className="text-xs text-neutral-dark">
            This resource is created and updated by the KernelCache node agent and is read-only.
          </p>
        )}
        {creatable && !canCreate && <p className="text-xs text-neutral-dark">{createHint}</p>}
        {(entry?.description || (!entry && discovered)) && (
          <p className="max-w-3xl text-sm text-neutral-dark">
            {entry?.description ??
              `Custom resource ${discovered?.kind ?? kind} from ${gvr.group}/${gvr.version}. Edit it as YAML; no schema-driven form is embedded for this CRD.`}
          </p>
        )}
      </header>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <form onSubmit={handleFilter} className="flex flex-wrap items-end gap-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="label-selector" className="text-xs text-neutral-dark">
              Label selector
            </Label>
            <Input
              id="label-selector"
              value={labelInput}
              onChange={(event) => setLabelInput(event.target.value)}
              placeholder="app=my-model"
              className="h-8 w-60 text-xs"
              spellCheck={false}
            />
          </div>
          <Button type="submit" variant="outline" size="sm">
            Filter
          </Button>
          {labelSelector && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setLabelInput('')
                setLabelSelector('')
              }}
            >
              Clear filter
            </Button>
          )}
        </form>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          <RefreshCw aria-hidden="true" className={query.isFetching ? 'animate-spin' : undefined} />
          Refresh
        </Button>
      </div>

      {query.isPending && (
        <Card>
          <CardContent
            className="flex flex-col gap-3 p-5"
            aria-busy="true"
            aria-label={`Loading ${kind}`}
          >
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} className="h-7 w-full" />
            ))}
          </CardContent>
        </Card>
      )}

      {query.isError && (
        <QueryError error={query.error} subject={kind} onRetry={() => void query.refetch()} />
      )}

      {query.isSuccess && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm text-neutral-dark">
            <span>
              {items.length} {items.length === 1 ? 'resource' : 'resources'}
              {!clusterScoped && namespace ? ` in namespace ${namespace}` : ''}
            </span>
            {labelSelector && <Badge variant="outline">label: {labelSelector}</Badge>}
            <span className="sr-only" aria-live="polite">
              {items.length} resources loaded
            </span>
          </div>
          <Card>
            <CardContent className="p-0">
              <ResourceTable
                rows={items}
                kind={kind}
                showNamespace={showNamespace}
                renderName={renderName}
                emptyMessage={
                  gvr.group === 'serving.kserve.io'
                    ? `No ${kind} resources found${namespace ? ` in namespace ${namespace}` : ''}.`
                    : `No ${kind} resources found in this cluster.`
                }
              />
            </CardContent>
          </Card>
        </>
      )}

      {query.isSuccess && query.isFetching && (
        <Alert variant="info" className="sr-only" aria-live="polite">
          Refreshing {kind}
        </Alert>
      )}
    </div>
  )
}

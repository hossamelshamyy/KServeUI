// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { Check, Copy, RefreshCw, Trash2 } from 'lucide-react'
import * as yaml from 'js-yaml'
import { useEffect, useMemo, useState } from 'react'

import { api } from '@/api/client'
import { ApiError, errorMessage } from '@/api/errors'
import { useCatalog, useResource } from '@/api/hooks'
import { groupSegment, namespaceSegment, type Gvr, type KubeResource } from '@/api/types'
import { useWatch } from '@/api/watch'
import { Alert, Skeleton } from '@/design-system/ui/alert'
import { Badge } from '@/design-system/ui/badge'
import { Button } from '@/design-system/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/design-system/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/design-system/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/design-system/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/design-system/ui/tabs'
import { useAuth } from '@/features/auth/AuthContext'
import { canDo } from '@/features/auth/permissions'
import { QueryError } from '@/features/common/QueryError'
import { findCatalogResource, sectionForResource } from '@/lib/catalog'
import { getConditions, resourceAge, resourceUrl } from '@/lib/resource'
import { MetricsPanel } from '@/features/metrics/MetricsPanel'
import { PlaygroundPanel } from '@/features/playground/PlaygroundPanel'
import { EventsTable } from './EventsTable'
import { ResourceActions } from './ResourceActions'
import { OwnedResourcesPanel } from './OwnedResourcesPanel'
import { StatusBadge } from './StatusBadge'

function nested(value: unknown, ...keys: string[]): unknown {
  let current: unknown = value
  for (const key of keys) {
    if (typeof current !== 'object' || current === null) {
      return undefined
    }
    current = (current as Record<string, unknown>)[key]
  }
  return current
}

function summaryRows(kind: string, resource: KubeResource): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = []
  const push = (label: string, value: unknown) => {
    if (typeof value === 'string' && value !== '') {
      rows.push({ label, value })
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      rows.push({ label, value: String(value) })
    }
  }
  const url = resourceUrl(resource)
  if (url) {
    push('URL', url)
  }
  if (kind === 'InferenceService') {
    const format = nested(resource.spec, 'predictor', 'model', 'modelFormat') as
      { name?: unknown; version?: unknown } | undefined
    push(
      'Model format',
      [format?.name, format?.version]
        .filter((part): part is string => typeof part === 'string' && part !== '')
        .join(' '),
    )
    push('Storage URI', nested(resource.spec, 'predictor', 'model', 'storageUri'))
    push('Runtime', nested(resource.spec, 'predictor', 'model', 'runtime'))
    push('Replicas', nested(resource.spec, 'predictor', 'replicas'))
    push('Canary traffic %', nested(resource.spec, 'predictor', 'canaryTrafficPercent'))
  } else if (kind === 'LLMInferenceService') {
    push('Model URI', nested(resource.spec, 'model', 'uri'))
    push('Replicas', nested(resource.spec, 'predictor', 'replicas'))
  } else if (kind === 'InferenceGraph') {
    const nodes = nested(resource.spec, 'nodes')
    if (typeof nodes === 'object' && nodes !== null) {
      rows.push({ label: 'Nodes', value: String(Object.keys(nodes).length) })
    }
  } else if (kind === 'TrainedModel') {
    push('InferenceService', nested(resource.spec, 'inferenceService'))
  }
  return rows
}

export function ResourceDetailPage() {
  const params = useParams({ strict: false }) as
    | { group: string; version: string; resource: string; namespace: string; name: string }
    | undefined
  const queryClient = useQueryClient()

  const gvr = useMemo<Gvr>(
    () => ({
      group: params?.group === 'core' ? '' : (params?.group ?? ''),
      version: params?.version ?? '',
      resource: params?.resource ?? '',
    }),
    [params?.group, params?.version, params?.resource],
  )
  const namespace = params?.namespace === '-' ? '' : (params?.namespace ?? '')
  const name = params?.name ?? ''

  const { data: catalog } = useCatalog()
  const entry = findCatalogResource(catalog, gvr)
  const section = sectionForResource(catalog, gvr)
  const kind = entry?.kind ?? gvr.resource

  const query = useResource(gvr, namespace, name)
  const auth = useAuth()
  const navigate = useNavigate()
  const { status: authStatus, rulesNamespace: currentRulesNamespace, refreshRules } = auth
  const targetRulesNamespace = namespace || 'default'
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  // Permissions depend on the namespace. Refresh the rules for the namespace
  // of the displayed object when needed.
  useEffect(() => {
    if (authStatus === 'authenticated' && currentRulesNamespace !== targetRulesNamespace) {
      void refreshRules(namespace)
    }
  }, [authStatus, currentRulesNamespace, refreshRules, namespace, targetRulesNamespace])

  const rulesCurrent = currentRulesNamespace === targetRulesNamespace
  const canDelete = rulesCurrent && canDo(auth.resourceRules, 'delete', gvr.group, gvr.resource)
  const deletePermissionHint = `Delete is disabled: your user needs the "delete" verb on ${
    gvr.group === '' ? 'core' : gvr.group
  }/${gvr.resource}${namespace ? ` in namespace ${namespace}` : ''}.`

  useWatch(
    {
      group: gvr.group,
      version: gvr.version,
      resource: gvr.resource,
      namespace: namespace || undefined,
      enabled: gvr.version !== '' && gvr.resource !== '',
    },
    () => {
      void queryClient.invalidateQueries({
        queryKey: ['resource', gvr.group, gvr.version, gvr.resource, namespace, name],
      })
      void queryClient.invalidateQueries({
        queryKey: ['owned', gvr.group, gvr.version, gvr.resource, namespace, name],
      })
      void queryClient.invalidateQueries({ queryKey: ['events', namespace, name] })
    },
  )

  const resource = query.data
  const notFound = query.error instanceof ApiError && query.error.isNotFound

  const handleDelete = async () => {
    setDeleting(true)
    setDeleteError(null)
    try {
      await api.delete(
        `/resources/${groupSegment(gvr.group)}/${gvr.version}/${gvr.resource}/${namespaceSegment(namespace)}/${encodeURIComponent(name)}`,
      )
      setDeleteOpen(false)
      await queryClient.invalidateQueries({
        queryKey: ['resource-list', gvr.group, gvr.version, gvr.resource],
      })
      void navigate({
        to: '/k/$group/$version/$resource',
        params: {
          group: groupSegment(gvr.group),
          version: gvr.version,
          resource: gvr.resource,
        },
      })
    } catch (error) {
      setDeleteError(errorMessage(error))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-2">
        {section && (
          <p className="text-xs font-semibold tracking-wide text-neutral-dark uppercase">
            {section.title}
          </p>
        )}
        <div className="flex items-center gap-2 text-sm text-neutral-dark">
          <Link
            to="/k/$group/$version/$resource"
            params={{
              group: groupSegment(gvr.group),
              version: gvr.version,
              resource: gvr.resource,
            }}
            className="hover:text-primary hover:underline"
          >
            {kind}
          </Link>
          <span aria-hidden="true">/</span>
          <span className="truncate text-foreground">{name}</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight break-all">{name}</h1>
            {resource && <StatusBadge resource={resource} />}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {resource && (
              <ResourceActions
                gvr={gvr}
                kind={kind}
                namespace={namespace}
                name={name}
                resource={resource}
              />
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw
                aria-hidden="true"
                className={query.isFetching ? 'animate-spin' : undefined}
              />
              Refresh
            </Button>
            {resource && (
              <Button
                variant="outline"
                size="sm"
                disabled={!canDelete}
                onClick={() => {
                  setDeleteError(null)
                  setDeleteOpen(true)
                }}
              >
                <Trash2 aria-hidden="true" />
                Delete
              </Button>
            )}
          </div>
        </div>
        {resource && !canDelete && (
          <p className="text-xs text-neutral-dark">{deletePermissionHint}</p>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-dark">
          <Badge variant="secondary">{kind}</Badge>
          <span>
            {gvr.group === '' ? 'core' : gvr.group}/{gvr.version}
          </span>
          {namespace && <span>Namespace {namespace}</span>}
          {resource?.metadata?.creationTimestamp && (
            <span>Created {resourceAge(resource)} ago</span>
          )}
        </div>
      </header>

      {query.isPending && (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label={`Loading ${name}`}>
          <Skeleton className="h-9 w-72" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      )}

      {query.isError && notFound && (
        <Card>
          <CardContent className="flex flex-col items-start gap-3 p-8">
            <h2 className="text-lg font-bold">Not found</h2>
            <p className="text-sm text-neutral-dark">
              {kind} “{name}” does not exist{namespace ? ` in namespace ${namespace}` : ''}, or it
              was deleted.
            </p>
            <Button asChild variant="outline" size="sm">
              <Link
                to="/k/$group/$version/$resource"
                params={{
                  group: groupSegment(gvr.group),
                  version: gvr.version,
                  resource: gvr.resource,
                }}
              >
                Back to {kind}
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {query.isError && !notFound && (
        <QueryError error={query.error} subject={name} onRetry={() => void query.refetch()} />
      )}

      {query.isSuccess && resource && (
        <Tabs defaultValue="overview">
          <TabsList aria-label="Resource sections">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="yaml">YAML</TabsTrigger>
            <TabsTrigger value="events">Events</TabsTrigger>
            <TabsTrigger value="workloads">Workloads and pods</TabsTrigger>
            {(kind === 'InferenceService' || kind === 'LLMInferenceService') && (
              <>
                <TabsTrigger value="playground">Playground</TabsTrigger>
                <TabsTrigger value="metrics">Metrics</TabsTrigger>
              </>
            )}
          </TabsList>
          <TabsContent value="overview">
            <OverviewTab kind={kind} resource={resource} />
          </TabsContent>
          <TabsContent value="yaml">
            <YamlTab resource={resource} />
          </TabsContent>
          <TabsContent value="events">
            <EventsTable namespace={namespace} name={name} kind={kind} />
          </TabsContent>
          <TabsContent value="workloads">
            <OwnedResourcesPanel gvr={gvr} namespace={namespace} name={name} />
          </TabsContent>
          {(kind === 'InferenceService' || kind === 'LLMInferenceService') && resource && (
            <>
              <TabsContent value="playground">
                <PlaygroundPanel gvr={gvr} kind={kind} namespace={namespace} name={name} />
              </TabsContent>
              <TabsContent value="metrics">
                <MetricsPanel
                  gvr={gvr}
                  kind={kind}
                  namespace={namespace}
                  name={name}
                  resource={resource}
                />
              </TabsContent>
            </>
          )}
        </Tabs>
      )}

      <Dialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!deleting) {
            setDeleteOpen(open)
            if (!open) {
              setDeleteError(null)
            }
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Delete {kind} “{name}”?
            </DialogTitle>
            <DialogDescription>
              This permanently deletes the {kind}
              {namespace ? ` from namespace ${namespace}` : ''}. Workloads and services KServe
              created for it may be removed as well.
            </DialogDescription>
          </DialogHeader>
          {deleteError && <Alert variant="danger">{deleteError}</Alert>}
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={deleting}
              onClick={() => setDeleteOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function conditionVariant(status: string | undefined): 'success' | 'danger' | 'secondary' {
  if (status === 'True') {
    return 'success'
  }
  if (status === 'False') {
    return 'danger'
  }
  return 'secondary'
}

function OverviewTab({ kind, resource }: { kind: string; resource: KubeResource }) {
  const conditions = getConditions(resource)
  const rows = summaryRows(kind, resource)
  const labels = resource.metadata?.labels ?? {}
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Status</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            {conditions.length === 0 ? (
              <p className="text-sm text-neutral-dark">No conditions reported yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <Table aria-label="Conditions">
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Type</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Reason</TableHead>
                      <TableHead>Message</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {conditions.map((condition, index) => (
                      <TableRow key={`${condition.type ?? 'condition'}-${index}`}>
                        <TableCell className="align-top font-semibold whitespace-nowrap">
                          {condition.type ?? '—'}
                        </TableCell>
                        <TableCell className="align-top">
                          <Badge variant={conditionVariant(condition.status)}>
                            {condition.status ?? 'Unknown'}
                          </Badge>
                        </TableCell>
                        <TableCell className="align-top whitespace-nowrap text-neutral-dark">
                          {condition.reason ?? '—'}
                        </TableCell>
                        <TableCell className="max-w-[26rem] align-top break-words text-neutral-dark">
                          {condition.message ?? '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Summary</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 pt-0">
            <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-2 text-sm">
              {rows.map((row) => (
                <div key={row.label} className="contents">
                  <dt className="text-neutral-dark">{row.label}</dt>
                  <dd className="break-all">{row.value}</dd>
                </div>
              ))}
              <dt className="text-neutral-dark">Namespace</dt>
              <dd>{resource.metadata?.namespace ?? '—'}</dd>
              <dt className="text-neutral-dark">Created</dt>
              <dd>
                {resource.metadata?.creationTimestamp
                  ? `${new Date(resource.metadata.creationTimestamp).toLocaleString()} (${resourceAge(resource)} ago)`
                  : '—'}
              </dd>
            </dl>
            {Object.keys(labels).length > 0 && (
              <div className="flex flex-col gap-1.5">
                <p className="text-xs font-semibold tracking-wide text-neutral-dark uppercase">
                  Labels
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(labels).map(([key, value]) => (
                    <Badge key={key} variant="secondary" className="normal-case">
                      {key}={value}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Spec</CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          <pre className="max-h-96 overflow-auto rounded-control bg-code-bg p-3 font-mono text-xs text-code-text">
            {JSON.stringify(resource.spec ?? {}, null, 2)}
          </pre>
        </CardContent>
      </Card>
    </div>
  )
}

function YamlTab({ resource }: { resource: KubeResource }) {
  const [copied, setCopied] = useState(false)
  const text = useMemo(
    () => yaml.dump(resource, { noRefs: true, lineWidth: 120, sortKeys: false }),
    [resource],
  )

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard access can be denied; the YAML stays selectable.
    }
  }

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>YAML</CardTitle>
        <Button variant="outline" size="sm" onClick={() => void copy()}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </CardHeader>
      <CardContent className="pt-0">
        <pre className="max-h-[65vh] overflow-auto rounded-control bg-code-bg p-3 font-mono text-xs text-code-text">
          {text}
        </pre>
      </CardContent>
    </Card>
  )
}

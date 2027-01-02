// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useRouterState, useSearch } from '@tanstack/react-router'
import * as yaml from 'js-yaml'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { api } from '@/api/client'
import { ApiError, errorMessage } from '@/api/errors'
import { useCRDs, useCatalog, useDiscovery, useOwned, useResource, useSchema } from '@/api/hooks'
import {
  groupSegment,
  namespaceSegment,
  type Gvr,
  type KubeResource,
  type RecreateWorkloadsResponse,
  type ValidateResult,
} from '@/api/types'
import { Alert, Skeleton } from '@/design-system/ui/alert'
import { Badge } from '@/design-system/ui/badge'
import { Button } from '@/design-system/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/design-system/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/design-system/ui/dialog'
import { Textarea } from '@/design-system/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/design-system/ui/tabs'
import { QueryError } from '@/features/common/QueryError'
import { useNamespace } from '@/features/namespaces/NamespaceContext'
import {
  findCatalogResource,
  findDiscovered,
  isSystemManagedKind,
  sectionForResource,
} from '@/lib/catalog'
import { compileResourceSchema, toAjvSchema } from '@/lib/kubernetesSchema'
import {
  explainKubeError,
  immutableSelectorRemediation,
  isImmutableSelectorError,
} from '@/lib/kubeErrors'
import { overlayFor, reusableEppOverlay } from '@/lib/overlays'
import { detectTransitions } from '@/lib/transitions'
import { GenericResourceForm } from './GenericResourceForm'
import { PrefillCompatibilityNotice } from './PrefillCompatibilityNotice'
import { SchemaForm } from './SchemaForm'
import {
  errorsByField,
  isJsonObject,
  issueToPath,
  removeAtPath,
  setAtPath,
  type JsonObject,
  type PathSegment,
} from '@/lib/schemaPath'

interface AjvErrorLike {
  instancePath?: string
  keyword?: string
  params?: Record<string, unknown>
  message?: string
}

function prepareClone(object: Record<string, unknown>, kind: string): void {
  const metadata = isJsonObject(object.metadata) ? { ...object.metadata } : {}
  for (const key of [
    'uid',
    'resourceVersion',
    'generation',
    'creationTimestamp',
    'deletionTimestamp',
    'managedFields',
    'ownerReferences',
    'selfLink',
  ]) {
    delete metadata[key]
  }
  if (typeof metadata.name === 'string' && metadata.name !== '') {
    metadata.name = `${metadata.name}-copy`
  }
  if (isJsonObject(metadata.annotations)) {
    const annotations: JsonObject = { ...metadata.annotations }
    delete annotations['kubectl.kubernetes.io/last-applied-configuration']
    if (Object.keys(annotations).length > 0) {
      metadata.annotations = annotations
    } else {
      delete metadata.annotations
    }
  }
  object.metadata = metadata
  delete object.status
  if (kind === 'InferenceService' && isJsonObject(object.spec)) {
    delete object.spec.canary
  }
}

function collectionPath(gvr: Gvr): string {
  return `/resources/${groupSegment(gvr.group)}/${gvr.version}/${gvr.resource}`
}

function itemPath(gvr: Gvr, namespace: string, name: string): string {
  return `${collectionPath(gvr)}/${namespaceSegment(namespace)}/${encodeURIComponent(name)}`
}

/**
 * Routes for catalog resources use the schema-driven form. Other installed
 * CRDs fall back to a YAML-only form backed by server-side dry-run validation.
 */
export function ResourceFormPage() {
  const params = useParams({ strict: false }) as
    | { group?: string; version?: string; resource?: string; namespace?: string; name?: string }
    | undefined
  const search = useSearch({ strict: false }) as
    { clone?: string; namespace?: string; kind?: string } | undefined
  const locationState = useRouterState({ select: (state) => state.location.state }) as
    { cloneObject?: Record<string, unknown> } | undefined
  const { namespace: selectedNamespace } = useNamespace()
  const { data: catalog, isPending: catalogPending } = useCatalog()
  const { data: discovery, isPending: discoveryPending } = useDiscovery()
  const { data: crdList, isPending: crdsPending } = useCRDs()

  const gvr: Gvr = {
    group: params?.group === 'core' ? '' : (params?.group ?? ''),
    version: params?.version ?? '',
    resource: params?.resource ?? '',
  }
  const entry = findCatalogResource(catalog, gvr)

  if (catalogPending) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading form">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-10 w-80" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }
  if (entry?.kserve) {
    if (isSystemManagedKind(entry.kind)) {
      return (
        <div className="flex flex-col gap-4">
          <h1 className="text-2xl font-bold tracking-tight">{entry.kind} is read-only</h1>
          <Alert variant="info">
            {entry.kind} objects are created and updated by the KernelCache node agent. They cannot
            be created or edited from the UI.
          </Alert>
        </div>
      )
    }
    return <CatalogResourceForm profile={search?.kind === 'epp' ? 'epp' : undefined} />
  }
  if (discoveryPending || crdsPending) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading form">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-10 w-80" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  const discovered = findDiscovered(discovery, gvr.group, gvr.resource)
  const crd = crdList?.crds.find(
    (item) => item.group === (gvr.group || 'core') && item.plural === gvr.resource,
  )
  if (!discovered && !crd) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold tracking-tight">Unknown resource</h1>
        <Alert variant="danger">
          {gvr.resource || 'This resource'} in version {gvr.version || 'unknown'} is neither part of
          the KServe catalog nor an installed CustomResourceDefinition.
        </Alert>
      </div>
    )
  }

  const isEdit = Boolean(params?.name && params?.namespace)
  const editNamespace = params?.namespace === '-' ? '' : (params?.namespace ?? '')
  const editName = params?.name ?? ''
  const cloneName =
    !isEdit && typeof search?.clone === 'string' && search.clone !== '' ? search.clone : undefined
  const cloneNamespace =
    typeof search?.namespace === 'string' && search.namespace !== ''
      ? search.namespace
      : selectedNamespace || 'default'
  const defaultNamespace = selectedNamespace || 'default'
  const cloneObject =
    !isEdit && cloneName && locationState?.cloneObject && isJsonObject(locationState.cloneObject)
      ? locationState.cloneObject
      : undefined
  const kind = discovered?.kind ?? crd?.kind ?? gvr.resource
  if (isSystemManagedKind(kind)) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold tracking-tight">{kind} is read-only</h1>
        <Alert variant="info">
          {kind} objects are created and updated by the KernelCache node agent. They cannot be
          created or edited from the UI.
        </Alert>
      </div>
    )
  }
  const namespaced = discovered ? discovered.namespaced : crd?.scope !== 'Cluster'
  const version = discovered?.version ?? crd?.preferredVersion ?? gvr.version
  const apiVersion = gvr.group === '' ? version : `${gvr.group}/${version}`

  return (
    <GenericResourceForm
      gvr={{ ...gvr, version }}
      kind={kind}
      apiVersion={apiVersion}
      namespaced={namespaced}
      isEdit={isEdit}
      editNamespace={editNamespace}
      editName={editName}
      cloneName={cloneName}
      cloneObject={cloneObject}
      cloneNamespace={cloneNamespace}
      defaultNamespace={defaultNamespace}
    />
  )
}

function CatalogResourceForm({ profile }: { profile?: 'epp' }) {
  const params = useParams({ strict: false }) as
    | { group?: string; version?: string; resource?: string; namespace?: string; name?: string }
    | undefined
  const search = useSearch({ strict: false }) as
    { clone?: string; namespace?: string; kind?: string } | undefined
  const locationState = useRouterState({ select: (state) => state.location.state }) as
    { cloneObject?: Record<string, unknown> } | undefined
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { namespace: selectedNamespace } = useNamespace()

  const gvr: Gvr = {
    group: params?.group === 'core' ? '' : (params?.group ?? ''),
    version: params?.version ?? '',
    resource: params?.resource ?? '',
  }
  const isEdit = Boolean(params?.name && params?.namespace)
  const editNamespace = params?.namespace === '-' ? '' : (params?.namespace ?? '')
  const editName = params?.name ?? ''
  const cloneName =
    !isEdit && typeof search?.clone === 'string' && search.clone !== '' ? search.clone : undefined
  const cloneNamespace =
    typeof search?.namespace === 'string' && search.namespace !== ''
      ? search.namespace
      : selectedNamespace || 'default'
  const defaultNamespace = selectedNamespace || 'default'
  const cloneObject =
    !isEdit && cloneName && locationState?.cloneObject && isJsonObject(locationState.cloneObject)
      ? locationState.cloneObject
      : undefined

  const { data: catalog, isPending: catalogPending } = useCatalog()
  const entry = findCatalogResource(catalog, gvr)
  const name = entry?.kind ?? gvr.resource
  const section = sectionForResource(catalog, gvr)
  const namespaced = entry ? entry.scope !== 'Cluster' : true
  const overlay = profile === 'epp' ? reusableEppOverlay : overlayFor(entry?.kind)

  const schemaQuery = useSchema(entry)
  const schema = schemaQuery.data?.openAPIV3Schema as JsonObject | undefined
  const sourceQuery = useResource(
    gvr,
    isEdit ? editNamespace : cloneNamespace,
    isEdit ? editName : (cloneName ?? ''),
    { enabled: Boolean(entry) && (isEdit || (Boolean(cloneName) && !cloneObject)) },
  )

  const [values, setValues] = useState<Record<string, unknown> | null>(null)
  const [original, setOriginal] = useState<Record<string, unknown> | null>(null)
  const [recreateOpen, setRecreateOpen] = useState(false)
  const [recreating, setRecreating] = useState(false)
  const [recreateError, setRecreateError] = useState<string | null>(null)
  const [migrationWarnings, setMigrationWarnings] = useState<string[]>([])
  const ownedQuery = useOwned(gvr, editNamespace, editName, {
    enabled: isEdit && recreateOpen,
  })
  const initializedRef = useRef<string | null>(null)
  const identity = `${profile ?? 'default'}:${isEdit ? 'edit' : 'create'}:${editNamespace}:${editName}:${cloneName ?? ''}:${cloneNamespace}:${entry?.kind ?? ''}:${defaultNamespace}`

  useEffect(() => {
    if (!entry || !schema || initializedRef.current === identity) {
      return
    }
    if (isEdit || cloneName) {
      if (cloneName && cloneObject) {
        const copy = JSON.parse(JSON.stringify(cloneObject)) as Record<string, unknown>
        prepareClone(copy, entry.kind)
        initializedRef.current = identity
        setOriginal(null)
        setValues(copy)
        return
      }
      if (!sourceQuery.data) {
        return
      }
      const copy = JSON.parse(JSON.stringify(sourceQuery.data)) as Record<string, unknown>
      if (cloneName) {
        prepareClone(copy, entry.kind)
      }
      initializedRef.current = identity
      setOriginal(
        isEdit ? (JSON.parse(JSON.stringify(sourceQuery.data)) as Record<string, unknown>) : null,
      )
      setValues(copy)
      return
    }
    initializedRef.current = identity
    setOriginal(null)
    setValues({
      apiVersion: entry.group === 'core' ? entry.version : `${entry.group}/${entry.version}`,
      kind: entry.kind,
      metadata: {
        name: '',
        ...(namespaced ? { namespace: defaultNamespace } : {}),
        ...(profile === 'epp' ? { labels: { 'kserve-ui/reusable-epp': 'true' } } : {}),
      },
      spec: {},
    })
  }, [
    entry,
    schema,
    identity,
    isEdit,
    cloneName,
    cloneObject,
    cloneNamespace,
    sourceQuery.data,
    namespaced,
    defaultNamespace,
    profile,
  ])

  const setAt = useCallback((path: PathSegment[], value: unknown) => {
    setValues((previous) => setAtPath(previous ?? {}, path, value))
  }, [])
  const removeAt = useCallback((path: PathSegment[]) => {
    setValues((previous) => removeAtPath(previous ?? {}, path))
  }, [])

  const [errorsByPath, setErrorsByPath] = useState<Record<string, string[]>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [clientIssues, setClientIssues] = useState<string[]>([])
  const [review, setReview] = useState<Record<string, unknown> | null>(null)
  const [validating, setValidating] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [activeTab, setActiveTab] = useState('form')
  const [yamlText, setYamlText] = useState('')
  const [yamlError, setYamlError] = useState<string | null>(null)
  const [stepIndex, setStepIndex] = useState(0)
  const validatorRef = useRef<{
    schema: JsonObject
    validate: ReturnType<typeof compileResourceSchema>
  } | null>(null)

  const identityRef = useRef(identity)
  useEffect(() => {
    if (identityRef.current === identity) {
      return
    }
    identityRef.current = identity
    setReview(null)
    setErrorsByPath({})
    setFormError(null)
    setClientIssues([])
    setYamlError(null)
    setActiveTab('form')
    setStepIndex(0)
    setMigrationWarnings([])
    setRecreateOpen(false)
    setRecreateError(null)
  }, [identity])

  const steps = !isEdit && overlay?.steps && overlay.steps.length > 0 ? overlay.steps : undefined
  const currentStep = steps ? Math.min(stepIndex, steps.length - 1) : 0
  const activeSectionIds = steps && !review ? steps[currentStep].sections : undefined

  const transitions = useMemo(() => {
    if (!isEdit || !original || !values || !entry) {
      return []
    }
    return detectTransitions(entry.kind, original, values)
  }, [isEdit, original, values, entry])

  const ownedWorkloads = useMemo(
    () =>
      (ownedQuery.data?.items ?? [])
        .filter((item) =>
          ['deployments', 'statefulsets', 'leaderworkersets'].includes(item.resource),
        )
        .map((item) => ({
          group: item.group,
          version: item.version,
          resource: item.resource,
          name: item.name,
          kind: item.kind,
        })),
    [ownedQuery.data],
  )

  const clearFeedback = () => {
    setErrorsByPath({})
    setFormError(null)
    setClientIssues([])
  }

  const clientValidate = (current: Record<string, unknown>): boolean => {
    if (!schema) {
      return true
    }
    if (validatorRef.current?.schema !== schema) {
      const compiled = compileResourceSchema(toAjvSchema(schema))
      validatorRef.current = { schema, validate: compiled }
    }
    if (profile === 'epp') {
      const spec = isJsonObject(current.spec) ? current.spec : {}
      const router = isJsonObject(spec.router) ? spec.router : {}
      const scheduler = isJsonObject(router.scheduler) ? router.scheduler : {}
      const config = isJsonObject(scheduler.config) ? scheduler.config : {}
      if (!isJsonObject(config.inline)) {
        setErrorsByPath({})
        setClientIssues([
          'spec.router.scheduler.config.inline: add an Endpoint Picker configuration first',
        ])
        setFormError(
          'Add an Endpoint Picker configuration before saving the reusable EPP resource.',
        )
        return false
      }
    }
    const validate = validatorRef.current.validate
    if (validate(current)) {
      setErrorsByPath({})
      setClientIssues([])
      return true
    }
    const raw = (validate.errors ?? []) as AjvErrorLike[]
    const nextErrors: Record<string, string[]> = {}
    const summaries: string[] = []
    for (const error of raw) {
      const path = issueToPath(error)
      const message = error.message ?? 'is invalid'
      const key = path === '' ? '_' : path
      nextErrors[key] = [...(nextErrors[key] ?? []), message]
      summaries.push(`${path === '' ? 'object' : path}: ${message}`)
    }
    setErrorsByPath(nextErrors)
    setClientIssues(summaries)
    setFormError(`The form has ${raw.length} validation ${raw.length === 1 ? 'error' : 'errors'}.`)
    return false
  }

  const objectNamespace = (current: Record<string, unknown>): string => {
    const metadata = isJsonObject(current.metadata) ? current.metadata : {}
    return typeof metadata.namespace === 'string' ? metadata.namespace : ''
  }
  const objectName = (current: Record<string, unknown>): string => {
    const metadata = isJsonObject(current.metadata) ? current.metadata : {}
    return typeof metadata.name === 'string' ? metadata.name : ''
  }

  // The cluster may have updated the object since it was loaded (for example
  // status changes by the KServe controller). Refresh metadata.resourceVersion
  // before validating or saving an edit so the request is not rejected as a
  // conflict.
  const withLatestResourceVersion = async (
    current: Record<string, unknown>,
  ): Promise<Record<string, unknown>> => {
    if (!isEdit) {
      return current
    }
    try {
      const latest = await api.get<KubeResource>(itemPath(gvr, editNamespace, editName))
      const resourceVersion = latest.metadata?.resourceVersion
      if (resourceVersion) {
        const metadata = isJsonObject(current.metadata) ? current.metadata : {}
        const next = { ...current, metadata: { ...metadata, resourceVersion } }
        setValues(next)
        return next
      }
    } catch {
      // Fall back to the version we already have; the server reports conflicts.
    }
    return current
  }

  const runValidation = async () => {
    if (!values || !entry) {
      return
    }
    setFormError(null)
    setClientIssues([])
    setValidating(true)
    try {
      let current = await withLatestResourceVersion(values)
      if (!clientValidate(current)) {
        return
      }
      let result = await api.post<ValidateResult>(
        '/validate',
        {
          group: gvr.group === '' ? 'core' : gvr.group,
          version: gvr.version,
          resource: gvr.resource,
          namespace: objectNamespace(current),
          name: objectName(current),
          method: isEdit ? 'PUT' : 'POST',
          object: current,
        },
        {},
      )
      // A controller may update status while the form is open. Retry once
      // with the latest resourceVersion instead of showing a conflict.
      if (
        !result.valid &&
        isEdit &&
        /object has been modified|latest version and try again/i.test(result.message ?? '')
      ) {
        current = await withLatestResourceVersion(current)
        result = await api.post<ValidateResult>(
          '/validate',
          {
            group: gvr.group === '' ? 'core' : gvr.group,
            version: gvr.version,
            resource: gvr.resource,
            namespace: objectNamespace(current),
            name: objectName(current),
            method: 'PUT',
            object: current,
          },
          {},
        )
      }
      if (!result.valid) {
        setReview(null)
        setErrorsByPath(errorsByField(result.fieldErrors))
        setFormError(result.message ?? 'The cluster rejected the resource.')
        setClientIssues((result.fieldErrors ?? []).map((item) => `${item.field}: ${item.message}`))
        return
      }
      setErrorsByPath({})
      setFormError(null)
      setReview(result.object ?? current)
    } catch (error) {
      if (error instanceof ApiError && error.causes.length > 0) {
        setErrorsByPath(
          errorsByField(
            error.causes.map((cause) => ({
              field: cause.field,
              message: cause.message || error.message,
            })),
          ),
        )
      }
      setFormError(errorMessage(error))
    } finally {
      setValidating(false)
    }
  }

  const goClone = () => {
    if (!values || !entry) {
      return
    }
    const metadata = isJsonObject(values.metadata) ? values.metadata : {}
    const sourceName =
      typeof metadata.name === 'string' && metadata.name !== '' ? metadata.name : editName
    void navigate({
      to: '/k/$group/$version/$resource/new',
      params: {
        group: groupSegment(gvr.group),
        version: gvr.version,
        resource: gvr.resource,
      },
      search: { clone: sourceName, namespace: editNamespace },
      state: { cloneObject: values } as never,
    })
  }

  const recreateAndSubmit = async () => {
    if (!values || !entry) {
      return
    }
    setRecreating(true)
    setRecreateError(null)
    setFormError(null)
    try {
      const current = await withLatestResourceVersion(values)
      if (!clientValidate(current)) {
        setRecreateOpen(false)
        return
      }
      const response = await api.post<RecreateWorkloadsResponse>(
        `${itemPath(gvr, editNamespace, editName)}/recreate-workloads`,
        {
          object: current,
          workloads:
            ownedWorkloads.length > 0
              ? ownedWorkloads.map(({ group, version, resource, name: workloadName }) => ({
                  group,
                  version,
                  resource,
                  name: workloadName,
                }))
              : undefined,
        },
      )
      await queryClient.invalidateQueries({
        queryKey: ['resource', gvr.group, gvr.version, gvr.resource, editNamespace, editName],
      })
      await queryClient.invalidateQueries({
        queryKey: ['resource-list', gvr.group, gvr.version, gvr.resource],
      })
      await queryClient.invalidateQueries({
        queryKey: ['owned', gvr.group, gvr.version, gvr.resource, editNamespace, editName],
      })
      setRecreateOpen(false)
      if (response.warnings && response.warnings.length > 0) {
        setMigrationWarnings(response.warnings)
        const updated = (response.object ?? current) as Record<string, unknown>
        setOriginal(JSON.parse(JSON.stringify(updated)) as Record<string, unknown>)
        setValues(updated)
        setReview(null)
        return
      }
      void navigate({
        to: '/k/$group/$version/$resource/n/$namespace/$name',
        params: {
          group: groupSegment(gvr.group),
          version: gvr.version,
          resource: gvr.resource,
          namespace: namespaceSegment(editNamespace),
          name: editName,
        },
      })
    } catch (error) {
      const message =
        (error instanceof ApiError && isImmutableSelectorError(error)
          ? immutableSelectorRemediation(error)
          : null) ?? (error instanceof ApiError ? explainKubeError(error) : errorMessage(error))
      if (error instanceof ApiError && error.causes.length > 0) {
        setErrorsByPath(
          errorsByField(
            error.causes.map((cause) => ({
              field: cause.field,
              message: cause.message || error.message,
            })),
          ),
        )
      }
      setRecreateError(message)
      setFormError(message)
    } finally {
      setRecreating(false)
    }
  }

  const submit = async () => {
    if (!values || !entry) {
      return
    }
    if (isEdit && transitions.length > 0) {
      setFormError(
        'This edit changes the workload topology. Use "Clone as new service" or "Recreate workloads and apply" instead of a plain save.',
      )
      return
    }
    setSubmitting(true)
    setFormError(null)
    try {
      const namespace = namespaced ? objectNamespace(values) || defaultNamespace : ''
      if (isEdit) {
        const current = await withLatestResourceVersion(values)
        await api.put(itemPath(gvr, editNamespace, editName), current)
        await queryClient.invalidateQueries({
          queryKey: ['resource', gvr.group, gvr.version, gvr.resource, editNamespace, editName],
        })
        await queryClient.invalidateQueries({
          queryKey: ['resource-list', gvr.group, gvr.version, gvr.resource],
        })
        void navigate({
          to: '/k/$group/$version/$resource/n/$namespace/$name',
          params: {
            group: groupSegment(gvr.group),
            version: gvr.version,
            resource: gvr.resource,
            namespace: namespaceSegment(namespace),
            name: editName,
          },
        })
        return
      }
      const created = await api.post<KubeResource>(
        collectionPath(gvr),
        values,
        namespace ? { params: { namespace } } : {},
      )
      await queryClient.invalidateQueries({
        queryKey: ['resource-list', gvr.group, gvr.version, gvr.resource],
      })
      void navigate({
        to: '/k/$group/$version/$resource/n/$namespace/$name',
        params: {
          group: groupSegment(gvr.group),
          version: gvr.version,
          resource: gvr.resource,
          namespace: namespaceSegment(created?.metadata?.namespace ?? namespace),
          name: created?.metadata?.name ?? objectName(values),
        },
      })
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.causes.length > 0) {
          setErrorsByPath(
            errorsByField(
              error.causes.map((cause) => ({
                field: cause.field,
                message: cause.message || error.message,
              })),
            ),
          )
        }
        setFormError(isImmutableSelectorError(error) ? explainKubeError(error) : error.message)
      } else {
        setFormError(
          isImmutableSelectorError(error) ? explainKubeError(error) : errorMessage(error),
        )
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleTabChange = (next: string) => {
    if (next === 'yaml' && values) {
      setYamlText(yaml.dump(values, { noRefs: true, lineWidth: 120, sortKeys: false }))
      setYamlError(null)
    }
    setActiveTab(next)
  }

  const applyYaml = () => {
    try {
      const parsed: unknown = yaml.load(yamlText)
      if (!isJsonObject(parsed)) {
        setYamlError('The YAML must describe a Kubernetes object.')
        return
      }
      setValues(parsed)
      setReview(null)
      clearFeedback()
      setYamlError(null)
      setActiveTab('form')
    } catch (error) {
      setYamlError(errorMessage(error))
    }
  }

  const listLink = (
    <Link
      to="/k/$group/$version/$resource"
      params={{ group: groupSegment(gvr.group), version: gvr.version, resource: gvr.resource }}
      className="hover:text-primary hover:underline"
    >
      {name}
    </Link>
  )

  if (catalogPending || schemaQuery.isPending) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading form">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-10 w-80" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (!entry) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold tracking-tight">Unknown resource</h1>
        <Alert variant="danger">
          There is no schema for {gvr.resource || 'this resource'} in version {gvr.version}. It may
          not be part of the KServe release this UI is built for.
        </Alert>
      </div>
    )
  }

  if (schemaQuery.isError) {
    return (
      <QueryError
        error={schemaQuery.error}
        subject={`the schema for ${entry.kind}`}
        onRetry={() => void schemaQuery.refetch()}
      />
    )
  }

  if ((isEdit || cloneName) && sourceQuery.isError) {
    return (
      <QueryError
        error={sourceQuery.error}
        subject={isEdit ? editName : cloneName}
        onRetry={() => void sourceQuery.refetch()}
      />
    )
  }

  const loadingSource = (isEdit || Boolean(cloneName)) && !cloneObject && sourceQuery.isPending
  if (!values || !schema || loadingSource) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading resource">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-10 w-80" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  const title =
    profile === 'epp'
      ? isEdit
        ? 'Edit reusable EPP configuration'
        : 'Create reusable EPP configuration'
      : isEdit
        ? `Edit ${entry.kind}`
        : cloneName
          ? `Clone ${entry.kind}`
          : `Create ${entry.kind}`
  const subtitle = isEdit ? editName : cloneName ? `${cloneName} → new resource` : undefined
  const backTarget = isEdit ? (
    <Link
      to="/k/$group/$version/$resource/n/$namespace/$name"
      params={{
        group: groupSegment(gvr.group),
        version: gvr.version,
        resource: gvr.resource,
        namespace: namespaceSegment(editNamespace),
        name: editName,
      }}
      className="hover:text-primary hover:underline"
    >
      {editName}
    </Link>
  ) : (
    listLink
  )

  const validationBlock = (
    <div className="flex flex-col gap-3">
      {formError && (
        <Alert variant="danger">
          <div className="flex flex-col gap-1">
            <p className="font-semibold">Validation failed</p>
            <p className="break-words">{formError}</p>
          </div>
        </Alert>
      )}
      {clientIssues.length > 0 && (
        <Alert variant="danger">
          <ul className="list-disc space-y-0.5 pl-4 text-xs">
            {clientIssues.slice(0, 12).map((issue, index) => (
              <li key={index} className="break-words">
                {issue}
              </li>
            ))}
          </ul>
        </Alert>
      )}
    </div>
  )

  const recreateDialog = (
    <Dialog
      open={recreateOpen}
      onOpenChange={(open) => {
        if (!recreating) {
          setRecreateOpen(open)
          if (!open) {
            setRecreateError(null)
          }
        }
      }}
    >
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Recreate workloads and apply?</DialogTitle>
          <DialogDescription>
            This saves the edited {entry.kind} and deletes the controller-owned workloads below so
            KServe can recreate them with the new immutable selectors. The service may be briefly
            unavailable while the workloads restart.
          </DialogDescription>
        </DialogHeader>
        {transitions.length > 0 && (
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-neutral-dark">
            {transitions.map((transition) => (
              <li key={transition.id}>{transition.title}</li>
            ))}
          </ul>
        )}
        <div className="rounded-control border border-border bg-neutral-light/40 p-3 text-sm">
          <p className="font-semibold">Workloads to recreate</p>
          {ownedQuery.isPending && (
            <div className="mt-2 flex flex-col gap-2" aria-busy="true">
              <Skeleton className="h-5 w-full" />
              <Skeleton className="h-5 w-3/4" />
            </div>
          )}
          {ownedQuery.isError && (
            <p className="mt-1 text-neutral-dark">
              Could not list the owned workloads; the server will discover them before deleting.
            </p>
          )}
          {ownedQuery.isSuccess && ownedWorkloads.length === 0 && (
            <p className="mt-1 text-neutral-dark">
              No existing controller-owned Deployments, StatefulSets or LeaderWorkerSets were found.
              KServe will reconcile the updated service normally.
            </p>
          )}
          {ownedQuery.isSuccess && ownedWorkloads.length > 0 && (
            <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-4 text-neutral-dark">
              {ownedWorkloads.map((workload) => (
                <li key={`${workload.resource}/${workload.name}`}>
                  {workload.kind} {workload.name}
                </li>
              ))}
            </ul>
          )}
        </div>
        {recreateError && <Alert variant="danger">{recreateError}</Alert>}
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={recreating}
            onClick={() => {
              setRecreateOpen(false)
              setRecreateError(null)
            }}
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            size="sm"
            disabled={recreating}
            onClick={() => void recreateAndSubmit()}
          >
            {recreating ? 'Recreating…' : 'Recreate workloads and apply'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )

  if (review) {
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
              {entry.kind}
            </Link>
            <span aria-hidden="true">/</span>
            <span className="text-foreground">Review</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        </header>
        <Card>
          <CardHeader>
            <CardTitle>Review and {isEdit ? 'save' : 'create'}</CardTitle>
            <CardDescription>
              The dry-run succeeded. The preview below includes defaults applied by the cluster;
              nothing has been {isEdit ? 'saved' : 'created'} yet.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Alert variant="success">Validation passed.</Alert>
            <PrefillCompatibilityNotice values={values} />
            <pre className="max-h-[55vh] overflow-auto rounded-control bg-code-bg p-3 font-mono text-xs text-code-text">
              {yaml.dump(review, { noRefs: true, lineWidth: 120, sortKeys: false })}
            </pre>
            {formError && <Alert variant="danger">{formError}</Alert>}
            {transitions.length > 0 && (
              <Alert variant="warning">
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <p className="font-semibold">
                    This edit requires recreating controller workloads
                  </p>
                  <ul className="flex list-disc flex-col gap-1 pl-4">
                    {transitions.map((transition) => (
                      <li key={transition.id}>
                        <span className="font-semibold">{transition.title}.</span>{' '}
                        {transition.description}
                      </li>
                    ))}
                  </ul>
                  <p>
                    Choose <strong>Clone as new service</strong> to keep the existing service
                    untouched, or confirm <strong>Recreate workloads and apply</strong> to delete
                    the verified controller-owned workloads after saving so KServe recreates them.
                  </p>
                </div>
              </Alert>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() => setReview(null)}
                disabled={submitting || recreating}
              >
                Back to edit
              </Button>
              {isEdit && transitions.length > 0 ? (
                <>
                  <Button variant="outline" onClick={goClone} disabled={submitting || recreating}>
                    Clone as new service
                  </Button>
                  <Button
                    onClick={() => {
                      setRecreateError(null)
                      setRecreateOpen(true)
                    }}
                    disabled={submitting || recreating}
                  >
                    Recreate workloads and apply
                  </Button>
                </>
              ) : (
                <Button onClick={() => void submit()} disabled={submitting}>
                  {submitting
                    ? isEdit
                      ? 'Saving…'
                      : 'Creating…'
                    : isEdit
                      ? 'Save changes'
                      : `Create ${entry.kind}`}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
        {recreateDialog}
      </div>
    )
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
          {backTarget}
          <span aria-hidden="true">/</span>
          <span className="text-foreground">{isEdit ? 'Edit' : cloneName ? 'Clone' : 'New'}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          <Badge variant="secondary">
            {gvr.group === '' ? 'core' : gvr.group}/{gvr.version}
          </Badge>
        </div>
        {subtitle && <p className="text-sm text-neutral-dark">{subtitle}</p>}
        {entry.description && (
          <p className="max-w-3xl text-sm text-neutral-dark">{entry.description}</p>
        )}
      </header>

      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <TabsList aria-label="Editor mode">
          <TabsTrigger value="form">Form</TabsTrigger>
          <TabsTrigger value="yaml">YAML</TabsTrigger>
        </TabsList>

        <TabsContent value="form" className="flex flex-col gap-5">
          {steps && (
            <ol className="flex flex-wrap items-center gap-2" aria-label="Wizard steps">
              {steps.map((step, index) => (
                <li key={step.id}>
                  <Badge
                    variant={
                      index === currentStep
                        ? 'default'
                        : index < currentStep
                          ? 'success'
                          : 'secondary'
                    }
                  >
                    {index + 1}. {step.title}
                  </Badge>
                </li>
              ))}
            </ol>
          )}

          {steps && (
            <div className="flex flex-col gap-1">
              <h2 className="text-lg font-bold">{steps[currentStep].title}</h2>
              <p className="text-xs text-neutral-dark">
                Step {currentStep + 1} of {steps.length}
              </p>
            </div>
          )}

          {validationBlock}

          {migrationWarnings.length > 0 && (
            <Alert variant="warning">
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <p className="font-semibold">Resource updated, but some workloads need attention</p>
                <ul className="flex list-disc flex-col gap-1 pl-4">
                  {migrationWarnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
                <Link
                  to="/k/$group/$version/$resource/n/$namespace/$name"
                  params={{
                    group: groupSegment(gvr.group),
                    version: gvr.version,
                    resource: gvr.resource,
                    namespace: namespaceSegment(editNamespace),
                    name: editName,
                  }}
                  className="w-fit text-sm font-semibold text-primary hover:underline"
                >
                  Open {editName}
                </Link>
              </div>
            </Alert>
          )}

          {isEdit && transitions.length > 0 && (
            <Alert variant="warning">
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <p className="font-semibold">This edit changes controller-owned workloads</p>
                <ul className="flex list-disc flex-col gap-1 pl-4">
                  {transitions.map((transition) => (
                    <li key={transition.id}>{transition.title}</li>
                  ))}
                </ul>
                <p>
                  A normal save would leave KServe unable to update immutable Deployment selectors.
                  Validate to review, then clone this as a new service or recreate the controller
                  workloads and apply.
                </p>
              </div>
            </Alert>
          )}

          <SchemaForm
            schema={schema}
            kind={entry.kind}
            values={values}
            setAt={setAt}
            removeAt={removeAt}
            errorsByPath={errorsByPath}
            namespaced={namespaced}
            isEdit={isEdit}
            activeSectionIds={activeSectionIds}
            namespaceFallback={defaultNamespace}
          />

          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
            {steps && currentStep > 0 && (
              <Button variant="outline" onClick={() => setStepIndex(currentStep - 1)}>
                Back
              </Button>
            )}
            {steps && currentStep < steps.length - 1 ? (
              <Button onClick={() => setStepIndex(currentStep + 1)}>Next</Button>
            ) : (
              <Button onClick={() => void runValidation()} disabled={validating}>
                {validating
                  ? 'Validating with the cluster…'
                  : isEdit
                    ? 'Validate and save'
                    : 'Validate and review'}
              </Button>
            )}
            <Button asChild variant="ghost">
              <Link
                to="/k/$group/$version/$resource"
                params={{
                  group: groupSegment(gvr.group),
                  version: gvr.version,
                  resource: gvr.resource,
                }}
              >
                Cancel
              </Link>
            </Button>
          </div>
        </TabsContent>

        <TabsContent value="yaml" className="flex flex-col gap-3">
          <p className="text-sm text-neutral-dark">
            Edit the full object as YAML. Fields not shown in the form are kept here. Applying the
            YAML replaces the form values; validation runs when you continue.
          </p>
          {yamlError && <Alert variant="danger">Could not apply YAML: {yamlError}</Alert>}
          <Textarea
            aria-label="Resource YAML"
            rows={22}
            value={yamlText}
            onChange={(event) => setYamlText(event.target.value)}
            spellCheck={false}
            className="font-mono text-xs leading-relaxed"
          />
          <div className="flex flex-wrap gap-2">
            <Button onClick={applyYaml}>Apply YAML</Button>
            <Button variant="ghost" onClick={() => handleTabChange('form')}>
              Cancel
            </Button>
          </div>
        </TabsContent>
      </Tabs>
      {recreateDialog}
    </div>
  )
}

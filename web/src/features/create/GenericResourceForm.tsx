// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import * as yaml from 'js-yaml'
import { useEffect, useMemo, useRef, useState } from 'react'

import { api } from '@/api/client'
import { errorMessage } from '@/api/errors'
import { useResource } from '@/api/hooks'
import {
  groupSegment,
  namespaceSegment,
  type Gvr,
  type KubeResource,
  type ValidateResult,
} from '@/api/types'
import { Alert, Skeleton } from '@/design-system/ui/alert'
import { Badge } from '@/design-system/ui/badge'
import { Button } from '@/design-system/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/design-system/ui/card'
import { Textarea } from '@/design-system/ui/input'
import { useAuth } from '@/features/auth/AuthContext'
import { canDo } from '@/features/auth/permissions'
import { QueryError } from '@/features/common/QueryError'
import { isJsonObject, type JsonObject } from '@/lib/schemaPath'

export interface GenericResourceFormProps {
  gvr: Gvr
  kind: string
  apiVersion: string
  namespaced: boolean
  isEdit: boolean
  editNamespace: string
  editName: string
  cloneName?: string
  cloneObject?: Record<string, unknown>
  cloneNamespace: string
  defaultNamespace: string
}

function collectionPath(gvr: Gvr): string {
  return `/resources/${groupSegment(gvr.group)}/${gvr.version}/${gvr.resource}`
}

function itemPath(gvr: Gvr, namespace: string, name: string): string {
  return `${collectionPath(gvr)}/${namespaceSegment(namespace)}/${encodeURIComponent(name)}`
}

function cloneObjectForGeneric(source: Record<string, unknown>): Record<string, unknown> {
  const copy = JSON.parse(JSON.stringify(source)) as Record<string, unknown>
  const metadata = isJsonObject(copy.metadata) ? { ...copy.metadata } : {}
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
  copy.metadata = metadata
  delete copy.status
  return copy
}

function templateFor(
  kind: string,
  apiVersion: string,
  namespaced: boolean,
  namespace: string,
): Record<string, unknown> {
  return {
    apiVersion,
    kind,
    metadata: { name: '', ...(namespaced ? { namespace } : {}) },
    spec: {},
  }
}

export function GenericResourceForm({
  gvr,
  kind,
  apiVersion,
  namespaced,
  isEdit,
  editNamespace,
  editName,
  cloneName,
  cloneObject,
  cloneNamespace,
  defaultNamespace,
}: GenericResourceFormProps) {
  const auth = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const sourceName = isEdit ? editName : (cloneName ?? '')
  const sourceNamespace = isEdit ? editNamespace : cloneNamespace
  const needsSource = isEdit || (Boolean(cloneName) && !cloneObject)
  const sourceQuery = useResource(gvr, sourceNamespace, sourceName, { enabled: needsSource })

  const targetNamespace = isEdit ? editNamespace : cloneNamespace
  const rulesNamespace = namespaced ? targetNamespace || defaultNamespace : 'default'
  const rulesCurrent = auth.rulesNamespace === rulesNamespace

  useEffect(() => {
    if (auth.status !== 'authenticated') {
      return
    }
    if (auth.rulesNamespace !== rulesNamespace && auth.rulesStatus !== 'loading') {
      void auth.refreshRules(rulesNamespace)
    }
  }, [auth, rulesNamespace])

  const verb = isEdit ? 'update' : 'create'
  const canWrite =
    rulesCurrent &&
    auth.rulesStatus !== 'error' &&
    canDo(auth.resourceRules, verb, gvr.group, gvr.resource)
  const permissionHint = !rulesCurrent
    ? `Checking permissions for namespace ${rulesNamespace}…`
    : auth.rulesStatus === 'error'
      ? `Could not check permissions for namespace ${rulesNamespace}.`
      : `Saving is disabled: your user needs the "${verb}" verb on ${
          gvr.group === '' ? 'core' : gvr.group
        }/${gvr.resource}${namespaced ? ` in namespace ${rulesNamespace}` : ''}.`

  const identity = `${isEdit ? 'edit' : 'create'}:${editNamespace}:${editName}:${cloneName ?? ''}:${cloneNamespace}:${kind}`
  const initializedRef = useRef<string | null>(null)
  const [yamlText, setYamlText] = useState('')
  const [parseError, setParseError] = useState<string | null>(null)
  const [validationError, setValidationError] = useState<string | null>(null)
  const [validated, setValidated] = useState(false)
  const [validating, setValidating] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const initialObject = useMemo<Record<string, unknown> | null>(() => {
    if (isEdit || cloneName) {
      if (!isEdit && cloneObject) {
        return cloneObjectForGeneric(cloneObject)
      }
      if (!sourceQuery.data) {
        return null
      }
      return isEdit
        ? (JSON.parse(JSON.stringify(sourceQuery.data)) as Record<string, unknown>)
        : cloneObjectForGeneric(sourceQuery.data as unknown as Record<string, unknown>)
    }
    return templateFor(kind, apiVersion, namespaced, cloneNamespace || defaultNamespace)
  }, [
    apiVersion,
    cloneName,
    cloneNamespace,
    cloneObject,
    defaultNamespace,
    isEdit,
    kind,
    namespaced,
    sourceQuery.data,
  ])

  useEffect(() => {
    if (!initialObject || initializedRef.current === identity) {
      return
    }
    initializedRef.current = identity
    setYamlText(yaml.dump(initialObject, { noRefs: true, lineWidth: 120, sortKeys: false }))
    setParseError(null)
    setValidationError(null)
    setValidated(false)
  }, [identity, initialObject])

  const parse = (): Record<string, unknown> | null => {
    try {
      const parsed: unknown = yaml.load(yamlText)
      if (!isJsonObject(parsed)) {
        setParseError('The YAML must describe a Kubernetes object.')
        setValidated(false)
        return null
      }
      setParseError(null)
      return parsed
    } catch (error) {
      setParseError(errorMessage(error))
      setValidated(false)
      return null
    }
  }

  const validateObject = async (
    object: Record<string, unknown>,
  ): Promise<{ valid: boolean; object?: Record<string, unknown>; message?: string }> => {
    const metadata = isJsonObject(object.metadata) ? object.metadata : {}
    const response = await api.post<ValidateResult>('/validate', {
      group: gvr.group === '' ? 'core' : gvr.group,
      version: gvr.version,
      resource: gvr.resource,
      namespace: namespaced ? targetNamespace || defaultNamespace : '',
      name: isEdit ? editName : typeof metadata.name === 'string' ? metadata.name : '',
      method: isEdit ? 'PUT' : 'POST',
      object,
    })
    if (!response.valid) {
      const fieldErrors = (response.fieldErrors ?? [])
        .map((item) => `${item.field}: ${item.message}`)
        .join(', ')
      return {
        valid: false,
        message:
          [response.message, fieldErrors].filter(Boolean).join(' — ') || 'Validation failed.',
      }
    }
    return { valid: true, object: response.object ?? object }
  }

  const validate = async () => {
    const parsed = parse()
    if (!parsed) {
      return
    }
    setValidating(true)
    setValidationError(null)
    requestAnimationFrame(() => {
      document.getElementById('generic-validation-result')?.focus()
    })
    try {
      const result = await validateObject(parsed)
      if (!result.valid) {
        setValidated(false)
        setValidationError(result.message ?? 'The cluster rejected this object.')
        return
      }
      setValidated(true)
      setValidationError(null)
    } catch (error) {
      setValidated(false)
      setValidationError(errorMessage(error))
    } finally {
      setValidating(false)
    }
  }

  const save = async () => {
    const parsed = parse()
    if (!parsed) {
      return
    }
    const metadata = isJsonObject(parsed.metadata) ? { ...parsed.metadata } : {}
    if (typeof metadata.name !== 'string' || metadata.name.trim() === '') {
      setValidationError('metadata.name is required.')
      return
    }
    if (namespaced) {
      const namespace =
        typeof metadata.namespace === 'string' && metadata.namespace.trim() !== ''
          ? metadata.namespace.trim()
          : targetNamespace || defaultNamespace
      metadata.namespace = namespace
    }
    parsed.metadata = metadata
    setSubmitting(true)
    setValidationError(null)
    try {
      if (isEdit) {
        // Refresh resourceVersion so a status update by the controller does
        // not cause a conflict.
        try {
          const latest = await api.get<KubeResource>(itemPath(gvr, editNamespace, editName))
          if (latest.metadata?.resourceVersion) {
            metadata.resourceVersion = latest.metadata.resourceVersion
            parsed.metadata = metadata
          }
        } catch {
          // Let the server report conflicts or errors.
        }
      }
      const result = await validateObject(parsed)
      if (!result.valid) {
        setValidated(false)
        setValidationError(result.message ?? 'The cluster rejected this object.')
        return
      }
      const object = result.object ?? parsed
      const objectMetadata = isJsonObject(object.metadata) ? object.metadata : {}
      const namespace = namespaced
        ? (typeof objectMetadata.namespace === 'string' && objectMetadata.namespace) ||
          targetNamespace ||
          defaultNamespace
        : ''
      const created = isEdit
        ? await api.put<KubeResource>(itemPath(gvr, editNamespace, editName), object)
        : await api.post<KubeResource>(
            collectionPath(gvr),
            object,
            namespace ? { params: { namespace } } : {},
          )
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['resource-list', gvr.group, gvr.version, gvr.resource],
        }),
        queryClient.invalidateQueries({
          queryKey: ['resource', gvr.group, gvr.version, gvr.resource],
        }),
        queryClient.invalidateQueries({ queryKey: ['owned-graph'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] }),
      ])
      const finalName =
        (isEdit ? editName : created?.metadata?.name) ??
        (typeof objectMetadata.name === 'string' ? objectMetadata.name : '')
      const finalNamespace = (isEdit ? editNamespace : created?.metadata?.namespace) ?? namespace
      void navigate({
        to: '/k/$group/$version/$resource/n/$namespace/$name',
        params: {
          group: groupSegment(gvr.group),
          version: gvr.version,
          resource: gvr.resource,
          namespace: namespaceSegment(finalNamespace),
          name: finalName,
        },
      })
    } catch (error) {
      setValidated(false)
      setValidationError(errorMessage(error))
    } finally {
      setSubmitting(false)
    }
  }

  const title = isEdit ? `Edit ${kind}` : cloneName ? `Clone ${kind}` : `Create ${kind}`
  const subtitle = isEdit ? editName : cloneName ? `${cloneName} → new resource` : undefined

  if (needsSource && sourceQuery.isPending) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading resource">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-80 w-full" />
      </div>
    )
  }
  if (needsSource && sourceQuery.isError) {
    return (
      <QueryError
        error={sourceQuery.error}
        subject={sourceName}
        onRetry={() => void sourceQuery.refetch()}
      />
    )
  }
  if (!initialObject && !yamlText) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-80 w-full" />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-2">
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
          <span className="text-foreground">
            {isEdit ? editName : cloneName ? 'Clone' : 'Create'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          <Badge variant="outline">YAML only</Badge>
        </div>
        {subtitle && <p className="text-sm text-neutral-dark">{subtitle}</p>}
        <p className="max-w-3xl text-sm text-neutral-dark">
          This CRD has no embedded UI schema. Edit it as YAML; the server validates it against the
          cluster with dry-run and strict field validation before saving.
        </p>
      </header>

      {!canWrite && <Alert variant="warning">{permissionHint}</Alert>}

      <Card>
        <CardHeader>
          <CardTitle>{kind} YAML</CardTitle>
          <CardDescription>
            {gvr.group === '' ? 'core' : gvr.group}/{gvr.version} · {gvr.resource}
            {namespaced
              ? ` · namespace ${targetNamespace || defaultNamespace}`
              : ' · cluster-scoped'}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <label htmlFor="generic-resource-yaml" className="text-sm font-semibold">
            YAML
          </label>
          <Textarea
            id="generic-resource-yaml"
            value={yamlText}
            onChange={(event) => {
              setYamlText(event.target.value)
              setValidated(false)
              setValidationError(null)
            }}
            rows={22}
            spellCheck={false}
            className="min-h-96 font-mono text-xs"
            aria-invalid={parseError ? true : undefined}
            aria-describedby={parseError ? 'generic-resource-yaml-error' : undefined}
          />
          {parseError && (
            <p id="generic-resource-yaml-error" className="text-xs text-danger">
              Invalid YAML: {parseError}
            </p>
          )}
          {validationError && (
            <Alert variant="danger">
              <p className="break-words font-semibold">{validationError}</p>
            </Alert>
          )}
          {validated && !validationError && (
            <Alert variant="success" id="generic-validation-result" tabIndex={-1}>
              The object passed client and server-side dry-run validation. It is ready to save.
            </Alert>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => void validate()}
              disabled={validating || submitting}
            >
              {validating ? 'Validating…' : 'Validate'}
            </Button>
            <Button onClick={() => void save()} disabled={!canWrite || submitting || validating}>
              {submitting ? 'Saving…' : isEdit ? 'Save changes' : `Create ${kind}`}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

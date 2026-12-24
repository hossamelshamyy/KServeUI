// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Copy, Download, Pencil, Percent, RotateCcw, SlidersHorizontal } from 'lucide-react'
import * as yaml from 'js-yaml'
import { useState } from 'react'

import { api } from '@/api/client'
import { errorMessage } from '@/api/errors'
import { groupSegment, namespaceSegment, type Gvr, type KubeResource } from '@/api/types'
import { Alert } from '@/design-system/ui/alert'
import { Button } from '@/design-system/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/design-system/ui/dialog'
import { Input, Label } from '@/design-system/ui/input'
import { useAuth } from '@/features/auth/AuthContext'
import { canDo } from '@/features/auth/permissions'
import { isJsonObject } from '@/lib/schemaPath'

interface ResourceActionsProps {
  gvr: Gvr
  kind: string
  namespace: string
  name: string
  resource: KubeResource
}

type ActionKind = 'restart' | 'scale' | 'canary'

function downloadYaml(resource: KubeResource, fileName: string): void {
  const blob = new Blob([yaml.dump(resource, { noRefs: true, lineWidth: 120, sortKeys: false })], {
    type: 'application/yaml',
  })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

function initialScale(kind: string, resource: KubeResource): string {
  if (kind === 'LLMInferenceService') {
    const replicas = resource.spec?.replicas
    return typeof replicas === 'number' ? String(replicas) : '1'
  }
  const predictor = isJsonObject(resource.spec?.predictor) ? resource.spec.predictor : {}
  const value = predictor.minReplicas ?? predictor.maxReplicas
  return typeof value === 'number' ? String(value) : '1'
}

function initialCanary(resource: KubeResource): string {
  const predictor = isJsonObject(resource.spec?.predictor) ? resource.spec.predictor : {}
  const value = predictor.canaryTrafficPercent
  return typeof value === 'number' ? String(value) : '0'
}

/**
 * Header actions for a resource: edit, clone, download, rollout restart,
 * scale and canary traffic split. Actions the user may not perform are
 * disabled and the missing permission is named.
 */
export function ResourceActions({ gvr, kind, namespace, name, resource }: ResourceActionsProps) {
  const auth = useAuth()
  const queryClient = useQueryClient()
  const [action, setAction] = useState<ActionKind | null>(null)
  const [amount, setAmount] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const targetRulesNamespace = namespace || 'default'
  const rulesCurrent = auth.rulesNamespace === targetRulesNamespace
  const canUpdate =
    rulesCurrent && canDo(auth.resourceRules, 'update', gvr.group, gvr.resource, name)
  const canCreate = rulesCurrent && canDo(auth.resourceRules, 'create', gvr.group, gvr.resource)
  const namespaced = namespace !== ''
  const supportsRestart = kind === 'InferenceService' || kind === 'LLMInferenceService'
  const supportsScale = kind === 'InferenceService' || kind === 'LLMInferenceService'
  const supportsCanary = kind === 'InferenceService'

  const missingVerbs: string[] = []
  if (!canUpdate) {
    missingVerbs.push('update')
  }
  if (namespaced && !canCreate) {
    missingVerbs.push('create')
  }
  const permissionHint = `Some actions are disabled: your user needs the ${missingVerbs
    .map((verb) => `"${verb}"`)
    .join(' and ')} verb on ${gvr.group === '' ? 'core' : gvr.group}/${gvr.resource}${
    namespace ? ` in namespace ${namespace}` : ''
  }.`

  const openAction = (next: ActionKind) => {
    setError(null)
    setAmount(next === 'scale' ? initialScale(kind, resource) : initialCanary(resource))
    setAction(next)
  }

  const applyPatch = async (patch: Record<string, unknown>) => {
    setSubmitting(true)
    setError(null)
    try {
      await api.patch(
        `/resources/${groupSegment(gvr.group)}/${gvr.version}/${gvr.resource}/${namespaceSegment(namespace)}/${encodeURIComponent(name)}`,
        patch,
        'application/merge-patch+json',
      )
      await queryClient.invalidateQueries({
        queryKey: ['resource', gvr.group, gvr.version, gvr.resource, namespace, name],
      })
      await queryClient.invalidateQueries({
        queryKey: ['resource-list', gvr.group, gvr.version, gvr.resource],
      })
      setAction(null)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setSubmitting(false)
    }
  }

  const confirm = () => {
    if (action === 'restart') {
      const timestamp = new Date().toISOString()
      const restartedAt = { 'kubectl.kubernetes.io/restartedAt': timestamp }
      if (kind === 'LLMInferenceService') {
        void applyPatch({ spec: { template: { metadata: { annotations: restartedAt } } } })
      } else {
        void applyPatch({ spec: { predictor: { annotations: restartedAt } } })
      }
      return
    }
    if (amount.trim() === '' || !/^\d+$/.test(amount.trim())) {
      setError('Enter a whole number.')
      return
    }
    const value = Number(amount.trim())
    if (action === 'scale') {
      if (kind === 'LLMInferenceService') {
        void applyPatch({ spec: { replicas: value } })
      } else {
        void applyPatch({ spec: { predictor: { minReplicas: value, maxReplicas: value } } })
      }
      return
    }
    if (action === 'canary') {
      if (value < 0 || value > 100) {
        setError('Enter a percentage between 0 and 100.')
        return
      }
      void applyPatch({ spec: { predictor: { canaryTrafficPercent: value } } })
    }
  }

  const dialogTitle =
    action === 'restart'
      ? `Rollout restart ${kind} “${name}”?`
      : action === 'scale'
        ? `Scale ${kind} “${name}”`
        : `Canary traffic split for “${name}”`
  const dialogDescription =
    action === 'restart'
      ? 'Sets a restart annotation on the pod template so new pods are rolled out.'
      : action === 'scale'
        ? kind === 'LLMInferenceService'
          ? 'Sets the number of replicas (spec.replicas).'
          : 'Sets both the minimum and maximum number of predictor replicas to the same value.'
        : 'Percentage of traffic sent to the latest predictor revision (0–100).'

  return (
    <>
      <Button
        asChild={canUpdate}
        variant="outline"
        size="sm"
        disabled={!canUpdate}
        title={canUpdate ? undefined : 'Needs the update permission'}
      >
        {canUpdate ? (
          <Link
            to="/k/$group/$version/$resource/n/$namespace/$name/edit"
            params={{
              group: groupSegment(gvr.group),
              version: gvr.version,
              resource: gvr.resource,
              namespace: namespaceSegment(namespace),
              name,
            }}
          >
            <Pencil aria-hidden="true" />
            Edit
          </Link>
        ) : (
          <>
            <Pencil aria-hidden="true" />
            Edit
          </>
        )}
      </Button>

      {namespaced && (
        <Button
          asChild={canCreate}
          variant="outline"
          size="sm"
          disabled={!canCreate}
          title={canCreate ? undefined : 'Needs the create permission'}
        >
          {canCreate ? (
            <Link
              to="/k/$group/$version/$resource/new"
              params={{
                group: groupSegment(gvr.group),
                version: gvr.version,
                resource: gvr.resource,
              }}
              search={{ clone: name, namespace: namespace || 'default' }}
            >
              <Copy aria-hidden="true" />
              Clone
            </Link>
          ) : (
            <>
              <Copy aria-hidden="true" />
              Clone
            </>
          )}
        </Button>
      )}

      <Button
        variant="outline"
        size="sm"
        onClick={() => downloadYaml(resource, `${kind}-${name}.yaml`)}
      >
        <Download aria-hidden="true" />
        Download YAML
      </Button>

      {supportsRestart && (
        <Button
          variant="outline"
          size="sm"
          disabled={!canUpdate}
          title={canUpdate ? undefined : 'Needs the update permission'}
          onClick={() => openAction('restart')}
        >
          <RotateCcw aria-hidden="true" />
          Restart
        </Button>
      )}

      {supportsScale && (
        <Button
          variant="outline"
          size="sm"
          disabled={!canUpdate}
          title={canUpdate ? undefined : 'Needs the update permission'}
          onClick={() => openAction('scale')}
        >
          <SlidersHorizontal aria-hidden="true" />
          Scale
        </Button>
      )}

      {supportsCanary && (
        <Button
          variant="outline"
          size="sm"
          disabled={!canUpdate}
          title={canUpdate ? undefined : 'Needs the update permission'}
          onClick={() => openAction('canary')}
        >
          <Percent aria-hidden="true" />
          Canary split
        </Button>
      )}

      {missingVerbs.length > 0 && (
        <p className="w-full text-xs text-neutral-dark">{permissionHint}</p>
      )}

      <Dialog
        open={action !== null}
        onOpenChange={(open) => {
          if (!submitting) {
            setAction(open ? action : null)
            if (!open) {
              setError(null)
            }
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{dialogTitle}</DialogTitle>
            <DialogDescription>{dialogDescription}</DialogDescription>
          </DialogHeader>
          {(action === 'scale' || action === 'canary') && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="action-amount">
                {action === 'scale' ? 'Replicas' : 'Traffic percent'}
              </Label>
              <Input
                id="action-amount"
                type="number"
                min={0}
                max={action === 'canary' ? 100 : undefined}
                step={1}
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className="w-40"
                autoFocus
              />
            </div>
          )}
          {error && <Alert variant="danger">{error}</Alert>}
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={() => setAction(null)}
            >
              Cancel
            </Button>
            <Button size="sm" disabled={submitting} onClick={confirm}>
              {submitting
                ? 'Applying…'
                : action === 'restart'
                  ? 'Restart'
                  : action === 'scale'
                    ? 'Scale'
                    : 'Apply split'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

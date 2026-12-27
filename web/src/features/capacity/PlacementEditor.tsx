// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { useCapacity, usePlacement } from '@/api/hooks'
import { Alert } from '@/design-system/ui/alert'
import { Button } from '@/design-system/ui/button'
import { Combobox } from '@/design-system/ui/combobox'
import { Label, Select } from '@/design-system/ui/input'
import { isJsonObject, type JsonObject } from '@/lib/schemaPath'

interface PlacementEditorProps {
  /** The pod-spec-like object to edit (for example spec.predictor or spec.template). */
  target: Record<string, unknown>
  onChange: (next: Record<string, unknown>) => void
}

interface LabelRow {
  key: string
  value: string
}

const TAINT_EFFECTS = ['NoSchedule', 'PreferNoSchedule', 'NoExecute']
const HOSTNAME_LABEL = 'kubernetes.io/hostname'

function stringMap(value: unknown): JsonObject {
  return isJsonObject(value) ? { ...value } : {}
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function tolerationsOf(target: Record<string, unknown>): JsonObject[] {
  return Array.isArray(target.tolerations)
    ? target.tolerations.filter((item): item is JsonObject => isJsonObject(item))
    : []
}

/**
 * Edits scheduling requirements of a pod-spec-like object using live cluster
 * suggestions: node, GPU model, node labels and tolerations. Unknown existing
 * fields are preserved.
 */
export function PlacementEditor({ target, onChange }: PlacementEditorProps) {
  const placementQuery = usePlacement()
  const capacityQuery = useCapacity()
  const placement = placementQuery.data
  const capacityResources = useMemo(() => capacityQuery.data?.resources ?? [], [capacityQuery.data])

  const nodeSelector = stringMap(target.nodeSelector)
  const tolerations = tolerationsOf(target)

  const products = useMemo(() => {
    const names = new Set<string>()
    for (const resource of capacityResources) {
      for (const product of resource.products ?? []) {
        names.add(product)
      }
    }
    return Array.from(names).sort()
  }, [capacityResources])

  const productSelectors = useMemo(() => {
    const map = new Map<string, Record<string, string>>()
    for (const resource of capacityResources) {
      for (const node of resource.nodes ?? []) {
        if (node.product && node.nodeSelector && !map.has(node.product)) {
          map.set(node.product, node.nodeSelector)
        }
      }
    }
    return map
  }, [capacityResources])

  const managedProductKeys = useMemo(() => {
    const keys = new Set<string>()
    for (const selector of productSelectors.values()) {
      for (const key of Object.keys(selector)) {
        keys.add(key)
      }
    }
    return keys
  }, [productSelectors])

  const selectedProduct = useMemo(() => {
    for (const product of products) {
      const selector = productSelectors.get(product)
      if (!selector) {
        continue
      }
      const entries = Object.entries(selector)
      if (entries.length > 0 && entries.every(([key, value]) => nodeSelector[key] === value)) {
        return product
      }
    }
    return ''
  }, [products, productSelectors, nodeSelector])

  const [labelRows, setLabelRows] = useState<LabelRow[]>(() =>
    Object.entries(nodeSelector)
      .filter(([key]) => key !== HOSTNAME_LABEL && !managedProductKeys.has(key))
      .map(([key, value]) => ({ key, value: stringValue(value) })),
  )

  useEffect(() => {
    if (managedProductKeys.size === 0) {
      return
    }
    setLabelRows((rows) => {
      const filtered = rows.filter((row) => !managedProductKeys.has(row.key))
      return filtered.length === rows.length ? rows : filtered
    })
  }, [managedProductKeys])

  const placementLabels = placement?.labels ?? []
  const placementTaints = placement?.taints ?? []
  const nodeNames = (placement?.nodes ?? []).map((node) => node.name)

  const labelKeyOptions = placementLabels.map((label) => {
    const count = label.values.length
    return {
      value: label.key,
      label: label.key,
      detail: `${count} value${count === 1 ? '' : 's'} on cluster nodes`,
    }
  })
  const valuesForLabel = (key: string) => {
    const found = placementLabels.find((label) => label.key === key)
    return (found?.values ?? []).map((item) => ({
      value: item.value,
      label: item.value,
      detail: `${item.nodes.length} node${item.nodes.length === 1 ? '' : 's'}`,
    }))
  }
  const taintKeys = Array.from(new Set(placementTaints.map((taint) => taint.key))).sort()
  const taintKeyOptions = taintKeys.map((key) => ({ value: key, label: key }))
  const taintValuesFor = (key: string) => {
    const values = Array.from(
      new Set(
        placementTaints
          .filter(
            (taint) => taint.key === key && typeof taint.value === 'string' && taint.value !== '',
          )
          .map((taint) => taint.value as string),
      ),
    ).sort()
    return values.map((value) => ({ value, label: value }))
  }

  const writeTarget = (next: JsonObject) => {
    onChange(next)
  }

  const setSelector = (selector: JsonObject) => {
    const next: JsonObject = { ...target }
    if (Object.keys(selector).length === 0) {
      delete next.nodeSelector
    } else {
      next.nodeSelector = selector
    }
    writeTarget(next)
  }

  const setSelectorKey = (key: string, value: string | undefined) => {
    const next = { ...nodeSelector }
    if (value === undefined || value === '') {
      delete next[key]
    } else {
      next[key] = value
    }
    setSelector(next)
  }

  const selectProduct = (product: string | undefined) => {
    const next = { ...nodeSelector }
    for (const key of managedProductKeys) {
      delete next[key]
    }
    if (product) {
      const selector = productSelectors.get(product)
      if (selector) {
        Object.assign(next, selector)
      }
    }
    setSelector(next)
  }

  const updateLabelRow = (index: number, row: LabelRow) => {
    const previous = labelRows[index]
    const nextRows = labelRows.map((current, i) => (i === index ? row : current))
    setLabelRows(nextRows)
    const nextSelector = { ...nodeSelector }
    if (previous && previous.key !== '') {
      delete nextSelector[previous.key]
    }
    if (row.key.trim() !== '') {
      nextSelector[row.key.trim()] = row.value
    }
    setSelector(nextSelector)
  }

  const removeLabelRow = (index: number) => {
    const previous = labelRows[index]
    setLabelRows(labelRows.filter((_, i) => i !== index))
    if (previous && previous.key !== '') {
      const nextSelector = { ...nodeSelector }
      delete nextSelector[previous.key]
      setSelector(nextSelector)
    }
  }

  const addLabelRow = () => setLabelRows((rows) => [...rows, { key: '', value: '' }])

  const updateToleration = (index: number, patch: JsonObject) => {
    const next = tolerations.map((toleration, i) =>
      i === index ? { ...toleration, ...patch } : toleration,
    )
    writeTarget({ ...target, tolerations: next })
  }

  const addToleration = () => {
    writeTarget({
      ...target,
      tolerations: [
        ...tolerations,
        { key: '', operator: 'Equal', value: '', effect: 'NoSchedule' },
      ],
    })
  }

  const removeToleration = (index: number) => {
    const next = tolerations.filter((_, i) => i !== index)
    const nextTarget: JsonObject = { ...target }
    if (next.length === 0) {
      delete nextTarget.tolerations
    } else {
      nextTarget.tolerations = next
    }
    writeTarget(nextTarget)
  }

  const suggestionsUnavailable = placementQuery.isError
  return (
    <div className="flex flex-col gap-5 rounded-card border border-border bg-neutral-light/40 p-4">
      {suggestionsUnavailable && (
        <Alert variant="info">
          Cluster placement suggestions could not be loaded; you can still type node labels,
          toleration keys and values. Namespace or cluster list permission on nodes may be missing.
        </Alert>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label
            htmlFor="placement-node"
            className="text-xs text-neutral-dark"
            title="Choose a node from the cluster; writes the kubernetes.io/hostname node selector."
          >
            Node
          </Label>
          <Combobox
            id="placement-node"
            value={stringValue(nodeSelector[HOSTNAME_LABEL])}
            options={nodeNames.map((name) => ({ value: name, label: name }))}
            onChange={(next) => setSelectorKey(HOSTNAME_LABEL, next)}
            clearLabel="node"
            placeholder="Any node"
            loading={placementQuery.isPending}
            emptyMessage="No nodes found; you can type a name."
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label
            htmlFor="placement-gpu-model"
            className="text-xs text-neutral-dark"
            title="Choose a GPU product from cluster nodes; writes the node selector labels for that product."
          >
            GPU model
          </Label>
          <Combobox
            id="placement-gpu-model"
            value={selectedProduct}
            options={products.map((product) => ({ value: product, label: product }))}
            onChange={selectProduct}
            clearLabel="GPU model"
            placeholder="Any GPU model"
            loading={capacityQuery.isPending}
            emptyMessage="No GPU models reported on cluster nodes."
          />
        </div>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-semibold">Node labels</legend>
        <p className="text-xs text-neutral-dark">
          Pick a label key to see the values that exist on cluster nodes, or type custom keys and
          values. Selecting a node writes the kubernetes.io/hostname label.
        </p>
        {labelRows.length === 0 && (
          <p className="text-xs text-neutral-dark">No extra node labels yet.</p>
        )}
        {labelRows.map((row, index) => (
          <div key={index} className="grid items-end gap-2 md:grid-cols-[1fr_1fr_auto]">
            <div className="flex flex-col gap-1">
              <Label htmlFor={`placement-label-key-${index}`} className="text-xs text-neutral-dark">
                Label key {index + 1}
              </Label>
              <Combobox
                id={`placement-label-key-${index}`}
                value={row.key}
                options={labelKeyOptions}
                onChange={(next) => updateLabelRow(index, { ...row, key: next ?? '' })}
                clearLabel={`label key ${index + 1}`}
                placeholder="example.com/zone"
                loading={placementQuery.isPending}
                emptyMessage="No label keys found; type one."
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label
                htmlFor={`placement-label-value-${index}`}
                className="text-xs text-neutral-dark"
              >
                Label value {index + 1}
              </Label>
              <Combobox
                id={`placement-label-value-${index}`}
                value={row.value}
                options={valuesForLabel(row.key)}
                onChange={(next) => updateLabelRow(index, { ...row, value: next ?? '' })}
                clearLabel={`label value ${index + 1}`}
                placeholder="value"
                loading={placementQuery.isPending}
                emptyMessage="No values for this key; type one."
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9"
              aria-label={`Remove node label ${row.key || index + 1}`}
              onClick={() => removeLabelRow(index)}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" className="w-fit" onClick={addLabelRow}>
          <Plus aria-hidden="true" />
          Add node label
        </Button>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-semibold">Tolerations</legend>
        <p className="text-xs text-neutral-dark">
          Keys and values come from taints on cluster nodes. Leave the value empty to tolerate all
          values with the Exists operator.
        </p>
        {tolerations.length === 0 && (
          <p className="text-xs text-neutral-dark">No tolerations yet.</p>
        )}
        {tolerations.map((toleration, index) => {
          const key = stringValue(toleration.key)
          const value = stringValue(toleration.value)
          const effect = stringValue(toleration.effect) || 'NoSchedule'
          const valueOptions = taintValuesFor(key)
          const effectOptions = TAINT_EFFECTS.includes(effect)
            ? TAINT_EFFECTS
            : [effect, ...TAINT_EFFECTS]
          return (
            <div key={index} className="grid items-end gap-2 md:grid-cols-[1fr_1fr_auto_auto]">
              <div className="flex flex-col gap-1">
                <Label
                  htmlFor={`placement-toleration-key-${index}`}
                  className="text-xs text-neutral-dark"
                >
                  Taint key {index + 1}
                </Label>
                <Combobox
                  id={`placement-toleration-key-${index}`}
                  value={key}
                  options={taintKeyOptions}
                  onChange={(next) =>
                    updateToleration(index, {
                      key: next ?? '',
                      operator: value === '' && next ? 'Exists' : 'Equal',
                    })
                  }
                  clearLabel={`taint key ${index + 1}`}
                  placeholder="dedicated"
                  loading={placementQuery.isPending}
                  emptyMessage="No taint keys found; type one."
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label
                  htmlFor={`placement-toleration-value-${index}`}
                  className="text-xs text-neutral-dark"
                >
                  Taint value {index + 1}
                </Label>
                <Combobox
                  id={`placement-toleration-value-${index}`}
                  value={value}
                  options={valueOptions}
                  onChange={(next) =>
                    updateToleration(index, {
                      value: next ?? '',
                      operator: (next ?? '') === '' ? 'Exists' : 'Equal',
                    })
                  }
                  clearLabel={`taint value ${index + 1}`}
                  placeholder="empty means any value"
                  loading={placementQuery.isPending}
                  emptyMessage="No taint values for this key; type one."
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label
                  htmlFor={`placement-toleration-effect-${index}`}
                  className="text-xs text-neutral-dark"
                >
                  Effect {index + 1}
                </Label>
                <Select
                  id={`placement-toleration-effect-${index}`}
                  value={effect}
                  onChange={(event) => updateToleration(index, { effect: event.target.value })}
                >
                  {effectOptions.map((option) => (
                    <option key={option} value={option} title={`Toleration effect: ${option}`}>
                      {option}
                    </option>
                  ))}
                </Select>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-9"
                aria-label={`Remove toleration ${key || index + 1}`}
                onClick={() => removeToleration(index)}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
          )
        })}
        <Button type="button" variant="outline" size="sm" className="w-fit" onClick={addToleration}>
          <Plus aria-hidden="true" />
          Add toleration
        </Button>
      </fieldset>
    </div>
  )
}

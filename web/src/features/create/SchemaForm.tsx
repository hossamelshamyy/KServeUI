// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import type { ReactNode } from 'react'

import { useNamespaces } from '@/api/hooks'
import { Combobox } from '@/design-system/ui/combobox'
import { Input, Label } from '@/design-system/ui/input'
import {
  defaultOverlay,
  overlayFor,
  visibleWhenMatches,
  type Overlay,
  type SectionOverlay,
} from '@/lib/overlays'
import {
  isJsonObject,
  isRequiredAt,
  overlayPath,
  parseOverlayPath,
  schemaAtPath,
  schemaProperties,
  schemaType,
  type JsonObject,
  type PathSegment,
} from '@/lib/schemaPath'
import { cn } from '@/lib/utils'
import { FieldShell, KeyValueField, SchemaField } from './SchemaField'
import { PrefillCompatibilityNotice } from './PrefillCompatibilityNotice'

const METRICS_ANNOTATIONS = [
  {
    key: 'serving.kserve.io/enable-metric-aggregation',
    id: 'annotation-metric-aggregation',
    title: 'Metric aggregation',
    help: 'Collect request metrics at the queue proxy (serving.kserve.io/enable-metric-aggregation).',
  },
  {
    key: 'serving.kserve.io/enable-prometheus-scraping',
    id: 'annotation-prometheus-scraping',
    title: 'Prometheus scraping',
    help: 'Expose the aggregated metrics on the Prometheus port (serving.kserve.io/enable-prometheus-scraping).',
  },
]

export interface SchemaFormProps {
  schema: JsonObject
  kind: string
  values: Record<string, unknown>
  setAt: (path: PathSegment[], value: unknown) => void
  removeAt: (path: PathSegment[]) => void
  errorsByPath: Record<string, string[]>
  namespaced: boolean
  isEdit: boolean
  /** Restrict the form to these section ids (wizard steps). */
  activeSectionIds?: string[]
  namespaceFallback: string
}

/**
 * Schema-driven resource form: metadata fields plus the sections defined in
 * the kind's overlay (or a default overlay generated from the schema).
 */
export function SchemaForm({
  schema,
  kind,
  values,
  setAt,
  removeAt,
  errorsByPath,
  namespaced,
  isEdit,
  activeSectionIds,
  namespaceFallback,
}: SchemaFormProps) {
  const namespacesQuery = useNamespaces(namespaced)
  const namespaceOptions = (namespacesQuery.data?.items ?? [])
    .map((item) => item.metadata?.name)
    .filter((name): name is string => typeof name === 'string' && name !== '')
    .map((name) => ({ value: name, label: name }))
  const curated = overlayFor(kind)
  let overlay: Overlay = curated ?? defaultOverlay(schema, kind)
  const sections = [...overlay.sections]
  const listsMetadata = sections.some((section) =>
    section.fields.some((field) => field === 'metadata.name' || field === 'metadata.namespace'),
  )
  if (!listsMetadata) {
    sections.unshift({
      id: 'basic',
      title: 'Basics',
      fields: namespaced
        ? ['metadata.name', 'metadata.namespace', 'metadata.labels']
        : ['metadata.name', 'metadata.labels'],
    })
  }
  overlay = { ...overlay, sections }

  // Fields of spec that no section lists go into an "Other settings" section
  // unless the overlay opts out with hideUnlisted.
  if (!overlay.hideUnlisted) {
    const specSchema = schemaAtPath(schema, ['spec'])
    const unlisted = Object.keys(schemaProperties(specSchema))
      .map((key) => `spec.${key}`)
      .filter(
        (field) =>
          !sections.some((section) =>
            section.fields.some(
              (listed) =>
                listed === field ||
                listed.startsWith(`${field}.`) ||
                listed.startsWith(`${field}[]`),
            ),
          ) && !overlay.fields[field]?.hidden,
      )
    if (unlisted.length > 0) {
      sections.push({ id: 'other', title: 'Other settings', fields: unlisted, advanced: true })
    }
  }

  const visibleSections = activeSectionIds
    ? sections.filter((section) => activeSectionIds.includes(section.id))
    : sections.filter((section) => !section.advanced)
  const advancedSections = activeSectionIds ? [] : sections.filter((section) => section.advanced)
  const basicIsActive = visibleSections.some((section) => section.id === 'basic')

  const renderMetadataField = (fieldPath: string): ReactNode => {
    const metadata = isJsonObject(values.metadata) ? values.metadata : {}
    const fieldOverlay = overlay.fields[fieldPath]
    if (fieldOverlay?.hidden) {
      return null
    }
    if (fieldPath === 'metadata.name') {
      const label = fieldOverlay?.label ?? 'Name'
      const messages = errorsByPath['metadata.name'] ?? []
      return (
        <FieldShell
          key={fieldPath}
          id="metadata-name"
          label={label}
          required
          help={fieldOverlay?.help}
          messages={messages}
          htmlFor="metadata-name"
        >
          <Input
            id="metadata-name"
            value={typeof metadata.name === 'string' ? metadata.name : ''}
            onChange={(event) =>
              event.target.value === ''
                ? removeAt(['metadata', 'name'])
                : setAt(['metadata', 'name'], event.target.value)
            }
            disabled={isEdit}
            required
            spellCheck={false}
            aria-invalid={messages.length > 0 || undefined}
            aria-describedby={messages.length > 0 ? 'metadata-name-error' : undefined}
          />
          {isEdit && <p className="text-xs text-neutral-dark">The name cannot be changed.</p>}
        </FieldShell>
      )
    }
    if (fieldPath === 'metadata.namespace') {
      if (!namespaced) {
        return null
      }
      const label = fieldOverlay?.label ?? 'Namespace'
      const messages = errorsByPath['metadata.namespace'] ?? []
      return (
        <FieldShell
          key={fieldPath}
          id="metadata-namespace"
          label={label}
          required
          help={
            fieldOverlay?.help ??
            (isEdit ? undefined : 'Namespace of the resource (defaults to the selected namespace).')
          }
          messages={messages}
          htmlFor="metadata-namespace"
        >
          <Combobox
            id="metadata-namespace"
            value={typeof metadata.namespace === 'string' ? metadata.namespace : ''}
            options={namespaceOptions}
            onChange={(next) =>
              next === undefined || next === ''
                ? removeAt(['metadata', 'namespace'])
                : setAt(['metadata', 'namespace'], next)
            }
            disabled={isEdit}
            placeholder="default"
            clearLabel={label}
            emptyMessage="No namespaces found; you can type a name."
            aria-invalid={messages.length > 0 || undefined}
            aria-describedby={messages.length > 0 ? 'metadata-namespace-error' : undefined}
          />
        </FieldShell>
      )
    }
    if (fieldPath === 'metadata.labels') {
      const labels = isJsonObject(metadata.labels) ? metadata.labels : {}
      return (
        <FieldShell
          key={fieldPath}
          id="metadata-labels"
          label={fieldOverlay?.label ?? 'Labels'}
          help={fieldOverlay?.help}
          messages={errorsByPath['metadata.labels'] ?? []}
        >
          <KeyValueField
            id="metadata-labels"
            label="Label"
            value={labels}
            onChange={(next) =>
              next ? setAt(['metadata', 'labels'], next) : removeAt(['metadata', 'labels'])
            }
          />
        </FieldShell>
      )
    }
    return null
  }

  const renderField = (fieldPath: string): ReactNode => {
    if (fieldPath.startsWith('metadata.')) {
      return renderMetadataField(fieldPath)
    }
    const segments = parseOverlayPath(fieldPath)
    const fieldSchema = schemaAtPath(schema, segments)
    if (!fieldSchema) {
      return null
    }
    const fieldOverlay = overlay.fields[overlayPath(segments)]
    if (fieldOverlay?.hidden || !visibleWhenMatches(fieldOverlay?.visibleWhen, values)) {
      return null
    }
    const name = segments[segments.length - 1] ?? fieldPath
    const type = schemaType(fieldSchema)
    const wide =
      type === 'object' ||
      type === 'array' ||
      fieldOverlay?.widget === 'json' ||
      fieldOverlay?.widget === 'accelerator' ||
      fieldOverlay?.widget === 'textarea' ||
      fieldOverlay?.widget === 'topology' ||
      fieldOverlay?.widget === 'placement'
    return (
      <div key={fieldPath} className={cn(wide && 'md:col-span-2')}>
        <SchemaField
          schema={fieldSchema}
          path={segments}
          name={name}
          required={isRequiredAt(schema, segments)}
          root={values}
          setAt={setAt}
          removeAt={removeAt}
          overlay={overlay}
          errors={errorsByPath}
          namespace={resolvedNamespace(values, namespaceFallback)}
          forceExpand
        />
      </div>
    )
  }

  const renderSection = (section: SectionOverlay) => {
    if (!visibleWhenMatches(section.visibleWhen, values)) {
      return null
    }
    const sectionFields = section.fields.filter((fieldPath) => {
      if (fieldPath.startsWith('metadata.')) {
        return true
      }
      return visibleWhenMatches(overlay.fields[fieldPath]?.visibleWhen, values)
    })
    if (sectionFields.length === 0) {
      return null
    }
    return (
      <section
        key={section.id}
        aria-labelledby={`section-${section.id}`}
        className="flex flex-col gap-3"
      >
        <div className="flex flex-col gap-1">
          <h2 id={`section-${section.id}`} className="text-base font-bold">
            {section.title}
          </h2>
          {section.description && (
            <p className="text-sm text-neutral-dark">{section.description}</p>
          )}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {sectionFields.map((fieldPath) => renderField(fieldPath))}
          {section.id === 'basic' && basicIsActive && overlay.metricsAnnotations && (
            <div className="flex flex-col gap-2 md:col-span-2">
              <p className="text-sm font-semibold">Metrics</p>
              {METRICS_ANNOTATIONS.map((item) => (
                <MetricsAnnotationSwitch
                  key={item.key}
                  id={item.id}
                  title={item.title}
                  help={item.help}
                  annotationKey={item.key}
                  values={values}
                  setAt={setAt}
                  removeAt={removeAt}
                />
              ))}
            </div>
          )}
        </div>
      </section>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      {visibleSections.map(renderSection)}
      {advancedSections.length > 0 && (
        <details className="rounded-card border border-border bg-card p-4">
          <summary className="cursor-pointer text-base font-bold">Advanced settings</summary>
          <div className="mt-4 flex flex-col gap-6">{advancedSections.map(renderSection)}</div>
        </details>
      )}
      {(kind === 'LLMInferenceService' || kind === 'LLMInferenceServiceConfig') && (
        <PrefillCompatibilityNotice values={values} />
      )}
    </div>
  )
}

function resolvedNamespace(values: Record<string, unknown>, fallback: string): string {
  const metadata = isJsonObject(values.metadata) ? values.metadata : {}
  if (typeof metadata.namespace === 'string' && metadata.namespace.trim() !== '') {
    return metadata.namespace.trim()
  }
  return fallback
}

function MetricsAnnotationSwitch({
  id,
  title,
  help,
  annotationKey,
  values,
  setAt,
  removeAt,
}: {
  id: string
  title: string
  help: string
  annotationKey: string
  values: Record<string, unknown>
  setAt: (path: PathSegment[], value: unknown) => void
  removeAt: (path: PathSegment[]) => void
}) {
  const metadata = isJsonObject(values.metadata) ? values.metadata : {}
  const annotations = isJsonObject(metadata.annotations) ? metadata.annotations : {}
  const checked = annotations[annotationKey] === 'true'
  const describedBy = `${id}-help`
  return (
    <div className="flex items-start gap-2">
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 size-4 accent-primary"
        checked={checked}
        aria-describedby={describedBy}
        onChange={(event) => {
          const next: Record<string, unknown> = { ...annotations }
          if (event.target.checked) {
            next[annotationKey] = 'true'
          } else {
            delete next[annotationKey]
          }
          if (Object.keys(next).length === 0) {
            removeAt(['metadata', 'annotations'])
          } else {
            setAt(['metadata', 'annotations'], next)
          }
        }}
      />
      <div className="flex flex-col gap-0.5">
        <Label htmlFor={id} className="text-sm font-semibold">
          {title}
        </Label>
        <p id={describedBy} className="text-xs text-neutral-dark">
          {help}
        </p>
      </div>
    </div>
  )
}

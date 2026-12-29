// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { Plus, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { useReference } from '@/api/hooks'
import { Skeleton } from '@/design-system/ui/alert'
import { Button } from '@/design-system/ui/button'
import { Combobox, type ComboboxOption } from '@/design-system/ui/combobox'
import { Input, Label, Select, Textarea } from '@/design-system/ui/input'
import { boilerplates, getBoilerplate } from '@/lib/boilerplates'
import { visibleWhenMatches, type FieldOverlay, type Overlay } from '@/lib/overlays'
import {
  dotPath,
  getAtPath,
  humanize,
  isJsonObject,
  overlayPath,
  schemaProperties,
  schemaRequired,
  schemaType,
  type JsonObject,
  type PathSegment,
} from '@/lib/schemaPath'
import { cn } from '@/lib/utils'
import { AcceleratorPicker } from '@/features/capacity/AcceleratorPicker'
import { PlacementEditor } from '@/features/capacity/PlacementEditor'
import { EppBuilder } from './EppBuilder'
import { FieldInfo } from './FieldInfo'

export interface SchemaFieldProps {
  schema: JsonObject
  path: PathSegment[]
  name: string
  required?: boolean
  root: Record<string, unknown>
  setAt: (path: PathSegment[], value: unknown) => void
  removeAt: (path: PathSegment[]) => void
  overlay?: Overlay
  errors: Record<string, string[]>
  namespace: string
  /** Render objects and arrays expanded (true for fields listed in a section). */
  forceExpand?: boolean
  depth?: number
}

function fieldId(path: PathSegment[]): string {
  return `field-${path
    .map(String)
    .join('-')
    .replace(/[^a-zA-Z0-9_-]/g, '-')}`
}

function errorMessages(errors: Record<string, string[]>, path: PathSegment[]): string[] {
  return errors[dotPath(path)] ?? []
}

interface FieldShellProps {
  id: string
  label: string
  required?: boolean
  help?: string
  tooltip?: string
  messages: string[]
  htmlFor?: string
  children: ReactNode
}

export function FieldShell({
  id,
  label,
  required,
  help,
  tooltip,
  messages,
  htmlFor,
  children,
}: FieldShellProps) {
  const helpId = help ? `${id}-help` : undefined
  const errorId = messages.length > 0 ? `${id}-error` : undefined
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-center gap-1">
        <Label htmlFor={htmlFor ?? id} className="text-sm font-semibold">
          {label}
          {required && (
            <>
              <span className="ml-0.5 text-danger" aria-hidden="true">
                *
              </span>
              <span className="sr-only"> (required)</span>
            </>
          )}
        </Label>
        {tooltip && <FieldInfo label={label} content={tooltip} />}
      </div>
      {children}
      {help && (
        <p id={helpId} className="text-xs text-neutral-dark">
          {help}
        </p>
      )}
      {messages.length > 0 && (
        <ul id={errorId} className="flex flex-col gap-0.5 text-xs text-danger">
          {messages.map((message, index) => (
            <li key={index}>{message}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

function scalarOrUndefined(value: unknown): string {
  if (value === undefined || value === null) {
    return ''
  }
  return typeof value === 'object' ? '' : String(value)
}

/** JSON text area that keeps local text while the user types and only emits valid JSON. */
function JsonField({
  id,
  value,
  onChange,
  placeholder,
  invalid,
  describedBy,
  boilerplate,
}: {
  id: string
  value: unknown
  onChange: (value: unknown) => void
  placeholder?: string
  invalid?: boolean
  describedBy?: string
  boilerplate?: string
}) {
  const stringify = (input: unknown) => (input === undefined ? '' : JSON.stringify(input, null, 2))
  const [text, setText] = useState(() => stringify(value))
  const [parseError, setParseError] = useState<string | null>(null)
  const [confirmReplace, setConfirmReplace] = useState(false)
  const lastValue = useRef(value)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const starter = getBoilerplate(boilerplate)
  const starterLabel = boilerplate ? boilerplates[boilerplate]?.label : undefined
  const insertStarter = () => {
    if (starter === undefined) {
      return
    }
    const next = JSON.parse(JSON.stringify(starter)) as unknown
    const nextText = JSON.stringify(next, null, 2)
    setText(nextText)
    setParseError(null)
    setConfirmReplace(false)
    lastValue.current = next
    onChangeRef.current(next)
  }

  useEffect(() => {
    if (JSON.stringify(lastValue.current) !== JSON.stringify(value)) {
      lastValue.current = value
      setText(stringify(value))
      setParseError(null)
    }
  }, [value])

  const messageId = `${id}-json-error`
  const handleChange = (next: string) => {
    setText(next)
    if (next.trim() === '') {
      setParseError(null)
      lastValue.current = undefined
      onChangeRef.current(undefined)
      return
    }
    try {
      const parsed: unknown = JSON.parse(next)
      setParseError(null)
      lastValue.current = parsed
      onChangeRef.current(parsed)
    } catch (error) {
      setParseError(error instanceof Error ? error.message : 'Invalid JSON')
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <Textarea
        id={id}
        rows={5}
        spellCheck={false}
        value={text}
        placeholder={placeholder}
        onChange={(event) => handleChange(event.target.value)}
        aria-invalid={invalid || parseError !== null ? true : undefined}
        aria-describedby={
          [describedBy, parseError ? messageId : undefined].filter(Boolean).join(' ') || undefined
        }
      />
      {parseError && (
        <p id={messageId} className="text-xs text-danger">
          Invalid JSON: {parseError}
        </p>
      )}
      {starter !== undefined && (
        <div className="flex flex-wrap items-center gap-2">
          {text.trim() === '' && (
            <Button type="button" variant="outline" size="sm" onClick={insertStarter}>
              Insert {starterLabel ?? 'starter template'}
            </Button>
          )}
          {text.trim() !== '' && !confirmReplace && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmReplace(true)}>
              Replace with starter
            </Button>
          )}
          {confirmReplace && (
            <>
              <span className="text-xs text-neutral-dark">
                Replace the existing JSON with the starter template?
              </span>
              <Button type="button" variant="destructive" size="sm" onClick={insertStarter}>
                Replace
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmReplace(false)}
              >
                Cancel
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

/** Editor for string maps such as labels, annotations and resource limits. */
export function KeyValueField({
  id,
  label,
  value,
  onChange,
}: {
  id: string
  label: string
  value: unknown
  onChange: (next: Record<string, unknown> | undefined) => void
}) {
  const object = isJsonObject(value) ? value : {}
  const entries = Object.entries(object)

  const setValueAt = (index: number, newValue: string) => {
    const next: Record<string, unknown> = {}
    entries.forEach(([key, current], i) => {
      next[key] = i === index ? newValue : current
    })
    onChange(next)
  }

  const renameKey = (index: number, newKey: string) => {
    const key = newKey.trim()
    if (key === '' || key === entries[index][0] || key in object) {
      return
    }
    const next: Record<string, unknown> = {}
    entries.forEach(([current, currentValue], i) => {
      next[i === index ? key : current] = currentValue
    })
    onChange(next)
  }

  const remove = (index: number) => {
    const next: Record<string, unknown> = {}
    entries.forEach(([key, currentValue], i) => {
      if (i !== index) {
        next[key] = currentValue
      }
    })
    onChange(Object.keys(next).length === 0 ? undefined : next)
  }

  const add = () => {
    let n = entries.length + 1
    let key = `key${n}`
    while (key in object) {
      n += 1
      key = `key${n}`
    }
    onChange({ ...object, [key]: '' })
  }

  return (
    <div className="flex flex-col gap-2">
      {entries.length === 0 && <p className="text-xs text-neutral-dark">No entries yet.</p>}
      {entries.map(([key, currentValue], index) => (
        <div key={`${index}-${key}`} className="flex items-center gap-2">
          <Input
            aria-label={`${label} key ${index + 1}`}
            defaultValue={key}
            key={`${index}-${key}-name`}
            onBlur={(event) => renameKey(index, event.target.value)}
            className="h-8 w-2/5 font-mono text-xs"
            spellCheck={false}
          />
          <Input
            aria-label={`${label} value ${index + 1}`}
            value={scalarOrUndefined(currentValue)}
            onChange={(event) => setValueAt(index, event.target.value)}
            className="h-8 flex-1 font-mono text-xs"
            spellCheck={false}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 shrink-0"
            aria-label={`Remove ${label} entry ${key}`}
            onClick={() => remove(index)}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" className="w-fit" onClick={add}>
        <Plus aria-hidden="true" />
        Add entry
      </Button>
      {/* id is placed on the hidden heading target for label association */}
      <span id={id} className="sr-only">
        {label}
      </span>
    </div>
  )
}

function ReferenceField({
  id,
  referenceId,
  label,
  value,
  onChange,
  namespace,
  invalid,
  describedBy,
  clearable,
  referenceParams,
  optionDescriptions,
}: {
  id: string
  referenceId: string
  label: string
  value: string
  onChange: (value: string | undefined) => void
  namespace: string
  invalid?: boolean
  describedBy?: string
  clearable?: boolean
  referenceParams?: Record<string, string>
  optionDescriptions?: Record<string, string>
}) {
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [serverSearch, setServerSearch] = useState(false)
  const paramsKey = JSON.stringify(referenceParams ?? {})
  const previousParamsKey = useRef(paramsKey)

  useEffect(() => {
    if (previousParamsKey.current === paramsKey) {
      return
    }
    previousParamsKey.current = paramsKey
    setSearch('')
    setDebouncedSearch('')
    setServerSearch(false)
    if (value !== '') {
      onChange(undefined)
    }
  }, [paramsKey, value, onChange])

  // Search the server only after the first page was truncated (large
  // namespaces), and only once the user pauses typing.
  useEffect(() => {
    if (!serverSearch) {
      setDebouncedSearch('')
      return
    }
    if (search === '') {
      setDebouncedSearch('')
      return
    }
    const timer = window.setTimeout(() => setDebouncedSearch(search), 250)
    return () => window.clearTimeout(timer)
  }, [search, serverSearch])

  const query = useReference(referenceId, namespace, {
    search: debouncedSearch || undefined,
    params: referenceParams,
  })
  const truncated = query.data?.truncated === true
  useEffect(() => {
    if (truncated) {
      setServerSearch(true)
    }
  }, [truncated])

  if (query.isPending) {
    return <Skeleton className="h-9 w-full" />
  }

  const options = query.data?.options ?? []
  const forbidden = query.data?.forbidden ?? []
  const unavailable = query.isError || (options.length === 0 && !serverSearch)

  if (unavailable) {
    const hint = query.isError
      ? 'Options could not be loaded; type the name instead.'
      : query.data?.hint
        ? `${query.data.hint} You can type a value instead.`
        : forbidden.length > 0
          ? `You may not list ${forbidden.map((source) => source.resource).join(', ')}; type the name instead.`
          : 'No options were found in this cluster; you can type a value.'
    return (
      <div className="flex flex-col gap-1">
        <Input
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value === '' ? undefined : event.target.value)}
          placeholder={`Enter ${label.toLowerCase()}`}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          spellCheck={false}
        />
        <p className="text-xs text-neutral-dark">{hint}</p>
      </div>
    )
  }

  const comboboxOptions: ComboboxOption[] = options.map((option) => ({
    value: option.value,
    label: option.label,
    detail: option.detail,
    description:
      optionDescriptions?.[option.value] ??
      `Allowed value: ${option.value}${option.detail ? ` — ${option.detail}` : ''}`,
  }))

  return (
    <Combobox
      id={id}
      value={value}
      options={comboboxOptions}
      onChange={(next) => onChange(next)}
      placeholder={`Select or type ${label.toLowerCase()}…`}
      emptyMessage="No matching options."
      loading={serverSearch && query.isFetching}
      onSearchChange={(next) => setSearch(next)}
      clearable={clearable}
      clearLabel={label}
      aria-invalid={invalid}
      aria-describedby={describedBy}
    />
  )
}

function ReferenceArrayField({
  id,
  referenceId,
  label,
  value,
  onChange,
  namespace,
  invalid,
  describedBy,
  optionDescriptions,
}: {
  id: string
  referenceId: string
  label: string
  value: unknown
  onChange: (value: string[] | undefined) => void
  namespace: string
  invalid?: boolean
  describedBy?: string
  optionDescriptions?: Record<string, string>
}) {
  const items = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item !== '')
    : []
  const query = useReference(referenceId, namespace)
  const options = query.data?.options ?? []
  const comboboxOptions: ComboboxOption[] = options.map((option) => ({
    value: option.value,
    label: option.label,
    detail: option.detail,
    description:
      optionDescriptions?.[option.value] ??
      `Allowed value: ${option.value}${option.detail ? ` — ${option.detail}` : ''}`,
  }))
  const add = (next: string | undefined) => {
    const clean = next?.trim()
    if (!clean || items.includes(clean)) {
      return
    }
    onChange([...items, clean])
  }
  const remove = (item: string) => {
    const next = items.filter((candidate) => candidate !== item)
    onChange(next.length > 0 ? next : undefined)
  }
  return (
    <div className="flex flex-col gap-2">
      {items.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={`Selected ${label.toLowerCase()}`}>
          {items.map((item) => (
            <li
              key={item}
              className="inline-flex items-center gap-1 rounded-badge border border-border bg-neutral-light px-2 py-1 text-xs font-semibold"
            >
              {item}
              <button
                type="button"
                aria-label={`Remove ${item}`}
                className="rounded-full p-0.5 hover:bg-card focus-visible:outline-2 focus-visible:outline-primary"
                onClick={() => remove(item)}
              >
                <X aria-hidden="true" className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Combobox
        key={`${referenceId}-${items.length}-${namespace}`}
        id={id}
        value=""
        options={comboboxOptions.filter((option) => !items.includes(option.value))}
        onChange={add}
        placeholder={
          query.isPending ? 'Loading options…' : `Select or type ${label.toLowerCase()}…`
        }
        emptyMessage="No matching options; type a name and press Enter."
        clearable={false}
        commitOnChange={false}
        loading={query.isFetching}
        aria-invalid={invalid}
        aria-describedby={describedBy}
      />
      {query.data?.hint && <p className="text-xs text-neutral-dark">{query.data.hint}</p>}
      {query.isError && (
        <p className="text-xs text-neutral-dark">
          Options could not be loaded; type a name and press Enter, or add values in the YAML tab.
        </p>
      )}
      {!query.isPending && !query.isError && options.length === 0 && (
        <p className="text-xs text-neutral-dark">
          No existing {label.toLowerCase()} found; type a name and press Enter.
        </p>
      )}
    </div>
  )
}

function isWideSchema(schema: JsonObject, field: FieldOverlay | undefined): boolean {
  if (
    field?.widget === 'json' ||
    field?.widget === 'accelerator' ||
    field?.widget === 'textarea' ||
    field?.widget === 'topology' ||
    field?.widget === 'placement'
  ) {
    return true
  }
  const type = schemaType(schema)
  return type === 'object' || type === 'array'
}

interface ObjectPropertiesProps {
  schema: JsonObject
  path: PathSegment[]
  root: Record<string, unknown>
  setAt: SchemaFieldProps['setAt']
  removeAt: SchemaFieldProps['removeAt']
  overlay?: Overlay
  errors: Record<string, string[]>
  namespace: string
  depth: number
}

function ObjectProperties({
  schema,
  path,
  root,
  setAt,
  removeAt,
  overlay,
  errors,
  namespace,
  depth,
}: ObjectPropertiesProps) {
  const properties = schemaProperties(schema)
  const required = new Set(schemaRequired(schema))
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {Object.entries(properties).map(([key, childSchema]) => {
        const childPath = [...path, key]
        const childOverlay = overlay?.fields[overlayPath(childPath)]
        return (
          <div key={key} className={cn(isWideSchema(childSchema, childOverlay) && 'md:col-span-2')}>
            <SchemaField
              schema={childSchema}
              path={childPath}
              name={key}
              required={required.has(key)}
              root={root}
              setAt={setAt}
              removeAt={removeAt}
              overlay={overlay}
              errors={errors}
              namespace={namespace}
              forceExpand={childOverlay !== undefined && childOverlay.widget !== 'json'}
              depth={depth}
            />
          </div>
        )
      })}
    </div>
  )
}

function TopologyField({
  id,
  label,
  help,
  tooltip,
  messages,
  value,
  onChange,
}: {
  id: string
  label: string
  help?: string
  tooltip?: string
  messages: string[]
  value: unknown
  onChange: (value: Record<string, unknown> | undefined) => void
}) {
  const mode = value !== undefined && value !== null ? 'pd' : 'single'
  const lastPrefill = useRef<Record<string, unknown> | undefined>(
    isJsonObject(value) ? value : undefined,
  )
  if (isJsonObject(value)) {
    lastPrefill.current = value
  }
  return (
    <FieldShell
      id={id}
      label={label}
      help={help}
      tooltip={tooltip}
      messages={messages}
      htmlFor={id}
    >
      <Select
        id={id}
        value={mode}
        onChange={(event) => {
          if (event.target.value === 'single') {
            onChange(undefined)
            return
          }
          const stored = lastPrefill.current
          const next = isJsonObject(stored)
            ? (JSON.parse(JSON.stringify(stored)) as Record<string, unknown>)
            : {}
          onChange(next)
        }}
      >
        <option value="single">Single-node (prefill and decode in one workload)</option>
        <option value="pd">Prefill/Decode disaggregated</option>
      </Select>
    </FieldShell>
  )
}

export function SchemaField(props: SchemaFieldProps) {
  const {
    schema,
    path,
    name,
    required,
    root,
    setAt,
    removeAt,
    overlay,
    errors,
    namespace,
    forceExpand,
    depth = 0,
  } = props
  const overlayKey = overlayPath(path)
  const fieldOverlay = overlay?.fields[overlayKey]
  if (fieldOverlay?.hidden || !visibleWhenMatches(fieldOverlay?.visibleWhen, root)) {
    return null
  }

  const value = getAtPath(root, path)
  const type = schemaType(schema)
  const id = fieldId(path)
  const label = fieldOverlay?.label ?? humanize(name)
  const description = typeof schema.description === 'string' ? schema.description : undefined
  const help = fieldOverlay?.help ?? description
  const tooltipMeta = [`Field: ${dotPath(path) || '(root)'}`, `Type: ${type}`]
  if (required) {
    tooltipMeta.push('Required')
  }
  if (schema.default !== undefined) {
    tooltipMeta.push(`Default: ${JSON.stringify(schema.default)}`)
  }
  if (Array.isArray(schema.enum)) {
    tooltipMeta.push(`Allowed values: ${schema.enum.map(String).join(', ')}`)
  }
  if (typeof schema.pattern === 'string' && schema.pattern.length <= 120) {
    tooltipMeta.push(`Pattern: ${schema.pattern}`)
  }
  const tooltip = help ? `${help}\n${tooltipMeta.join(' · ')}` : tooltipMeta.join(' · ')
  const messages = errorMessages(errors, path)
  const helpId = help ? `${id}-help` : undefined
  const errorId = messages.length > 0 ? `${id}-error` : undefined
  const describedBy = [helpId, errorId].filter(Boolean).join(' ') || undefined
  const invalid = messages.length > 0
  const setValue = (next: unknown) => {
    if (next === undefined) {
      removeAt(path)
    } else {
      setAt(path, next)
    }
  }

  const widget = fieldOverlay?.widget

  // Accelerator picker writes to its own target path in the root object.
  if (widget === 'accelerator') {
    const targetPath = (fieldOverlay?.targetPath ?? dotPath(path)).split('.')
    const targetValue = getAtPath(root, targetPath)
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1">
          <p className="text-sm font-semibold">{label}</p>
          <FieldInfo label={label} content={tooltip} />
        </div>
        {help && <p className="text-xs text-neutral-dark">{help}</p>}
        <AcceleratorPicker
          namespace={namespace}
          value={targetValue}
          onChange={(next) => setAt(targetPath, next)}
        />
        {messages.length > 0 && (
          <ul id={errorId} className="text-xs text-danger">
            {messages.map((message, index) => (
              <li key={index}>{message}</li>
            ))}
          </ul>
        )}
      </div>
    )
  }

  if (widget === 'placement') {
    const targetPath = (fieldOverlay?.targetPath ?? dotPath(path.slice(0, -1)))
      .split('.')
      .filter((segment) => segment !== '')
    const targetValue = getAtPath(root, targetPath)
    const targetObject = isJsonObject(targetValue) ? targetValue : {}
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1">
          <p className="text-sm font-semibold">{label}</p>
          <FieldInfo label={label} content={tooltip} />
        </div>
        {help && <p className="text-xs text-neutral-dark">{help}</p>}
        <PlacementEditor target={targetObject} onChange={(next) => setAt(targetPath, next)} />
        {messages.length > 0 && (
          <ul id={errorId} className="text-xs text-danger">
            {messages.map((message, index) => (
              <li key={index}>{message}</li>
            ))}
          </ul>
        )}
      </div>
    )
  }

  if (widget === 'topology') {
    const targetPath = (fieldOverlay?.targetPath ?? overlayKey)
      .split('.')
      .filter((segment) => segment !== '')
    const targetValue = getAtPath(root, targetPath)
    return (
      <TopologyField
        id={id}
        label={label}
        help={help}
        tooltip={tooltip}
        messages={messages}
        value={targetValue}
        onChange={(next) => {
          if (next === undefined) {
            removeAt(targetPath)
          } else {
            setAt(targetPath, next)
          }
        }}
      />
    )
  }

  if (widget === 'reference') {
    const referenceId = fieldOverlay?.reference ?? name
    const referenceParams: Record<string, string> = {}
    const parentPath = path.slice(0, -1)
    for (const [param, siblingPath] of Object.entries(fieldOverlay?.referenceParams ?? {})) {
      const siblingValue = getAtPath(root, [...parentPath, ...siblingPath.split('.')])
      if (typeof siblingValue === 'string' && siblingValue !== '') {
        referenceParams[param] = siblingValue
      }
    }
    return (
      <FieldShell
        id={id}
        label={label}
        required={required}
        help={help}
        messages={messages}
        tooltip={tooltip}
        htmlFor={id}
      >
        <ReferenceField
          key={`${referenceId}-${namespace}`}
          id={id}
          referenceId={referenceId}
          label={label}
          value={scalarOrUndefined(value)}
          onChange={(next) => setValue(next)}
          namespace={namespace}
          invalid={invalid}
          describedBy={describedBy}
          clearable={!required}
          referenceParams={referenceParams}
          optionDescriptions={fieldOverlay?.optionDescriptions}
        />
      </FieldShell>
    )
  }

  if (widget === 'epp') {
    return (
      <FieldShell
        id={id}
        label={label}
        required={required}
        help={help}
        messages={messages}
        tooltip={tooltip}
      >
        <EppBuilder value={value} onChange={(next) => setValue(next)} />
      </FieldShell>
    )
  }

  if (widget === 'reference-array') {
    const referenceId = fieldOverlay?.reference ?? name
    return (
      <FieldShell
        id={id}
        label={label}
        required={required}
        help={help}
        messages={messages}
        tooltip={tooltip}
      >
        <ReferenceArrayField
          id={id}
          referenceId={referenceId}
          label={label}
          value={value}
          onChange={(next) => setValue(next)}
          namespace={namespace}
          invalid={invalid}
          describedBy={describedBy}
          optionDescriptions={fieldOverlay?.optionDescriptions}
        />
      </FieldShell>
    )
  }

  if (widget === 'json' || type === 'object' || type === 'array') {
    const properties = schemaProperties(schema)
    const expand = forceExpand === true

    if (widget === 'json') {
      return (
        <FieldShell
          id={id}
          label={label}
          required={required}
          help={help}
          messages={messages}
          tooltip={tooltip}
          htmlFor={id}
        >
          <JsonField
            id={id}
            value={value}
            onChange={(next) => setValue(next)}
            placeholder={fieldOverlay?.placeholder}
            invalid={invalid}
            describedBy={describedBy}
            boilerplate={fieldOverlay?.boilerplate}
          />
        </FieldShell>
      )
    }

    if (type === 'object') {
      if (Object.keys(properties).length === 0) {
        const additional = schema.additionalProperties
        const preserveUnknown = schema['x-kubernetes-preserve-unknown-fields'] === true
        const complexValues =
          preserveUnknown ||
          (isJsonObject(additional) &&
            additional.type === 'object' &&
            !isJsonObject(additional.properties))
        if (complexValues) {
          return (
            <FieldShell
              id={id}
              label={label}
              required={required}
              help={help}
              messages={messages}
              tooltip={tooltip}
              htmlFor={id}
            >
              <JsonField
                id={id}
                value={value}
                onChange={(next) => setValue(next)}
                placeholder={fieldOverlay?.placeholder ?? '{}'}
                invalid={invalid}
                describedBy={describedBy}
                boilerplate={fieldOverlay?.boilerplate}
              />
            </FieldShell>
          )
        }
        return (
          <FieldShell
            id={id}
            label={label}
            required={required}
            help={help}
            messages={messages}
            tooltip={tooltip}
          >
            <KeyValueField
              id={id}
              label={label}
              value={value}
              onChange={(next) => setValue(next)}
            />
          </FieldShell>
        )
      }
      if (!expand) {
        return (
          <FieldShell
            id={id}
            label={label}
            required={required}
            help={help}
            messages={messages}
            tooltip={tooltip}
            htmlFor={id}
          >
            <JsonField
              id={id}
              value={value}
              onChange={(next) => setValue(next)}
              placeholder="{}"
              invalid={invalid}
              describedBy={describedBy}
              boilerplate={fieldOverlay?.boilerplate}
            />
          </FieldShell>
        )
      }
      return (
        <fieldset className="flex min-w-0 flex-col gap-3 rounded-card border border-border p-4">
          <legend className="px-1 text-sm font-semibold">
            {label}
            {required && (
              <span className="ml-0.5 text-danger" aria-hidden="true">
                *
              </span>
            )}
          </legend>
          {help && (
            <p id={helpId} className="text-xs text-neutral-dark">
              {help}
            </p>
          )}
          <ObjectProperties
            schema={schema}
            path={path}
            root={root}
            setAt={setAt}
            removeAt={removeAt}
            overlay={overlay}
            errors={errors}
            namespace={namespace}
            depth={depth + 1}
          />
          {messages.length > 0 && (
            <ul id={errorId} className="text-xs text-danger">
              {messages.map((message, index) => (
                <li key={index}>{message}</li>
              ))}
            </ul>
          )}
        </fieldset>
      )
    }

    // arrays
    const items = Array.isArray(value) ? value : []
    const itemSchema: JsonObject = isJsonObject(schema.items) ? schema.items : {}
    const itemType = schemaType(itemSchema)
    const itemProperties = schemaProperties(itemSchema)

    if (!expand) {
      return (
        <FieldShell
          id={id}
          label={label}
          required={required}
          help={help}
          messages={messages}
          tooltip={tooltip}
          htmlFor={id}
        >
          <JsonField
            id={id}
            value={value}
            onChange={(next) => setValue(next)}
            placeholder="[]"
            invalid={invalid}
            describedBy={describedBy}
          />
        </FieldShell>
      )
    }

    const addItem = () => {
      const next = [
        ...items,
        itemType === 'object' && Object.keys(itemProperties).length > 0 ? {} : '',
      ]
      setAt(path, next)
    }
    const removeItem = (index: number) => {
      const next = items.filter((_, i) => i !== index)
      if (next.length === 0) {
        removeAt(path)
      } else {
        setAt(path, next)
      }
    }

    if (itemType === 'object' && Object.keys(itemProperties).length > 0) {
      return (
        <fieldset className="flex min-w-0 flex-col gap-3 rounded-card border border-border p-4">
          <legend className="px-1 text-sm font-semibold">
            {label}
            {required && (
              <span className="ml-0.5 text-danger" aria-hidden="true">
                *
              </span>
            )}
          </legend>
          {help && (
            <p id={helpId} className="text-xs text-neutral-dark">
              {help}
            </p>
          )}
          {items.length === 0 && (
            <p className="text-xs text-neutral-dark">No {label.toLowerCase()} yet.</p>
          )}
          {items.map((_, index) => (
            <div
              key={index}
              className="flex flex-col gap-3 rounded-control border border-border bg-neutral-light/30 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold tracking-wide text-neutral-dark uppercase">
                  {label} {index + 1}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${label} ${index + 1}`}
                  onClick={() => removeItem(index)}
                >
                  <Trash2 aria-hidden="true" />
                  Remove
                </Button>
              </div>
              <ObjectProperties
                schema={itemSchema}
                path={[...path, index]}
                root={root}
                setAt={setAt}
                removeAt={removeAt}
                overlay={overlay}
                errors={errors}
                namespace={namespace}
                depth={depth + 1}
              />
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" className="w-fit" onClick={addItem}>
            <Plus aria-hidden="true" />
            Add {label.toLowerCase()}
          </Button>
          {messages.length > 0 && (
            <ul id={errorId} className="text-xs text-danger">
              {messages.map((message, index) => (
                <li key={index}>{message}</li>
              ))}
            </ul>
          )}
        </fieldset>
      )
    }

    // Arrays of scalars.
    return (
      <FieldShell
        id={id}
        label={label}
        required={required}
        help={help}
        messages={messages}
        tooltip={tooltip}
      >
        <div className="flex flex-col gap-2">
          {items.length === 0 && <p className="text-xs text-neutral-dark">No values yet.</p>}
          {items.map((item, index) => (
            <div key={index} className="flex items-center gap-2">
              <Input
                aria-label={`${label} item ${index + 1}`}
                value={scalarOrUndefined(item)}
                onChange={(event) => {
                  const next = [...items]
                  const raw = event.target.value
                  if (itemType === 'integer' || itemType === 'number') {
                    next[index] = raw === '' ? '' : Number(raw)
                  } else {
                    next[index] = raw
                  }
                  setAt(path, next)
                }}
                className="h-8 font-mono text-xs"
                spellCheck={false}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8 shrink-0"
                aria-label={`Remove ${label} item ${index + 1}`}
                onClick={() => removeItem(index)}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" className="w-fit" onClick={addItem}>
            <Plus aria-hidden="true" />
            Add value
          </Button>
        </div>
      </FieldShell>
    )
  }

  if (Array.isArray(schema.enum)) {
    const options = schema.enum.filter((option) => option !== null && option !== undefined)
    const stringValue = scalarOrUndefined(value)
    if (options.length > 8) {
      return (
        <FieldShell
          id={id}
          label={label}
          required={required}
          help={help}
          messages={messages}
          tooltip={tooltip}
          htmlFor={id}
        >
          <Combobox
            id={id}
            value={stringValue}
            options={options.map((option) => ({
              value: String(option),
              label: String(option),
              description:
                fieldOverlay?.optionDescriptions?.[String(option)] ??
                `Allowed value: ${String(option)}`,
            }))}
            onChange={(next) => {
              if (next === undefined) {
                setValue(undefined)
              } else if (type === 'integer' || type === 'number') {
                setValue(Number(next))
              } else {
                setValue(next)
              }
            }}
            placeholder="Select or type…"
            clearable={!required}
            clearLabel={label}
            aria-invalid={invalid}
            aria-describedby={describedBy}
          />
        </FieldShell>
      )
    }
    return (
      <FieldShell
        id={id}
        label={label}
        required={required}
        help={help}
        messages={messages}
        tooltip={tooltip}
        htmlFor={id}
      >
        <Select
          id={id}
          value={stringValue}
          onChange={(event) => {
            const raw = event.target.value
            if (raw === '') {
              setValue(undefined)
            } else if (type === 'integer' || type === 'number') {
              setValue(Number(raw))
            } else {
              setValue(raw)
            }
          }}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className="w-full"
          onKeyDown={(event) => {
            if (!required && (event.key === 'Backspace' || event.key === 'Delete')) {
              event.preventDefault()
              setValue(undefined)
            }
          }}
        >
          <option value="">{required ? 'Select…' : 'None'}</option>
          {options.map((option) => (
            <option
              key={String(option)}
              value={String(option)}
              title={
                fieldOverlay?.optionDescriptions?.[String(option)] ??
                `Allowed value: ${String(option)}`
              }
            >
              {String(option)}
            </option>
          ))}
        </Select>
      </FieldShell>
    )
  }

  if (type === 'boolean') {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2 pt-1">
          <input
            id={id}
            type="checkbox"
            className="size-4 accent-primary"
            checked={value === true}
            onChange={(event) => setAt(path, event.target.checked)}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
          />
          <Label htmlFor={id} className="text-sm font-semibold">
            {label}
          </Label>
          <FieldInfo label={label} content={tooltip} />
        </div>
        {help && (
          <p id={helpId} className="text-xs text-neutral-dark">
            {help}
          </p>
        )}
        {messages.length > 0 && (
          <ul id={errorId} className="text-xs text-danger">
            {messages.map((message, index) => (
              <li key={index}>{message}</li>
            ))}
          </ul>
        )}
      </div>
    )
  }

  if (type === 'integer' || type === 'number') {
    return (
      <FieldShell
        id={id}
        label={label}
        required={required}
        help={help}
        messages={messages}
        tooltip={tooltip}
        htmlFor={id}
      >
        <Input
          id={id}
          type="number"
          step={type === 'integer' ? 1 : 'any'}
          min={typeof schema.minimum === 'number' ? schema.minimum : undefined}
          max={typeof schema.maximum === 'number' ? schema.maximum : undefined}
          value={scalarOrUndefined(value)}
          onChange={(event) => {
            const raw = event.target.value
            if (raw === '') {
              setValue(undefined)
            } else {
              setValue(Number(raw))
            }
          }}
          placeholder={fieldOverlay?.placeholder}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
        />
      </FieldShell>
    )
  }

  // strings, int-or-string and anything else scalar
  const multiline = widget === 'textarea'
  return (
    <FieldShell
      id={id}
      label={label}
      required={required}
      help={help}
      messages={messages}
      tooltip={tooltip}
      htmlFor={id}
    >
      {multiline ? (
        <Textarea
          id={id}
          rows={4}
          value={scalarOrUndefined(value)}
          onChange={(event) => setValue(event.target.value === '' ? undefined : event.target.value)}
          placeholder={fieldOverlay?.placeholder}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
        />
      ) : (
        <Input
          id={id}
          value={scalarOrUndefined(value)}
          onChange={(event) => setValue(event.target.value === '' ? undefined : event.target.value)}
          placeholder={fieldOverlay?.placeholder}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          spellCheck={false}
        />
      )}
    </FieldShell>
  )
}

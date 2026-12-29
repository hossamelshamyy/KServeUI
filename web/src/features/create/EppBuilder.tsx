// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { dump as dumpYaml, load as loadYaml } from 'js-yaml'
import {
  AlertTriangle,
  ArrowDown,
  CheckCircle2,
  Plus,
  Trash2,
  Workflow,
  XCircle,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { Alert } from '@/design-system/ui/alert'
import { Badge } from '@/design-system/ui/badge'
import { Button } from '@/design-system/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/design-system/ui/card'
import { Input, Label, Select, Textarea } from '@/design-system/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/design-system/ui/tabs'
import {
  EPP_PLUGIN_CATALOG,
  EPP_PRESETS,
  catalogEntry,
  cloneEppConfig,
  isFlowControlEnabled,
  isPickerPluginType,
  isRecord,
  pluginRefName,
  pluginRole,
  readInlineEppConfig,
  setFlowControlEnabled,
  summarizeEppConfig,
  validateEppConfig,
  writeInlineEppConfig,
  type EppConfig,
  type EppPlugin,
  type EppPreset,
  type EppSchedulingProfile,
  type EppValidationIssue,
} from '@/lib/epp'
import { cn } from '@/lib/utils'

export interface EppBuilderProps {
  value: unknown
  onChange: (next: Record<string, unknown> | undefined) => void
}

function scalarText(value: unknown): string {
  if (value === undefined || value === null) {
    return ''
  }
  if (typeof value === 'object') {
    return ''
  }
  return String(value)
}

function parseLimit(text: string): string | number | undefined {
  const trimmed = text.trim()
  if (trimmed === '') {
    return undefined
  }
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return Number(trimmed)
  }
  return trimmed
}

function dumpConfig(config: EppConfig): string {
  return String(dumpYaml(config, { noRefs: true, lineWidth: 120, sortKeys: false }))
}

function issueText(issue: EppValidationIssue): string {
  return issue.path ? `${issue.path}: ${issue.message}` : issue.message
}

interface JsonEditorProps {
  id: string
  label: string
  value: unknown
  onChange: (value: unknown) => void
  rows?: number
  placeholder?: string
  help?: string
}

/** JSON textarea that keeps invalid local text and only emits parsed values. */
function JsonEditor({ id, label, value, onChange, rows = 5, placeholder, help }: JsonEditorProps) {
  const stringify = (input: unknown) => (input === undefined ? '' : JSON.stringify(input, null, 2))
  const [text, setText] = useState(() => stringify(value))
  const [error, setError] = useState<string | null>(null)
  const lastValue = useRef(value)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  useEffect(() => {
    if (JSON.stringify(lastValue.current) !== JSON.stringify(value)) {
      lastValue.current = value
      setText(stringify(value))
      setError(null)
    }
  }, [value])

  const errorId = `${id}-error`
  const helpId = help ? `${id}-help` : undefined
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        rows={rows}
        spellCheck={false}
        value={text}
        placeholder={placeholder}
        aria-invalid={error !== null ? true : undefined}
        aria-describedby={
          [helpId, error ? errorId : undefined].filter(Boolean).join(' ') || undefined
        }
        onChange={(event) => {
          const next = event.target.value
          setText(next)
          if (next.trim() === '') {
            setError(null)
            lastValue.current = undefined
            onChangeRef.current(undefined)
            return
          }
          try {
            const parsed: unknown = JSON.parse(next)
            setError(null)
            lastValue.current = parsed
            onChangeRef.current(parsed)
          } catch (parseError) {
            setError(parseError instanceof Error ? parseError.message : 'Invalid JSON')
          }
        }}
      />
      {help && (
        <p id={helpId} className="text-xs text-neutral-dark">
          {help}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-xs text-danger" role="alert">
          Invalid JSON: {error}
        </p>
      )}
    </div>
  )
}

function refOfEntry(entry: unknown): string {
  if (typeof entry === 'string') {
    return entry
  }
  if (isRecord(entry) && typeof entry.pluginRef === 'string') {
    return entry.pluginRef
  }
  return ''
}

function withRef(entry: unknown, ref: string): unknown {
  if (typeof entry === 'string') {
    return ref
  }
  if (isRecord(entry)) {
    return { ...entry, pluginRef: ref }
  }
  return { pluginRef: ref }
}

interface RefListProps {
  idPrefix: string
  label: string
  help: string
  entries: unknown[]
  addLabel: string
  addButtonLabel: string
  onChange: (next: unknown[]) => void
}

/** Edits an array of plugin references while preserving string or object entry shape. */
function RefList({
  idPrefix,
  label,
  help,
  entries,
  addLabel,
  addButtonLabel,
  onChange,
}: RefListProps) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const trimmed = draft.trim()
    if (trimmed === '') {
      return
    }
    onChange([...entries, { pluginRef: trimmed }])
    setDraft('')
  }
  return (
    <div className="flex flex-col gap-2">
      <div>
        <h3 className="text-sm font-semibold">{label}</h3>
        <p className="text-xs text-neutral-dark">{help}</p>
      </div>
      {entries.length === 0 && <p className="text-sm text-neutral-dark">None configured.</p>}
      <ul className="flex flex-col gap-2">
        {entries.map((entry, index) => {
          const inputId = `${idPrefix}-${index}`
          const ref = refOfEntry(entry)
          return (
            <li key={index} className="flex items-end gap-2">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <Label htmlFor={inputId}>{`${label} ${index + 1}`}</Label>
                <Input
                  id={inputId}
                  value={ref}
                  placeholder="plugin name or type"
                  onChange={(event) => {
                    const next = [...entries]
                    next[index] = withRef(entry, event.target.value)
                    onChange(next)
                  }}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove ${label} ${index + 1}`}
                onClick={() => onChange(entries.filter((_, itemIndex) => itemIndex !== index))}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          )
        })}
      </ul>
      <div className="flex items-end gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Label htmlFor={`${idPrefix}-add`}>{addLabel}</Label>
          <Input
            id={`${idPrefix}-add`}
            value={draft}
            placeholder="Plugin name or type"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                add()
              }
            }}
          />
        </div>
        <Button type="button" variant="outline" onClick={add}>
          <Plus aria-hidden="true" />
          {addButtonLabel}
        </Button>
      </div>
    </div>
  )
}

interface ProfileEditorProps {
  index: number
  profile: Record<string, unknown>
  pluginNames: string[]
  pluginTypes: Map<string, string>
  onChange: (next: Record<string, unknown>) => void
  onRemove: () => void
}

function profileEntryIsPicker(entry: unknown, pluginTypes: Map<string, string>): boolean {
  const ref = refOfEntry(entry)
  if (ref === '') {
    return false
  }
  const type = pluginTypes.get(ref) ?? ref
  return isPickerPluginType(type) || pluginRole(type) === 'picker'
}

function SchedulingProfileEditor({
  index,
  profile,
  pluginNames,
  pluginTypes,
  onChange,
  onRemove,
}: ProfileEditorProps) {
  const entries = Array.isArray(profile.plugins) ? profile.plugins : []
  const nonPickerNames = pluginNames.filter(
    (name) => !isPickerPluginType(pluginTypes.get(name) ?? name),
  )
  const pickerNames = pluginNames.filter((name) =>
    isPickerPluginType(pluginTypes.get(name) ?? name),
  )
  const [addRef, setAddRef] = useState(nonPickerNames[0] ?? '')

  useEffect(() => {
    if (!nonPickerNames.includes(addRef)) {
      setAddRef(nonPickerNames[0] ?? '')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pluginNames.join('|')])

  const setEntries = (next: unknown[]) => {
    onChange({ ...profile, plugins: next })
  }

  const otherEntries = entries
    .map((entry, entryIndex) => ({ entry, entryIndex }))
    .filter(({ entry }) => !profileEntryIsPicker(entry, pluginTypes))
  const pickerEntries = entries
    .map((entry, entryIndex) => ({ entry, entryIndex }))
    .filter(({ entry }) => profileEntryIsPicker(entry, pluginTypes))
  const currentPicker = pickerEntries.length > 0 ? refOfEntry(pickerEntries[0].entry) : ''

  const setPicker = (value: string) => {
    if (value === '') {
      setEntries(entries.filter((entry) => !profileEntryIsPicker(entry, pluginTypes)))
      return
    }
    if (pickerEntries.length === 0) {
      setEntries([...entries, { pluginRef: value }])
      return
    }
    const firstEntryIndex = pickerEntries[0].entryIndex
    const updated = entries
      .map((entry, entryIndex) => (entryIndex === firstEntryIndex ? withRef(entry, value) : entry))
      .filter(
        (entry, entryIndex) =>
          entryIndex === firstEntryIndex || !profileEntryIsPicker(entry, pluginTypes),
      )
    setEntries(updated)
  }

  const pickerOptions =
    currentPicker && !pickerNames.includes(currentPicker)
      ? [...pickerNames, currentPicker]
      : pickerNames

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <Label htmlFor={`profile-${index}-name`}>{`Profile ${index + 1} name`}</Label>
            <Input
              id={`profile-${index}-name`}
              value={typeof profile.name === 'string' ? profile.name : ''}
              placeholder="default"
              onChange={(event) => onChange({ ...profile, name: event.target.value })}
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`Remove profile ${index + 1}`}
            onClick={onRemove}
          >
            <Trash2 aria-hidden="true" />
            Remove profile
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Filters and scorers</h3>
          {otherEntries.length === 0 && (
            <p className="text-sm text-neutral-dark">
              No filter or scorer plugins in this profile.
            </p>
          )}
          <ul className="flex flex-col gap-3">
            {otherEntries.map(({ entry, entryIndex }, rowIndex) => {
              const ref = refOfEntry(entry)
              const type = pluginTypes.get(ref) ?? ref
              const role = pluginRole(type)
              const weight =
                isRecord(entry) && typeof entry.weight === 'number' ? entry.weight : undefined
              const options =
                ref && !pluginNames.includes(ref) ? [...pluginNames, ref] : pluginNames
              return (
                <li
                  key={entryIndex}
                  className="flex flex-wrap items-end gap-2 rounded-control border border-border p-3"
                >
                  <div className="flex min-w-48 flex-1 flex-col gap-1">
                    <Label
                      htmlFor={`profile-${index}-plugin-${entryIndex}-ref`}
                    >{`Profile ${index + 1} plugin ${rowIndex + 1} reference`}</Label>
                    <Select
                      id={`profile-${index}-plugin-${entryIndex}-ref`}
                      value={ref}
                      onChange={(event) => {
                        const next = [...entries]
                        next[entryIndex] = withRef(entry, event.target.value)
                        setEntries(next)
                      }}
                    >
                      {options.length === 0 && <option value={ref}>{ref}</option>}
                      {options.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="flex w-28 flex-col gap-1">
                    <Label
                      htmlFor={`profile-${index}-plugin-${entryIndex}-weight`}
                    >{`Profile ${index + 1} plugin ${rowIndex + 1} weight`}</Label>
                    <Input
                      id={`profile-${index}-plugin-${entryIndex}-weight`}
                      type="number"
                      step="0.1"
                      value={weight === undefined ? '' : String(weight)}
                      placeholder="1"
                      onChange={(event) => {
                        const raw = event.target.value
                        const next = [...entries]
                        if (raw.trim() === '') {
                          if (isRecord(entry)) {
                            const copy = { ...entry }
                            delete copy.weight
                            next[entryIndex] = copy
                          } else {
                            next[entryIndex] = entry
                          }
                        } else {
                          const parsed = Number(raw)
                          if (!Number.isFinite(parsed)) {
                            return
                          }
                          next[entryIndex] = isRecord(entry)
                            ? { ...entry, weight: parsed }
                            : { pluginRef: ref, weight: parsed }
                        }
                        setEntries(next)
                      }}
                    />
                  </div>
                  <Badge variant="secondary">{role}</Badge>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove plugin ${rowIndex + 1} from profile ${index + 1}`}
                    onClick={() =>
                      setEntries(entries.filter((_, itemIndex) => itemIndex !== entryIndex))
                    }
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </li>
              )
            })}
          </ul>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex min-w-48 flex-1 flex-col gap-1">
              <Label htmlFor={`profile-${index}-add-plugin`}>
                {`Choose plugin for profile ${index + 1}`}
              </Label>
              <Select
                id={`profile-${index}-add-plugin`}
                value={addRef}
                disabled={nonPickerNames.length === 0}
                onChange={(event) => setAddRef(event.target.value)}
              >
                {nonPickerNames.length === 0 && <option value="">No plugins declared</option>}
                {nonPickerNames.map((name) => (
                  <option key={name} value={name}>
                    {name} ({pluginRole(pluginTypes.get(name))})
                  </option>
                ))}
              </Select>
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={addRef === ''}
              aria-label={`Add plugin to profile ${index + 1}`}
              onClick={() => {
                if (addRef === '') {
                  return
                }
                setEntries([...entries, { pluginRef: addRef }])
              }}
            >
              <Plus aria-hidden="true" />
              Add plugin
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="flex min-w-48 flex-1 flex-col gap-1">
            <Label htmlFor={`profile-${index}-picker`}>{`Profile ${index + 1} picker`}</Label>
            <Select
              id={`profile-${index}-picker`}
              value={currentPicker}
              onChange={(event) => setPicker(event.target.value)}
            >
              <option value="">Auto (max-score-picker)</option>
              {pickerOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
          </div>
          {pickerEntries.length > 1 && (
            <Badge variant="danger">{pickerEntries.length} pickers referenced</Badge>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function FlowStepsPreview({ config }: { config: EppConfig }) {
  const summary = summarizeEppConfig(config)
  const issues = validateEppConfig(config)
  const errors = issues.filter((issue) => issue.severity === 'error')
  const warnings = issues.filter((issue) => issue.severity === 'warning')

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 className="text-base font-bold">{summary.headline}</h3>
          <p className="text-sm text-neutral-dark">{summary.summary}</p>
        </div>
        {errors.length === 0 && warnings.length === 0 ? (
          <Badge variant="success">
            <CheckCircle2 className="size-3.5" aria-hidden="true" />
            Valid configuration
          </Badge>
        ) : (
          <Badge variant={errors.length > 0 ? 'danger' : 'warning'}>
            {errors.length > 0 ? (
              <XCircle className="size-3.5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="size-3.5" aria-hidden="true" />
            )}
            {errors.length} error{errors.length === 1 ? '' : 's'}, {warnings.length} warning
            {warnings.length === 1 ? '' : 's'}
          </Badge>
        )}
      </div>

      {errors.length > 0 && (
        <Alert variant="danger">
          <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="flex flex-col gap-1">
            <p className="font-semibold">Validation errors</p>
            <ul className="list-disc pl-4">
              {errors.map((issue, index) => (
                <li key={index}>{issueText(issue)}</li>
              ))}
            </ul>
          </div>
        </Alert>
      )}
      {warnings.length > 0 && (
        <Alert variant="warning">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="flex flex-col gap-1">
            <p className="font-semibold">Validation warnings</p>
            <ul className="list-disc pl-4">
              {warnings.map((issue, index) => (
                <li key={index}>{issueText(issue)}</li>
              ))}
            </ul>
          </div>
        </Alert>
      )}
      {issues.length === 0 && (
        <Alert variant="success">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>The configuration is valid.</p>
        </Alert>
      )}

      <section
        aria-label="Request flow preview"
        className="rounded-card border border-border bg-neutral-light/40 p-4"
      >
        <div className="mb-3 flex items-center gap-2">
          <Workflow className="size-4 text-primary" aria-hidden="true" />
          <h4 className="text-sm font-bold">Request flow</h4>
        </div>
        <ol aria-label="Request flow steps" className="flex flex-col gap-2">
          {summary.steps.map((step, index) => (
            <li key={step.id} className="flex flex-col gap-2">
              <div
                data-step={step.id}
                data-enabled={step.enabled ? 'true' : 'false'}
                className={cn(
                  'rounded-card border p-4 shadow-card',
                  step.enabled
                    ? 'border-border bg-card'
                    : 'border-dashed border-border bg-neutral-light text-neutral-dark',
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      'flex size-6 items-center justify-center rounded-full text-xs font-bold',
                      step.enabled ? 'bg-primary text-white' : 'bg-neutral-mid text-neutral-dark',
                    )}
                    aria-hidden="true"
                  >
                    {index + 1}
                  </span>
                  <h5 className="text-sm font-bold">{step.title}</h5>
                  <Badge variant={step.enabled ? 'success' : 'secondary'}>
                    {step.enabled ? 'Enabled' : 'Disabled'}
                  </Badge>
                </div>
                <p className="mt-1.5 text-sm text-neutral-dark">{step.detail}</p>
                <ul
                  aria-label={`${step.title} details`}
                  className="mt-2 flex list-disc flex-col gap-1 pl-5 text-sm"
                >
                  {step.items.map((item, itemIndex) => (
                    <li key={itemIndex}>{item}</li>
                  ))}
                </ul>
              </div>
              {index < summary.steps.length - 1 && (
                <div className="flex justify-center text-neutral-dark" aria-hidden="true">
                  <ArrowDown className="size-5" />
                </div>
              )}
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}

export function EppBuilder({ value, onChange }: EppBuilderProps) {
  const inline = readInlineEppConfig(value)
  const config = inline && isRecord(inline) ? inline : undefined
  const inlineJson = JSON.stringify(config ?? null)

  const [yamlText, setYamlText] = useState(() => (config ? dumpConfig(config) : ''))
  const [yamlError, setYamlError] = useState<string | null>(null)
  const configRef = useRef(config)
  configRef.current = config

  useEffect(() => {
    const current = configRef.current
    setYamlText(current ? dumpConfig(current) : '')
    setYamlError(null)
  }, [inlineJson])

  const [pendingPreset, setPendingPreset] = useState<EppPreset['key'] | null>(null)
  const [addPluginType, setAddPluginType] = useState(EPP_PLUGIN_CATALOG[0].type)
  const [customPluginType, setCustomPluginType] = useState('')

  const [newParser, setNewParser] = useState('')
  const [newProducer, setNewProducer] = useState('')

  const emit = (next: EppConfig | undefined) => {
    onChange(writeInlineEppConfig(value, next))
  }

  const update = (updater: (draft: EppConfig) => void) => {
    if (!config) {
      return
    }
    const draft = cloneEppConfig(config)
    updater(draft)
    emit(draft)
  }

  const applyPreset = (preset: EppPreset) => {
    setPendingPreset(null)
    emit(preset.create())
  }

  const pluginNames = useMemo(() => {
    const names: string[] = []
    const seen = new Set<string>()
    const plugins = Array.isArray(config?.plugins) ? config.plugins : []
    for (const plugin of plugins) {
      const name = pluginRefName(plugin)
      if (name !== '' && !seen.has(name)) {
        seen.add(name)
        names.push(name)
      }
    }
    return names
  }, [config])

  const pluginTypes = useMemo(() => {
    const map = new Map<string, string>()
    const plugins = Array.isArray(config?.plugins) ? config.plugins : []
    for (const plugin of plugins) {
      const name = pluginRefName(plugin)
      if (name !== '' && isRecord(plugin) && typeof plugin.type === 'string') {
        map.set(name, plugin.type.trim())
      }
    }
    return map
  }, [config])

  if (!config) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Endpoint Picker (EPP) configuration</CardTitle>
          <CardDescription>
            Choose a starting point for the EndpointPickerConfig inline in{' '}
            <code>spec.router.scheduler.config.inline</code>. Nothing is written until you apply a
            preset.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-3 sm:grid-cols-2">
            {EPP_PRESETS.map((preset) => (
              <li
                key={preset.key}
                className="flex flex-col gap-2 rounded-card border border-border p-4"
              >
                <div className="flex flex-col gap-1">
                  <h3 className="text-sm font-bold">{preset.label}</h3>
                  <p className="text-sm text-neutral-dark">{preset.description}</p>
                </div>
                <div>
                  <Button
                    type="button"
                    aria-label={`Apply ${preset.label} preset`}
                    onClick={() => applyPreset(preset)}
                  >
                    Use preset
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    )
  }

  const plugins: EppPlugin[] = Array.isArray(config.plugins) ? config.plugins : []
  const flowEnabled = isFlowControlEnabled(config)
  const requestHandler = isRecord(config.requestHandler) ? config.requestHandler : {}
  const parserEntries = Array.isArray(requestHandler.parsers) ? requestHandler.parsers : []
  const producerEntries = Array.isArray(requestHandler.dataProducers)
    ? requestHandler.dataProducers
    : []
  const autoBound = pluginNames.filter((name) => {
    const type = pluginTypes.get(name) ?? name
    return (
      pluginRole(type) === 'producer' || type.endsWith('-producer') || type.endsWith('-admitter')
    )
  })
  const flow = isRecord(config.flowControl) ? config.flowControl : undefined
  const defaultBand =
    flow && isRecord(flow.defaultPriorityBand)
      ? (flow.defaultPriorityBand as Record<string, unknown>)
      : undefined
  const priorityBands =
    flow && Array.isArray(flow.priorityBands) ? (flow.priorityBands as unknown[]) : []
  const profiles = Array.isArray(config.schedulingProfiles) ? config.schedulingProfiles : []

  const setRequestHandlerField = (key: string, nextValue: unknown) => {
    update((draft) => {
      const handler = isRecord(draft.requestHandler) ? { ...draft.requestHandler } : {}
      if (nextValue === undefined) {
        delete handler[key]
      } else {
        handler[key] = nextValue
      }
      if (Object.keys(handler).length === 0) {
        delete draft.requestHandler
      } else {
        draft.requestHandler = handler
      }
    })
  }

  const setFlow = (updater: (flow: Record<string, unknown>) => void) => {
    update((draft) => {
      const current = isRecord(draft.flowControl) ? { ...draft.flowControl } : {}
      updater(current)
      draft.flowControl = current
    })
  }

  const setFlowField = (key: string, nextValue: unknown) => {
    setFlow((current) => {
      if (nextValue === undefined) {
        delete current[key]
      } else {
        current[key] = nextValue
      }
    })
  }

  const setSaturationRef = (nextRef: string) => {
    setFlow((current) => {
      if (nextRef.trim() === '') {
        if (isRecord(current.saturationDetector)) {
          const detector = { ...current.saturationDetector }
          delete detector.pluginRef
          if (Object.keys(detector).length === 0) {
            delete current.saturationDetector
          } else {
            current.saturationDetector = detector
          }
        }
        return
      }
      const detector = isRecord(current.saturationDetector) ? { ...current.saturationDetector } : {}
      detector.pluginRef = nextRef
      current.saturationDetector = detector
    })
  }

  const setDefaultBandField = (key: string, nextValue: unknown) => {
    setFlow((current) => {
      const band = isRecord(current.defaultPriorityBand) ? { ...current.defaultPriorityBand } : {}
      if (nextValue === undefined) {
        delete band[key]
      } else {
        band[key] = nextValue
      }
      if (Object.keys(band).length === 0) {
        delete current.defaultPriorityBand
      } else {
        current.defaultPriorityBand = band
      }
    })
  }

  const updateBand = (index: number, updater: (band: Record<string, unknown>) => void) => {
    setFlow((current) => {
      const bands = Array.isArray(current.priorityBands) ? [...current.priorityBands] : []
      if (!isRecord(bands[index])) {
        return
      }
      const band = { ...bands[index] }
      updater(band)
      bands[index] = band
      current.priorityBands = bands
    })
  }

  const saturationRef =
    flow &&
    isRecord(flow.saturationDetector) &&
    typeof flow.saturationDetector.pluginRef === 'string'
      ? flow.saturationDetector.pluginRef
      : ''

  return (
    <div className="flex flex-col gap-4">
      <Tabs defaultValue="presets">
        <TabsList aria-label="Endpoint Picker configuration sections">
          <TabsTrigger value="presets">Presets</TabsTrigger>
          <TabsTrigger value="plugins">Plugins</TabsTrigger>
          <TabsTrigger value="request-handling">Request handling</TabsTrigger>
          <TabsTrigger value="flow-control">Flow control</TabsTrigger>
          <TabsTrigger value="scheduling">Scheduling profiles</TabsTrigger>
          <TabsTrigger value="data-layer">Data layer</TabsTrigger>
          <TabsTrigger value="yaml">YAML</TabsTrigger>
          <TabsTrigger value="preview">Preview</TabsTrigger>
        </TabsList>

        <TabsContent value="presets">
          <Card>
            <CardHeader>
              <CardTitle>Presets</CardTitle>
              <CardDescription>
                Applying a preset replaces the current inline configuration. You will be asked to
                confirm before replacement.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col gap-3">
                {EPP_PRESETS.map((preset) => (
                  <li
                    key={preset.key}
                    className="flex flex-col gap-2 rounded-card border border-border p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <h3 className="text-sm font-bold">{preset.label}</h3>
                        <p className="text-sm text-neutral-dark">{preset.description}</p>
                      </div>
                      {pendingPreset !== preset.key && (
                        <Button
                          type="button"
                          variant="outline"
                          aria-label={`Apply ${preset.label} preset`}
                          onClick={() => setPendingPreset(preset.key)}
                        >
                          Apply preset
                        </Button>
                      )}
                    </div>
                    {pendingPreset === preset.key && (
                      <div
                        role="group"
                        aria-label={`Confirm replacing configuration with ${preset.label}`}
                        className="flex flex-wrap items-center gap-2 rounded-control border border-warning/40 bg-warning/10 p-3 text-sm"
                      >
                        <AlertTriangle className="size-4 text-warning" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          Replace the current configuration with the {preset.label} preset?
                        </span>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          onClick={() => applyPreset(preset)}
                        >
                          Replace configuration
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setPendingPreset(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="plugins">
          <Card>
            <CardHeader>
              <CardTitle>Plugins</CardTitle>
              <CardDescription>
                Declare plugin instances and optional parameters. Plugin names default to their type
                when omitted.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {plugins.length === 0 && (
                <p className="text-sm text-neutral-dark">No plugins declared yet.</p>
              )}
              <ul className="flex flex-col gap-4">
                {plugins.map((plugin, index) => {
                  const entry = isRecord(plugin) ? plugin : { type: '' }
                  const type = typeof entry.type === 'string' ? entry.type : ''
                  const known = EPP_PLUGIN_CATALOG.some((item) => item.type === type)
                  const selectedType = known ? type : '__custom__'
                  const catalog = catalogEntry(type)
                  return (
                    <li
                      key={index}
                      className="flex flex-col gap-3 rounded-card border border-border p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-bold">{`Plugin ${index + 1}`}</h3>
                          <Badge variant="secondary">{pluginRole(type)}</Badge>
                          {catalog && (
                            <span className="text-xs text-neutral-dark">{catalog.group}</span>
                          )}
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Remove plugin ${index + 1}`}
                          onClick={() =>
                            update((draft) => {
                              const list = Array.isArray(draft.plugins) ? [...draft.plugins] : []
                              list.splice(index, 1)
                              draft.plugins = list
                            })
                          }
                        >
                          <Trash2 aria-hidden="true" />
                          Remove plugin
                        </Button>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex flex-col gap-1.5">
                          <Label
                            htmlFor={`plugin-${index}-type`}
                          >{`Plugin ${index + 1} type`}</Label>
                          <Select
                            id={`plugin-${index}-type`}
                            value={selectedType}
                            onChange={(event) => {
                              const nextType = event.target.value
                              update((draft) => {
                                const list = Array.isArray(draft.plugins) ? [...draft.plugins] : []
                                const current = isRecord(list[index])
                                  ? { ...list[index] }
                                  : { type: '' }
                                current.type = nextType === '__custom__' ? '' : nextType
                                list[index] = current
                                draft.plugins = list
                              })
                            }}
                          >
                            {EPP_PLUGIN_CATALOG.map((item) => (
                              <option key={item.type} value={item.type}>
                                {item.type} ({item.role})
                              </option>
                            ))}
                            <option value="__custom__">Custom type…</option>
                          </Select>
                        </div>
                        <div className="flex flex-col gap-1.5">
                          <Label
                            htmlFor={`plugin-${index}-name`}
                          >{`Plugin ${index + 1} name`}</Label>
                          <Input
                            id={`plugin-${index}-name`}
                            value={typeof entry.name === 'string' ? entry.name : ''}
                            placeholder={type || 'defaults to type'}
                            onChange={(event) => {
                              const nextName = event.target.value
                              update((draft) => {
                                const list = Array.isArray(draft.plugins) ? [...draft.plugins] : []
                                const current = isRecord(list[index])
                                  ? { ...list[index] }
                                  : { type: '' }
                                if (nextName.trim() === '') {
                                  delete current.name
                                } else {
                                  current.name = nextName
                                }
                                list[index] = current
                                draft.plugins = list
                              })
                            }}
                          />
                        </div>
                        {selectedType === '__custom__' && (
                          <div className="flex flex-col gap-1.5 sm:col-span-2">
                            <Label
                              htmlFor={`plugin-${index}-custom-type`}
                            >{`Plugin ${index + 1} custom type`}</Label>
                            <Input
                              id={`plugin-${index}-custom-type`}
                              value={type}
                              placeholder="my-custom-plugin"
                              onChange={(event) => {
                                const nextType = event.target.value
                                update((draft) => {
                                  const list = Array.isArray(draft.plugins)
                                    ? [...draft.plugins]
                                    : []
                                  const current = isRecord(list[index])
                                    ? { ...list[index] }
                                    : { type: '' }
                                  current.type = nextType
                                  list[index] = current
                                  draft.plugins = list
                                })
                              }}
                            />
                          </div>
                        )}
                        <div className="flex flex-col gap-1.5">
                          <Label
                            htmlFor={`plugin-${index}-weight`}
                          >{`Plugin ${index + 1} weight`}</Label>
                          <Input
                            id={`plugin-${index}-weight`}
                            type="number"
                            step="0.1"
                            value={
                              typeof entry.weight === 'number' && Number.isFinite(entry.weight)
                                ? String(entry.weight)
                                : ''
                            }
                            placeholder="optional"
                            onChange={(event) => {
                              const raw = event.target.value
                              update((draft) => {
                                const list = Array.isArray(draft.plugins) ? [...draft.plugins] : []
                                const current = isRecord(list[index])
                                  ? { ...list[index] }
                                  : { type: '' }
                                if (raw.trim() === '') {
                                  delete current.weight
                                } else {
                                  const parsed = Number(raw)
                                  if (!Number.isFinite(parsed)) {
                                    return
                                  }
                                  current.weight = parsed
                                }
                                list[index] = current
                                draft.plugins = list
                              })
                            }}
                          />
                        </div>
                      </div>
                      {catalog && (
                        <p className="text-xs text-neutral-dark">{catalog.description}</p>
                      )}
                      <JsonEditor
                        id={`plugin-${index}-parameters`}
                        label={`Plugin ${index + 1} parameters (JSON)`}
                        value={entry.parameters}
                        rows={4}
                        placeholder="{}"
                        onChange={(next) => {
                          update((draft) => {
                            const list = Array.isArray(draft.plugins) ? [...draft.plugins] : []
                            const current = isRecord(list[index])
                              ? { ...list[index] }
                              : { type: '' }
                            if (next === undefined) {
                              delete current.parameters
                            } else {
                              current.parameters = next as Record<string, unknown>
                            }
                            list[index] = current
                            draft.plugins = list
                          })
                        }}
                      />
                    </li>
                  )
                })}
              </ul>

              <div className="flex flex-col gap-2 rounded-card border border-dashed border-border p-4">
                <h3 className="text-sm font-semibold">Add plugin</h3>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex min-w-48 flex-1 flex-col gap-1.5">
                    <Label htmlFor="add-plugin-type">New plugin type</Label>
                    <Select
                      id="add-plugin-type"
                      value={addPluginType}
                      onChange={(event) => setAddPluginType(event.target.value)}
                    >
                      {EPP_PLUGIN_CATALOG.map((item) => (
                        <option key={item.type} value={item.type}>
                          {item.type} — {item.role}
                        </option>
                      ))}
                      <option value="__custom__">Custom type…</option>
                    </Select>
                  </div>
                  {addPluginType === '__custom__' && (
                    <div className="flex min-w-48 flex-1 flex-col gap-1.5">
                      <Label htmlFor="add-plugin-custom-type">Custom plugin type</Label>
                      <Input
                        id="add-plugin-custom-type"
                        value={customPluginType}
                        placeholder="my-custom-plugin"
                        onChange={(event) => setCustomPluginType(event.target.value)}
                      />
                    </div>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      const type =
                        addPluginType === '__custom__' ? customPluginType.trim() : addPluginType
                      if (type === '') {
                        return
                      }
                      update((draft) => {
                        const list = Array.isArray(draft.plugins) ? [...draft.plugins] : []
                        list.push({ type })
                        draft.plugins = list as EppPlugin[]
                      })
                      if (addPluginType === '__custom__') {
                        setCustomPluginType('')
                      }
                    }}
                  >
                    <Plus aria-hidden="true" />
                    Add plugin
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="request-handling">
          <Card>
            <CardHeader>
              <CardTitle>Request handling</CardTitle>
              <CardDescription>
                Protocol parsers, data producers, and feature gates applied before scheduling.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={flowEnabled}
                  onChange={(event) => {
                    if (!config) {
                      return
                    }
                    emit(setFlowControlEnabled(config, event.target.checked))
                  }}
                />
                Enable flow control feature gate
              </label>

              <div className="flex flex-col gap-2">
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={requestHandler.propagatePriority === true}
                    onChange={(event) =>
                      setRequestHandlerField(
                        'propagatePriority',
                        event.target.checked ? true : undefined,
                      )
                    }
                  />
                  Propagate request priority to backend
                </label>
              </div>

              <RefList
                idPrefix="request-parser"
                label="Request parser"
                help="Leave empty to use the built-in default parsers (openai-parser, anthropic-parser, vllmhttp-parser)."
                entries={parserEntries}
                addLabel="Add parser plugin reference"
                addButtonLabel="Add parser"
                onChange={(next) =>
                  setRequestHandlerField('parsers', next.length > 0 ? next : undefined)
                }
              />
              <div className="flex items-end gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Label htmlFor="request-parser-quick-add">Quick add parser reference</Label>
                  <Input
                    id="request-parser-quick-add"
                    value={newParser}
                    placeholder="openai-parser"
                    onChange={(event) => setNewParser(event.target.value)}
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const trimmed = newParser.trim()
                    if (trimmed === '') {
                      return
                    }
                    setRequestHandlerField('parsers', [...parserEntries, { pluginRef: trimmed }])
                    setNewParser('')
                  }}
                >
                  Add parser reference
                </Button>
              </div>

              <RefList
                idPrefix="request-producer"
                label="Data producer"
                help="Explicitly ordered data producers. Producers listed under Plugins also run automatically."
                entries={producerEntries}
                addLabel="Add data producer plugin reference"
                addButtonLabel="Add producer"
                onChange={(next) =>
                  setRequestHandlerField('dataProducers', next.length > 0 ? next : undefined)
                }
              />
              <div className="flex items-end gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Label htmlFor="request-producer-quick-add">
                    Quick add data producer reference
                  </Label>
                  <Input
                    id="request-producer-quick-add"
                    value={newProducer}
                    placeholder="approx-prefix-cache-producer"
                    onChange={(event) => setNewProducer(event.target.value)}
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const trimmed = newProducer.trim()
                    if (trimmed === '') {
                      return
                    }
                    setRequestHandlerField('dataProducers', [
                      ...producerEntries,
                      { pluginRef: trimmed },
                    ])
                    setNewProducer('')
                  }}
                >
                  Add producer reference
                </Button>
              </div>

              <div className="flex flex-col gap-2 rounded-control border border-border p-3">
                <h3 className="text-sm font-semibold">Auto-bound admitters and producers</h3>
                <p className="text-xs text-neutral-dark">
                  These top-level plugins are bound automatically by role; no explicit reference is
                  needed in requestHandler.
                </p>
                {autoBound.length > 0 ? (
                  <ul className="flex flex-wrap gap-2">
                    {autoBound.map((name) => (
                      <li key={name}>
                        <Badge variant="secondary">{name}</Badge>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-neutral-dark">None declared.</p>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="flow-control">
          <Card>
            <CardHeader>
              <CardTitle>Flow control</CardTitle>
              <CardDescription>
                Admission limits, priority bands, saturation detection and fairness/ordering
                policies. Requires the flowControl feature gate.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {!flowEnabled && (
                <Alert variant="warning">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <div className="flex flex-col gap-2">
                    <p>
                      Flow control is disabled because the flowControl feature gate is off. The
                      configuration below is preserved but inactive until the gate is enabled.
                    </p>
                    <div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => emit(setFlowControlEnabled(config, true))}
                      >
                        Enable flow control feature gate
                      </Button>
                    </div>
                  </div>
                </Alert>
              )}
              {!flow && (
                <div className="flex flex-col items-start gap-2">
                  <p className="text-sm text-neutral-dark">No flowControl section is configured.</p>
                  <Button type="button" variant="outline" onClick={() => setFlow(() => undefined)}>
                    <Plus aria-hidden="true" />
                    Add flow control configuration
                  </Button>
                </div>
              )}
              {flow && (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="flow-max-bytes">Global max bytes</Label>
                      <Input
                        id="flow-max-bytes"
                        value={scalarText(flow.maxBytes)}
                        placeholder="0 (unlimited) or 10Gi"
                        onChange={(event) =>
                          setFlowField('maxBytes', parseLimit(event.target.value))
                        }
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="flow-max-requests">Global max requests</Label>
                      <Input
                        id="flow-max-requests"
                        value={scalarText(flow.maxRequests)}
                        placeholder="0 (unlimited)"
                        onChange={(event) =>
                          setFlowField('maxRequests', parseLimit(event.target.value))
                        }
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="flow-default-ttl">Default request TTL</Label>
                      <Input
                        id="flow-default-ttl"
                        value={scalarText(flow.defaultRequestTTL)}
                        placeholder="60s"
                        onChange={(event) =>
                          setFlowField(
                            'defaultRequestTTL',
                            event.target.value.trim() === '' ? undefined : event.target.value,
                          )
                        }
                      />
                    </div>
                    <label className="flex items-center gap-2 self-end text-sm font-semibold">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={flow.enableEviction === true}
                        onChange={(event) =>
                          setFlowField('enableEviction', event.target.checked ? true : undefined)
                        }
                      />
                      Enable in-flight eviction
                    </label>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="flow-saturation-ref">
                      Saturation detector plugin reference
                    </Label>
                    <Input
                      id="flow-saturation-ref"
                      value={saturationRef}
                      placeholder="utilization-detector"
                      onChange={(event) => setSaturationRef(event.target.value)}
                    />
                    <p className="text-xs text-neutral-dark">
                      Must reference a plugin declared under Plugins (default:
                      utilization-detector).
                    </p>
                  </div>

                  <div className="flex flex-col gap-3 rounded-control border border-border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">Default priority band</h3>
                      {!defaultBand && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setDefaultBandField('maxBytes', '1Gi')}
                        >
                          Add default priority band
                        </Button>
                      )}
                    </div>
                    {defaultBand && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex flex-col gap-1.5">
                          <Label htmlFor="flow-default-band-max-bytes">
                            Default band max bytes
                          </Label>
                          <Input
                            id="flow-default-band-max-bytes"
                            value={scalarText(defaultBand.maxBytes)}
                            placeholder="1Gi"
                            onChange={(event) =>
                              setDefaultBandField('maxBytes', parseLimit(event.target.value))
                            }
                          />
                        </div>
                        <div className="flex flex-col gap-1.5">
                          <Label htmlFor="flow-default-band-max-requests">
                            Default band max requests
                          </Label>
                          <Input
                            id="flow-default-band-max-requests"
                            value={scalarText(defaultBand.maxRequests)}
                            placeholder="0 (unlimited)"
                            onChange={(event) =>
                              setDefaultBandField('maxRequests', parseLimit(event.target.value))
                            }
                          />
                        </div>
                        <div className="flex flex-col gap-1.5">
                          <Label htmlFor="flow-default-band-ordering">
                            Default band ordering policy
                          </Label>
                          <Input
                            id="flow-default-band-ordering"
                            value={scalarText(defaultBand.orderingPolicyRef)}
                            placeholder="fcfs-ordering-policy"
                            onChange={(event) =>
                              setDefaultBandField(
                                'orderingPolicyRef',
                                event.target.value.trim() === '' ? undefined : event.target.value,
                              )
                            }
                          />
                        </div>
                        <div className="flex flex-col gap-1.5">
                          <Label htmlFor="flow-default-band-fairness">
                            Default band fairness policy
                          </Label>
                          <Input
                            id="flow-default-band-fairness"
                            value={scalarText(defaultBand.fairnessPolicyRef)}
                            placeholder="global-strict-fairness-policy"
                            onChange={(event) =>
                              setDefaultBandField(
                                'fairnessPolicyRef',
                                event.target.value.trim() === '' ? undefined : event.target.value,
                              )
                            }
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">Priority bands</h3>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const priorities = priorityBands
                            .map((band) =>
                              isRecord(band) && typeof band.priority === 'number'
                                ? band.priority
                                : 0,
                            )
                            .filter((value) => Number.isFinite(value))
                          const nextPriority =
                            priorities.length > 0 ? Math.max(...priorities) + 10 : 100
                          setFlow((current) => {
                            const bands = Array.isArray(current.priorityBands)
                              ? [...current.priorityBands]
                              : []
                            bands.push({
                              priority: nextPriority,
                              maxBytes: '1Gi',
                              maxRequests: 0,
                            })
                            current.priorityBands = bands
                          })
                        }}
                      >
                        <Plus aria-hidden="true" />
                        Add priority band
                      </Button>
                    </div>
                    {priorityBands.length === 0 && (
                      <p className="text-sm text-neutral-dark">No explicit priority bands.</p>
                    )}
                    <ul className="flex flex-col gap-3">
                      {priorityBands.map((rawBand, bandIndex) => {
                        const band = isRecord(rawBand) ? rawBand : {}
                        return (
                          <li
                            key={bandIndex}
                            className="flex flex-col gap-3 rounded-control border border-border p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <h4 className="text-sm font-semibold">{`Priority band ${bandIndex + 1}`}</h4>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Remove priority band ${bandIndex + 1}`}
                                onClick={() =>
                                  setFlow((current) => {
                                    const bands = Array.isArray(current.priorityBands)
                                      ? current.priorityBands.filter(
                                          (_, itemIndex) => itemIndex !== bandIndex,
                                        )
                                      : []
                                    current.priorityBands = bands
                                  })
                                }
                              >
                                <Trash2 aria-hidden="true" />
                                Remove band
                              </Button>
                            </div>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div className="flex flex-col gap-1.5">
                                <Label htmlFor={`flow-band-${bandIndex}-priority`}>
                                  {`Priority band ${bandIndex + 1} priority`}
                                </Label>
                                <Input
                                  id={`flow-band-${bandIndex}-priority`}
                                  type="number"
                                  step="1"
                                  value={scalarText(band.priority)}
                                  placeholder="100"
                                  onChange={(event) => {
                                    const raw = event.target.value
                                    updateBand(bandIndex, (nextBand) => {
                                      if (raw.trim() === '') {
                                        delete nextBand.priority
                                      } else {
                                        const parsed = Number(raw)
                                        if (Number.isFinite(parsed)) {
                                          nextBand.priority = parsed
                                        }
                                      }
                                    })
                                  }}
                                />
                              </div>
                              <div className="flex flex-col gap-1.5">
                                <Label htmlFor={`flow-band-${bandIndex}-max-bytes`}>
                                  {`Priority band ${bandIndex + 1} max bytes`}
                                </Label>
                                <Input
                                  id={`flow-band-${bandIndex}-max-bytes`}
                                  value={scalarText(band.maxBytes)}
                                  placeholder="1Gi"
                                  onChange={(event) =>
                                    updateBand(bandIndex, (nextBand) => {
                                      const parsed = parseLimit(event.target.value)
                                      if (parsed === undefined) {
                                        delete nextBand.maxBytes
                                      } else {
                                        nextBand.maxBytes = parsed
                                      }
                                    })
                                  }
                                />
                              </div>
                              <div className="flex flex-col gap-1.5">
                                <Label htmlFor={`flow-band-${bandIndex}-max-requests`}>
                                  {`Priority band ${bandIndex + 1} max requests`}
                                </Label>
                                <Input
                                  id={`flow-band-${bandIndex}-max-requests`}
                                  value={scalarText(band.maxRequests)}
                                  placeholder="0 (unlimited)"
                                  onChange={(event) =>
                                    updateBand(bandIndex, (nextBand) => {
                                      const parsed = parseLimit(event.target.value)
                                      if (parsed === undefined) {
                                        delete nextBand.maxRequests
                                      } else {
                                        nextBand.maxRequests = parsed
                                      }
                                    })
                                  }
                                />
                              </div>
                              <div className="flex flex-col gap-1.5">
                                <Label htmlFor={`flow-band-${bandIndex}-ordering`}>
                                  {`Priority band ${bandIndex + 1} ordering policy`}
                                </Label>
                                <Input
                                  id={`flow-band-${bandIndex}-ordering`}
                                  value={scalarText(band.orderingPolicyRef)}
                                  placeholder="fcfs-ordering-policy"
                                  onChange={(event) =>
                                    updateBand(bandIndex, (nextBand) => {
                                      if (event.target.value.trim() === '') {
                                        delete nextBand.orderingPolicyRef
                                      } else {
                                        nextBand.orderingPolicyRef = event.target.value
                                      }
                                    })
                                  }
                                />
                              </div>
                              <div className="flex flex-col gap-1.5">
                                <Label htmlFor={`flow-band-${bandIndex}-fairness`}>
                                  {`Priority band ${bandIndex + 1} fairness policy`}
                                </Label>
                                <Input
                                  id={`flow-band-${bandIndex}-fairness`}
                                  value={scalarText(band.fairnessPolicyRef)}
                                  placeholder="global-strict-fairness-policy"
                                  onChange={(event) =>
                                    updateBand(bandIndex, (nextBand) => {
                                      if (event.target.value.trim() === '') {
                                        delete nextBand.fairnessPolicyRef
                                      } else {
                                        nextBand.fairnessPolicyRef = event.target.value
                                      }
                                    })
                                  }
                                />
                              </div>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  </div>

                  <JsonEditor
                    id="flow-control-advanced"
                    label="Advanced flow control configuration (JSON)"
                    value={flow}
                    rows={8}
                    help="Edit nested or advanced properties directly. Unknown fields are preserved; clearing the JSON removes the flowControl section."
                    onChange={(next) => {
                      update((draft) => {
                        if (next === undefined) {
                          delete draft.flowControl
                        } else if (isRecord(next)) {
                          draft.flowControl = next
                        }
                      })
                    }}
                  />
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="scheduling">
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold">Scheduling profiles</h3>
                <p className="text-sm text-neutral-dark">
                  Each profile runs filters, then weighted scorers, then a single picker.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  update((draft) => {
                    const list = Array.isArray(draft.schedulingProfiles)
                      ? [...draft.schedulingProfiles]
                      : []
                    const used = new Set(
                      list
                        .map((item) =>
                          isRecord(item) && typeof item.name === 'string' ? item.name : '',
                        )
                        .filter(Boolean),
                    )
                    let suffix = list.length + 1
                    let name = `profile-${suffix}`
                    while (used.has(name)) {
                      suffix += 1
                      name = `profile-${suffix}`
                    }
                    list.push({ name, plugins: [] })
                    draft.schedulingProfiles = list
                  })
                }
              >
                <Plus aria-hidden="true" />
                Add profile
              </Button>
            </div>
            {profiles.length === 0 && (
              <Alert variant="info">
                <p>No scheduling profiles are defined. The EPP may supply a default profile.</p>
              </Alert>
            )}
            <ul className="flex flex-col gap-4">
              {profiles.map((rawProfile, profileIndex) => {
                const profile = isRecord(rawProfile) ? rawProfile : {}
                return (
                  <li key={profileIndex}>
                    <SchedulingProfileEditor
                      index={profileIndex}
                      profile={profile}
                      pluginNames={pluginNames}
                      pluginTypes={pluginTypes}
                      onChange={(nextProfile) =>
                        update((draft) => {
                          const list = Array.isArray(draft.schedulingProfiles)
                            ? [...draft.schedulingProfiles]
                            : []
                          list[profileIndex] = nextProfile as EppSchedulingProfile
                          draft.schedulingProfiles = list
                        })
                      }
                      onRemove={() =>
                        update((draft) => {
                          const list = Array.isArray(draft.schedulingProfiles)
                            ? [...draft.schedulingProfiles]
                            : []
                          list.splice(profileIndex, 1)
                          draft.schedulingProfiles = list
                        })
                      }
                    />
                  </li>
                )
              })}
            </ul>
          </div>
        </TabsContent>

        <TabsContent value="data-layer">
          <Card>
            <CardHeader>
              <CardTitle>Data layer</CardTitle>
              <CardDescription>
                Sources and extractors used for metrics and metadata. Defaults are injected unless
                injectDefaults is false.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <JsonEditor
                id="data-layer-json"
                label="Data layer configuration (JSON)"
                value={config.dataLayer}
                rows={12}
                placeholder={
                  '{\n  "sources": [\n    { "pluginRef": "metrics-data-source", "extractors": [{ "pluginRef": "core-metrics-extractor" }] }\n  ]\n}'
                }
                help="Edit dataLayer directly; clearing the JSON removes the dataLayer section."
                onChange={(next) => {
                  update((draft) => {
                    if (next === undefined) {
                      delete draft.dataLayer
                    } else if (isRecord(next)) {
                      draft.dataLayer = next
                    }
                  })
                }}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="yaml">
          <Card>
            <CardHeader>
              <CardTitle>YAML</CardTitle>
              <CardDescription>
                Edit the EndpointPickerConfig as YAML. Changes are only applied when you press
                Apply.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="epp-yaml">EPP configuration YAML</Label>
                <Textarea
                  id="epp-yaml"
                  rows={18}
                  spellCheck={false}
                  value={yamlText}
                  aria-invalid={yamlError !== null ? true : undefined}
                  aria-describedby={yamlError ? 'epp-yaml-error' : undefined}
                  onChange={(event) => setYamlText(event.target.value)}
                />
              </div>
              {yamlError && (
                <p id="epp-yaml-error" className="text-xs text-danger" role="alert">
                  YAML parse error: {yamlError}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  onClick={() => {
                    try {
                      const parsed: unknown = loadYaml(yamlText)
                      if (!isRecord(parsed)) {
                        setYamlError('YAML must define a mapping (object) at the top level.')
                        return
                      }
                      setYamlError(null)
                      emit(parsed as EppConfig)
                    } catch (error) {
                      setYamlError(error instanceof Error ? error.message : 'Invalid YAML syntax.')
                    }
                  }}
                >
                  Apply YAML
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setYamlText(dumpConfig(config))
                    setYamlError(null)
                  }}
                >
                  Reset from configuration
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="preview">
          <Card>
            <CardHeader>
              <CardTitle>Preview</CardTitle>
              <CardDescription>
                Validation results and the request flow described by the current configuration.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FlowStepsPreview config={config} />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}

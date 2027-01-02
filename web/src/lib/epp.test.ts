// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'

import {
  EPP_PLUGIN_CATALOG,
  EPP_PRESETS,
  cloneEppConfig,
  emptyEppConfig,
  isFlowControlEnabled,
  readInlineEppConfig,
  setFlowControlEnabled,
  summarizeEppConfig,
  validateEppConfig,
  writeInlineEppConfig,
  type EppConfig,
} from './epp'

function errors(config: unknown) {
  return validateEppConfig(config).filter((issue) => issue.severity === 'error')
}

describe('EPP presets and catalog', () => {
  it('exposes the required curated catalog entries', () => {
    const types = new Set(EPP_PLUGIN_CATALOG.map((entry) => entry.type))
    for (const required of [
      'approx-prefix-cache-producer',
      'inflight-load-producer',
      'prefix-cache-affinity-filter',
      'token-load-scorer',
      'queue-depth-scorer',
      'kv-cache-utilization-scorer',
      'lora-affinity-scorer',
      'max-score-picker',
      'random-picker',
      'least-request-scorer',
      'load-aware-scorer',
    ]) {
      expect(types.has(required)).toBe(true)
    }
    for (const entry of EPP_PLUGIN_CATALOG) {
      expect(entry.group).not.toBe('')
      expect(entry.description).toMatch(/guidance/i)
    }
  })

  it('has all required preset keys', () => {
    expect(EPP_PRESETS.map((preset) => preset.key)).toEqual([
      'kserve-default',
      'kserve-pd',
      'prefix-cache',
      'flow-control',
      'empty',
    ])
  })

  it('validates every preset with no errors', () => {
    for (const preset of EPP_PRESETS) {
      const config = preset.create()
      expect(errors(config), preset.key).toEqual([])
      expect(config.apiVersion).toBe('llm-d.ai/v1alpha1')
      expect(config.kind).toBe('EndpointPickerConfig')
    }
  })

  it('creates fresh objects every time', () => {
    for (const preset of EPP_PRESETS) {
      const first = preset.create()
      const second = preset.create()
      expect(first).not.toBe(second)
      expect(first).toEqual(second)
      first.plugins?.push({ type: 'random-picker' })
      expect(second).toEqual(preset.create())
    }
  })

  it('matches the KServe default and PD plugins', () => {
    const defaultPreset = EPP_PRESETS.find((preset) => preset.key === 'kserve-default')!.create()
    expect(defaultPreset.plugins?.map((plugin) => plugin.type)).toEqual([
      'approx-prefix-cache-producer',
      'inflight-load-producer',
      'prefix-cache-affinity-filter',
      'token-load-scorer',
    ])
    const pd = EPP_PRESETS.find((preset) => preset.key === 'kserve-pd')!.create()
    expect(pd.schedulingProfiles?.map((profile) => profile.name)).toEqual(['prefill', 'decode'])
    const flow = EPP_PRESETS.find((preset) => preset.key === 'flow-control')!.create()
    expect(isFlowControlEnabled(flow)).toBe(true)
    expect(flow.flowControl).toBeDefined()
  })
})

describe('validateEppConfig', () => {
  it('warns on wrong apiVersion and kind', () => {
    const issues = validateEppConfig({
      apiVersion: 'v1',
      kind: 'SomethingElse',
      plugins: [],
      schedulingProfiles: [],
    })
    expect(issues.map((issue) => issue.path)).toEqual(
      expect.arrayContaining(['apiVersion', 'kind']),
    )
    expect(issues.every((issue) => issue.severity === 'warning')).toBe(true)
  })

  it('catches duplicate plugin names and empty plugin types', () => {
    const config: EppConfig = {
      apiVersion: 'llm-d.ai/v1alpha1',
      kind: 'EndpointPickerConfig',
      plugins: [
        { type: 'token-load-scorer' },
        { type: 'token-load-scorer' },
        { name: 'named', type: 'token-load-scorer' },
        { name: 'named', type: 'queue-depth-scorer' },
        { name: 'empty', type: '  ' },
      ],
      schedulingProfiles: [],
    }
    const issues = errors(config)
    expect(
      issues.some((issue) => /Duplicate plugin name "token-load-scorer"/.test(issue.message)),
    ).toBe(true)
    expect(issues.some((issue) => /Duplicate plugin name "named"/.test(issue.message))).toBe(true)
    expect(issues.some((issue) => issue.path.endsWith('.type'))).toBe(true)
  })

  it('catches missing and unresolved plugin references', () => {
    const config: EppConfig = {
      apiVersion: 'llm-d.ai/v1alpha1',
      kind: 'EndpointPickerConfig',
      plugins: [{ type: 'token-load-scorer' }],
      schedulingProfiles: [
        {
          name: 'default',
          plugins: [{ pluginRef: 'missing-scorer' }, { pluginRef: '' }],
        },
      ],
    }
    const issues = errors(config)
    expect(
      issues.some((issue) => /Unknown plugin reference "missing-scorer"/.test(issue.message)),
    ).toBe(true)
    expect(issues.some((issue) => /pluginRef is required/.test(issue.message))).toBe(true)
  })

  it('catches duplicate scheduling profiles', () => {
    const config: EppConfig = {
      apiVersion: 'llm-d.ai/v1alpha1',
      kind: 'EndpointPickerConfig',
      plugins: [{ type: 'token-load-scorer' }],
      schedulingProfiles: [
        { name: 'default', plugins: [] },
        { name: 'default', plugins: [] },
        { name: ' ', plugins: [] },
      ],
    }
    const issues = errors(config)
    expect(
      issues.some((issue) => /Duplicate scheduling profile name "default"/.test(issue.message)),
    ).toBe(true)
    expect(issues.some((issue) => issue.path === 'schedulingProfiles[2].name')).toBe(true)
  })

  it('catches more than one picker in a profile', () => {
    const config: EppConfig = {
      apiVersion: 'llm-d.ai/v1alpha1',
      kind: 'EndpointPickerConfig',
      plugins: [{ type: 'max-score-picker' }, { type: 'random-picker' }],
      schedulingProfiles: [
        {
          name: 'default',
          plugins: [{ pluginRef: 'max-score-picker' }, { pluginRef: 'random-picker' }],
        },
      ],
    }
    const issues = errors(config)
    expect(issues.some((issue) => /at most one picker/.test(issue.message))).toBe(true)
  })

  it('detects custom picker types ending in -picker', () => {
    const config: EppConfig = {
      apiVersion: 'llm-d.ai/v1alpha1',
      kind: 'EndpointPickerConfig',
      plugins: [{ type: 'max-score-picker' }, { type: 'my-custom-picker' }],
      schedulingProfiles: [
        {
          name: 'default',
          plugins: [{ pluginRef: 'max-score-picker' }, { pluginRef: 'my-custom-picker' }],
        },
      ],
    }
    expect(errors(config).some((issue) => /at most one picker/.test(issue.message))).toBe(true)
  })

  it('catches non-numeric scorer weights', () => {
    const config = {
      apiVersion: 'llm-d.ai/v1alpha1',
      kind: 'EndpointPickerConfig',
      plugins: [{ type: 'token-load-scorer' }],
      schedulingProfiles: [
        {
          name: 'default',
          plugins: [{ pluginRef: 'token-load-scorer', weight: 'heavy' }],
        },
      ],
    }
    const issues = errors(config)
    expect(issues.some((issue) => /weight must be a finite number/.test(issue.message))).toBe(true)
  })

  it('requires the flowControl feature gate for flowControl references', () => {
    const config: EppConfig = {
      apiVersion: 'llm-d.ai/v1alpha1',
      kind: 'EndpointPickerConfig',
      plugins: [{ type: 'utilization-detector' }],
      flowControl: {
        saturationDetector: { pluginRef: 'utilization-detector' },
      },
      schedulingProfiles: [],
    }
    const issues = errors(config)
    expect(
      issues.some((issue) => issue.path === 'flowControl' && /feature gate/.test(issue.message)),
    ).toBe(true)

    const withGate: EppConfig = {
      ...config,
      featureGates: { flowControl: true },
      flowControl: {
        saturationDetector: { pluginRef: 'missing-detector' },
      },
    }
    expect(
      errors(withGate).some((issue) =>
        /Unknown plugin reference "missing-detector"/.test(issue.message),
      ),
    ).toBe(true)

    const arrayGate: EppConfig = {
      ...config,
      featureGates: ['flowControl'],
    }
    expect(errors(arrayGate)).toEqual([])
    expect(isFlowControlEnabled(arrayGate)).toBe(true)
    expect(isFlowControlEnabled({ featureGates: ['flowControl=false'] })).toBe(false)
  })

  it('validates requestHandler and dataLayer references', () => {
    const config: EppConfig = {
      apiVersion: 'llm-d.ai/v1alpha1',
      kind: 'EndpointPickerConfig',
      plugins: [{ type: 'approx-prefix-cache-producer' }],
      requestHandler: {
        parsers: [{ pluginRef: 'missing-parser' }],
        dataProducers: ['approx-prefix-cache-producer', { pluginRef: 'missing-producer' }],
      },
      dataLayer: {
        sources: [
          {
            pluginRef: 'missing-source',
            extractors: [{ pluginRef: 'missing-extractor' }],
          },
        ],
      },
      schedulingProfiles: [],
    }
    const issues = errors(config)
    expect(issues.some((issue) => issue.path === 'requestHandler.parsers[0].pluginRef')).toBe(true)
    expect(issues.some((issue) => issue.path === 'requestHandler.dataProducers[1].pluginRef')).toBe(
      true,
    )
    expect(issues.some((issue) => issue.path === 'dataLayer.sources[0].pluginRef')).toBe(true)
    expect(
      issues.some((issue) => issue.path === 'dataLayer.sources[0].extractors[0].pluginRef'),
    ).toBe(true)
    expect(issues.some((issue) => issue.path === 'requestHandler.dataProducers[0].pluginRef')).toBe(
      false,
    )
  })

  it('accepts unknown fields without complaint', () => {
    const config = {
      apiVersion: 'llm-d.ai/v1alpha1',
      kind: 'EndpointPickerConfig',
      customTopLevel: { keep: true },
      plugins: [{ type: 'token-load-scorer', customPluginField: 42 }],
      schedulingProfiles: [
        {
          name: 'default',
          plugins: [{ pluginRef: 'token-load-scorer', weight: 2 }],
          futureProfileField: 'x',
        },
      ],
    }
    expect(validateEppConfig(config).filter((issue) => issue.severity === 'error')).toEqual([])
  })
})

describe('immutable helpers', () => {
  it('preserves unknown fields when cloning and rewriting inline config', () => {
    const original = {
      spec: {
        model: { uri: 's3://models/demo' },
        router: {
          scheduler: {
            config: {
              inline: {
                apiVersion: 'llm-d.ai/v1alpha1',
                kind: 'EndpointPickerConfig',
                customTopLevel: { keep: true },
                plugins: [
                  { type: 'token-load-scorer', customPluginField: 42 },
                  { type: 'max-score-picker', unknown: true },
                ],
                schedulingProfiles: [
                  {
                    name: 'default',
                    plugins: [{ pluginRef: 'token-load-scorer', weight: 2, future: true }],
                  },
                ],
              },
            },
          },
        },
      },
    }
    const inline = readInlineEppConfig(original)
    expect(inline?.customTopLevel).toEqual({ keep: true })

    const cloned = cloneEppConfig(inline as EppConfig)
    cloned.plugins![0].customPluginField = 43
    expect(inline?.plugins?.[0].customPluginField).toBe(42)

    cloned.futureField = 'kept'
    const nextRoot = writeInlineEppConfig(original, cloned)
    expect(nextRoot).toBeDefined()
    expect(nextRoot).not.toBe(original)
    const nextInline = readInlineEppConfig(nextRoot) as EppConfig
    expect(nextInline.futureField).toBe('kept')
    expect(nextInline.customTopLevel).toEqual({ keep: true })
    expect(nextInline.plugins?.[0]).toEqual({
      type: 'token-load-scorer',
      customPluginField: 43,
    })
    expect(nextInline.schedulingProfiles?.[0].plugins?.[0]).toEqual({
      pluginRef: 'token-load-scorer',
      weight: 2,
      future: true,
    })
    // Source root is untouched.
    expect(
      (original.spec.router.scheduler.config.inline.plugins[0] as { customPluginField: number })
        .customPluginField,
    ).toBe(42)
    expect((nextRoot as { spec: { model: unknown } }).spec.model).toEqual({
      uri: 's3://models/demo',
    })
  })

  it('reads undefined and writes undefined cleanly', () => {
    expect(readInlineEppConfig(undefined)).toBeUndefined()
    expect(readInlineEppConfig({})).toBeUndefined()
    expect(writeInlineEppConfig(undefined, emptyEppConfig())).toEqual({
      spec: {
        router: {
          scheduler: {
            config: {
              inline: emptyEppConfig(),
            },
          },
        },
      },
    })
    expect(writeInlineEppConfig({ spec: { model: {} } }, undefined)).toEqual({
      spec: { model: {} },
    })
    expect(writeInlineEppConfig(undefined, undefined)).toBeUndefined()
  })

  it('toggles flow control while preserving featureGates shape and unknown fields', () => {
    const base: EppConfig = {
      apiVersion: 'llm-d.ai/v1alpha1',
      kind: 'EndpointPickerConfig',
      custom: 1,
      featureGates: { flowControl: false, otherGate: true },
      plugins: [],
      schedulingProfiles: [],
    }
    const enabled = setFlowControlEnabled(base, true)
    expect(isFlowControlEnabled(enabled)).toBe(true)
    expect(enabled.featureGates).toEqual({ flowControl: true, otherGate: true })
    expect(enabled.custom).toBe(1)
    expect(base.featureGates).toEqual({ flowControl: false, otherGate: true })

    const fromArray: EppConfig = {
      ...base,
      featureGates: ['flowControl', 'otherGate'],
    }
    const disabled = setFlowControlEnabled(fromArray, false)
    expect(isFlowControlEnabled(disabled)).toBe(false)
    expect(disabled.featureGates).toEqual(['otherGate'])
    const enabledFromArray = setFlowControlEnabled(fromArray, true)
    expect(enabledFromArray.featureGates).toEqual(['otherGate', 'flowControl'])
  })
})

describe('summarizeEppConfig', () => {
  it('describes the router, request handling, flow control, scheduling, backend and response', () => {
    const summary = summarizeEppConfig(
      EPP_PRESETS.find((preset) => preset.key === 'kserve-default')!.create(),
    )
    expect(summary.steps.map((step) => step.id)).toEqual([
      'router',
      'request-handling',
      'flow-control',
      'scheduling',
      'backend',
      'response',
    ])
    const flowStep = summary.steps.find((step) => step.id === 'flow-control')!
    expect(flowStep.enabled).toBe(false)
    expect(flowStep.items.join(' ')).toMatch(/disabled/i)
    expect(flowStep.detail).toMatch(/disabled/i)
    const scheduling = summary.steps.find((step) => step.id === 'scheduling')!
    expect(scheduling.enabled).toBe(true)
    expect(scheduling.items.join(' ')).toMatch(/prefix-cache-affinity-filter/)
    expect(scheduling.items.join(' ')).toMatch(/token-load-scorer/)
    expect(summary.summary).toMatch(/flow control/i)
    expect(summary.summary).toMatch(/scheduling/i)
    expect(summary.headline).toMatch(/Endpoint Picker/i)
  })

  it('marks flow control enabled for the flow-control preset and includes selected plugins and weights', () => {
    const flow = EPP_PRESETS.find((preset) => preset.key === 'flow-control')!.create()
    const summary = summarizeEppConfig(flow)
    const flowStep = summary.steps.find((step) => step.id === 'flow-control')!
    expect(flowStep.enabled).toBe(true)
    expect(flowStep.items.join(' ')).toMatch(/utilization-detector/)
    expect(flowStep.items.join(' ')).toMatch(/Priority band 1/)
    expect(summary.summary).toMatch(/flow control/i)
    expect(summary.summary).not.toMatch(/flowControl feature gate is disabled/)

    const prefix = EPP_PRESETS.find((preset) => preset.key === 'prefix-cache')!.create()
    const prefixSummary = summarizeEppConfig(prefix)
    const profileItem = prefixSummary.steps
      .find((step) => step.id === 'scheduling')!
      .items.join(' ')
    expect(profileItem).toMatch(/token-load-scorer ×1/)
    expect(profileItem).toMatch(/max-score-picker/)
  })

  it('handles invalid or empty configs gracefully', () => {
    const summary = summarizeEppConfig(undefined)
    expect(summary.steps.length).toBe(6)
    expect(summary.headline).toMatch(/Endpoint Picker/)
    const scheduling = summary.steps.find((step) => step.id === 'scheduling')!
    expect(scheduling.enabled).toBe(false)
  })
})

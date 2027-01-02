// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { EPP_PRESETS, readInlineEppConfig, type EppConfig } from '@/lib/epp'
import { EppBuilder } from './EppBuilder'

function presetConfig(key: string): EppConfig {
  return EPP_PRESETS.find((preset) => preset.key === key)!.create()
}

function serviceWithInline(inline: EppConfig): Record<string, unknown> {
  return {
    spec: {
      model: { uri: 's3://models/demo' },
      router: {
        scheduler: {
          config: {
            inline,
          },
        },
      },
    },
  }
}

function Harness({
  initial,
  onChange,
}: {
  initial?: unknown
  onChange?: (next: Record<string, unknown> | undefined) => void
}) {
  const [value, setValue] = useState<unknown>(initial)
  return (
    <div>
      <EppBuilder
        value={value}
        onChange={(next) => {
          setValue(next)
          onChange?.(next)
        }}
      />
      <output data-testid="value">{JSON.stringify(value ?? null)}</output>
    </div>
  )
}

function currentValue(): Record<string, unknown> | undefined {
  const parsed = JSON.parse(screen.getByTestId('value').textContent ?? 'null') as unknown
  return parsed === null ? undefined : (parsed as Record<string, unknown>)
}

function currentInline(): EppConfig | undefined {
  return readInlineEppConfig(currentValue())
}

describe('EppBuilder', () => {
  it('shows presets when empty and emits onChange only after applying one', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <Harness initial={{ spec: { model: { uri: 's3://models/demo' } } }} onChange={onChange} />,
    )

    expect(screen.getByText('Endpoint Picker (EPP) configuration')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply KServe default preset' })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Apply KServe prefill/decode preset' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply Flow control preset' })).toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
    expect(currentInline()).toBeUndefined()

    await user.click(screen.getByRole('button', { name: 'Apply KServe default preset' }))
    expect(onChange).toHaveBeenCalledTimes(1)
    const inline = currentInline()
    expect(inline?.apiVersion).toBe('llm-d.ai/v1alpha1')
    expect(inline?.kind).toBe('EndpointPickerConfig')
    expect(inline?.plugins?.map((plugin) => plugin.type)).toEqual([
      'approx-prefix-cache-producer',
      'inflight-load-producer',
      'prefix-cache-affinity-filter',
      'token-load-scorer',
    ])
    // Sibling fields on the resource are preserved.
    expect((currentValue() as { spec: { model: unknown } }).spec.model).toEqual({
      uri: 's3://models/demo',
    })
    // Now that a config exists the builder renders tabs.
    expect(screen.getByRole('tab', { name: 'Plugins' })).toBeInTheDocument()
  })

  it('applies a preset from the Presets tab only after inline confirmation', async () => {
    const user = userEvent.setup()
    render(<Harness initial={serviceWithInline(presetConfig('kserve-default'))} />)

    await user.click(screen.getByRole('tab', { name: 'Presets' }))
    await user.click(screen.getByRole('button', { name: 'Apply Flow control preset' }))

    // Still unchanged until confirmed.
    expect(currentInline()?.featureGates).toBeUndefined()
    expect(
      screen.getByText(/Replace the current configuration with the Flow control preset/),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Replace configuration' }))

    const inline = currentInline()
    expect(inline?.flowControl).toBeDefined()
    expect(inline?.featureGates).toEqual({ flowControl: true })
    expect(inline?.plugins?.some((plugin) => plugin.type === 'utilization-detector')).toBe(true)
  })

  it('edits plugin names, adds plugins, and keeps parameters JSON valid', async () => {
    const user = userEvent.setup()
    render(<Harness initial={serviceWithInline(presetConfig('kserve-default'))} />)

    await user.click(screen.getByRole('tab', { name: 'Plugins' }))
    const nameInput = screen.getByLabelText('Plugin 1 name')
    await user.clear(nameInput)
    await user.type(nameInput, 'primary-prefix-producer')
    expect(currentInline()?.plugins?.[0].name).toBe('primary-prefix-producer')
    expect(currentInline()?.plugins?.[0].type).toBe('approx-prefix-cache-producer')

    const typeSelect = screen.getByLabelText('New plugin type')
    await user.selectOptions(typeSelect, 'queue-depth-scorer')
    await user.click(screen.getByRole('button', { name: 'Add plugin' }))

    expect(currentInline()?.plugins?.length).toBe(5)
    expect(currentInline()?.plugins?.[4]).toEqual({ type: 'queue-depth-scorer' })

    const params = screen.getByLabelText('Plugin 5 parameters (JSON)')
    await user.click(params)
    await user.paste('{"maxDepth":10}')
    expect(currentInline()?.plugins?.[4].parameters).toEqual({ maxDepth: 10 })

    // Invalid JSON is reported locally and does not replace the valid parameters.
    fireEvent.change(params, { target: { value: '{"maxDepth":' } })
    expect(screen.getByText(/Invalid JSON/)).toBeInTheDocument()
    expect(currentInline()?.plugins?.[4].parameters).toEqual({ maxDepth: 10 })
  })

  it('toggles the flow control feature gate on the Request handling tab', async () => {
    const user = userEvent.setup()
    render(<Harness initial={serviceWithInline(presetConfig('kserve-default'))} />)

    await user.click(screen.getByRole('tab', { name: 'Request handling' }))
    const gate = screen.getByLabelText('Enable flow control feature gate')
    expect(gate).not.toBeChecked()
    await user.click(gate)
    expect(currentInline()?.featureGates).toEqual({ flowControl: true })

    // Add a parser reference and verify it is stored as a pluginRef object.
    await user.type(screen.getByLabelText('Add parser plugin reference'), 'openai-parser')
    await user.click(screen.getByRole('button', { name: 'Add parser' }))
    expect(currentInline()?.requestHandler?.parsers).toEqual([{ pluginRef: 'openai-parser' }])
  })

  it('applies valid YAML and preserves invalid YAML text locally with an error', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <Harness initial={serviceWithInline(presetConfig('kserve-default'))} onChange={onChange} />,
    )

    await user.click(screen.getByRole('tab', { name: 'YAML' }))
    const textarea = screen.getByLabelText('EPP configuration YAML')
    expect((textarea as HTMLTextAreaElement).value).toMatch(/EndpointPickerConfig/)

    const invalid = 'plugins: [\n  - type: token-load-scorer\n   bad indent'
    fireEvent.change(textarea, { target: { value: invalid } })
    const callsBefore = onChange.mock.calls.length
    await user.click(screen.getByRole('button', { name: 'Apply YAML' }))
    expect(screen.getByText(/YAML parse error/)).toBeInTheDocument()
    expect(onChange.mock.calls.length).toBe(callsBefore)
    expect((textarea as HTMLTextAreaElement).value).toBe(invalid)

    const valid = [
      'apiVersion: llm-d.ai/v1alpha1',
      'kind: EndpointPickerConfig',
      'plugins:',
      '  - type: queue-depth-scorer',
      '  - type: random-picker',
      'schedulingProfiles:',
      '  - name: default',
      '    plugins:',
      '      - pluginRef: queue-depth-scorer',
      '        weight: 2',
      '      - pluginRef: random-picker',
      'customUnknown: keep-me',
      '',
    ].join('\n')
    fireEvent.change(textarea, { target: { value: valid } })
    await user.click(screen.getByRole('button', { name: 'Apply YAML' }))
    expect(screen.queryByText(/YAML parse error/)).not.toBeInTheDocument()

    const inline = currentInline()
    expect(inline?.plugins).toEqual([{ type: 'queue-depth-scorer' }, { type: 'random-picker' }])
    expect(inline?.schedulingProfiles?.[0].plugins).toEqual([
      { pluginRef: 'queue-depth-scorer', weight: 2 },
      { pluginRef: 'random-picker' },
    ])
    expect(inline?.customUnknown).toBe('keep-me')
    expect((currentValue() as { spec: { model: unknown } }).spec.model).toEqual({
      uri: 's3://models/demo',
    })
  })

  it('shows validation, summary and an accessible flow preview', async () => {
    const user = userEvent.setup()
    render(<Harness initial={serviceWithInline(presetConfig('kserve-default'))} />)

    await user.click(screen.getByRole('tab', { name: 'Preview' }))
    expect(screen.getByText(/Endpoint Picker routes requests/)).toBeInTheDocument()
    expect(
      screen.getByText(
        /skip flow control queueing because the flowControl feature gate is disabled/,
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Request flow preview' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Request flow steps' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Router / gateway' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Request handling' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Flow control' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Scheduling profiles' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Backend model server' })).toBeInTheDocument()
    expect(
      within(screen.getByRole('region', { name: 'Request flow preview' })).getByText(
        /prefix-cache-affinity-filter/,
      ),
    ).toBeInTheDocument()
    // Flow control branch is visibly disabled for the default preset.
    expect(screen.getAllByText('Disabled').length).toBe(1)
    expect(screen.getByText('The configuration is valid.')).toBeInTheDocument()
  })

  it('shows validation errors in the preview for invalid configs', async () => {
    const user = userEvent.setup()
    const invalid = {
      apiVersion: 'llm-d.ai/v1alpha1',
      kind: 'EndpointPickerConfig',
      plugins: [{ type: 'token-load-scorer' }, { type: 'token-load-scorer' }],
      schedulingProfiles: [
        {
          name: 'default',
          plugins: [{ pluginRef: 'missing-plugin', weight: 'heavy' as unknown as number }],
        },
      ],
    }
    render(<Harness initial={serviceWithInline(invalid as EppConfig)} />)

    await user.click(screen.getByRole('tab', { name: 'Preview' }))
    expect(screen.getByText('Validation errors')).toBeInTheDocument()
    expect(screen.getByText(/Duplicate plugin name "token-load-scorer"/)).toBeInTheDocument()
    expect(screen.getByText(/Unknown plugin reference "missing-plugin"/)).toBeInTheDocument()
    expect(screen.getByText(/Scorer weight must be a finite number/)).toBeInTheDocument()
  })
})

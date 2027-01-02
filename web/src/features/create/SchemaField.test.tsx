// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Overlay } from '@/lib/overlays'
import { setAtPath, removeAtPath, type JsonObject, type PathSegment } from '@/lib/schemaPath'
import { SchemaField } from './SchemaField'

function Harness({
  schema,
  initial,
  overlay,
  path = ['spec', 'field'],
  name = 'field',
}: {
  schema: JsonObject
  initial?: JsonObject
  overlay?: Overlay
  path?: PathSegment[]
  name?: string
}) {
  const [values, setValues] = useState<JsonObject>(initial ?? { spec: {} })
  return (
    <div>
      <SchemaField
        schema={schema}
        path={path}
        name={name}
        root={values}
        setAt={(target, value) => setValues((previous) => setAtPath(previous, target, value))}
        removeAt={(target) => setValues((previous) => removeAtPath(previous, target))}
        overlay={overlay}
        errors={{}}
        namespace="default"
        forceExpand
      />
      <output data-testid="values">{JSON.stringify(values)}</output>
    </div>
  )
}

function values(): JsonObject {
  return JSON.parse(screen.getByTestId('values').textContent ?? '{}') as JsonObject
}

function withQuery(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('SchemaField', () => {
  it('edits strings, enums and booleans', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<Harness schema={{ type: 'string' }} name="storageUri" />)
    await user.type(screen.getByLabelText('Storage Uri'), 's3://models/demo')
    expect(values().spec).toEqual({ field: 's3://models/demo' })
    unmount()

    const enumRender = render(<Harness schema={{ type: 'string', enum: ['sklearn', 'xgboost'] }} />)
    await user.selectOptions(screen.getByLabelText('Field'), 'xgboost')
    expect(values().spec).toEqual({ field: 'xgboost' })
    enumRender.unmount()

    render(<Harness schema={{ type: 'boolean' }} initial={{ spec: { field: false } }} />)
    await user.click(screen.getByRole('checkbox', { name: 'Field' }))
    expect(values().spec).toEqual({ field: true })
  })

  it('adds and removes scalar array items', async () => {
    const user = userEvent.setup()
    render(<Harness schema={{ type: 'array', items: { type: 'string' } }} />)

    await user.click(screen.getByRole('button', { name: 'Add value' }))
    await user.type(screen.getByLabelText('Field item 1'), 's3://models/demo')
    expect(values().spec).toEqual({ field: ['s3://models/demo'] })

    await user.click(screen.getByRole('button', { name: 'Remove Field item 1' }))
    expect(values().spec).toEqual({})
  })

  it('renders arrays of objects and nested fields', async () => {
    const user = userEvent.setup()
    const schema: JsonObject = {
      type: 'array',
      items: {
        type: 'object',
        required: ['name'],
        properties: { name: { type: 'string' }, image: { type: 'string' } },
      },
    }
    render(<Harness schema={schema} initial={{ spec: { field: [{ name: 'first' }] } }} />)

    expect(screen.getByLabelText(/^Name/)).toHaveValue('first')
    await user.click(screen.getByRole('button', { name: 'Add field' }))
    const names = screen.getAllByLabelText(/^Name/)
    await user.type(names[1], 'second')
    expect(values().spec).toEqual({ field: [{ name: 'first' }, { name: 'second' }] })

    await user.click(screen.getByRole('button', { name: 'Remove Field 2' }))
    expect(values().spec).toEqual({ field: [{ name: 'first' }] })
  })

  it('emits only valid JSON from JSON fields', () => {
    const overlay: Overlay = {
      kind: 'Test',
      sections: [],
      fields: { 'spec.field': { label: 'Nodes JSON', widget: 'json' } },
    }
    render(<Harness schema={{ type: 'object' }} overlay={overlay} />)
    const textarea = screen.getByLabelText('Nodes JSON')

    fireEvent.change(textarea, { target: { value: '{broken' } })
    expect(screen.getByText(/Invalid JSON/)).toBeInTheDocument()
    expect(values().spec).toEqual({})

    fireEvent.change(textarea, { target: { value: '{"a": 1}' } })
    expect(screen.queryByText(/Invalid JSON/)).not.toBeInTheDocument()
    expect(values().spec).toEqual({ field: { a: 1 } })
  })

  it('edits key/value maps', async () => {
    const user = userEvent.setup()
    render(<Harness schema={{ type: 'object' }} initial={{ spec: { field: { cpu: '1' } } }} />)
    const valueInput = screen.getByLabelText('Field value 1')
    expect(valueInput).toHaveValue('1')
    await user.clear(valueInput)
    await user.type(valueInput, '2')
    expect(values().spec).toEqual({ field: { cpu: '2' } })

    await user.click(screen.getByRole('button', { name: 'Add entry' }))
    expect(Object.keys((values().spec as { field: Record<string, string> }).field)).toEqual([
      'cpu',
      'key2',
    ])
  })

  it('loads reference options and falls back to free text when forbidden', async () => {
    const overlay: Overlay = {
      kind: 'Test',
      sections: [],
      fields: {
        'spec.field': { label: 'Model format', widget: 'reference', reference: 'modelFormats' },
      },
    }
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'modelFormats',
          options: [
            { value: 'xgboost', label: 'xgboost' },
            { value: 'sklearn', label: 'sklearn' },
          ],
        }),
        { status: 200 },
      ),
    )
    const { unmount } = withQuery(<Harness schema={{ type: 'string' }} overlay={overlay} />)
    const select = await screen.findByRole('combobox', { name: 'Model format' })
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/references/modelFormats?namespace=default'),
      expect.anything(),
    )
    const user = userEvent.setup()
    await user.click(select)
    await user.click(await screen.findByRole('option', { name: 'xgboost' }))
    expect(values().spec).toEqual({ field: 'xgboost' })
    await user.click(screen.getByRole('button', { name: 'Clear Model format' }))
    expect(values().spec).toEqual({})

    unmount()
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'modelFormats',
          options: [],
          forbidden: [
            { group: 'serving.kserve.io', version: 'v1alpha1', resource: 'servingruntimes' },
          ],
        }),
        { status: 200 },
      ),
    )
    withQuery(<Harness schema={{ type: 'string' }} overlay={overlay} />)
    const input = await screen.findByLabelText('Model format')
    await waitFor(() => expect(input.tagName).toBe('INPUT'))
    expect(screen.getByText(/may not list servingruntimes/)).toBeInTheDocument()
    fireEvent.change(input, { target: { value: 'custom-format' } })
    expect(values().spec).toEqual({ field: 'custom-format' })
  })
  it('uses a combobox for long enums and accepts a custom value', async () => {
    const user = userEvent.setup()
    const enumValues = Array.from({ length: 9 }, (_, index) => `option-${index + 1}`)
    render(<Harness schema={{ type: 'string', enum: enumValues }} />)
    const input = screen.getByRole('combobox', { name: 'Field' })
    await user.click(input)
    expect(screen.getAllByRole('option')).toHaveLength(9)
    await user.type(input, 'option-8')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    await user.click(screen.getByRole('option', { name: 'option-8' }))
    expect((values().spec as JsonObject).field).toBe('option-8')

    await user.clear(input)
    await user.type(input, 'custom-value')
    await user.keyboard('{Enter}')
    expect((values().spec as JsonObject).field).toBe('custom-value')
  })

  it('searches the server when the reference list was truncated', async () => {
    const overlay: Overlay = {
      kind: 'Test',
      sections: [],
      fields: {
        'spec.field': { label: 'Model format', widget: 'reference', reference: 'modelFormats' },
      },
    }
    const calls: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      calls.push(url)
      if (url.includes('search=be')) {
        return new Response(
          JSON.stringify({
            id: 'modelFormats',
            options: [{ value: 'beta', label: 'beta' }],
          }),
          { status: 200 },
        )
      }
      return new Response(
        JSON.stringify({
          id: 'modelFormats',
          options: [{ value: 'alpha', label: 'alpha' }],
          truncated: true,
        }),
        { status: 200 },
      )
    })
    withQuery(<Harness schema={{ type: 'string' }} overlay={overlay} />)
    const user = userEvent.setup()
    const input = await screen.findByRole('combobox', { name: 'Model format' })
    await user.click(input)
    await user.type(input, 'be')
    expect(
      await screen.findByRole('option', { name: 'beta' }, { timeout: 2000 }),
    ).toBeInTheDocument()
    await waitFor(() => expect(calls.some((url) => url.includes('search=be'))).toBe(true))
    await user.click(screen.getByRole('option', { name: 'beta' }))
    expect(values().spec).toEqual({ field: 'beta' })
  })
  it('clears enum selections with None, keyboard and the combobox clear button', async () => {
    const user = userEvent.setup()
    const { unmount } = render(
      <Harness
        schema={{ type: 'string', enum: ['sklearn', 'xgboost'] }}
        initial={{ spec: { field: 'sklearn' } }}
      />,
    )
    const select = screen.getByLabelText('Field')
    expect(screen.getByRole('option', { name: 'None' })).toBeInTheDocument()
    await user.selectOptions(select, '')
    expect(values().spec).toEqual({})
    await user.selectOptions(select, 'xgboost')
    expect(values().spec).toEqual({ field: 'xgboost' })
    select.focus()
    await user.keyboard('{Backspace}')
    expect(values().spec).toEqual({})
    unmount()

    const longEnum = Array.from({ length: 9 }, (_, index) => `option-${index + 1}`)
    render(
      <Harness
        schema={{ type: 'string', enum: longEnum }}
        initial={{ spec: { field: 'option-2' } }}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Clear Field' }))
    expect(values().spec).toEqual({})
  })
  it('inserts and confirms replacement of starter templates', async () => {
    const user = userEvent.setup()
    const emptyOverlay: Overlay = {
      kind: 'Test',
      sections: [],
      fields: {
        'spec.field': { label: 'Pod template', widget: 'json', boilerplate: 'podTemplate' },
      },
    }
    const { unmount } = render(<Harness schema={{ type: 'object' }} overlay={emptyOverlay} />)
    await user.click(screen.getByRole('button', { name: 'Insert Pod template starter' }))
    expect((values().spec as JsonObject).field).toMatchObject({
      containers: [{ name: 'main' }],
    })
    unmount()

    render(
      <Harness
        schema={{ type: 'object' }}
        initial={{ spec: { field: { custom: true } } }}
        overlay={emptyOverlay}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Replace with starter' }))
    expect(screen.getByText(/Replace the existing JSON/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect((values().spec as JsonObject).field).toEqual({ custom: true })
    await user.click(screen.getByRole('button', { name: 'Replace with starter' }))
    await user.click(screen.getByRole('button', { name: 'Replace' }))
    expect((values().spec as JsonObject).field).toMatchObject({
      containers: [{ name: 'main' }],
    })
  })

  it('shows field tooltips and option descriptions', async () => {
    const user = userEvent.setup()
    render(
      <Harness
        schema={{ type: 'string', enum: ['sklearn', 'xgboost'] }}
        initial={{ spec: { field: 'sklearn' } }}
      />,
    )
    const info = screen.getByRole('button', { name: 'About Field' })
    await user.hover(info)
    expect(await screen.findByText(/Allowed values: sklearn, xgboost/)).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'xgboost' }).getAttribute('title')).toBe(
      'Allowed value: xgboost',
    )
  })

  it('passes dependent reference parents and clears the child when a parent changes', async () => {
    const urls: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      urls.push(url)
      const gateway = new URL(url, 'http://localhost').searchParams.get('gateway')
      return new Response(
        JSON.stringify({
          id: 'gatewaySections',
          options:
            gateway === 'gw-b'
              ? [{ value: 'https', label: 'https' }]
              : [{ value: 'http', label: 'http' }],
        }),
        { status: 200 },
      )
    })
    const overlay: Overlay = {
      kind: 'Test',
      sections: [],
      fields: {
        'spec.section': {
          label: 'Gateway section',
          widget: 'reference',
          reference: 'gatewaySections',
          referenceParams: { gateway: 'gateway' },
        },
      },
    }
    function ParentHarness() {
      const [state, setState] = useState<JsonObject>({
        spec: { gateway: 'gw-a', section: 'http' },
      })
      return (
        <div>
          <SchemaField
            schema={{ type: 'string' }}
            path={['spec', 'section']}
            name="section"
            root={state}
            setAt={(target, value) => setState((previous) => setAtPath(previous, target, value))}
            removeAt={(target) => setState((previous) => removeAtPath(previous, target))}
            overlay={overlay}
            errors={{}}
            namespace="default"
            forceExpand
          />
          <button
            type="button"
            onClick={() => setState((previous) => setAtPath(previous, ['spec', 'gateway'], 'gw-b'))}
          >
            Change gateway
          </button>
          <output data-testid="state">{JSON.stringify(state)}</output>
        </div>
      )
    }
    withQuery(<ParentHarness />)
    expect(await screen.findByRole('combobox', { name: 'Gateway section' })).toBeInTheDocument()
    await waitFor(() => expect(urls.some((url) => url.includes('gateway=gw-a'))).toBe(true))
    await userEvent.setup().click(screen.getByRole('button', { name: 'Change gateway' }))
    await waitFor(() => expect(urls.some((url) => url.includes('gateway=gw-b'))).toBe(true))
    await waitFor(() => {
      const state = JSON.parse(screen.getByTestId('state').textContent ?? '{}') as {
        spec: JsonObject
      }
      expect(state.spec.section).toBeUndefined()
    })
  })
  it('selects existing options and typed values for reference arrays', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            id: 'localModelNodeGroups',
            options: [
              { value: 'workers', label: 'workers' },
              { value: 'gpu-nodes', label: 'gpu-nodes' },
            ],
          }),
          { status: 200 },
        ),
    )
    const overlay: Overlay = {
      kind: 'Test',
      sections: [],
      fields: {
        'spec.nodeGroups': {
          label: 'Node groups',
          widget: 'reference-array',
          reference: 'localModelNodeGroups',
        },
      },
    }
    const user = userEvent.setup()
    withQuery(
      <Harness
        schema={{ type: 'array', items: { type: 'string' } }}
        path={['spec', 'nodeGroups']}
        name="nodeGroups"
        overlay={overlay}
      />,
    )
    const combobox = await screen.findByRole('combobox', { name: 'Node groups' })
    await user.click(combobox)
    await user.click(await screen.findByRole('option', { name: 'workers' }))
    expect(values().spec).toEqual({ nodeGroups: ['workers'] })

    await user.click(screen.getByRole('button', { name: 'Remove workers' }))
    expect(values().spec).toEqual({})

    const nextCombobox = screen.getByRole('combobox', { name: 'Node groups' })
    await user.type(nextCombobox, 'custom-group{Enter}')
    await waitFor(() => expect(values().spec).toEqual({ nodeGroups: ['custom-group'] }))
  })
})

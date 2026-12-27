// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { useState, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { removeAtPath, setAtPath, type JsonObject, type PathSegment } from '@/lib/schemaPath'
import { expectNoA11yViolations } from '@/test/a11y'
import { SchemaForm } from './SchemaForm'

const schemaDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../schemas/kserve/0.21.0',
)

function loadSchema(file: string): JsonObject {
  const schema = JSON.parse(fs.readFileSync(path.join(schemaDir, file), 'utf8')) as {
    openAPIV3Schema: JsonObject
  }
  return schema.openAPIV3Schema
}

function Harness({
  kind,
  schemaFile,
  activeSectionIds,
  initial,
}: {
  kind: string
  schemaFile: string
  activeSectionIds?: string[]
  initial?: JsonObject
}) {
  const [values, setValues] = useState<JsonObject>(
    initial ?? {
      metadata: { name: 'demo', namespace: 'default' },
      spec: {},
    },
  )
  return (
    <div>
      <SchemaForm
        schema={loadSchema(schemaFile)}
        kind={kind}
        values={values}
        setAt={(target: PathSegment[], value: unknown) =>
          setValues((previous) => setAtPath(previous, target, value))
        }
        removeAt={(target: PathSegment[]) =>
          setValues((previous) => removeAtPath(previous, target))
        }
        errorsByPath={{}}
        namespaced
        isEdit={false}
        activeSectionIds={activeSectionIds}
        namespaceFallback="default"
      />
      <output data-testid="values">{JSON.stringify(values)}</output>
    </div>
  )
}

function withQuery(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

function values(): JsonObject {
  return JSON.parse(screen.getByTestId('values').textContent ?? '{}') as JsonObject
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('SchemaForm', () => {
  it('renders the metadata fields and metrics annotation switches', async () => {
    const user = userEvent.setup()
    const { container } = withQuery(
      <Harness
        kind="InferenceService"
        schemaFile="inferenceservices.v1beta1.json"
        activeSectionIds={['basic']}
      />,
    )

    expect(screen.getByLabelText(/^Name\b/)).toHaveValue('demo')
    expect(screen.getByLabelText(/^Namespace/)).toHaveValue('default')
    expect(screen.queryByLabelText(/Model storage URI/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('checkbox', { name: /Metric aggregation/ }))
    await user.click(screen.getByRole('checkbox', { name: /Prometheus scraping/ }))
    expect((values().metadata as JsonObject).annotations).toEqual({
      'serving.kserve.io/enable-metric-aggregation': 'true',
      'serving.kserve.io/enable-prometheus-scraping': 'true',
    })

    await user.click(screen.getByRole('checkbox', { name: /Metric aggregation/ }))
    expect((values().metadata as JsonObject).annotations).toEqual({
      'serving.kserve.io/enable-prometheus-scraping': 'true',
    })

    await expectNoA11yViolations(container)
  })

  it('renders the model section with reference selects and writes values', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.includes('/references/modelFormats')) {
        return new Response(
          JSON.stringify({
            id: 'modelFormats',
            options: [
              { value: 'sklearn', label: 'sklearn' },
              { value: 'xgboost', label: 'xgboost' },
            ],
          }),
          { status: 200 },
        )
      }
      if (url.includes('/references/servingRuntimes')) {
        return new Response(
          JSON.stringify({
            id: 'servingRuntimes',
            options: [{ value: 'kserve-sklearnserver', label: 'kserve-sklearnserver' }],
          }),
          { status: 200 },
        )
      }
      return new Response(JSON.stringify({ kind: 'Status', message: 'not found', code: 404 }), {
        status: 404,
      })
    })

    withQuery(
      <Harness
        kind="InferenceService"
        schemaFile="inferenceservices.v1beta1.json"
        activeSectionIds={['model']}
      />,
    )
    expect(screen.queryByLabelText(/^Name\b/)).not.toBeInTheDocument()

    const format = await screen.findByRole('combobox', { name: /^Model format/ })
    fireEvent.change(format, { target: { value: 'xgboost' } })
    expect((values().spec as JsonObject).predictor).toMatchObject({
      model: { modelFormat: { name: 'xgboost' } },
    })

    fireEvent.change(screen.getByLabelText('Model storage URI'), {
      target: { value: 's3://models/demo' },
    })
    expect((values().spec as JsonObject).predictor).toMatchObject({
      model: { storageUri: 's3://models/demo' },
    })
  })

  it('shows the accelerator picker in the resources section', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.includes('/cluster/capacity')) {
        return new Response(
          JSON.stringify({
            resources: [
              { resource: 'nvidia.com/gpu', allocatable: 2, allocated: 0, free: 2, nodes: [] },
            ],
            dra: { groupVersion: 'resource.k8s.io/v1', deviceClasses: [] },
          }),
          { status: 200 },
        )
      }
      if (url.includes('/quotas') || url.includes('/references/')) {
        return new Response(
          JSON.stringify(
            url.includes('/quotas')
              ? { namespace: 'default', quotas: [], limitRanges: [] }
              : { id: 'serviceAccounts', options: [] },
          ),
          { status: 200 },
        )
      }
      return new Response('{}', { status: 404 })
    })

    withQuery(
      <Harness
        kind="InferenceService"
        schemaFile="inferenceservices.v1beta1.json"
        activeSectionIds={['resources']}
      />,
    )
    expect(await screen.findByText('nvidia.com/gpu')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Set in resources' })).toBeInTheDocument()
  })
  it('offers cluster namespaces in the namespace field and accepts a typed one', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.includes('/resources/core/v1/namespaces')) {
        return new Response(
          JSON.stringify({
            items: [
              { metadata: { name: 'default' } },
              { metadata: { name: 'demo' } },
              { metadata: { name: 'team-a' } },
            ],
          }),
          { status: 200 },
        )
      }
      return new Response('{}', { status: 404 })
    })
    withQuery(
      <Harness
        kind="InferenceService"
        schemaFile="inferenceservices.v1beta1.json"
        activeSectionIds={['basic']}
      />,
    )
    const user = userEvent.setup()
    const namespaceField = screen.getByRole('combobox', { name: /^Namespace/ })
    await user.click(namespaceField)
    await user.click(await screen.findByRole('option', { name: 'demo' }))
    expect((values().metadata as JsonObject).namespace).toBe('demo')

    await user.clear(namespaceField)
    await user.type(namespaceField, 'custom-ns')
    await user.keyboard('{Enter}')
    expect((values().metadata as JsonObject).namespace).toBe('custom-ns')
  })
  it('switches LLMInferenceService topology and shows prefill fields only in P/D mode', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.includes('/resources/core/v1/namespaces')) {
        return new Response(JSON.stringify({ items: [{ metadata: { name: 'default' } }] }), {
          status: 200,
        })
      }
      return new Response('{}', { status: 404 })
    })
    const user = userEvent.setup()
    withQuery(
      <Harness
        kind="LLMInferenceService"
        schemaFile="llminferenceservices.v1alpha2.json"
        activeSectionIds={['workload', 'prefill']}
        initial={{
          metadata: { name: 'llm', namespace: 'default' },
          spec: { model: { uri: 'hf://demo' }, replicas: 1 },
        }}
      />,
    )
    const topology = screen.getByLabelText('Workload topology')
    expect(topology).toHaveValue('single')
    expect(screen.queryByLabelText('Prefill pod template')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Prefill replicas')).not.toBeInTheDocument()

    await user.selectOptions(topology, 'pd')
    expect((values().spec as JsonObject).prefill).toEqual({})
    expect(screen.getByLabelText('Prefill pod template')).toBeInTheDocument()
    expect(screen.getByLabelText('Prefill replicas')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Prefill replicas'), { target: { value: '2' } })
    expect((values().spec as JsonObject).prefill).toEqual({ replicas: 2 })
    expect((values().spec as JsonObject).replicas).toBe(1)

    await user.selectOptions(topology, 'single')
    expect((values().spec as JsonObject).prefill).toBeUndefined()
    expect(screen.queryByLabelText('Prefill pod template')).not.toBeInTheDocument()
    expect((values().spec as JsonObject).replicas).toBe(1)
  })
})

// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import type { Capacity, Placement } from '@/api/types'
import { expectNoA11yViolations } from '@/test/a11y'
import { PlacementEditor } from './PlacementEditor'

const placement: Placement = {
  nodes: [
    {
      name: 'node-a',
      labels: { 'example.com/zone': 'zone-a', 'kubernetes.io/hostname': 'node-a' },
      taints: [{ key: 'dedicated', value: 'ml', effect: 'NoSchedule' }],
      cpu: 4000,
      memory: 8 * 1024 ** 3,
      accelerators: { 'nvidia.com/gpu': 1 },
    },
    {
      name: 'node-b',
      labels: { 'example.com/zone': 'zone-b', 'kubernetes.io/hostname': 'node-b' },
      taints: [],
      cpu: 4000,
      memory: 8 * 1024 ** 3,
    },
  ],
  labels: [
    {
      key: 'example.com/zone',
      values: [
        { value: 'zone-a', nodes: ['node-a'] },
        { value: 'zone-b', nodes: ['node-b'] },
      ],
    },
    {
      key: 'kubernetes.io/hostname',
      values: [
        { value: 'node-a', nodes: ['node-a'] },
        { value: 'node-b', nodes: ['node-b'] },
      ],
    },
  ],
  taints: [{ key: 'dedicated', value: 'ml', effect: 'NoSchedule', nodes: ['node-a'] }],
}

const capacity: Capacity = {
  resources: [
    {
      resource: 'nvidia.com/gpu',
      allocatable: 1,
      allocated: 0,
      free: 1,
      products: ['NVIDIA-A100'],
      taints: [],
      nodes: [
        {
          name: 'node-a',
          allocatable: 1,
          allocated: 0,
          free: 1,
          product: 'NVIDIA-A100',
          nodeSelector: { 'nvidia.com/gpu.product': 'NVIDIA-A100' },
        },
      ],
    },
  ],
  dra: { groupVersion: 'resource.k8s.io/v1', deviceClasses: [] },
}

function mockApi(options: { forbiddenPlacement?: boolean } = {}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (url.includes('/api/v1/cluster/placement')) {
      if (options.forbiddenPlacement) {
        return new Response(
          JSON.stringify({ kind: 'Status', status: 'Failure', message: 'forbidden', code: 403 }),
          { status: 403 },
        )
      }
      return new Response(JSON.stringify(placement), { status: 200 })
    }
    if (url.includes('/api/v1/cluster/capacity')) {
      return new Response(JSON.stringify(capacity), { status: 200 })
    }
    return new Response(JSON.stringify({}), { status: 404 })
  })
}

function Harness({ initial = {} }: { initial?: Record<string, unknown> }) {
  const [target, setTarget] = useState<Record<string, unknown>>(initial)
  return (
    <div>
      <PlacementEditor target={target} onChange={setTarget} />
      <output data-testid="target">{JSON.stringify(target)}</output>
    </div>
  )
}

function output(): Record<string, unknown> {
  return JSON.parse(screen.getByTestId('target').textContent ?? '{}') as Record<string, unknown>
}

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

describe('PlacementEditor', () => {
  it('writes node, GPU model, labels and tolerations from cluster suggestions', async () => {
    mockApi()
    renderWithQuery(<Harness initial={{ nodeSelector: { existing: 'keep' }, containers: [] }} />)
    const user = userEvent.setup()

    const node = screen.getByLabelText('Node')
    await user.click(node)
    await user.click(await screen.findByRole('option', { name: 'node-a' }))
    expect(output().nodeSelector).toMatchObject({
      existing: 'keep',
      'kubernetes.io/hostname': 'node-a',
    })

    const gpu = screen.getByLabelText('GPU model')
    await user.click(gpu)
    await user.click(await screen.findByRole('option', { name: 'NVIDIA-A100' }))
    expect(output().nodeSelector).toMatchObject({
      existing: 'keep',
      'kubernetes.io/hostname': 'node-a',
      'nvidia.com/gpu.product': 'NVIDIA-A100',
    })

    await user.click(screen.getByRole('button', { name: 'Add node label' }))
    const key = screen.getByLabelText('Label key 2')
    await user.click(key)
    await user.click(await screen.findByRole('option', { name: /^example\.com\/zone/ }))
    const value = screen.getByLabelText('Label value 2')
    await user.click(value)
    await user.click(await screen.findByRole('option', { name: /^zone-a/ }))
    expect(output().nodeSelector).toMatchObject({
      existing: 'keep',
      'example.com/zone': 'zone-a',
    })

    await user.click(screen.getByRole('button', { name: 'Add toleration' }))
    const taintKey = screen.getByLabelText('Taint key 1')
    await user.click(taintKey)
    await user.click(await screen.findByRole('option', { name: 'dedicated' }))
    const taintValue = screen.getByLabelText('Taint value 1')
    await user.click(taintValue)
    await user.click(await screen.findByRole('option', { name: 'ml' }))
    expect(output().tolerations).toEqual([
      { key: 'dedicated', operator: 'Equal', value: 'ml', effect: 'NoSchedule' },
    ])

    await user.click(screen.getByRole('button', { name: 'Remove toleration dedicated' }))
    expect(output().tolerations).toBeUndefined()
    await expectNoA11yViolations(document.body)
  })

  it('accepts custom label and toleration values and clears selected values', async () => {
    mockApi()
    renderWithQuery(<Harness />)
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'Add node label' }))
    const key = screen.getByLabelText('Label key 1')
    await user.click(key)
    await user.type(key, 'custom.example.com/key{Enter}')
    const value = screen.getByLabelText('Label value 1')
    await user.click(value)
    await user.type(value, 'custom-value{Enter}')
    expect(output().nodeSelector).toEqual({ 'custom.example.com/key': 'custom-value' })

    // A selected row can be cleared with the clear control or removed.
    await user.click(screen.getByRole('button', { name: 'Clear label value 1' }))
    await waitFor(() => expect(output().nodeSelector).toEqual({ 'custom.example.com/key': '' }))
    await user.click(
      screen.getByRole('button', { name: 'Remove node label custom.example.com/key' }),
    )
    expect(output().nodeSelector).toBeUndefined()
  })

  it('falls back to free text when placement suggestions are forbidden', async () => {
    mockApi({ forbiddenPlacement: true })
    renderWithQuery(<Harness />)
    expect(
      await screen.findByText(/Cluster placement suggestions could not be loaded/),
    ).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Add node label' }))
    const key = screen.getByLabelText('Label key 1')
    await user.click(key)
    await user.type(key, 'manual.example.com/key{Enter}')
    expect(output().nodeSelector).toEqual({ 'manual.example.com/key': '' })
  })
})

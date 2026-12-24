// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import * as React from 'react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import type { Capacity, Quotas } from '@/api/types'
import { expectNoA11yViolations } from '@/test/a11y'
import { AcceleratorPicker, parseCount, quotaRemaining } from './AcceleratorPicker'

const capacity: Capacity = {
  resources: [
    {
      resource: 'nvidia.com/gpu',
      allocatable: 4,
      allocated: 1,
      free: 3,
      products: ['NVIDIA-A100'],
      taints: [{ key: 'nvidia.com/gpu', value: 'present', effect: 'NoSchedule' }],
      nodes: [{ name: 'gpu-1', allocatable: 4, allocated: 1, free: 3, product: 'NVIDIA-A100' }],
    },
  ],
  dra: { groupVersion: 'resource.k8s.io/v1', deviceClasses: [{ name: 'gpu.example.com' }] },
}

const quotas: Quotas = {
  namespace: 'ml',
  quotas: [
    {
      name: 'team-quota',
      hard: { 'requests.nvidia.com/gpu': '4' },
      used: { 'requests.nvidia.com/gpu': '1' },
    },
  ],
  limitRanges: [],
}

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

function mockApi() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (url.includes('/api/v1/cluster/capacity') || url.includes('/cluster/capacity')) {
      return new Response(JSON.stringify(capacity), { status: 200 })
    }
    if (url.includes('/quotas')) {
      return new Response(JSON.stringify(quotas), { status: 200 })
    }
    return new Response(JSON.stringify({ kind: 'Status', message: 'not found', code: 404 }), {
      status: 404,
    })
  })
}

function Harness({ namespace = 'ml' }: { namespace?: string }) {
  const [value, setValue] = useState<Record<string, unknown>>({ limits: { cpu: '2' } })
  return (
    <div>
      <AcceleratorPicker namespace={namespace} value={value} onChange={setValue} />
      <output data-testid="value">{JSON.stringify(value)}</output>
    </div>
  )
}

describe('quotaRemaining', () => {
  it('finds the smallest remaining allowance for a resource', () => {
    expect(quotaRemaining(quotas, 'nvidia.com/gpu')).toBe(3)
    expect(quotaRemaining(quotas, 'amd.com/gpu')).toBeUndefined()
    expect(parseCount('12')).toBe(12)
    expect(parseCount('1.5')).toBeUndefined()
    expect(parseCount('4Gi')).toBeUndefined()
  })
})

describe('AcceleratorPicker', () => {
  it('shows accelerator capacity and writes limits and requests', async () => {
    mockApi()
    renderWithQuery(<Harness />)

    expect(await screen.findByText('nvidia.com/gpu')).toBeInTheDocument()
    expect(screen.getByText('NVIDIA-A100')).toBeInTheDocument()
    expect(screen.getByText(/DRA device classes available: gpu\.example\.com/)).toBeInTheDocument()
    expect(
      screen.getByText(/carry taints \(nvidia\.com\/gpu=present:NoSchedule\)/),
    ).toBeInTheDocument()

    const count = screen.getByLabelText('nvidia.com/gpu count')
    fireEvent.change(count, { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set in resources' }))

    await waitFor(() => {
      const value = JSON.parse(screen.getByTestId('value').textContent ?? '{}') as {
        limits?: Record<string, string>
        requests?: Record<string, string>
      }
      expect(value.limits).toEqual({ cpu: '2', 'nvidia.com/gpu': '2' })
      expect(value.requests).toEqual({ 'nvidia.com/gpu': '2' })
    })

    await expectNoA11yViolations(document.body)
  })

  it('warns when the count exceeds free capacity or the namespace quota', async () => {
    mockApi()
    renderWithQuery(<Harness />)
    await screen.findByText('nvidia.com/gpu')

    fireEvent.change(screen.getByLabelText('nvidia.com/gpu count'), { target: { value: '5' } })

    expect(await screen.findByText(/Only 3 of nvidia\.com\/gpu are free/)).toBeInTheDocument()
    expect(screen.getByText(/allows at most 3 more nvidia\.com\/gpu/)).toBeInTheDocument()
  })
  it('removes an accelerator from the resource requirements', async () => {
    mockApi()
    renderWithQuery(<Harness />)
    await screen.findByText('nvidia.com/gpu')
    fireEvent.change(screen.getByLabelText('nvidia.com/gpu count'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set in resources' }))
    await screen.findByRole('button', { name: 'Remove accelerator nvidia.com/gpu' })
    fireEvent.click(screen.getByRole('button', { name: 'Remove accelerator nvidia.com/gpu' }))
    await waitFor(() => {
      const value = JSON.parse(screen.getByTestId('value').textContent ?? '{}') as {
        limits?: Record<string, string>
        requests?: Record<string, string>
      }
      expect(value.limits).toEqual({ cpu: '2' })
      expect(value.requests).toBeUndefined()
    })
  })
})

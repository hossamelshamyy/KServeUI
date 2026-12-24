// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import type { KubeResource } from '@/api/types'
import { expectNoA11yViolations } from '@/test/a11y'
import { ResourceTable } from './ResourceTable'

const rows: KubeResource[] = [
  {
    metadata: {
      name: 'beta',
      namespace: 'ml',
      creationTimestamp: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
    },
    spec: { predictor: { model: { modelFormat: { name: 'sklearn' } } } },
    status: { conditions: [{ type: 'Ready', status: 'True' }] },
  },
  {
    metadata: {
      name: 'alpha',
      namespace: 'default',
      creationTimestamp: new Date(Date.now() - 30 * 1000).toISOString(),
    },
    spec: { predictor: { model: { modelFormat: { name: 'xgboost' } } } },
    status: { conditions: [{ type: 'Ready', status: 'False', reason: 'PredictorNotReady' }] },
  },
]

function renderName(row: KubeResource) {
  return <span>{row.metadata?.name}</span>
}

function renderedNames(): string[] {
  const table = screen.getByRole('table', { name: 'InferenceService resources' })
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[0].textContent ?? '')
}

describe('ResourceTable', () => {
  it('renders names, namespace, status, details and age', () => {
    render(
      <ResourceTable
        rows={rows}
        kind="InferenceService"
        showNamespace
        renderName={renderName}
        emptyMessage="Nothing here"
      />,
    )

    for (const header of ['Name', 'Namespace', 'Status', 'Details', 'Age']) {
      expect(screen.getByRole('columnheader', { name: header })).toBeInTheDocument()
    }
    expect(screen.getByText('beta')).toBeInTheDocument()
    expect(screen.getByText('ml')).toBeInTheDocument()
    expect(screen.getByText('Ready')).toBeInTheDocument()
    expect(screen.getByText('Not ready')).toBeInTheDocument()
    expect(screen.getByText('sklearn')).toBeInTheDocument()
    expect(screen.getByText('2h')).toBeInTheDocument()
  })

  it('sorts rows when a column header is clicked', async () => {
    const user = userEvent.setup()
    render(
      <ResourceTable
        rows={rows}
        kind="InferenceService"
        showNamespace={false}
        renderName={renderName}
        emptyMessage="Nothing here"
      />,
    )

    expect(screen.queryByRole('columnheader', { name: 'Namespace' })).not.toBeInTheDocument()
    expect(renderedNames()).toEqual(['beta', 'alpha'])

    await user.click(screen.getByRole('button', { name: 'Name' }))
    expect(renderedNames()).toEqual(['alpha', 'beta'])

    await user.click(screen.getByRole('button', { name: 'Name' }))
    expect(renderedNames()).toEqual(['beta', 'alpha'])
  })

  it('shows the empty message when there are no rows', () => {
    render(
      <ResourceTable
        rows={[]}
        kind="InferenceService"
        showNamespace={false}
        renderName={renderName}
        emptyMessage="No InferenceService resources found."
      />,
    )
    expect(screen.getByText('No InferenceService resources found.')).toBeInTheDocument()
  })

  it('has no accessibility violations', async () => {
    const { container } = render(
      <ResourceTable
        rows={rows}
        kind="InferenceService"
        showNamespace
        renderName={renderName}
        emptyMessage="Nothing here"
      />,
    )
    await expectNoA11yViolations(container)
  })
})

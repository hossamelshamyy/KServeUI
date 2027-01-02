// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { DonutChart, HorizontalBarList } from './Charts'

describe('chart primitives', () => {
  it('shows an accessible legend and total for a donut chart', () => {
    render(
      <DonutChart
        title="Pod phases"
        data={[
          { name: 'Running', value: 3, color: '#16a34a' },
          { name: 'Pending', value: 1, color: '#f59e0b' },
        ]}
        valueFormatter={(value) => `${value} pods`}
      />,
    )
    const figure = screen.getByRole('figure', { name: 'Pod phases' })
    expect(figure).toBeInTheDocument()
    expect(screen.getByText('Running')).toBeInTheDocument()
    expect(screen.getByText('3 pods')).toBeInTheDocument()
    expect(screen.getByText('4 pods')).toBeInTheDocument()
  })

  it('renders an empty state and a bar list with progress semantics', () => {
    const { unmount } = render(
      <DonutChart title="Empty chart" data={[]} emptyMessage="Nothing to see" />,
    )
    expect(screen.getByText('Nothing to see')).toBeInTheDocument()
    unmount()

    render(
      <HorizontalBarList
        title="Quota pressure"
        data={[
          { name: 'team-a/cpu', value: 90, max: 100, detail: '90 of 100' },
          { name: 'team-b/cpu', value: 0 },
        ]}
      />,
    )
    const bar = screen.getByRole('progressbar', { name: 'team-a/cpu' })
    expect(bar).toHaveAttribute('aria-valuenow', '90')
    expect(bar).toHaveAttribute('aria-valuemax', '100')
    expect(screen.queryByRole('progressbar', { name: 'team-b/cpu' })).not.toBeInTheDocument()
  })
})

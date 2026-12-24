// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { Label } from '@/design-system/ui/input'
import { expectNoA11yViolations } from '@/test/a11y'
import { Combobox } from './combobox'

const options = [
  { value: 'apple', label: 'Apple', detail: 'red' },
  { value: 'banana', label: 'Banana', detail: 'yellow' },
  { value: 'cherry', label: 'Cherry', detail: 'dark red' },
]

function Harness({
  initial = '',
  commitOnChange = true,
  loading = false,
  emptyOptions = false,
  onSearchChange,
}: {
  initial?: string
  commitOnChange?: boolean
  loading?: boolean
  emptyOptions?: boolean
  onSearchChange?: (search: string) => void
}) {
  const [value, setValue] = useState(initial)
  const [changes, setChanges] = useState<string[]>([])
  return (
    <div>
      <Label htmlFor="fruit">Fruit</Label>
      <Combobox
        id="fruit"
        value={value}
        options={emptyOptions ? [] : options}
        commitOnChange={commitOnChange}
        clearLabel="Fruit"
        loading={loading}
        onSearchChange={onSearchChange}
        onChange={(next) => {
          const resolved = next ?? ''
          setChanges((previous) => [...previous, resolved])
          setValue(resolved)
        }}
      />
      <output data-testid="value">{value}</output>
      <output data-testid="changes">{JSON.stringify(changes)}</output>
    </div>
  )
}

describe('Combobox', () => {
  it('opens, filters options as the user types and selects with a click', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const input = screen.getByRole('combobox', { name: 'Fruit' })
    expect(input).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('option')).not.toBeInTheDocument()

    await user.click(input)
    expect(input).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Applered',
      'Bananayellow',
      'Cherrydark red',
    ])

    await user.type(input, 'ban')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.getByRole('option', { name: /Banana/ })).toBeInTheDocument()

    await user.click(screen.getByRole('option', { name: /Banana/ }))
    expect(screen.getByTestId('value')).toHaveTextContent('banana')
    expect(input).toHaveValue('Banana')
    expect(input).toHaveAttribute('aria-expanded', 'false')
  })

  it('supports arrow keys and Enter, and reports the filtered detail', async () => {
    const user = userEvent.setup()
    render(<Harness commitOnChange={false} />)
    const input = screen.getByRole('combobox', { name: 'Fruit' })
    await user.click(input)

    await user.keyboard('{ArrowDown}')
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('value')).toHaveTextContent('banana')
    expect(screen.getByTestId('changes')).toHaveTextContent('["banana"]')

    await user.click(input)
    await user.clear(input)
    await user.type(input, 'red')
    expect(
      screen.getAllByRole('option').map((option) => option.getAttribute('data-value')),
    ).toEqual(['apple', 'cherry'])
  })

  it('accepts a typed value that is not in the list on Enter', async () => {
    const user = userEvent.setup()
    render(<Harness commitOnChange={false} />)
    const input = screen.getByRole('combobox', { name: 'Fruit' })
    await user.click(input)
    await user.type(input, 'mango')
    expect(screen.getByText('No results found.')).toBeInTheDocument()
    expect(screen.getByTestId('value')).toHaveTextContent('')

    await user.keyboard('{Enter}')
    expect(screen.getByTestId('value')).toHaveTextContent('mango')
    expect(input).toHaveValue('mango')
    expect(input).toHaveAttribute('aria-expanded', 'false')
  })

  it('commits typed text on blur and reverts on Escape', async () => {
    const user = userEvent.setup()
    render(
      <>
        <Harness commitOnChange={false} />
        <button type="button">Next</button>
      </>,
    )
    const input = screen.getByRole('combobox', { name: 'Fruit' })

    await user.click(input)
    await user.type(input, 'custom')
    await user.keyboard('{Escape}')
    expect(input).toHaveValue('')
    expect(input).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByTestId('value')).toHaveTextContent('')

    await user.type(input, 'custom')
    await user.tab()
    expect(screen.getByTestId('value')).toHaveTextContent('custom')
  })

  it('shows loading and empty states and reports search text', async () => {
    const user = userEvent.setup()
    const onSearchChange = vi.fn()
    const { rerender } = render(<Harness loading emptyOptions onSearchChange={onSearchChange} />)
    const input = screen.getByRole('combobox', { name: 'Fruit' })
    await user.click(input)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(onSearchChange).toHaveBeenLastCalledWith('')

    rerender(<Harness loading={false} emptyOptions onSearchChange={onSearchChange} />)
    expect(screen.getByText('No results found.')).toBeInTheDocument()
    await user.type(input, 'x')
    expect(onSearchChange).toHaveBeenLastCalledWith('x')
  })

  it('has no accessibility violations while open', async () => {
    const user = userEvent.setup()
    const { container } = render(<Harness />)
    await user.click(screen.getByRole('combobox', { name: 'Fruit' }))
    await expectNoA11yViolations(container)
  })
  it('clears the selected value with the clear button and keyboard', async () => {
    const user = userEvent.setup()
    render(<Harness initial="banana" commitOnChange={false} />)
    const input = screen.getByRole('combobox', { name: 'Fruit' })
    expect(input).toHaveValue('Banana')
    await user.click(screen.getByRole('button', { name: 'Clear Fruit' }))
    expect(screen.getByTestId('value')).toHaveTextContent('')
    expect(input).toHaveValue('')
    expect(input).toHaveFocus()
    expect(screen.getByTestId('changes')).toHaveTextContent('[""]')

    await user.click(input)
    await user.click(screen.getByRole('option', { name: /^Apple/ }))
    expect(screen.getByTestId('value')).toHaveTextContent('apple')
    await user.clear(input)
    await user.keyboard('{Backspace}')
    expect(screen.getByTestId('value')).toHaveTextContent('')
    expect(input).toHaveValue('')
  })
})

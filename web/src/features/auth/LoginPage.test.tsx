// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { expectNoA11yViolations } from '@/test/a11y'
import { LoginForm } from './LoginPage'

describe('LoginForm', () => {
  it('requires a token before submitting', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<LoginForm onSubmit={onSubmit} />)

    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enter a Kubernetes token to continue.',
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('submits the trimmed token', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<LoginForm onSubmit={onSubmit} />)

    await user.type(screen.getByLabelText('Kubernetes token'), '  abc.def  ')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(onSubmit).toHaveBeenCalledWith('abc.def', true)
  })

  it('lets the user turn off keeping the token on this device', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<LoginForm onSubmit={onSubmit} />)

    const remember = screen.getByLabelText('Keep me signed in on this device')
    expect(remember).toBeChecked()
    expect(screen.getByText(/shared with new tabs/)).toBeInTheDocument()

    await user.type(screen.getByLabelText('Kubernetes token'), 'abc.def')
    await user.click(remember)
    expect(remember).not.toBeChecked()
    expect(screen.getByText(/kept in this tab only/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(onSubmit).toHaveBeenCalledWith('abc.def', false)
  })

  it('shows an authentication error from the caller', () => {
    render(<LoginForm onSubmit={vi.fn()} error="Unauthorized" />)
    expect(screen.getByRole('alert')).toHaveTextContent('Unauthorized')
  })

  it('has no accessibility violations', async () => {
    const { container } = render(
      <LoginForm
        onSubmit={vi.fn()}
        config={{
          uiVersion: '0.21.0',
          kserveVersion: 'v0.21.0',
          prometheusConfigured: false,
          playgroundTargetConfigured: false,
        }}
      />,
    )
    await expectNoA11yViolations(container)
  })
})

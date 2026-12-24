// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { cva, type VariantProps } from 'class-variance-authority'
import type * as React from 'react'

import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-badge border px-2 py-0.5 text-xs font-semibold tracking-wide uppercase',
  {
    variants: {
      variant: {
        default: 'border-primary-lighter bg-primary/10 text-primary',
        secondary: 'border-border bg-neutral-light text-neutral-dark',
        success: 'border-success/30 bg-success/10 text-success',
        warning: 'border-warning/40 bg-warning/10 text-warning',
        danger: 'border-danger/30 bg-danger/10 text-danger',
        outline: 'border-border text-foreground',
      },
    },
    defaultVariants: { variant: 'default' },
  },
)

export interface BadgeProps
  extends React.ComponentProps<'span'>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}

export { badgeVariants }

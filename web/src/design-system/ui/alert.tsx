// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { cva, type VariantProps } from 'class-variance-authority'
import type * as React from 'react'

import { cn } from '@/lib/utils'

const alertVariants = cva('flex items-start gap-3 rounded-card border p-4 text-sm', {
  variants: {
    variant: {
      info: 'border-primary-lighter bg-primary/5 text-foreground',
      success: 'border-success/30 bg-success/10 text-foreground',
      warning: 'border-warning/40 bg-warning/10 text-foreground',
      danger: 'border-danger/30 bg-danger/10 text-foreground',
    },
  },
  defaultVariants: { variant: 'info' },
})

export interface AlertProps
  extends React.ComponentProps<'div'>, VariantProps<typeof alertVariants> {}

export function Alert({ className, variant, ...props }: AlertProps) {
  return <div role="alert" className={cn(alertVariants({ variant }), className)} {...props} />
}

export function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div className={cn('animate-pulse rounded-control bg-neutral-mid', className)} {...props} />
  )
}

export function Separator({ className, ...props }: React.ComponentProps<'hr'>) {
  return <hr className={cn('border-border', className)} {...props} />
}

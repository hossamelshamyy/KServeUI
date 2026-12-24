// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { cn } from '@/lib/utils'

interface BrandMarkProps {
  className?: string
}

/**
 * The only component that references the brand files in public/brand.
 * Replacing the logo files replaces the mark everywhere.
 */
export function BrandMark({ className }: BrandMarkProps) {
  return (
    <>
      <img
        src="/brand/logo.svg"
        alt="KServe UI logo"
        className={cn('h-8 w-auto dark:hidden', className)}
      />
      <img
        src="/brand/logo-dark.svg"
        alt=""
        aria-hidden="true"
        className={cn('hidden h-8 w-auto dark:block', className)}
      />
    </>
  )
}

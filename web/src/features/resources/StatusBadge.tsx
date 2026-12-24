// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import type { KubeResource } from '@/api/types'
import { Badge, type BadgeProps } from '@/design-system/ui/badge'
import { resourceStatus, type ResourceStatusLevel } from '@/lib/resource'

const variantByLevel: Record<ResourceStatusLevel, NonNullable<BadgeProps['variant']>> = {
  ready: 'success',
  'not-ready': 'danger',
  unknown: 'secondary',
}

/** The Ready condition of a KServe resource as a coloured badge. */
export function StatusBadge({
  resource,
  className,
}: {
  resource: KubeResource
  className?: string
}) {
  const status = resourceStatus(resource)
  return (
    <Badge variant={variantByLevel[status.level]} className={className}>
      {status.label}
    </Badge>
  )
}

const checkVariant: Record<string, NonNullable<BadgeProps['variant']>> = {
  ok: 'success',
  warning: 'warning',
  error: 'danger',
  info: 'secondary',
}

export function CheckStatusBadge({ status }: { status: string }) {
  return <Badge variant={checkVariant[status] ?? 'secondary'}>{status}</Badge>
}

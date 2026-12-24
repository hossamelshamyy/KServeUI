// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { useEvents } from '@/api/hooks'
import type { KubeResource } from '@/api/types'
import { Alert, Skeleton } from '@/design-system/ui/alert'
import { Badge } from '@/design-system/ui/badge'
import { Card, CardContent } from '@/design-system/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/design-system/ui/table'
import { QueryError } from '@/features/common/QueryError'
import { immutableSelectorRemediation, isImmutableSelectorError } from '@/lib/kubeErrors'
import { cn } from '@/lib/utils'

interface EventsTableProps {
  namespace: string
  name: string
  kind: string
}

interface EventFields {
  type: string
  reason: string
  message: string
  source: string
  lastSeen: string
  timestamp: string
}

function eventFields(event: KubeResource): EventFields {
  const record = event as KubeResource & {
    lastTimestamp?: string
    eventTime?: string
    source?: { component?: string; host?: string }
    count?: number
  }
  const timestamp =
    record.lastTimestamp ?? record.eventTime ?? record.metadata?.creationTimestamp ?? ''
  return {
    type: typeof record.type === 'string' ? record.type : 'Normal',
    reason: typeof record.reason === 'string' ? record.reason : '',
    message: typeof record.message === 'string' ? record.message : '',
    source: record.source?.component ?? record.source?.host ?? '',
    lastSeen: timestamp,
    timestamp,
  }
}

/** Lists events involving one object, newest first. */
export function EventsTable({ namespace, name, kind }: EventsTableProps) {
  const query = useEvents(namespace, name, kind, { enabled: namespace !== '' })

  if (namespace === '') {
    return <Alert variant="info">Events are only available for namespaced resources.</Alert>
  }
  if (query.isPending) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-3 p-5" aria-busy="true">
          {Array.from({ length: 3 }, (_, index) => (
            <Skeleton key={index} className="h-6 w-full" />
          ))}
        </CardContent>
      </Card>
    )
  }
  if (query.isError) {
    return <QueryError error={query.error} subject="events" onRetry={() => void query.refetch()} />
  }

  const events = (query.data?.items ?? [])
    .map((event) => ({ event, fields: eventFields(event) }))
    .sort((a, b) => (Date.parse(b.fields.lastSeen) || 0) - (Date.parse(a.fields.lastSeen) || 0))

  if (events.length === 0) {
    return (
      <Card>
        <CardContent className="p-8 text-center text-sm text-neutral-dark">
          No events found for this object.
        </CardContent>
      </Card>
    )
  }

  const immutableEvent = events.find(({ fields }) => isImmutableSelectorError(fields.message))
  const immutableRemediation = immutableEvent
    ? immutableSelectorRemediation(immutableEvent.fields.message)
    : null
  return (
    <div className="flex flex-col gap-4">
      {immutableRemediation && (
        <Alert variant="warning">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="font-semibold">Controller-owned workload selector cannot be updated</p>
            <p>{immutableRemediation}</p>
            <p className="break-words text-xs text-neutral-dark">
              {immutableEvent?.fields.message}
            </p>
          </div>
        </Alert>
      )}
      <Card>
        <CardContent className="p-0">
          <Table aria-label="Events">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Last seen</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Message</TableHead>
                <TableHead>Source</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.map(({ event, fields }, index) => (
                <TableRow key={`${event.metadata?.name ?? 'event'}-${index}`}>
                  <TableCell
                    className="align-top whitespace-nowrap text-neutral-dark"
                    title={fields.timestamp}
                  >
                    {fields.lastSeen ? new Date(fields.lastSeen).toLocaleString() : '—'}
                  </TableCell>
                  <TableCell className="align-top">
                    <Badge variant={fields.type === 'Warning' ? 'danger' : 'secondary'}>
                      {fields.type}
                    </Badge>
                  </TableCell>
                  <TableCell className="align-top font-semibold">{fields.reason}</TableCell>
                  <TableCell className="max-w-[32rem] align-top break-words">
                    {fields.message}
                  </TableCell>
                  <TableCell className={cn('align-top text-neutral-dark')}>
                    {fields.source || '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}

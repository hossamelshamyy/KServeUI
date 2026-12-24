// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'

import type { KubeResource } from '@/api/types'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/design-system/ui/table'
import {
  resourceAge,
  resourceName,
  resourceNamespace,
  resourceStatus,
  resourceSummary,
} from '@/lib/resource'
import { StatusBadge } from './StatusBadge'

interface ResourceTableProps {
  rows: KubeResource[]
  kind: string
  showNamespace: boolean
  /** Renders the name cell (for example a router link). */
  renderName: (row: KubeResource) => ReactNode
  emptyMessage: string
}

/**
 * A presentational resource table: Name, optional Namespace, Status, a
 * kind-specific Details column and Age. Clicking a column header sorts.
 */
export function ResourceTable({
  rows,
  kind,
  showNamespace,
  renderName,
  emptyMessage,
}: ResourceTableProps) {
  const [sorting, setSorting] = useState<SortingState>([])

  const columns = useMemo<ColumnDef<KubeResource>[]>(() => {
    const cols: ColumnDef<KubeResource>[] = [
      {
        id: 'name',
        header: 'Name',
        accessorFn: (row) => resourceName(row),
        cell: ({ row }) => renderName(row.original),
      },
    ]
    if (showNamespace) {
      cols.push({
        id: 'namespace',
        header: 'Namespace',
        accessorFn: (row) => resourceNamespace(row),
        cell: ({ row }) => (
          <span className="text-neutral-dark">{resourceNamespace(row.original)}</span>
        ),
      })
    }
    cols.push(
      {
        id: 'status',
        header: 'Status',
        accessorFn: (row) => resourceStatus(row).label,
        cell: ({ row }) => <StatusBadge resource={row.original} />,
      },
      {
        id: 'details',
        header: 'Details',
        accessorFn: (row) => resourceSummary(kind, row),
        cell: ({ row }) => {
          const summary = resourceSummary(kind, row.original)
          return (
            <span className="block max-w-[28rem] truncate text-neutral-dark" title={summary}>
              {summary}
            </span>
          )
        },
      },
      {
        id: 'age',
        header: 'Age',
        accessorFn: (row) => row.metadata?.creationTimestamp ?? '',
        cell: ({ row }) => <span className="text-neutral-dark">{resourceAge(row.original)}</span>,
      },
    )
    return cols
  }, [kind, showNamespace, renderName])

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  return (
    <Table aria-label={`${kind} resources`}>
      <TableHeader>
        {table.getHeaderGroups().map((headerGroup) => (
          <TableRow key={headerGroup.id} className="hover:bg-transparent">
            {headerGroup.headers.map((header) => {
              const sortDirection = header.column.getIsSorted()
              const ariaSort =
                sortDirection === 'asc'
                  ? 'ascending'
                  : sortDirection === 'desc'
                    ? 'descending'
                    : 'none'
              return (
                <TableHead key={header.id} aria-sort={ariaSort}>
                  <button
                    type="button"
                    onClick={header.column.getToggleSortingHandler()}
                    className="inline-flex items-center gap-1 rounded-control text-xs font-semibold tracking-wide text-neutral-dark uppercase hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    {flexRender(header.column.columnDef.header, header.getContext())}
                    {sortDirection === 'asc' ? (
                      <ArrowUp className="size-3" aria-hidden="true" />
                    ) : sortDirection === 'desc' ? (
                      <ArrowDown className="size-3" aria-hidden="true" />
                    ) : (
                      <ArrowUpDown className="size-3 opacity-60" aria-hidden="true" />
                    )}
                  </button>
                </TableHead>
              )
            })}
          </TableRow>
        ))}
      </TableHeader>
      <TableBody>
        {table.getRowModel().rows.length === 0 ? (
          <TableRow>
            <TableCell colSpan={columns.length} className="py-10 text-center text-neutral-dark">
              {emptyMessage}
            </TableCell>
          </TableRow>
        ) : (
          table.getRowModel().rows.map((row) => (
            <TableRow key={row.id}>
              {row.getVisibleCells().map((cell) => (
                <TableCell key={cell.id}>
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </TableCell>
              ))}
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  )
}

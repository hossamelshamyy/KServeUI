// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { Link } from '@tanstack/react-router'
import { RefreshCw, Search } from 'lucide-react'
import { useMemo, useState } from 'react'

import { useCRDs } from '@/api/hooks'
import { Alert, Skeleton } from '@/design-system/ui/alert'
import { Badge } from '@/design-system/ui/badge'
import { Button } from '@/design-system/ui/button'
import { Card, CardContent } from '@/design-system/ui/card'
import { Input, Label, Select } from '@/design-system/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/design-system/ui/table'
import { QueryError } from '@/features/common/QueryError'

export function AllCRDsPage() {
  const query = useCRDs()
  const [search, setSearch] = useState('')
  const [group, setGroup] = useState('')
  const [scope, setScope] = useState('')

  const crds = useMemo(() => query.data?.crds ?? [], [query.data])
  const groups = useMemo(
    () => Array.from(new Set(crds.map((item) => item.group))).sort((a, b) => a.localeCompare(b)),
    [crds],
  )
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return crds.filter((item) => {
      if (group && item.group !== group) {
        return false
      }
      if (scope && item.scope !== scope) {
        return false
      }
      if (!needle) {
        return true
      }
      return (
        item.kind.toLowerCase().includes(needle) ||
        item.group.toLowerCase().includes(needle) ||
        item.plural.toLowerCase().includes(needle) ||
        (item.shortNames ?? []).some((name) => name.toLowerCase().includes(needle))
      )
    })
  }, [crds, group, scope, search])

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">All CRDs</h1>
            {query.isSuccess && <Badge variant="secondary">{crds.length} installed</Badge>}
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshCw
              aria-hidden="true"
              className={query.isFetching ? 'animate-spin' : undefined}
            />
            Refresh
          </Button>
        </div>
        <p className="max-w-3xl text-sm text-neutral-dark">
          Every CustomResourceDefinition installed in this cluster. Curated KServe and KServe-family
          resources have schema-driven forms; other CRDs can be viewed and edited as YAML.
        </p>
      </header>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-56 flex-1 flex-col gap-1">
          <Label htmlFor="crd-search" className="text-xs text-neutral-dark">
            Search
          </Label>
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-neutral-dark"
            />
            <Input
              id="crd-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Kind, group, plural or short name"
              className="h-8 pl-8 text-xs"
              spellCheck={false}
            />
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="crd-group" className="text-xs text-neutral-dark">
            API group
          </Label>
          <Select
            id="crd-group"
            value={group}
            onChange={(event) => setGroup(event.target.value)}
            className="h-8 w-64 text-xs"
          >
            <option value="">All API groups</option>
            {groups.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="crd-scope" className="text-xs text-neutral-dark">
            Scope
          </Label>
          <Select
            id="crd-scope"
            value={scope}
            onChange={(event) => setScope(event.target.value)}
            className="h-8 w-40 text-xs"
          >
            <option value="">All scopes</option>
            <option value="Namespaced">Namespaced</option>
            <option value="Cluster">Cluster</option>
          </Select>
        </div>
        {(search || group || scope) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch('')
              setGroup('')
              setScope('')
            }}
          >
            Clear filters
          </Button>
        )}
      </div>

      {query.isPending && (
        <Card>
          <CardContent
            className="flex flex-col gap-3 p-5"
            aria-busy="true"
            aria-label="Loading CRDs"
          >
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="h-7 w-full" />
            ))}
          </CardContent>
        </Card>
      )}
      {query.isError && (
        <QueryError
          error={query.error}
          subject="CustomResourceDefinitions"
          onRetry={() => void query.refetch()}
        />
      )}
      {query.isSuccess && query.data.crds.length === 0 && (
        <Alert variant="info">
          No CustomResourceDefinitions were found. Create or install a CRD, or check that your user
          may list customresourcedefinitions.apiextensions.k8s.io.
        </Alert>
      )}
      {query.isSuccess && query.data.crds.length > 0 && (
        <>
          <p className="text-sm text-neutral-dark" aria-live="polite">
            Showing {filtered.length} of {crds.length} CRDs
          </p>
          <Card>
            <CardContent className="p-0">
              {filtered.length === 0 ? (
                <p className="p-6 text-center text-sm text-neutral-dark">
                  No CRDs match the current filters.
                </p>
              ) : (
                <Table aria-label="Installed CustomResourceDefinitions">
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Kind</TableHead>
                      <TableHead>API group</TableHead>
                      <TableHead>Resource</TableHead>
                      <TableHead>Versions</TableHead>
                      <TableHead>Scope</TableHead>
                      <TableHead>Short names</TableHead>
                      <TableHead className="text-right">Open</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((item) => (
                      <TableRow key={`${item.group}/${item.plural}`}>
                        <TableCell className="font-semibold">{item.kind}</TableCell>
                        <TableCell className="font-mono text-xs text-neutral-dark">
                          {item.group}
                        </TableCell>
                        <TableCell className="font-mono text-xs">{item.plural}</TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            {item.versions.map((version) => (
                              <Badge
                                key={version}
                                variant={
                                  version === item.preferredVersion ? 'secondary' : 'outline'
                                }
                              >
                                {version}
                                {version === item.storageVersion ? ' · storage' : ''}
                              </Badge>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell className="text-neutral-dark">{item.scope}</TableCell>
                        <TableCell className="font-mono text-xs text-neutral-dark">
                          {(item.shortNames ?? []).join(', ') || '—'}
                        </TableCell>
                        <TableCell className="text-right">
                          <Link
                            to="/k/$group/$version/$resource"
                            params={{
                              group: item.group,
                              version: item.preferredVersion,
                              resource: item.plural,
                            }}
                            className="text-sm font-semibold text-primary hover:underline"
                          >
                            Open
                          </Link>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}

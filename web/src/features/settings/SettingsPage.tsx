// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { RefreshCw } from 'lucide-react'

import { getTokenStorage } from '@/api/session'
import { useClusterChecks, useUiConfig, useVersion } from '@/api/hooks'
import { Alert, Skeleton } from '@/design-system/ui/alert'
import { Badge } from '@/design-system/ui/badge'
import { Button } from '@/design-system/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/design-system/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/design-system/ui/table'
import { useAuth } from '@/features/auth/AuthContext'
import { QueryError } from '@/features/common/QueryError'
import { CheckStatusBadge } from '@/features/resources/StatusBadge'
import { kserveMinorMatches } from '@/lib/version'

export function SettingsPage() {
  const auth = useAuth()
  const { data: config } = useUiConfig()
  const versionQuery = useVersion()
  const checksQuery = useClusterChecks()
  const version = versionQuery.data
  const tokenStorage = getTokenStorage()
  const match = version
    ? kserveMinorMatches(version.clusterKserveVersion, version.kserveVersion)
    : false

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <p className="text-sm text-neutral-dark">
          Versions, account and the state of KServe in this cluster.
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Versions</CardTitle>
            <CardDescription>Compatibility between this UI and the cluster.</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            {versionQuery.isPending && (
              <div className="flex flex-col gap-2" aria-busy="true">
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-5 w-3/4" />
              </div>
            )}
            {versionQuery.isError && (
              <QueryError
                error={versionQuery.error}
                subject="version information"
                onRetry={() => void versionQuery.refetch()}
              />
            )}
            {version && (
              <dl className="grid grid-cols-[minmax(9rem,auto)_1fr] gap-x-4 gap-y-2.5 text-sm">
                <dt className="text-neutral-dark">KServe UI</dt>
                <dd className="font-semibold">{version.uiVersion}</dd>
                <dt className="text-neutral-dark">Targeted KServe</dt>
                <dd className="font-semibold">{version.kserveVersion}</dd>
                <dt className="text-neutral-dark">Cluster KServe</dt>
                <dd>
                  {version.clusterKserveVersion ? (
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{version.clusterKserveVersion}</span>
                      <Badge variant={match ? 'success' : 'warning'}>
                        {match ? 'Compatible' : 'Mismatch'}
                      </Badge>
                    </span>
                  ) : (
                    <span className="text-neutral-dark">Not detected</span>
                  )}
                </dd>
                <dt className="text-neutral-dark">Kubernetes</dt>
                <dd>{version.kubernetesVersion || 'Unknown'}</dd>
                <dt className="text-neutral-dark">Deployment mode</dt>
                <dd>{version.deploymentMode || 'Unknown'}</dd>
              </dl>
            )}
            {version && !match && (
              <Alert variant="warning" className="mt-4">
                This UI targets KServe {version.kserveVersion}. The cluster reports{' '}
                {version.clusterKserveVersion ?? 'no version'}. Resource fields and actions may
                differ.
              </Alert>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Session</CardTitle>
            <CardDescription>How this browser is connected.</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <dl className="grid grid-cols-[minmax(9rem,auto)_1fr] gap-x-4 gap-y-2.5 text-sm">
              <dt className="text-neutral-dark">Signed in as</dt>
              <dd className="font-semibold break-all">{auth.username}</dd>
              <dt className="text-neutral-dark">Groups</dt>
              <dd className="break-all">{auth.groups.length > 0 ? auth.groups.join(', ') : '—'}</dd>
              <dt className="text-neutral-dark">Permissions for</dt>
              <dd>namespace {auth.rulesNamespace}</dd>
              <dt className="text-neutral-dark">Prometheus</dt>
              <dd>{config?.prometheusConfigured ? 'Configured' : 'Not configured'}</dd>
              <dt className="text-neutral-dark">Playground target</dt>
              <dd>{config?.playgroundTargetConfigured ? 'Configured' : 'Uses the service URL'}</dd>
              <dt className="text-neutral-dark">Token storage</dt>
              <dd>
                {tokenStorage === 'device'
                  ? 'This browser (shared across tabs)'
                  : tokenStorage === 'session'
                    ? 'This tab only'
                    : '—'}
              </dd>
            </dl>
            <p className="mt-4 text-xs text-neutral-dark">
              The token is kept in browser storage, sent only to the same-origin backend and cleared
              when you sign out. Tokens can expire; if the cluster rejects a saved token you will be
              asked to sign in again.
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <CardTitle>Cluster checks</CardTitle>
            <CardDescription>
              KServe and the dependencies it can use in this cluster.
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void checksQuery.refetch()}
            disabled={checksQuery.isFetching}
          >
            <RefreshCw
              aria-hidden="true"
              className={checksQuery.isFetching ? 'animate-spin' : undefined}
            />
            Refresh
          </Button>
        </CardHeader>
        <CardContent className="pt-0">
          {checksQuery.isPending && (
            <div className="flex flex-col gap-2" aria-busy="true">
              {Array.from({ length: 5 }, (_, index) => (
                <Skeleton key={index} className="h-6 w-full" />
              ))}
            </div>
          )}
          {checksQuery.isError && (
            <QueryError
              error={checksQuery.error}
              subject="cluster checks"
              onRetry={() => void checksQuery.refetch()}
            />
          )}
          {checksQuery.isSuccess && (
            <Table aria-label="Cluster checks">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Check</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {checksQuery.data.checks.map((check) => (
                  <TableRow key={check.id}>
                    <TableCell className="align-top font-semibold whitespace-nowrap">
                      {check.title}
                    </TableCell>
                    <TableCell className="align-top">
                      <CheckStatusBadge status={check.status} />
                    </TableCell>
                    <TableCell className="align-top text-neutral-dark">{check.message}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

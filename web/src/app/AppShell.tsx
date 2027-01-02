// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { LogOut, Menu, Settings, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'

import { useCatalog, useDiscovery, useNamespaces, useVersion } from '@/api/hooks'
import { BrandMark } from '@/design-system/BrandMark'
import { ThemeToggle } from '@/design-system/ThemeToggle'
import { Alert } from '@/design-system/ui/alert'
import { Button } from '@/design-system/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/design-system/ui/dropdown-menu'
import { Skeleton } from '@/design-system/ui/alert'
import { Combobox } from '@/design-system/ui/combobox'
import { useAuth } from '@/features/auth/AuthContext'
import { useNamespace } from '@/features/namespaces/NamespaceContext'
import { kserveMinorMatches } from '@/lib/version'
import { cn } from '@/lib/utils'
import { buildNavigation } from './navigation'

/** The authenticated frame: header, sidebar navigation and main content. */
export function AppShell({ children }: { children: ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const pathname = useRouterState({ select: (state) => state.location.pathname })

  useEffect(() => {
    setSidebarOpen(false)
  }, [pathname])

  return (
    <div className="min-h-screen bg-background font-sans text-foreground">
      <header className="sticky top-0 z-30 border-b border-border bg-card">
        <div className="flex h-14 items-center gap-3 px-4">
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            aria-label={sidebarOpen ? 'Close navigation' : 'Open navigation'}
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen((open) => !open)}
          >
            <Menu />
          </Button>
          <Link to="/" className="flex items-center gap-2 font-bold text-primary no-underline">
            <BrandMark className="h-7" />
            <span className="hidden sm:inline">KServe UI</span>
          </Link>
          <KserveBadge />
          <div className="ml-auto flex items-center gap-1.5">
            <NamespaceInput />
            <ThemeToggle />
            <UserMenu />
          </div>
        </div>
      </header>

      <div className="flex w-full">
        {sidebarOpen && (
          <button
            type="button"
            aria-label="Close navigation"
            className="fixed inset-0 z-30 bg-black/50 md:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}
        <aside
          className={cn(
            'fixed inset-y-0 left-0 z-40 w-64 overflow-y-auto border-r border-border bg-card pt-16 transition-transform md:sticky md:top-14 md:z-auto md:h-[calc(100vh-3.5rem)] md:translate-x-0 md:pt-0',
            sidebarOpen ? 'translate-x-0' : '-translate-x-full',
          )}
          aria-label="Resources"
        >
          <Sidebar />
        </aside>

        <main className="min-w-0 flex-1 px-4 py-6 md:px-6">
          <VersionBanner />
          {children}
        </main>
      </div>
    </div>
  )
}

function KserveBadge() {
  const { data: config } = useVersion()
  if (!config) {
    return null
  }
  const label = config.kserveVersion.startsWith('v')
    ? config.kserveVersion
    : `v${config.kserveVersion}`
  return (
    <span className="hidden rounded-badge border border-primary-lighter bg-primary/5 px-2 py-0.5 text-xs font-semibold text-primary sm:inline">
      KServe {label}
    </span>
  )
}

function NamespaceInput() {
  const { namespace, setNamespace } = useNamespace()
  const { data } = useNamespaces()
  const names = (data?.items ?? [])
    .map((item) => item.metadata?.name)
    .filter((name): name is string => typeof name === 'string' && name !== '')
    .map((name) => ({ value: name, label: name }))

  return (
    <div className="flex items-center">
      <label htmlFor="namespace-filter" className="sr-only">
        Namespace filter
      </label>
      <Combobox
        id="namespace-filter"
        value={namespace}
        options={names}
        onChange={(next) => setNamespace(next ?? '')}
        commitOnChange={false}
        clearLabel="namespace filter"
        placeholder="All namespaces"
        emptyMessage="No namespaces found; type a name."
        className="w-36 sm:w-44"
        inputClassName="h-8 text-xs"
      />
    </div>
  )
}

function displayUsername(username: string): string {
  const serviceAccount = /^system:serviceaccount:([^:]+):(.+)$/.exec(username)
  return serviceAccount ? serviceAccount[2] : username
}

function UserMenu() {
  const auth = useAuth()
  const navigate = useNavigate()
  const short = displayUsername(auth.username)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="max-w-40"
          aria-label={`Account menu for ${auth.username}`}
        >
          <span className="truncate">{short}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="max-w-64 truncate font-normal">
          Signed in as <span className="font-semibold text-foreground">{auth.username}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void navigate({ to: '/settings' })}>
          <Settings aria-hidden="true" className="size-4" />
          Settings
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => auth.logout()}>
          <LogOut aria-hidden="true" className="size-4" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Sidebar() {
  const { data: catalog, isPending: catalogPending, error: catalogError } = useCatalog()
  const { data: discovery, isPending: discoveryPending, error: discoveryError } = useDiscovery()
  const navigation = useMemo(() => buildNavigation(catalog, discovery), [catalog, discovery])

  if (catalogPending || discoveryPending) {
    return (
      <div className="flex flex-col gap-2 p-4" aria-busy="true" aria-label="Loading navigation">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="h-6 w-full" />
        ))}
      </div>
    )
  }

  const error = catalogError ?? discoveryError
  if (error) {
    return (
      <div className="p-4 text-sm text-neutral-dark">
        Navigation could not be loaded. {error instanceof Error ? error.message : ''}
      </div>
    )
  }

  const navLinkClass =
    'block rounded-control px-2 py-1.5 text-sm text-foreground no-underline hover:bg-neutral-light data-[status=active]:bg-primary/10 data-[status=active]:font-semibold data-[status=active]:text-primary'

  return (
    <nav className="flex flex-col gap-4 p-3">
      <div>
        <p className="px-2 pb-1 text-xs font-bold tracking-wide text-neutral-dark uppercase">
          Home
        </p>
        <ul className="flex flex-col gap-0.5">
          <li>
            <Link to="/" activeOptions={{ exact: true }} className={navLinkClass}>
              Dashboard
            </Link>
          </li>
          <li>
            <Link to="/models" className={navLinkClass}>
              Deployed models
            </Link>
          </li>
          <li>
            <Link to="/models/cache" className={navLinkClass}>
              Model cache
            </Link>
          </li>
          <li>
            <Link to="/kernel-cache" className={navLinkClass}>
              Kernel cache
            </Link>
          </li>
          <li>
            <Link to="/crds" className={navLinkClass}>
              All CRDs
            </Link>
          </li>
        </ul>
      </div>
      <div>
        <p className="px-2 pb-1 text-xs font-bold tracking-wide text-neutral-dark uppercase">
          Endpoint picker
        </p>
        <ul className="flex flex-col gap-0.5">
          <li>
            <Link to="/epps" className={navLinkClass}>
              Reusable EPP configurations
            </Link>
          </li>
        </ul>
      </div>
      {navigation.map((section) => (
        <div key={section.id}>
          <p className="px-2 pb-1 text-xs font-bold tracking-wide text-neutral-dark uppercase">
            {section.title}
          </p>
          <ul className="flex flex-col gap-0.5">
            {section.items.map((item) => (
              <li key={item.key}>
                <Link
                  to="/k/$group/$version/$resource"
                  params={{ group: item.group, version: item.version, resource: item.resource }}
                  title={item.description}
                  className="block rounded-control px-2 py-1.5 text-sm text-foreground no-underline hover:bg-neutral-light data-[status=active]:bg-primary/10 data-[status=active]:font-semibold data-[status=active]:text-primary"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  )
}

function VersionBanner() {
  const { data: version } = useVersion()
  if (!version?.clusterKserveVersion) {
    return null
  }
  if (kserveMinorMatches(version.clusterKserveVersion, version.kserveVersion)) {
    return null
  }
  return (
    <Alert variant="warning" className="mb-4">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="flex flex-col gap-1">
        <p className="font-semibold">KServe version mismatch</p>
        <p>
          This cluster runs KServe {version.clusterKserveVersion}, but this UI targets KServe{' '}
          {version.kserveVersion}. Some fields or actions may not match.
        </p>
        <Link to="/settings" className="w-fit font-semibold text-primary hover:underline">
          See details in settings
        </Link>
      </div>
    </Alert>
  )
}

// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Navigate,
  Outlet,
  useRouterState,
} from '@tanstack/react-router'

import { AppShell } from './AppShell'
import { BrandMark } from '@/design-system/BrandMark'
import { LoginPage } from '@/features/auth/LoginPage'
import { useAuth } from '@/features/auth/AuthContext'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { ModelsPage } from '@/features/models/ModelsPage'
import { ModelCachePage } from '@/features/models/ModelCachePage'
import { KernelCachePage } from '@/features/models/KernelCachePage'
import { EppConfigsPage } from '@/features/epp/EppConfigsPage'
import { AllCRDsPage } from '@/features/crds/AllCRDsPage'
import { ResourceFormPage } from '@/features/create/ResourceFormPage'
import { ResourceDetailPage } from '@/features/resources/ResourceDetailPage'
import { ResourceListPage } from '@/features/resources/ResourceListPage'
import { SettingsPage } from '@/features/settings/SettingsPage'

function FullPageLoader() {
  return (
    <div
      role="status"
      className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background font-sans text-foreground"
    >
      <BrandMark className="h-10" />
      <p className="text-sm text-neutral-dark">Loading KServe UI…</p>
    </div>
  )
}

function NotFoundPage() {
  return (
    <div className="flex flex-col items-start gap-3">
      <h1 className="text-2xl font-bold tracking-tight">Page not found</h1>
      <p className="text-sm text-neutral-dark">The page you requested does not exist.</p>
      <Link to="/" className="text-sm font-semibold text-primary hover:underline">
        Back to the dashboard
      </Link>
    </div>
  )
}

function RootLayout() {
  const auth = useAuth()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const href = useRouterState({ select: (state) => state.location.href })
  const isLogin = pathname === '/login'

  if (auth.status === 'loading') {
    return <FullPageLoader />
  }
  if (auth.status === 'anonymous') {
    if (isLogin) {
      return <Outlet />
    }
    return <Navigate to="/login" search={{ next: href }} replace />
  }
  if (isLogin) {
    return <Navigate to="/" replace />
  }
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  )
}

const rootRoute = createRootRoute({
  component: RootLayout,
  notFoundComponent: NotFoundPage,
})

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: DashboardPage,
})

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: (search: Record<string, unknown>): { next?: string } => ({
    next: typeof search.next === 'string' ? search.next : undefined,
  }),
  component: LoginPage,
})

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: SettingsPage,
})

const modelsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/models',
  component: ModelsPage,
})

const modelCacheRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/models/cache',
  component: ModelCachePage,
})

const kernelCacheRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/kernel-cache',
  component: KernelCachePage,
})

const eppConfigsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/epps',
  component: EppConfigsPage,
})

const allCrdsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/crds',
  component: AllCRDsPage,
})

const resourceListRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/k/$group/$version/$resource',
  component: ResourceListPage,
})

const resourceDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/k/$group/$version/$resource/n/$namespace/$name',
  component: ResourceDetailPage,
})

const resourceCreateRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/k/$group/$version/$resource/new',
  validateSearch: (
    search: Record<string, unknown>,
  ): { clone?: string; namespace?: string; kind?: string } => ({
    clone: typeof search.clone === 'string' ? search.clone : undefined,
    namespace: typeof search.namespace === 'string' ? search.namespace : undefined,
    kind: typeof search.kind === 'string' ? search.kind : undefined,
  }),
  component: ResourceFormPage,
})

const resourceEditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/k/$group/$version/$resource/n/$namespace/$name/edit',
  validateSearch: (search: Record<string, unknown>): { kind?: string } => ({
    kind: typeof search.kind === 'string' ? search.kind : undefined,
  }),
  component: ResourceFormPage,
})

export const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  settingsRoute,
  modelsRoute,
  modelCacheRoute,
  kernelCacheRoute,
  eppConfigsRoute,
  allCrdsRoute,
  resourceListRoute,
  resourceDetailRoute,
  resourceCreateRoute,
  resourceEditRoute,
])

export function createAppRouter() {
  return createRouter({
    routeTree,
    defaultPreload: 'intent',
    scrollRestoration: true,
  })
}

export const router = createAppRouter()

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

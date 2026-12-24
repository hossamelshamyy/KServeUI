// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { useState } from 'react'

import { TooltipProvider } from '@/design-system/ui/tooltip'
import { AuthProvider } from '@/features/auth/AuthContext'
import { NamespaceProvider } from '@/features/namespaces/NamespaceContext'
import { router } from './router'

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        staleTime: 15_000,
      },
    },
  })
}

export function App() {
  const [queryClient] = useState(createQueryClient)

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={200}>
        <AuthProvider>
          <NamespaceProvider>
            <RouterProvider router={router} />
          </NamespaceProvider>
        </AuthProvider>
      </TooltipProvider>
    </QueryClientProvider>
  )
}

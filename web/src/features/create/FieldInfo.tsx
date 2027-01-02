// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { Info } from 'lucide-react'

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/design-system/ui/tooltip'

/**
 * A small info icon that opens an accessible tooltip. Wraps its own provider
 * so form fields can be rendered in isolation in tests and stories.
 */
export function FieldInfo({ label, content }: { label: string; content: string }) {
  if (content.trim() === '') {
    return null
  }
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`About ${label}`}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-badge text-neutral-dark hover:bg-neutral-light hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
            }}
          >
            <Info aria-hidden="true" className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent className="whitespace-pre-line">{content}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

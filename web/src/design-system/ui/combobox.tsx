// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import * as Popover from '@radix-ui/react-popover'
import { Command, useCommandState } from 'cmdk'
import { Check, ChevronsUpDown, X } from 'lucide-react'
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
} from 'react'

import { cn } from '@/lib/utils'

export interface ComboboxOption {
  value: string
  label: string
  detail?: string
  /** Accessible tooltip text describing the option. */
  description?: string
}

export interface ComboboxProps {
  id?: string
  value: string
  onChange: (value: string | undefined) => void
  options: ComboboxOption[]
  placeholder?: string
  emptyMessage?: string
  loading?: boolean
  disabled?: boolean
  /** Show a clear button and allow clearing the value. Defaults to true. */
  clearable?: boolean
  /** Accessible field name used in the clear button label. */
  clearLabel?: string
  /**
   * When true (the default) typed text is reported through onChange while the
   * user types, like a text input. When false, typed text is committed when
   * an option is selected, Enter is pressed or the field loses focus.
   */
  commitOnChange?: boolean
  /** Called with the text typed to filter options (for server-side search). */
  onSearchChange?: (search: string) => void
  /** Class name of the root wrapper (width, etc.). */
  className?: string
  /** Class name of the text input. */
  inputClassName?: string
  'aria-invalid'?: boolean
  'aria-describedby'?: string
}

function displayValue(value: string, options: ComboboxOption[]): string {
  if (value === '') {
    return ''
  }
  const option = options.find((candidate) => candidate.value === value)
  return option ? option.label : value
}

function resolveValue(raw: string, options: ComboboxOption[]): string | undefined {
  if (raw === '') {
    return undefined
  }
  const option =
    options.find((candidate) => candidate.value === raw) ??
    options.find((candidate) => candidate.label === raw)
  return option ? option.value : raw
}

function optionMatches(option: ComboboxOption, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (needle === '') {
    return true
  }
  if (option.label.toLowerCase().includes(needle)) {
    return true
  }
  if (option.value.toLowerCase().includes(needle)) {
    return true
  }
  return option.detail ? option.detail.toLowerCase().includes(needle) : false
}

/**
 * A combobox built from Radix Popover and cmdk: a text input that opens a
 * filtered list, supports arrow keys, Enter and Escape, and accepts a typed
 * value that is not in the list.
 */
export function Combobox({
  id,
  value,
  onChange,
  options,
  placeholder,
  emptyMessage = 'No results found.',
  loading = false,
  disabled = false,
  clearable = true,
  clearLabel,
  commitOnChange = true,
  onSearchChange,
  className,
  inputClassName,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
}: ComboboxProps) {
  return (
    <Command
      shouldFilter={false}
      loop
      vimBindings={false}
      className={cn('relative w-full', className)}
    >
      <ComboboxInner
        id={id}
        value={value}
        onChange={onChange}
        options={options}
        placeholder={placeholder}
        emptyMessage={emptyMessage}
        loading={loading}
        disabled={disabled}
        clearable={clearable}
        clearLabel={clearLabel}
        commitOnChange={commitOnChange}
        onSearchChange={onSearchChange}
        inputClassName={inputClassName}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
      />
    </Command>
  )
}

interface ComboboxInnerProps extends Omit<ComboboxProps, 'className'> {
  inputClassName?: string
}

function ComboboxInner({
  id,
  value,
  onChange,
  options,
  placeholder,
  emptyMessage,
  loading,
  disabled,
  clearable,
  clearLabel,
  commitOnChange,
  onSearchChange,
  inputClassName,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
}: ComboboxInnerProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const escapeRef = useRef(false)
  const suppressFocusOpenRef = useRef(false)

  const [inputValue, setInputValue] = useState(() => displayValue(value, options))
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const listId = useId()

  const selectedItemId = useCommandState((state) => state.selectedItemId)

  const valueRef = useRef(value)
  valueRef.current = value
  const optionsRef = useRef(options)
  optionsRef.current = options
  const inputValueRef = useRef(inputValue)
  inputValueRef.current = inputValue
  const inputEditingRef = useRef(false)
  const previousValueRef = useRef(value)

  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onSearchChangeRef = useRef(onSearchChange)
  onSearchChangeRef.current = onSearchChange
  const commitOnChangeRef = useRef(commitOnChange)
  commitOnChangeRef.current = commitOnChange

  // Show external value changes (form reset, selecting another item elsewhere).
  useEffect(() => {
    if (previousValueRef.current === value) {
      return
    }
    previousValueRef.current = value
    setInputValue(displayValue(value, optionsRef.current))
  }, [value])

  // When async options arrive and the field is not being edited, show the
  // label of the current option instead of the raw value where they differ.
  useEffect(() => {
    if (open || inputEditingRef.current) {
      return
    }
    const next = displayValue(valueRef.current, options)
    setInputValue((current) => (current === next ? current : next))
  }, [options, open])

  const filteredOptions = useMemo(
    () => options.filter((option) => optionMatches(option, query)),
    [options, query],
  )

  const emitSearch = (next: string) => {
    onSearchChangeRef.current?.(next)
  }

  const resetInput = () => {
    setQuery('')
    setInputValue(displayValue(valueRef.current, optionsRef.current))
    emitSearch('')
  }

  const commitTyped = () => {
    const raw = inputValueRef.current
    const resolved = resolveValue(raw, optionsRef.current)
    if (!commitOnChangeRef.current && resolved !== valueRef.current) {
      onChangeRef.current(resolved)
    }
    setInputValue(resolved === undefined ? '' : displayValue(resolved, optionsRef.current))
    setQuery('')
    emitSearch('')
  }

  const closeAndCommit = () => {
    setOpen(false)
    commitTyped()
  }

  const choose = (option: ComboboxOption) => {
    escapeRef.current = false
    setInputValue(option.label)
    setQuery('')
    emitSearch('')
    if (option.value !== valueRef.current) {
      onChangeRef.current(option.value)
    }
    setOpen(false)
  }

  const openPopup = () => {
    if (disabled) {
      return
    }
    escapeRef.current = false
    if (!open) {
      setOpen(true)
      setQuery('')
      emitSearch('')
    }
  }

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      openPopup()
      return
    }
    // Escape, outside clicks and focus changes close the list. Typed text is
    // committed when an option is chosen, Enter is pressed or the field blurs.
    setOpen(false)
  }

  const clearSelection = () => {
    escapeRef.current = false
    setInputValue('')
    setQuery('')
    setOpen(false)
    emitSearch('')
    if (valueRef.current !== '' || inputValueRef.current !== '') {
      onChangeRef.current(undefined)
    }
    if (inputRef.current && document.activeElement !== inputRef.current) {
      suppressFocusOpenRef.current = true
      inputRef.current.focus()
    }
  }

  const handleInputChange = (next: string) => {
    escapeRef.current = false
    setInputValue(next)
    setQuery(next)
    if (!open) {
      setOpen(true)
    }
    emitSearch(next)
    if (commitOnChangeRef.current) {
      const resolved = resolveValue(next, optionsRef.current)
      if (resolved !== valueRef.current) {
        onChangeRef.current(resolved)
      }
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (
      (event.key === 'Backspace' || event.key === 'Delete') &&
      inputValue === '' &&
      value !== '' &&
      clearable
    ) {
      event.preventDefault()
      clearSelection()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      escapeRef.current = true
      setOpen(false)
      resetInput()
      return
    }
    if (event.key === 'ArrowDown' && !open) {
      event.preventDefault()
      openPopup()
      return
    }
    if (event.key === 'Enter') {
      if (!open) {
        event.preventDefault()
        openPopup()
        return
      }
      event.preventDefault()
      if (filteredOptions.length === 0) {
        closeAndCommit()
        return
      }
      const selected = contentRef.current?.querySelector('[cmdk-item][aria-selected="true"]')
      const selectedValue = selected?.getAttribute('data-option-value')
      const option =
        filteredOptions.find((candidate) => candidate.value === selectedValue) ?? filteredOptions[0]
      choose(option)
    }
  }

  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    const nextFocus = event.relatedTarget as Node | null
    if (nextFocus && contentRef.current?.contains(nextFocus)) {
      return
    }
    inputEditingRef.current = false
    if (escapeRef.current) {
      setInputValue(displayValue(valueRef.current, optionsRef.current))
      setQuery('')
      return
    }
    if (open || query !== '') {
      closeAndCommit()
    } else if (commitOnChangeRef.current) {
      setInputValue(displayValue(valueRef.current, optionsRef.current))
    }
  }

  const inputClasses =
    'h-9 w-full min-w-0 rounded-control border border-border bg-card px-3 py-1 pr-8 text-sm text-foreground placeholder:text-neutral-dark focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50'
  const showClear = clearable && !disabled && (inputValue !== '' || value !== '')

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <Popover.Anchor asChild>
        <div className="relative w-full">
          <input
            ref={inputRef}
            id={id}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open ? selectedItemId : undefined}
            aria-invalid={ariaInvalid || undefined}
            aria-describedby={ariaDescribedBy}
            autoComplete="off"
            spellCheck={false}
            disabled={disabled}
            value={inputValue}
            placeholder={placeholder}
            className={cn(inputClasses, showClear && 'pr-14', inputClassName)}
            onFocus={() => {
              inputEditingRef.current = true
              if (suppressFocusOpenRef.current) {
                suppressFocusOpenRef.current = false
                return
              }
              openPopup()
            }}
            onClick={() => openPopup()}
            onChange={(event) => handleInputChange(event.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={handleBlur}
          />
          {showClear && (
            <button
              type="button"
              tabIndex={-1}
              aria-label={`Clear ${clearLabel ?? 'selection'}`}
              className="absolute top-1/2 right-8 -translate-y-1/2 rounded-control p-1 text-neutral-dark hover:bg-neutral-light hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
              onMouseDown={(event) => event.preventDefault()}
              onPointerDown={(event) => {
                event.preventDefault()
                event.stopPropagation()
              }}
              onClick={clearSelection}
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          )}
          <ChevronsUpDown
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-neutral-dark"
          />
        </div>
      </Popover.Anchor>
      <Popover.Content
        ref={contentRef}
        role="presentation"
        side="bottom"
        align="start"
        sideOffset={4}
        collisionPadding={8}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onFocusOutside={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => {
          const target = event.target as Node | null
          if (target && inputRef.current?.parentElement?.contains(target)) {
            event.preventDefault()
            return
          }
          closeAndCommit()
        }}
        onMouseDown={(event) => event.preventDefault()}
        onPointerDown={(event) => event.preventDefault()}
        className="z-50 max-h-72 overflow-y-auto rounded-card border border-border bg-card p-1 text-sm text-foreground shadow-card"
        style={{ width: 'var(--radix-popper-anchor-width)' }}
      >
        <div id={listId}>
          <Command.List label="Suggestions" className="max-h-64 overflow-y-auto outline-none">
            {loading && filteredOptions.length === 0 ? (
              <div className="px-2 py-3 text-xs text-neutral-dark" aria-live="polite">
                Loading…
              </div>
            ) : filteredOptions.length === 0 ? (
              <div className="px-2 py-3 text-xs text-neutral-dark" role="presentation">
                {emptyMessage}
              </div>
            ) : (
              filteredOptions.map((option) => {
                const isSelected = option.value === value
                return (
                  <Command.Item
                    key={option.value}
                    value={option.value}
                    data-option-value={option.value}
                    onSelect={() => choose(option)}
                    className={cn(
                      'flex cursor-pointer items-center justify-between gap-2 rounded-control px-2 py-1.5 text-sm outline-none select-none',
                      'data-[selected=true]:bg-primary/10 data-[selected=true]:text-primary',
                    )}
                  >
                    <span
                      className="flex min-w-0 flex-col"
                      title={
                        option.description ??
                        (option.detail ? `${option.label} — ${option.detail}` : option.label)
                      }
                    >
                      <span className="truncate font-medium">{option.label}</span>
                      {option.detail && (
                        <span className="truncate text-xs text-neutral-dark">{option.detail}</span>
                      )}
                    </span>
                    {isSelected && (
                      <Check aria-hidden="true" className="size-4 shrink-0 text-primary" />
                    )}
                  </Command.Item>
                )
              })
            )}
          </Command.List>
        </div>
      </Popover.Content>
    </Popover.Root>
  )
}

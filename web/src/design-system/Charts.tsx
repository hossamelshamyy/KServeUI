// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'

import { cn } from '@/lib/utils'

export const CHART_COLORS = [
  '#2563eb',
  '#16a34a',
  '#f59e0b',
  '#dc2626',
  '#8b5cf6',
  '#0891b2',
  '#ec4899',
  '#64748b',
  '#84cc16',
  '#f97316',
]

export interface ChartDatum {
  name: string
  value: number
  color?: string
  detail?: string
}

function percent(value: number, total: number): string {
  if (total <= 0) {
    return '0%'
  }
  return `${Math.round((value / total) * 100)}%`
}

export function DonutChart({
  title,
  description,
  data,
  unit = '',
  emptyMessage = 'No data to chart yet.',
  valueFormatter = (value: number) => String(value),
  className,
}: {
  title: string
  description?: string
  data: ChartDatum[]
  unit?: string
  emptyMessage?: string
  valueFormatter?: (value: number) => string
  className?: string
}) {
  const visible = data
    .map((item, index) => ({
      ...item,
      color: item.color ?? CHART_COLORS[index % CHART_COLORS.length],
    }))
    .filter((item) => item.value > 0)
  const total = visible.reduce((sum, item) => sum + item.value, 0)

  return (
    <figure className={cn('flex min-w-0 max-w-full flex-col gap-3', className)} aria-label={title}>
      <figcaption className="flex flex-col gap-0.5">
        <span className="text-sm font-bold">{title}</span>
        {description && <span className="text-xs text-neutral-dark">{description}</span>}
      </figcaption>
      {total === 0 ? (
        <p className="rounded-control border border-dashed border-border p-6 text-center text-sm text-neutral-dark">
          {emptyMessage}
        </p>
      ) : (
        <div className="grid min-w-0 items-center gap-4 sm:grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)]">
          <div className="relative h-44 min-w-0 w-full" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={visible}
                  dataKey="value"
                  nameKey="name"
                  innerRadius="58%"
                  outerRadius="86%"
                  paddingAngle={2}
                  stroke="var(--ks-card)"
                  strokeWidth={2}
                  isAnimationActive={false}
                >
                  {visible.map((item) => (
                    <Cell key={item.name} fill={item.color} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    background: 'var(--ks-card)',
                    border: '1px solid var(--ks-border)',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                  formatter={(value) => [
                    `${valueFormatter(Number(value))}${unit ? ` ${unit}` : ''}`,
                    '',
                  ]}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-xl font-bold">{valueFormatter(total)}</span>
              <span className="text-[10px] tracking-wide text-neutral-dark uppercase">Total</span>
            </div>
          </div>
          <ul className="flex min-w-0 max-w-full flex-col gap-2 text-sm">
            {visible.map((item) => (
              <li
                key={item.name}
                className="flex min-w-0 max-w-full flex-wrap items-start justify-between gap-x-3 gap-y-0.5"
              >
                <span className="flex min-w-0 flex-1 basis-28 items-start gap-2">
                  <span
                    className="mt-1.5 size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color }}
                    aria-hidden="true"
                  />
                  <span className="min-w-0">
                    <span
                      className="block font-medium break-words [overflow-wrap:anywhere]"
                      title={item.name}
                    >
                      {item.name}
                    </span>
                    {item.detail && (
                      <span className="block text-xs break-words text-neutral-dark">
                        {item.detail}
                      </span>
                    )}
                  </span>
                </span>
                <span className="ml-auto shrink-0 text-right text-xs font-semibold whitespace-nowrap">
                  {valueFormatter(item.value)}
                  {unit ? ` ${unit}` : ''}{' '}
                  <span className="font-normal text-neutral-dark">
                    ({percent(item.value, total)})
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </figure>
  )
}

export interface BarDatum {
  name: string
  value: number
  max?: number
  detail?: string
  color?: string
}

export function HorizontalBarList({
  title,
  description,
  data,
  unit = '',
  emptyMessage = 'No data to chart yet.',
  valueFormatter = (value: number) => String(value),
}: {
  title: string
  description?: string
  data: BarDatum[]
  unit?: string
  emptyMessage?: string
  valueFormatter?: (value: number) => string
}) {
  const filtered = data.filter((item) => item.value > 0)
  const globalMax = Math.max(1, ...filtered.map((item) => item.max ?? item.value))
  return (
    <figure className="flex min-w-0 max-w-full flex-col gap-3" aria-label={title}>
      <figcaption className="flex flex-col gap-0.5">
        <span className="text-sm font-bold">{title}</span>
        {description && <span className="text-xs text-neutral-dark">{description}</span>}
      </figcaption>
      {filtered.length === 0 ? (
        <p className="rounded-control border border-dashed border-border p-5 text-center text-sm text-neutral-dark">
          {emptyMessage}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {filtered.map((item, index) => {
            const max = item.max ?? globalMax
            const ratio = max > 0 ? Math.min(1, Math.max(0, item.value / max)) : 0
            const color = item.color ?? CHART_COLORS[index % CHART_COLORS.length]
            const detail =
              item.detail ??
              (item.max !== undefined
                ? `${valueFormatter(item.value)}${unit} of ${valueFormatter(item.max)}${unit} (${Math.round(ratio * 100)}%)`
                : `${valueFormatter(item.value)}${unit}`)
            return (
              <li key={item.name} className="flex min-w-0 max-w-full flex-col gap-1">
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
                  <span
                    className="min-w-0 flex-1 basis-32 font-medium break-words [overflow-wrap:anywhere]"
                    title={item.name}
                  >
                    {item.name}
                  </span>
                  <span className="ml-auto min-w-0 text-right text-xs break-words text-neutral-dark">
                    {detail}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label={item.name}
                  aria-valuemin={0}
                  aria-valuemax={max}
                  aria-valuenow={Math.min(item.value, max)}
                  aria-valuetext={detail}
                  className="h-2 w-full overflow-hidden rounded-badge bg-neutral-light"
                >
                  <div
                    className="h-full rounded-badge"
                    style={{ width: `${ratio * 100}%`, backgroundColor: color }}
                  />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </figure>
  )
}

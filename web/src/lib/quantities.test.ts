// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'

import {
  formatAccelerators,
  formatCpu,
  formatMemory,
  parseAccelerator,
  parseCpu,
  parseMemory,
} from './quantities'

describe('Kubernetes quantity parsing', () => {
  it('parses CPU into millicores', () => {
    expect(parseCpu('500m')).toBe(500)
    expect(parseCpu('2')).toBe(2000)
    expect(parseCpu('0.25')).toBe(250)
    expect(parseCpu('100000n')).toBe(0)
    expect(parseCpu('250000u')).toBe(250)
    expect(parseCpu(1.5)).toBe(1500)
    expect(parseCpu('not-a-quantity')).toBeUndefined()
  })

  it('parses memory into bytes with decimal and binary suffixes', () => {
    expect(parseMemory('1Ki')).toBe(1024)
    expect(parseMemory('2Mi')).toBe(2 * 1024 ** 2)
    expect(parseMemory('3Gi')).toBe(3 * 1024 ** 3)
    expect(parseMemory('1G')).toBe(10 ** 9)
    expect(parseMemory('512')).toBe(512)
    expect(parseMemory(2048)).toBe(2048)
  })

  it('parses accelerator quantities into units', () => {
    expect(parseAccelerator('1')).toBe(1)
    expect(parseAccelerator('2')).toBe(2)
    expect(parseAccelerator('1000m')).toBe(1)
    expect(parseAccelerator(1)).toBe(1)
  })
})

describe('resource formatting', () => {
  it('formats CPU, memory and accelerators', () => {
    expect(formatCpu(500)).toBe('500m')
    expect(formatCpu(1000)).toBe('1 core')
    expect(formatCpu(2500)).toBe('2.5 cores')
    expect(formatMemory(512)).toBe('512 B')
    expect(formatMemory(1536)).toBe('1.5 KiB')
    expect(formatMemory(6 * 1024 ** 3)).toBe('6 GiB')
    expect(formatAccelerators(undefined)).toBe('—')
    expect(formatAccelerators({ 'nvidia.com/gpu': 2, 'amd.com/gpu': 0 })).toBe('nvidia.com/gpu: 2')
    expect(formatAccelerators({ 'nvidia.com/gpu': 1, 'amd.com/gpu': 2 })).toBe(
      'amd.com/gpu: 2, nvidia.com/gpu: 1',
    )
  })
})

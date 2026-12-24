// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

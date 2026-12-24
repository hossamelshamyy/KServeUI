// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import '@fontsource-variable/nunito'
import './design-system/tokens.css'
import './index.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from './app/App'

const container = document.getElementById('root')
if (!container) {
  throw new Error('root element not found')
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

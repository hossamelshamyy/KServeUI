// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { test, expect } from '@playwright/test'

const token = process.env.KSERVE_UI_TOKEN ?? ''

test.skip(token === '', 'KSERVE_UI_TOKEN is not set')
test.describe.configure({ mode: 'serial' })

async function signIn(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/login')
  await page.getByLabel('Kubernetes token').fill(token)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
}

test('signs in with a token and browses KServe resources', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/login/)

  await page.getByLabel('Kubernetes token').fill('not-a-valid-token')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toBeVisible()

  await page.getByLabel('Kubernetes token').fill(token)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()

  await page.locator('aside').getByRole('link', { name: 'InferenceService', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'InferenceService' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Create InferenceService' })).toBeVisible()

  await page.locator('aside').getByRole('link', { name: 'ClusterServingRuntime', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'ClusterServingRuntime' })).toBeVisible()
  await expect(page.getByText('kserve-sklearnserver')).toBeVisible()
})

test('creates an InferenceService with the wizard, validates it and deletes it', async ({ page }) => {
  await signIn(page)
  await page.locator('aside').getByRole('link', { name: 'InferenceService', exact: true }).click()
  await page.getByRole('link', { name: 'Create InferenceService' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Create InferenceService' })).toBeVisible()

  const name = `e2e-isvc-${Date.now()}`
  await page.locator('#metadata-name').fill(name)
  await page.getByRole('button', { name: 'Next' }).click()

  // Model format options come from the ServingRuntimes in the cluster.
  const format = page.getByRole('combobox', { name: /^Model format/ })
  await expect(format).toBeVisible({ timeout: 20_000 })
  await format.click()
  await page.getByRole('option', { name: /^sklearn/ }).click()
  await page.locator('#field-spec-predictor-model-storageUri').fill('s3://models/e2e-demo')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Next' }).click()

  await page.getByRole('button', { name: 'Validate and review' }).click()
  await expect(page.getByText('Review and create')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Validation passed.')).toBeVisible()
  await page.getByRole('button', { name: 'Create InferenceService' }).click()

  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('heading', { level: 1, name: 'InferenceService' })).toHaveCount(0)

  // The deployed models dashboard lists the model and its requested resources.
  await page.locator('aside').getByRole('link', { name: 'Deployed models' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Deployed models' })).toBeVisible()
  const modelsTable = page.getByRole('table', { name: 'Deployed models' })
  const modelRow = modelsTable.getByRole('row').filter({ hasText: name })
  await expect(modelRow).toBeVisible({ timeout: 20_000 })
  await expect(modelsTable.getByRole('columnheader', { name: /^CPU/ })).toBeVisible()
  await expect(modelsTable.getByRole('columnheader', { name: /^Memory/ })).toBeVisible()
  await expect(modelRow.getByRole('link', { name })).toBeVisible()
  await modelRow.getByRole('link', { name }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 20_000 })

  await page.getByRole('button', { name: 'Delete' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(`Delete InferenceService`)).toBeVisible()
  await dialog.getByRole('button', { name: 'Delete' }).click()

  await expect(page.getByRole('heading', { level: 1, name: 'InferenceService' })).toBeVisible()
  await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0)
})

test('edits an existing InferenceService YAML', async ({ page }) => {
  await signIn(page)
  await page.locator('aside').getByRole('link', { name: 'InferenceService', exact: true }).click()
  await page.getByRole('link', { name: 'Create InferenceService' }).click()
  const name = `e2e-edit-${Date.now()}`
  await page.locator('#metadata-name').fill(name)
  await page.getByRole('button', { name: 'Next' }).click()
  const format = page.getByRole('combobox', { name: /^Model format/ })
  await expect(format).toBeVisible({ timeout: 20_000 })
  await format.click()
  await page.getByRole('option', { name: /^sklearn/ }).click()
  await page.locator('#field-spec-predictor-model-storageUri').fill('s3://models/e2e-demo')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Validate and review' }).click()
  await page.getByRole('button', { name: 'Create InferenceService' }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 20_000 })

  await page.getByRole('link', { name: 'Edit' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Edit InferenceService' })).toBeVisible()
  await page.getByRole('tab', { name: 'YAML' }).click()
  const yamlArea = page.getByLabel('Resource YAML')
  const current = await yamlArea.inputValue()
  expect(current).toContain(name)
  await yamlArea.fill(`${current}\n# e2e comment\n`)
  await page.getByRole('button', { name: 'Apply YAML' }).click()
  await page.getByRole('button', { name: 'Validate and save' }).click()
  await expect(page.getByText('Review and save')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 20_000 })

  await page.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'InferenceService' })).toBeVisible()
})

test('stays signed in in a new tab and signs out in every tab', async ({ context, page }) => {
  await signIn(page)

  const second = await context.newPage()
  await second.goto('/')
  await expect(second.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  await expect(second).not.toHaveURL(/\/login/)

  await second.getByRole('button', { name: /Account menu for/ }).click()
  await second.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(second).toHaveURL(/\/login/)
  await expect(page).toHaveURL(/\/login/)
  await expect(page.getByRole('heading', { level: 1, name: 'KServe UI' })).toBeVisible()
  await second.close()
})

test('accepts typed values and suggestions in combobox fields', async ({ page }) => {
  await signIn(page)
  await page.locator('aside').getByRole('link', { name: 'InferenceService', exact: true }).click()
  await page.getByRole('link', { name: 'Create InferenceService' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Create InferenceService' })).toBeVisible()

  const namespaceField = page.locator('#metadata-namespace')
  await namespaceField.click()
  await namespaceField.fill('dem')
  const demoOption = page.getByRole('option', { name: 'demo', exact: true })
  await expect(demoOption).toBeVisible()
  await demoOption.click()
  await expect(namespaceField).toHaveValue('demo')

  await namespaceField.click()
  await namespaceField.fill('custom-ns')
  await namespaceField.press('Enter')
  await expect(namespaceField).toHaveValue('custom-ns')

  await page.getByRole('button', { name: 'Next' }).click()
  const format = page.getByRole('combobox', { name: /^Model format/ })
  await expect(format).toBeVisible({ timeout: 20_000 })
  await format.click()
  await format.fill('skl')
  await expect(page.getByRole('option', { name: /^sklearn/ })).toBeVisible()
  await format.press('Enter')
  await expect(format).toHaveValue('sklearn')

  await page.getByRole('link', { name: 'Cancel' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'InferenceService' })).toBeVisible()
})

test('creates an InferenceService with placement suggestions and clears a reference option', async ({ page }) => {
  await signIn(page)
  await page.locator('aside').getByRole('link', { name: 'InferenceService', exact: true }).click()
  await page.getByRole('link', { name: 'Create InferenceService' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Create InferenceService' })).toBeVisible()

  const name = `e2e-placement-${Date.now()}`
  await page.locator('#metadata-name').fill(name)
  await page.getByRole('button', { name: 'Next' }).click()

  const format = page.getByRole('combobox', { name: /^Model format/ })
  await expect(format).toBeVisible({ timeout: 20_000 })
  await format.click()
  await page.getByRole('option', { name: /^sklearn/ }).click()
  await expect(format).toHaveValue('sklearn')

  const runtime = page.getByRole('combobox', { name: /^Serving runtime/ })
  await runtime.click()
  await page.locator('[cmdk-list]').getByRole('option').first().click()
  await expect(runtime).not.toHaveValue('')
  await page.getByRole('button', { name: 'Clear Serving runtime' }).click()
  await expect(runtime).toHaveValue('')

  await page.locator('#field-spec-predictor-model-storageUri').fill('s3://models/e2e-demo')

  await page.getByRole('button', { name: 'Next' }).click()
  const nodeField = page.locator('#placement-node')
  await expect(nodeField).toBeVisible()
  await nodeField.click()
  const nodeOption = page.locator('[cmdk-list]').getByRole('option').first()
  await expect(nodeOption).toBeVisible()
  const nodeName = (await nodeOption.innerText()).trim()
  await nodeField.press('Enter')
  await expect(nodeField).toHaveValue(nodeName)

  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Validate and review' }).click()
  await expect(page.getByText('Review and create')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Create InferenceService' }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 20_000 })

  await page.getByRole('tab', { name: 'YAML' }).click()
  const yamlText = await page.locator('pre').first().innerText()
  expect(yamlText).toContain('kubernetes.io/hostname')
  expect(yamlText).toContain(nodeName)

  await page.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'InferenceService' })).toBeVisible()
})

test('warns before a topology change of an existing LLMInferenceService', async ({ page, request }) => {
  const name = `e2e-llm-${Date.now()}`
  const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  const collection = '/api/v1/resources/serving.kserve.io/v1alpha2/llminferenceservices'
  const createResponse = await request.post(`${collection}?namespace=default`, {
    headers: authHeaders,
    data: {
      apiVersion: 'serving.kserve.io/v1alpha2',
      kind: 'LLMInferenceService',
      metadata: { name, namespace: 'default' },
      spec: { model: { uri: 'hf://demo/topology-check' }, replicas: 0 },
    },
  })
  expect(createResponse.ok()).toBeTruthy()
  try {
    await signIn(page)
    await page.goto(`/k/serving.kserve.io/v1alpha2/llminferenceservices/n/default/${name}/edit`)
    await expect(page.getByRole('heading', { level: 1, name: 'Edit LLMInferenceService' })).toBeVisible({
      timeout: 20_000,
    })

    await page.getByRole('button', { name: 'Add base configurations' }).click()
    const configRef = page.getByRole('combobox', { name: /^Configuration/ })
    await configRef.click()
    await expect(
      page.getByRole('option', { name: /^kserve-config-llm-template/ }),
    ).toBeVisible({ timeout: 20_000 })
    await page.getByRole('option', { name: /^kserve-config-llm-template/ }).click()
    await expect(configRef).toHaveValue('kserve-config-llm-template')

    const topology = page.locator('#field-spec-prefill')
    await expect(topology).toHaveValue('single')
    await expect(page.locator('#field-spec-prefill-template')).toHaveCount(0)
    await topology.selectOption('pd')
    const prefillTemplate = page.locator('#field-spec-prefill-template')
    await expect(prefillTemplate).toBeVisible()
    await expect(page.getByText('This edit changes controller-owned workloads')).toBeVisible()
    await page.getByRole('button', { name: 'Insert Prefill pod template starter' }).click()
    await expect(prefillTemplate).toHaveValue(/"containers"/)
    await expect(page.getByRole('button', { name: 'About Prefill pod template' })).toBeVisible()
    await expect(page.getByText(/Single-node → Prefill\/Decode disaggregated/)).toBeVisible()

    await page.getByRole('button', { name: 'Validate and save' }).click()
    await expect(page.getByText('Review and save')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('button', { name: 'Clone as new service' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Recreate workloads and apply' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0)
  } finally {
    await request.delete(`${collection}/default/${name}`, { headers: { Authorization: `Bearer ${token}` } })
  }
})

test('completes dependent gateway and ConfigMap configuration fields', async ({ page, request }) => {
  const stamp = Date.now()
  const llmName = `e2e-dep-${stamp}`
  const configName = `e2e-cfg-${stamp}`
  const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  const llmCollection = '/api/v1/resources/serving.kserve.io/v1alpha2/llminferenceservices'
  const cmCollection = '/api/v1/resources/core/v1/configmaps'
  const createdLlm = await request.post(`${llmCollection}?namespace=default`, {
    headers: authHeaders,
    data: {
      apiVersion: 'serving.kserve.io/v1alpha2',
      kind: 'LLMInferenceService',
      metadata: { name: llmName, namespace: 'default' },
      spec: { model: { uri: 'hf://demo/dependent-refs' }, replicas: 0 },
    },
  })
  expect(createdLlm.ok()).toBeTruthy()
  const createdConfig = await request.post(`${cmCollection}?namespace=default`, {
    headers: authHeaders,
    data: {
      apiVersion: 'v1',
      kind: 'ConfigMap',
      metadata: { name: configName, namespace: 'default' },
      data: { 'plugins.yaml': 'plugins: []' },
    },
  })
  expect(createdConfig.ok()).toBeTruthy()
  try {
    await signIn(page)
    await page.goto(`/k/serving.kserve.io/v1alpha2/llminferenceservices/n/default/${llmName}/edit`)
    await expect(page.getByRole('heading', { level: 1, name: 'Edit LLMInferenceService' })).toBeVisible({
      timeout: 20_000,
    })

    await page.getByRole('button', { name: 'Add gateways' }).click()
    const gatewayNamespace = page.getByRole('combobox', { name: /^Gateway namespace/ })
    await gatewayNamespace.click()
    await page.getByRole('option', { name: 'kserve', exact: true }).click()
    await expect(gatewayNamespace).toHaveValue('kserve')

    const gateway = page.getByRole('combobox', { name: 'Gateway', exact: true })
    await gateway.click()
    await page.getByRole('option', { name: 'kserve-ingress-gateway', exact: true }).click()
    await expect(gateway).toHaveValue('kserve-ingress-gateway')

    const section = page.getByRole('combobox', { name: /^Gateway section/ })
    await section.click()
    await page.getByRole('option', { name: /^http/ }).click()
    await expect(section).toHaveValue('http')

    const configMap = page.getByRole('combobox', { name: /^Scheduler ConfigMap$/ })
    await configMap.click()
    await page.getByRole('option', { name: configName, exact: true }).click()
    await expect(configMap).toHaveValue(configName)

    const configKey = page.getByRole('combobox', { name: /^Scheduler ConfigMap key/ })
    await configKey.click()
    await page.getByRole('option', { name: 'plugins.yaml', exact: true }).click()
    await expect(configKey).toHaveValue('plugins.yaml')
  } finally {
    await request.delete(`${llmCollection}/default/${llmName}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    await request.delete(`${cmCollection}/default/${configName}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  }
})

test('shows dashboard insights and representative charts', async ({ page }) => {
  await page.setViewportSize({ width: 1800, height: 1000 })
  await signIn(page)
  await expect(page.getByRole('heading', { name: 'Insights' })).toBeVisible()
  await expect(page.getByRole('figure', { name: 'Model service health' })).toBeVisible()
  await expect(page.getByRole('figure', { name: 'Pod phases' })).toBeVisible()
  await expect(page.getByRole('figure', { name: 'Event types' })).toBeVisible()
  await expect(page.getByRole('figure', { name: 'CPU allocation by namespace' })).toBeVisible()
  await expect(page.getByText(/Quota pressure/)).toBeVisible()
  await expect(page.getByText(/Local model cache/).first()).toBeVisible()

  // The shell fills the viewport after the sidebar and dashboard content does
  // not create horizontal overflow.
  const mainWidth = await page.locator('main').evaluate((element) => element.clientWidth)
  expect(mainWidth).toBeGreaterThan(1450)
  const noHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1,
  )
  expect(noHorizontalOverflow).toBe(true)
})

test('browses all CRDs and creates a generic CRD through YAML', async ({ page, request }) => {
  const name = `e2e-refgrant-${Date.now()}`
  const itemPath = `/api/v1/resources/gateway.networking.k8s.io/v1/referencegrants/default/${name}`
  try {
    await signIn(page)
    await page.locator('aside').getByRole('link', { name: 'All CRDs' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'All CRDs' })).toBeVisible()
    const table = page.getByRole('table', { name: 'Installed CustomResourceDefinitions' })
    await expect(table).toBeVisible()
    await page.getByLabel('Search').fill('ReferenceGrant')
    const row = table.getByRole('row').filter({ hasText: 'ReferenceGrant' })
    await expect(row).toBeVisible()
    await row.getByRole('link', { name: 'Open' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'ReferenceGrant' })).toBeVisible()
    await expect(page.getByText('YAML only')).toHaveCount(0)
    await page.getByRole('link', { name: 'Create ReferenceGrant' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Create ReferenceGrant' })).toBeVisible()
    await expect(page.getByText('YAML only')).toBeVisible()

    const yaml = [
      'apiVersion: gateway.networking.k8s.io/v1',
      'kind: ReferenceGrant',
      'metadata:',
      `  name: ${name}`,
      '  namespace: default',
      'spec:',
      '  from:',
      '    - group: gateway.networking.k8s.io',
      '      kind: Gateway',
      '      namespace: default',
      '  to:',
      '    - group: ""',
      '      kind: ConfigMap',
      '      name: e2e-config',
      '',
    ].join('\n')
    await page.getByLabel('YAML', { exact: true }).fill(yaml)
    await page.getByRole('button', { name: 'Validate' }).click()
    await expect(page.getByText(/passed client and server-side dry-run validation/)).toBeVisible()
    await page.getByRole('button', { name: 'Create ReferenceGrant' }).click()
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('tab', { name: 'YAML' }).click()
    await expect(page.locator('pre').first()).toContainText('kind: ReferenceGrant')
  } finally {
    await request.delete(itemPath, { headers: { Authorization: `Bearer ${token}` } })
  }
})

test('builds an EPP configuration and previews the request flow', async ({ page, request }) => {
  const name = `e2e-epp-${Date.now()}`
  const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  const collection = '/api/v1/resources/serving.kserve.io/v1alpha2/llminferenceservices'
  const created = await request.post(`${collection}?namespace=default`, {
    headers: authHeaders,
    data: {
      apiVersion: 'serving.kserve.io/v1alpha2',
      kind: 'LLMInferenceService',
      metadata: { name, namespace: 'default' },
      spec: { model: { uri: 'hf://demo/epp-builder' }, replicas: 0 },
    },
  })
  expect(created.ok()).toBeTruthy()
  try {
    await signIn(page)
    await page.goto(`/k/serving.kserve.io/v1alpha2/llminferenceservices/n/default/${name}/edit`)
    await expect(page.getByRole('heading', { level: 1, name: 'Edit LLMInferenceService' })).toBeVisible({
      timeout: 20_000,
    })
    await page.getByRole('button', { name: 'Apply Flow control preset' }).click()
    await page.getByRole('tab', { name: 'Preview' }).click()
    await expect(page.getByText('Valid configuration')).toBeVisible()
    await expect(page.getByRole('region', { name: 'Request flow preview' })).toBeVisible()
    const flow = page.getByRole('list', { name: 'Request flow steps' })
    await expect(flow).toContainText('Flow control')
    await expect(flow).toContainText('Enabled')
    await expect(flow).toContainText('Scheduling profile')

    await page.getByRole('button', { name: 'Validate and save' }).click()
    await expect(page.getByText('Review and save')).toBeVisible({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('tab', { name: 'YAML' }).click()
    await expect(page.locator('pre').first()).toContainText('EndpointPickerConfig')
    await expect(page.locator('pre').first()).toContainText('flowControl')
  } finally {
    await request.delete(`${collection}/default/${name}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  }
})

test('shows the dependency graph of an InferenceService', async ({ page, request }) => {
  const suffix = Date.now()
  const name = `e2e-assembly-${suffix}`
  const deploymentName = `${name}-predictor`
  const podName = `${name}-pod`
  const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  const isvcCollection = '/api/v1/resources/serving.kserve.io/v1beta1/inferenceservices'
  const createdIsvc = await request.post(`${isvcCollection}?namespace=default`, {
    headers: authHeaders,
    data: {
      apiVersion: 'serving.kserve.io/v1beta1',
      kind: 'InferenceService',
      metadata: { name, namespace: 'default' },
      spec: { predictor: { model: { storageUri: 's3://models/assembly-demo' } } },
    },
  })
  expect(createdIsvc.ok()).toBeTruthy()
  const createdDeployment = await request.post('/api/v1/resources/apps/v1/deployments?namespace=default', {
    headers: authHeaders,
    data: {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata: { name: deploymentName, labels: { 'serving.kserve.io/inferenceservice': name } },
      spec: {
        selector: { matchLabels: { app: name } },
        template: {
          metadata: { labels: { app: name } },
          spec: { containers: [{ name: 'kserve-container', image: 'busybox' }] },
        },
      },
    },
  })
  expect(createdDeployment.ok()).toBeTruthy()
  const createdPod = await request.post('/api/v1/resources/core/v1/pods?namespace=default', {
    headers: authHeaders,
    data: {
      apiVersion: 'v1',
      kind: 'Pod',
      metadata: { name: podName, labels: { app: name } },
      spec: { containers: [{ name: 'kserve-container', image: 'busybox' }] },
    },
  })
  expect(createdPod.ok()).toBeTruthy()
  try {
    await signIn(page)
    await page.goto(`/k/serving.kserve.io/v1beta1/inferenceservices/n/default/${name}`)
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('tab', { name: 'Dependencies' }).click()
    await expect(page.getByRole('heading', { name: 'Dependency graph' })).toBeVisible()
    await expect(
      page.getByRole('region', { name: /Dependency graph of InferenceService/ }),
    ).toBeVisible()
    await expect(page.getByText('Gateway / routing CRDs')).toBeVisible()
    await page.getByText(/Accessible dependency table/).click()
    const parts = page.getByRole('table', { name: 'Dependency graph resources' })
    await expect(parts).toContainText(deploymentName)
    await expect(parts).toContainText(podName)
    await expect(parts).toContainText('kserve-container')
    await expect(page.getByText(/Deployment\/.* → Pod\//).first()).toBeVisible()
  } finally {
    await request.delete(`/api/v1/resources/core/v1/pods/default/${podName}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    await request.delete(`/api/v1/resources/apps/v1/deployments/default/${deploymentName}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    await request.delete(`${isvcCollection}/default/${name}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  }
})

test('creates a LocalModelNodeGroup with starters and selects it for a model cache', async ({ page, request }) => {
  const group = `e2e-group-${Date.now()}`
  try {
    await signIn(page)
    await page.locator('aside').getByRole('link', { name: 'LocalModelNodeGroup', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'LocalModelNodeGroup' })).toBeVisible()
    await page.getByRole('link', { name: 'Create LocalModelNodeGroup' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Create LocalModelNodeGroup' })).toBeVisible()
    await page.locator('#metadata-name').fill(group)
    await page.locator('#field-spec-storageLimit').fill('1Gi')
    await page.getByRole('button', { name: 'Insert PersistentVolumeClaim starter' }).click()
    await page.getByRole('button', { name: 'Insert Local PersistentVolume starter' }).click()
    await page.getByRole('button', { name: 'Validate and review' }).click()
    await expect(page.getByText('Review and create')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText('Validation passed.')).toBeVisible()
    await page.getByRole('button', { name: 'Create LocalModelNodeGroup' }).click()
    await expect(page.getByRole('heading', { level: 1, name: group })).toBeVisible({ timeout: 20_000 })

    await page.locator('aside').getByRole('link', { name: 'Model cache' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Local model cache' })).toBeVisible()
    const groups = page.getByRole('table', { name: 'LocalModel node groups' })
    await expect(groups.getByRole('row').filter({ hasText: group })).toBeVisible({ timeout: 20_000 })

    await page.goto('/k/serving.kserve.io/v1alpha1/localmodelcaches/new')
    await expect(page.getByRole('heading', { level: 1, name: 'Create LocalModelCache' })).toBeVisible()
    await page.getByRole('button', { name: 'Next' }).click()
    const nodeGroups = page.getByRole('combobox', { name: 'Node groups' })
    await nodeGroups.click()
    await page.getByRole('option', { name: group, exact: true }).click()
    await expect(page.getByRole('list', { name: 'Selected node groups' })).toContainText(group)
  } finally {
    await request.delete(`/api/v1/resources/serving.kserve.io/v1alpha1/localmodelnodegroups/-/${group}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  }
})


test('creates a reusable EPP configuration and selects it for an LLMInferenceService', async ({ page, request }) => {
  const stamp = Date.now()
  const eppName = `e2e-epp-config-${stamp}`
  const llmName = `e2e-epp-use-${stamp}`
  const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  const configCollection = '/api/v1/resources/serving.kserve.io/v1alpha2/llminferenceserviceconfigs'
  const llmCollection = '/api/v1/resources/serving.kserve.io/v1alpha2/llminferenceservices'
  try {
    await signIn(page)
    await page.locator('aside').getByRole('link', { name: 'Reusable EPP configurations' }).click()
    await expect(
      page.getByRole('heading', { level: 1, name: 'Reusable EPP configurations' }),
    ).toBeVisible()
    await page.getByRole('link', { name: 'Create reusable EPP' }).first().click()
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create reusable EPP configuration' }),
    ).toBeVisible()
    await page.locator('#metadata-name').fill(eppName)
    await page.getByRole('button', { name: 'Apply Flow control preset' }).click()
    await page.getByRole('button', { name: 'Validate and review' }).click()
    await expect(page.getByText('Review and create')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText('Validation passed.')).toBeVisible()
    await page.getByRole('button', { name: 'Create LLMInferenceServiceConfig' }).click()
    await expect(page.getByRole('heading', { level: 1, name: eppName })).toBeVisible({ timeout: 20_000 })

    await page.locator('aside').getByRole('link', { name: 'Reusable EPP configurations' }).click()
    const eppTable = page.getByRole('table', { name: 'Reusable EPP configurations' })
    await expect(eppTable.getByRole('link', { name: eppName })).toBeVisible({ timeout: 20_000 })

    const createdLlm = await request.post(`${llmCollection}?namespace=default`, {
      headers: authHeaders,
      data: {
        apiVersion: 'serving.kserve.io/v1alpha2',
        kind: 'LLMInferenceService',
        metadata: { name: llmName, namespace: 'default' },
        spec: { model: { uri: 'hf://demo/reusable-epp' }, replicas: 0 },
      },
    })
    expect(createdLlm.ok()).toBeTruthy()
    await page.goto(`/k/serving.kserve.io/v1alpha2/llminferenceservices/n/default/${llmName}/edit`)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Edit LLMInferenceService' }),
    ).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Add base configurations' }).click()
    const configRef = page.getByRole('combobox', { name: /^Configuration/ })
    await configRef.click()
    await configRef.fill(eppName)
    const option = page.getByRole('option', { name: new RegExp(`^${eppName}`) })
    await expect(option).toBeVisible({ timeout: 20_000 })
    await option.click()
    await expect(configRef).toHaveValue(eppName)
  } finally {
    await request.delete(`${llmCollection}/default/${llmName}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    await request.delete(`${configCollection}/default/${eppName}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  }
})

test('shows KernelCache resources and form when the cluster supports KernelCache', async ({ page }) => {
  await signIn(page)
  await page.locator('aside').getByRole('link', { name: 'Kernel cache' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Kernel cache' })).toBeVisible()
  if ((await page.getByRole('tab', { name: 'KernelCaches' }).count()) > 0) {
    await expect(page.getByRole('tab', { name: 'KernelCaches' })).toBeVisible()
    await page.getByRole('tab', { name: 'Captures' }).click()
    await expect(page.getByRole('tab', { name: 'Node groups' })).toBeVisible()
    await page.getByRole('tab', { name: 'Nodes' }).click()
    await expect(page.getByRole('tab', { name: 'Nodes' })).toBeVisible()
    await page.goto('/k/serving.kserve.io/v1alpha1/kernelcachenodegroups/new')
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create KernelCacheNodeGroup' }),
    ).toBeVisible()
    await expect(page.getByText('Node selection')).toBeVisible()
  } else {
    await expect(
      page.getByText('KernelCache is not installed in this cluster'),
    ).toBeVisible()
  }
})

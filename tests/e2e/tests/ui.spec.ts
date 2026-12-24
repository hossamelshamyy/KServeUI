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

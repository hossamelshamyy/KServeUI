// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { getBoilerplate } from './boilerplates'
import { toAjvSchema, validateResource } from './kubernetesSchema'
import { schemaAtPath, type JsonObject } from './schemaPath'

const schemaPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../schemas/kserve/0.21.0/llminferenceservices.v1alpha2.json',
)
const rootSchema = (
  JSON.parse(fs.readFileSync(schemaPath, 'utf8')) as { openAPIV3Schema: JsonObject }
).openAPIV3Schema

const starts: Record<string, string> = {
  podTemplate: 'spec.template',
  prefillPodTemplate: 'spec.prefill.template',
  workerPods: 'spec.worker',
  prefillWorkerPods: 'spec.prefill.worker',
  httpRouteSpec: 'spec.router.route.http.spec',
  inferencePoolSpec: 'spec.router.scheduler.pool.spec',
}

const localModelStarts: Record<string, string> = {
  localModelPersistentVolumeClaimSpec: 'spec.persistentVolumeClaimSpec',
  localModelPersistentVolumeSpec: 'spec.persistentVolumeSpec',
}

const kernelCacheStarts: Record<string, string> = {
  kernelCachePaths: 'spec.cachePaths',
}

describe('boilerplates', () => {
  it('provides a schema-valid starter for every JSON template field', () => {
    for (const [key, fieldPath] of Object.entries(starts)) {
      const value = getBoilerplate(key)
      expect(value, key).toBeDefined()
      const schema = schemaAtPath(rootSchema, fieldPath.split('.'))
      expect(schema, fieldPath).toBeDefined()
      const issues = validateResource(toAjvSchema(schema), value)
      expect(issues, `${key} at ${fieldPath}`).toEqual([])
    }
  })

  it('provides schema-valid LocalModel node group PV and PVC starters', () => {
    const nodeGroupSchema = JSON.parse(
      fs.readFileSync(
        schemaPath.replace(
          'llminferenceservices.v1alpha2.json',
          'localmodelnodegroups.v1alpha1.json',
        ),
        'utf8',
      ),
    ).openAPIV3Schema as JsonObject
    for (const [key, fieldPath] of Object.entries(localModelStarts)) {
      const value = getBoilerplate(key)
      expect(value, key).toBeDefined()
      const schema = schemaAtPath(nodeGroupSchema, fieldPath.split('.'))
      expect(schema, fieldPath).toBeDefined()
      expect(validateResource(toAjvSchema(schema), value), key).toEqual([])
    }
  })

  it('provides a schema-valid KernelCacheCapture cache paths starter', () => {
    const captureSchema = JSON.parse(
      fs.readFileSync(
        schemaPath.replace(
          'llminferenceservices.v1alpha2.json',
          'kernelcachecaptures.v1alpha1.json',
        ),
        'utf8',
      ),
    ).openAPIV3Schema as JsonObject
    for (const [key, fieldPath] of Object.entries(kernelCacheStarts)) {
      const value = getBoilerplate(key)
      expect(value, key).toBeDefined()
      const schema = schemaAtPath(captureSchema, fieldPath.split('.'))
      expect(schema, fieldPath).toBeDefined()
      expect(validateResource(toAjvSchema(schema), value), key).toEqual([])
    }
  })

  it('returns fresh copies and undefined for unknown keys', () => {
    const first = getBoilerplate('podTemplate') as { containers: { name: string }[] }
    first.containers[0].name = 'changed'
    const second = getBoilerplate('podTemplate') as { containers: { name: string }[] }
    expect(second.containers[0].name).toBe('main')
    expect(getBoilerplate('missing')).toBeUndefined()
    expect(getBoilerplate(undefined)).toBeUndefined()
  })
})

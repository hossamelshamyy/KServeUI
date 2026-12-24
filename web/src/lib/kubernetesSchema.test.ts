// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  compileResourceSchema,
  toAjvSchema,
  validateResource,
  type JsonObject,
} from './kubernetesSchema'

const schemaDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../schemas/kserve/0.21.0',
)

interface SchemaFile {
  kind: string
  version: string
  storage: boolean
  openAPIV3Schema: JsonObject
}

interface IndexFile {
  kserve: { tag: string; version: string }
  resources: { schema: string; kind: string; version: string; storage: boolean }[]
}

function loadIndex(): IndexFile {
  return JSON.parse(fs.readFileSync(path.join(schemaDir, 'index.json'), 'utf8')) as IndexFile
}

function loadSchema(file: string): SchemaFile {
  return JSON.parse(fs.readFileSync(path.join(schemaDir, file), 'utf8')) as SchemaFile
}

describe('toAjvSchema', () => {
  it('compiles every generated KServe schema with Ajv', () => {
    const index = loadIndex()
    expect(index.kserve.tag).toBe('v0.21.0')
    expect(index.resources.length).toBeGreaterThanOrEqual(12)

    for (const entry of index.resources) {
      const schema = loadSchema(entry.schema)
      const label = `${entry.kind} ${entry.version}`
      expect(schema.openAPIV3Schema, label).toBeTruthy()
      expect(() => compileResourceSchema(toAjvSchema(schema.openAPIV3Schema)), label).not.toThrow()
    }
  })

  it('rejects an InferenceService without a predictor', () => {
    const schema = loadSchema('inferenceservices.v1beta1.json')
    const issues = validateResource(toAjvSchema(schema.openAPIV3Schema), {
      apiVersion: 'serving.kserve.io/v1beta1',
      kind: 'InferenceService',
      metadata: { name: 'demo' },
      spec: {},
    })
    expect(issues.length).toBeGreaterThan(0)
    expect(issues.some((issue) => issue.path === '/spec' || issue.path.startsWith('/spec'))).toBe(
      true,
    )
  })

  it('accepts a minimal InferenceService', () => {
    const schema = loadSchema('inferenceservices.v1beta1.json')
    const issues = validateResource(toAjvSchema(schema.openAPIV3Schema), {
      apiVersion: 'serving.kserve.io/v1beta1',
      kind: 'InferenceService',
      metadata: { name: 'demo', namespace: 'default' },
      spec: {
        predictor: {
          model: {
            modelFormat: { name: 'sklearn' },
            storageUri: 's3://models/demo',
          },
        },
      },
    })
    expect(issues).toEqual([])
  })

  it('rewrites Kubernetes extensions for Ajv', () => {
    const schema = toAjvSchema({
      type: 'object',
      'x-kubernetes-group-version-kind': [{ group: '', kind: 'Thing' }],
      properties: {
        replicas: { 'x-kubernetes-int-or-string': true, type: 'string' },
        raw: { type: 'object', 'x-kubernetes-preserve-unknown-fields': true },
        note: { type: 'string', nullable: true },
        meta: { type: 'string', 'x-kubernetes-validations': [{ rule: 'true' }] },
      },
    })

    expect(schema['x-kubernetes-group-version-kind']).toBeUndefined()
    const props = schema.properties as Record<string, JsonObject>
    expect(props.replicas).toEqual({ anyOf: [{ type: 'integer' }, { type: 'string' }] })
    expect(props.raw.additionalProperties).toBe(true)
    expect(props.note.type).toEqual(['string', 'null'])
    expect(props.meta).toEqual({ type: 'string' })

    const validate = compileResourceSchema(schema)
    expect(validate({ replicas: 3, raw: { anything: true }, note: null })).toBe(true)
    expect(validate({ replicas: '3' })).toBe(true)
    expect(validate({ replicas: 1.5 })).toBe(false)
    expect(validate({} as unknown)).toBe(true)
  })
})

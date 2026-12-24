// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'

import {
  errorsByField,
  getAtPath,
  isRequiredAt,
  issueToPath,
  overlayPath,
  overlayPathExists,
  removeAtPath,
  schemaAtPath,
  setAtPath,
  type JsonObject,
} from './schemaPath'

describe('schema path helpers', () => {
  it('builds overlay paths with [] for array levels', () => {
    expect(overlayPath(['spec', 'baseRefs', 0, 'name'])).toBe('spec.baseRefs[].name')
    expect(overlayPath(['spec', 'replicas'])).toBe('spec.replicas')
    expect(overlayPath([])).toBe('')
  })

  it('gets, sets and removes nested values immutably', () => {
    const start: JsonObject = { spec: { existing: 'keep' } }
    const next = setAtPath(start, ['spec', 'predictor', 'model', 'modelFormat', 'name'], 'sklearn')
    expect(next).not.toBe(start)
    expect(getAtPath(next, ['spec', 'predictor', 'model', 'modelFormat', 'name'])).toBe('sklearn')
    expect(getAtPath(start, ['spec', 'predictor'])).toBeUndefined()

    const withArray = setAtPath(next, ['spec', 'baseRefs', 1, 'name'], 'config-b')
    expect(getAtPath(withArray, ['spec', 'baseRefs', 1, 'name'])).toBe('config-b')
    expect(getAtPath(withArray, ['spec', 'existing'])).toBe('keep')

    const removed = removeAtPath(withArray, ['spec', 'predictor', 'model', 'modelFormat', 'name'])
    expect(getAtPath(removed, ['spec', 'predictor', 'model', 'modelFormat'])).toEqual({})

    const cleared = setAtPath(withArray, ['spec', 'existing'], undefined)
    expect(getAtPath(cleared, ['spec', 'existing'])).toBeUndefined()
  })

  it('maps Ajv issues to the field path', () => {
    expect(issueToPath({ instancePath: '/spec/env/0/name', keyword: 'type' })).toBe(
      'spec.env.0.name',
    )
    expect(
      issueToPath({
        instancePath: '/spec',
        keyword: 'required',
        params: { missingProperty: 'predictor' },
      }),
    ).toBe('spec.predictor')
    expect(
      issueToPath({ instancePath: '', keyword: 'required', params: { missingProperty: 'spec' } }),
    ).toBe('spec')
    expect(
      issueToPath({
        instancePath: '/spec',
        keyword: 'additionalProperties',
        params: { additionalProperty: 'unknownField' },
      }),
    ).toBe('spec.unknownField')
  })

  it('groups server field errors by field path', () => {
    expect(
      errorsByField([
        { field: 'spec.unknownField', message: 'unknown field' },
        { field: '.spec.predictor.minReplicas', message: 'must be >= 0' },
        { field: 'spec.unknownField', message: 'duplicate' },
        { field: '', message: 'general' },
      ]),
    ).toEqual({
      'spec.unknownField': ['unknown field', 'duplicate'],
      'spec.predictor.minReplicas': ['must be >= 0'],
    })
  })

  it('resolves schemas and required flags', () => {
    const schema: JsonObject = {
      type: 'object',
      properties: {
        spec: {
          type: 'object',
          required: ['predictor'],
          properties: {
            predictor: {
              type: 'object',
              properties: { model: { type: 'object', properties: { name: { type: 'string' } } } },
            },
            baseRefs: {
              type: 'array',
              items: { type: 'object', properties: { name: { type: 'string' } } },
            },
          },
        },
      },
    }
    expect(isRequiredAt(schema, ['spec', 'predictor'])).toBe(true)
    expect(isRequiredAt(schema, ['spec', 'baseRefs'])).toBe(false)
    expect(schemaAtPath(schema, ['spec', 'baseRefs', 0, 'name'])).toEqual({ type: 'string' })
    expect(schemaAtPath(schema, ['spec', 'missing'])).toBeUndefined()

    expect(overlayPathExists(schema, 'spec.predictor.model.name', true)).toBe(true)
    expect(overlayPathExists(schema, 'spec.baseRefs[].name', true)).toBe(true)
    expect(overlayPathExists(schema, 'spec.baseRefs[].missing', true)).toBe(false)
    expect(overlayPathExists(schema, 'metadata.name', true)).toBe(true)
    expect(overlayPathExists(schema, 'metadata.namespace', false)).toBe(false)
    expect(overlayPathExists(schema, 'metadata.namespace', true)).toBe(true)
    expect(overlayPathExists(schema, 'metadata.other', true)).toBe(false)
  })
})

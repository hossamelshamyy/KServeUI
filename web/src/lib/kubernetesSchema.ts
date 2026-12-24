// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

/**
 * Client-side validation of Kubernetes resources without eval.
 *
 * CRD schemas are OpenAPI v3 with Kubernetes extensions. This module rewrites
 * the extensions (dropping x-kubernetes-* keywords, turning
 * x-kubernetes-int-or-string into "integer or string", and so on) and then
 * interprets the JSON Schema subset those CRDs actually use: type, properties,
 * required, additionalProperties, items, enum, anyOf, numeric bounds, string
 * lengths and patterns, array lengths and object property counts.
 *
 * No code is evaluated at runtime, so the strict Content Security Policy of
 * the app (script-src 'self') stays intact. Server-only rules such as CEL
 * (x-kubernetes-validations) are enforced by the API server during the
 * dry-run validation.
 */

export type JsonObject = Record<string, unknown>

const DROPPED_KEY_PREFIX = 'x-kubernetes-'
const MAP_KEYS = new Set(['properties', 'patternProperties', 'dependentSchemas'])
const SUBSCHEMA_KEYS = new Set(['items', 'not', 'if', 'then', 'else', 'contains', 'propertyNames'])
const SUBSCHEMA_ARRAY_KEYS = new Set(['allOf', 'anyOf', 'oneOf', 'prefixItems'])
const LITERAL_KEYS = new Set(['default', 'enum', 'example', 'examples', 'const'])

export interface ValidationIssue {
  path: string
  message: string
  keyword: string
}

export interface ValidationError {
  instancePath: string
  keyword: string
  message: string
  params?: Record<string, unknown>
}

export type ResourceValidator = ((value: unknown) => boolean) & {
  errors: ValidationError[] | null
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Converts a Kubernetes OpenAPI v3 schema into a plain JSON Schema. */
export function toAjvSchema(input: unknown): JsonObject {
  return transform(input)
}

function transform(input: unknown): JsonObject {
  if (!isObject(input)) {
    return {}
  }

  const intOrString = input['x-kubernetes-int-or-string'] === true
  const preserveUnknown = input['x-kubernetes-preserve-unknown-fields'] === true
  const nullable = input.nullable === true

  const out: JsonObject = {}
  for (const [key, value] of Object.entries(input)) {
    if (key.startsWith(DROPPED_KEY_PREFIX) || key === 'nullable') {
      continue
    }
    if (LITERAL_KEYS.has(key)) {
      out[key] = value
      continue
    }
    if (MAP_KEYS.has(key) && isObject(value)) {
      const mapped: JsonObject = {}
      for (const [name, subschema] of Object.entries(value)) {
        mapped[name] = transform(subschema)
      }
      out[key] = mapped
      continue
    }
    if (SUBSCHEMA_KEYS.has(key)) {
      out[key] = transform(value)
      continue
    }
    if (SUBSCHEMA_ARRAY_KEYS.has(key) && Array.isArray(value)) {
      out[key] = value.map(transform)
      continue
    }
    if (key === 'additionalProperties') {
      out[key] = typeof value === 'boolean' ? value : transform(value)
      continue
    }
    out[key] = value
  }

  if (intOrString) {
    delete out.type
    delete out.format
    out.anyOf = [{ type: 'integer' }, { type: 'string' }]
  }

  if (
    preserveUnknown &&
    (out.additionalProperties === undefined || out.additionalProperties === false)
  ) {
    out.additionalProperties = true
  }

  if (nullable) {
    applyNullable(out)
  }

  return out
}

function applyNullable(schema: JsonObject): void {
  if (Array.isArray(schema.enum) && !schema.enum.includes(null)) {
    schema.enum = [...schema.enum, null]
  }
  if (typeof schema.type === 'string') {
    schema.type = [schema.type, 'null']
  } else if (Array.isArray(schema.type) && !schema.type.includes('null')) {
    schema.type = [...schema.type, 'null']
  } else if (Array.isArray(schema.anyOf)) {
    schema.anyOf = [...schema.anyOf, { type: 'null' }]
  }
  // A schema without "type" already accepts null.
}

function escapePointer(segment: string): string {
  return segment.replace(/~/g, '~0').replace(/\//g, '~1')
}

function matchesType(value: unknown, type: string): boolean {
  switch (type) {
    case 'string':
      return typeof value === 'string'
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value)
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'boolean':
      return typeof value === 'boolean'
    case 'array':
      return Array.isArray(value)
    case 'object':
      return isObject(value)
    case 'null':
      return value === null
    default:
      return true
  }
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => deepEqual(item, b[index]))
  }
  if (isObject(a) && isObject(b)) {
    const keysA = Object.keys(a)
    const keysB = Object.keys(b)
    return (
      keysA.length === keysB.length && keysA.every((key) => key in b && deepEqual(a[key], b[key]))
    )
  }
  return false
}

const regexCache = new Map<string, RegExp | null>()

function compiledPattern(pattern: string): RegExp | null {
  if (regexCache.has(pattern)) {
    return regexCache.get(pattern) ?? null
  }
  try {
    const regex = new RegExp(pattern, 'u')
    regexCache.set(pattern, regex)
    return regex
  } catch {
    try {
      const regex = new RegExp(pattern)
      regexCache.set(pattern, regex)
      return regex
    } catch {
      // RE2-only syntax: leave the check to the API server.
      regexCache.set(pattern, null)
      return null
    }
  }
}

function checkValue(
  rawSchema: unknown,
  value: unknown,
  path: string,
  errors: ValidationError[],
): void {
  if (rawSchema === undefined || rawSchema === true) {
    return
  }
  if (rawSchema === false) {
    errors.push({ instancePath: path, keyword: 'false', message: 'is not allowed' })
    return
  }
  if (!isObject(rawSchema)) {
    return
  }
  const schema = rawSchema

  if (Array.isArray(schema.anyOf)) {
    const branches = schema.anyOf.filter(isObject)
    const matched = branches.some((branch) => {
      const branchErrors: ValidationError[] = []
      checkValue(branch, value, path, branchErrors)
      return branchErrors.length === 0
    })
    if (!matched) {
      errors.push({
        instancePath: path,
        keyword: 'anyOf',
        message: `must match at least one of the allowed types`,
      })
    }
  }

  if (typeof schema.type === 'string' || Array.isArray(schema.type)) {
    const types = (Array.isArray(schema.type) ? schema.type : [schema.type]).filter(
      (item): item is string => typeof item === 'string',
    )
    if (types.length > 0 && !types.some((type) => matchesType(value, type))) {
      errors.push({
        instancePath: path,
        keyword: 'type',
        message: `must be ${types.join(' or ')}`,
        params: { type: schema.type },
      })
      return
    }
  }

  if (Array.isArray(schema.enum) && !schema.enum.some((option) => deepEqual(option, value))) {
    errors.push({
      instancePath: path,
      keyword: 'enum',
      message: 'must be equal to one of the allowed values',
      params: { allowedValues: schema.enum },
    })
  }

  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      errors.push({
        instancePath: path,
        keyword: 'minimum',
        message: `must be >= ${schema.minimum}`,
        params: { comparison: '>=', limit: schema.minimum },
      })
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      errors.push({
        instancePath: path,
        keyword: 'maximum',
        message: `must be <= ${schema.maximum}`,
        params: { comparison: '<=', limit: schema.maximum },
      })
    }
  }

  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      errors.push({
        instancePath: path,
        keyword: 'minLength',
        message: `must NOT have fewer than ${schema.minLength} characters`,
        params: { limit: schema.minLength },
      })
    }
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
      errors.push({
        instancePath: path,
        keyword: 'maxLength',
        message: `must NOT have more than ${schema.maxLength} characters`,
        params: { limit: schema.maxLength },
      })
    }
    if (typeof schema.pattern === 'string') {
      const regex = compiledPattern(schema.pattern)
      if (regex && !regex.test(value)) {
        errors.push({
          instancePath: path,
          keyword: 'pattern',
          message: `must match pattern "${schema.pattern}"`,
          params: { pattern: schema.pattern },
        })
      }
    }
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      errors.push({
        instancePath: path,
        keyword: 'minItems',
        message: `must NOT have fewer than ${schema.minItems} items`,
        params: { limit: schema.minItems },
      })
    }
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
      errors.push({
        instancePath: path,
        keyword: 'maxItems',
        message: `must NOT have more than ${schema.maxItems} items`,
        params: { limit: schema.maxItems },
      })
    }
    if (isObject(schema.items)) {
      value.forEach((item, index) => {
        checkValue(schema.items, item, `${path}/${index}`, errors)
      })
    }
  }

  if (isObject(value)) {
    const properties = isObject(schema.properties) ? schema.properties : {}
    if (
      typeof schema.minProperties === 'number' &&
      Object.keys(value).length < schema.minProperties
    ) {
      errors.push({
        instancePath: path,
        keyword: 'minProperties',
        message: `must NOT have fewer than ${schema.minProperties} properties`,
        params: { limit: schema.minProperties },
      })
    }
    if (
      typeof schema.maxProperties === 'number' &&
      Object.keys(value).length > schema.maxProperties
    ) {
      errors.push({
        instancePath: path,
        keyword: 'maxProperties',
        message: `must NOT have more than ${schema.maxProperties} properties`,
        params: { limit: schema.maxProperties },
      })
    }
    if (Array.isArray(schema.required)) {
      for (const name of schema.required) {
        if (typeof name === 'string' && !(name in value)) {
          errors.push({
            instancePath: path,
            keyword: 'required',
            message: `must have required property '${name}'`,
            params: { missingProperty: name },
          })
        }
      }
    }
    for (const [key, propertyValue] of Object.entries(value)) {
      const childPath = `${path}/${escapePointer(key)}`
      if (key in properties) {
        checkValue(properties[key], propertyValue, childPath, errors)
        continue
      }
      if (schema.additionalProperties === false) {
        errors.push({
          instancePath: path,
          keyword: 'additionalProperties',
          message: 'must NOT have additional properties',
          params: { additionalProperty: key },
        })
      } else if (isObject(schema.additionalProperties)) {
        checkValue(schema.additionalProperties, propertyValue, childPath, errors)
      }
    }
  }
}

/**
 * Compiles a converted schema into a reusable validator. The returned function
 * sets .errors after each call, mirroring the Ajv interface the form uses.
 */
export function compileResourceSchema(schema: JsonObject): ResourceValidator {
  const validate = ((value: unknown) => {
    const errors: ValidationError[] = []
    checkValue(schema, value, '', errors)
    validate.errors = errors.length > 0 ? errors : null
    return errors.length === 0
  }) as ResourceValidator
  validate.errors = null
  return validate
}

/** Validates a resource and returns human-readable issues (empty when valid). */
export function validateResource(schema: JsonObject, value: unknown): ValidationIssue[] {
  const validate = compileResourceSchema(schema)
  if (validate(value)) {
    return []
  }
  return (validate.errors ?? []).map((error) => ({
    path: error.instancePath === '' ? '/' : error.instancePath,
    message: error.message,
    keyword: error.keyword,
  }))
}

// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

export type PathSegment = string | number
export type JsonObject = Record<string, unknown>

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Dot-separated path used in form errors and overlays, without array indices. */
export function dotPath(path: PathSegment[]): string {
  return path.join('.')
}

/**
 * Overlay path notation: array levels are written as [] after the property,
 * for example spec.baseRefs[].name.
 */
export function overlayPath(path: PathSegment[]): string {
  let out = ''
  for (const segment of path) {
    if (typeof segment === 'number') {
      out += '[]'
    } else {
      out += out === '' ? segment : `.${segment}`
    }
  }
  return out
}

export function parseOverlayPath(path: string): string[] {
  return path.split('.')
}

export function getAtPath(root: unknown, path: PathSegment[]): unknown {
  let current: unknown = root
  for (const segment of path) {
    if (Array.isArray(current)) {
      current = current[Number(segment)]
    } else if (isJsonObject(current)) {
      current = current[segment]
    } else {
      return undefined
    }
    if (current === undefined) {
      return undefined
    }
  }
  return current
}

/**
 * Immutable set. Missing objects and arrays along the path are created, so a
 * form can write spec.predictor.model.resources.limits even when nothing
 * under spec exists yet. Setting undefined deletes the value.
 */
export function setAtPath<T>(root: T, path: PathSegment[], value: unknown): T {
  if (path.length === 0) {
    return value as T
  }
  const [head, ...rest] = path
  if (typeof head === 'number') {
    const array = Array.isArray(root) ? [...root] : []
    const nextValue = setAtPath(array[head], rest, value)
    if (nextValue === undefined) {
      array.splice(head, 1)
    } else {
      array[head] = nextValue
    }
    return array as T
  }
  const object: JsonObject = isJsonObject(root) ? { ...root } : {}
  const nextValue = setAtPath(object[head], rest, value)
  if (nextValue === undefined) {
    delete object[head]
  } else {
    object[head] = nextValue
  }
  return object as T
}

/** Removes a value at path (used when a field is cleared). */
export function removeAtPath<T>(root: T, path: PathSegment[]): T {
  return setAtPath(root, path, undefined)
}

/** Converts a JSON pointer from Ajv (/spec/env/0/name) to a dot path. */
export function pointerToDot(pointer: string): string {
  if (!pointer) {
    return ''
  }
  return pointer
    .split('/')
    .slice(1)
    .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'))
    .join('.')
}

interface AjvLikeError {
  instancePath?: string
  keyword?: string
  params?: Record<string, unknown>
}

/** Maps an Ajv error to the dot path of the field that should show it. */
export function issueToPath(error: AjvLikeError): string {
  const base = pointerToDot(error.instancePath ?? '')
  if (error.keyword === 'required' && typeof error.params?.missingProperty === 'string') {
    const property = error.params.missingProperty
    return base === '' ? property : `${base}.${property}`
  }
  if (
    error.keyword === 'additionalProperties' &&
    typeof error.params?.additionalProperty === 'string'
  ) {
    const property = error.params.additionalProperty
    return base === '' ? property : `${base}.${property}`
  }
  return base
}

/** Converts server field errors (spec.x) to the form's error map. */
export function errorsByField(
  fieldErrors: { field?: string; message: string }[] | undefined,
): Record<string, string[]> {
  const result: Record<string, string[]> = {}
  for (const item of fieldErrors ?? []) {
    const field = (item.field ?? '').replace(/^[./]+/, '')
    if (field === '') {
      continue
    }
    result[field] = [...(result[field] ?? []), item.message]
  }
  return result
}

/** The schema of a value inside an OpenAPI schema (properties and items). */
export function schemaAtPath(root: JsonObject, path: PathSegment[]): JsonObject | undefined {
  let current: JsonObject | undefined = root
  for (const segment of path) {
    if (!current) {
      return undefined
    }
    if (typeof segment === 'number') {
      current = isJsonObject(current.items) ? current.items : undefined
      continue
    }
    const properties = isJsonObject(current.properties) ? current.properties : undefined
    const property = properties?.[segment]
    if (isJsonObject(property)) {
      current = property
      continue
    }
    return undefined
  }
  return current
}

/** Whether the parent schema marks the property at path as required. */
export function isRequiredAt(root: JsonObject, path: PathSegment[]): boolean {
  if (path.length === 0) {
    return false
  }
  const parent = schemaAtPath(root, path.slice(0, -1))
  const required = parent?.required
  const name = path[path.length - 1]
  return Array.isArray(required) && required.includes(name)
}

/**
 * Checks that an overlay path exists in a resource schema. metadata paths
 * are always accepted (name, labels, annotations, and namespace for namespaced
 * resources) because the CRD schema leaves metadata open.
 */
export function overlayPathExists(schema: JsonObject, path: string, namespaced: boolean): boolean {
  if (path === 'metadata.name' || path === 'metadata.labels' || path === 'metadata.annotations') {
    return true
  }
  if (path === 'metadata.namespace') {
    return namespaced
  }
  if (path.startsWith('metadata.')) {
    return false
  }
  const tokens = path.match(/[^.[\]]+|\[\]/g) ?? []
  let current: JsonObject | undefined = schema
  for (const token of tokens) {
    if (!current) {
      return false
    }
    if (token === '[]') {
      current = isJsonObject(current.items) ? current.items : undefined
      continue
    }
    const properties = isJsonObject(current.properties) ? current.properties : undefined
    const property = properties?.[token]
    if (isJsonObject(property)) {
      current = property
      continue
    }
    return false
  }
  return Boolean(current)
}

/** Humanizes a field name for labels when the overlay has no label. */
export function humanize(name: string): string {
  const spaced = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
  if (spaced === '') {
    return name
  }
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export function schemaType(schema: JsonObject | undefined): string {
  if (!schema) {
    return 'unknown'
  }
  if (schema['x-kubernetes-int-or-string'] === true) {
    return 'int-or-string'
  }
  const type = schema.type
  if (typeof type === 'string') {
    return type
  }
  if (Array.isArray(type)) {
    const first = type.find((item) => item !== 'null')
    return typeof first === 'string' ? first : 'unknown'
  }
  if (Array.isArray(schema.anyOf)) {
    const types = schema.anyOf
      .map((item) => (isJsonObject(item) && typeof item.type === 'string' ? item.type : ''))
      .filter(Boolean)
    if (types.length === 2 && types.includes('string') && types.includes('integer')) {
      return 'int-or-string'
    }
  }
  if (isJsonObject(schema.properties)) {
    return 'object'
  }
  return 'unknown'
}

export function schemaProperties(schema: JsonObject | undefined): Record<string, JsonObject> {
  if (!schema || !isJsonObject(schema.properties)) {
    return {}
  }
  const out: Record<string, JsonObject> = {}
  for (const [key, value] of Object.entries(schema.properties)) {
    if (isJsonObject(value)) {
      out[key] = value
    }
  }
  return out
}

export function schemaRequired(schema: JsonObject | undefined): string[] {
  return Array.isArray(schema?.required)
    ? (schema.required as unknown[]).filter((item): item is string => typeof item === 'string')
    : []
}

// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import type { JsonObject } from './schemaPath'
import { overlayPathExists } from './schemaPath'
import { overlays } from './overlays'

const schemaDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../schemas/kserve/0.21.0',
)

interface SchemaFile {
  kind: string
  version: string
  scope: string
  storage: boolean
  openAPIV3Schema: JsonObject
}

interface IndexFile {
  resources: { kind: string; version: string; schema: string; storage: boolean; scope: string }[]
}

function schemasByKind(): Map<string, { schema: SchemaFile; namespaced: boolean }> {
  const index = JSON.parse(fs.readFileSync(path.join(schemaDir, 'index.json'), 'utf8')) as IndexFile
  const byKind = new Map<string, { schema: SchemaFile; namespaced: boolean }>()
  for (const entry of index.resources) {
    if (!entry.storage) {
      continue
    }
    const schema = JSON.parse(
      fs.readFileSync(path.join(schemaDir, entry.schema), 'utf8'),
    ) as SchemaFile
    byKind.set(entry.kind, { schema, namespaced: entry.scope !== 'Cluster' })
  }
  return byKind
}

describe('overlays', () => {
  it('has an overlay for every KServe resource kind', () => {
    const kinds = schemasByKind()
    expect(kinds.size).toBe(16)
    for (const kind of kinds.keys()) {
      expect(overlays[kind], `overlay for ${kind}`).toBeDefined()
      expect(overlays[kind].kind).toBe(kind)
    }
  })

  it('refers only to fields that exist in the generated schema', () => {
    const kinds = schemasByKind()
    const problems: string[] = []
    for (const [kind, overlay] of Object.entries(overlays)) {
      const resource = kinds.get(kind)
      if (!resource) {
        problems.push(`${kind}: no generated schema`)
        continue
      }
      if (overlay.metricsAnnotations && !resource.namespaced) {
        problems.push(`${kind}: metricsAnnotations on a cluster-scoped kind`)
      }
      const sectionIds = new Set(overlay.sections.map((section) => section.id))
      const check = (where: string, fieldPath: string) => {
        if (!overlayPathExists(resource.schema.openAPIV3Schema, fieldPath, resource.namespaced)) {
          problems.push(`${kind} ${where}: ${fieldPath}`)
        }
      }
      for (const section of overlay.sections) {
        for (const fieldPath of section.fields) {
          check(`section ${section.id}`, fieldPath)
        }
      }
      for (const [fieldPath, field] of Object.entries(overlay.fields)) {
        if (field.hidden) {
          continue
        }
        check('fields', fieldPath)
      }
      for (const step of overlay.steps ?? []) {
        for (const sectionId of step.sections) {
          if (!sectionIds.has(sectionId)) {
            problems.push(`${kind} step ${step.id}: unknown section ${sectionId}`)
          }
        }
      }
    }
    expect(problems).toEqual([])
  })
})

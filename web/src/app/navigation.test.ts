// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'

import type { Catalog, CatalogResource, Discovery } from '@/api/types'
import { buildNavigation } from './navigation'

function resource(
  kind: string,
  group: string,
  name: string,
  section: string,
  kserve: boolean,
): CatalogResource {
  return { group, version: 'v1', kind, resource: name, section, kserve }
}

const catalog: Catalog = {
  kserveVersion: 'v0.21.0',
  sourceCommit: 'abc',
  sections: [
    {
      id: 'model-serving',
      title: 'Model serving',
      resources: [
        resource(
          'InferenceService',
          'serving.kserve.io',
          'inferenceservices',
          'model-serving',
          true,
        ),
        resource('TrainedModel', 'serving.kserve.io', 'trainedmodels', 'model-serving', true),
      ],
    },
    {
      id: 'networking',
      title: 'Networking',
      resources: [
        resource('Service', 'core', 'services', 'networking', false),
        resource('Service', 'serving.knative.dev', 'services', 'networking', false),
      ],
    },
  ],
}

const discovery: Discovery = {
  resources: [
    {
      group: 'serving.kserve.io',
      version: 'v1beta1',
      resource: 'inferenceservices',
      kind: 'InferenceService',
      namespaced: true,
    },
    { group: 'core', version: 'v1', resource: 'services', kind: 'Service', namespaced: true },
    {
      group: 'serving.knative.dev',
      version: 'v1',
      resource: 'services',
      kind: 'Service',
      namespaced: true,
    },
    // Not in the catalog: must not appear in navigation.
    { group: 'core', version: 'v1', resource: 'configmaps', kind: 'ConfigMap', namespaced: true },
  ],
}

describe('buildNavigation', () => {
  it('keeps only resources the cluster serves', () => {
    const sections = buildNavigation(catalog, discovery)
    expect(sections.map((section) => section.id)).toEqual(['model-serving', 'networking'])
    expect(sections[0].items.map((item) => item.resource)).toEqual(['inferenceservices'])
    expect(sections[0].items[0]).toMatchObject({
      group: 'serving.kserve.io',
      version: 'v1beta1',
      kserve: true,
    })
  })

  it('uses the discovered version and disambiguates duplicate labels', () => {
    const sections = buildNavigation(catalog, discovery)
    expect(sections[1].items.map((item) => item.label)).toEqual([
      'Service (core)',
      'Service (serving.knative.dev)',
    ])
  })

  it('returns nothing while the discovery data is missing', () => {
    expect(buildNavigation(catalog, undefined)).toEqual([])
    expect(buildNavigation(undefined, discovery)).toEqual([])
  })
})

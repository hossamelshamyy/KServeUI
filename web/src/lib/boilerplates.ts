// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

/** Starter templates for JSON-only fields in KServe forms. */

export interface Boilerplate {
  label: string
  description: string
  create: () => unknown
}

const podTemplate = (): unknown => ({
  containers: [
    {
      name: 'main',
      image: 'ghcr.io/llm-d/llm-d-cuda:v0.9.0',
      resources: {
        requests: {
          cpu: '1',
          memory: '4Gi',
        },
      },
    },
  ],
})

const workerPods = (): unknown => ({
  containers: [
    {
      name: 'worker',
      image: 'ghcr.io/llm-d/llm-d-cuda:v0.9.0',
      resources: {
        requests: {
          cpu: '1',
          memory: '4Gi',
        },
      },
    },
  ],
})

const httpRouteSpec = (): unknown => ({
  parentRefs: [
    {
      name: 'my-gateway',
      namespace: 'default',
    },
  ],
  hostnames: ['llm.example.com'],
  rules: [
    {
      matches: [
        {
          path: {
            type: 'PathPrefix',
            value: '/',
          },
        },
      ],
      backendRefs: [
        {
          name: 'my-inference-service',
          port: 8000,
        },
      ],
    },
  ],
})

const localModelPersistentVolumeClaimSpec = (): unknown => ({
  accessModes: ['ReadWriteOnce'],
  storageClassName: 'standard',
  resources: {
    requests: {
      storage: '1Gi',
    },
  },
})

const localModelPersistentVolumeSpec = (): unknown => ({
  capacity: {
    storage: '1Gi',
  },
  accessModes: ['ReadWriteOnce'],
  storageClassName: 'standard',
  persistentVolumeReclaimPolicy: 'Delete',
  local: {
    path: '/models',
  },
  nodeAffinity: {
    required: {
      nodeSelectorTerms: [
        {
          matchExpressions: [
            {
              key: 'kubernetes.io/hostname',
              operator: 'In',
              values: ['worker-node-1'],
            },
          ],
        },
      ],
    },
  },
})

const inferencePoolSpec = (): unknown => ({
  appProtocol: 'http',
  endpointPickerRef: {
    name: 'my-endpoint-picker',
    kind: 'Service',
    port: {
      number: 9002,
    },
  },
  selector: {
    matchLabels: {
      'app.kubernetes.io/part-of': 'llminferenceservice',
    },
  },
  targetPorts: [{ number: 8000 }],
})

const kernelCachePaths = (): unknown => [
  {
    containerName: 'main',
    containerPath: '/root/.cache',
    ociPath: 'io.vllm.cache',
  },
]

export const boilerplates: Record<string, Boilerplate> = {
  podTemplate: {
    label: 'Pod template starter',
    description: 'A pod template with one main container and resource requests.',
    create: podTemplate,
  },
  prefillPodTemplate: {
    label: 'Prefill pod template starter',
    description: 'A prefill pod template with one main container and resource requests.',
    create: podTemplate,
  },
  workerPods: {
    label: 'Worker pods starter',
    description: 'A worker pod template with one worker container and resource requests.',
    create: workerPods,
  },
  prefillWorkerPods: {
    label: 'Prefill worker starter',
    description: 'A prefill worker pod template with one worker container.',
    create: workerPods,
  },
  httpRouteSpec: {
    label: 'HTTPRoute spec starter',
    description: 'A minimal HTTPRoute spec with a parent gateway, hostname and backend.',
    create: httpRouteSpec,
  },
  inferencePoolSpec: {
    label: 'InferencePool spec starter',
    description: 'A minimal InferencePool spec with a selector, endpoint picker and target port.',
    create: inferencePoolSpec,
  },
  localModelPersistentVolumeClaimSpec: {
    label: 'PersistentVolumeClaim starter',
    description: 'A ReadWriteOnce PVC with a 1Gi storage request and the standard storage class.',
    create: localModelPersistentVolumeClaimSpec,
  },
  localModelPersistentVolumeSpec: {
    label: 'Local PersistentVolume starter',
    description:
      'A local hostPath volume with a node affinity placeholder, 1Gi capacity and Delete reclaim policy.',
    create: localModelPersistentVolumeSpec,
  },
  kernelCachePaths: {
    label: 'Kernel cache paths starter',
    description:
      'One vLLM cache mount: main container /root/.cache mapped to OCI path io.vllm.cache.',
    create: kernelCachePaths,
  },
}

/** Returns a fresh copy of a starter template, or undefined for an unknown key. */
export function getBoilerplate(key: string | undefined): unknown {
  if (!key) {
    return undefined
  }
  const template = boilerplates[key]
  return template ? template.create() : undefined
}

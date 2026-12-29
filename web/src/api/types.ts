// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import type { components } from './generated/schema'

type Schemas = components['schemas']

export type UiConfig = Schemas['Config']
export type Catalog = Schemas['Catalog']
export type CatalogResource = Schemas['CatalogResource']
export type CatalogSection = Catalog['sections'][number]
export type CatalogSectionResource = CatalogSection['resources'][number]
export type Verification = Schemas['AuthVerifyResponse']
export type ResourceRule = Schemas['ResourceRule']
export type NonResourceRule = Schemas['NonResourceRule']
export type ClusterChecks = Schemas['ClusterChecks']
export type ClusterCheck = ClusterChecks['checks'][number]
export type OwnedResources = Schemas['OwnedResources']
export type OwnedGraph = Schemas['OwnedGraph']
export type GraphNode = Schemas['GraphNode']
export type GraphEdge = Schemas['GraphEdge']
export type GraphContainer = Schemas['GraphContainer']
export type CRDList = Schemas['CRDList']
export type CRDInfo = Schemas['CRDInfo']
export type DashboardOverview = Schemas['DashboardOverview']
export type ResourceHealth = Schemas['ResourceHealth']
export type WorkloadSummary = Schemas['WorkloadSummary']
export type EventSummary = Schemas['EventSummary']
export type CacheSummary = Schemas['CacheSummary']
export type QuotaUsage = Schemas['QuotaUsage']
export type DashboardInsight = Schemas['Insight']
export type NameCount = Schemas['NameCount']
export type VersionInfo = Schemas['Version']
export type Discovery = Schemas['Discovery']
export type DiscoveredResource = Schemas['DiscoveredResource']
export type ApiStatus = Schemas['Status']
export type OpenAPISchema = Schemas['Schema']
export type ReferenceResult = Schemas['ReferenceResult']
export type ReferenceOption = NonNullable<ReferenceResult['options']>[number]
export type Capacity = Schemas['Capacity']
export type Allocations = Schemas['Allocations']
export type CapacityResource = Capacity['resources'][number]
export type Quotas = Schemas['Quotas']
export type ValidateRequest = Schemas['ValidateRequest']
export type ValidateResult = Schemas['ValidateResult']
export type PlaygroundRequest = Schemas['PlaygroundRequest']
export type PlaygroundResponse = Schemas['PlaygroundResponse']
export type MetricsStatus = Schemas['MetricsStatus']
export type Placement = Schemas['Placement']
export type PlacementNode = Placement['nodes'][number]
export type PlacementLabel = Placement['labels'][number]
export type PlacementTaintValue = Placement['taints'][number]
export type RecreateWorkloadRef = Schemas['RecreateWorkloadRef']
export type RecreateWorkloadsRequest = Schemas['RecreateWorkloadsRequest']
export type RecreateWorkloadsResponse = Schemas['RecreateWorkloadsResponse']

export interface PrometheusSample {
  metric?: Record<string, string>
  value?: [number, string]
  values?: [number, string][]
}

export interface PrometheusResponse {
  status?: string
  errorType?: string
  error?: string
  data?: {
    resultType?: string
    result?: PrometheusSample[]
  }
}

export interface OwnerReference {
  apiVersion?: string
  kind?: string
  name?: string
  uid?: string
  controller?: boolean
}

export interface KubeMetadata {
  name?: string
  namespace?: string
  uid?: string
  resourceVersion?: string
  generation?: number
  creationTimestamp?: string
  deletionTimestamp?: string
  labels?: Record<string, string>
  annotations?: Record<string, string>
  ownerReferences?: OwnerReference[]
}

export interface Condition {
  type?: string
  status?: string
  reason?: string
  message?: string
  lastTransitionTime?: string
  severity?: string
}

/** A Kubernetes object. Known fields are typed; the rest stays accessible. */
export interface KubeResource {
  apiVersion?: string
  kind?: string
  metadata?: KubeMetadata
  spec?: Record<string, unknown>
  status?: Record<string, unknown>
  [key: string]: unknown
}

export interface KubeList {
  apiVersion?: string
  kind?: string
  metadata?: Record<string, unknown>
  items?: KubeResource[]
}

export interface Gvr {
  group: string
  version: string
  resource: string
}

export interface ResourceIdentity extends Gvr {
  namespace: string
  name: string
}

/** The path segment for an API group: "core" stands for the core group. */
export function groupSegment(group: string): string {
  return group === '' ? 'core' : group
}

/** The path segment for a namespace: "-" stands for cluster scope. */
export function namespaceSegment(namespace: string): string {
  return namespace === '' ? '-' : namespace
}

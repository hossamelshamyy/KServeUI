// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package integration

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	appsv1 "k8s.io/api/apps/v1"
	corev1 "k8s.io/api/core/v1"
	rbacv1 "k8s.io/api/rbac/v1"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	"k8s.io/apimachinery/pkg/api/resource"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/client-go/dynamic"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/rest"
	"sigs.k8s.io/controller-runtime/pkg/envtest"

	"github.com/hossamelshamyy/KServeUI/internal/api"
	"github.com/hossamelshamyy/KServeUI/internal/version"
)

const (
	adminToken  = "test-admin-token"
	nobodyToken = "test-nobody-token"
	kserveAPI   = "/api/v1/resources/serving.kserve.io"
)

func TestAPI(t *testing.T) {
	crdDir, err := filepath.Abs("../../schemas/kserve/0.21.0/crds")
	if err != nil {
		t.Fatalf("resolve CRD dir: %v", err)
	}
	if _, err := os.Stat(crdDir); err != nil {
		t.Fatalf("KServe CRDs not found at %s; run make gen-crds: %v", crdDir, err)
	}

	tokenFile := filepath.Join(t.TempDir(), "tokens.csv")
	content := fmt.Sprintf("%s,admin,admin-uid,system:masters\n%s,nobody,nobody-uid\n", adminToken, nobodyToken)
	if err := os.WriteFile(tokenFile, []byte(content), 0o600); err != nil {
		t.Fatalf("write token file: %v", err)
	}

	env := &envtest.Environment{
		CRDDirectoryPaths:     []string{crdDir},
		ErrorIfCRDPathMissing: true,
	}
	env.ControlPlane.GetAPIServer().Configure().Set("token-auth-file", tokenFile)

	cfg, err := env.Start()
	if err != nil {
		t.Fatalf("start envtest: %v", err)
	}
	t.Cleanup(func() {
		if err := env.Stop(); err != nil {
			t.Logf("stop envtest: %v", err)
		}
	})

	grantBasicUser(t, cfg, "nobody")

	handler, err := api.NewRouter(api.Options{
		WebDir:          t.TempDir(),
		Logger:          quietLogger(),
		BaseConfig:      cfg,
		KserveNamespace: "kserve",
		Version:         version.Info{Version: "0.21.0", KServeVersion: "v0.21.0"},
	})
	if err != nil {
		t.Fatalf("NewRouter: %v", err)
	}
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)

	admin := &client{t: t, base: srv.URL, http: srv.Client(), token: adminToken}
	nobody := &client{t: t, base: srv.URL, http: srv.Client(), token: nobodyToken}
	anonymous := &client{t: t, base: srv.URL, http: srv.Client()}

	t.Run("config is public", func(t *testing.T) {
		status, body := anonymous.request(http.MethodGet, "/api/v1/config", nil, nil)
		if status != http.StatusOK {
			t.Fatalf("status = %d, body = %s", status, body)
		}
		var cfg struct {
			UIVersion     string `json:"uiVersion"`
			KServeVersion string `json:"kserveVersion"`
		}
		if err := json.Unmarshal(body, &cfg); err != nil {
			t.Fatalf("decode config: %v", err)
		}
		if cfg.UIVersion != "0.21.0" || cfg.KServeVersion != "v0.21.0" {
			t.Fatalf("config = %+v", cfg)
		}
	})

	t.Run("missing token is 401", func(t *testing.T) {
		status, body := anonymous.request(http.MethodGet, kserveAPI+"/v1beta1/inferenceservices", nil, nil)
		assertStatus(t, status, body, http.StatusUnauthorized)
	})

	t.Run("invalid token is 401", func(t *testing.T) {
		headers := map[string]string{"Authorization": "Bearer not-a-real-token"}
		status, body := anonymous.request(http.MethodPost, "/api/v1/auth/verify", nil, headers)
		assertStatus(t, status, body, http.StatusUnauthorized)
	})

	t.Run("verify returns identity and rules", func(t *testing.T) {
		status, body := admin.post("/api/v1/auth/verify", nil)
		if status != http.StatusOK {
			t.Fatalf("status = %d, body = %s", status, body)
		}
		var verify struct {
			User struct {
				Username string   `json:"username"`
				Groups   []string `json:"groups"`
			} `json:"user"`
			ResourceRules []map[string]any `json:"resourceRules"`
		}
		if err := json.Unmarshal(body, &verify); err != nil {
			t.Fatalf("decode verify response: %v", err)
		}
		if verify.User.Username != "admin" {
			t.Fatalf("username = %q, want admin", verify.User.Username)
		}
		if !contains(verify.User.Groups, "system:masters") {
			t.Fatalf("groups = %v, want system:masters", verify.User.Groups)
		}
		if len(verify.ResourceRules) == 0 {
			t.Fatal("resourceRules is empty for an admin user")
		}

		status, body = nobody.post("/api/v1/auth/verify", nil)
		if status != http.StatusOK {
			t.Fatalf("nobody verify status = %d, body = %s", status, body)
		}
	})

	t.Run("permission denied is passed through", func(t *testing.T) {
		status, body := nobody.request(http.MethodGet, kserveAPI+"/v1beta1/inferenceservices", nil, nil)
		assertStatus(t, status, body, http.StatusForbidden)
		if !strings.Contains(string(body), "forbidden") && !strings.Contains(string(body), "Forbidden") {
			t.Fatalf("body = %s, want a forbidden message from the API server", body)
		}
	})

	t.Run("list empty", func(t *testing.T) {
		status, body := admin.get(kserveAPI + "/v1beta1/inferenceservices")
		if status != http.StatusOK {
			t.Fatalf("status = %d, body = %s", status, body)
		}
		var list struct {
			APIVersion string           `json:"apiVersion"`
			Kind       string           `json:"kind"`
			Items      []map[string]any `json:"items"`
		}
		if err := json.Unmarshal(body, &list); err != nil {
			t.Fatalf("decode list: %v", err)
		}
		if list.APIVersion != "serving.kserve.io/v1beta1" || list.Kind != "InferenceServiceList" {
			t.Fatalf("list type = %s %s", list.APIVersion, list.Kind)
		}
		if list.Items == nil || len(list.Items) != 0 {
			t.Fatalf("items = %v, want an empty array", list.Items)
		}
	})

	t.Run("dry-run create returns server object and does not persist", func(t *testing.T) {
		status, body := admin.post(kserveAPI+"/v1beta1/inferenceservices?namespace=default&dryRun=All", isvc("dry-run-isvc"))
		if status != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", status, body)
		}
		var obj map[string]any
		if err := json.Unmarshal(body, &obj); err != nil {
			t.Fatalf("decode: %v", err)
		}
		meta := obj["metadata"].(map[string]any)
		if meta["name"] != "dry-run-isvc" || meta["namespace"] != "default" {
			t.Fatalf("metadata = %v", meta)
		}
		if obj["apiVersion"] != "serving.kserve.io/v1beta1" || obj["kind"] != "InferenceService" {
			t.Fatalf("type = %v %v", obj["apiVersion"], obj["kind"])
		}
		if meta["generation"] == nil {
			t.Fatalf("server did not set metadata.generation: %v", meta)
		}

		status, body = admin.get(kserveAPI + "/v1beta1/inferenceservices/default/dry-run-isvc")
		assertStatus(t, status, body, http.StatusNotFound)
	})

	t.Run("strict field validation rejects unknown fields", func(t *testing.T) {
		raw := []byte(`{"apiVersion":"serving.kserve.io/v1beta1","kind":"InferenceService","metadata":{"name":"bad-isvc"},"spec":{"predictor":{"model":{"modelFormat":{"name":"sklearn"}}},"unknownField":true}}`)
		status, body := admin.request(http.MethodPost, kserveAPI+"/v1beta1/inferenceservices?namespace=default", raw, map[string]string{"Content-Type": "application/json"})
		assertStatus(t, status, body, http.StatusBadRequest)
		if !strings.Contains(string(body), "unknown field") {
			t.Fatalf("body = %s, want an unknown field error", body)
		}
	})

	t.Run("create, read, update, patch, list, delete", func(t *testing.T) {
		status, body := admin.post(kserveAPI+"/v1beta1/inferenceservices?namespace=default", isvc("demo-isvc"))
		if status != http.StatusCreated {
			t.Fatalf("create status = %d, body = %s", status, body)
		}
		var created map[string]any
		if err := json.Unmarshal(body, &created); err != nil {
			t.Fatalf("decode created: %v", err)
		}
		if created["metadata"].(map[string]any)["uid"] == "" {
			t.Fatal("created object has no uid")
		}

		status, body = admin.get(kserveAPI + "/v1beta1/inferenceservices/default/demo-isvc")
		if status != http.StatusOK {
			t.Fatalf("get status = %d, body = %s", status, body)
		}

		// PUT with a mismatching name is rejected before reaching the server.
		status, body = admin.put(kserveAPI+"/v1beta1/inferenceservices/default/demo-isvc", isvc("other-name"))
		assertStatus(t, status, body, http.StatusBadRequest)

		// PUT with the same object and an added label replaces the resource.
		var obj map[string]any
		_, objBody := admin.get(kserveAPI + "/v1beta1/inferenceservices/default/demo-isvc")
		if err := json.Unmarshal(objBody, &obj); err != nil {
			t.Fatalf("decode object: %v", err)
		}
		meta := obj["metadata"].(map[string]any)
		labels, _ := meta["labels"].(map[string]any)
		if labels == nil {
			labels = map[string]any{}
		}
		labels["replaced"] = "yes"
		meta["labels"] = labels
		replaceBody, _ := json.Marshal(obj)
		status, body = admin.put(kserveAPI+"/v1beta1/inferenceservices/default/demo-isvc", replaceBody)
		if status != http.StatusOK {
			t.Fatalf("put status = %d, body = %s", status, body)
		}

		// Merge patch adds another label and keeps the existing one.
		patch := []byte(`{"metadata":{"labels":{"patched":"yes"}}}`)
		status, body = admin.request(http.MethodPatch, kserveAPI+"/v1beta1/inferenceservices/default/demo-isvc", patch, map[string]string{"Content-Type": "application/merge-patch+json"})
		if status != http.StatusOK {
			t.Fatalf("patch status = %d, body = %s", status, body)
		}
		obj = nil
		if err := json.Unmarshal(body, &obj); err != nil {
			t.Fatalf("decode patched: %v", err)
		}
		labels = obj["metadata"].(map[string]any)["labels"].(map[string]any)
		if labels["patched"] != "yes" || labels["replaced"] != "yes" {
			t.Fatalf("labels = %v, want patched=yes and replaced=yes", labels)
		}

		// Unsupported patch content type.
		status, body = admin.request(http.MethodPatch, kserveAPI+"/v1beta1/inferenceservices/default/demo-isvc", patch, map[string]string{"Content-Type": "text/plain"})
		assertStatus(t, status, body, http.StatusUnsupportedMediaType)

		// List with a label selector.
		status, body = admin.get(kserveAPI + "/v1beta1/inferenceservices?namespace=default&labelSelector=patched%3Dyes")
		if status != http.StatusOK {
			t.Fatalf("list status = %d, body = %s", status, body)
		}
		var list struct {
			Items []map[string]any `json:"items"`
		}
		if err := json.Unmarshal(body, &list); err != nil {
			t.Fatalf("decode list: %v", err)
		}
		if len(list.Items) != 1 || list.Items[0]["metadata"].(map[string]any)["name"] != "demo-isvc" {
			t.Fatalf("filtered list = %v", list.Items)
		}

		// List across all namespaces.
		status, body = admin.get(kserveAPI + "/v1beta1/inferenceservices")
		if status != http.StatusOK {
			t.Fatalf("list all status = %d", status)
		}
		if err := json.Unmarshal(body, &list); err != nil || len(list.Items) != 1 {
			t.Fatalf("all-namespaces list = %d items, err = %v", len(list.Items), err)
		}

		// Delete.
		status, body = admin.delete(kserveAPI + "/v1beta1/inferenceservices/default/demo-isvc")
		if status != http.StatusOK {
			t.Fatalf("delete status = %d, body = %s", status, body)
		}
		status, body = admin.get(kserveAPI + "/v1beta1/inferenceservices/default/demo-isvc")
		assertStatus(t, status, body, http.StatusNotFound)

		// Deleting a missing resource passes the 404 through.
		status, body = admin.delete(kserveAPI + "/v1beta1/inferenceservices/default/demo-isvc")
		assertStatus(t, status, body, http.StatusNotFound)
	})

	t.Run("cluster-scoped resources use the dash namespace", func(t *testing.T) {
		runtime := []byte(`{"apiVersion":"serving.kserve.io/v1alpha1","kind":"ClusterServingRuntime","metadata":{"name":"test-runtime"},"spec":{"containers":[{"name":"kserve-container","image":"busybox"}]}}`)
		status, body := admin.request(http.MethodPost, kserveAPI+"/v1alpha1/clusterservingruntimes", runtime, map[string]string{"Content-Type": "application/json"})
		if status != http.StatusCreated {
			t.Fatalf("create runtime status = %d, body = %s", status, body)
		}
		status, body = admin.get(kserveAPI + "/v1alpha1/clusterservingruntimes/-/test-runtime")
		if status != http.StatusOK {
			t.Fatalf("get runtime status = %d, body = %s", status, body)
		}
		status, body = admin.delete(kserveAPI + "/v1alpha1/clusterservingruntimes/-/test-runtime")
		if status != http.StatusOK {
			t.Fatalf("delete runtime status = %d, body = %s", status, body)
		}
	})

	t.Run("events are filtered by involved object", func(t *testing.T) {
		createEvent(t, cfg, "demo-isvc", "demo-event")
		status, body := admin.get("/api/v1/namespaces/default/events?involvedObjectName=demo-isvc&involvedObjectKind=InferenceService")
		if status != http.StatusOK {
			t.Fatalf("events status = %d, body = %s", status, body)
		}
		var list struct {
			Kind  string `json:"kind"`
			Items []struct {
				Metadata struct {
					Name string `json:"name"`
				} `json:"metadata"`
			} `json:"items"`
		}
		if err := json.Unmarshal(body, &list); err != nil {
			t.Fatalf("decode events: %v", err)
		}
		if list.Kind != "EventList" || len(list.Items) != 1 || list.Items[0].Metadata.Name != "demo-event" {
			t.Fatalf("events = %+v", list)
		}
	})

	t.Run("version reports kubernetes and detected KServe version", func(t *testing.T) {
		status, body := admin.get("/api/v1/version")
		if status != http.StatusOK {
			t.Fatalf("version status = %d, body = %s", status, body)
		}
		var v struct {
			UIVersion            string `json:"uiVersion"`
			KServeVersion        string `json:"kserveVersion"`
			KubernetesVersion    string `json:"kubernetesVersion"`
			ClusterKServeVersion string `json:"clusterKserveVersion"`
		}
		if err := json.Unmarshal(body, &v); err != nil {
			t.Fatalf("decode version: %v", err)
		}
		if v.KubernetesVersion == "" || v.UIVersion != "0.21.0" {
			t.Fatalf("version = %+v", v)
		}
	})

	t.Run("discovery reports the KServe resources installed in the cluster", func(t *testing.T) {
		status, body := admin.get("/api/v1/discovery")
		if status != http.StatusOK {
			t.Fatalf("discovery status = %d, body = %s", status, body)
		}
		var found struct {
			Resources []struct {
				Group    string `json:"group"`
				Version  string `json:"version"`
				Resource string `json:"resource"`
				Kind     string `json:"kind"`
			} `json:"resources"`
		}
		if err := json.Unmarshal(body, &found); err != nil {
			t.Fatalf("decode discovery: %v", err)
		}
		seen := map[string]bool{}
		for _, r := range found.Resources {
			seen[r.Group+"/"+r.Resource+"@"+r.Version] = true
		}
		if !seen["serving.kserve.io/inferenceservices@v1beta1"] {
			t.Errorf("discovery misses inferenceservices: %v", seen)
		}
		if !seen["serving.kserve.io/llminferenceservices@v1alpha2"] {
			t.Errorf("discovery misses llminferenceservices v1alpha2: %v", seen)
		}
		if !seen["core/pods@v1"] {
			t.Errorf("discovery misses core pods: %v", seen)
		}
		if seen["gateway.networking.k8s.io/gateways@v1"] {
			t.Errorf("discovery lists gateways although the CRDs are not installed: %v", seen)
		}
	})

	t.Run("cluster checks report the state of KServe", func(t *testing.T) {
		status, body := admin.get("/api/v1/cluster/checks")
		if status != http.StatusOK {
			t.Fatalf("checks status = %d, body = %s", status, body)
		}
		var result struct {
			Checks []struct {
				ID      string `json:"id"`
				Status  string `json:"status"`
				Message string `json:"message"`
			} `json:"checks"`
		}
		if err := json.Unmarshal(body, &result); err != nil {
			t.Fatalf("decode checks: %v", err)
		}
		byID := map[string]string{}
		for _, c := range result.Checks {
			byID[c.ID] = c.Status
			if c.Message == "" {
				t.Errorf("check %s has no message", c.ID)
			}
		}
		if byID["kserve-crds"] != "ok" {
			t.Errorf("kserve-crds status = %q, want ok (CRDs are installed); all = %v", byID["kserve-crds"], byID)
		}
		if byID["kserve-controller"] != "error" {
			t.Errorf("kserve-controller status = %q, want error (no controller Deployment); all = %v", byID["kserve-controller"], byID)
		}
		for _, id := range []string{"kserve-version", "deployment-mode", "cert-manager", "gateway-api", "knative", "keda", "leaderworkerset", "istio", "prometheus", "localmodel"} {
			if _, ok := byID[id]; !ok {
				t.Errorf("check %s is missing", id)
			}
		}
	})

	t.Run("owned resources are found by label and workload selector", func(t *testing.T) {
		status, body := admin.post(kserveAPI+"/v1beta1/inferenceservices?namespace=default", isvc("owned-isvc"))
		if status != http.StatusCreated {
			t.Fatalf("create isvc status = %d, body = %s", status, body)
		}
		deployment := []byte(`{
			"apiVersion": "apps/v1",
			"kind": "Deployment",
			"metadata": {"name": "owned-isvc-predictor", "labels": {"serving.kserve.io/inferenceservice": "owned-isvc"}},
			"spec": {
				"selector": {"matchLabels": {"app": "owned-isvc-predictor"}},
				"template": {
					"metadata": {"labels": {"app": "owned-isvc-predictor"}},
					"spec": {"containers": [{"name": "kserve-container", "image": "busybox"}]}
				}
			}
		}`)
		status, body = admin.post("/api/v1/resources/apps/v1/deployments?namespace=default", deployment)
		if status != http.StatusCreated {
			t.Fatalf("create deployment status = %d, body = %s", status, body)
		}
		pod := []byte(`{
			"apiVersion": "v1",
			"kind": "Pod",
			"metadata": {"name": "owned-isvc-predictor-abc", "labels": {"app": "owned-isvc-predictor"}},
			"spec": {"containers": [{"name": "kserve-container", "image": "busybox"}]}
		}`)
		status, body = admin.post("/api/v1/resources/core/v1/pods?namespace=default", pod)
		if status != http.StatusCreated {
			t.Fatalf("create pod status = %d, body = %s", status, body)
		}

		status, body = admin.get("/api/v1/owned/serving.kserve.io/v1beta1/inferenceservices/default/owned-isvc")
		if status != http.StatusOK {
			t.Fatalf("owned status = %d, body = %s", status, body)
		}
		var owned struct {
			Items []struct {
				Kind string `json:"kind"`
				Name string `json:"name"`
			} `json:"items"`
		}
		if err := json.Unmarshal(body, &owned); err != nil {
			t.Fatalf("decode owned: %v", err)
		}
		found := map[string]bool{}
		for _, item := range owned.Items {
			found[item.Kind+"/"+item.Name] = true
		}
		if !found["Deployment/owned-isvc-predictor"] {
			t.Errorf("deployment not in owned resources: %v", found)
		}
		if !found["Pod/owned-isvc-predictor-abc"] {
			t.Errorf("pod selected by the workload selector not in owned resources: %v", found)
		}

		// Owned resources of a missing object pass the 404 through.
		status, body = admin.get("/api/v1/owned/serving.kserve.io/v1beta1/inferenceservices/default/missing-isvc")
		assertStatus(t, status, body, http.StatusNotFound)
	})

	t.Run("installed CRDs are listed for generic browsing", func(t *testing.T) {
		status, body := admin.get("/api/v1/cluster/crds")
		if status != http.StatusOK {
			t.Fatalf("crds status = %d, body = %s", status, body)
		}
		var result struct {
			CRDs []struct {
				Group            string   `json:"group"`
				Kind             string   `json:"kind"`
				Plural           string   `json:"plural"`
				Scope            string   `json:"scope"`
				Versions         []string `json:"versions"`
				PreferredVersion string   `json:"preferredVersion"`
				StorageVersion   string   `json:"storageVersion"`
			} `json:"crds"`
		}
		if err := json.Unmarshal(body, &result); err != nil {
			t.Fatalf("decode crds: %v", err)
		}
		byKind := map[string]bool{}
		for _, crd := range result.CRDs {
			byKind[crd.Kind] = true
			if crd.Plural == "" || crd.PreferredVersion == "" || len(crd.Versions) == 0 {
				t.Errorf("incomplete CRD info: %+v", crd)
			}
			if crd.Kind == "InferenceService" && (crd.Group != "serving.kserve.io" || crd.Scope != "Namespaced" || crd.StorageVersion != "v1beta1") {
				t.Errorf("InferenceService CRD = %+v", crd)
			}
		}
		for _, kind := range []string{"InferenceService", "LLMInferenceService", "LocalModelCache", "LocalModelNode"} {
			if !byKind[kind] {
				t.Errorf("CRD list misses %s", kind)
			}
		}
	})

	t.Run("dashboard overview aggregates health, events and cache information", func(t *testing.T) {
		status, body := admin.get("/api/v1/dashboard/overview")
		if status != http.StatusOK {
			t.Fatalf("dashboard overview status = %d, body = %s", status, body)
		}
		var overview struct {
			ResourceHealth []struct {
				Kind  string `json:"kind"`
				Total int    `json:"total"`
			} `json:"resourceHealth"`
			Workloads struct {
				Total int `json:"total"`
			} `json:"workloads"`
			Cache struct {
				Installed bool `json:"installed"`
			} `json:"cache"`
			Insights []struct {
				ID string `json:"id"`
			} `json:"insights"`
		}
		if err := json.Unmarshal(body, &overview); err != nil {
			t.Fatalf("decode dashboard overview: %v", err)
		}
		if !overview.Cache.Installed {
			t.Error("localmodel CRDs are installed in envtest, cache.installed should be true")
		}
		if len(overview.ResourceHealth) == 0 {
			t.Error("dashboard overview has no resource health")
		}
		if len(overview.Insights) == 0 {
			t.Error("dashboard overview has no insights")
		}
	})

	t.Run("owned graph includes relationships and pod containers", func(t *testing.T) {
		status, body := admin.get("/api/v1/owned/serving.kserve.io/v1beta1/inferenceservices/default/owned-isvc/graph")
		if status != http.StatusOK {
			t.Fatalf("owned graph status = %d, body = %s", status, body)
		}
		var graph struct {
			Target struct {
				Kind string `json:"kind"`
				Name string `json:"name"`
			} `json:"target"`
			Nodes []struct {
				Kind       string `json:"kind"`
				Name       string `json:"name"`
				Containers []struct {
					Name  string `json:"name"`
					Image string `json:"image"`
				} `json:"containers"`
			} `json:"nodes"`
			Edges []struct {
				From string `json:"from"`
				To   string `json:"to"`
				Type string `json:"type"`
			} `json:"edges"`
		}
		if err := json.Unmarshal(body, &graph); err != nil {
			t.Fatalf("decode owned graph: %v", err)
		}
		if graph.Target.Kind != "InferenceService" || graph.Target.Name != "owned-isvc" {
			t.Errorf("graph target = %+v", graph.Target)
		}
		podFound := false
		for _, node := range graph.Nodes {
			if node.Kind == "Pod" && node.Name == "owned-isvc-predictor-abc" {
				podFound = true
				if len(node.Containers) != 1 || node.Containers[0].Image != "busybox" {
					t.Errorf("pod containers = %+v", node.Containers)
				}
			}
		}
		if !podFound {
			t.Errorf("graph misses the selected pod: %+v", graph.Nodes)
		}
		hasSelectorEdge := false
		for _, edge := range graph.Edges {
			if edge.Type == "selector" {
				hasSelectorEdge = true
			}
		}
		if !hasSelectorEdge {
			t.Errorf("graph has no selector edge: %+v", graph.Edges)
		}
	})

	t.Run("references resolve options with the user's permissions", func(t *testing.T) {
		runtime := []byte(`{"apiVersion":"serving.kserve.io/v1alpha1","kind":"ServingRuntime","metadata":{"name":"local-sklearn","namespace":"default"},"spec":{"containers":[{"name":"kserve-container","image":"busybox"}],"supportedModelFormats":[{"name":"sklearn","autoSelect":true}]}}`)
		status, body := admin.post(kserveAPI+"/v1alpha1/servingruntimes?namespace=default", runtime)
		if status != http.StatusCreated {
			t.Fatalf("create runtime status = %d, body = %s", status, body)
		}

		status, body = admin.get("/api/v1/references/modelFormats?namespace=default")
		if status != http.StatusOK {
			t.Fatalf("references status = %d, body = %s", status, body)
		}
		var result struct {
			Options []struct {
				Value  string `json:"value"`
				Detail string `json:"detail"`
			} `json:"options"`
			Forbidden []map[string]any `json:"forbidden"`
		}
		if err := json.Unmarshal(body, &result); err != nil {
			t.Fatalf("decode references: %v", err)
		}
		found := false
		for _, option := range result.Options {
			if option.Value == "sklearn" {
				found = true
			}
			if option.Value == "" {
				t.Errorf("empty option value in %+v", result.Options)
			}
		}
		if !found {
			t.Errorf("modelFormats options = %+v, want sklearn from the ServingRuntime", result.Options)
		}
		if len(result.Forbidden) != 0 {
			t.Errorf("admin should list every source, forbidden = %+v", result.Forbidden)
		}

		// A user without list permission gets partial results and a report of
		// the forbidden sources instead of an error.
		status, body = nobody.get("/api/v1/references/modelFormats?namespace=default")
		if status != http.StatusOK {
			t.Fatalf("nobody references status = %d, body = %s", status, body)
		}
		result.Options = nil
		result.Forbidden = nil
		if err := json.Unmarshal(body, &result); err != nil {
			t.Fatalf("decode references: %v", err)
		}
		if len(result.Options) != 0 {
			t.Errorf("nobody should not see options: %+v", result.Options)
		}
		if len(result.Forbidden) == 0 {
			t.Error("nobody should be told which sources are forbidden")
		}

		// Name-only sources are listed from object metadata; search and limit
		// apply across the listed options.
		kubeClient, err := kubernetes.NewForConfig(cfg)
		if err != nil {
			t.Fatalf("admin typed client: %v", err)
		}
		for _, secretName := range []string{"ref-secret-a", "ref-secret-b"} {
			if _, err := kubeClient.CoreV1().Secrets("default").Create(context.Background(), &corev1.Secret{
				ObjectMeta: metav1.ObjectMeta{Name: secretName, Namespace: "default"},
				Data:       map[string][]byte{"token": []byte("not-read-by-the-ui")},
			}, metav1.CreateOptions{}); err != nil {
				t.Fatalf("create secret %s: %v", secretName, err)
			}
		}
		type referenceOptionResult struct {
			Options []struct {
				Value string `json:"value"`
			} `json:"options"`
			Forbidden []map[string]any `json:"forbidden"`
			Truncated bool             `json:"truncated"`
		}
		status, body = admin.get("/api/v1/references/secrets?namespace=default")
		if status != http.StatusOK {
			t.Fatalf("secrets references status = %d, body = %s", status, body)
		}
		var secretsResult referenceOptionResult
		if err := json.Unmarshal(body, &secretsResult); err != nil {
			t.Fatalf("decode secret references: %v", err)
		}
		secretNames := map[string]bool{}
		for _, option := range secretsResult.Options {
			secretNames[option.Value] = true
		}
		if !secretNames["ref-secret-a"] || !secretNames["ref-secret-b"] {
			t.Errorf("secret options = %+v, want ref-secret-a and ref-secret-b", secretsResult.Options)
		}
		if secretsResult.Truncated {
			t.Error("secret options should not be truncated with the default limit")
		}

		status, body = admin.get("/api/v1/references/secrets?namespace=default&search=SECRET-B")
		if status != http.StatusOK {
			t.Fatalf("searched secrets status = %d, body = %s", status, body)
		}
		secretsResult.Options = nil
		if err := json.Unmarshal(body, &secretsResult); err != nil {
			t.Fatalf("decode searched secret references: %v", err)
		}
		if len(secretsResult.Options) != 1 || secretsResult.Options[0].Value != "ref-secret-b" {
			t.Errorf("searched secret options = %+v, want ref-secret-b", secretsResult.Options)
		}

		status, body = admin.get("/api/v1/references/secrets?namespace=default&limit=1")
		if status != http.StatusOK {
			t.Fatalf("limited secrets status = %d, body = %s", status, body)
		}
		secretsResult.Options = nil
		secretsResult.Truncated = false
		if err := json.Unmarshal(body, &secretsResult); err != nil {
			t.Fatalf("decode limited secret references: %v", err)
		}
		if len(secretsResult.Options) != 1 || !secretsResult.Truncated {
			t.Errorf("limited secret options = %+v truncated=%v, want one option and truncated", secretsResult.Options, secretsResult.Truncated)
		}

		status, body = nobody.get("/api/v1/references/secrets?namespace=default")
		if status != http.StatusOK {
			t.Fatalf("nobody secrets status = %d, body = %s", status, body)
		}
		secretsResult.Options = nil
		secretsResult.Forbidden = nil
		if err := json.Unmarshal(body, &secretsResult); err != nil {
			t.Fatalf("decode nobody secret references: %v", err)
		}
		if len(secretsResult.Options) != 0 || len(secretsResult.Forbidden) == 0 {
			t.Errorf("nobody secret options = %+v forbidden = %+v, want no options and a forbidden source", secretsResult.Options, secretsResult.Forbidden)
		}

		if _, err := kubeClient.CoreV1().ConfigMaps("default").Create(context.Background(), &corev1.ConfigMap{
			ObjectMeta: metav1.ObjectMeta{Name: "epp-config", Namespace: "default"},
			Data:       map[string]string{"plugins.yaml": "a", "b.yaml": "b"},
		}, metav1.CreateOptions{}); err != nil {
			t.Fatalf("create configmap: %v", err)
		}
		status, body = admin.get("/api/v1/references/configMapKeys?namespace=default&configMap=epp-config")
		if status != http.StatusOK {
			t.Fatalf("configMapKeys status = %d, body = %s", status, body)
		}
		secretsResult.Options = nil
		secretsResult.Truncated = false
		if err := json.Unmarshal(body, &secretsResult); err != nil {
			t.Fatalf("decode configMapKeys: %v", err)
		}
		if len(secretsResult.Options) != 2 || secretsResult.Options[0].Value != "b.yaml" || secretsResult.Options[1].Value != "plugins.yaml" {
			t.Errorf("configMapKeys options = %+v, want b.yaml then plugins.yaml", secretsResult.Options)
		}

		status, body = admin.get("/api/v1/references/namespaces")
		if status != http.StatusOK {
			t.Fatalf("namespaces reference status = %d, body = %s", status, body)
		}
		secretsResult.Options = nil
		if err := json.Unmarshal(body, &secretsResult); err != nil {
			t.Fatalf("decode namespace references: %v", err)
		}
		foundDefault := false
		for _, option := range secretsResult.Options {
			if option.Value == "default" {
				foundDefault = true
			}
		}
		if !foundDefault {
			t.Errorf("namespace options = %+v, want default", secretsResult.Options)
		}

		status, body = admin.get("/api/v1/references/gatewaySections?namespace=default")
		if status != http.StatusOK {
			t.Fatalf("gatewaySections missing parent status = %d, body = %s", status, body)
		}
		var gatewayResult struct {
			Options []struct {
				Value string `json:"value"`
			} `json:"options"`
			Hint string `json:"hint"`
		}
		if err := json.Unmarshal(body, &gatewayResult); err != nil {
			t.Fatalf("decode gatewaySections: %v", err)
		}
		if len(gatewayResult.Options) != 0 || gatewayResult.Hint == "" {
			t.Errorf("gatewaySections missing parent = %+v, want empty options and hint", gatewayResult)
		}

		status, body = admin.get("/api/v1/references/does-not-exist")
		assertStatus(t, status, body, http.StatusNotFound)
	})

	t.Run("validate dry-runs the object and reports field errors", func(t *testing.T) {
		object := `{"apiVersion":"serving.kserve.io/v1beta1","kind":"InferenceService","metadata":{"name":"validated-isvc","namespace":"default"},"spec":{"predictor":{"model":{"modelFormat":{"name":"sklearn"},"storageUri":"s3://models/demo"}}}}`
		request := []byte(`{"group":"serving.kserve.io","version":"v1beta1","resource":"inferenceservices","namespace":"default","method":"POST","object":` + object + `}`)
		status, body := admin.request(http.MethodPost, "/api/v1/validate", request, map[string]string{"Content-Type": "application/json"})
		if status != http.StatusOK {
			t.Fatalf("validate status = %d, body = %s", status, body)
		}
		var result struct {
			Valid       bool           `json:"valid"`
			Object      map[string]any `json:"object"`
			Message     string         `json:"message"`
			FieldErrors []struct {
				Field   string `json:"field"`
				Message string `json:"message"`
			} `json:"fieldErrors"`
		}
		if err := json.Unmarshal(body, &result); err != nil {
			t.Fatalf("decode validate: %v", err)
		}
		if !result.Valid || result.Object == nil {
			t.Fatalf("result = %+v, want valid with a defaulted object", result)
		}
		if result.Object["metadata"].(map[string]any)["name"] != "validated-isvc" {
			t.Errorf("object metadata = %v", result.Object["metadata"])
		}

		invalid := `{"group":"serving.kserve.io","version":"v1beta1","resource":"inferenceservices","namespace":"default","object":{"apiVersion":"serving.kserve.io/v1beta1","kind":"InferenceService","metadata":{"name":"bad"},"spec":{"predictor":{"model":{"modelFormat":{"name":"sklearn"}}},"unknownField":true}}}`
		status, body = admin.request(http.MethodPost, "/api/v1/validate", []byte(invalid), map[string]string{"Content-Type": "application/json"})
		if status != http.StatusOK {
			t.Fatalf("validate invalid status = %d, body = %s", status, body)
		}
		result.Object = nil
		result.FieldErrors = nil
		if err := json.Unmarshal(body, &result); err != nil {
			t.Fatalf("decode validate invalid: %v", err)
		}
		if result.Valid {
			t.Fatal("object with an unknown field should be invalid")
		}
		found := false
		for _, fieldError := range result.FieldErrors {
			if fieldError.Field == "spec.unknownField" {
				found = true
			}
		}
		if !found {
			t.Errorf("fieldErrors = %+v, want spec.unknownField", result.FieldErrors)
		}
	})

	t.Run("capacity and quotas report accelerators", func(t *testing.T) {
		kubeClient, err := kubernetes.NewForConfig(cfg)
		if err != nil {
			t.Fatalf("admin typed client: %v", err)
		}
		node := &corev1.Node{
			ObjectMeta: metav1.ObjectMeta{Name: "gpu-node-1", Labels: map[string]string{"nvidia.com/gpu.product": "NVIDIA-Test-GPU"}},
			Status:     corev1.NodeStatus{Allocatable: corev1.ResourceList{"nvidia.com/gpu": resource.MustParse("2")}},
		}
		createdNode, err := kubeClient.CoreV1().Nodes().Create(context.Background(), node, metav1.CreateOptions{})
		if err != nil {
			t.Fatalf("create node: %v", err)
		}
		createdNode.Status.Allocatable = corev1.ResourceList{"nvidia.com/gpu": resource.MustParse("2")}
		if _, err := kubeClient.CoreV1().Nodes().UpdateStatus(context.Background(), createdNode, metav1.UpdateOptions{}); err != nil {
			t.Fatalf("update node status: %v", err)
		}
		gpuPod := &corev1.Pod{
			ObjectMeta: metav1.ObjectMeta{Name: "gpu-pod", Namespace: "default"},
			Spec: corev1.PodSpec{
				NodeName: "gpu-node-1",
				Containers: []corev1.Container{{
					Name: "worker", Image: "busybox",
					Resources: corev1.ResourceRequirements{
						Requests: corev1.ResourceList{"nvidia.com/gpu": resource.MustParse("1")},
						Limits:   corev1.ResourceList{"nvidia.com/gpu": resource.MustParse("1")},
					},
				}},
			},
		}
		if _, err := kubeClient.CoreV1().Pods("default").Create(context.Background(), gpuPod, metav1.CreateOptions{}); err != nil {
			t.Fatalf("create pod: %v", err)
		}
		if _, err := kubeClient.CoreV1().ResourceQuotas("default").Create(context.Background(), &corev1.ResourceQuota{
			ObjectMeta: metav1.ObjectMeta{Name: "gpu-quota", Namespace: "default"},
			Spec:       corev1.ResourceQuotaSpec{Hard: corev1.ResourceList{"requests.nvidia.com/gpu": resource.MustParse("4")}},
		}, metav1.CreateOptions{}); err != nil {
			t.Fatalf("create quota: %v", err)
		}

		status, body := admin.get("/api/v1/cluster/capacity")
		if status != http.StatusOK {
			t.Fatalf("capacity status = %d, body = %s", status, body)
		}
		var capacity struct {
			Resources []struct {
				Resource    string   `json:"resource"`
				Allocatable int64    `json:"allocatable"`
				Allocated   int64    `json:"allocated"`
				Free        int64    `json:"free"`
				Products    []string `json:"products"`
				Nodes       []struct {
					Name    string `json:"name"`
					Product string `json:"product"`
				} `json:"nodes"`
			} `json:"resources"`
		}
		if err := json.Unmarshal(body, &capacity); err != nil {
			t.Fatalf("decode capacity: %v", err)
		}
		var gpu *struct {
			Resource    string   `json:"resource"`
			Allocatable int64    `json:"allocatable"`
			Allocated   int64    `json:"allocated"`
			Free        int64    `json:"free"`
			Products    []string `json:"products"`
			Nodes       []struct {
				Name    string `json:"name"`
				Product string `json:"product"`
			} `json:"nodes"`
		}
		for i := range capacity.Resources {
			if capacity.Resources[i].Resource == "nvidia.com/gpu" {
				gpu = &capacity.Resources[i]
			}
		}
		if gpu == nil {
			t.Fatalf("nvidia.com/gpu missing from capacity: %+v", capacity.Resources)
		}
		if gpu.Allocatable != 2 || gpu.Allocated != 1 || gpu.Free != 1 || len(gpu.Products) != 1 || gpu.Products[0] != "NVIDIA-Test-GPU" {
			t.Errorf("gpu capacity = %+v", gpu)
		}
		if len(gpu.Nodes) != 1 || gpu.Nodes[0].Name != "gpu-node-1" || gpu.Nodes[0].Product != "NVIDIA-Test-GPU" {
			t.Errorf("gpu nodes = %+v", gpu.Nodes)
		}

		status, body = admin.get("/api/v1/namespaces/default/quotas")
		if status != http.StatusOK {
			t.Fatalf("quotas status = %d, body = %s", status, body)
		}
		var quotas struct {
			Namespace string `json:"namespace"`
			Quotas    []struct {
				Name string            `json:"name"`
				Hard map[string]string `json:"hard"`
			} `json:"quotas"`
		}
		if err := json.Unmarshal(body, &quotas); err != nil {
			t.Fatalf("decode quotas: %v", err)
		}
		if quotas.Namespace != "default" || len(quotas.Quotas) != 1 || quotas.Quotas[0].Name != "gpu-quota" || quotas.Quotas[0].Hard["requests.nvidia.com/gpu"] != "4" {
			t.Errorf("quotas = %+v", quotas)
		}

		// A user without permission gets the API server's 403.
		status, body = nobody.get("/api/v1/cluster/capacity")
		assertStatus(t, status, body, http.StatusForbidden)
	})

	t.Run("allocations report capacity, pod requests, model workloads and quotas", func(t *testing.T) {
		kubeClient, err := kubernetes.NewForConfig(cfg)
		if err != nil {
			t.Fatalf("admin typed client: %v", err)
		}
		ctx := context.Background()
		namespace := "alloc-ns"
		if _, err := kubeClient.CoreV1().Namespaces().Create(ctx, &corev1.Namespace{
			ObjectMeta: metav1.ObjectMeta{Name: namespace},
		}, metav1.CreateOptions{}); err != nil {
			t.Fatalf("create namespace: %v", err)
		}

		node, err := kubeClient.CoreV1().Nodes().Create(ctx, &corev1.Node{
			ObjectMeta: metav1.ObjectMeta{Name: "alloc-node"},
		}, metav1.CreateOptions{})
		if err != nil {
			t.Fatalf("create node: %v", err)
		}
		node.Status.Allocatable = corev1.ResourceList{
			corev1.ResourceCPU:    resource.MustParse("4"),
			corev1.ResourceMemory: resource.MustParse("8Gi"),
			"nvidia.com/gpu":      resource.MustParse("2"),
		}
		if _, err := kubeClient.CoreV1().Nodes().UpdateStatus(ctx, node, metav1.UpdateOptions{}); err != nil {
			t.Fatalf("update node status: %v", err)
		}

		createPod := func(pod *corev1.Pod) *corev1.Pod {
			t.Helper()
			created, err := kubeClient.CoreV1().Pods(namespace).Create(ctx, pod, metav1.CreateOptions{})
			if err != nil {
				t.Fatalf("create pod %s: %v", pod.Name, err)
			}
			return created
		}
		setPodStatus := func(pod *corev1.Pod, status corev1.PodStatus) {
			t.Helper()
			pod.Status = status
			if _, err := kubeClient.CoreV1().Pods(namespace).UpdateStatus(ctx, pod, metav1.UpdateOptions{}); err != nil {
				t.Fatalf("update pod %s status: %v", pod.Name, err)
			}
		}

		isvcPod := createPod(&corev1.Pod{
			ObjectMeta: metav1.ObjectMeta{
				Name: "model-a-pod", Namespace: namespace,
				Labels: map[string]string{"serving.kserve.io/inferenceservice": "model-a"},
			},
			Spec: corev1.PodSpec{
				Containers: []corev1.Container{{
					Name: "kserve-container", Image: "busybox",
					Resources: corev1.ResourceRequirements{
						Requests: corev1.ResourceList{
							corev1.ResourceCPU:    resource.MustParse("500m"),
							corev1.ResourceMemory: resource.MustParse("1Gi"),
							"nvidia.com/gpu":      resource.MustParse("1"),
						},
						Limits: corev1.ResourceList{"nvidia.com/gpu": resource.MustParse("1")},
					},
				}},
				InitContainers: []corev1.Container{{
					Name: "storage-initializer", Image: "busybox",
					Resources: corev1.ResourceRequirements{Requests: corev1.ResourceList{
						corev1.ResourceCPU:    resource.MustParse("1"),
						corev1.ResourceMemory: resource.MustParse("2Gi"),
					}},
				}},
			},
		})
		setPodStatus(isvcPod, corev1.PodStatus{
			Phase:      corev1.PodRunning,
			Conditions: []corev1.PodCondition{{Type: corev1.PodReady, Status: corev1.ConditionTrue}},
		})

		llmPod := createPod(&corev1.Pod{
			ObjectMeta: metav1.ObjectMeta{
				Name: "llm-a-pod", Namespace: namespace,
				Labels: map[string]string{
					"app.kubernetes.io/part-of": "llminferenceservice",
					"app.kubernetes.io/name":    "llm-a",
				},
			},
			Spec: corev1.PodSpec{
				Containers: []corev1.Container{{
					Name: "main", Image: "busybox",
					Resources: corev1.ResourceRequirements{Limits: corev1.ResourceList{
						corev1.ResourceCPU:    resource.MustParse("2"),
						corev1.ResourceMemory: resource.MustParse("4Gi"),
					}},
				}},
			},
		})
		setPodStatus(llmPod, corev1.PodStatus{
			Phase:      corev1.PodRunning,
			Conditions: []corev1.PodCondition{{Type: corev1.PodReady, Status: corev1.ConditionTrue}},
		})

		createPod(&corev1.Pod{
			ObjectMeta: metav1.ObjectMeta{Name: "plain-pod", Namespace: namespace},
			Spec: corev1.PodSpec{
				Containers: []corev1.Container{{
					Name: "plain", Image: "busybox",
					Resources: corev1.ResourceRequirements{Requests: corev1.ResourceList{
						corev1.ResourceCPU: resource.MustParse("250m"),
					}},
				}},
			},
		})

		finishedPod := createPod(&corev1.Pod{
			ObjectMeta: metav1.ObjectMeta{
				Name: "finished-pod", Namespace: namespace,
				Labels: map[string]string{"serving.kserve.io/inferenceservice": "finished-model"},
			},
			Spec: corev1.PodSpec{
				Containers: []corev1.Container{{
					Name: "done", Image: "busybox",
					Resources: corev1.ResourceRequirements{
						Requests: corev1.ResourceList{
							corev1.ResourceCPU:    resource.MustParse("8"),
							corev1.ResourceMemory: resource.MustParse("16Gi"),
							"nvidia.com/gpu":      resource.MustParse("2"),
						},
						Limits: corev1.ResourceList{"nvidia.com/gpu": resource.MustParse("2")},
					},
				}},
			},
		})
		setPodStatus(finishedPod, corev1.PodStatus{Phase: corev1.PodSucceeded})

		quota, err := kubeClient.CoreV1().ResourceQuotas(namespace).Create(ctx, &corev1.ResourceQuota{
			ObjectMeta: metav1.ObjectMeta{Name: "alloc-quota", Namespace: namespace},
			Spec: corev1.ResourceQuotaSpec{Hard: corev1.ResourceList{
				"requests.cpu":            resource.MustParse("8"),
				"requests.memory":         resource.MustParse("16Gi"),
				"requests.nvidia.com/gpu": resource.MustParse("2"),
			}},
		}, metav1.CreateOptions{})
		if err != nil {
			t.Fatalf("create quota: %v", err)
		}
		quota.Status.Used = corev1.ResourceList{
			"requests.cpu":    resource.MustParse("3250m"),
			"requests.memory": resource.MustParse("5Gi"),
		}
		if _, err := kubeClient.CoreV1().ResourceQuotas(namespace).UpdateStatus(ctx, quota, metav1.UpdateOptions{}); err != nil {
			t.Fatalf("update quota status: %v", err)
		}

		status, body := admin.get("/api/v1/cluster/allocations")
		if status != http.StatusOK {
			t.Fatalf("allocations status = %d, body = %s", status, body)
		}
		var allocations api.AllocationsResponse
		if err := json.Unmarshal(body, &allocations); err != nil {
			t.Fatalf("decode allocations: %v", err)
		}

		var allocNode *api.NodeAllocation
		for i := range allocations.Capacity.Nodes {
			if allocations.Capacity.Nodes[i].Name == "alloc-node" {
				allocNode = &allocations.Capacity.Nodes[i]
			}
		}
		if allocNode == nil {
			t.Fatalf("alloc-node missing from capacity nodes: %+v", allocations.Capacity.Nodes)
		}
		if allocNode.CPU != 4000 || allocNode.Memory != 8<<30 || allocNode.Accelerators["nvidia.com/gpu"] != 2 {
			t.Errorf("alloc-node capacity = %+v", allocNode)
		}
		if allocations.Capacity.CPU < 4000 || allocations.Capacity.Accelerators["nvidia.com/gpu"] < 2 {
			t.Errorf("cluster capacity = %+v", allocations.Capacity)
		}

		var allocNamespace *api.NamespaceAllocation
		for i := range allocations.Namespaces {
			if allocations.Namespaces[i].Namespace == namespace {
				allocNamespace = &allocations.Namespaces[i]
			}
		}
		if allocNamespace == nil {
			t.Fatalf("namespace %s missing from allocations: %+v", namespace, allocations.Namespaces)
		}
		// Plain pods unrelated to KServe are excluded from dashboard allocations.
		if allocNamespace.Allocated.CPU != 3000 || allocNamespace.Allocated.Memory != 6<<30 || allocNamespace.Allocated.Accelerators["nvidia.com/gpu"] != 1 {
			t.Errorf("%s allocated = %+v, want cpu=3000 memory=6Gi gpu=1", namespace, allocNamespace.Allocated)
		}

		workloads := map[string]api.WorkloadAllocation{}
		for _, workload := range allocations.Workloads {
			workloads[workload.Kind+"/"+workload.Name] = workload
		}
		modelA, ok := workloads["InferenceService/model-a"]
		if !ok {
			t.Fatalf("InferenceService/model-a missing from workloads: %+v", allocations.Workloads)
		}
		if modelA.Namespace != namespace || modelA.Pods != 1 || modelA.ReadyPods != 1 ||
			modelA.Requests.CPU != 1000 || modelA.Requests.Memory != 2<<30 || modelA.Requests.Accelerators["nvidia.com/gpu"] != 1 {
			t.Errorf("model-a workload = %+v", modelA)
		}
		llmA, ok := workloads["LLMInferenceService/llm-a"]
		if !ok {
			t.Fatalf("LLMInferenceService/llm-a missing from workloads: %+v", allocations.Workloads)
		}
		if llmA.Namespace != namespace || llmA.Pods != 1 || llmA.ReadyPods != 1 ||
			llmA.Requests.CPU != 2000 || llmA.Requests.Memory != 4<<30 || len(llmA.Requests.Accelerators) != 0 {
			t.Errorf("llm-a workload = %+v", llmA)
		}
		if _, ok := workloads["InferenceService/finished-model"]; ok {
			t.Error("finished pods should not produce a workload entry")
		}

		var quotaReport *api.QuotaReport
		for i := range allocations.Quotas {
			if allocations.Quotas[i].Namespace == namespace && allocations.Quotas[i].Name == "alloc-quota" {
				quotaReport = &allocations.Quotas[i]
			}
		}
		if quotaReport == nil {
			t.Fatalf("alloc-quota missing from quotas: %+v", allocations.Quotas)
		}
		if quotaReport.Hard["requests.cpu"] != "8" || quotaReport.Used["requests.cpu"] != "3250m" {
			t.Errorf("alloc-quota = %+v", quotaReport)
		}

		status, body = nobody.get("/api/v1/cluster/allocations")
		assertStatus(t, status, body, http.StatusForbidden)
	})

	t.Run("placement reports node labels, taints and allocatable resources", func(t *testing.T) {
		kubeClient, err := kubernetes.NewForConfig(cfg)
		if err != nil {
			t.Fatalf("admin typed client: %v", err)
		}
		ctx := context.Background()
		node, err := kubeClient.CoreV1().Nodes().Create(ctx, &corev1.Node{
			ObjectMeta: metav1.ObjectMeta{
				Name: "placement-node",
				Labels: map[string]string{
					"kubernetes.io/hostname":     "placement-node",
					"placement.example.com/zone": "zone-1",
					"placement.example.com/kind": "cpu",
				},
			},
			Spec: corev1.NodeSpec{
				Taints: []corev1.Taint{{
					Key: "placement-dedicated", Value: "ml", Effect: corev1.TaintEffectNoSchedule,
				}},
			},
		}, metav1.CreateOptions{})
		if err != nil {
			t.Fatalf("create node: %v", err)
		}
		node.Status.Allocatable = corev1.ResourceList{
			corev1.ResourceCPU:    resource.MustParse("6"),
			corev1.ResourceMemory: resource.MustParse("12Gi"),
			"nvidia.com/gpu":      resource.MustParse("1"),
		}
		if _, err := kubeClient.CoreV1().Nodes().UpdateStatus(ctx, node, metav1.UpdateOptions{}); err != nil {
			t.Fatalf("update node status: %v", err)
		}

		status, body := admin.get("/api/v1/cluster/placement")
		if status != http.StatusOK {
			t.Fatalf("placement status = %d, body = %s", status, body)
		}
		var placement struct {
			Nodes []struct {
				Name   string            `json:"name"`
				Labels map[string]string `json:"labels"`
				Taints []struct {
					Key    string `json:"key"`
					Value  string `json:"value"`
					Effect string `json:"effect"`
				} `json:"taints"`
				CPU          int64            `json:"cpu"`
				Memory       int64            `json:"memory"`
				Accelerators map[string]int64 `json:"accelerators"`
			} `json:"nodes"`
			Labels []struct {
				Key    string `json:"key"`
				Values []struct {
					Value string   `json:"value"`
					Nodes []string `json:"nodes"`
				} `json:"values"`
			} `json:"labels"`
			Taints []struct {
				Key    string   `json:"key"`
				Value  string   `json:"value"`
				Effect string   `json:"effect"`
				Nodes  []string `json:"nodes"`
			} `json:"taints"`
			Truncated bool `json:"truncated"`
		}
		if err := json.Unmarshal(body, &placement); err != nil {
			t.Fatalf("decode placement: %v", err)
		}
		if placement.Truncated {
			t.Error("placement should not be truncated for this test cluster")
		}
		var placementNode *struct {
			Name   string            `json:"name"`
			Labels map[string]string `json:"labels"`
			Taints []struct {
				Key    string `json:"key"`
				Value  string `json:"value"`
				Effect string `json:"effect"`
			} `json:"taints"`
			CPU          int64            `json:"cpu"`
			Memory       int64            `json:"memory"`
			Accelerators map[string]int64 `json:"accelerators"`
		}
		for i := range placement.Nodes {
			if placement.Nodes[i].Name == "placement-node" {
				placementNode = &placement.Nodes[i]
				break
			}
		}
		if placementNode == nil {
			t.Fatalf("placement-node missing from placement nodes: %+v", placement.Nodes)
		}
		if placementNode.Labels["placement.example.com/zone"] != "zone-1" ||
			placementNode.CPU != 6000 || placementNode.Memory != 12<<30 ||
			placementNode.Accelerators["nvidia.com/gpu"] != 1 {
			t.Errorf("placement-node = %+v", placementNode)
		}
		foundNodeTaint := false
		for _, taint := range placementNode.Taints {
			if taint.Key == "placement-dedicated" && taint.Value == "ml" && taint.Effect == "NoSchedule" {
				foundNodeTaint = true
			}
		}
		if !foundNodeTaint {
			t.Errorf("placement-node taints = %+v, want placement-dedicated", placementNode.Taints)
		}
		foundLabel := false
		for _, label := range placement.Labels {
			if label.Key != "placement.example.com/zone" {
				continue
			}
			for _, value := range label.Values {
				if value.Value == "zone-1" && contains(value.Nodes, "placement-node") {
					foundLabel = true
				}
			}
		}
		if !foundLabel {
			t.Errorf("placement label aggregation misses zone-1: %+v", placement.Labels)
		}
		foundTaint := false
		for _, taint := range placement.Taints {
			if taint.Key == "placement-dedicated" && taint.Value == "ml" &&
				taint.Effect == "NoSchedule" && contains(taint.Nodes, "placement-node") {
				foundTaint = true
			}
		}
		if !foundTaint {
			t.Errorf("placement taint aggregation misses placement-dedicated: %+v", placement.Taints)
		}

		status, body = nobody.get("/api/v1/cluster/placement")
		assertStatus(t, status, body, http.StatusForbidden)
	})

	t.Run("recreate-workloads updates and deletes only owned workloads", func(t *testing.T) {
		kubeClient, err := kubernetes.NewForConfig(cfg)
		if err != nil {
			t.Fatalf("admin typed client: %v", err)
		}
		ctx := context.Background()
		namespace := "recreate-ns"
		if _, err := kubeClient.CoreV1().Namespaces().Create(ctx, &corev1.Namespace{
			ObjectMeta: metav1.ObjectMeta{Name: namespace},
		}, metav1.CreateOptions{}); err != nil {
			t.Fatalf("create namespace: %v", err)
		}
		target, err := kubeClient.CoreV1().ConfigMaps(namespace).Create(ctx, &corev1.ConfigMap{
			ObjectMeta: metav1.ObjectMeta{Name: "target", Namespace: namespace},
			Data:       map[string]string{"value": "old"},
		}, metav1.CreateOptions{})
		if err != nil {
			t.Fatalf("create target configmap: %v", err)
		}
		controller := true
		blockOwnerDeletion := true
		ownedDeploy, err := kubeClient.AppsV1().Deployments(namespace).Create(ctx, &appsv1.Deployment{
			ObjectMeta: metav1.ObjectMeta{
				Name: "owned-deploy", Namespace: namespace,
				OwnerReferences: []metav1.OwnerReference{{
					APIVersion: "v1", Kind: "ConfigMap", Name: target.Name,
					UID: target.UID, Controller: &controller, BlockOwnerDeletion: &blockOwnerDeletion,
				}},
			},
			Spec: appsv1.DeploymentSpec{
				Selector: &metav1.LabelSelector{MatchLabels: map[string]string{"app": "owned"}},
				Template: corev1.PodTemplateSpec{
					ObjectMeta: metav1.ObjectMeta{Labels: map[string]string{"app": "owned"}},
					Spec:       corev1.PodSpec{Containers: []corev1.Container{{Name: "main", Image: "busybox"}}},
				},
			},
		}, metav1.CreateOptions{})
		if err != nil {
			t.Fatalf("create owned deployment: %v", err)
		}
		_, err = kubeClient.AppsV1().Deployments(namespace).Create(ctx, &appsv1.Deployment{
			ObjectMeta: metav1.ObjectMeta{Name: "unowned-deploy", Namespace: namespace},
			Spec: appsv1.DeploymentSpec{
				Selector: &metav1.LabelSelector{MatchLabels: map[string]string{"app": "unowned"}},
				Template: corev1.PodTemplateSpec{
					ObjectMeta: metav1.ObjectMeta{Labels: map[string]string{"app": "unowned"}},
					Spec:       corev1.PodSpec{Containers: []corev1.Container{{Name: "main", Image: "busybox"}}},
				},
			},
		}, metav1.CreateOptions{})
		if err != nil {
			t.Fatalf("create unowned deployment: %v", err)
		}

		path := "/api/v1/resources/core/v1/configmaps/" + namespace + "/target/recreate-workloads"
		desired := map[string]any{
			"apiVersion": "v1",
			"kind":       "ConfigMap",
			"metadata": map[string]any{
				"name": target.Name, "namespace": namespace, "resourceVersion": target.ResourceVersion,
			},
			"data": map[string]any{"value": "new"},
		}
		requestBody, _ := json.Marshal(map[string]any{"object": desired})
		status, body := admin.post(path, requestBody)
		if status != http.StatusOK {
			t.Fatalf("recreate-workloads status = %d, body = %s", status, body)
		}
		var response struct {
			Deleted []struct {
				Kind string `json:"kind"`
				Name string `json:"name"`
			} `json:"deleted"`
			Warnings []string `json:"warnings"`
		}
		if err := json.Unmarshal(body, &response); err != nil {
			t.Fatalf("decode recreate response: %v", err)
		}
		if len(response.Warnings) != 0 {
			t.Errorf("warnings = %+v, want none", response.Warnings)
		}
		if len(response.Deleted) != 1 || response.Deleted[0].Name != "owned-deploy" || response.Deleted[0].Kind != "Deployment" {
			t.Errorf("deleted = %+v, want owned-deploy only", response.Deleted)
		}
		updatedTarget, err := kubeClient.CoreV1().ConfigMaps(namespace).Get(ctx, "target", metav1.GetOptions{})
		if err != nil {
			t.Fatalf("get updated target: %v", err)
		}
		if updatedTarget.Data["value"] != "new" {
			t.Errorf("target data = %+v, want value=new", updatedTarget.Data)
		}
		if _, err := kubeClient.AppsV1().Deployments(namespace).Get(ctx, ownedDeploy.Name, metav1.GetOptions{}); !apierrors.IsNotFound(err) {
			t.Errorf("owned deployment should be deleted, err = %v", err)
		}
		if _, err := kubeClient.AppsV1().Deployments(namespace).Get(ctx, "unowned-deploy", metav1.GetOptions{}); err != nil {
			t.Errorf("unowned deployment should remain: %v", err)
		}

		// Invalid desired object: nothing is updated or deleted.
		keptDeploy, err := kubeClient.AppsV1().Deployments(namespace).Create(ctx, &appsv1.Deployment{
			ObjectMeta: metav1.ObjectMeta{
				Name: "kept-deploy", Namespace: namespace,
				OwnerReferences: []metav1.OwnerReference{{
					APIVersion: "v1", Kind: "ConfigMap", Name: target.Name,
					UID: target.UID, Controller: &controller,
				}},
			},
			Spec: appsv1.DeploymentSpec{
				Selector: &metav1.LabelSelector{MatchLabels: map[string]string{"app": "kept"}},
				Template: corev1.PodTemplateSpec{
					ObjectMeta: metav1.ObjectMeta{Labels: map[string]string{"app": "kept"}},
					Spec:       corev1.PodSpec{Containers: []corev1.Container{{Name: "main", Image: "busybox"}}},
				},
			},
		}, metav1.CreateOptions{})
		if err != nil {
			t.Fatalf("create kept deployment: %v", err)
		}
		invalidDesired := map[string]any{
			"apiVersion": "v1",
			"kind":       "ConfigMap",
			"metadata": map[string]any{
				"name": target.Name, "namespace": namespace, "resourceVersion": updatedTarget.ResourceVersion,
			},
			"data": map[string]any{"bad": 123},
		}
		invalidBody, _ := json.Marshal(map[string]any{"object": invalidDesired})
		status, body = admin.post(path, invalidBody)
		if status == http.StatusOK {
			t.Fatalf("invalid desired object should fail, body = %s", body)
		}
		stillTarget, err := kubeClient.CoreV1().ConfigMaps(namespace).Get(ctx, "target", metav1.GetOptions{})
		if err != nil {
			t.Fatalf("get target after invalid update: %v", err)
		}
		if stillTarget.Data["value"] != "new" {
			t.Errorf("invalid update changed target: %+v", stillTarget.Data)
		}
		if _, err := kubeClient.AppsV1().Deployments(namespace).Get(ctx, keptDeploy.Name, metav1.GetOptions{}); err != nil {
			t.Errorf("invalid update deleted kept deployment: %v", err)
		}

		// Explicitly naming a workload that is not owned is rejected before
		// updating or deleting anything.
		secondTarget, err := kubeClient.CoreV1().ConfigMaps(namespace).Create(ctx, &corev1.ConfigMap{
			ObjectMeta: metav1.ObjectMeta{Name: "second", Namespace: namespace},
			Data:       map[string]string{"value": "old"},
		}, metav1.CreateOptions{})
		if err != nil {
			t.Fatalf("create second target: %v", err)
		}
		secondDesired := map[string]any{
			"apiVersion": "v1",
			"kind":       "ConfigMap",
			"metadata": map[string]any{
				"name": secondTarget.Name, "namespace": namespace, "resourceVersion": secondTarget.ResourceVersion,
			},
			"data": map[string]any{"value": "new"},
		}
		unownedBody, _ := json.Marshal(map[string]any{
			"object": secondDesired,
			"workloads": []map[string]string{{
				"group": "apps", "version": "v1", "resource": "deployments", "name": "unowned-deploy",
			}},
		})
		status, body = admin.post("/api/v1/resources/core/v1/configmaps/"+namespace+"/second/recreate-workloads", unownedBody)
		if status != http.StatusConflict {
			t.Fatalf("unowned workload status = %d, body = %s; want 409", status, body)
		}
		unchanged, err := kubeClient.CoreV1().ConfigMaps(namespace).Get(ctx, "second", metav1.GetOptions{})
		if err != nil {
			t.Fatalf("get second target: %v", err)
		}
		if unchanged.Data["value"] != "old" {
			t.Errorf("unowned workload request updated target: %+v", unchanged.Data)
		}
		if _, err := kubeClient.AppsV1().Deployments(namespace).Get(ctx, "unowned-deploy", metav1.GetOptions{}); err != nil {
			t.Errorf("unowned deployment was deleted: %v", err)
		}

		status, body = nobody.post(path, requestBody)
		assertStatus(t, status, body, http.StatusForbidden)
	})

	t.Run("playground sends a test request to the status URL only", func(t *testing.T) {
		type captured struct {
			host          string
			path          string
			method        string
			authorization string
			trace         string
			contentType   string
			body          string
		}
		capturedCh := make(chan captured, 4)
		upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			body, _ := io.ReadAll(r.Body)
			capturedCh <- captured{
				host:          r.Host,
				path:          r.URL.Path,
				method:        r.Method,
				authorization: r.Header.Get("Authorization"),
				trace:         r.Header.Get("X-Trace-Id"),
				contentType:   r.Header.Get("Content-Type"),
				body:          string(body),
			}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"predictions":[0]}`))
		}))
		defer upstream.Close()

		playgroundHandler, err := api.NewRouter(api.Options{
			WebDir:           t.TempDir(),
			Logger:           quietLogger(),
			BaseConfig:       cfg,
			PlaygroundTarget: upstream.URL,
			Version:          version.Info{Version: "0.21.0", KServeVersion: "v0.21.0"},
		})
		if err != nil {
			t.Fatalf("NewRouter playground: %v", err)
		}
		playgroundServer := httptest.NewServer(playgroundHandler)
		defer playgroundServer.Close()
		playgroundClient := &client{t: t, base: playgroundServer.URL, http: playgroundServer.Client(), token: adminToken}

		status, body := admin.post(kserveAPI+"/v1beta1/inferenceservices?namespace=default", isvc("play-isvc"))
		if status != http.StatusCreated {
			t.Fatalf("create isvc status = %d, body = %s", status, body)
		}

		dynamicClient, err := dynamic.NewForConfig(cfg)
		if err != nil {
			t.Fatalf("dynamic client: %v", err)
		}
		gvr := schema.GroupVersionResource{Group: "serving.kserve.io", Version: "v1beta1", Resource: "inferenceservices"}
		setStatusURL := func(value string) {
			object, getErr := dynamicClient.Resource(gvr).Namespace("default").Get(context.Background(), "play-isvc", metav1.GetOptions{})
			if getErr != nil {
				t.Fatalf("get isvc: %v", getErr)
			}
			object.Object["status"] = map[string]any{"url": value}
			if _, updateErr := dynamicClient.Resource(gvr).Namespace("default").UpdateStatus(context.Background(), object, metav1.UpdateOptions{}); updateErr != nil {
				t.Fatalf("update status: %v", updateErr)
			}
		}
		setStatusURL("http://play-isvc.default.example.com")

		request := []byte(`{"group":"serving.kserve.io","version":"v1beta1","resource":"inferenceservices","namespace":"default","name":"play-isvc","path":"/v1/models/play-isvc:predict","method":"POST","headers":{"Content-Type":"application/json","Authorization":"Bearer model-token","X-Trace-Id":"abc","Cookie":"secret=1"},"body":"{\"instances\":[[1,2]]}"}`)
		status, body = playgroundClient.request(http.MethodPost, "/api/v1/playground/infer", request, map[string]string{"Content-Type": "application/json"})
		if status != http.StatusOK {
			t.Fatalf("playground status = %d, body = %s", status, body)
		}
		var result struct {
			Status    int    `json:"status"`
			LatencyMs int64  `json:"latencyMs"`
			Body      string `json:"body"`
			Truncated bool   `json:"truncated"`
		}
		if err := json.Unmarshal(body, &result); err != nil {
			t.Fatalf("decode playground result: %v", err)
		}
		if result.Status != 200 || !strings.Contains(result.Body, `"predictions"`) || result.Truncated || result.LatencyMs < 0 {
			t.Errorf("playground result = %+v", result)
		}
		got := <-capturedCh
		if got.host != "play-isvc.default.example.com" || got.path != "/v1/models/play-isvc:predict" || got.method != http.MethodPost {
			t.Errorf("upstream received host=%q path=%q method=%q", got.host, got.path, got.method)
		}
		if got.authorization != "Bearer model-token" || got.trace != "abc" || got.contentType != "application/json" {
			t.Errorf("upstream headers = %+v", got)
		}
		if got.body != `{"instances":[[1,2]]}` {
			t.Errorf("upstream body = %q", got.body)
		}

		// A non-http scheme in status.url is rejected and never called.
		setStatusURL("ftp://play-isvc.default.example.com")
		status, body = playgroundClient.request(http.MethodPost, "/api/v1/playground/infer", request, map[string]string{"Content-Type": "application/json"})
		assertStatus(t, status, body, http.StatusBadRequest)

		// A path that tries to become an absolute URL is rejected.
		setStatusURL("http://play-isvc.default.example.com")
		badPath := []byte(`{"group":"serving.kserve.io","version":"v1beta1","resource":"inferenceservices","namespace":"default","name":"play-isvc","path":"//evil.example.com/steal","body":"{}"}`)
		status, body = playgroundClient.request(http.MethodPost, "/api/v1/playground/infer", badPath, map[string]string{"Content-Type": "application/json"})
		assertStatus(t, status, body, http.StatusBadRequest)

		// A user who cannot read the resource cannot use the playground on it.
		status, body = nobody.request(http.MethodPost, "/api/v1/playground/infer", request, map[string]string{"Content-Type": "application/json"})
		assertStatus(t, status, body, http.StatusForbidden)
	})

	t.Run("watch streams added, modified and deleted events", func(t *testing.T) {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()

		url := srv.URL + "/api/v1/watch?group=serving.kserve.io&version=v1beta1&resource=inferenceservices&namespace=default"
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
		if err != nil {
			t.Fatalf("new request: %v", err)
		}
		req.Header.Set("Authorization", "Bearer "+adminToken)
		resp, err := srv.Client().Do(req)
		if err != nil {
			t.Fatalf("open watch: %v", err)
		}
		defer func() { _ = resp.Body.Close() }()
		if resp.StatusCode != http.StatusOK {
			body, _ := io.ReadAll(resp.Body)
			t.Fatalf("watch status = %d, body = %s", resp.StatusCode, body)
		}
		if ct := resp.Header.Get("Content-Type"); !strings.HasPrefix(ct, "text/event-stream") {
			t.Fatalf("Content-Type = %q, want text/event-stream", ct)
		}

		reader := bufio.NewReader(resp.Body)
		if line, err := reader.ReadString('\n'); err != nil || !strings.HasPrefix(line, "retry:") {
			t.Fatalf("first SSE line = %q, err = %v", line, err)
		}

		// ADDED
		status, body := admin.post(kserveAPI+"/v1beta1/inferenceservices?namespace=default", isvc("watch-isvc"))
		if status != http.StatusCreated {
			t.Fatalf("create status = %d, body = %s", status, body)
		}
		event, data := readEventFor(t, reader, "ADDED", "watch-isvc")
		if event != "ADDED" || objectName(t, data) != "watch-isvc" {
			t.Fatalf("first event = %s %s", event, data)
		}

		// MODIFIED
		patch := []byte(`{"metadata":{"labels":{"watching":"true"}}}`)
		status, body = admin.request(http.MethodPatch, kserveAPI+"/v1beta1/inferenceservices/default/watch-isvc", patch, map[string]string{"Content-Type": "application/merge-patch+json"})
		if status != http.StatusOK {
			t.Fatalf("patch status = %d, body = %s", status, body)
		}
		event, data = readEventFor(t, reader, "MODIFIED", "watch-isvc")
		if event != "MODIFIED" || objectName(t, data) != "watch-isvc" {
			t.Fatalf("second event = %s %s", event, data)
		}

		// DELETED
		status, body = admin.delete(kserveAPI + "/v1beta1/inferenceservices/default/watch-isvc")
		if status != http.StatusOK {
			t.Fatalf("delete status = %d, body = %s", status, body)
		}
		event, data = readEventFor(t, reader, "DELETED", "watch-isvc")
		if event != "DELETED" || objectName(t, data) != "watch-isvc" {
			t.Fatalf("third event = %s %s", event, data)
		}
	})
}

// --- helpers ---

type client struct {
	t     *testing.T
	base  string
	http  *http.Client
	token string
}

func (c *client) request(method, path string, body []byte, headers map[string]string) (int, []byte) {
	c.t.Helper()
	var reader io.Reader
	if body != nil {
		reader = bytes.NewReader(body)
	}
	req, err := http.NewRequest(method, c.base+path, reader)
	if err != nil {
		c.t.Fatalf("new request: %v", err)
	}
	if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}
	for key, value := range headers {
		req.Header.Set(key, value)
	}
	resp, err := c.http.Do(req)
	if err != nil {
		c.t.Fatalf("%s %s: %v", method, path, err)
	}
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		c.t.Fatalf("read response: %v", err)
	}
	return resp.StatusCode, data
}

func (c *client) get(path string) (int, []byte) {
	return c.request(http.MethodGet, path, nil, nil)
}

func (c *client) post(path string, body []byte) (int, []byte) {
	headers := map[string]string{}
	if body != nil {
		headers["Content-Type"] = "application/json"
	}
	return c.request(http.MethodPost, path, body, headers)
}

func (c *client) put(path string, body []byte) (int, []byte) {
	return c.request(http.MethodPut, path, body, map[string]string{"Content-Type": "application/json"})
}

func (c *client) delete(path string) (int, []byte) {
	return c.request(http.MethodDelete, path, nil, nil)
}

func isvc(name string) []byte {
	return []byte(fmt.Sprintf(`{
		"apiVersion": "serving.kserve.io/v1beta1",
		"kind": "InferenceService",
		"metadata": {"name": %q},
		"spec": {
			"predictor": {
				"model": {
					"modelFormat": {"name": "sklearn"},
					"storageUri": "s3://models/demo"
				}
			}
		}
	}`, name))
}

func assertStatus(t *testing.T, status int, body []byte, want int) {
	t.Helper()
	if status != want {
		t.Fatalf("status = %d, want %d; body = %s", status, want, body)
	}
	var apiStatus struct {
		Kind    string `json:"kind"`
		Status  string `json:"status"`
		Message string `json:"message"`
		Code    int    `json:"code"`
	}
	if err := json.Unmarshal(body, &apiStatus); err != nil {
		t.Fatalf("response is not a Status object: %v; body = %s", err, body)
	}
	if apiStatus.Kind != "Status" || apiStatus.Code != want || apiStatus.Message == "" {
		t.Fatalf("Status = %+v, want kind Status with code %d and a message", apiStatus, want)
	}
}

func quietLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}

func contains(values []string, want string) bool {
	for _, v := range values {
		if v == want {
			return true
		}
	}
	return false
}

func readEvent(t *testing.T, reader *bufio.Reader) (string, []byte) {
	t.Helper()
	for {
		var event string
		var data []byte
		for {
			line, err := reader.ReadString('\n')
			if err != nil {
				t.Fatalf("read SSE stream: %v", err)
			}
			line = strings.TrimRight(line, "\r\n")
			switch {
			case strings.HasPrefix(line, "event:"):
				event = strings.TrimSpace(strings.TrimPrefix(line, "event:"))
			case strings.HasPrefix(line, "data:"):
				data = []byte(strings.TrimSpace(strings.TrimPrefix(line, "data:")))
			case line == "":
				// end of an SSE block
			}
			if line == "" {
				break
			}
		}
		if event == "" || event == "BOOKMARK" {
			continue
		}
		if event == "ERROR" {
			t.Fatalf("watch error event: %s", data)
		}
		return event, data
	}
}

// readEventFor reads events until one with the wanted type and object name
// arrives. A new watch can replay existing objects first, so other objects'
// events are skipped.
func readEventFor(t *testing.T, reader *bufio.Reader, wantEvent, wantName string) (string, []byte) {
	t.Helper()
	for {
		event, data := readEvent(t, reader)
		if event == wantEvent && eventObjectName(data) == wantName {
			return event, data
		}
	}
}

func eventObjectName(data []byte) string {
	var obj struct {
		Metadata struct {
			Name string `json:"name"`
		} `json:"metadata"`
	}
	if err := json.Unmarshal(data, &obj); err != nil {
		return ""
	}
	return obj.Metadata.Name
}

func objectName(t *testing.T, data []byte) string {
	t.Helper()
	var obj struct {
		Metadata struct {
			Name string `json:"name"`
		} `json:"metadata"`
	}
	if err := json.Unmarshal(data, &obj); err != nil {
		t.Fatalf("decode watch object: %v; data = %s", err, data)
	}
	return obj.Metadata.Name
}

func grantBasicUser(t *testing.T, cfg *rest.Config, username string) {
	t.Helper()
	client, err := kubernetes.NewForConfig(cfg)
	if err != nil {
		t.Fatalf("build admin typed client: %v", err)
	}
	binding := &rbacv1.ClusterRoleBinding{
		ObjectMeta: metav1.ObjectMeta{Name: "test-basic-" + username},
		RoleRef: rbacv1.RoleRef{
			APIGroup: "rbac.authorization.k8s.io",
			Kind:     "ClusterRole",
			Name:     "system:basic-user",
		},
		Subjects: []rbacv1.Subject{{Kind: "User", Name: username, APIGroup: "rbac.authorization.k8s.io"}},
	}
	_, err = client.RbacV1().ClusterRoleBindings().Create(context.Background(), binding, metav1.CreateOptions{})
	if err != nil && !apierrors.IsAlreadyExists(err) {
		t.Fatalf("grant basic user to %s: %v", username, err)
	}
}

func createEvent(t *testing.T, cfg *rest.Config, isvcName, eventName string) {
	t.Helper()
	client, err := kubernetes.NewForConfig(cfg)
	if err != nil {
		t.Fatalf("build admin typed client: %v", err)
	}
	now := metav1.Now()
	event := &corev1.Event{
		ObjectMeta:     metav1.ObjectMeta{Name: eventName, Namespace: "default"},
		InvolvedObject: corev1.ObjectReference{APIVersion: "serving.kserve.io/v1beta1", Kind: "InferenceService", Name: isvcName, Namespace: "default"},
		Reason:         "Created",
		Message:        "test event",
		Type:           "Normal",
		Source:         corev1.EventSource{Component: "kserve-ui-test"},
		FirstTimestamp: now,
		LastTimestamp:  now,
		Count:          1,
	}
	if _, err := client.CoreV1().Events("default").Create(context.Background(), event, metav1.CreateOptions{}); err != nil {
		t.Fatalf("create event: %v", err)
	}
}

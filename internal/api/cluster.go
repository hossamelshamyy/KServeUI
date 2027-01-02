// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strings"

	corev1 "k8s.io/api/core/v1"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

const (
	checkStatusOK         = "ok"
	checkStatusWarning    = "warning"
	checkStatusError      = "error"
	checkStatusInfo       = "info"
	kserveConfigMapName   = "inferenceservice-config"
	kserveDeployConfigKey = "deploy"
)

type clusterCheck struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	Status  string `json:"status"`
	Message string `json:"message"`
}

// deploymentMode reads deploy.defaultDeploymentMode from the KServe
// configuration ConfigMap. It returns "" when the ConfigMap or key cannot be
// read.
func (s *Server) deploymentMode(r *http.Request, uc *auth.UserClients) string {
	cm, err := uc.Typed.CoreV1().ConfigMaps(s.opts.KserveNamespace).Get(r.Context(), kserveConfigMapName, metav1.GetOptions{})
	if err != nil {
		return ""
	}
	return parseDeploymentMode(cm.Data[kserveDeployConfigKey])
}

// parseDeploymentMode extracts defaultDeploymentMode from the JSON value of
// the deploy key in inferenceservice-config.
func parseDeploymentMode(raw string) string {
	if strings.TrimSpace(raw) == "" {
		return ""
	}
	var deploy struct {
		DefaultDeploymentMode string `json:"defaultDeploymentMode"`
	}
	if err := json.Unmarshal([]byte(raw), &deploy); err != nil {
		return ""
	}
	return strings.TrimSpace(deploy.DefaultDeploymentMode)
}

// hasResource reports whether the API server serves a resource in a group
// version. Missing groups, forbidden discovery or unreachable aggregated APIs
// all count as "not available".
func hasResource(ctx context.Context, uc *auth.UserClients, groupVersion, resource string) bool {
	list, err := uc.Typed.Discovery().ServerResourcesForGroupVersion(groupVersion)
	if err != nil || list == nil {
		return false
	}
	for _, r := range list.APIResources {
		if r.Name == resource {
			return true
		}
	}
	return false
}

// handleClusterChecks reports the state of KServe and its dependencies in the
// cluster so the dashboard can explain what is missing.
func (s *Server) handleClusterChecks(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	ctx := r.Context()
	checks := make([]clusterCheck, 0, 10)

	ns := s.opts.KserveNamespace
	controllerVersion := s.detectKServeVersion(r, uc)

	// KServe controller Deployment
	switch deploy, err := uc.Typed.AppsV1().Deployments(ns).Get(ctx, kserveControllerDeployment, metav1.GetOptions{}); {
	case apierrors.IsNotFound(err):
		checks = append(checks, clusterCheck{
			ID: "kserve-controller", Title: "KServe controller", Status: checkStatusError,
			Message: fmt.Sprintf("Deployment %s/%s was not found. Is KServe installed?", ns, kserveControllerDeployment),
		})
	case apierrors.IsForbidden(err):
		checks = append(checks, clusterCheck{
			ID: "kserve-controller", Title: "KServe controller", Status: checkStatusWarning,
			Message: fmt.Sprintf("Your user may not read deployments in namespace %s.", ns),
		})
	case err != nil:
		checks = append(checks, clusterCheck{
			ID: "kserve-controller", Title: "KServe controller", Status: checkStatusWarning,
			Message: "Could not read the KServe controller Deployment: " + err.Error(),
		})
	default:
		available := false
		for _, condition := range deploy.Status.Conditions {
			if condition.Type == "Available" && condition.Status == corev1.ConditionTrue {
				available = true
				break
			}
		}
		status := checkStatusWarning
		message := fmt.Sprintf("Deployment %s/%s exists but is not available yet.", ns, kserveControllerDeployment)
		if available {
			status = checkStatusOK
			message = fmt.Sprintf("Deployment %s/%s is available", ns, kserveControllerDeployment)
			if controllerVersion != "" {
				message += " (" + controllerVersion + ")"
			}
			message += "."
		}
		checks = append(checks, clusterCheck{ID: "kserve-controller", Title: "KServe controller", Status: status, Message: message})
	}

	// KServe version match
	built := strings.TrimPrefix(s.info.KServeVersion, "v")
	switch {
	case controllerVersion == "":
		checks = append(checks, clusterCheck{
			ID: "kserve-version", Title: "KServe version", Status: checkStatusWarning,
			Message: fmt.Sprintf("The cluster's KServe version could not be detected. This UI targets KServe %s.", s.info.KServeVersion),
		})
	case strings.TrimPrefix(controllerVersion, "v") == built:
		checks = append(checks, clusterCheck{
			ID: "kserve-version", Title: "KServe version", Status: checkStatusOK,
			Message: fmt.Sprintf("The cluster runs KServe %s, matching this UI.", controllerVersion),
		})
	default:
		checks = append(checks, clusterCheck{
			ID: "kserve-version", Title: "KServe version", Status: checkStatusWarning,
			Message: fmt.Sprintf("The cluster runs KServe %s but this UI was built for %s. Some fields or actions may not match.", controllerVersion, s.info.KServeVersion),
		})
	}

	// Deployment mode
	if mode := s.deploymentMode(r, uc); mode == "" {
		checks = append(checks, clusterCheck{
			ID: "deployment-mode", Title: "Deployment mode", Status: checkStatusWarning,
			Message: fmt.Sprintf("Could not read deploy.defaultDeploymentMode from ConfigMap %s/%s.", ns, kserveConfigMapName),
		})
	} else {
		checks = append(checks, clusterCheck{
			ID: "deployment-mode", Title: "Deployment mode", Status: checkStatusOK,
			Message: "KServe runs in " + mode + " mode.",
		})
	}

	// KServe CRDs from the catalog
	missing := missingKServeResources(ctx, uc, s)
	if len(missing) == 0 {
		checks = append(checks, clusterCheck{
			ID: "kserve-crds", Title: "KServe resources", Status: checkStatusOK,
			Message: "All KServe resource kinds used by this UI are installed.",
		})
	} else {
		checks = append(checks, clusterCheck{
			ID: "kserve-crds", Title: "KServe resources", Status: checkStatusWarning,
			Message: "KServe resources missing in this cluster: " + strings.Join(missing, ", ") + ".",
		})
	}

	// LocalModel cache controller and node agent. They are optional: a
	// regular KServe install does not include them.
	localModelCRDs := []string{"localmodelcaches", "localmodelnamespacecaches", "localmodelnodegroups", "localmodelnodes"}
	localModelInstalled := true
	for _, resource := range localModelCRDs {
		if !hasResource(ctx, uc, "serving.kserve.io/v1alpha1", resource) {
			localModelInstalled = false
			break
		}
	}
	if !localModelInstalled {
		checks = append(checks, clusterCheck{
			ID: "localmodel", Title: "LocalModel cache", Status: checkStatusWarning,
			Message: "LocalModel cache CRDs are not installed. Install the KServe LocalModel addon to cache models on nodes.",
		})
	} else {
		addLocalModelCheck := func(id, title, deploymentName string, daemonSet bool) {
			status := checkStatusWarning
			var message string
			if daemonSet {
				ds, err := uc.Typed.AppsV1().DaemonSets(ns).Get(ctx, deploymentName, metav1.GetOptions{})
				switch {
				case apierrors.IsNotFound(err):
					message = fmt.Sprintf("DaemonSet %s/%s was not found.", ns, deploymentName)
				case apierrors.IsForbidden(err):
					message = fmt.Sprintf("Your user may not read DaemonSets in namespace %s.", ns)
				case err != nil:
					message = "Could not read the LocalModel node agent DaemonSet: " + err.Error()
				case ds.Status.NumberReady > 0 && ds.Status.NumberReady >= ds.Status.DesiredNumberScheduled && ds.Status.DesiredNumberScheduled > 0:
					status = checkStatusOK
					message = fmt.Sprintf("DaemonSet %s/%s is ready on %d node(s).", ns, deploymentName, ds.Status.NumberReady)
				default:
					message = fmt.Sprintf("DaemonSet %s/%s has %d of %d nodes ready.", ns, deploymentName, ds.Status.NumberReady, ds.Status.DesiredNumberScheduled)
				}
			} else {
				deploy, err := uc.Typed.AppsV1().Deployments(ns).Get(ctx, deploymentName, metav1.GetOptions{})
				switch {
				case apierrors.IsNotFound(err):
					message = fmt.Sprintf("Deployment %s/%s was not found.", ns, deploymentName)
				case apierrors.IsForbidden(err):
					message = fmt.Sprintf("Your user may not read Deployments in namespace %s.", ns)
				case err != nil:
					message = "Could not read the LocalModel controller Deployment: " + err.Error()
				default:
					available := false
					for _, condition := range deploy.Status.Conditions {
						if condition.Type == "Available" && condition.Status == corev1.ConditionTrue {
							available = true
							break
						}
					}
					if available {
						status = checkStatusOK
						message = fmt.Sprintf("Deployment %s/%s is available.", ns, deploymentName)
					} else {
						message = fmt.Sprintf("Deployment %s/%s exists but is not available yet.", ns, deploymentName)
					}
				}
			}
			checks = append(checks, clusterCheck{ID: id, Title: title, Status: status, Message: message})
		}
		addLocalModelCheck("localmodel-controller", "LocalModel cache controller", "kserve-localmodel-controller-manager", false)
		addLocalModelCheck("localmodel-agent", "LocalModel node agent", "kserve-localmodelnode-agent", true)
		summaryStatus := checkStatusOK
		summaryMessage := "LocalModel cache CRDs, controller and node agent are ready."
		for _, check := range checks[len(checks)-2:] {
			if check.Status != checkStatusOK {
				summaryStatus = checkStatusWarning
				summaryMessage = check.Message
				break
			}
		}
		checks = append(checks, clusterCheck{ID: "localmodel", Title: "LocalModel cache", Status: summaryStatus, Message: summaryMessage})
	}

	// KernelCache is optional and installed only when the cluster has its CRDs
	// and node agent.
	kernelCacheCRDs := []string{"kernelcaches", "kernelcachecaptures", "kernelcachenodegroups", "kernelcachenodes"}
	kernelCacheInstalled := true
	for _, resource := range kernelCacheCRDs {
		if !hasResource(ctx, uc, "serving.kserve.io/v1alpha1", resource) {
			kernelCacheInstalled = false
			break
		}
	}
	if !kernelCacheInstalled {
		checks = append(checks, clusterCheck{
			ID: "kernelcache", Title: "Kernel cache", Status: checkStatusInfo,
			Message: "KernelCache CRDs are not installed. Kernel Cache is supported only when the cluster already has its CRDs and controllers.",
		})
	} else {
		status := checkStatusOK
		var message string
		ds, err := uc.Typed.AppsV1().DaemonSets(ns).Get(ctx, "kserve-kernelcachenode-agent", metav1.GetOptions{})
		switch {
		case apierrors.IsNotFound(err):
			status = checkStatusWarning
			message = fmt.Sprintf("KernelCache CRDs are installed but DaemonSet %s/%s was not found.", ns, "kserve-kernelcachenode-agent")
		case apierrors.IsForbidden(err):
			status = checkStatusWarning
			message = fmt.Sprintf("Your user may not read the KernelCache node agent DaemonSet in namespace %s.", ns)
		case err != nil:
			status = checkStatusWarning
			message = "Could not read the KernelCache node agent DaemonSet: " + err.Error()
		case ds.Status.NumberReady == 0 && ds.Status.DesiredNumberScheduled == 0:
			message = "KernelCache CRDs and node agent are installed; no nodes currently run the agent."
		default:
			message = fmt.Sprintf("KernelCache CRDs are installed and %d of %d node agent pod(s) are ready.", ds.Status.NumberReady, ds.Status.DesiredNumberScheduled)
			if ds.Status.NumberReady < ds.Status.DesiredNumberScheduled {
				status = checkStatusWarning
			}
		}
		checks = append(checks, clusterCheck{ID: "kernelcache", Title: "Kernel cache", Status: status, Message: message})
	}

	// Dependencies
	addons := []struct {
		id, title, groupVersion, resource, missingStatus, missingMessage, presentMessage string
	}{
		{"cert-manager", "cert-manager", "cert-manager.io/v1", "certificates", checkStatusWarning,
			"cert-manager is not detected. KServe needs it for webhook certificates.", "cert-manager is installed."},
		{"gateway-api", "Gateway API", "gateway.networking.k8s.io/v1", "gateways", checkStatusInfo,
			"Gateway API is not installed (optional).", "Gateway API is installed."},
		{"knative", "Knative Serving", "serving.knative.dev/v1", "services", checkStatusInfo,
			"Knative Serving is not installed (optional, needed for Serverless mode).", "Knative Serving is installed."},
		{"keda", "KEDA", "keda.sh/v1alpha1", "scaledobjects", checkStatusInfo,
			"KEDA is not installed (optional, needed for KEDA autoscaling).", "KEDA is installed."},
		{"leaderworkerset", "LeaderWorkerSet", "leaderworkerset.x-k8s.io/v1", "leaderworkersets", checkStatusInfo,
			"LeaderWorkerSet is not installed (optional, needed for multi-node LLM services).", "LeaderWorkerSet is installed."},
		{"istio", "Istio", "networking.istio.io/v1", "virtualservices", checkStatusInfo,
			"Istio is not installed (optional, used for some networking setups).", "Istio is installed."},
	}
	for _, addon := range addons {
		if hasResource(ctx, uc, addon.groupVersion, addon.resource) {
			checks = append(checks, clusterCheck{ID: addon.id, Title: addon.title, Status: checkStatusOK, Message: addon.presentMessage})
		} else {
			checks = append(checks, clusterCheck{ID: addon.id, Title: addon.title, Status: addon.missingStatus, Message: addon.missingMessage})
		}
	}

	// Prometheus configuration of the UI itself
	if s.opts.PrometheusURL != "" {
		checks = append(checks, clusterCheck{
			ID: "prometheus", Title: "Prometheus", Status: checkStatusOK,
			Message: "Prometheus is configured for the UI; metrics charts are available.",
		})
	} else {
		checks = append(checks, clusterCheck{
			ID: "prometheus", Title: "Prometheus", Status: checkStatusInfo,
			Message: "Prometheus is not configured (optional). Set KSERVE_UI_PROMETHEUS_URL to enable metrics charts.",
		})
	}

	writeJSON(w, http.StatusOK, map[string]any{"checks": checks})
}

func missingKServeResources(ctx context.Context, uc *auth.UserClients, s *Server) []string {
	var missing []string
	checked := map[string]bool{}
	for _, res := range s.catalog.Resources() {
		if !res.KServe {
			continue
		}
		key := res.Group + "/" + res.Version + "/" + res.Resource
		if checked[key] {
			continue
		}
		checked[key] = true
		if !hasResource(ctx, uc, res.Group+"/"+res.Version, res.Resource) {
			missing = append(missing, fmt.Sprintf("%s (%s)", res.Kind, res.Version))
		}
	}
	sort.Strings(missing)
	return missing
}

var _ = metav1.Now

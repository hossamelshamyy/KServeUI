// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"net/http"

	authenticationv1 "k8s.io/api/authentication/v1"
	authorizationv1 "k8s.io/api/authorization/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime/schema"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

func (s *Server) handleHealthz(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// configResponse is what the browser needs to know before login.
type configResponse struct {
	UIVersion                  string `json:"uiVersion"`
	KServeVersion              string `json:"kserveVersion"`
	PrometheusConfigured       bool   `json:"prometheusConfigured"`
	PlaygroundTargetConfigured bool   `json:"playgroundTargetConfigured"`
}

func (s *Server) handleConfig(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, configResponse{
		UIVersion:                  s.info.Version,
		KServeVersion:              s.info.KServeVersion,
		PrometheusConfigured:       s.opts.PrometheusURL != "",
		PlaygroundTargetConfigured: s.opts.PlaygroundTarget != "",
	})
}

type userInfo struct {
	Username string   `json:"username"`
	UID      string   `json:"uid"`
	Groups   []string `json:"groups"`
}

type authVerifyResponse struct {
	User             userInfo                          `json:"user"`
	ResourceRules    []authorizationv1.ResourceRule    `json:"resourceRules"`
	NonResourceRules []authorizationv1.NonResourceRule `json:"nonResourceRules"`
}

// handleAuthVerify checks the token against the API server and returns the
// identity and the user's permission rules. The token is validated by the
// SelfSubjectReview call itself.
func (s *Server) handleAuthVerify(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	ctx := r.Context()

	review, err := uc.Typed.AuthenticationV1().SelfSubjectReviews().Create(ctx, &authenticationv1.SelfSubjectReview{}, metav1.CreateOptions{})
	if err != nil {
		writeKubeError(w, err)
		return
	}

	namespace := r.URL.Query().Get("namespace")
	if namespace == "" {
		// The API server rejects a rules review without a namespace. "default"
		// still includes all cluster-scoped rules alongside that namespace.
		namespace = "default"
	}
	rulesReview, err := uc.Typed.AuthorizationV1().SelfSubjectRulesReviews().Create(ctx, &authorizationv1.SelfSubjectRulesReview{
		Spec: authorizationv1.SelfSubjectRulesReviewSpec{Namespace: namespace},
	}, metav1.CreateOptions{})
	if err != nil {
		writeKubeError(w, err)
		return
	}

	info := review.Status.UserInfo
	resp := authVerifyResponse{
		User:             userInfo{Username: info.Username, UID: info.UID, Groups: info.Groups},
		ResourceRules:    rulesReview.Status.ResourceRules,
		NonResourceRules: rulesReview.Status.NonResourceRules,
	}
	if resp.User.Groups == nil {
		resp.User.Groups = []string{}
	}
	if resp.ResourceRules == nil {
		resp.ResourceRules = []authorizationv1.ResourceRule{}
	}
	if resp.NonResourceRules == nil {
		resp.NonResourceRules = []authorizationv1.NonResourceRule{}
	}
	writeJSON(w, http.StatusOK, resp)
}

type versionResponse struct {
	UIVersion            string `json:"uiVersion"`
	KServeVersion        string `json:"kserveVersion"`
	KubernetesVersion    string `json:"kubernetesVersion"`
	ClusterKServeVersion string `json:"clusterKserveVersion,omitempty"`
	DeploymentMode       string `json:"deploymentMode,omitempty"`
}

func (s *Server) handleVersion(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	serverVersion, err := uc.Typed.Discovery().ServerVersion()
	if err != nil {
		writeKubeError(w, err)
		return
	}
	resp := versionResponse{
		UIVersion:         s.info.Version,
		KServeVersion:     s.info.KServeVersion,
		KubernetesVersion: serverVersion.GitVersion,
		DeploymentMode:    s.deploymentMode(r, uc),
	}
	if detected := s.detectKServeVersion(r, uc); detected != "" {
		resp.ClusterKServeVersion = detected
	}
	writeJSON(w, http.StatusOK, resp)
}

// gvrFromPath builds the GroupVersionResource from the request path. "core"
// stands for the core API group, which has no group name in URLs.
func gvrFromPath(r *http.Request) schema.GroupVersionResource {
	return gvrFromParts(r.PathValue("group"), r.PathValue("version"), r.PathValue("resource"))
}

func gvrFromParts(group, version, resource string) schema.GroupVersionResource {
	if group == "core" {
		group = ""
	}
	return schema.GroupVersionResource{Group: group, Version: version, Resource: resource}
}

// pathNamespace returns the namespace path segment. "-" stands for a
// cluster-scoped resource.
func pathNamespace(r *http.Request) string {
	ns := r.PathValue("namespace")
	if ns == "-" {
		return ""
	}
	return ns
}

// writeOptions returns the dry-run value and field validation mode for a
// write. Field validation defaults to Strict so that unknown or misspelled
// fields are rejected before anything changes.
func writeOptions(r *http.Request) ([]string, string) {
	q := r.URL.Query()
	var dryRun []string
	if value := q.Get("dryRun"); value != "" {
		dryRun = []string{value}
	}
	fieldValidation := q.Get("fieldValidation")
	if fieldValidation == "" {
		fieldValidation = metav1.FieldValidationStrict
	}
	return dryRun, fieldValidation
}

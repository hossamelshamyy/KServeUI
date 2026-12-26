// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"net/http"
	"strings"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

const (
	kserveControllerDeployment = "kserve-controller-manager"
	kserveControllerContainer  = "manager"
)

// detectKServeVersion reads the image tag of the KServe controller Deployment.
// It returns an empty string when the Deployment cannot be read or carries no
// version tag.
func (s *Server) detectKServeVersion(r *http.Request, uc *auth.UserClients) string {
	deploy, err := uc.Typed.AppsV1().Deployments(s.opts.KserveNamespace).Get(r.Context(), kserveControllerDeployment, metav1.GetOptions{})
	if err != nil {
		return ""
	}
	for _, container := range deploy.Spec.Template.Spec.Containers {
		if container.Name == kserveControllerContainer {
			return imageTag(container.Image)
		}
	}
	for _, container := range deploy.Spec.Template.Spec.Containers {
		if tag := imageTag(container.Image); tag != "" {
			return tag
		}
	}
	return ""
}

// imageTag returns the tag of a container image reference, or "" when the
// image has no tag or uses "latest".
func imageTag(image string) string {
	image = strings.TrimSpace(image)
	if i := strings.LastIndex(image, "@"); i >= 0 {
		image = image[:i]
	}
	colon := strings.LastIndex(image, ":")
	slash := strings.LastIndex(image, "/")
	if colon <= slash {
		return ""
	}
	tag := image[colon+1:]
	if tag == "" || tag == "latest" {
		return ""
	}
	return tag
}

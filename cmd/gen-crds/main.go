// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

// Command gen-crds generates JSON schemas for the KServe CRDs from the KServe
// source at the tag matching VERSION.
//
// It reads CRD manifests from <src>/config/crd/full (default source:
// .cache/kserve/v<VERSION>, created by hack/fetch-kserve.sh) and writes, under
// <out>/<major.minor.patch>/:
//
//   - one JSON file per resource and served version, with the OpenAPI schema,
//     printer columns and subresources;
//   - index.json listing all resources and the KServe tag and commit they came
//     from;
//   - crds/, a copy of the raw CRD manifests for the integration tests.
//
// The output is deterministic, so `make verify` can detect drift.
package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"

	yamlutil "k8s.io/apimachinery/pkg/util/yaml"
	"sigs.k8s.io/yaml"
)

const generatorVersion = "kserve-ui gen-crds 1"

type crdManifest struct {
	APIVersion string `json:"apiVersion"`
	Kind       string `json:"kind"`
	Metadata   struct {
		Name string `json:"name"`
	} `json:"metadata"`
	Spec struct {
		Group string `json:"group"`
		Names struct {
			Kind       string   `json:"kind"`
			Plural     string   `json:"plural"`
			Singular   string   `json:"singular"`
			ListKind   string   `json:"listKind"`
			ShortNames []string `json:"shortNames"`
			Categories []string `json:"categories"`
		} `json:"names"`
		Scope    string `json:"scope"`
		Versions []struct {
			Name   string `json:"name"`
			Served bool   `json:"served"`
			// Storage indicates the storage version.
			Storage bool `json:"storage"`
			Schema  *struct {
				OpenAPIV3Schema map[string]any `json:"openAPIV3Schema"`
			} `json:"schema"`
			Subresources             map[string]any  `json:"subresources"`
			AdditionalPrinterColumns []printerColumn `json:"additionalPrinterColumns"`
		} `json:"versions"`
	} `json:"spec"`
}

type printerColumn struct {
	Name        string `json:"name"`
	Type        string `json:"type"`
	Format      string `json:"format,omitempty"`
	Description string `json:"description,omitempty"`
	JSONPath    string `json:"jsonPath"`
	Priority    int32  `json:"priority,omitempty"`
}

// resourceSchema is the content of one <resource>.<version>.json file.
type resourceSchema struct {
	Group           string          `json:"group"`
	Version         string          `json:"version"`
	Kind            string          `json:"kind"`
	Plural          string          `json:"plural"`
	Singular        string          `json:"singular"`
	ListKind        string          `json:"listKind,omitempty"`
	ShortNames      []string        `json:"shortNames,omitempty"`
	Categories      []string        `json:"categories,omitempty"`
	Scope           string          `json:"scope"`
	Served          bool            `json:"served"`
	Storage         bool            `json:"storage"`
	Subresources    map[string]any  `json:"subresources,omitempty"`
	PrinterColumns  []printerColumn `json:"printerColumns,omitempty"`
	OpenAPIV3Schema map[string]any  `json:"openAPIV3Schema"`
	SourceManifest  string          `json:"sourceManifest"`
}

// indexResource is one entry in index.json.
type indexResource struct {
	Group      string   `json:"group"`
	Version    string   `json:"version"`
	Kind       string   `json:"kind"`
	Plural     string   `json:"plural"`
	Singular   string   `json:"singular"`
	ListKind   string   `json:"listKind,omitempty"`
	ShortNames []string `json:"shortNames,omitempty"`
	Categories []string `json:"categories,omitempty"`
	Scope      string   `json:"scope"`
	Served     bool     `json:"served"`
	Storage    bool     `json:"storage"`
	Schema     string   `json:"schema"`
	Manifest   string   `json:"manifest"`
}

type kserveInfo struct {
	Tag     string `json:"tag"`
	Commit  string `json:"commit"`
	Version string `json:"version"`
}

type indexFile struct {
	KServe    kserveInfo      `json:"kserve"`
	Generator string          `json:"generator"`
	Resources []indexResource `json:"resources"`
}

type sourceFile struct {
	manifestPath string // relative to the KServe source, for provenance
	baseName     string
	content      []byte
	crd          crdManifest
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "gen-crds:", err)
		os.Exit(1)
	}
}

func run() error {
	versionRaw, err := os.ReadFile("VERSION")
	if err != nil {
		return fmt.Errorf("read VERSION: %w", err)
	}
	version := strings.TrimSpace(string(versionRaw))
	base := version
	if suffix := strings.IndexByte(base, '-'); suffix >= 0 {
		base = base[:suffix]
	}
	tag := "v" + base

	src := flag.String("src", filepath.Join(".cache", "kserve", tag), "KServe source checkout")
	out := flag.String("out", filepath.Join("schemas", "kserve"), "output directory (one sub-directory per version)")
	flag.Parse()

	if *src == "" || *out == "" {
		return errors.New("-src and -out must not be empty")
	}
	if _, err := os.Stat(filepath.Join(*src, "config", "crd", "full")); err != nil {
		return fmt.Errorf("KServe source not found at %s (run: make fetch-kserve): %w", *src, err)
	}

	commit, err := gitOutput(*src, "rev-parse", "HEAD")
	if err != nil {
		return fmt.Errorf("read the commit of the KServe source: %w", err)
	}
	described, err := gitOutput(*src, "describe", "--tags", "--exact-match", "HEAD")
	if err != nil || described != tag {
		return fmt.Errorf("KServe source %s is not checked out at tag %s", *src, tag)
	}

	sources, err := collectCRDs(*src, base)
	if err != nil {
		return err
	}

	baseDir := filepath.Join(*out, base)
	if err := os.RemoveAll(baseDir); err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Join(baseDir, "crds"), 0o755); err != nil {
		return err
	}

	index := indexFile{
		KServe:    kserveInfo{Tag: tag, Commit: commit, Version: base},
		Generator: generatorVersion,
	}

	for _, src := range sources {
		if err := os.WriteFile(filepath.Join(baseDir, "crds", src.baseName), src.content, 0o644); err != nil {
			return err
		}
		for _, version := range src.crd.Spec.Versions {
			if version.Schema == nil || len(version.Schema.OpenAPIV3Schema) == 0 {
				continue
			}
			fileName := fmt.Sprintf("%s.%s.json", strings.ToLower(src.crd.Spec.Names.Plural), version.Name)
			schema := resourceSchema{
				Group:           src.crd.Spec.Group,
				Version:         version.Name,
				Kind:            src.crd.Spec.Names.Kind,
				Plural:          src.crd.Spec.Names.Plural,
				Singular:        src.crd.Spec.Names.Singular,
				ListKind:        src.crd.Spec.Names.ListKind,
				ShortNames:      src.crd.Spec.Names.ShortNames,
				Categories:      src.crd.Spec.Names.Categories,
				Scope:           src.crd.Spec.Scope,
				Served:          version.Served,
				Storage:         version.Storage,
				Subresources:    version.Subresources,
				PrinterColumns:  version.AdditionalPrinterColumns,
				OpenAPIV3Schema: version.Schema.OpenAPIV3Schema,
				SourceManifest:  src.manifestPath,
			}
			if err := writeJSON(filepath.Join(baseDir, fileName), schema); err != nil {
				return err
			}
			index.Resources = append(index.Resources, indexResource{
				Group:      schema.Group,
				Version:    schema.Version,
				Kind:       schema.Kind,
				Plural:     schema.Plural,
				Singular:   schema.Singular,
				ListKind:   schema.ListKind,
				ShortNames: schema.ShortNames,
				Categories: schema.Categories,
				Scope:      schema.Scope,
				Served:     schema.Served,
				Storage:    schema.Storage,
				Schema:     fileName,
				Manifest:   filepath.ToSlash(filepath.Join("crds", src.baseName)),
			})
		}
	}

	sort.Slice(index.Resources, func(i, j int) bool {
		a, b := index.Resources[i], index.Resources[j]
		if a.Group != b.Group {
			return a.Group < b.Group
		}
		if a.Plural != b.Plural {
			return a.Plural < b.Plural
		}
		return a.Version < b.Version
	})

	if err := writeJSON(filepath.Join(baseDir, "index.json"), index); err != nil {
		return err
	}

	fmt.Printf("generated %d resource versions from KServe %s (%s) into %s\n", len(index.Resources), tag, commit[:12], baseDir)
	return nil
}

func collectCRDs(src, baseVersion string) ([]sourceFile, error) {
	root := filepath.Join(src, "config", "crd", "full")
	var out []sourceFile
	seenBase := map[string]string{}

	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || (!strings.HasSuffix(path, ".yaml") && !strings.HasSuffix(path, ".yml")) {
			return nil
		}
		// Skip kustomize patch fragments such as isvc_conversion_webhook_patch.yaml.
		if strings.HasSuffix(d.Name(), "_patch.yaml") || strings.HasSuffix(d.Name(), "_patch.yml") {
			return nil
		}
		content, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		var crd crdManifest
		if err := yaml.Unmarshal(content, &crd); err != nil {
			return fmt.Errorf("parse %s: %w", path, err)
		}
		if crd.Kind != "CustomResourceDefinition" || crd.Metadata.Name == "" || len(crd.Spec.Versions) == 0 {
			return nil
		}
		rel, err := filepath.Rel(src, path)
		if err != nil {
			return err
		}
		base := filepath.Base(path)
		if prev, ok := seenBase[base]; ok {
			return fmt.Errorf("duplicate CRD file name %s (%s and %s)", base, prev, rel)
		}
		seenBase[base] = rel
		out = append(out, sourceFile{manifestPath: filepath.ToSlash(rel), baseName: base, content: content, crd: crd})
		return nil
	})
	if err != nil {
		return nil, err
	}
	sort.Slice(out, func(i, j int) bool { return out[i].manifestPath < out[j].manifestPath })
	if len(out) == 0 {
		return nil, fmt.Errorf("no CustomResourceDefinitions found under %s", root)
	}
	installCRDs, err := collectInstallCRDs(src, baseVersion, seenBase)
	if err != nil {
		return nil, err
	}
	out = append(out, installCRDs...)
	sort.Slice(out, func(i, j int) bool { return out[i].manifestPath < out[j].manifestPath })
	return out, nil
}

// collectInstallCRDs adds KernelCache CRDs that ship in the pinned release
// install manifest but are not part of config/crd/full.
func collectInstallCRDs(src, baseVersion string, seenBase map[string]string) ([]sourceFile, error) {
	rel := filepath.Join("install", "v"+baseVersion, "kserve.yaml")
	path := filepath.Join(src, rel)
	content, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	decoder := yamlutil.NewYAMLOrJSONDecoder(bytes.NewReader(content), 4096)
	var out []sourceFile
	for {
		var raw json.RawMessage
		if err := decoder.Decode(&raw); err != nil {
			if errors.Is(err, io.EOF) {
				break
			}
			return nil, fmt.Errorf("parse %s: %w", path, err)
		}
		if len(bytes.TrimSpace(raw)) == 0 {
			continue
		}
		var crd crdManifest
		if err := json.Unmarshal(raw, &crd); err != nil {
			return nil, fmt.Errorf("parse %s: %w", path, err)
		}
		if crd.Kind != "CustomResourceDefinition" || crd.Metadata.Name == "" || len(crd.Spec.Versions) == 0 {
			continue
		}
		plural := crd.Spec.Names.Plural
		if !strings.HasPrefix(plural, "kernelcache") {
			continue
		}
		base := crd.Metadata.Name + ".yaml"
		if prev, ok := seenBase[base]; ok {
			return nil, fmt.Errorf("duplicate CRD file name %s (%s and %s)", base, prev, rel)
		}
		seenBase[base] = rel
		manifestPath := filepath.ToSlash(rel) + "#" + crd.Metadata.Name
		out = append(out, sourceFile{
			manifestPath: manifestPath,
			baseName:     base,
			content:      append([]byte(nil), raw...),
			crd:          crd,
		})
	}
	return out, nil
}

func writeJSON(path string, value any) error {
	data, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')
	return os.WriteFile(path, data, 0o644)
}

func gitOutput(dir string, args ...string) (string, error) {
	cmd := exec.Command("git", append([]string{"-C", dir}, args...)...)
	out, err := cmd.Output()
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(string(out)), nil
}

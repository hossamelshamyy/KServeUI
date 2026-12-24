#!/usr/bin/env bash
# Copyright 2026 The KServe UI Authors
# SPDX-License-Identifier: MIT
#
# Checks copyright and SPDX headers on source files.
set -euo pipefail
cd "$(dirname "$0")/.."

fail=0

check() {
  local file="$1"
  if ! head -n 5 "$file" | grep -q "Copyright 2026 The KServe UI Authors"; then
    echo "missing copyright header: $file" >&2
    fail=1
  fi
  if ! head -n 5 "$file" | grep -q "SPDX-License-Identifier: MIT"; then
    echo "missing SPDX header: $file" >&2
    fail=1
  fi
}

while IFS= read -r -d '' f; do check "$f"; done < <(
  find cmd internal -name '*.go' -not -path '*/testdata/*' -print0 2>/dev/null
)
while IFS= read -r -d '' f; do check "$f"; done < <(
  find tests -name '*.go' -not -path '*/testdata/*' -print0 2>/dev/null
)
while IFS= read -r -d '' f; do check "$f"; done < <(
  find web/src -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.css' \) \
    -not -path '*/generated/*' -print0 2>/dev/null
)
while IFS= read -r -d '' f; do check "$f"; done < <(
  find hack -name '*.sh' -print0 2>/dev/null
)

if [ "$fail" -ne 0 ]; then
  exit 1
fi
echo "license headers ok"

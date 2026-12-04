#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
export VITE_PAGES_DEMO=1
export VITE_PAGES_VERSION="${GITHUB_SHA:-local}"
npm --prefix frontend run build -- --outDir dist-pages
(
  cd backend
  GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o ../frontend/dist-pages/demo.wasm ./cmd/pages
)
gzip -n -9 frontend/dist-pages/demo.wasm
cp "$(go env GOROOT)/lib/wasm/wasm_exec.js" frontend/dist-pages/

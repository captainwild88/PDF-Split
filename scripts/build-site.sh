#!/usr/bin/env bash
# Copy the static site into _site. Nothing is downloaded or compiled.
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-_site}"
rm -rf "$out"
mkdir -p "$out/vendor"
cp index.html styles.css app.js epub.js word.js "$out/"
cp vendor/pdf-lib.min.js vendor/fflate.min.js vendor/pdf.min.mjs vendor/pdf.worker.min.mjs "$out/vendor/"
test -s "$out/index.html"
test -s "$out/app.js"
test -s "$out/epub.js"
test -s "$out/word.js"
test -s "$out/styles.css"
test -s "$out/vendor/pdf-lib.min.js"
test -s "$out/vendor/fflate.min.js"
test -s "$out/vendor/pdf.min.mjs"
test -s "$out/vendor/pdf.worker.min.mjs"
if grep -q 'sourceMappingURL' "$out/vendor/pdf-lib.min.js" "$out/vendor/fflate.min.js" "$out/vendor/pdf.min.mjs" "$out/vendor/pdf.worker.min.mjs"; then
  echo "Vendor scripts must not reference a source map." >&2
  exit 1
fi
matches="$(grep -RInE --exclude='pdf-lib.min.js' --exclude='pdf.min.mjs' --exclude='pdf.worker.min.mjs' 'https?://' "$out" || true)"
bad="$(printf '%s\n' "$matches" | grep -v 'http://www.w3.org/2000/svg' | grep -v '^$' || true)"
if [ -n "$bad" ]; then
  printf '%s\n' "$bad" >&2
  echo "Published files must not reference other websites." >&2
  exit 1
fi
echo "Built $out"

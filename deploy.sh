#!/bin/bash
# Deploy the issue page to https://asterism.dfunkt.art/cyberfunk-1/ (Vercel project "asterism").
# Copies site/ into host/cyberfunk-1/ without the local media: on its own host the page plays the
# hosted files under /media/. host/cyberfunk-1/ is generated, so it is not in git.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
python3 -I "$HERE/build_records.py"
rm -rf "$HERE/host/cyberfunk-1"
mkdir -p "$HERE/host/cyberfunk-1"
cp "$HERE/site/index.html" "$HERE/site/issue.css" "$HERE/site/issue.js" "$HERE/site/records.js" "$HERE/host/cyberfunk-1/"
cp -R "$HERE/site/fonts" "$HERE/host/cyberfunk-1/fonts"
# the web's read-only page at /web/; it reads ../records.js and ../issue.css, so those sit at the root too
rm -rf "$HERE/host/web" "$HERE/host/fonts"
cp -R "$HERE/site/web" "$HERE/host/web"
cp "$HERE/site/records.js" "$HERE/site/issue.css" "$HERE/host/"
cp -R "$HERE/site/fonts" "$HERE/host/fonts"
# the landing page at /about/ (the bare domain redirects there), and the newest signed extension
rm -rf "$HERE/host/about"
cp -R "$HERE/site/about" "$HERE/host/about"
XPI="$(ls -t "$HERE"/dist/*.xpi 2>/dev/null | head -1 || true)"
if [ -n "$XPI" ]; then cp "$XPI" "$HERE/host/asterism.xpi"; else echo "note: no signed .xpi in dist/; the install link will 404"; fi
cd "$HERE/host" && npx --yes vercel deploy --prod

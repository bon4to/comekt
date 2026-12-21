#!/usr/bin/env bash
# Builds build/Comekt.ipa unsigned, for a sideloading tool to sign. Optional argument: the version, e.g. v0.3.0.
set -euo pipefail
cd "$(dirname "$0")"
version=${1:-}

xcodegen generate
rm -rf build
xcodebuild archive -project Comekt.xcodeproj -scheme Comekt \
  -destination 'generic/platform=iOS' -archivePath build/Comekt.xcarchive \
  CODE_SIGNING_ALLOWED=NO ${version:+MARKETING_VERSION="${version#v}"}

# an .ipa is a zip with the app inside Payload/
mkdir build/Payload
cp -R build/Comekt.xcarchive/Products/Applications/Comekt.app build/Payload/
(cd build && zip -qry Comekt.ipa Payload)

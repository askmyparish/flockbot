#!/usr/bin/env bash
# Packs a built Flockbot.app into a disk image: adapters/macos/dmg.sh APP DMG
#
# One disk image serves new installs and Sparkle updates alike. It holds the
# app and a link to Applications, so people install by dragging one onto the
# other, and it carries no license agreement, which would stop Sparkle from
# mounting it.
set -euo pipefail

app="$1"
dmg="$2"

staging="$(mktemp -d)"
trap 'rm -rf -- "$staging"' EXIT
ditto "$app" "$staging/Flockbot.app"
ln -s /Applications "$staging/Applications"
hdiutil create -quiet -volname Flockbot -srcfolder "$staging" -fs HFS+ -format UDZO -ov "$dmg"

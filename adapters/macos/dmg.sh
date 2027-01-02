#!/usr/bin/env bash
# Packs a built Flockbot.app into a disk image: adapters/macos/dmg.sh APP DMG
#
# One disk image serves new installs and Sparkle updates alike. It holds the
# app and a link to Applications, so people install by dragging one onto the
# other, and it carries no license agreement, which would stop Sparkle from
# mounting it. Its window shows an arrow and instructions (dmg/background.svg).
#
# dmgbuild lays out that window without driving Finder, so it works on CI
# runners. The first run installs the hash-pinned dmgbuild in
# dmg/requirements.txt into build/dmgbuild with python3 (3.11 or later).
# After changing background.svg, render the PNGs with
#   rsvg-convert -w 640 background.svg -o background.png
#   rsvg-convert -w 1280 background.svg -o background@2x.png
set -euo pipefail

app="$1"
dmg="$2"

package="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
venv="$package/build/dmgbuild"
requirements="$package/dmg/requirements.txt"

# Reinstall when the pins change, so an old environment never builds the image,
# or when it no longer runs, as after a Python upgrade or a moved checkout.
if ! cmp -s "$requirements" "$venv/requirements.txt" ||
  ! "$venv/bin/dmgbuild" --version > /dev/null 2>&1; then
  python3 -c 'import sys; sys.exit(sys.version_info < (3, 11))' 2> /dev/null || {
    echo "dmg.sh needs python3 3.11 or later to install dmgbuild." >&2
    exit 1
  }
  rm -rf -- "$venv"
  python3 -m venv "$venv"
  "$venv/bin/pip" install --quiet --disable-pip-version-check --require-hashes \
    --only-binary :all: -r "$requirements"
  cp "$requirements" "$venv/requirements.txt"
fi

rm -f -- "$dmg"
"$venv/bin/dmgbuild" -s "$package/dmg/settings.py" -D app="$app" \
  -D background="$package/dmg/background.png" Flockbot "$dmg" > /dev/null

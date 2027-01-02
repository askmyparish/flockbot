#!/usr/bin/env bash
# Publishes a Flockbot.app update from a clean checkout of a commit on main:
# builds and signs the app, packs it in a signed and notarized disk image,
# uploads that to a release of its own, then updates the appcast that
# installed copies check and the Flockbot.dmg download link for new installs.
#
#   FLOCKBOT_SIGN_IDENTITY="Developer ID Application: Name (TEAMID)" \
#   FLOCKBOT_NOTARY_PROFILE=flockbot \
#   adapters/macos/release.sh
#
# FLOCKBOT_NOTARY_PROFILE names credentials saved with
# `xcrun notarytool store-credentials`. Sparkle's generate_appcast signs the
# update with the private key generate_keys saved in the login Keychain, or
# with the key file in SPARKLE_ED_KEY_FILE. dmg.sh needs python3 3.11 or later
# to install dmgbuild.
#
# If a release stops partway, run it again from the same commit: it starts
# over when the version's release is still a draft, and otherwise finishes the
# feed from the files that release already published. It refuses to replace an
# appcast that already offers a newer build.
#
# --dry-run writes the disk image and appcast to build/release without
# signing the image, notarizing or uploading, and accepts a dirty tree and an
# ad hoc signature.
set -euo pipefail

repo="askmyparish/flockbot"
# The release whose appcast.xml build.sh names as the feed.
feed_tag="mac-appcast"

# Whether the feed's release has an asset with this exact name. An upload
# that stopped partway leaves the release without its feed file, because
# `gh release upload --clobber` deletes the old file before sending the new.
feed_has() {
  gh release view "$feed_tag" --repo "$repo" --json assets --jq '.assets[].name' |
    grep -qxF "$1"
}

dry_run=false
if [[ "${1:-}" == "--dry-run" ]]; then dry_run=true; fi

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)"
package="$root/adapters/macos"
app="$package/build/Flockbot.app"
out="$package/build/release"
version="$(node -p "require('$root/adapters/mcp/package.json').version")"
tag="mac-v$version"

fail() {
  echo "$*" >&2
  exit 1
}

[[ -f "$package/sparkle-public-key" ]] ||
  fail "Save the public key from Sparkle's generate_keys in adapters/macos/sparkle-public-key first. Without it the app can't receive updates."
resume=false
if ! $dry_run; then
  # build.sh would bake the test feed into the release, and installed copies
  # would stop getting updates.
  [[ -z "${FLOCKBOT_UPDATE_FEED:-}" ]] ||
    fail "Unset FLOCKBOT_UPDATE_FEED first; it's only for test builds."
  [[ "${FLOCKBOT_SIGN_IDENTITY:-}" == "Developer ID Application:"* ]] ||
    fail "Set FLOCKBOT_SIGN_IDENTITY to your Developer ID Application certificate."
  [[ -n "${FLOCKBOT_NOTARY_PROFILE:-}" ]] ||
    fail "Set FLOCKBOT_NOTARY_PROFILE to a profile saved with xcrun notarytool store-credentials."
  [[ -z "$(git -C "$root" status --porcelain)" ]] ||
    fail "Commit or stash your changes first, so the release matches a commit."
  git -C "$root" fetch --quiet origin main
  git -C "$root" merge-base --is-ancestor HEAD origin/main ||
    fail "Release from a commit that's already on origin/main."
  # A release that stopped partway left either a draft, which is started over,
  # or a published version whose feed may not have been updated, which is
  # finished from the files it already published.
  if [[ "$(gh release view "$tag" --repo "$repo" --json isDraft --jq .isDraft 2> /dev/null)" == "true" ]]; then
    gh release delete "$tag" --repo "$repo" --yes
  elif gh release view "$tag" --repo "$repo" > /dev/null 2>&1; then
    [[ "$(git -C "$root" ls-remote origin "refs/tags/$tag" | cut -f1)" == "$(git -C "$root" rev-parse HEAD)" ]] ||
      fail "$tag is already released. Bump the version first."
    resume=true
  fi
  # The version's reviewed changelog section, from the release PR.
  notes="$(cd "$root" && node scripts/mcp/release-notes.mjs)" ||
    fail "adapters/mcp/CHANGELOG.md has no entry for $version. Merge the release PR first."
fi

rm -rf "$out"
mkdir -p "$out"
dmg="$out/Flockbot-$version.dmg"

if $resume; then
  echo "$tag is published; finishing its feed from the files it published."
  gh release download "$tag" --repo "$repo" --dir "$out"
  [[ -f "$dmg" && -f "$out/appcast.xml" ]] || fail "$tag is missing its disk image or appcast.xml."
else
  "$package/build.sh" > /dev/null
  build="$(/usr/libexec/PlistBuddy -c "Print :CFBundleVersion" "$app/Contents/Info.plist")"
  "$package/dmg.sh" "$app" "$dmg"

  if ! $dry_run; then
    codesign --sign "$FLOCKBOT_SIGN_IDENTITY" --timestamp "$dmg"
    # Notarizing the disk image covers the app inside it. notarytool can
    # finish without error for a rejected upload, so check the status.
    xcrun notarytool submit "$dmg" --keychain-profile "$FLOCKBOT_NOTARY_PROFILE" \
      --wait --output-format json > "$out/notarization.json"
    status="$(plutil -extract status raw -o - "$out/notarization.json")"
    [[ "$status" == "Accepted" ]] ||
      fail "Notarization finished as $status. See xcrun notarytool log with the id in $out/notarization.json."
    # The ticket goes on the disk image, so it opens without a network check.
    # A copy dragged out of it confirms its own ticket online on first open,
    # and Sparkle's updates skip that check because they carry no quarantine.
    xcrun stapler staple "$dmg"
    spctl --assess --type open --context context:primary-signature -vv "$dmg"
  fi

  key=()
  if [[ -n "${SPARKLE_ED_KEY_FILE:-}" ]]; then key=(--ed-key-file "$SPARKLE_ED_KEY_FILE"); fi
  sparkle="$package/.build/artifacts/sparkle/Sparkle/bin"

  # generate_appcast adds the new disk image to the published appcast and
  # keeps its earlier entries. Starting a fresh appcast would drop those entries, so that
  # only happens when the feed's release doesn't exist yet.
  if gh release view "$feed_tag" --repo "$repo" > /dev/null 2> "$out/feed.err"; then
    if feed_has appcast.xml; then
      gh release download "$feed_tag" --repo "$repo" --pattern appcast.xml --dir "$out"
      # generate_appcast signs the whole feed again, earlier entries included,
      # without checking them. Anyone who can upload to the feed's release can
      # change those entries, so only a feed this key signed is carried over.
      "$sparkle/sign_update" --verify ${key[@]+"${key[@]}"} "$out/appcast.xml" ||
        fail "The published appcast.xml isn't signed by this Sparkle key, so it was changed after its release. Compare it with the appcast.xml on the newest mac-v release before publishing."
    else
      echo "The feed has no appcast.xml, as after an interrupted upload; starting one."
    fi
  elif grep -q "release not found" "$out/feed.err"; then
    echo "No appcast is published yet; starting one."
  else
    cat "$out/feed.err" >&2
    exit 1
  fi
  rm "$out/feed.err"

  "$sparkle/generate_appcast" ${key[@]+"${key[@]}"} \
    --download-url-prefix "https://github.com/$repo/releases/download/$tag/" \
    --link "https://github.com/$repo" "$out"
fi
cp "$dmg" "$out/Flockbot.dmg"

if $dry_run; then
  echo "Dry run of $version (build $build): wrote $out. Nothing was uploaded."
  exit 0
fi

# Never point installs back at an older version, as finishing an earlier
# release after a later one would. Only a feed that doesn't exist yet, or
# lost its appcast to an interrupted upload, skips the check; any other
# lookup failure stops the release.
if gh release view "$feed_tag" --repo "$repo" > /dev/null 2> "$out/feed.err"; then
  if feed_has appcast.xml; then
    mkdir "$out/published"
    gh release download "$feed_tag" --repo "$repo" --pattern appcast.xml --dir "$out/published"
    bun "$root/scripts/mcp/check-feed.mjs" appcast "$out/published/appcast.xml" "$out/appcast.xml" "$version"
  else
    echo "The feed has no appcast.xml to check against; replacing it."
  fi
elif ! grep -q "release not found" "$out/feed.err"; then
  cat "$out/feed.err" >&2
  exit 1
fi
rm "$out/feed.err"

# The update first, then the appcast that points at it. The version's release
# is a draft until all of it is uploaded, and it keeps the appcast too, so a
# release that stops before the feed is updated can be finished. Publishing it
# makes it the repository's Latest release.
if ! $resume; then
  gh release create "$tag" "$dmg" "$out/appcast.xml" --repo "$repo" --draft \
    --target "$(git -C "$root" rev-parse HEAD)" --title "Flockbot for Mac $version" \
    --notes "$notes" --latest=false
  gh release edit "$tag" --repo "$repo" --draft=false --latest
fi

# The feed's release doubles as the download page the README links to, so
# its notes name the version it currently serves.
download="https://github.com/$repo/releases/download/$feed_tag/Flockbot.dmg"
page="**[Download Flockbot for Mac]($download)**, version $version, for macOS 13 or later on a Mac with Apple silicon.

1. Open \`Flockbot.dmg\`.
2. Drag Flockbot into the Applications folder.
3. Open Flockbot from Applications and sign in to your parish's Flocknote.

Flockbot updates itself after that. See [what's new in $version](https://github.com/$repo/releases/tag/$tag).

\`appcast.xml\` is the update feed installed copies read; there's no need to download it.

This page always has the newest version, and so does [flockbot.app](https://flockbot.app/)."
if ! gh release view "$feed_tag" --repo "$repo" > /dev/null 2>&1; then
  gh release create "$feed_tag" --repo "$repo" --target "$(git -C "$root" rev-parse HEAD)" \
    --title "Flockbot for Mac" --latest=false --notes "$page"
fi
gh release upload "$feed_tag" "$out/appcast.xml" "$out/Flockbot.dmg" --repo "$repo" --clobber
gh release edit "$feed_tag" --repo "$repo" --notes "$page" > /dev/null
echo "Released Flockbot for Mac $version."

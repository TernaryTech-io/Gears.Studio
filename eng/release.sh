#!/usr/bin/env bash
# Gives this commit of main its version: the patch after the highest release (v0.1.0 -> v0.1.1), as a
# tag. Run by Gitea's build of main; GitHub, which mirrors this repository, then publishes the tag's
# image. For a new minor or major, raise the version in package.json: 0.5.0 there makes the next one 0.5.1.
set -euo pipefail

cd "$(dirname "$0")/.."
floor=$(sed -nE 's/^  "version": "([0-9.]+)".*/\1/p' package.json)
[ -n "$floor" ] || { echo "::error::No version in package.json." >&2; exit 1; }

for _ in 1 2 3 4 5; do
  git fetch --quiet --force --tags origin
  if git tag --points-at HEAD | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$'; then echo "This commit is already released."; exit; fi
  IFS=. read -r major minor patch < <({ git tag; echo "v$floor"; } | sed -nE 's/^v([0-9]+\.[0-9]+\.[0-9]+)$/\1/p' | sort -V | tail -n 1)
  tag="v$major.$minor.$((patch + 1))"
  git tag "$tag"
  if git push origin "$tag"; then echo "Released $tag"; exit; fi
  # Another build took it: its commit has the tag, so this one takes the next.
  git tag -d "$tag"
done
echo "::error::Couldn't push a version tag." >&2
exit 1

#!/bin/sh
# Tags this commit with the version in apps/server/package.json and pushes the tag, which starts release.yml.
# Run by version.yml once a Release pull request is merged.
set -eu
cd "$(dirname "$0")/.."
version=$(node -p "require('./apps/server/package.json').version")
tag="v$version"
if [ -n "$(git ls-remote --tags origin "refs/tags/$tag")" ]; then
  echo "$tag already exists, so there is nothing to release."
  exit 0
fi
git tag "$tag"
git push origin "refs/tags/$tag"

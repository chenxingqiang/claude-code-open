#!/bin/bash
# Publish claude-llm-gateway to npm.
# Refuses to rewrite project files. Confirms unless --yes is passed.

set -euo pipefail

cd "$(dirname "$0")/.."

if [[ ! -f package.json ]]; then
  echo "package.json not found."
  exit 1
fi

if ! npm whoami >/dev/null 2>&1; then
  echo "Not logged in to npm. Run npm login, then retry."
  exit 1
fi

VERSION="$(node -p "require('./package.json').version")"
NAME="$(node -p "require('./package.json').name")"
echo "Publishing ${NAME}@${VERSION} as $(npm whoami)"

echo "Running tests..."
npm test

YES=0
for arg in "$@"; do
  if [[ "$arg" == "--yes" ]]; then
    YES=1
  fi
done

if [[ "$YES" != "1" ]]; then
  read -r -p "Publish ${NAME}@${VERSION} to npm? [y/N] " CONFIRM
  if [[ ! "$CONFIRM" =~ ^[Yy]$ ]]; then
    echo "Publication cancelled."
    exit 1
  fi
fi

npm publish --access public
echo "Published https://www.npmjs.com/package/${NAME}/v/${VERSION}"

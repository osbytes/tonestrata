#!/bin/sh
# Hosts often mount volumes owned by root. Hands the cache to the node user, then runs as that user.
set -eu
if [ "$(id -u)" = 0 ]; then
  mkdir -p "$CACHE_DIR"
  chown node:node "$CACHE_DIR" 2>/dev/null || true
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi
exec "$@"

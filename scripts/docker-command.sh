#!/bin/sh
# `docker exec <container> tonestrata compose "rain"`: the command line, as the user the server runs as.
exec docker-entrypoint.sh node /app/apps/server/dist/cli.js "$@"

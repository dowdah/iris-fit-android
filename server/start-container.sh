#!/bin/sh
set -eu

if [ "${RAILWAY_VOLUME_MOUNT_PATH:-}" != /data ] || [ ! -w /data ]; then
  echo 'Iris Fit requires a writable Railway volume mounted at /data.' >&2
  exit 1
fi

exec node server/index.mjs

#!/bin/sh
set -eu

project_serial=1806aaaa
device_command=${1:-}

# Keep host-wide commands and caller-supplied device selectors out of this entry point.
case "$device_command" in
  run-expo)
    shift
    for argument do
      case "$argument" in
        -d*|--device|--device=*)
          echo 'The Expo command already selects the project device.' >&2
          exit 2
          ;;
      esac
    done
    repo_root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
    expo_bin=$(command -v expo 2>/dev/null || true)
    if [ -z "$expo_bin" ]; then
      expo_bin="$repo_root/node_modules/.bin/expo"
    fi
    if [ ! -x "$expo_bin" ]; then
      echo "Expected an executable Expo CLI at $expo_bin" >&2
      exit 127
    fi
    ;;
  get-state|wait-for-device|shell|install|install-multiple|uninstall|logcat|reverse|push|pull) ;;
  *)
    echo 'Specify a device command: run-expo, get-state, wait-for-device, shell, install, install-multiple, uninstall, logcat, reverse, push or pull.' >&2
    exit 2
    ;;
esac

adb_bin=$(command -v adb 2>/dev/null || true)
if [ -z "$adb_bin" ]; then
  sdk_root=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
  if [ -n "$sdk_root" ]; then
    adb_bin="$sdk_root/platform-tools/adb"
  fi
fi
if [ ! -x "$adb_bin" ] && [ "$device_command" != run-expo ]; then
  echo 'Could not find an executable adb binary on PATH or under ANDROID_HOME/ANDROID_SDK_ROOT.' >&2
  exit 127
fi

# Prefer an online USB transport when both connections are available.
serial=
if [ -x "$adb_bin" ] && devices=$("$adb_bin" devices); then
  while read -r connected_serial state; do
    [ "$state" = device ] || continue
    case "$connected_serial" in
      "$project_serial")
        serial=$connected_serial
        break
        ;;
      adb-"$project_serial"-?*._adb-tls-connect._tcp)
        wireless_id=${connected_serial#adb-"$project_serial"-}
        case "${wireless_id%._adb-tls-connect._tcp}" in
          *[!a-zA-Z0-9]*) continue ;;
        esac
        serial=${serial:-$connected_serial}
        ;;
    esac
  done <<EOF
$devices
EOF
fi
serial=${serial:-$project_serial}
export ANDROID_SERIAL="$serial"

if [ "$device_command" = run-expo ]; then
  exec "$expo_bin" run:android --device "$serial" "$@"
fi
exec "$adb_bin" -s "$serial" "$@"

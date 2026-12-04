#!/bin/sh
set -eu

serial=1806aaaa
export ANDROID_SERIAL="$serial"
repo_root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)

# Keep host-wide commands and caller-supplied device selectors out of this entry point.
case "${1:-}" in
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
    expo_bin=$(command -v expo 2>/dev/null || true)
    if [ -z "$expo_bin" ]; then
      expo_bin="$repo_root/node_modules/.bin/expo"
    fi
    if [ ! -x "$expo_bin" ]; then
      echo "Expected an executable Expo CLI at $expo_bin" >&2
      exit 127
    fi
    exec "$expo_bin" run:android --device "$serial" "$@"
    ;;
  get-state|wait-for-device|shell|install|install-multiple|uninstall|logcat|reverse|push|pull)
    adb_bin=$(command -v adb 2>/dev/null || true)
    if [ -z "$adb_bin" ]; then
      sdk_root=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
      if [ -n "$sdk_root" ]; then
        adb_bin="$sdk_root/platform-tools/adb"
      fi
    fi
    if [ -z "$adb_bin" ] || [ ! -x "$adb_bin" ]; then
      echo 'Could not find an executable adb binary on PATH or under ANDROID_HOME/ANDROID_SDK_ROOT.' >&2
      exit 127
    fi
    exec "$adb_bin" -s "$serial" "$@"
    ;;
  *)
    echo 'Specify a device command: run-expo, get-state, wait-for-device, shell, install, install-multiple, uninstall, logcat, reverse, push or pull.' >&2
    exit 2
    ;;
esac

#!/bin/sh
set -eu

serial=1806aaaa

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
    exec expo run:android --device "$serial" "$@"
    ;;
  get-state|wait-for-device|shell|install|install-multiple|uninstall|logcat|reverse|push|pull)
    exec adb -s "$serial" "$@"
    ;;
  *)
    echo 'Specify a device command: run-expo, get-state, wait-for-device, shell, install, install-multiple, uninstall, logcat, reverse, push or pull.' >&2
    exit 2
    ;;
esac

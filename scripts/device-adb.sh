#!/bin/sh
set -eu

serial=1806aaaa

# Keep host-wide commands and caller-supplied device selectors out of this entry point.
case "${1:-}" in
  serial)
    printf '%s\n' "$serial"
    ;;
  get-state|wait-for-device|shell|install|install-multiple|uninstall|logcat|reverse|push|pull)
    exec adb -s "$serial" "$@"
    ;;
  *)
    echo 'Specify a device command: serial, get-state, wait-for-device, shell, install, install-multiple, uninstall, logcat, reverse, push or pull.' >&2
    exit 2
    ;;
esac

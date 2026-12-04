#!/bin/sh
set -eu

# Keep host-wide commands and caller-supplied device selectors out of this entry point.
case "${1:-}" in
  get-state|wait-for-device|shell|install|install-multiple|uninstall|logcat|reverse|push|pull)
    exec adb -s 1806aaaa "$@"
    ;;
  *)
    echo 'Specify a device command: get-state, wait-for-device, shell, install, install-multiple, uninstall, logcat, reverse, push or pull.' >&2
    exit 2
    ;;
esac

#!/bin/sh
set -eu

package=io.github.dowdah.irisfit
script_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
device_adb="$script_dir/device-adb.sh"

case "${1:-}" in
  arm)
    shift
    if [ "$#" -eq 0 ]; then
      echo "Specify camera, gpu or cpu to fail its next attempt." >&2
      exit 2
    fi
    for fault in "$@"; do
      case "$fault" in camera|gpu|cpu) ;; *) echo "Unknown fault: $fault" >&2; exit 2 ;; esac
    done
    for fault in "$@"; do
      sh "$device_adb" shell run-as "$package" touch "files/irisfit-live-fault-$fault"
    done
    ;;
  clear)
    sh "$device_adb" shell run-as "$package" rm -f \
      files/irisfit-live-fault-camera files/irisfit-live-fault-gpu files/irisfit-live-fault-cpu
    ;;
  logs)
    sh "$device_adb" logcat -d -v brief -s IrisFitLiveFault:I IrisFitCamera:I IrisFitLiveTracker:I
    ;;
  watch)
    exec sh "$device_adb" logcat -v brief -s IrisFitLiveFault:I IrisFitCamera:I IrisFitLiveTracker:I
    ;;
  *)
    cat >&2 <<'EOF'
Usage: sh scripts/live-preview-fault.sh arm camera|cpu|gpu [...]
       sh scripts/live-preview-fault.sh watch|logs|clear

Install the Debug APK on 1806aaaa and open a product's try-on page. Set the
desired render mode and delegate in live, then switch to photo to arm a fault.
Start watch in another terminal before injecting so the device log can wrap safely.
Camera: arm camera and enter live. Switch to the other delegate.
The camera error and Retry remain. Tap Retry and verify one successful binding.
Repeat starting with the other delegate to cover both directions.

Inference: select the CPU preference and arm cpu in photo before re-entering.
For the fallback case select GPU and arm gpu cpu. Check the inference error and
the "Skipped 5 frames" log, with no new attempts during those frames. Tap Retry
and verify initialization resumes without rebinding. Repeat in both render modes.
Each flag is consumed once and can be cleared with the clear command.
EOF
    exit 2
    ;;
esac

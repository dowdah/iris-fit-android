package expo.modules.irisfit

import android.content.Context
import android.util.Log
import java.io.File

internal object LiveFaultInjection {
  private const val TAG = "IrisFitLiveFault"
  private val skippedFrames = ThreadLocal<Int>()

  fun beforeCameraBind(context: Context, mode: LiveRenderMode) {
    failOnce(context, "camera", mode)
  }

  fun beforeDetectorCreate(context: Context, mode: LiveRenderMode, delegate: LiveDelegate) {
    skippedFrames.set(0)
    failOnce(context, delegate.wire, mode)
  }

  fun onFailedFrame(mode: LiveRenderMode) {
    val count = skippedFrames.get() ?: 0
    if (count >= 5) return
    skippedFrames.set(count + 1)
    if (count == 4) Log.i(TAG, "Skipped 5 frames while inference failed mode=${mode.wire}")
  }

  private fun failOnce(context: Context, operation: String, mode: LiveRenderMode) {
    val inject = File(context.filesDir, "irisfit-live-fault-$operation").delete()
    Log.i(TAG, "Attempt operation=$operation mode=${mode.wire} injected=$inject")
    check(!inject) { "Injected live preview failure: $operation" }
  }
}

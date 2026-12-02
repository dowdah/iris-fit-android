package expo.modules.irisfit

import android.content.Context

@Suppress("UNUSED_PARAMETER")
internal object LiveFaultInjection {
  inline fun beforeCameraBind(context: Context, mode: LiveRenderMode) = Unit
  inline fun beforeDetectorCreate(context: Context, mode: LiveRenderMode, delegate: LiveDelegate) = Unit
  inline fun onFailedFrame(mode: LiveRenderMode) = Unit
}

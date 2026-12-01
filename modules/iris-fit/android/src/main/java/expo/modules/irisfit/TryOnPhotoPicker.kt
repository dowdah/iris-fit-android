package expo.modules.irisfit

import android.app.Activity
import android.content.Intent
import android.net.Uri
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import expo.modules.kotlin.Promise
import java.lang.ref.WeakReference

internal class TryOnPhotoPicker {
  private val contract = PickVisualMedia()
  private var owner: WeakReference<Activity>? = null
  private var caller: Promise? = null
  private var pending: Map<String, Any?>? = null

  @Suppress("DEPRECATION")
  fun launch(activity: Activity, promise: Promise) {
    try {
      check(caller == null || owner?.get() !== activity) { "Photo picker is already open" }
      pending = null
      val intent = contract.createIntent(activity, PickVisualMediaRequest(PickVisualMedia.ImageOnly))
      owner = WeakReference(activity)
      caller = promise
      // Expo's generated MainActivity does not restore an AndroidX registry from saved state.
      activity.startActivityForResult(intent, REQUEST_CODE)
    } catch (error: Exception) {
      if (caller === promise) {
        owner = null
        caller = null
      }
      promise.reject("ERR_TRY_ON_PICKER", error.message, error)
    }
  }

  fun consumePending(): Map<String, Any?>? = pending.also { pending = null }

  fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?): Boolean {
    if (requestCode != REQUEST_CODE) return false

    val result = photoResult(contract.parseResult(resultCode, data))
    val waiting = caller.takeIf { owner?.get() === activity }
    owner = null
    caller = null
    if (waiting != null) {
      waiting.resolve(result)
      return false
    }
    pending = result
    return true
  }

  private fun photoResult(uri: Uri?): Map<String, Any?> = if (uri == null) {
    mapOf("canceled" to true, "assets" to null)
  } else {
    mapOf("canceled" to false, "assets" to listOf(mapOf("uri" to uri.toString())))
  }

  private companion object {
    const val REQUEST_CODE = 0x4952
  }
}

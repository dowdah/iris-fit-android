package expo.modules.irisfit

import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class IrisFitModule : Module() {
  private var renderer: TryOnRenderer? = null
  private val photoPicker = TryOnPhotoPicker()

  override fun definition() = ModuleDefinition {
    Name("IrisFit")
    Events("onPendingTryOnPhoto")

    Function("ping") {
      "IrisFit Android OK"
    }

    AsyncFunction("pickTryOnPhoto") { promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("ERR_TRY_ON_PICKER", "Photo picker requires an Activity", null)
      } else {
        photoPicker.launch(activity, promise)
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("getPendingTryOnPhoto") {
      photoPicker.consumePending()
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { activity, (requestCode, resultCode, data) ->
      if (photoPicker.onActivityResult(activity, requestCode, resultCode, data)) {
        sendEvent("onPendingTryOnPhoto")
      }
    }

    AsyncFunction("persistCatalogSnapshot") { json: String ->
      AppSnapshot.CATALOG.write(checkNotNull(appContext.reactContext?.filesDir), json)
    }

    AsyncFunction("persistLivePreferencesSnapshot") { json: String ->
      AppSnapshot.LIVE_PREFERENCES.write(checkNotNull(appContext.reactContext?.filesDir), json)
    }

    AsyncFunction("verifyLensTexture") { fileUri: String, expectedSha256: String ->
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        mapOf("valid" to false, "code" to "app-unavailable")
      } else {
        LensTextureStore(context.filesDir).verify(fileUri, expectedSha256)
      }
    }

    AsyncFunction("renderTryOn") { photoUri: String, textureUri: String, cacheKey: String ->
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        mapOf("status" to "error", "code" to "app-unavailable")
      } else {
        val activeRenderer = renderer ?: TryOnRenderer(context).also { renderer = it }
        activeRenderer.render(photoUri, textureUri, cacheKey)
      }
    }

    AsyncFunction("releaseTryOnResult") { resultId: String ->
      renderer?.releaseResult(resultId)
    }

    AsyncFunction("clearTryOnSession") {
      renderer?.clear()
    }

    OnDestroy {
      renderer?.close()
      renderer = null
    }

    View(IrisFitLiveTryOnView::class) {
      Events("onLiveStatusChange")

      Prop("active") { view: IrisFitLiveTryOnView, active: Boolean? ->
        view.liveActive = active ?: false
      }

      Prop("textureUri") { view: IrisFitLiveTryOnView, textureUri: String? ->
        view.textureUri = textureUri
      }

      Prop("textureCacheKey") { view: IrisFitLiveTryOnView, textureCacheKey: String? ->
        view.textureCacheKey = textureCacheKey
      }

      Prop("showLens") { view: IrisFitLiveTryOnView, showLens: Boolean? ->
        view.showLens = showLens ?: true
      }

      Prop("debugStatsEnabled") { view: IrisFitLiveTryOnView, enabled: Boolean? ->
        view.debugStatsEnabled = enabled ?: false
      }

      Prop("delegateMode") { view: IrisFitLiveTryOnView, mode: String? ->
        view.delegateMode = mode ?: "gpu"
      }

      Prop("renderMode") { view: IrisFitLiveTryOnView, mode: String? ->
        view.renderMode = mode ?: "synced"
      }

      Prop("cameraRetry") { view: IrisFitLiveTryOnView, attempt: Int? ->
        view.cameraRetry = attempt ?: 0
      }

      Prop("inferenceRetry") { view: IrisFitLiveTryOnView, attempt: Int? ->
        view.inferenceRetry = attempt ?: 0
      }

      OnViewDidUpdateProps { view: IrisFitLiveTryOnView ->
        view.syncProps()
      }

      OnViewDestroys { view: IrisFitLiveTryOnView ->
        view.release()
      }
    }
  }
}

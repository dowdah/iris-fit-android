package expo.modules.irisfit

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class IrisFitModule : Module() {
  private var renderer: TryOnRenderer? = null

  override fun definition() = ModuleDefinition {
    Name("IrisFit")

    Function("ping") {
      "IrisFit Android OK"
    }

    AsyncFunction("renderTryOn") { photoUri: String, lensId: String ->
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        mapOf("status" to "error", "code" to "app-unavailable")
      } else {
        val activeRenderer = renderer ?: TryOnRenderer(context).also { renderer = it }
        activeRenderer.render(photoUri, lensId)
      }
    }

    AsyncFunction("clearTryOnSession") {
      renderer?.clear()
    }

    OnDestroy {
      renderer?.close()
      renderer = null
    }
  }
}

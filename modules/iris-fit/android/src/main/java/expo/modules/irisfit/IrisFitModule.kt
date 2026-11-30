package expo.modules.irisfit

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class IrisFitModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("IrisFit")

    Function("ping") {
      "IrisFit Android OK"
    }
  }
}

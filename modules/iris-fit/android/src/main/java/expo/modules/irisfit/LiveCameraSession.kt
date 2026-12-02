package expo.modules.irisfit

internal enum class LiveRenderMode(val wire: String) {
  SMOOTH("smooth"),
  SYNCED("synced");

  companion object {
    fun fromWire(value: String?): LiveRenderMode = if (value == SMOOTH.wire) SMOOTH else SYNCED
  }
}

internal enum class LiveCameraState(val wire: String) {
  IDLE("idle"),
  BINDING("binding"),
  BOUND("bound"),
  FRAME_ERROR("frame-error"),
  FAILED("failed")
}

internal enum class LiveCameraError(val wire: String) {
  PERMISSION_DENIED("camera-permission-denied"),
  BIND_FAILED("camera-bind-failed"),
  INVALID_FRAME("camera-frame-invalid")
}

internal data class LiveCameraStatus(
  val generation: Long = 0,
  val state: LiveCameraState = LiveCameraState.IDLE,
  val error: LiveCameraError? = null
) {
  val hasBinding: Boolean
    get() = state == LiveCameraState.BOUND || state == LiveCameraState.FRAME_ERROR
}

// Main-thread state for one view. A different mode or retry starts a new binding generation.
internal class LiveCameraSession {
  var status = LiveCameraStatus()
    private set
  private var mode: LiveRenderMode? = null
  private var retry = 0

  fun configure(mode: LiveRenderMode?, retry: Int): Boolean {
    if (this.mode == mode && (mode == null || this.retry == retry)) return false
    this.mode = mode
    this.retry = retry
    invalidate()
    return true
  }

  fun beginBinding(): Long? {
    if (mode == null || status.state != LiveCameraState.IDLE) return null
    status = status.copy(state = LiveCameraState.BINDING)
    return status.generation
  }

  fun isBinding(generation: Long) =
    status.generation == generation && status.state == LiveCameraState.BINDING

  fun abandonBinding(generation: Long): Boolean {
    if (!isBinding(generation)) return false
    invalidate()
    return true
  }

  fun bound(generation: Long): Boolean {
    if (!isBinding(generation)) return false
    status = status.copy(state = LiveCameraState.BOUND)
    return true
  }

  fun fail(generation: Long, error: LiveCameraError): Boolean {
    if (status.generation != generation || !(isBinding(generation) || status.hasBinding)) return false
    status = status.copy(state = LiveCameraState.FAILED, error = error)
    return true
  }

  fun reportFrameValidity(generation: Long, valid: Boolean): Boolean {
    if (status.generation != generation || !status.hasBinding) return false
    val nextState = if (valid) LiveCameraState.BOUND else LiveCameraState.FRAME_ERROR
    if (status.state == nextState) return false
    status = status.copy(state = nextState, error = if (valid) null else LiveCameraError.INVALID_FRAME)
    return true
  }

  private fun invalidate() {
    status = LiveCameraStatus(generation = status.generation + 1)
  }
}

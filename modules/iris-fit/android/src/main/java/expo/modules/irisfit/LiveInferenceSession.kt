package expo.modules.irisfit

internal enum class LiveDelegate(val wire: String) {
  GPU("gpu"),
  CPU("cpu");

  companion object {
    fun fromWire(value: String?): LiveDelegate = if (value == CPU.wire) CPU else GPU
  }
}

internal enum class LiveInferenceState(val wire: String) {
  IDLE("idle"),
  STARTING("starting"),
  READY("ready"),
  FAILED("failed")
}

internal enum class LiveInferenceError(val wire: String) {
  MODEL_UNAVAILABLE("model-unavailable"),
  DETECTION_FAILED("detection-failed")
}

internal data class LiveInferenceStatus(
  val state: LiveInferenceState = LiveInferenceState.IDLE,
  val delegate: LiveDelegate? = null,
  val error: LiveInferenceError? = null
)

// All access is serialized on the tracker thread. Frames may use a ready detector only.
internal class LiveInferenceSession<Detector : Any>(
  private val createDetector: (LiveDelegate, Long) -> Detector,
  private val closeDetector: (Detector) -> Unit,
  private val onStatusChanged: (LiveInferenceStatus) -> Unit,
  private val onFailure: (LiveDelegate, LiveInferenceError, Throwable) -> Unit
) {
  var status = LiveInferenceStatus()
    private set
  var detector: Detector? = null
    private set
  private var generation = 0L

  fun start(preferredDelegate: LiveDelegate) {
    retireDetector()
    initialize(preferredDelegate)
  }

  fun isCurrent(generation: Long) = this.generation == generation && detector != null

  fun detectionFailed(error: Throwable) {
    if (detector == null) return
    val delegate = checkNotNull(status.delegate)
    onFailure(delegate, LiveInferenceError.DETECTION_FAILED, error)
    retireDetector()
    if (delegate == LiveDelegate.GPU) {
      initialize(LiveDelegate.CPU)
    } else {
      publish(LiveInferenceStatus(LiveInferenceState.FAILED, error = LiveInferenceError.DETECTION_FAILED))
    }
  }

  fun stop() {
    retireDetector()
    status = LiveInferenceStatus()
  }

  private fun initialize(delegate: LiveDelegate) {
    publish(LiveInferenceStatus(LiveInferenceState.STARTING))
    val created = try {
      createDetector(delegate, ++generation)
    } catch (error: Exception) {
      onFailure(delegate, LiveInferenceError.MODEL_UNAVAILABLE, error)
      null
    } catch (error: LinkageError) {
      onFailure(delegate, LiveInferenceError.MODEL_UNAVAILABLE, error)
      null
    }
    if (created != null) {
      detector = created
      publish(LiveInferenceStatus(LiveInferenceState.READY, delegate))
    } else if (delegate == LiveDelegate.GPU) {
      initialize(LiveDelegate.CPU)
    } else {
      publish(LiveInferenceStatus(LiveInferenceState.FAILED, error = LiveInferenceError.MODEL_UNAVAILABLE))
    }
  }

  private fun retireDetector() {
    generation++
    val previous = detector
    detector = null
    previous?.let(closeDetector)
  }

  private fun publish(next: LiveInferenceStatus) {
    if (status == next) return
    status = next
    onStatusChanged(next)
  }
}

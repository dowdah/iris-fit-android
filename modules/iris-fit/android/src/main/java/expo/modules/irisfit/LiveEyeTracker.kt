package expo.modules.irisfit

import android.content.Context
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.graphics.PointF
import android.os.SystemClock
import android.util.Log
import androidx.camera.core.ImageProxy
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.components.containers.NormalizedLandmark
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.ImageProcessingOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarker
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarkerResult
import java.nio.ByteBuffer
import java.util.ArrayDeque
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicBoolean

internal enum class LiveRenderMode(val wire: String) {
  SMOOTH("smooth"),
  SYNCED("synced");

  companion object {
    fun fromWire(value: String?): LiveRenderMode {
      return if (value == SYNCED.wire) SYNCED else SMOOTH
    }
  }
}

internal enum class LiveTrackingState(val wire: String) {
  STARTING("starting"),
  TRACKING("tracking"),
  BLINK("blink"),
  NO_FACE("no-face"),
  MULTI_FACE("multi-face"),
  ERROR("error")
}

internal data class LiveEyesSnapshot(
  val frameWidth: Int,
  val frameHeight: Int,
  val rightEye: NormalizedEyePose?,
  val leftEye: NormalizedEyePose?
) {
  companion object {
    val EMPTY = LiveEyesSnapshot(0, 0, null, null)
  }
}

internal data class SyncedLiveFrame(
  val bitmap: Bitmap,
  val rotationDegrees: Int,
  val uprightWidth: Int,
  val uprightHeight: Int,
  val rightEye: NormalizedEyePose?,
  val leftEye: NormalizedEyePose?
)

internal data class LiveStatusSnapshot(
  val state: LiveTrackingState,
  val code: String? = null,
  val delegate: String? = null,
  val inferenceMs: Int? = null,
  val fps: Int? = null
)

internal class LiveEyeTracker(
  private val context: Context,
  private val listener: Listener
) {
  interface Listener {
    fun onEyesUpdated(snapshot: LiveEyesSnapshot)
    fun onSyncedFrameUpdated(frame: SyncedLiveFrame?)
    fun onStatusChanged(status: LiveStatusSnapshot)
  }

  private val executor = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "IrisFitLiveTracker").apply { isDaemon = true }
  }

  private val closed = AtomicBoolean(false)
  @Volatile
  private var active = false
  @Volatile
  private var debugStatsEnabled = false

  // Guarded exclusively by executor thread.
  private var detector: FaceLandmarker? = null
  private var detectorGeneration = 0L
  private var modelBuffer: ByteBuffer? = null
  private var renderMode: LiveRenderMode = LiveRenderMode.SYNCED
  private var preferredDelegateMode: String = "gpu"
  private var currentDelegate: Delegate = Delegate.GPU
  private var gpuFailed = false
  private var inFlight = false
  private var inFlightStartedMs = 0L
  private var inFlightRotationDegrees = 0
  private var lastTimestampMs = 0L
  private var lastEmitStatusMs = 0L
  private var lastEmittedState: LiveTrackingState? = null
  private var lastEmittedCode: String? = null
  private var lastEmittedDelegate: String? = null
  private var loggedAnalysisSize = false
  private var consecutiveInvalidFrames = 0
  private val callbackTimestampsMs = ArrayDeque<Long>()
  private val smoother = EyePoseSmoother(
    minCutoff = OneEuroFilter1D.SYNCED_MIN_CUTOFF,
    beta = OneEuroFilter1D.SYNCED_BETA
  )
  private var rowScratch = IntArray(0)

  fun setDebugStatsEnabled(enabled: Boolean) {
    debugStatsEnabled = enabled
  }

  fun setRenderMode(mode: String) {
    val nextMode = LiveRenderMode.fromWire(mode)
    submitWhileOpen {
      if (closed.get() || renderMode == nextMode) return@submitWhileOpen
      renderMode = nextMode
      if (nextMode == LiveRenderMode.SYNCED) {
        smoother.configure(OneEuroFilter1D.SYNCED_MIN_CUTOFF, OneEuroFilter1D.SYNCED_BETA)
      } else {
        smoother.configure(OneEuroFilter1D.DEFAULT_MIN_CUTOFF, OneEuroFilter1D.DEFAULT_BETA)
      }
      closeDetector()
      resetTrackingState()
      callbackTimestampsMs.clear()
      loggedAnalysisSize = false
      consecutiveInvalidFrames = 0
      lastEmittedState = null
      lastEmittedCode = null
      if (active) {
        emitStatus(LiveTrackingState.STARTING, force = true)
        ensureDetector()
      }
    }
  }

  fun setPreferredDelegate(mode: String) {
    val normalized = when (mode) {
      "cpu", "gpu" -> mode
      else -> "auto"
    }
    submitWhileOpen {
      if (closed.get() || preferredDelegateMode == normalized) return@submitWhileOpen
      preferredDelegateMode = normalized
      if (normalized == "gpu") {
        gpuFailed = false
      }
      closeDetector()
      resetTrackingState()
      callbackTimestampsMs.clear()
      if (active) {
        emitStatus(LiveTrackingState.STARTING, force = true)
        ensureDetector()
      }
    }
  }

  fun setActive(enabled: Boolean) {
    if (closed.get() || active == enabled) return
    active = enabled
    submitWhileOpen {
      if (closed.get()) return@submitWhileOpen
      if (!enabled) {
        resetTrackingState()
        callbackTimestampsMs.clear()
        lastEmittedState = null
        lastEmittedCode = null
        loggedAnalysisSize = false
        consecutiveInvalidFrames = 0
        return@submitWhileOpen
      }
      if (!active) return@submitWhileOpen
      emitStatus(LiveTrackingState.STARTING, force = true)
      ensureDetector()
    }
  }

  fun processImageProxy(imageProxy: ImageProxy) {
    if (closed.get() || !active) {
      imageProxy.close()
      return
    }
    val submitted = submitWhileOpen {
      val startedAt = SystemClock.uptimeMillis()
      val landmarker: FaceLandmarker
      val rotation: Int
      val bitmap = try {
        if (closed.get() || !active) return@submitWhileOpen
        if (renderMode == LiveRenderMode.SMOOTH && inFlight && startedAt - inFlightStartedMs < IN_FLIGHT_TIMEOUT_MS) {
          return@submitWhileOpen
        }
        landmarker = ensureDetector() ?: return@submitWhileOpen
        rotation = ((imageProxy.imageInfo.rotationDegrees % 360) + 360) % 360
        imageProxyToRawBitmap(imageProxy)
      } finally {
        imageProxy.close()
      }
      if (closed.get() || !active) {
        bitmap?.recycle()
        return@submitWhileOpen
      }
      if (bitmap == null) {
        dropInvalidCameraFrame()
        return@submitWhileOpen
      }
      consecutiveInvalidFrames = 0
      if (!loggedAnalysisSize) {
        loggedAnalysisSize = true
        val mode = if (renderMode == LiveRenderMode.SYNCED) " [synced]" else ""
        Log.i(TAG, "Analysis frame$mode: ${bitmap.width}x${bitmap.height} rot=$rotation")
      }
      if (renderMode == LiveRenderMode.SYNCED) {
        processSyncedFrame(bitmap, rotation, landmarker)
      } else {
        processSmoothFrame(bitmap, rotation, startedAt, landmarker)
      }
    }
    if (!submitted) imageProxy.close()
  }

  private fun submitWhileOpen(work: () -> Unit): Boolean {
    if (closed.get()) return false
    return try {
      executor.execute(work)
      true
    } catch (_: RejectedExecutionException) {
      // The close task may have shut down the executor after the state check.
      false
    }
  }

  fun close() {
    if (!closed.compareAndSet(false, true)) return
    active = false
    executor.execute {
      resetTrackingState()
      closeDetector()
      modelBuffer = null
      rowScratch = IntArray(0)
    }
    executor.shutdown()
  }

  private fun processSmoothFrame(inputBitmap: Bitmap, rotation: Int, startedAt: Long, landmarker: FaceLandmarker) {
    val timestampMs = maxOf(startedAt, lastTimestampMs + 1L)
    lastTimestampMs = timestampMs
    inFlight = true
    inFlightStartedMs = startedAt
    inFlightRotationDegrees = rotation

    try {
      val mpImage = BitmapImageBuilder(inputBitmap).build()
      val options = ImageProcessingOptions.builder()
        .setRotationDegrees(rotation)
        .build()
      landmarker.detectAsync(mpImage, options, timestampMs)
    } catch (t: Throwable) {
      inputBitmap.recycle()
      inFlight = false
      handleRuntimeDetectorFailure("detectAsync failed", t)
    }
  }

  private fun processSyncedFrame(rawBitmap: Bitmap, rotation: Int, landmarker: FaceLandmarker) {
    val rawW = rawBitmap.width
    val rawH = rawBitmap.height
    val uprightW = if (rotation == 90 || rotation == 270) rawH else rawW
    val uprightH = if (rotation == 90 || rotation == 270) rawW else rawH
    val startedAt = SystemClock.uptimeMillis()
    val timestampMs = maxOf(startedAt, lastTimestampMs + 1L)
    lastTimestampMs = timestampMs
    val options = ImageProcessingOptions.builder()
      .setRotationDegrees(rotation)
      .build()

    val result = try {
      val mpBitmap = checkNotNull(rawBitmap.copy(Bitmap.Config.ARGB_8888, false))
      BitmapImageBuilder(mpBitmap).build().use { mpImage ->
        landmarker.detectForVideo(mpImage, options, timestampMs)
      }
    } catch (t: Throwable) {
      handleRuntimeDetectorFailure("detectForVideo failed", t)
      return
    }

    val finishedAt = SystemClock.uptimeMillis()
    if (closed.get() || !active || renderMode != LiveRenderMode.SYNCED) return

    val inferenceMs = (finishedAt - startedAt).toInt().coerceAtLeast(0)
    val fps = recordCallbackAndComputeFps(finishedAt)
    val tracked = evaluateFaceResult(result, rotation, uprightW, uprightH, finishedAt)

    listener.onSyncedFrameUpdated(
      SyncedLiveFrame(
        bitmap = rawBitmap,
        rotationDegrees = rotation,
        uprightWidth = uprightW,
        uprightHeight = uprightH,
        rightEye = tracked.rightEye,
        leftEye = tracked.leftEye
      )
    )
    emitStatus(tracked.state, inferenceMs = inferenceMs, fps = fps)
  }

  private fun ensureDetector(): FaceLandmarker? {
    detector?.let { return it }
    val modeName = if (renderMode == LiveRenderMode.SYNCED) "VIDEO" else "LIVE_STREAM"
    val tryGpu = preferredDelegateMode != "cpu" && !gpuFailed
    if (tryGpu) {
      try {
        currentDelegate = Delegate.GPU
        val gpuDetector = buildLandmarker(Delegate.GPU)
        detector = gpuDetector
        Log.i(TAG, "Initialized FaceLandmarker $modeName with Delegate.GPU")
        return gpuDetector
      } catch (t: Throwable) {
        gpuFailed = true
        Log.w(TAG, "Delegate.GPU init ($modeName) failed, falling back to Delegate.CPU", t)
      }
    }
    return try {
      currentDelegate = Delegate.CPU
      val cpuDetector = buildLandmarker(Delegate.CPU)
      detector = cpuDetector
      Log.i(TAG, "Initialized FaceLandmarker $modeName with Delegate.CPU")
      cpuDetector
    } catch (t: Throwable) {
      Log.e(TAG, "Delegate.CPU init ($modeName) failed", t)
      emitStatus(LiveTrackingState.ERROR, code = "model-unavailable", force = true)
      null
    }
  }

  private fun buildLandmarker(delegate: Delegate): FaceLandmarker {
    val generation = ++detectorGeneration
    val buffer = loadModelBuffer()
    val baseOptions = BaseOptions.builder()
      .setModelAssetBuffer(buffer)
      .setDelegate(delegate)
      .build()
    val builder = FaceLandmarker.FaceLandmarkerOptions.builder()
      .setBaseOptions(baseOptions)
      .setNumFaces(1)
      .setOutputFaceBlendshapes(true)
      .setMinFaceDetectionConfidence(0.5f)
      .setMinFacePresenceConfidence(0.5f)
      .setMinTrackingConfidence(0.5f)

    if (renderMode == LiveRenderMode.SYNCED) {
      builder.setRunningMode(RunningMode.VIDEO)
    } else {
      builder
        .setRunningMode(RunningMode.LIVE_STREAM)
        .setResultListener { result, inputImage ->
          if (closed.get()) return@setResultListener
          val rawW = inputImage.width
          val rawH = inputImage.height
          val finishedAt = SystemClock.uptimeMillis()
          submitWhileOpen {
            if (generation == detectorGeneration) {
              handleSmoothResult(result, rawW, rawH, finishedAt)
            }
          }
        }
        .setErrorListener { runtimeError ->
          submitWhileOpen {
            if (active && generation == detectorGeneration && detector != null) {
              handleRuntimeDetectorFailure("MediaPipe runtime error", runtimeError)
            }
          }
        }
    }
    return FaceLandmarker.createFromOptions(context, builder.build())
  }

  private fun closeDetector() {
    detectorGeneration++
    try {
      detector?.close()
    } catch (_: Throwable) {
    }
    detector = null
  }

  private fun handleRuntimeDetectorFailure(message: String, error: Throwable) {
    inFlight = false
    if (closed.get()) return
    if (currentDelegate == Delegate.GPU && !gpuFailed) {
      gpuFailed = true
      Log.w(TAG, "$message on Delegate.GPU; switching to Delegate.CPU", error)
      closeDetector()
      resetTrackingState()
      emitStatus(LiveTrackingState.STARTING, force = true)
      ensureDetector()
      return
    }
    Log.e(TAG, "$message on ${delegateLabel()}", error)
    resetTrackingState()
    emitStatus(LiveTrackingState.ERROR, code = "detection-failed", force = true)
  }

  private fun handleSmoothResult(
    result: FaceLandmarkerResult,
    rawW: Int,
    rawH: Int,
    finishedAtMs: Long
  ) {
    if (closed.get() || !active || !inFlight || result.timestampMs() != lastTimestampMs) return
    val inferenceMs = (finishedAtMs - inFlightStartedMs).toInt().coerceAtLeast(0)
    val rotation = inFlightRotationDegrees
    inFlight = false

    val uprightW = if (rotation == 90 || rotation == 270) rawH else rawW
    val uprightH = if (rotation == 90 || rotation == 270) rawW else rawH
    val fps = recordCallbackAndComputeFps(finishedAtMs)
    val tracked = evaluateFaceResult(result, rotation, uprightW, uprightH, finishedAtMs)

    if (tracked.state == LiveTrackingState.NO_FACE) {
      listener.onEyesUpdated(LiveEyesSnapshot.EMPTY)
    } else {
      listener.onEyesUpdated(LiveEyesSnapshot(uprightW, uprightH, tracked.rightEye, tracked.leftEye))
    }
    emitStatus(tracked.state, inferenceMs = inferenceMs, fps = fps)
  }

  private data class EvaluatedEyes(
    val state: LiveTrackingState,
    val rightEye: NormalizedEyePose?,
    val leftEye: NormalizedEyePose?
  )

  private fun evaluateFaceResult(
    result: FaceLandmarkerResult,
    rotationDegrees: Int,
    uprightW: Int,
    uprightH: Int,
    finishedAtMs: Long
  ): EvaluatedEyes {
    val faces = result.faceLandmarks()
    if (faces.isEmpty() || faces[0].size < 478) {
      smoother.resetAll()
      return EvaluatedEyes(LiveTrackingState.NO_FACE, null, null)
    }

    val landmarks = faces[0]
    val blendshapes = result.faceBlendshapes().orElse(emptyList()).firstOrNull().orEmpty()
    var rightBlinkScore = 0f
    var leftBlinkScore = 0f
    for (category in blendshapes) {
      when (category.categoryName()) {
        "eyeBlinkRight" -> rightBlinkScore = category.score()
        "eyeBlinkLeft" -> leftBlinkScore = category.score()
      }
    }

    val rawRight = if (rightBlinkScore >= BLINK_THRESHOLD) {
      null
    } else {
      extractValidNormalizedEye(
        landmarks, LensOverlay.rightEyelid, LensOverlay.RIGHT_IRIS_CENTER,
        rotationDegrees, uprightW, uprightH
      )
    }
    val rawLeft = if (leftBlinkScore >= BLINK_THRESHOLD) {
      null
    } else {
      extractValidNormalizedEye(
        landmarks, LensOverlay.leftEyelid, LensOverlay.LEFT_IRIS_CENTER,
        rotationDegrees, uprightW, uprightH
      )
    }

    val timestampSec = finishedAtMs / 1000.0
    val smoothedRight = smoother.smoothRight(rawRight, timestampSec)
    val smoothedLeft = smoother.smoothLeft(rawLeft, timestampSec)
    val state = if (smoothedRight != null || smoothedLeft != null) {
      LiveTrackingState.TRACKING
    } else {
      LiveTrackingState.BLINK
    }
    return EvaluatedEyes(state, smoothedRight, smoothedLeft)
  }

  private fun recordCallbackAndComputeFps(finishedAtMs: Long): Int {
    callbackTimestampsMs.addLast(finishedAtMs)
    while (callbackTimestampsMs.isNotEmpty() && finishedAtMs - callbackTimestampsMs.first() > 1000L) {
      callbackTimestampsMs.removeFirst()
    }
    return callbackTimestampsMs.size
  }

  private fun extractValidNormalizedEye(
    landmarks: List<NormalizedLandmark>,
    eyelidIndices: IntArray,
    irisCenter: Int,
    rotationDegrees: Int,
    uprightW: Int,
    uprightH: Int
  ): NormalizedEyePose? {
    if (uprightW <= 0 || uprightH <= 0) return null
    val outlineNorm = ArrayList<NormalizedPoint>(eyelidIndices.size)
    val outlinePx = ArrayList<PointF>(eyelidIndices.size)
    for (idx in eyelidIndices) {
      val lm = landmarks[idx]
      val rawX = lm.x()
      val rawY = lm.y()
      if (!rawX.isFinite() || !rawY.isFinite()) return null
      val mapped = FillCenterMapper.rawToUprightMirrored(rawX, rawY, rotationDegrees)
      if (mapped.x !in 0f..1f || mapped.y !in 0f..1f) return null
      outlineNorm.add(mapped)
      outlinePx.add(PointF(mapped.x * uprightW, mapped.y * uprightH))
    }

    val irisNorm = ArrayList<NormalizedPoint>(5)
    val irisPx = ArrayList<PointF>(5)
    for (idx in irisCenter..irisCenter + 4) {
      val lm = landmarks[idx]
      val rawX = lm.x()
      val rawY = lm.y()
      if (!rawX.isFinite() || !rawY.isFinite()) return null
      val mapped = FillCenterMapper.rawToUprightMirrored(rawX, rawY, rotationDegrees)
      if (mapped.x !in 0f..1f || mapped.y !in 0f..1f) return null
      irisNorm.add(mapped)
      irisPx.add(PointF(mapped.x * uprightW, mapped.y * uprightH))
    }

    val centerPx = irisPx[0]
    val horizontalPx = PointF((irisPx[1].x - irisPx[3].x) / 2f, (irisPx[1].y - irisPx[3].y) / 2f)
    val verticalPx = PointF((irisPx[2].x - irisPx[4].x) / 2f, (irisPx[2].y - irisPx[4].y) / 2f)
    if (!LensOverlay.validateEyeGeometry(outlinePx, centerPx, horizontalPx, verticalPx)) {
      return null
    }

    val centerNorm = irisNorm[0]
    val horizontalNorm = NormalizedPoint(
      (irisNorm[1].x - irisNorm[3].x) / 2f,
      (irisNorm[1].y - irisNorm[3].y) / 2f
    )
    val verticalNorm = NormalizedPoint(
      (irisNorm[2].x - irisNorm[4].x) / 2f,
      (irisNorm[2].y - irisNorm[4].y) / 2f
    )
    return NormalizedEyePose(outlineNorm, centerNorm, horizontalNorm, verticalNorm)
  }

  private fun resetTrackingState() {
    inFlight = false
    smoother.resetAll()
    listener.onEyesUpdated(LiveEyesSnapshot.EMPTY)
    listener.onSyncedFrameUpdated(null)
  }

  private fun emitStatus(
    state: LiveTrackingState,
    code: String? = null,
    inferenceMs: Int? = null,
    fps: Int? = null,
    force: Boolean = false
  ) {
    val now = SystemClock.uptimeMillis()
    val delegate = delegateLabel()
    val stateChanged = state != lastEmittedState || code != lastEmittedCode || delegate != lastEmittedDelegate
    val statsDue = debugStatsEnabled && now - lastEmitStatusMs >= STATS_EMIT_INTERVAL_MS
    if (!force && !stateChanged && !statsDue) return

    lastEmittedState = state
    lastEmittedCode = code
    lastEmittedDelegate = delegate
    lastEmitStatusMs = now
    listener.onStatusChanged(
      LiveStatusSnapshot(
        state = state,
        code = code,
        delegate = delegate,
        inferenceMs = if (debugStatsEnabled) inferenceMs else null,
        fps = if (debugStatsEnabled) fps else null
      )
    )
  }

  private fun delegateLabel(): String = if (currentDelegate == Delegate.GPU) "gpu" else "cpu"

  private fun loadModelBuffer(): ByteBuffer {
    modelBuffer?.let { return it }
    val bytes = context.assets.open("irisfit/face_landmarker.task").use { it.readBytes() }
    return ByteBuffer.allocateDirect(bytes.size).apply {
      put(bytes)
      rewind()
    }.also { modelBuffer = it }
  }

  private fun dropInvalidCameraFrame() {
    consecutiveInvalidFrames = (consecutiveInvalidFrames + 1).coerceAtMost(INVALID_FRAME_LIMIT)
    if (consecutiveInvalidFrames < INVALID_FRAME_LIMIT || lastEmittedCode == INVALID_CAMERA_FRAME) return
    resetTrackingState()
    emitStatus(LiveTrackingState.ERROR, code = INVALID_CAMERA_FRAME)
  }

  private fun imageProxyToRawBitmap(imageProxy: ImageProxy): Bitmap? {
    if (imageProxy.format != PixelFormat.RGBA_8888) return null
    val width = imageProxy.width
    val height = imageProxy.height
    if (width <= 0 || height <= 0) return null
    val plane = imageProxy.planes.singleOrNull() ?: return null
    if (plane.pixelStride != RGBA_BYTES_PER_PIXEL) return null
    val rowStride = plane.rowStride
    val rowBytes = width.toLong() * RGBA_BYTES_PER_PIXEL
    if (rowStride < rowBytes) return null
    val buffer = plane.buffer.slice()
    val requiredBytes = (height - 1L) * rowStride + rowBytes
    // Camera planes may omit the final row's padding.
    if (buffer.remaining() < requiredBytes) return null

    val bitmap = try {
      Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    } catch (_: IllegalArgumentException) {
      return null
    }
    return try {
      if (rowStride.toLong() == rowBytes) {
        bitmap.copyPixelsFromBuffer(buffer)
      } else {
        val rowInts = if (rowScratch.size >= width) rowScratch else IntArray(width).also { rowScratch = it }
        val rowPixels = ByteArray(rowBytes.toInt())
        for (y in 0 until height) {
          buffer.position(y * rowStride)
          buffer.get(rowPixels)
          for (x in 0 until width) {
            val offset = x * RGBA_BYTES_PER_PIXEL
            val r = rowPixels[offset].toInt() and 0xFF
            val g = rowPixels[offset + 1].toInt() and 0xFF
            val b = rowPixels[offset + 2].toInt() and 0xFF
            val a = rowPixels[offset + 3].toInt() and 0xFF
            rowInts[x] = (a shl 24) or (r shl 16) or (g shl 8) or b
          }
          bitmap.setPixels(rowInts, 0, width, 0, y, width, 1)
        }
      }
      bitmap
    } catch (_: RuntimeException) {
      bitmap.recycle()
      null
    }
  }

  companion object {
    private const val TAG = "IrisFitLiveTracker"
    private const val BLINK_THRESHOLD = 0.55f
    private const val IN_FLIGHT_TIMEOUT_MS = 1500L
    private const val STATS_EMIT_INTERVAL_MS = 280L
    private const val RGBA_BYTES_PER_PIXEL = 4
    private const val INVALID_FRAME_LIMIT = 5
    private const val INVALID_CAMERA_FRAME = "camera-frame-invalid"
  }
}

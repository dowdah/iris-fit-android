package expo.modules.irisfit

import android.content.Context
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.graphics.PointF
import android.os.SystemClock
import android.util.Log
import androidx.camera.core.ImageProxy
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.framework.image.MPImage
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

internal enum class LiveTrackingState(val wire: String) {
  IDLE("idle"),
  TRACKING("tracking"),
  BLINK("blink"),
  NO_FACE("no-face"),
  MULTI_FACE("multi-face")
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

internal data class LiveTrackerRequest(
  val cameraGeneration: Long,
  val mode: LiveRenderMode,
  val preferredDelegate: LiveDelegate,
  val retry: Int
)

internal data class LiveStatusSnapshot(
  val inference: LiveInferenceStatus,
  val tracking: LiveTrackingState = LiveTrackingState.IDLE,
  val inferenceMs: Int? = null,
  val fps: Int? = null
)

internal class LiveEyeTracker(
  private val context: Context,
  private val listener: Listener
) {
  interface Listener {
    fun onEyesUpdated(request: LiveTrackerRequest, snapshot: LiveEyesSnapshot)
    fun onSyncedFrameUpdated(request: LiveTrackerRequest, frame: SyncedLiveFrame?): Boolean
    fun onStatusChanged(request: LiveTrackerRequest, status: LiveStatusSnapshot)
    fun onFrameValidityChanged(request: LiveTrackerRequest, valid: Boolean)
  }

  private val executor = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "IrisFitLiveTracker").apply { isDaemon = true }
  }
  private val closed = AtomicBoolean(false)

  // Written by the view on the main thread. Identity distinguishes even rapid A → B → A changes.
  @Volatile
  private var requested: LiveTrackerRequest? = null
  @Volatile
  private var debugStatsEnabled = false

  // Everything below is confined to the tracker executor.
  private var running: LiveTrackerRequest? = null
  private val inference = LiveInferenceSession(
    createDetector = ::buildLandmarker,
    closeDetector = { detector ->
      try {
        detector.close()
      } catch (error: RuntimeException) {
        Log.w(TAG, "Could not close Face Landmarker", error)
      } finally {
        releaseInFlightImage()
      }
    },
    onStatusChanged = { emitStatus(LiveTrackingState.IDLE, force = true) },
    onFailure = { delegate, reason, error ->
      Log.w(TAG, "${delegate.wire} ${reason.wire} mode=${running?.mode?.wire}", error)
    }
  )
  private var modelBuffer: ByteBuffer? = null
  private var inFlightImage: MPImage? = null
  private var inFlightStartedMs = 0L
  private var inFlightRotationDegrees = 0
  private var lastTimestampMs = 0L
  private var lastEmitStatusMs = 0L
  private var lastTrackingState: LiveTrackingState? = null
  private var loggedAnalysisSize = false
  private var firstTrackedAtMs = 0L
  private var loggedCadence = false
  private var consecutiveInvalidFrames = 0
  private var lastFrameValid: Boolean? = null
  private val callbackTimestampsMs = ArrayDeque<Long>()
  private val smoother = EyePoseSmoother()
  private var rowScratch = IntArray(0)

  fun setDebugStatsEnabled(enabled: Boolean) {
    debugStatsEnabled = enabled
  }

  fun isCurrent(request: LiveTrackerRequest) = !closed.get() && requested === request

  // Returns whether the owning view must discard the previous display and status.
  fun configure(request: LiveTrackerRequest?): Boolean {
    if (closed.get() || requested == request) return false
    requested = request
    submitWhileOpen {
      if (closed.get() || requested !== request) return@submitWhileOpen
      inference.stop()
      resetTrackingState()
      running = request
      lastTrackingState = null
      loggedAnalysisSize = false
      lastFrameValid = null
      consecutiveInvalidFrames = 0
      if (request != null) {
        if (request.mode == LiveRenderMode.SYNCED) {
          smoother.configure(OneEuroFilter1D.SYNCED_MIN_CUTOFF, OneEuroFilter1D.SYNCED_BETA)
        } else {
          smoother.configure(OneEuroFilter1D.DEFAULT_MIN_CUTOFF, OneEuroFilter1D.DEFAULT_BETA)
        }
        inference.start(request.preferredDelegate)
      }
    }
    return true
  }

  fun processImageProxy(cameraGeneration: Long, imageProxy: ImageProxy) {
    val request = requested
    if (request == null || request.cameraGeneration != cameraGeneration || closed.get()) {
      imageProxy.close()
      return
    }
    val submitted = submitWhileOpen {
      val startedAt = SystemClock.uptimeMillis()
      val landmarker: FaceLandmarker
      val rotation: Int
      val bitmap = try {
        if (!isCurrent(request) || running !== request) return@submitWhileOpen
        landmarker = inference.detector ?: run {
          if (inference.status.state == LiveInferenceState.FAILED) LiveFaultInjection.onFailedFrame(request.mode)
          return@submitWhileOpen
        }
        if (request.mode == LiveRenderMode.SMOOTH && inFlightImage != null) {
          if (startedAt - inFlightStartedMs >= IN_FLIGHT_TIMEOUT_MS) {
            handleRuntimeDetectorFailure(request, IllegalStateException("Live Stream result timed out"))
          }
          return@submitWhileOpen
        }
        rotation = ((imageProxy.imageInfo.rotationDegrees % 360) + 360) % 360
        imageProxyToRawBitmap(imageProxy)
      } finally {
        imageProxy.close()
      }
      if (!isCurrent(request)) {
        bitmap?.recycle()
        return@submitWhileOpen
      }
      if (bitmap == null) {
        dropInvalidCameraFrame(request)
        return@submitWhileOpen
      }
      consecutiveInvalidFrames = 0
      reportFrameValidity(request, true)
      if (!loggedAnalysisSize) {
        loggedAnalysisSize = true
        Log.i(TAG, "Analysis frame mode=${request.mode.wire} ${bitmap.width}x${bitmap.height} rot=$rotation")
      }
      if (request.mode == LiveRenderMode.SYNCED) {
        processSyncedFrame(request, bitmap, rotation, landmarker)
      } else {
        processSmoothFrame(request, bitmap, rotation, startedAt, landmarker)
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
    requested = null
    executor.execute {
      inference.stop()
      resetTrackingState()
      running = null
      modelBuffer = null
      rowScratch = IntArray(0)
    }
    executor.shutdown()
  }

  private fun processSmoothFrame(
    request: LiveTrackerRequest,
    inputBitmap: Bitmap,
    rotation: Int,
    startedAt: Long,
    landmarker: FaceLandmarker
  ) {
    val timestampMs = maxOf(startedAt, lastTimestampMs + 1L)
    lastTimestampMs = timestampMs
    inFlightStartedMs = startedAt
    inFlightRotationDegrees = rotation

    try {
      val options = ImageProcessingOptions.builder()
        .setRotationDegrees(rotation)
        .build()
      val mpImage = BitmapImageBuilder(inputBitmap).build()
      inFlightImage = mpImage
      landmarker.detectAsync(mpImage, options, timestampMs)
    } catch (t: Throwable) {
      if (inFlightImage == null) inputBitmap.recycle()
      handleRuntimeDetectorFailure(request, t)
    }
  }

  private fun processSyncedFrame(
    request: LiveTrackerRequest,
    rawBitmap: Bitmap,
    rotation: Int,
    landmarker: FaceLandmarker
  ) {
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
      rawBitmap.recycle()
      handleRuntimeDetectorFailure(request, t)
      return
    }

    val finishedAt = SystemClock.uptimeMillis()
    if (!isCurrent(request)) {
      rawBitmap.recycle()
      return
    }

    val inferenceMs = (finishedAt - startedAt).toInt().coerceAtLeast(0)
    val fps = recordCallbackAndComputeFps(finishedAt)
    val tracked = evaluateFaceResult(result, rotation, uprightW, uprightH, finishedAt)

    val displayed = listener.onSyncedFrameUpdated(
      request,
      SyncedLiveFrame(
        bitmap = rawBitmap,
        rotationDegrees = rotation,
        uprightWidth = uprightW,
        uprightHeight = uprightH,
        rightEye = tracked.rightEye,
        leftEye = tracked.leftEye
      )
    )
    if (!displayed) rawBitmap.recycle()
    reportTracking(tracked.state, inferenceMs, fps, finishedAt)
  }

  private fun buildLandmarker(delegate: LiveDelegate, generation: Long): FaceLandmarker {
    val request = checkNotNull(running)
    LiveFaultInjection.beforeDetectorCreate(context, request.mode, delegate)
    val nativeDelegate = if (delegate == LiveDelegate.GPU) Delegate.GPU else Delegate.CPU
    val baseOptions = BaseOptions.builder()
      .setModelAssetBuffer(loadModelBuffer().duplicate())
      .setDelegate(nativeDelegate)
      .build()
    val builder = FaceLandmarker.FaceLandmarkerOptions.builder()
      .setBaseOptions(baseOptions)
      .setNumFaces(1)
      .setOutputFaceBlendshapes(true)
      .setMinFaceDetectionConfidence(0.5f)
      .setMinFacePresenceConfidence(0.5f)
      .setMinTrackingConfidence(0.5f)

    val runningMode = if (request.mode == LiveRenderMode.SYNCED) RunningMode.VIDEO else RunningMode.LIVE_STREAM
    builder.setRunningMode(runningMode)
    if (runningMode == RunningMode.LIVE_STREAM) {
      builder
        .setResultListener { result, inputImage ->
          val rawW: Int
          val rawH: Int
          try {
            if (!isCurrent(request)) return@setResultListener
            rawW = inputImage.width
            rawH = inputImage.height
          } finally {
            inputImage.close()
          }
          val finishedAt = SystemClock.uptimeMillis()
          submitWhileOpen {
            if (isCurrent(request) && inference.isCurrent(generation)) {
              handleSmoothResult(request, result, rawW, rawH, finishedAt)
            }
          }
        }
        .setErrorListener { error ->
          submitWhileOpen {
            if (isCurrent(request) && inference.isCurrent(generation)) {
              handleRuntimeDetectorFailure(request, error)
            }
          }
        }
    }
    return FaceLandmarker.createFromOptions(context, builder.build()).also {
      Log.i(TAG, "Initialized FaceLandmarker $runningMode with $nativeDelegate")
    }
  }

  private fun handleRuntimeDetectorFailure(request: LiveTrackerRequest, error: Throwable) {
    if (!isCurrent(request)) return
    resetTrackingState()
    clearDisplay(request)
    inference.detectionFailed(error)
  }

  private fun handleSmoothResult(
    request: LiveTrackerRequest,
    result: FaceLandmarkerResult,
    rawW: Int,
    rawH: Int,
    finishedAtMs: Long
  ) {
    if (inFlightImage == null || result.timestampMs() != lastTimestampMs) return
    val inferenceMs = (finishedAtMs - inFlightStartedMs).toInt().coerceAtLeast(0)
    val rotation = inFlightRotationDegrees
    releaseInFlightImage()

    val uprightW = if (rotation == 90 || rotation == 270) rawH else rawW
    val uprightH = if (rotation == 90 || rotation == 270) rawW else rawH
    val fps = recordCallbackAndComputeFps(finishedAtMs)
    val tracked = evaluateFaceResult(result, rotation, uprightW, uprightH, finishedAtMs)

    if (tracked.state == LiveTrackingState.NO_FACE) {
      listener.onEyesUpdated(request, LiveEyesSnapshot.EMPTY)
    } else {
      listener.onEyesUpdated(request, LiveEyesSnapshot(uprightW, uprightH, tracked.rightEye, tracked.leftEye))
    }
    reportTracking(tracked.state, inferenceMs, fps, finishedAtMs)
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
    smoother.resetAll()
    callbackTimestampsMs.clear()
    firstTrackedAtMs = 0L
    loggedCadence = false
  }

  private fun releaseInFlightImage() {
    val image = inFlightImage
    inFlightImage = null
    image?.close()
  }

  private fun clearDisplay(request: LiveTrackerRequest) {
    listener.onEyesUpdated(request, LiveEyesSnapshot.EMPTY)
    listener.onSyncedFrameUpdated(request, null)
  }

  private fun reportTracking(state: LiveTrackingState, inferenceMs: Int, fps: Int, finishedAt: Long) {
    if (firstTrackedAtMs == 0L) firstTrackedAtMs = finishedAt
    if (!loggedCadence && finishedAt - firstTrackedAtMs >= 1000L && running?.let(::isCurrent) == true) {
      loggedCadence = true
      Log.i(TAG, "Tracking cadence mode=${running?.mode?.wire} delegate=${inference.status.delegate?.wire} inferenceMs=$inferenceMs fps=$fps")
    }
    emitStatus(state, inferenceMs, fps)
  }

  private fun emitStatus(
    state: LiveTrackingState,
    inferenceMs: Int? = null,
    fps: Int? = null,
    force: Boolean = false
  ) {
    val request = running ?: return
    if (!isCurrent(request)) return
    val now = SystemClock.uptimeMillis()
    val statsDue = debugStatsEnabled && now - lastEmitStatusMs >= STATS_EMIT_INTERVAL_MS
    if (!force && state == lastTrackingState && !statsDue) return
    lastTrackingState = state
    lastEmitStatusMs = now
    listener.onStatusChanged(
      request,
      LiveStatusSnapshot(
        inference = inference.status,
        tracking = state,
        inferenceMs = if (debugStatsEnabled) inferenceMs else null,
        fps = if (debugStatsEnabled) fps else null
      )
    )
  }

  private fun loadModelBuffer(): ByteBuffer {
    modelBuffer?.let { return it }
    val bytes = context.assets.open("irisfit/face_landmarker.task").use { it.readBytes() }
    return ByteBuffer.allocateDirect(bytes.size).apply {
      put(bytes)
      rewind()
    }.also { modelBuffer = it }
  }

  private fun dropInvalidCameraFrame(request: LiveTrackerRequest) {
    consecutiveInvalidFrames = (consecutiveInvalidFrames + 1).coerceAtMost(INVALID_FRAME_LIMIT)
    if (consecutiveInvalidFrames < INVALID_FRAME_LIMIT || lastFrameValid == false) return
    resetTrackingState()
    clearDisplay(request)
    reportFrameValidity(request, false)
    emitStatus(LiveTrackingState.IDLE)
  }

  private fun reportFrameValidity(request: LiveTrackerRequest, valid: Boolean) {
    if (lastFrameValid == valid) return
    lastFrameValid = valid
    listener.onFrameValidityChanged(request, valid)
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
  }
}

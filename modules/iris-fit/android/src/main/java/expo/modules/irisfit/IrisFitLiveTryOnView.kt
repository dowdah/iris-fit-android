package expo.modules.irisfit

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.PointF
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import androidx.camera.view.PreviewView
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.Observer
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File
import java.util.concurrent.Executors

data class LiveStatusEvent(
  @Field val cameraState: String,
  @Field val inferenceState: String,
  @Field val trackingState: String,
  @Field val cameraError: String? = null,
  @Field val inferenceError: String? = null,
  @Field val actualDelegate: String? = null,
  @Field val inferenceMs: Int? = null,
  @Field val fps: Int? = null
) : Record

@SuppressLint("ViewConstructor")
class IrisFitLiveTryOnView(
  context: Context,
  appContext: AppContext
) : ExpoView(context, appContext) {

  private val onLiveStatusChange by EventDispatcher<LiveStatusEvent>()
  private val mainHandler = Handler(Looper.getMainLooper())
  private val lensesRoot = File(context.filesDir, "irisfit-lenses")

  private val previewView = PreviewView(context).apply {
    implementationMode = PreviewView.ImplementationMode.COMPATIBLE
    scaleType = PreviewView.ScaleType.FILL_CENTER
  }
  private val overlayView = LensOverlayCanvasView(context)
  private val syncedView = SyncedFrameCanvasView(context).apply {
    visibility = View.GONE
  }

  private val textureExecutor = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "IrisFitLiveTexture").apply { isDaemon = true }
  }

  // Serialize invalidation on the main thread with updates from the tracker. The canvases retain
  // only their latest sample, without queueing a bitmap on the main thread for every frame.
  private val displayLock = Any()
  private val tracker = LiveEyeTracker(
    context.applicationContext,
    object : LiveEyeTracker.Listener {
      override fun onEyesUpdated(request: LiveTrackerRequest, snapshot: LiveEyesSnapshot) {
        displayEyes(request, snapshot)
      }

      override fun onSyncedFrameUpdated(request: LiveTrackerRequest, frame: SyncedLiveFrame?) =
        displayFrame(request, frame)

      override fun onStatusChanged(request: LiveTrackerRequest, status: LiveStatusSnapshot) {
        acceptTrackerStatus(request, status)
      }

      override fun onFrameValidityChanged(request: LiveTrackerRequest, valid: Boolean) {
        acceptFrameValidity(request, valid)
      }
    }
  )
  private val camera = LiveCameraController(
    context,
    previewView,
    onStatusChanged = { syncInference() },
    onFrame = tracker::processImageProxy,
    onBound = {
      relayoutChildren()
      post { relayoutChildren() }
    }
  )
  private val streamStateObserver = Observer<PreviewView.StreamState> { state ->
    if (state == PreviewView.StreamState.STREAMING) post { relayoutChildren() }
  }

  @Volatile
  private var released = false
  private var layoutScheduled = false
  private var activeTexture: Bitmap? = null
  private var appliedRenderMode = LiveRenderMode.SYNCED
  private var trackerStatus = LiveStatusSnapshot(LiveInferenceStatus())
  private var lastStatus: LiveStatusEvent? = null

  var liveActive = false
  var showLens = true
  var debugStatsEnabled = false
  var delegateMode: String = "gpu"
  var renderMode: String = LiveRenderMode.SYNCED.wire
  var cameraRetry = 0
  var inferenceRetry = 0
  var textureUri: String? = null
  var textureCacheKey: String? = null

  private var requestedTextureUri: String? = null
  private var requestedTextureKey: String? = null

  init {
    addView(previewView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    addView(overlayView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    addView(syncedView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    previewView.previewStreamState.observeForever(streamStateObserver)
    updateCanvasVisibility(appliedRenderMode)
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    measureChild(previewView, widthMeasureSpec, heightMeasureSpec)
    measureChild(overlayView, widthMeasureSpec, heightMeasureSpec)
    measureChild(syncedView, widthMeasureSpec, heightMeasureSpec)
    setMeasuredDimension(
      ViewGroup.resolveSize(previewView.measuredWidth, widthMeasureSpec),
      ViewGroup.resolveSize(previewView.measuredHeight, heightMeasureSpec)
    )
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    val w = right - left
    val h = bottom - top
    if (w > 0 && h > 0) {
      previewView.layout(0, 0, w, h)
      overlayView.layout(0, 0, w, h)
      syncedView.layout(0, 0, w, h)
      camera.updateBinding()
    }
  }

  override fun requestLayout() {
    super.requestLayout()
    if (!layoutScheduled && !released && width > 0 && height > 0) {
      layoutScheduled = true
      post {
        layoutScheduled = false
        relayoutChildren()
      }
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    syncProps()
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    camera.configure(null, null, cameraRetry)
  }

  fun syncProps() {
    if (released) return
    val nextMode = LiveRenderMode.fromWire(renderMode)
    if (nextMode != appliedRenderMode) {
      appliedRenderMode = nextMode
      updateCanvasVisibility(nextMode)
    }
    tracker.setDebugStatsEnabled(debugStatsEnabled)
    overlayView.setShowLens(showLens)
    syncedView.setShowLens(showLens)
    loadTextureIfNeeded(textureUri, textureCacheKey)
    val owner = if (isAttachedToWindow && liveActive) appContext.currentActivity as? LifecycleOwner else null
    camera.configure(owner, nextMode.takeIf { owner != null }, cameraRetry)
    syncInference()
  }

  fun release() {
    if (Looper.myLooper() != Looper.getMainLooper()) {
      mainHandler.post { release() }
      return
    }
    if (released) return
    released = true
    previewView.previewStreamState.removeObserver(streamStateObserver)
    camera.close()
    tracker.close()
    synchronized(displayLock) {
      overlayView.updateEyes(LiveEyesSnapshot.EMPTY)
      syncedView.updateFrame(null)
    }
    setSharedTexture(null)
    textureExecutor.shutdown()
  }

  private fun syncInference() {
    if (released) return
    val binding = camera.status
    val request = if (binding.hasBinding) LiveTrackerRequest(
      binding.generation, appliedRenderMode, LiveDelegate.fromWire(delegateMode), inferenceRetry
    ) else null
    synchronized(displayLock) {
      if (tracker.configure(request)) {
        overlayView.updateEyes(LiveEyesSnapshot.EMPTY)
        syncedView.updateFrame(null)
        trackerStatus = LiveStatusSnapshot(
          LiveInferenceStatus(if (request != null) LiveInferenceState.STARTING else LiveInferenceState.IDLE)
        )
      }
    }
    publishStatus()
  }

  private fun displayEyes(request: LiveTrackerRequest, snapshot: LiveEyesSnapshot) {
    synchronized(displayLock) {
      if (tracker.isCurrent(request)) overlayView.updateEyes(snapshot)
    }
  }

  private fun displayFrame(request: LiveTrackerRequest, frame: SyncedLiveFrame?): Boolean {
    synchronized(displayLock) {
      if (!tracker.isCurrent(request)) return false
      syncedView.updateFrame(frame)
      return true
    }
  }

  private fun acceptTrackerStatus(request: LiveTrackerRequest, status: LiveStatusSnapshot) {
    mainHandler.post {
      if (!tracker.isCurrent(request)) return@post
      trackerStatus = status
      publishStatus()
    }
  }

  private fun acceptFrameValidity(request: LiveTrackerRequest, valid: Boolean) {
    mainHandler.post {
      if (tracker.isCurrent(request)) camera.reportFrameValidity(request.cameraGeneration, valid)
    }
  }

  private fun publishStatus() {
    if (released || !isAttachedToWindow) return
    val binding = camera.status
    val snapshot = trackerStatus
    val event = LiveStatusEvent(
      cameraState = binding.state.wire,
      inferenceState = snapshot.inference.state.wire,
      trackingState = snapshot.tracking.wire,
      cameraError = binding.error?.wire,
      inferenceError = snapshot.inference.error?.wire,
      actualDelegate = snapshot.inference.delegate?.wire,
      inferenceMs = snapshot.inferenceMs,
      fps = snapshot.fps
    )
    if (lastStatus == event) return
    lastStatus = event
    onLiveStatusChange(event)
  }

  private fun updateCanvasVisibility(mode: LiveRenderMode) {
    val isSynced = mode == LiveRenderMode.SYNCED
    previewView.visibility = if (isSynced) View.GONE else View.VISIBLE
    overlayView.visibility = if (isSynced) View.GONE else View.VISIBLE
    syncedView.visibility = if (isSynced) View.VISIBLE else View.GONE
  }

  private fun relayoutChildren() {
    if (released || width <= 0 || height <= 0) return
    val wSpec = MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY)
    val hSpec = MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY)
    previewView.measure(wSpec, hSpec)
    previewView.layout(0, 0, width, height)
    overlayView.measure(wSpec, hSpec)
    overlayView.layout(0, 0, width, height)
    syncedView.measure(wSpec, hSpec)
    syncedView.layout(0, 0, width, height)
  }

  private fun loadTextureIfNeeded(uri: String?, cacheKey: String?) {
    if (uri == requestedTextureUri && cacheKey == requestedTextureKey) return
    requestedTextureUri = uri
    requestedTextureKey = cacheKey

    if (uri.isNullOrBlank() || cacheKey.isNullOrBlank()) {
      setSharedTexture(null)
      return
    }

    textureExecutor.execute {
      if (released) return@execute
      val safeFile = resolveSafeLensFile(uri)
      val decoded = safeFile?.let { file ->
        try {
          BitmapFactory.decodeFile(file.path)?.takeIf { bmp ->
            bmp.width in MIN_LENS_DIM..MAX_LENS_DIM && bmp.height in MIN_LENS_DIM..MAX_LENS_DIM
          }
        } catch (_: Throwable) {
          null
        }
      }
      mainHandler.post {
        if (released || requestedTextureUri != uri || requestedTextureKey != cacheKey) {
          decoded?.recycle()
          return@post
        }
        setSharedTexture(decoded)
      }
    }
  }

  private fun setSharedTexture(next: Bitmap?) {
    val previous = activeTexture
    if (previous === next) return
    activeTexture = next
    overlayView.invalidate()
    syncedView.invalidate()
  }

  private fun resolveSafeLensFile(fileUri: String): File? {
    val uri = Uri.parse(fileUri)
    if (uri.scheme != "file" || !uri.authority.isNullOrEmpty()) return null
    val rawPath = uri.path ?: return null
    val file = File(rawPath).canonicalFile
    val rootPath = lensesRoot.canonicalPath + File.separator
    if (!file.path.startsWith(rootPath) || !file.isFile) return null
    return file
  }

  private inner class LensOverlayCanvasView(context: Context) : View(context) {
    @Volatile
    private var snapshot: LiveEyesSnapshot = LiveEyesSnapshot.EMPTY
    private var showLensOverlay = true

    init {
      setWillNotDraw(false)
    }

    fun updateEyes(next: LiveEyesSnapshot) {
      snapshot = next
      postInvalidateOnAnimation()
    }

    fun setShowLens(visible: Boolean) {
      if (showLensOverlay == visible) return
      showLensOverlay = visible
      invalidate()
    }

    override fun onDraw(canvas: Canvas) {
      super.onDraw(canvas)
      if (!showLensOverlay) return
      val texture = activeTexture ?: return
      if (texture.isRecycled) return
      val current = snapshot
      if (current.frameWidth <= 0 || current.frameHeight <= 0) return
      if (width <= 0 || height <= 0) return

      val frameW = current.frameWidth.toFloat()
      val frameH = current.frameHeight.toFloat()
      current.rightEye?.let { drawEyeOverlay(canvas, it, frameW, frameH, width, height, texture) }
      current.leftEye?.let { drawEyeOverlay(canvas, it, frameW, frameH, width, height, texture) }
    }
  }

  private inner class SyncedFrameCanvasView(context: Context) : View(context) {
    @Volatile
    private var currentFrame: SyncedLiveFrame? = null
    private var showLensOverlay = true
    private val frameMatrix = Matrix()
    private val bitmapPaint = Paint(Paint.FILTER_BITMAP_FLAG)

    init {
      setWillNotDraw(false)
    }

    fun updateFrame(next: SyncedLiveFrame?) {
      currentFrame = next
      postInvalidateOnAnimation()
    }

    fun setShowLens(visible: Boolean) {
      if (showLensOverlay == visible) return
      showLensOverlay = visible
      invalidate()
    }

    override fun onDraw(canvas: Canvas) {
      super.onDraw(canvas)
      val frame = currentFrame ?: return
      if (frame.bitmap.isRecycled) return
      if (width <= 0 || height <= 0) return

      val viewW = width.toFloat()
      val viewH = height.toFloat()
      val scale = FillCenterMapper.scale(
        frame.uprightWidth.toFloat(),
        frame.uprightHeight.toFloat(),
        viewW,
        viewH
      )
      if (scale <= 0f) return

      frameMatrix.reset()
      frameMatrix.postTranslate(-frame.bitmap.width / 2f, -frame.bitmap.height / 2f)
      if (frame.rotationDegrees != 0) {
        frameMatrix.postRotate(frame.rotationDegrees.toFloat())
      }
      frameMatrix.postScale(-1f, 1f)
      frameMatrix.postScale(scale, scale)
      frameMatrix.postTranslate(viewW / 2f, viewH / 2f)
      canvas.drawBitmap(frame.bitmap, frameMatrix, bitmapPaint)

      if (!showLensOverlay) return
      val texture = activeTexture ?: return
      if (texture.isRecycled) return

      val frameW = frame.uprightWidth.toFloat()
      val frameH = frame.uprightHeight.toFloat()
      frame.rightEye?.let { drawEyeOverlay(canvas, it, frameW, frameH, width, height, texture) }
      frame.leftEye?.let { drawEyeOverlay(canvas, it, frameW, frameH, width, height, texture) }
    }
  }

  companion object {
    private const val MIN_LENS_DIM = 64
    private const val MAX_LENS_DIM = 1024

    private fun drawEyeOverlay(
      canvas: Canvas,
      pose: NormalizedEyePose,
      frameW: Float,
      frameH: Float,
      viewW: Int,
      viewH: Int,
      texture: Bitmap
    ) {
      val vw = viewW.toFloat()
      val vh = viewH.toFloat()
      val outline = pose.outline.map { pt ->
        val mapped = FillCenterMapper.mapPoint(pt.x, pt.y, frameW, frameH, vw, vh)
        PointF(mapped.x, mapped.y)
      }
      val centerMapped = FillCenterMapper.mapPoint(pose.center.x, pose.center.y, frameW, frameH, vw, vh)
      val hMapped = FillCenterMapper.mapVector(pose.horizontal.x, pose.horizontal.y, frameW, frameH, vw, vh)
      val vMapped = FillCenterMapper.mapVector(pose.vertical.x, pose.vertical.y, frameW, frameH, vw, vh)
      val overlay = LensOverlay.buildOverlay(
        outline = outline,
        center = PointF(centerMapped.x, centerMapped.y),
        horizontal = PointF(hMapped.x, hMapped.y),
        vertical = PointF(vMapped.x, vMapped.y),
        clipWidth = viewW,
        clipHeight = viewH
      ) ?: return
      overlay.draw(canvas, texture)
    }
  }
}

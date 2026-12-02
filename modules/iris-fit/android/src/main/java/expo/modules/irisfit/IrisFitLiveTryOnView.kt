package expo.modules.irisfit

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.PointF
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.util.Size
import android.view.View
import android.view.ViewGroup
import androidx.camera.core.CameraSelector
import androidx.camera.core.CameraState
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.UseCaseGroup
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.Observer
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File
import java.util.concurrent.Executors

class LiveStatusEvent(
  @Field val state: String,
  @Field val code: String? = null,
  @Field val delegate: String? = null,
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

  private val analysisExecutor = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "IrisFitCameraAnalysis").apply { isDaemon = true }
  }
  private val textureExecutor = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "IrisFitLiveTexture").apply { isDaemon = true }
  }

  private val tracker = LiveEyeTracker(
    context.applicationContext,
    object : LiveEyeTracker.Listener {
      override fun onEyesUpdated(snapshot: LiveEyesSnapshot) {
        overlayView.updateEyes(snapshot)
      }

      override fun onSyncedFrameUpdated(frame: SyncedLiveFrame?) {
        syncedView.updateFrame(frame)
      }

      override fun onStatusChanged(status: LiveStatusSnapshot) {
        if (debugStatsEnabled || status.state == LiveTrackingState.ERROR) {
          Log.i(
            TAG,
            "mode=${appliedRenderMode.wire} state=${status.state.wire} delegate=${status.delegate ?: "-"} " +
              "inferenceMs=${status.inferenceMs ?: -1} fps=${status.fps ?: -1} code=${status.code ?: "-"}"
          )
        }
        mainHandler.post {
          if (released || !liveActive || !isAttachedToWindow || cameraFailed) return@post
          onLiveStatusChange(
            LiveStatusEvent(
              state = status.state.wire,
              code = status.code,
              delegate = status.delegate,
              inferenceMs = status.inferenceMs,
              fps = status.fps
            )
          )
        }
      }
    }
  )

  private val streamStateObserver = Observer<PreviewView.StreamState> { state ->
    if (state == PreviewView.StreamState.STREAMING) {
      post { relayoutChildren() }
    }
  }

  private class CameraBinding(
    val provider: ProcessCameraProvider,
    val analysis: ImageAnalysis,
    val preview: Preview?
  ) {
    var removeStateObserver: (() -> Unit)? = null
  }

  @Volatile
  private var cameraBinding: CameraBinding? = null
  private var pendingCameraBinding: Any? = null
  private var cameraFailed = false
  private var released = false
  private var layoutScheduled = false
  private var activeTexture: Bitmap? = null

  private var appliedRenderMode: LiveRenderMode = LiveRenderMode.SYNCED

  var liveActive: Boolean = false
  var showLens: Boolean = true
    set(value) {
      field = value
      overlayView.setShowLens(value)
      syncedView.setShowLens(value)
    }
  var debugStatsEnabled: Boolean = false
  var delegateMode: String = "gpu"
  var renderMode: String = LiveRenderMode.SYNCED.wire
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
      if (liveActive && cameraBinding == null) {
        bindCameraIfReady()
      }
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
    if (!released && liveActive) {
      tracker.setActive(true)
      bindCameraIfReady()
    }
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    stopLiveSession()
    cameraFailed = false
  }

  fun syncProps() {
    if (released) return
    val nextMode = LiveRenderMode.fromWire(renderMode)
    if (nextMode != appliedRenderMode) {
      appliedRenderMode = nextMode
      updateCanvasVisibility(nextMode)
      unbindCamera()
      cameraFailed = false
      overlayView.updateEyes(LiveEyesSnapshot.EMPTY)
      syncedView.updateFrame(null)
      tracker.setRenderMode(nextMode.wire)
    }

    tracker.setDebugStatsEnabled(debugStatsEnabled)
    tracker.setPreferredDelegate(delegateMode)
    overlayView.setShowLens(showLens)
    syncedView.setShowLens(showLens)
    loadTextureIfNeeded(textureUri, textureCacheKey)
    if (!liveActive) {
      stopLiveSession()
      cameraFailed = false
    } else if (!cameraFailed) {
      tracker.setActive(true)
      bindCameraIfReady()
    }
  }

  fun release() {
    if (Looper.myLooper() != Looper.getMainLooper()) {
      mainHandler.post { release() }
      return
    }
    if (released) return
    released = true
    liveActive = false
    previewView.previewStreamState.removeObserver(streamStateObserver)
    overlayView.updateEyes(LiveEyesSnapshot.EMPTY)
    syncedView.updateFrame(null)
    setSharedTexture(null)
    unbindCamera()
    tracker.close()
    analysisExecutor.shutdown()
    textureExecutor.shutdown()
  }

  private fun updateCanvasVisibility(mode: LiveRenderMode) {
    val isSynced = mode == LiveRenderMode.SYNCED
    previewView.visibility = if (isSynced) View.GONE else View.VISIBLE
    overlayView.visibility = if (isSynced) View.GONE else View.VISIBLE
    syncedView.visibility = if (isSynced) View.VISIBLE else View.GONE
  }

  private fun stopLiveSession() {
    unbindCamera()
    tracker.setActive(false)
    overlayView.updateEyes(LiveEyesSnapshot.EMPTY)
    syncedView.updateFrame(null)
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

  private fun bindCameraIfReady() {
    if (released || !liveActive || !isAttachedToWindow || width <= 0 || height <= 0) return
    if (cameraFailed || cameraBinding != null || pendingCameraBinding != null) return

    val permissionGranted = ContextCompat.checkSelfPermission(
      context,
      Manifest.permission.CAMERA
    ) == PackageManager.PERMISSION_GRANTED
    if (!permissionGranted) {
      failCamera("camera-permission-denied")
      return
    }

    val boundMode = appliedRenderMode
    val owner = appContext.currentActivity as? LifecycleOwner ?: return
    if (boundMode == LiveRenderMode.SMOOTH && previewView.viewPort == null) return

    val request = Any()
    pendingCameraBinding = request
    val future = ProcessCameraProvider.getInstance(context)
    future.addListener({
      if (pendingCameraBinding !== request) return@addListener
      pendingCameraBinding = null
      if (released || !liveActive || !isAttachedToWindow || width <= 0 || height <= 0 ||
        appContext.currentActivity !== owner
      ) {
        return@addListener
      }
      val viewPort = if (boundMode == LiveRenderMode.SMOOTH) {
        previewView.viewPort ?: return@addListener
      } else null

      try {
        val provider = future.get()

        val aspectStrategy = AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY
        val targetSize = if (boundMode == LiveRenderMode.SYNCED) Size(960, 720) else Size(640, 480)
        val analysisSelector = ResolutionSelector.Builder()
          .setAspectRatioStrategy(aspectStrategy)
          .setResolutionStrategy(
            ResolutionStrategy(
              targetSize,
              ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER
            )
          )
          .build()

        val imageAnalysis = ImageAnalysis.Builder()
          .setResolutionSelector(analysisSelector)
          .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
          .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
          .build()

        val preview = viewPort?.let {
          val previewSelector = ResolutionSelector.Builder()
            .setAspectRatioStrategy(aspectStrategy)
            .build()
          Preview.Builder()
            .setResolutionSelector(previewSelector)
            .build()
            .apply { setSurfaceProvider(previewView.surfaceProvider) }
        }
        val binding = CameraBinding(provider, imageAnalysis, preview)
        cameraBinding = binding
        imageAnalysis.setAnalyzer(analysisExecutor) { imageProxy ->
          if (cameraBinding === binding) {
            tracker.processImageProxy(imageProxy)
          } else {
            imageProxy.close()
          }
        }

        val camera = if (preview != null) {
          val useCaseGroup = UseCaseGroup.Builder()
            .setViewPort(checkNotNull(viewPort))
            .addUseCase(preview)
            .addUseCase(imageAnalysis)
            .build()
          provider.bindToLifecycle(owner, CameraSelector.DEFAULT_FRONT_CAMERA, useCaseGroup)
        } else {
          provider.bindToLifecycle(owner, CameraSelector.DEFAULT_FRONT_CAMERA, imageAnalysis)
        }
        val cameraState = camera.cameraInfo.cameraState
        // CameraInfo can outlive this binding. Skip its replayed pre-observation value.
        val initialState = cameraState.value
        val observer = Observer<CameraState> { state ->
          if (state === initialState || cameraBinding !== binding || appContext.currentActivity !== owner) {
            return@Observer
          }
          val error = state.error ?: return@Observer
          if (error.type == CameraState.ErrorType.CRITICAL) {
            Log.w(TAG, "Front camera entered a critical state (${error.code})")
            failCamera("camera-bind-failed")
          }
        }
        binding.removeStateObserver = { cameraState.removeObserver(observer) }
        cameraState.observe(owner, observer)
        relayoutChildren()
        post { relayoutChildren() }
      } catch (t: Throwable) {
        Log.e(TAG, "Failed to bind front camera", t)
        failCamera("camera-bind-failed")
      }
    }, ContextCompat.getMainExecutor(context))
  }

  private fun failCamera(code: String) {
    cameraFailed = true
    stopLiveSession()
    onLiveStatusChange(LiveStatusEvent(state = LiveTrackingState.ERROR.wire, code = code))
  }

  private fun unbindCamera() {
    pendingCameraBinding = null
    val binding = cameraBinding ?: return
    cameraBinding = null
    binding.removeStateObserver?.invoke()
    try {
      binding.analysis.clearAnalyzer()
      val useCases = listOfNotNull(binding.analysis, binding.preview).toTypedArray()
      binding.provider.unbind(*useCases)
    } catch (error: RuntimeException) {
      Log.w(TAG, "Failed to unbind front camera", error)
    }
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
    private const val TAG = "IrisFitLive"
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

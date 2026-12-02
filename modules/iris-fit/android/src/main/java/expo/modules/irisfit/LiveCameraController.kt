package expo.modules.irisfit

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.util.Log
import android.util.Size
import androidx.camera.core.CameraSelector
import androidx.camera.core.CameraState
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.UseCaseGroup
import androidx.camera.core.ViewPort
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.Observer
import java.util.concurrent.Executors

// Configuration, binding and observers are owned by the main thread.
internal class LiveCameraController(
  private val context: Context,
  private val previewView: PreviewView,
  private val onStatusChanged: (LiveCameraStatus) -> Unit,
  private val onFrame: (Long, ImageProxy) -> Unit,
  private val onBound: () -> Unit
) {
  private class Binding(
    val provider: ProcessCameraProvider,
    val analysis: ImageAnalysis,
    val preview: Preview?
  ) {
    var removeObserver: (() -> Unit)? = null
  }

  private val session = LiveCameraSession()
  private val analysisExecutor = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "IrisFitCameraAnalysis").apply { isDaemon = true }
  }
  private var owner: LifecycleOwner? = null
  private var requestedMode: LiveRenderMode? = null
  private var retry = 0
  private val lifecycleObserver = LifecycleEventObserver { _, event ->
    when (event) {
      Lifecycle.Event.ON_START, Lifecycle.Event.ON_STOP, Lifecycle.Event.ON_DESTROY -> updateBinding()
      else -> Unit
    }
  }

  @Volatile
  private var binding: Binding? = null

  val status: LiveCameraStatus
    get() = session.status

  fun configure(owner: LifecycleOwner?, mode: LiveRenderMode?, retry: Int) {
    requestedMode = mode
    this.retry = retry
    if (this.owner !== owner) {
      this.owner?.lifecycle?.removeObserver(lifecycleObserver)
      stopBinding()
      this.owner = owner
      owner?.lifecycle?.addObserver(lifecycleObserver)
    }
    updateBinding()
  }

  fun reportFrameValidity(generation: Long, valid: Boolean) {
    if (session.reportFrameValidity(generation, valid)) publish()
  }

  fun close() {
    configure(null, null, retry)
    analysisExecutor.shutdown()
  }

  fun updateBinding() {
    val owner = this.owner
    val mode = requestedMode
    if (owner == null || mode == null || !owner.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) {
      stopBinding()
      return
    }
    if (session.configure(mode, retry)) {
      unbind()
      publish()
    }
    val viewport = previewView.viewPort
    if (previewView.width <= 0 || previewView.height <= 0 ||
      (mode == LiveRenderMode.SMOOTH && viewport == null)) return
    val generation = session.beginBinding() ?: return
    publish()

    if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
      fail(generation, LiveCameraError.PERMISSION_DENIED)
      return
    }

    try {
      LiveFaultInjection.beforeCameraBind(context, mode)
      val future = ProcessCameraProvider.getInstance(context)
      future.addListener({
        if (!session.isBinding(generation)) return@addListener
        val currentViewport = previewView.viewPort
        if (mode == LiveRenderMode.SMOOTH && currentViewport == null) {
          if (session.abandonBinding(generation)) publish()
          return@addListener
        }
        try {
          bind(future.get(), owner, mode, generation, currentViewport)
        } catch (error: Exception) {
          Log.w(TAG, "Front camera binding failed (generation $generation)", error)
          fail(generation, LiveCameraError.BIND_FAILED)
        }
      }, ContextCompat.getMainExecutor(context))
    } catch (error: Exception) {
      Log.w(TAG, "Front camera could not start binding (generation $generation)", error)
      fail(generation, LiveCameraError.BIND_FAILED)
    }
  }

  @SuppressLint("MissingPermission")
  private fun bind(
    provider: ProcessCameraProvider,
    owner: LifecycleOwner,
    mode: LiveRenderMode,
    generation: Long,
    viewport: ViewPort?
  ) {
    val aspectStrategy = AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY
    val targetSize = if (mode == LiveRenderMode.SYNCED) Size(960, 720) else Size(640, 480)
    val analysisSelector = ResolutionSelector.Builder()
      .setAspectRatioStrategy(aspectStrategy)
      .setResolutionStrategy(ResolutionStrategy(targetSize, ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
      .build()
    val analysis = ImageAnalysis.Builder()
      .setResolutionSelector(analysisSelector)
      .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
      .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
      .build()
    val preview = if (mode == LiveRenderMode.SMOOTH) {
      Preview.Builder()
        .setResolutionSelector(ResolutionSelector.Builder().setAspectRatioStrategy(aspectStrategy).build())
        .build()
        .apply { setSurfaceProvider(previewView.surfaceProvider) }
    } else null

    val attempt = Binding(provider, analysis, preview)
    binding = attempt
    analysis.setAnalyzer(analysisExecutor) { frame ->
      if (binding === attempt) onFrame(generation, frame) else frame.close()
    }
    val camera = if (preview != null) {
      val group = UseCaseGroup.Builder().setViewPort(checkNotNull(viewport))
        .addUseCase(preview).addUseCase(analysis).build()
      provider.bindToLifecycle(owner, CameraSelector.DEFAULT_FRONT_CAMERA, group)
    } else {
      provider.bindToLifecycle(owner, CameraSelector.DEFAULT_FRONT_CAMERA, analysis)
    }
    val cameraState = camera.cameraInfo.cameraState
    // CameraInfo can outlive this binding. Ignore its previous replayed value.
    val initial = cameraState.value
    val observer = Observer<CameraState> { state ->
      if (state !== initial && binding === attempt && state.error?.type == CameraState.ErrorType.CRITICAL) {
        Log.w(TAG, "Front camera critical error ${state.error?.code} (generation $generation)")
        fail(generation, LiveCameraError.BIND_FAILED)
      }
    }
    attempt.removeObserver = { cameraState.removeObserver(observer) }
    cameraState.observe(owner, observer)
    if (session.bound(generation)) {
      Log.i(TAG, "Bound front camera mode=${mode.wire} generation=$generation")
      publish()
      onBound()
    }
  }

  private fun stopBinding() {
    if (!session.configure(null, retry)) return
    unbind()
    publish()
  }

  private fun fail(generation: Long, error: LiveCameraError) {
    if (!session.fail(generation, error)) return
    unbind()
    publish()
  }

  private fun unbind() {
    val previous = binding ?: return
    binding = null
    previous.removeObserver?.invoke()
    previous.analysis.clearAnalyzer()
    try {
      previous.provider.unbind(*listOfNotNull(previous.analysis, previous.preview).toTypedArray())
    } catch (error: RuntimeException) {
      Log.w(TAG, "Failed to unbind front camera", error)
    }
  }

  private fun publish() = onStatusChanged(session.status)

  companion object {
    private const val TAG = "IrisFitCamera"
  }
}

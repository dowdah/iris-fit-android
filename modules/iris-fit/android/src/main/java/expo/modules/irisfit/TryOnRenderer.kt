package expo.modules.irisfit

import android.content.Context
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.ColorSpace
import android.graphics.ImageDecoder
import android.graphics.Rect
import android.net.Uri
import android.os.SystemClock
import android.util.Log
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarker
import java.io.File
import java.nio.ByteBuffer
import java.util.UUID
import kotlin.math.roundToInt

internal class TryOnRenderer(private val context: Context) {
  private val previews = PhotoPreviewCache(File(context.cacheDir, "irisfit-try-on"))
  private val textures = LensTextureStore(context.filesDir)
  private var detector: FaceLandmarker? = null
  private var modelBuffer: ByteBuffer? = null
  private var session: Session? = null
  private val issuedResults = mutableMapOf<String, File>()

  @Synchronized
  fun render(photoUri: String, textureUri: String, cacheKey: String): Map<String, Any> {
    val timing = Timings()
    val result = renderPhoto(photoUri, textureUri, cacheKey, timing)
    Log.i("IrisFitTryOn", timing.summary(result.getValue("status").toString()))
    return result
  }

  @Synchronized
  fun releaseResult(resultId: String) {
    val preview = issuedResults.remove(resultId) ?: return
    if (preview !in issuedResults.values) preview.delete()
    val directory = checkNotNull(preview.parentFile)
    if (issuedResults.values.none { it.parentFile == directory }) {
      if (session?.directory == directory) {
        session?.bitmap?.recycle()
        session = null
      }
      previews.release(directory)
    }
  }

  @Synchronized
  fun clear() {
    session?.bitmap?.recycle()
    session = null
    issuedResults.clear()
    previews.clear()
  }

  @Synchronized
  fun close() {
    clear()
    detector?.close()
    detector = null
    modelBuffer = null
  }

  private fun renderPhoto(
    photoUri: String,
    textureUri: String,
    cacheKey: String,
    timing: Timings
  ): Map<String, Any> {
    if (!cacheKeyRegex.matches(cacheKey)) return error("invalid-cache-key")
    val textureFile = textures.resolve(textureUri) ?: return error("invalid-lens-path")
    var errorCode = "unreadable-photo"
    var pendingBitmap: Bitmap? = null
    var pendingDirectory: File? = null
    try {
      val current = session?.takeIf { it.photoUri == photoUri } ?: run {
        // The displayed result may still use the previous PNGs while this photo is processed.
        session?.bitmap?.recycle()
        session = null
        val bitmap = timing.measure("decode") { decode(photoUri) }
        pendingBitmap = bitmap

        errorCode = "model-unavailable"
        val landmarker = detector ?: timing.measure("init") { createDetector() }
        errorCode = "detection-failed"
        val result = timing.measure("detect") {
          // Closing the MediaPipe image recycles its bitmap. Keep the normalized source for rendering.
          val input = checkNotNull(bitmap.copy(Bitmap.Config.ARGB_8888, false))
          BitmapImageBuilder(input).build().use { landmarker.detect(it) }
        }
        val faces = result.faceLandmarks()
        if (faces.isEmpty()) return mapOf("status" to "no-face")
        if (faces.size != 1) return mapOf("status" to "eyes-not-usable")
        val blinked = result.faceBlendshapes().orElse(emptyList()).firstOrNull().orEmpty()
          .any { it.categoryName() in blinkCategories && it.score() >= 0.6f }
        if (blinked) return mapOf("status" to "eyes-not-usable")
        val eyes = LensOverlay.eyes(faces.single(), bitmap)
          ?: return mapOf("status" to "eyes-not-usable")

        val directory = previews.newPhotoDirectory()
        pendingDirectory = directory
        errorCode = "render-failed"
        check(directory.mkdirs())
        Session(photoUri, bitmap, eyes, directory)
      }

      errorCode = "render-failed"
      val original = File(current.directory, "original.png")
      val preview = File(current.directory, "$cacheKey.png")
      timing.measure("compose") {
        if (!original.isFile) writePng(original, current.bitmap)
        if (!preview.isFile) {
          val texture = textures.decode(textureFile)
            ?: throw IllegalStateException("Failed to decode lens texture")
          try {
            val output = checkNotNull(current.bitmap.copy(Bitmap.Config.ARGB_8888, true))
            try {
              val canvas = Canvas(output)
              for (eye in current.eyes) eye.draw(canvas, texture)
              writePng(preview, output)
            } finally {
              output.recycle()
            }
          } finally {
            texture.recycle()
          }
        }
      }
      val resultId = UUID.randomUUID().toString()
      val result = mapOf(
        "status" to "ok",
        "resultId" to resultId,
        "originalUri" to Uri.fromFile(original).toString(),
        "previewUri" to Uri.fromFile(preview).toString(),
        "width" to current.bitmap.width,
        "height" to current.bitmap.height,
        "eyeBounds" to current.eyeBounds.run {
          mapOf("left" to left, "top" to top, "right" to right, "bottom" to bottom)
        }
      )
      session = current
      issuedResults[resultId] = preview
      pendingBitmap = null
      pendingDirectory = null
      return result
    } catch (_: Exception) {
      return error(errorCode)
    } catch (_: UnsatisfiedLinkError) {
      return error("model-unavailable")
    } finally {
      pendingBitmap?.recycle()
      pendingDirectory?.let(previews::release)
    }
  }

  private fun createDetector(): FaceLandmarker {
    val buffer = modelBuffer ?: context.assets.open("irisfit/face_landmarker.task").use { input ->
      val bytes = input.readBytes()
      ByteBuffer.allocateDirect(bytes.size).apply {
        put(bytes)
        rewind()
      }
    }.also { modelBuffer = it }
    val baseOptions = BaseOptions.builder()
      .setModelAssetBuffer(buffer)
      .setDelegate(Delegate.CPU)
      .build()
    val options = FaceLandmarker.FaceLandmarkerOptions.builder()
      .setBaseOptions(baseOptions)
      .setRunningMode(RunningMode.IMAGE)
      .setNumFaces(2)
      .setOutputFaceBlendshapes(true)
      .build()
    return FaceLandmarker.createFromOptions(context, options).also { detector = it }
  }

  private fun decode(photoUri: String): Bitmap {
    val uri = Uri.parse(photoUri)
    val source = when (uri.scheme) {
      "asset" -> {
        check(context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0)
        ImageDecoder.createSource(context.assets, checkNotNull(fixtureAssets[photoUri]))
      }
      "content" -> ImageDecoder.createSource(context.contentResolver, uri)
      "file" -> {
        check(uri.authority.isNullOrEmpty())
        val photo = File(checkNotNull(uri.path)).canonicalFile
        val appDirectories = listOf(context.cacheDir, context.filesDir)
        check(appDirectories.any { photo.path.startsWith(it.canonicalPath + File.separator) })
        ImageDecoder.createSource(photo)
      }
      else -> throw IllegalArgumentException()
    }
    // ImageDecoder applies the encoded orientation before returning the bitmap.
    val bitmap = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
      decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
      decoder.setTargetColorSpace(ColorSpace.get(ColorSpace.Named.SRGB))
      val longestSide = maxOf(info.size.width, info.size.height)
      if (longestSide > 1600) {
        val scale = 1600.0 / longestSide
        decoder.setTargetSize(
          (info.size.width * scale).roundToInt().coerceAtLeast(1),
          (info.size.height * scale).roundToInt().coerceAtLeast(1)
        )
      }
    }
    if (bitmap.config == Bitmap.Config.ARGB_8888) return bitmap
    try {
      return checkNotNull(bitmap.copy(Bitmap.Config.ARGB_8888, false))
    } finally {
      bitmap.recycle()
    }
  }

  private fun writePng(file: File, bitmap: Bitmap) {
    val temporary = File(file.parentFile, "${file.name}.tmp")
    try {
      temporary.outputStream().use { check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)) }
      check(temporary.renameTo(file))
    } finally {
      temporary.delete()
    }
  }

  private fun error(code: String) = mapOf("status" to "error", "code" to code)

  private class Session(val photoUri: String, val bitmap: Bitmap, val eyes: List<LensOverlay>, val directory: File) {
    val eyeBounds = Rect().apply { for (eye in eyes) union(eye.bounds) }
  }

  private class Timings {
    private val startedAt = SystemClock.elapsedRealtime()
    private val elapsed = linkedMapOf<String, Long>()

    fun <T> measure(step: String, operation: () -> T): T {
      val start = SystemClock.elapsedRealtime()
      try {
        return operation()
      } finally {
        elapsed[step] = SystemClock.elapsedRealtime() - start
      }
    }

    fun summary(status: String): String {
      val steps = elapsed.entries.joinToString(" ") { (step, duration) -> "${step}Ms=$duration" }
      return "status=$status totalMs=${SystemClock.elapsedRealtime() - startedAt} $steps"
    }
  }

  companion object {
    private val cacheKeyRegex = Regex("^[a-z0-9_-]{1,64}$")
    private val blinkCategories = setOf("eyeBlinkLeft", "eyeBlinkRight")
    private val fixtureAssets = mapOf(
      "asset:///irisfit/fixtures/sample_face.png" to "irisfit/fixtures/sample_face.png",
      "asset:///irisfit/fixtures/no_face.png" to "irisfit/fixtures/no_face.png"
    )
  }
}

package expo.modules.irisfit

import android.content.Context
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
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
import java.security.MessageDigest
import java.util.UUID
import kotlin.math.roundToInt

internal class TryOnRenderer(private val context: Context) {
  private val cacheRoot = File(context.cacheDir, "irisfit-try-on")
  private val lensesRoot = File(context.filesDir, "irisfit-lenses")
  private var detector: FaceLandmarker? = null
  private var modelBuffer: ByteBuffer? = null
  private var session: Session? = null
  private val issuedResults = mutableMapOf<String, File>()

  init {
    cacheRoot.deleteRecursively()
  }

  fun verifyLensTexture(fileUri: String, expectedSha256: String): Map<String, Any> {
    if (!sha256Regex.matches(expectedSha256)) {
      return mapOf("valid" to false, "code" to "invalid-sha256")
    }
    val file = resolveSafeLensFile(fileUri)
      ?: return mapOf("valid" to false, "code" to "unsafe-path")
    val byteLength = file.length()
    if (byteLength <= 0L || byteLength > MAX_LENS_BYTES) {
      return mapOf("valid" to false, "code" to "invalid-size")
    }

    return try {
      val bytes = file.readBytes()
      if (bytes.size < 26 || !bytes.copyOfRange(0, 8).contentEquals(PNG_SIGNATURE)) {
        return mapOf("valid" to false, "code" to "invalid-png")
      }
      val ihdr = bytes.copyOfRange(12, 16).toString(Charsets.US_ASCII)
      if (ihdr != "IHDR") {
        return mapOf("valid" to false, "code" to "invalid-png")
      }
      val width = readBigEndianInt(bytes, 16)
      val height = readBigEndianInt(bytes, 20)
      val bitDepth = bytes[24].toInt() and 0xFF
      val colorType = bytes[25].toInt() and 0xFF
      if (width !in MIN_LENS_DIM..MAX_LENS_DIM ||
        height !in MIN_LENS_DIM..MAX_LENS_DIM ||
        bitDepth != 8 ||
        colorType != 6
      ) {
        return mapOf("valid" to false, "code" to "invalid-png-format")
      }

      val actualSha256 = MessageDigest.getInstance("SHA-256")
        .digest(bytes)
        .joinToString("") { byte -> "%02x".format(byte) }
      if (actualSha256 != expectedSha256) {
        return mapOf("valid" to false, "code" to "sha256-mismatch")
      }

      val decoded = try {
        ImageDecoder.decodeBitmap(ImageDecoder.createSource(ByteBuffer.wrap(bytes))) { decoder, _, _ ->
          decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
          decoder.setOnPartialImageListener { false }
        }
      } catch (_: Exception) {
        return mapOf("valid" to false, "code" to "invalid-png-decode")
      }
      try {
        if (decoded.width != width || decoded.height != height) {
          return mapOf("valid" to false, "code" to "invalid-png-decode")
        }
      } finally {
        decoded.recycle()
      }

      mapOf(
        "valid" to true,
        "width" to width,
        "height" to height,
        "byteSize" to bytes.size
      )
    } catch (_: Exception) {
      mapOf("valid" to false, "code" to "verify-failed")
    }
  }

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
      directory.deleteRecursively()
    }
  }

  @Synchronized
  fun clear() {
    session?.bitmap?.recycle()
    session = null
    issuedResults.clear()
    cacheRoot.deleteRecursively()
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
    val textureFile = resolveSafeLensFile(textureUri) ?: return error("invalid-lens-path")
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

        val directory = File(cacheRoot, UUID.randomUUID().toString())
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
          val texture = BitmapFactory.decodeFile(textureFile.path)
            ?: throw IllegalStateException("Failed to decode lens texture")
          try {
            if (texture.width !in MIN_LENS_DIM..MAX_LENS_DIM ||
              texture.height !in MIN_LENS_DIM..MAX_LENS_DIM
            ) {
              throw IllegalArgumentException("Invalid lens texture dimensions")
            }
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
      pendingDirectory?.deleteRecursively()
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

  private fun resolveSafeLensFile(fileUri: String): File? {
    val uri = Uri.parse(fileUri)
    if (uri.scheme != "file" || !uri.authority.isNullOrEmpty()) return null
    val rawPath = uri.path ?: return null
    val file = File(rawPath).canonicalFile
    val rootPath = lensesRoot.canonicalPath + File.separator
    if (!file.path.startsWith(rootPath) || !file.isFile) return null
    return file
  }

  private fun readBigEndianInt(bytes: ByteArray, offset: Int): Int {
    return ((bytes[offset].toInt() and 0xFF) shl 24) or
      ((bytes[offset + 1].toInt() and 0xFF) shl 16) or
      ((bytes[offset + 2].toInt() and 0xFF) shl 8) or
      (bytes[offset + 3].toInt() and 0xFF)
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
    private const val MAX_LENS_BYTES = 524288L
    private const val MIN_LENS_DIM = 64
    private const val MAX_LENS_DIM = 1024
    private val PNG_SIGNATURE = byteArrayOf(
      0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A
    )
    private val sha256Regex = Regex("^[0-9a-f]{64}$")
    private val cacheKeyRegex = Regex("^[a-z0-9_-]{1,64}$")
    private val blinkCategories = setOf("eyeBlinkLeft", "eyeBlinkRight")
    private val fixtureAssets = mapOf(
      "asset:///irisfit/fixtures/sample_face.png" to "irisfit/fixtures/sample_face.png",
      "asset:///irisfit/fixtures/no_face.png" to "irisfit/fixtures/no_face.png"
    )
  }
}

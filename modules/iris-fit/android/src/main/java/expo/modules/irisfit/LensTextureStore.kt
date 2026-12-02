package expo.modules.irisfit

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import java.io.File
import java.nio.ByteBuffer
import java.security.MessageDigest

internal class LensTextureStore(filesDir: File) {
  private val lensesRoot = File(filesDir, "irisfit-lenses")

  fun resolve(fileUri: String): File? {
    val uri = Uri.parse(fileUri)
    if (uri.scheme != "file" || !uri.authority.isNullOrEmpty()) return null
    return resolvePath(uri.path ?: return null)
  }

  internal fun resolvePath(path: String): File? {
    val file = File(path).canonicalFile
    val rootPath = lensesRoot.canonicalPath + File.separator
    return file.takeIf { it.path.startsWith(rootPath) && it.isFile }
  }

  fun decode(file: File): Bitmap? {
    val bitmap = BitmapFactory.decodeFile(file.path) ?: return null
    if (bitmap.width in MIN_LENS_DIM..MAX_LENS_DIM && bitmap.height in MIN_LENS_DIM..MAX_LENS_DIM) {
      return bitmap
    }
    bitmap.recycle()
    return null
  }

  fun verify(fileUri: String, expectedSha256: String): Map<String, Any> {
    if (!sha256Regex.matches(expectedSha256)) {
      return mapOf("valid" to false, "code" to "invalid-sha256")
    }
    val file = resolve(fileUri)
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

  private fun readBigEndianInt(bytes: ByteArray, offset: Int): Int {
    return ((bytes[offset].toInt() and 0xFF) shl 24) or
      ((bytes[offset + 1].toInt() and 0xFF) shl 16) or
      ((bytes[offset + 2].toInt() and 0xFF) shl 8) or
      (bytes[offset + 3].toInt() and 0xFF)
  }

  companion object {
    private const val MAX_LENS_BYTES = 524288L
    private const val MIN_LENS_DIM = 64
    private const val MAX_LENS_DIM = 1024
    private val PNG_SIGNATURE = byteArrayOf(
      0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A
    )
    private val sha256Regex = Regex("^[0-9a-f]{64}$")
  }
}

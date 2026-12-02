package expo.modules.irisfit

import android.system.Os
import java.io.File
import java.io.FileOutputStream

internal enum class AppSnapshot(private val fileName: String) {
  CATALOG("irisfit-catalog.json"),
  LIVE_PREFERENCES("irisfit-live-prefs.json");

  @Synchronized
  fun write(directory: File, json: String) {
    val target = File(directory, fileName)
    val temporary = File(directory, "$fileName.tmp")
    try {
      FileOutputStream(temporary).use { output ->
        output.write(json.toByteArray(Charsets.UTF_8))
        output.fd.sync()
      }
      // Both files are in the same directory, so rename replaces the old snapshot atomically.
      Os.rename(temporary.path, target.path)
    } finally {
      temporary.delete()
    }
  }
}

package expo.modules.irisfit

import java.io.File
import java.util.UUID

internal class PhotoPreviewCache(root: File) {
  private val directory = File(root, UUID.randomUUID().toString())

  init {
    scrubPreviousProcess(root)
  }

  fun newPhotoDirectory() = File(directory, UUID.randomUUID().toString())

  fun release(photoDirectory: File) {
    photoDirectory.deleteRecursively()
    // delete() succeeds only when no other result remains in this instance's directory.
    directory.delete()
  }

  fun clear() {
    directory.deleteRecursively()
  }

  private companion object {
    private val scrubbedRoots = mutableSetOf<File>()

    @Synchronized
    fun scrubPreviousProcess(root: File) {
      if (scrubbedRoots.add(root.absoluteFile)) root.deleteRecursively()
    }
  }
}

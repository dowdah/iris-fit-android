package expo.modules.irisfit

import java.io.File
import java.nio.file.Files
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class LensTextureStoreTest {
  @get:Rule
  val directory = TemporaryFolder()

  @Test
  fun resolvesBothLegacyAndDigestFilenamesWithoutTouchingPhotoCache() {
    val filesDir = directory.newFolder("files")
    val cacheDir = directory.newFolder("cache", "irisfit-try-on")
    val photo = File(cacheDir, "original.png").apply { writeText("photo session data") }
    val lensDir = File(filesDir, "irisfit-lenses").apply { mkdir() }
    val store = LensTextureStore(filesDir)
    for (name in listOf("gray-a1b2c3d4.png", "${"a".repeat(64)}.png.tmp")) {
      val lens = File(lensDir, name).apply { writeText("texture") }
      assertEquals(lens.canonicalFile, store.resolvePath(lens.path))
    }
    assertTrue(photo.isFile)
    assertEquals("photo session data", photo.readText())
  }

  @Test
  fun rejectsSiblingsDirectoriesMissingFilesAndSymlinkEscapes() {
    val filesDir = directory.newFolder("files")
    val lensDir = File(filesDir, "irisfit-lenses").apply { mkdir() }
    val otherDir = File(filesDir, "irisfit-lenses-old").apply { mkdir() }
    val otherFile = File(otherDir, "outside.png").apply { writeText("outside") }
    val link = File(lensDir, "link.png")
    Files.createSymbolicLink(link.toPath(), otherFile.toPath())
    val store = LensTextureStore(filesDir)

    assertNull(store.resolvePath(lensDir.path))
    assertNull(store.resolvePath(File(lensDir, "missing").path))
    assertNull(store.resolvePath(otherFile.path))
    assertNull(store.resolvePath(link.path))
  }
}

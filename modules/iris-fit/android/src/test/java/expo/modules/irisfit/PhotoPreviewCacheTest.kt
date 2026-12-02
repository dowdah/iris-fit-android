package expo.modules.irisfit

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class PhotoPreviewCacheTest {
  @get:Rule
  val directory = TemporaryFolder()

  @Test
  fun eachRendererClearsItsOwnResultsEvenWhenTheNewRendererStartsBeforeTheOldOneCloses() {
    val root = directory.newFolder("irisfit-try-on")
    val stale = File(root, "abandoned").apply { writeText("previous process") }
    val first = PhotoPreviewCache(root)
    assertFalse(stale.exists())
    val oldPhoto = first.newPhotoDirectory().apply { mkdirs() }
    val second = PhotoPreviewCache(root)
    val freshPhoto = second.newPhotoDirectory().apply { mkdirs() }
    assertTrue(oldPhoto.isDirectory)
    first.clear()
    assertFalse(oldPhoto.exists())
    assertTrue(freshPhoto.isDirectory)
    second.release(freshPhoto)
    assertFalse(freshPhoto.exists())
  }
}

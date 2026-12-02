package expo.modules.irisfit

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveCameraSessionTest {
  @Test
  fun failureStaysVisibleUntilTheCameraIsExplicitlyRetried() {
    for (mode in LiveRenderMode.entries) {
      val camera = LiveCameraSession()
      camera.configure(mode, retry = 0)
      val failed = requireNotNull(camera.beginBinding())
      assertTrue(camera.fail(failed, LiveCameraError.BIND_FAILED))

      // A delegate-only prop update reapplies the same camera configuration.
      repeat(2) {
        assertFalse(camera.configure(mode, retry = 0))
        assertNull(camera.beginBinding())
        assertEquals(LiveCameraState.FAILED, camera.status.state)
        assertEquals(LiveCameraError.BIND_FAILED, camera.status.error)
      }

      assertTrue(camera.configure(mode, retry = 1))
      val retried = requireNotNull(camera.beginBinding())
      assertNotEquals(failed, retried)
      assertNull(camera.beginBinding())
      assertTrue(camera.bound(retried))
      assertNull(camera.status.error)
      assertFalse(camera.fail(failed, LiveCameraError.BIND_FAILED))
    }
  }

  @Test
  fun modeChangeRestartsBindingAndIgnoresOldCallbacks() {
    val camera = LiveCameraSession()
    camera.configure(LiveRenderMode.SYNCED, retry = 0)
    val synced = requireNotNull(camera.beginBinding())
    assertTrue(camera.fail(synced, LiveCameraError.BIND_FAILED))
    camera.configure(LiveRenderMode.SMOOTH, retry = 0)
    val smooth = requireNotNull(camera.beginBinding())
    assertFalse(camera.bound(synced))
    assertFalse(camera.abandonBinding(synced))
    assertTrue(camera.bound(smooth))
    assertFalse(camera.reportFrameValidity(synced, false))
    assertEquals(LiveCameraState.BOUND, camera.status.state)
  }

  @Test
  fun suspendingWhileBindingDiscardsThePendingResult() {
    val camera = LiveCameraSession()
    camera.configure(LiveRenderMode.SYNCED, retry = 0)
    val suspended = requireNotNull(camera.beginBinding())
    camera.configure(null, retry = 0)
    assertNull(camera.beginBinding())
    assertFalse(camera.bound(suspended))
    camera.configure(LiveRenderMode.SYNCED, retry = 0)
    val resumed = requireNotNull(camera.beginBinding())
    assertNotEquals(suspended, resumed)
    assertFalse(camera.fail(suspended, LiveCameraError.BIND_FAILED))
    assertTrue(camera.bound(resumed))
  }

  @Test
  fun validInputRecoversAFrameErrorWithoutRebinding() {
    val camera = LiveCameraSession()
    camera.configure(LiveRenderMode.SMOOTH, retry = 0)
    val generation = requireNotNull(camera.beginBinding())
    assertTrue(camera.abandonBinding(generation))
    val laidOut = requireNotNull(camera.beginBinding())
    assertFalse(camera.bound(generation))
    assertTrue(camera.bound(laidOut))
    assertTrue(camera.reportFrameValidity(laidOut, false))
    assertTrue(camera.status.hasBinding)
    assertEquals(LiveCameraError.INVALID_FRAME, camera.status.error)
    assertFalse(camera.reportFrameValidity(laidOut, false))
    assertTrue(camera.reportFrameValidity(laidOut, true))
    assertEquals(laidOut, camera.status.generation)
    assertEquals(LiveCameraState.BOUND, camera.status.state)
    assertNull(camera.status.error)
  }
}

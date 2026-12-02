package expo.modules.irisfit

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveInferenceSessionTest {
  private data class Detector(val delegate: LiveDelegate, val generation: Long)

  private class Harness {
    val attempts = mutableListOf<LiveDelegate>()
    val closed = mutableListOf<Detector>()
    val statuses = mutableListOf<LiveInferenceStatus>()
    val failures = mutableListOf<Pair<LiveDelegate, LiveInferenceError>>()
    val unavailable = mutableSetOf<LiveDelegate>()
    val session = LiveInferenceSession(
      createDetector = { delegate, generation ->
        attempts += delegate
        check(delegate !in unavailable) { "Injected initialization failure" }
        Detector(delegate, generation)
      },
      closeDetector = { closed += it },
      onStatusChanged = { statuses += it },
      onFailure = { delegate, reason, _ -> failures += delegate to reason }
    )
  }

  @Test
  fun cpuInitializationFailureIsTerminalUntilRestarted() {
    for (preferred in LiveDelegate.entries) {
      val harness = Harness()
      harness.unavailable += LiveDelegate.entries
      harness.session.start(preferred)
      val expectedAttempts = if (preferred == LiveDelegate.GPU) LiveDelegate.entries else listOf(LiveDelegate.CPU)

      repeat(5) { assertNull(harness.session.detector) }
      assertEquals(expectedAttempts, harness.attempts)
      assertEquals(
        listOf(LiveInferenceState.STARTING, LiveInferenceState.FAILED),
        harness.statuses.map { it.state }
      )
      assertEquals(LiveInferenceError.MODEL_UNAVAILABLE, harness.session.status.error)

      harness.unavailable.clear()
      harness.session.start(preferred)
      assertEquals(expectedAttempts + preferred, harness.attempts)
      assertEquals(LiveInferenceState.READY, harness.session.status.state)
      assertEquals(preferred, harness.session.status.delegate)
    }
  }

  @Test
  fun gpuInitializationFailureFallsBackOnceAndReportsTheActualDelegate() {
    val harness = Harness()
    harness.unavailable += LiveDelegate.GPU
    harness.session.start(LiveDelegate.GPU)
    assertEquals(LiveDelegate.entries, harness.attempts)
    assertEquals(LiveInferenceState.READY, harness.session.status.state)
    assertEquals(LiveDelegate.CPU, harness.session.status.delegate)
    assertEquals(listOf(LiveDelegate.GPU to LiveInferenceError.MODEL_UNAVAILABLE), harness.failures)
  }

  @Test
  fun gpuRuntimeFailureFallsBackAndCpuRuntimeFailureStaysFailed() {
    val harness = Harness()
    harness.session.start(LiveDelegate.GPU)
    val gpu = requireNotNull(harness.session.detector)
    harness.session.detectionFailed(IllegalStateException("GPU runtime failure"))
    val cpu = requireNotNull(harness.session.detector)
    assertEquals(LiveDelegate.CPU, cpu.delegate)
    assertEquals(listOf(gpu), harness.closed)
    assertFalse(harness.session.isCurrent(gpu.generation))
    assertTrue(harness.session.isCurrent(cpu.generation))

    harness.session.detectionFailed(IllegalStateException("CPU runtime failure"))
    repeat(5) { assertNull(harness.session.detector) }
    assertEquals(LiveDelegate.entries, harness.attempts)
    assertEquals(listOf(gpu, cpu), harness.closed)
    assertEquals(LiveInferenceError.DETECTION_FAILED, harness.session.status.error)
    assertFalse(harness.session.isCurrent(cpu.generation))
  }

  @Test
  fun suspendAndRapidRestartRetireEveryPreviousDetector() {
    val harness = Harness()
    harness.session.start(LiveDelegate.GPU)
    val beforeStop = requireNotNull(harness.session.detector)
    harness.session.stop()
    assertEquals(LiveInferenceState.IDLE, harness.session.status.state)
    assertFalse(harness.session.isCurrent(beforeStop.generation))
    harness.session.start(LiveDelegate.CPU)
    val resumed = requireNotNull(harness.session.detector)
    harness.session.start(LiveDelegate.GPU)
    assertNotNull(harness.session.detector)
    assertFalse(harness.session.isCurrent(resumed.generation))
    assertEquals(listOf(beforeStop, resumed), harness.closed)
  }
}

package expo.modules.irisfit

import kotlin.math.PI
import kotlin.math.abs

internal data class NormalizedPoint(val x: Float, val y: Float)

internal data class NormalizedEyePose(
  val outline: List<NormalizedPoint>,
  val center: NormalizedPoint,
  val horizontal: NormalizedPoint,
  val vertical: NormalizedPoint
)

internal object FillCenterMapper {
  fun scale(frameW: Float, frameH: Float, viewW: Float, viewH: Float): Float {
    if (frameW <= 0f || frameH <= 0f || viewW <= 0f || viewH <= 0f) return 0f
    return maxOf(viewW / frameW, viewH / frameH)
  }

  fun mapPoint(
    nx: Float,
    ny: Float,
    frameW: Float,
    frameH: Float,
    viewW: Float,
    viewH: Float
  ): NormalizedPoint {
    val s = scale(frameW, frameH, viewW, viewH)
    if (s <= 0f) return NormalizedPoint(0f, 0f)
    val offsetX = (viewW - frameW * s) / 2f
    val offsetY = (viewH - frameH * s) / 2f
    return NormalizedPoint(nx * frameW * s + offsetX, ny * frameH * s + offsetY)
  }

  fun mapVector(
    dx: Float,
    dy: Float,
    frameW: Float,
    frameH: Float,
    viewW: Float,
    viewH: Float
  ): NormalizedPoint {
    val s = scale(frameW, frameH, viewW, viewH)
    if (s <= 0f) return NormalizedPoint(0f, 0f)
    return NormalizedPoint(dx * frameW * s, dy * frameH * s)
  }

  fun rawToUprightMirrored(rx: Float, ry: Float, rotationDegrees: Int): NormalizedPoint {
    return when (((rotationDegrees % 360) + 360) % 360) {
      90 -> NormalizedPoint(ry, rx)
      180 -> NormalizedPoint(rx, 1f - ry)
      270 -> NormalizedPoint(1f - ry, 1f - rx)
      else -> NormalizedPoint(1f - rx, ry)
    }
  }
}

internal class OneEuroFilter1D(
  private val minCutoff: Float = DEFAULT_MIN_CUTOFF,
  private val beta: Float = DEFAULT_BETA,
  private val dCutoff: Float = DEFAULT_D_CUTOFF
) {
  private var initialized = false
  private var lastTimeSec = 0.0
  private var prevValue = 0f
  private var prevDerivative = 0f

  fun reset() {
    initialized = false
    lastTimeSec = 0.0
    prevValue = 0f
    prevDerivative = 0f
  }

  fun filter(value: Float, timestampSec: Double): Float {
    if (!value.isFinite()) return if (initialized) prevValue else 0f
    if (!initialized) {
      initialized = true
      lastTimeSec = timestampSec
      prevValue = value
      prevDerivative = 0f
      return value
    }

    val dt = (timestampSec - lastTimeSec).toFloat()
    if (!dt.isFinite() || dt <= 0f) {
      return value
    }
    if (dt > MAX_GAP_SEC) {
      lastTimeSec = timestampSec
      prevValue = value
      prevDerivative = 0f
      return value
    }

    val rawDerivative = (value - prevValue) / dt
    val dAlpha = alpha(dCutoff, dt)
    val smoothedDerivative = prevDerivative + dAlpha * (rawDerivative - prevDerivative)

    val cutoff = minCutoff + beta * abs(smoothedDerivative)
    val vAlpha = alpha(cutoff, dt)
    val smoothedValue = prevValue + vAlpha * (value - prevValue)

    lastTimeSec = timestampSec
    prevValue = smoothedValue
    prevDerivative = smoothedDerivative
    return smoothedValue
  }

  private fun alpha(cutoff: Float, dt: Float): Float {
    if (cutoff <= 0f) return 1f
    val tau = 1f / (2f * PI.toFloat() * cutoff)
    return 1f / (1f + tau / dt)
  }

  companion object {
    const val DEFAULT_MIN_CUTOFF = 3.0f
    const val DEFAULT_BETA = 20.0f
    const val SYNCED_MIN_CUTOFF = 4.0f
    const val SYNCED_BETA = 35.0f
    const val DEFAULT_D_CUTOFF = 1.0f
    const val MAX_GAP_SEC = 0.25f
  }
}

internal class OneEuroPoint2D(
  minCutoff: Float = OneEuroFilter1D.DEFAULT_MIN_CUTOFF,
  beta: Float = OneEuroFilter1D.DEFAULT_BETA,
  dCutoff: Float = OneEuroFilter1D.DEFAULT_D_CUTOFF
) {
  private val filterX = OneEuroFilter1D(minCutoff, beta, dCutoff)
  private val filterY = OneEuroFilter1D(minCutoff, beta, dCutoff)

  fun reset() {
    filterX.reset()
    filterY.reset()
  }

  fun filter(point: NormalizedPoint, timestampSec: Double): NormalizedPoint {
    return NormalizedPoint(
      filterX.filter(point.x, timestampSec),
      filterY.filter(point.y, timestampSec)
    )
  }
}

internal class SingleEyeSmoother(
  outlineCount: Int,
  minCutoff: Float = OneEuroFilter1D.DEFAULT_MIN_CUTOFF,
  beta: Float = OneEuroFilter1D.DEFAULT_BETA,
  dCutoff: Float = OneEuroFilter1D.DEFAULT_D_CUTOFF
) {
  private val outlineFilters = List(outlineCount) { OneEuroPoint2D(minCutoff, beta, dCutoff) }
  private val centerFilter = OneEuroPoint2D(minCutoff, beta, dCutoff)
  private val horizontalFilter = OneEuroPoint2D(minCutoff, beta, dCutoff)
  private val verticalFilter = OneEuroPoint2D(minCutoff, beta, dCutoff)

  fun reset() {
    for (pointFilter in outlineFilters) pointFilter.reset()
    centerFilter.reset()
    horizontalFilter.reset()
    verticalFilter.reset()
  }

  fun smooth(pose: NormalizedEyePose, timestampSec: Double): NormalizedEyePose {
    if (pose.outline.size != outlineFilters.size) {
      reset()
      return pose
    }
    return NormalizedEyePose(
      outline = pose.outline.mapIndexed { index, pt -> outlineFilters[index].filter(pt, timestampSec) },
      center = centerFilter.filter(pose.center, timestampSec),
      horizontal = horizontalFilter.filter(pose.horizontal, timestampSec),
      vertical = verticalFilter.filter(pose.vertical, timestampSec)
    )
  }
}

internal class EyePoseSmoother(
  private val outlineCount: Int = 16,
  minCutoff: Float = OneEuroFilter1D.DEFAULT_MIN_CUTOFF,
  beta: Float = OneEuroFilter1D.DEFAULT_BETA,
  dCutoff: Float = OneEuroFilter1D.DEFAULT_D_CUTOFF
) {
  private var rightSmoother = SingleEyeSmoother(outlineCount, minCutoff, beta, dCutoff)
  private var leftSmoother = SingleEyeSmoother(outlineCount, minCutoff, beta, dCutoff)

  fun configure(
    minCutoff: Float,
    beta: Float,
    dCutoff: Float = OneEuroFilter1D.DEFAULT_D_CUTOFF
  ) {
    rightSmoother = SingleEyeSmoother(outlineCount, minCutoff, beta, dCutoff)
    leftSmoother = SingleEyeSmoother(outlineCount, minCutoff, beta, dCutoff)
  }

  fun resetAll() {
    rightSmoother.reset()
    leftSmoother.reset()
  }

  fun resetRight() {
    rightSmoother.reset()
  }

  fun resetLeft() {
    leftSmoother.reset()
  }

  fun smoothRight(pose: NormalizedEyePose?, timestampSec: Double): NormalizedEyePose? {
    if (pose == null) {
      rightSmoother.reset()
      return null
    }
    return rightSmoother.smooth(pose, timestampSec)
  }

  fun smoothLeft(pose: NormalizedEyePose?, timestampSec: Double): NormalizedEyePose? {
    if (pose == null) {
      leftSmoother.reset()
      return null
    }
    return leftSmoother.smooth(pose, timestampSec)
  }
}

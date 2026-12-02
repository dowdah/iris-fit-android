package expo.modules.irisfit

import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PointF
import android.graphics.Rect
import android.graphics.Region
import android.graphics.Shader
import com.google.mediapipe.tasks.components.containers.NormalizedLandmark
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.roundToInt

internal class LensOverlay private constructor(
  private val eyelid: Path,
  private val center: PointF,
  private val horizontal: PointF,
  private val vertical: PointF,
  val bounds: Rect
) {
  fun draw(canvas: Canvas, texture: Bitmap) {
    val halfWidth = texture.width / 2f
    val halfHeight = texture.height / 2f
    val transform = Matrix().apply {
      setPolyToPoly(
        floatArrayOf(halfWidth, halfHeight, texture.width.toFloat(), halfHeight, halfWidth, 0f), 0,
        floatArrayOf(
          center.x, center.y,
          center.x + horizontal.x, center.y + horizontal.y,
          center.x + vertical.x, center.y + vertical.y
        ), 0,
        3
      )
    }
    val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
      shader = BitmapShader(texture, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
        setLocalMatrix(transform)
      }
    }
    canvas.drawPath(eyelid, paint)
  }

  companion object {
    internal val rightEyelid = intArrayOf(33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7)
    internal val leftEyelid = intArrayOf(263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249)
    internal const val RIGHT_IRIS_CENTER = 468
    internal const val LEFT_IRIS_CENTER = 473

    fun eyes(landmarks: List<NormalizedLandmark>, bitmap: Bitmap): List<LensOverlay>? {
      if (landmarks.size < 478) return null
      val right = eye(landmarks, bitmap, rightEyelid, RIGHT_IRIS_CENTER) ?: return null
      val left = eye(landmarks, bitmap, leftEyelid, LEFT_IRIS_CENTER) ?: return null
      return listOf(right, left)
    }

    internal fun validateEyeGeometry(
      outline: List<PointF>,
      center: PointF,
      horizontal: PointF,
      vertical: PointF
    ): Boolean {
      if (outline.size < 12) return false
      val radiusX = hypot(horizontal.x, horizontal.y)
      val radiusY = hypot(vertical.x, vertical.y)
      if (!radiusX.isFinite() || !radiusY.isFinite() || radiusX < 2f || radiusY < 2f) return false
      val eyeWidth = hypot(outline[0].x - outline[8].x, outline[0].y - outline[8].y)
      val eyeOpening = abs((outline[11].x - outline[4].x) * vertical.x +
        (outline[11].y - outline[4].y) * vertical.y) / radiusY
      if (radiusX * 2 > eyeWidth * 0.85f ||
        eyeOpening < radiusY * 0.9f ||
        abs(horizontal.x * vertical.y - horizontal.y * vertical.x) < radiusX * radiusY * 0.35f
      ) return false
      return true
    }

    internal fun buildOverlay(
      outline: List<PointF>,
      center: PointF,
      horizontal: PointF,
      vertical: PointF,
      clipWidth: Int,
      clipHeight: Int
    ): LensOverlay? {
      if (clipWidth <= 0 || clipHeight <= 0) return null
      if (!validateEyeGeometry(outline, center, horizontal, vertical)) return null
      val eyelid = Path().apply {
        moveTo(outline.first().x, outline.first().y)
        for (point in outline.drop(1)) lineTo(point.x, point.y)
        close()
      }
      val eyeRegion = Region().apply { setPath(eyelid, Region(0, 0, clipWidth, clipHeight)) }
      if (!eyeRegion.contains(center.x.roundToInt(), center.y.roundToInt())) return null
      return LensOverlay(eyelid, center, horizontal, vertical, eyeRegion.bounds)
    }

    private fun eye(
      landmarks: List<NormalizedLandmark>,
      bitmap: Bitmap,
      eyelidIndices: IntArray,
      irisCenter: Int
    ): LensOverlay? {
      val width = bitmap.width
      val height = bitmap.height
      fun pixel(index: Int) = landmarks[index].let { PointF(it.x() * width, it.y() * height) }
      val outline = eyelidIndices.map(::pixel)
      val iris = (irisCenter..irisCenter + 4).map(::pixel)
      if ((outline + iris).any { it.x !in 0f..<width.toFloat() || it.y !in 0f..<height.toFloat() }) return null

      val center = iris[0]
      val horizontal = PointF((iris[1].x - iris[3].x) / 2, (iris[1].y - iris[3].y) / 2)
      val vertical = PointF((iris[2].x - iris[4].x) / 2, (iris[2].y - iris[4].y) / 2)
      val overlay = buildOverlay(outline, center, horizontal, vertical, width, height) ?: return null
      // Reject flat covers over the iris even when the model returns plausible geometry.
      val colors = (-2..2).flatMap { row ->
        (-2..2).map { column ->
          val x = (center.x + (column * horizontal.x + row * vertical.x) / 3).roundToInt().coerceIn(0, width - 1)
          val y = (center.y + (column * horizontal.y + row * vertical.y) / 3).roundToInt().coerceIn(0, height - 1)
          val pixel = bitmap.getPixel(x, y)
          maxOf(Color.red(pixel), Color.green(pixel), Color.blue(pixel))
        }
      }
      if (colors.max() - colors.min() < 12) return null
      return overlay
    }
  }
}

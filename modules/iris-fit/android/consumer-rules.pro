# MediaPipe Tasks Vision (com.google.mediapipe:tasks-vision:1.2.2) does not
# ship consumer ProGuard rules. Keep JNI-invoked framework classes and the
# fields/methods that protobuf-javalite resolves reflectively.
-keep class com.google.mediapipe.framework.** { *; }
-dontwarn com.google.mediapipe.proto.CalculatorProfileProto$CalculatorProfile
-dontwarn com.google.mediapipe.proto.GraphTemplateProto$CalculatorGraphTemplate
-keepnames class * extends com.google.protobuf.GeneratedMessageLite
-keepclassmembers class * extends com.google.protobuf.GeneratedMessageLite {
  <fields>;
  public static *** getDefaultInstance();
  public static *** parser();
}

# Google Flogger (pulled in by MediaPipe) resolves callers by walking the stack
# and matching FluentLogger's frame; R8 inlining StackBasedCallerFinder into
# FluentLogger.forEnclosingClass() collapses stack depth and fails Graph.<clinit>().
-keep class com.google.common.flogger.FluentLogger { *; }
-keep class com.google.common.flogger.backend.Platform { *; }
-keep class com.google.common.flogger.backend.Platform$LogCallerFinder { *; }
-keep class com.google.common.flogger.backend.system.DefaultPlatform { *; }
-keep class com.google.common.flogger.backend.system.StackBasedCallerFinder { *; }
-keep class com.google.common.flogger.util.CallerFinder { *; }

# Keep the live view props and the camera/inference/tracking event Record fields used by Expo.
-keep class expo.modules.irisfit.IrisFitLiveTryOnView { *; }
-keep class expo.modules.irisfit.LiveStatusEvent { *; }

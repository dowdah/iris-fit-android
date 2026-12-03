import { useEffect, useRef, useState } from 'react';
import type { PermissionResponse } from 'expo-camera';
import { AppState, StyleSheet, Text, View } from 'react-native';

import IrisFitLiveView from '../../modules/iris-fit/src/IrisFitLiveView';
import type { LiveTryOnStatusEvent } from '../../modules/iris-fit/src/IrisFitModule';
import type { LensTextureState } from '../catalog/lensTextureState';
import { COLORS, SPRINGS } from '../theme/tokens';
import type { LiveDelegatePreference, LiveRenderMode } from '../tryOnMode';
import type { Product } from '../types/catalog';
import { Pressable } from './pressable';

const TOUCH_TARGET = 48;
const STAGE_PRESS = { scale: 0.96, opacity: 0.84, useSpring: true, ...SPRINGS.snappy };

type LiveTryOnStageProps = {
  active: boolean;
  product: Product;
  lensState: LensTextureState | undefined;
  maxHeight: number;
  renderMode: LiveRenderMode;
  onRenderModeChange: (mode: LiveRenderMode) => void;
  delegatePreference: LiveDelegatePreference;
  onDelegatePreferenceChange: (delegate: LiveDelegatePreference) => void;
  cameraPermission: PermissionResponse | null;
  onRequestCameraPermission: () => Promise<PermissionResponse | null>;
  onRefreshCameraPermission: () => Promise<PermissionResponse | null>;
  onRetryLensTexture: (lensId: string) => void;
  onSwitchToPhoto: () => void;
  onTracked: (productId: string, mode: 'live') => void;
};

function statusMessage(status: LiveTryOnStatusEvent | null): string | null {
  if (!status || status.cameraState === 'idle' || status.cameraState === 'binding') {
    return '正在开启前摄...';
  }
  if (status.cameraState === 'failed') {
    return status.cameraError === 'camera-permission-denied'
      ? '无法访问前摄，请检查相机权限'
      : '前摄启动失败，可重试或切回照片试戴';
  }
  if (status.cameraState === 'frame-error') return '暂时无法读取前摄画面，可重试';
  if (status.inferenceState === 'failed') {
    return status.inferenceError === 'detection-failed'
      ? '实时识别中断，可重试或切回照片试戴'
      : '实时识别初始化失败，可重试或切回照片试戴';
  }
  if (status.inferenceState !== 'ready') return '正在准备实时识别...';
  switch (status.trackingState) {
    case 'no-face':
      return '未检测到人脸，请正对前摄';
    case 'multi-face':
      return '检测到多张人脸，请保持单人入镜';
    case 'idle':
    case 'tracking':
    case 'blink':
      return null;
  }
}

export default function LiveTryOnStage({
  active,
  product,
  lensState,
  maxHeight,
  renderMode,
  onRenderModeChange,
  delegatePreference,
  onDelegatePreferenceChange,
  cameraPermission,
  onRequestCameraPermission,
  onRefreshCameraPermission,
  onRetryLensTexture,
  onSwitchToPhoto,
  onTracked,
}: LiveTryOnStageProps) {
  const [appActive, setAppActive] = useState(false);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [liveStatus, setLiveStatus] = useState<LiveTryOnStatusEvent | null>(null);
  const [cameraRetry, setCameraRetry] = useState(0);
  const [inferenceRetry, setInferenceRetry] = useState(0);
  const [permissionWork, setPermissionWork] = useState<'request' | 'refresh' | null>(null);
  const [permissionRequestFailed, setPermissionRequestFailed] = useState(false);
  const permissionBusyRef = useRef(false);
  const autoPromptedRef = useRef(false);
  const recordedProduct = useRef<string | null>(null);

  useEffect(() => {
    function updateAppState(foreground: boolean) {
      // A system permission prompt can also trigger a foreground transition.
      // Let its result update the hook before starting a separate permission read.
      if (foreground && !permissionBusyRef.current) {
        permissionBusyRef.current = true;
        setPermissionWork('refresh');
        void onRefreshCameraPermission().catch(() => {
          // Keep the last known permission status if Android cannot refresh it.
        }).finally(() => {
          permissionBusyRef.current = false;
          setPermissionWork(null);
        });
      }
      setAppActive(foreground);
    }

    const subscription = AppState.addEventListener('change', (state) => updateAppState(state === 'active'));
    updateAppState(AppState.currentState === 'active');
    return () => subscription.remove();
  }, [onRefreshCameraPermission]);

  useEffect(() => {
    if (!active) {
      autoPromptedRef.current = false;
      return;
    }
    if (
      appActive &&
      permissionWork === null &&
      cameraPermission &&
      !cameraPermission.granted &&
      cameraPermission.canAskAgain &&
      !autoPromptedRef.current
    ) {
      void handlePermissionRequest();
    }
  }, [active, appActive, cameraPermission?.granted, cameraPermission?.canAskAgain, permissionWork]);

  async function handlePermissionRequest() {
    if (permissionBusyRef.current) return;
    permissionBusyRef.current = true;
    autoPromptedRef.current = true;
    setPermissionRequestFailed(false);
    setPermissionWork('request');
    try {
      await onRequestCameraPermission();
    } catch {
      setPermissionRequestFailed(true);
    } finally {
      permissionBusyRef.current = false;
      setPermissionWork(null);
    }
  }

  const permissionGranted = !!cameraPermission?.granted;
  const nativeActive = active && appActive && permissionGranted && permissionWork !== 'refresh';
  const textureReady = lensState?.status === 'ready' && !!lensState.uri;
  const canRetryLens = lensState?.status === 'idle' || lensState?.status === 'error';
  const status = nativeActive ? liveStatus : null;
  const cameraError = status?.cameraState === 'failed' || status?.cameraState === 'frame-error';
  const inferenceError = status?.inferenceState === 'failed';
  const trackingBanner = statusMessage(status);
  const showingLens = textureReady && !compareOriginal && status?.cameraState === 'bound'
    && status.inferenceState === 'ready' && status.trackingState === 'tracking';

  useEffect(() => {
    if (!showingLens || recordedProduct.current === product.id) return;
    recordedProduct.current = product.id;
    onTracked(product.id, 'live');
  }, [onTracked, product.id, showingLens]);

  useEffect(() => {
    if (!nativeActive) setLiveStatus(null);
  }, [nativeActive]);

  if (!permissionGranted) {
    const permanentlyDenied = cameraPermission !== null && !cameraPermission.canAskAgain;
    const permissionDetail = permanentlyDenied
      ? '相机权限已被系统关闭，请在系统设置中允许访问相机，或切回照片试戴。'
      : permissionRequestFailed
        ? '无法请求相机权限，请重试或切回照片试戴。'
        : '需要相机权限才能实时叠加镜片，画面仅在本机处理。';
    return (
      <View style={styles.promptStage}>
        <View style={styles.eyeGuide} importantForAccessibility="no-hide-descendants">
          <View style={styles.guideEye}><View style={styles.guideIris} /></View>
          <View style={styles.guideEye}>
            <View style={[styles.guideIris, { backgroundColor: product.swatchHex }]} />
          </View>
        </View>
        <Text accessibilityRole="header" style={styles.promptTitle}>
          开启前摄实时预览
        </Text>
        <Text accessibilityLiveRegion="polite" style={styles.promptDetail}>
          {permissionDetail}
        </Text>
        <View style={styles.actionRow}>
          {!permanentlyDenied && (
            <Pressable
              accessibilityRole="button"
              disabled={permissionWork !== null}
              feedback={{ haptic: true, hapticType: 'light' }}
              pressAnimation={STAGE_PRESS}
              onPress={() => void handlePermissionRequest()}
              style={[styles.primaryButton, permissionWork !== null && styles.buttonDisabled]}
            >
              <Text style={styles.primaryButtonText}>
                {permissionWork === 'request' ? '正在请求权限...' : '开启相机权限'}
              </Text>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            feedback={{ haptic: true, hapticType: 'light' }}
            pressAnimation={STAGE_PRESS}
            onPress={onSwitchToPhoto}
            style={styles.secondaryButton}
          >
            <Text style={styles.secondaryButtonText}>切回照片试戴</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const modeTag = renderMode === 'synced' ? '贴合' : '流畅';
  const delegateTag = status?.actualDelegate ? status.actualDelegate.toUpperCase() : '--';
  const msTag = status?.inferenceMs != null ? `${status.inferenceMs} ms` : '-- ms';
  const fpsTag = status?.fps != null ? `${status.fps} Hz` : '-- Hz';

  return (
    <View>
      <View style={styles.previewHeader}>
        <View style={styles.previewHeading}>
          <View
            style={[styles.lensAccent, { backgroundColor: product.swatchHex }]}
            importantForAccessibility="no"
          />
          <Text accessibilityRole="header" style={styles.previewTitle}>
            {compareOriginal ? '原眼对比中' : '实时预览'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={compareOriginal ? '恢复镜片效果' : '隐藏镜片以对比原眼'}
          accessibilityState={{ checked: compareOriginal }}
          feedback={{ haptic: true, hapticType: 'selection' }}
          pressAnimation={STAGE_PRESS}
          onPress={() => setCompareOriginal((current) => !current)}
          style={[styles.compareToggle, compareOriginal && styles.compareToggleActive]}
        >
          <Text style={[styles.compareToggleText, compareOriginal && styles.compareToggleTextActive]}>
            {compareOriginal ? '恢复镜片' : '对比原眼'}
          </Text>
        </Pressable>
      </View>

      <View style={[styles.cameraFrame, { height: maxHeight }]}>
        <IrisFitLiveView
          style={StyleSheet.absoluteFill}
          active={nativeActive}
          textureUri={textureReady ? lensState?.uri ?? undefined : undefined}
          textureCacheKey={textureReady ? lensState?.cacheKey : undefined}
          showLens={!compareOriginal}
          debugStatsEnabled={__DEV__}
          delegateMode={delegatePreference}
          renderMode={renderMode}
          cameraRetry={cameraRetry}
          inferenceRetry={inferenceRetry}
          onLiveStatusChange={(event) => {
            if (nativeActive) setLiveStatus(event.nativeEvent);
          }}
        />

        {__DEV__ && (
          <View style={styles.devBadge} pointerEvents="none">
            <Text style={styles.devBadgeText}>
              {`${modeTag} · ${delegateTag} · ${msTag} · ${fpsTag} · ${status?.trackingState ?? 'idle'}`}
            </Text>
          </View>
        )}

        {cameraError || inferenceError ? (
          <View style={styles.errorOverlay}>
            <Text accessibilityLiveRegion="polite" style={styles.errorText}>
              {trackingBanner}
            </Text>
            <View style={styles.actionRow}>
              <Pressable
                accessibilityRole="button"
                pressAnimation={STAGE_PRESS}
                onPress={() => {
                  if (cameraError) setCameraRetry((attempt) => attempt + 1);
                  else setInferenceRetry((attempt) => attempt + 1);
                }}
                style={styles.primaryButton}
              >
                <Text style={styles.primaryButtonText}>重试</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                pressAnimation={STAGE_PRESS}
                onPress={onSwitchToPhoto}
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryButtonText}>改用照片试戴</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={styles.overlayBottom} pointerEvents="box-none">
            {trackingBanner && (
              <View style={styles.statusPill} pointerEvents="none">
                <Text accessibilityLiveRegion="polite" style={styles.statusPillText}>
                  {trackingBanner}
                </Text>
              </View>
            )}
            {compareOriginal && !trackingBanner && (
              <View style={styles.statusPill} pointerEvents="none">
                <Text style={styles.statusPillText}>已隐藏镜片 · 当前为原眼</Text>
              </View>
            )}
            {lensState?.status === 'downloading' && (
              <View style={styles.statusPill} pointerEvents="none">
                <Text style={styles.statusPillText}>正在准备镜片纹理...</Text>
              </View>
            )}
            {canRetryLens && (
              <View style={styles.lensRetryCard}>
                <Text style={styles.statusPillText}>试戴效果尚未就绪</Text>
                <Pressable
                  accessibilityRole="button"
                  pressAnimation={STAGE_PRESS}
                  onPress={() => onRetryLensTexture(product.lensId)}
                  style={styles.lensRetryButton}
                >
                  <Text style={styles.lensRetryButtonText}>重试下载</Text>
                </Pressable>
              </View>
            )}
          </View>
        )}
      </View>

      <View style={styles.renderModeBar} accessibilityRole="tablist">
        <Pressable
          accessibilityRole="tab"
          accessibilityLabel="贴合优先，逐帧同步叠加镜片"
          accessibilityState={{ selected: renderMode === 'synced' }}
          feedback={{ haptic: true, hapticType: 'selection' }}
          pressAnimation={STAGE_PRESS}
          onPress={() => onRenderModeChange('synced')}
          style={[styles.renderModeTab, renderMode === 'synced' && styles.renderModeTabActive]}
        >
          <Text style={[styles.renderModeText, renderMode === 'synced' && styles.renderModeTextActive]}>
            贴合优先
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="tab"
          accessibilityLabel="流畅优先，满帧前摄画面"
          accessibilityState={{ selected: renderMode === 'smooth' }}
          feedback={{ haptic: true, hapticType: 'selection' }}
          pressAnimation={STAGE_PRESS}
          onPress={() => onRenderModeChange('smooth')}
          style={[styles.renderModeTab, renderMode === 'smooth' && styles.renderModeTabActive]}
        >
          <Text style={[styles.renderModeText, renderMode === 'smooth' && styles.renderModeTextActive]}>
            流畅优先
          </Text>
        </Pressable>
      </View>

      <View style={[styles.renderModeBar, styles.delegateBar]} accessibilityRole="tablist">
        <Pressable
          accessibilityRole="tab"
          accessibilityLabel="GPU推理"
          accessibilityState={{ selected: delegatePreference === 'gpu' }}
          feedback={{ haptic: true, hapticType: 'selection' }}
          pressAnimation={STAGE_PRESS}
          onPress={() => onDelegatePreferenceChange('gpu')}
          style={[styles.renderModeTab, delegatePreference === 'gpu' && styles.renderModeTabActive]}
        >
          <Text style={[styles.renderModeText, delegatePreference === 'gpu' && styles.renderModeTextActive]}>
            GPU推理
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="tab"
          accessibilityLabel="CPU推理"
          accessibilityState={{ selected: delegatePreference === 'cpu' }}
          feedback={{ haptic: true, hapticType: 'selection' }}
          pressAnimation={STAGE_PRESS}
          onPress={() => onDelegatePreferenceChange('cpu')}
          style={[styles.renderModeTab, delegatePreference === 'cpu' && styles.renderModeTabActive]}
        >
          <Text style={[styles.renderModeText, delegatePreference === 'cpu' && styles.renderModeTextActive]}>
            CPU推理
          </Text>
        </Pressable>
      </View>

      <Text style={styles.hint}>
        {delegatePreference === 'gpu' && status?.actualDelegate === 'cpu'
          ? 'GPU 推理不可用，已切换到 CPU'
          : renderMode === 'synced'
            ? '贴合优先 · 逐帧同步叠加镜片，快速转头零漂移'
            : '流畅优先 · 满帧前摄画面，画面仅在本机处理'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  promptStage: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingVertical: 24,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  eyeGuide: { flexDirection: 'row', gap: 10, marginBottom: 4 },
  guideEye: {
    width: 34,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guideIris: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.gold },
  promptTitle: { color: COLORS.onStage, fontSize: 22, fontWeight: '800', textAlign: 'center' },
  promptDetail: { color: COLORS.onStageMuted, fontSize: 14, lineHeight: 22, textAlign: 'center' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  primaryButton: {
    minHeight: TOUCH_TARGET,
    minWidth: 112,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.gold,
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryButtonText: { color: COLORS.stage, fontSize: 14, fontWeight: '800', textAlign: 'center' },
  secondaryButton: {
    minHeight: TOUCH_TARGET,
    minWidth: 112,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.onStageMuted,
    justifyContent: 'center',
    alignItems: 'center',
  },
  secondaryButtonText: { color: COLORS.onStage, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  buttonDisabled: { opacity: 0.5 },
  previewHeader: {
    minHeight: 56,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  previewHeading: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  lensAccent: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: COLORS.gold,
  },
  previewTitle: { flex: 1, color: COLORS.onStage, fontSize: 20, fontWeight: '800' },
  compareToggle: {
    minHeight: TOUCH_TARGET,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.lineOnStage,
    backgroundColor: COLORS.stageRaised,
    justifyContent: 'center',
    alignItems: 'center',
  },
  compareToggleActive: {
    backgroundColor: COLORS.gold,
    borderColor: COLORS.gold,
  },
  compareToggleText: { color: COLORS.gold, fontSize: 13, fontWeight: '700' },
  compareToggleTextActive: { color: COLORS.stage },
  cameraFrame: {
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: COLORS.stageRaised,
    position: 'relative',
  },
  devBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    maxWidth: '94%',
    backgroundColor: '#171615CC',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  devBadgeText: {
    color: COLORS.gold,
    fontSize: 11,
    fontWeight: '700',
  },
  overlayBottom: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    alignItems: 'center',
    gap: 6,
  },
  statusPill: {
    backgroundColor: '#171615CC',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.lineOnStage,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  statusPillText: {
    color: COLORS.onStage,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  lensRetryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#171615E6',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.lineOnStage,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  lensRetryButton: {
    minHeight: TOUCH_TARGET,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: COLORS.gold,
    justifyContent: 'center',
    alignItems: 'center',
  },
  lensRetryButtonText: {
    color: COLORS.stage,
    fontSize: 13,
    fontWeight: '800',
  },
  errorOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#171615E6',
    padding: 20,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 14,
  },
  errorText: {
    color: COLORS.onStage,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 22,
  },
  renderModeBar: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
    padding: 4,
    borderRadius: 12,
    backgroundColor: COLORS.stageRaised,
    borderWidth: 1,
    borderColor: COLORS.lineOnStage,
  },
  renderModeTab: {
    flex: 1,
    minHeight: TOUCH_TARGET,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  renderModeTabActive: {
    backgroundColor: COLORS.gold,
  },
  renderModeText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.onStageMuted,
  },
  renderModeTextActive: {
    color: COLORS.stage,
    fontWeight: '800',
  },
  delegateBar: {
    marginTop: 8,
  },
  hint: {
    color: COLORS.onStageMuted,
    fontSize: 12,
    textAlign: 'center',
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
});

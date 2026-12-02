import { useEffect, useRef, useState } from 'react';
import { useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import {
  ActivityIndicator,
  BackHandler,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSharedValue } from 'react-native-reanimated';

import IrisFit, { type TryOnPhoto, type TryOnResult } from '../../modules/iris-fit/src/IrisFitModule';
import { useCatalog } from '../catalog/CatalogContext';
import type { CartAddResult } from '../cart/CartContext';
import AddToCartButton from '../components/AddToCartButton';
import FrontCamera from '../components/FrontCamera';
import LensPreview from '../components/LensPreview';
import LiveTryOnStage from '../components/LiveTryOnStage';
import { NumberFlow } from '../components/number-flow';
import PhotoCompare from '../components/PhotoCompare';
import { Pressable } from '../components/pressable';
import { useAppReducedMotion } from '../theme/motion';
import { COLORS, SPRINGS } from '../theme/tokens';
import { getEyeDetailCrop } from '../tryOnGeometry';
import { discardCachedPhoto } from '../tryOnInput';
import type { LiveDelegatePreference, LiveRenderMode, TryOnMode } from '../tryOnMode';
import {
  clearPendingTryOnContext,
  savePendingTryOnContext,
  type PendingTryOnContext,
} from '../tryOnRecovery';
import type { Product } from '../types/catalog';

const TOUCH_TARGET = 48;
const STAGE_PADDING = 8;
const STAGE_PRESS = { scale: 0.96, opacity: 0.84, useSpring: true, ...SPRINGS.snappy };

const FIXTURES = [
  { label: '试戴样张', uri: 'asset:///irisfit/fixtures/sample_face.png' },
  { label: '无脸对照', uri: 'asset:///irisfit/fixtures/no_face.png' },
] as const;

type TryOnScreenProps = {
  product: Product;
  source: PendingTryOnContext['source'];
  returnPath: NonNullable<PendingTryOnContext['returnPath']>;
  initialMode: TryOnMode;
  onModeChange: (mode: TryOnMode) => void;
  liveRenderMode: LiveRenderMode;
  onLiveRenderModeChange: (mode: LiveRenderMode) => void;
  liveDelegate: LiveDelegatePreference;
  onLiveDelegateChange: (delegate: LiveDelegatePreference) => void;
  recoveredPhotoUri?: string;
  recoveryNotice?: string;
  onBack: () => void;
  onCameraOpenChange: (open: boolean) => void;
  onOpenProductDetail: (productId: string) => void;
  onAddToCart: (product: Product) => CartAddResult;
};

function failureMessage(result: Exclude<TryOnResult, { status: 'ok' }>) {
  switch (result.status) {
    case 'no-face':
      return '未检测到人脸，请换一张单人照片。';
    case 'eyes-not-usable':
      return '无法可靠定位双眼，请换一张双眼清晰的单人照片。';
    case 'error':
      if (result.code === 'unreadable-photo') return '无法读取照片，请重新选图。';
      if (result.code === 'lens-not-ready') return '云端镜片纹理尚未下载完成，请点击重试或稍候。';
      return __DEV__ ? `试戴处理失败，请重试。 (${result.code})` : '试戴处理失败，请重试。';
  }
}

// The native module shares one preview cache across screen instances.
let photoWork: Promise<unknown> = Promise.resolve();

function queuePhotoWork<T>(work: () => Promise<T>): Promise<T> {
  const next = photoWork.then(work);
  photoWork = next.catch(() => {});
  return next;
}

type PhotoRequest = { uri: string; lensKey: string | null; resetView: boolean; replacementFailure?: string };
type Preview = { request: PhotoRequest; photo: TryOnPhoto; startedAt: number };

async function releaseResult(resultId: string) {
  try {
    await IrisFit.releaseTryOnResult(resultId);
  } catch {
    // Finishing the native session also clears abandoned results.
  }
}

function releaseSession(uris: ReadonlySet<string | undefined>) {
  void queuePhotoWork(async () => {
    try {
      await IrisFit.clearTryOnSession();
    } catch {
      // Android may already have torn down the native module.
    } finally {
      for (const uri of uris) discardCachedPhoto(uri ?? null);
    }
  });
}

export default function TryOnScreen({
  product,
  source,
  returnPath,
  initialMode,
  onModeChange,
  liveRenderMode,
  onLiveRenderModeChange,
  liveDelegate,
  onLiveDelegateChange,
  recoveredPhotoUri,
  recoveryNotice,
  onBack,
  onCameraOpenChange,
  onOpenProductDetail,
  onAddToCart,
}: TryOnScreenProps) {
  const [mode, setMode] = useState<TryOnMode>(initialMode);
  const [committedPreview, setPreview] = useState<Preview | null>(null);
  const [candidate, setCandidate] = useState<Preview | null>(null);
  const [showFullPhoto, setShowFullPhoto] = useState(false);
  const [showPhotoSources, setShowPhotoSources] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(recoveryNotice ?? null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [inputBusy, setInputBusy] = useState(false);
  const dividerRatio = useSharedValue(0.5);
  const reducedMotion = useAppReducedMotion();
  const { height: windowHeight } = useWindowDimensions();
  const [cameraPermission, requestCameraPermission, refreshCameraPermission] = useCameraPermissions();
  const { lensStates, retryLensTexture } = useCatalog();
  const lensState = lensStates[product.lensId];
  const canRetryLens = lensState?.status === 'idle' || lensState?.status === 'error';
  const lensKey = lensState?.status === 'ready' ? lensState.cacheKey : null;
  const preview = committedPreview?.request.lensKey === lensState?.cacheKey ? committedPreview : null;
  const lensStateRef = useRef(lensState);
  lensStateRef.current = lensState;

  const request = useRef<PhotoRequest | null>(null);
  const committed = useRef<Preview | null>(null);
  const staged = useRef<Preview | null>(null);
  const mounted = useRef(false);
  const choosingInput = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      onCameraOpenChange(false);
      clearSession();
    };
  }, [onCameraOpenChange]);

  useEffect(() => {
    onCameraOpenChange(cameraOpen);
  }, [cameraOpen, onCameraOpenChange]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (cameraOpen) setCameraOpen(false);
      else onBack();
      return true;
    });
    return () => subscription.remove();
  }, [cameraOpen, onBack]);

  function switchMode(nextMode: TryOnMode) {
    if (nextMode === 'live' && choosingInput.current) return;
    setMode(nextMode);
    onModeChange(nextMode);
  }

  useEffect(() => {
    if (recoveredPhotoUri) {
      setMode('photo');
      onModeChange('photo');
      choosePhoto(recoveredPhotoUri);
    }
  }, [recoveredPhotoUri]);

  useEffect(() => {
    const latest = request.current ?? committed.current?.request;
    if (latest && latest.lensKey !== lensKey) {
      void render(latest.uri, request.current?.resetView ?? false, request.current?.replacementFailure);
    }
  }, [lensKey]);

  function clearSession() {
    const pendingUri = request.current?.uri;
    const currentUri = committed.current?.request.uri;
    request.current = null;
    committed.current = null;
    staged.current = null;
    if (pendingUri || currentUri) releaseSession(new Set([pendingUri, currentUri]));
  }

  function endTryOn() {
    clearSession();
    setPreview(null);
    setCandidate(null);
    setShowFullPhoto(false);
    dividerRatio.value = 0.5;
    setLoading(false);
    setShowPhotoSources(false);
    setNotice(null);
  }

  function retireInput(uri: string | undefined) {
    if (!uri) return;
    void queuePhotoWork(async () => {
      if (request.current?.uri !== uri && committed.current?.request.uri !== uri) {
        discardCachedPhoto(uri);
      }
    });
  }

  function failRequest(failed: PhotoRequest, message: string) {
    request.current = null;
    retireInput(failed.uri);
    const previous = committed.current?.request;
    const activeLens = lensStateRef.current;
    // A catalog refresh can invalidate the saved canvas while the replacement is pending.
    if (previous && previous.uri !== failed.uri && previous.lensKey !== failed.lensKey
      && activeLens?.status === 'ready' && activeLens.cacheKey === failed.lensKey) {
      void render(previous.uri, false, message);
      return;
    }
    setLoading(false);
    setNotice(message);
  }

  async function render(uri: string, resetView: boolean, replacementFailure?: string) {
    const activeLens = lensStateRef.current;
    const previous = request.current;
    const priorCandidate = staged.current;
    const nextRequest: PhotoRequest = {
      uri, lensKey: activeLens?.status === 'ready' ? activeLens.cacheKey : null, resetView, replacementFailure,
    };
    request.current = nextRequest;
    staged.current = null;
    setCandidate(null);
    if (priorCandidate) void queuePhotoWork(() => releaseResult(priorCandidate.photo.resultId));
    retireInput(previous?.uri);
    setNotice(null);
    if (!activeLens || activeLens.status !== 'ready' || !activeLens.uri) {
      setLoading(false);
      setNotice(failureMessage({ status: 'error', code: 'lens-not-ready' }));
      return;
    }

    const { uri: textureUri, cacheKey } = activeLens;
    const startedAt = performance.now();
    setLoading(true);
    await queuePhotoWork(async () => {
      if (request.current !== nextRequest) return;
      let next: TryOnResult;
      try {
        next = await IrisFit.renderTryOn(uri, textureUri, cacheKey);
      } catch {
        next = { status: 'error', code: 'module-unavailable' };
      }
      if (request.current !== nextRequest) {
        if (next.status === 'ok') await releaseResult(next.resultId);
        return;
      }
      if (next.status !== 'ok') {
        failRequest(nextRequest, failureMessage(next));
        return;
      }
      const nextPreview = { request: nextRequest, photo: next, startedAt };
      staged.current = nextPreview;
      setCandidate(nextPreview);
    });
  }

  function choosePhoto(uri: string) {
    if (!mounted.current) {
      discardCachedPhoto(uri);
      return;
    }
    setShowPhotoSources(false);
    void render(uri, true);
  }

  async function chooseFromGallery() {
    if (choosingInput.current) return;
    choosingInput.current = true;
    setInputBusy(true);
    savePendingTryOnContext({ productId: product.id, source, returnPath });
    try {
      const picked = IrisFit.pickTryOnPhoto
        ? await IrisFit.pickTryOnPhoto()
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            allowsEditing: false,
            quality: 1,
          });
      if (!picked.canceled) {
        const uri = picked.assets?.[0]?.uri;
        if (uri) choosePhoto(uri);
      }
    } catch {
      if (mounted.current) setNotice('无法打开相册，请重试。');
    } finally {
      choosingInput.current = false;
      if (mounted.current) {
        clearPendingTryOnContext();
        setInputBusy(false);
      }
    }
  }

  async function openCamera() {
    if (choosingInput.current) return;
    choosingInput.current = true;
    setInputBusy(true);
    try {
      const permission = cameraPermission?.granted
        ? cameraPermission
        : await requestCameraPermission();
      if (!mounted.current) return;
      if (permission.granted) {
        setCameraOpen(true);
      } else {
        setNotice('相机权限未开启，可从相册选图或在系统设置中允许拍照。');
      }
    } catch {
      if (mounted.current) setNotice('无法打开相机，请重试。');
    } finally {
      choosingInput.current = false;
      if (mounted.current) setInputBusy(false);
    }
  }

  function onImagesSettled(resultId: string, loaded: boolean) {
    const next = staged.current;
    if (!next || next.photo.resultId !== resultId || request.current !== next.request) return;
    const activeLens = lensStateRef.current;
    if (activeLens?.status !== 'ready' || activeLens.cacheKey !== next.request.lensKey) return;
    staged.current = null;
    setCandidate(null);
    if (!loaded) {
      void queuePhotoWork(() => releaseResult(resultId));
      failRequest(next.request, '无法载入试戴预览，请重新选图。');
      return;
    }
    const previous = committed.current;
    committed.current = next;
    request.current = null;
    if (next.request.resetView) {
      dividerRatio.value = 0.5;
      setShowFullPhoto(false);
    }
    setPreview(next);
    setLoading(false);
    setNotice(next.request.replacementFailure ?? null);
    if (previous) void queuePhotoWork(() => releaseResult(previous.photo.resultId));
    retireInput(previous?.request.uri);
    if (__DEV__) {
      console.info(`IrisFitTryOn status=ok firstImageMs=${Math.round(performance.now() - next.startedAt)}`);
    }
  }

  if (cameraOpen) {
    return (
      <View style={styles.cameraContainer}>
        <FrontCamera
          onCancel={() => setCameraOpen(false)}
          onPhoto={(uri) => {
            setCameraOpen(false);
            choosePhoto(uri);
          }}
          onFailure={() => {
            setCameraOpen(false);
            setNotice('拍照失败，请重试。');
          }}
        />
      </View>
    );
  }

  const generating = loading;
  const preparing = lensState?.status === 'downloading';
  const problem = notice;
  const photoSources = (
    <View style={styles.sourceRow}>
      <Pressable
        accessibilityRole="button"
        disabled={inputBusy}
        feedback={{ haptic: true, hapticType: 'light' }}
        pressAnimation={STAGE_PRESS}
        onPress={() => void chooseFromGallery()}
        style={[styles.sourceButton, styles.galleryButton, inputBusy && styles.buttonDisabled]}
      >
        <Text style={styles.galleryText}>从相册选图</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        disabled={inputBusy}
        feedback={{ haptic: true, hapticType: 'light' }}
        pressAnimation={STAGE_PRESS}
        onPress={() => void openCamera()}
        style={[styles.sourceButton, styles.cameraButton, inputBusy && styles.buttonDisabled]}
      >
        <Text style={styles.cameraText}>前摄拍照</Text>
      </Pressable>
    </View>
  );

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={source === 'cart' ? '返回购物车' : '返回商品详情'}
          onPress={onBack}
          style={styles.backButton}
        >
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>试戴预览</Text>
        <View style={styles.headerSpacer} />
      </View>

      <View style={styles.modeBar} accessibilityRole="tablist">
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: mode === 'photo' }}
          feedback={{ haptic: true, hapticType: 'selection' }}
          pressAnimation={STAGE_PRESS}
          onPress={() => switchMode('photo')}
          style={[styles.modeTab, mode === 'photo' && styles.modeTabActive]}
        >
          <Text style={[styles.modeTabText, mode === 'photo' && styles.modeTabTextActive]}>
            照片试戴
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: mode === 'live', disabled: inputBusy }}
          disabled={inputBusy}
          feedback={{ haptic: true, hapticType: 'selection' }}
          pressAnimation={STAGE_PRESS}
          onPress={() => switchMode('live')}
          style={[styles.modeTab, mode === 'live' && styles.modeTabActive, inputBusy && styles.buttonDisabled]}
        >
          <Text style={[styles.modeTabText, mode === 'live' && styles.modeTabTextActive]}>
            实时预览
          </Text>
        </Pressable>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.stage}>
          {mode === 'live' ? (
            <LiveTryOnStage
              active={mode === 'live' && !cameraOpen}
              product={product}
              lensState={lensState}
              maxHeight={Math.max(190, Math.min(windowHeight * 0.36, 380))}
              renderMode={liveRenderMode}
              onRenderModeChange={onLiveRenderModeChange}
              delegatePreference={liveDelegate}
              onDelegatePreferenceChange={onLiveDelegateChange}
              cameraPermission={cameraPermission}
              onRequestCameraPermission={requestCameraPermission}
              onRefreshCameraPermission={refreshCameraPermission}
              onRetryLensTexture={(lensId) => void retryLensTexture(lensId)}
              onSwitchToPhoto={() => switchMode('photo')}
            />
          ) : (
            <>
              {[preview, candidate].map((layer) => {
                if (!layer) return null;
                const pending = layer === candidate;
                const eyeCrop = getEyeDetailCrop(layer.photo);
                const activeCrop = showFullPhoto && !(pending && layer.request.resetView) ? null : eyeCrop;
                return (
                  <View
                    key={layer.photo.resultId}
                    style={pending ? styles.previewPending : undefined}
                    pointerEvents={pending ? 'none' : 'auto'}
                    importantForAccessibility={pending ? 'no-hide-descendants' : 'auto'}
                  >
                    <View style={styles.previewHeader}>
                      <View style={styles.previewHeading}>
                        <View
                          style={[styles.lensAccent, { backgroundColor: product.swatchHex }]}
                          importantForAccessibility="no"
                        />
                        <Text accessibilityRole="header" style={styles.previewTitle}>
                          {activeCrop ? '双眼细节' : '全图对比'}
                        </Text>
                      </View>
                      {eyeCrop && (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => setShowFullPhoto((current) => !current)}
                          pressAnimation={STAGE_PRESS}
                          feedback={{ haptic: true, hapticType: 'selection' }}
                          style={styles.viewButton}
                        >
                          <Text style={styles.viewButtonText}>{activeCrop ? '查看全图' : '查看双眼细节'}</Text>
                        </Pressable>
                      )}
                    </View>
                    <PhotoCompare
                      photo={layer.photo}
                      crop={activeCrop}
                      maxHeight={Math.max(160, Math.min(windowHeight * 0.46, 480))}
                      split={dividerRatio}
                      animateReveal={pending}
                      active={!pending}
                      onImagesSettled={onImagesSettled}
                    />
                    <Text style={styles.compareHint}>点按或拖动，对比原图和试戴效果</Text>
                  </View>
                );
              })}
              {!preview && (
                <View style={styles.promptStage}>
                  <View style={styles.eyeGuide} importantForAccessibility="no-hide-descendants">
                    <View style={styles.guideEye}><View style={styles.guideIris} /></View>
                    <View style={styles.guideEye}>
                      <View style={[styles.guideIris, { backgroundColor: product.swatchHex }]} />
                    </View>
                  </View>
                  {generating || preparing ? (
                    <>
                      <Text accessibilityLiveRegion="polite" style={styles.promptTitle}>
                        {generating ? '正在生成试戴效果' : '正在准备试戴效果'}
                      </Text>
                      <Text style={styles.promptDetail}>照片只在本机处理。</Text>
                      {generating && !reducedMotion && (
                        <ActivityIndicator color={COLORS.darkAccent} size="small" />
                      )}
                      {!generating && photoSources}
                    </>
                  ) : (
                    <>
                      <Text accessibilityRole="header" style={styles.promptTitle}>选一张清晰正脸照</Text>
                      <Text accessibilityLiveRegion="polite" style={styles.promptDetail}>
                        {problem ?? (canRetryLens ? '试戴效果尚未就绪，请先重试下载。' : '只拍一人，露出双眼。照片只在本机处理。')}
                      </Text>
                      {canRetryLens && (
                        <Pressable
                          accessibilityRole="button"
                          feedback={{ haptic: true, hapticType: 'light' }}
                          pressAnimation={STAGE_PRESS}
                          onPress={() => void retryLensTexture(product.lensId)}
                          style={[styles.sourceButton, styles.galleryButton]}
                        >
                          <Text style={styles.galleryText}>重试下载试戴效果</Text>
                        </Pressable>
                      )}
                      {photoSources}
                    </>
                  )}
                </View>
              )}
            </>
          )}
        </View>

        {mode === 'photo' && preview && (problem || generating) && (
          <View style={styles.previewNotice}>
            <Text accessibilityLiveRegion="polite" style={styles.previewNoticeText}>
              {generating ? '正在生成新试戴效果，当前照片仍可对比。' : problem}
            </Text>
            {!generating && canRetryLens && (
              <Pressable
                accessibilityRole="button"
                onPress={() => void retryLensTexture(product.lensId)}
                pressAnimation={STAGE_PRESS}
                style={styles.utilityButton}
              >
                <Text style={styles.changeButtonText}>重试下载试戴效果</Text>
              </Pressable>
            )}
          </View>
        )}
        {mode === 'photo' && preview && !generating && (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showPhotoSources }}
              onPress={() => setShowPhotoSources((open) => !open)}
              pressAnimation={STAGE_PRESS}
              style={[styles.changeButton, showPhotoSources && styles.changeButtonOpen]}
            >
              <Text style={styles.changeButtonText}>
                {showPhotoSources ? '收起换图选项' : problem ? '重新选图' : '换照片'}
              </Text>
              <View style={[styles.changeChevron, showPhotoSources && styles.changeChevronOpen]} />
            </Pressable>
            {showPhotoSources && <View style={styles.changeSources}>{photoSources}</View>}
          </>
        )}

        {mode === 'photo' && (__DEV__ || generating || preview || problem) && (
          <View style={styles.utilityRow}>
            {__DEV__ && FIXTURES.map(({ label, uri }) => (
              <Pressable
                key={uri}
                accessibilityRole="button"
                disabled={inputBusy}
                onPress={() => choosePhoto(uri)}
                style={[styles.utilityButton, inputBusy && styles.buttonDisabled]}
              >
                <Text style={styles.fixtureText}>{label}</Text>
              </Pressable>
            ))}
            {(generating || preview || problem) && (
              <Pressable accessibilityRole="button" onPress={endTryOn} style={styles.utilityButton}>
                <Text style={styles.endButtonText}>结束试戴</Text>
              </Pressable>
            )}
          </View>
        )}
      </ScrollView>

      <View style={styles.productBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`查看 ${product.name} 详情`}
          pressAnimation={{ scale: 0.98, useSpring: true }}
          onPress={() => onOpenProductDetail(product.id)}
          style={styles.productInfo}
        >
          <LensPreview
            textureUri={lensState?.uri ?? null}
            swatchHex={product.swatchHex}
            ringHex={product.ringHex}
            size={46}
            surface="light"
          />
          <View style={styles.productText}>
            <Text style={styles.productName} numberOfLines={1}>
              {product.name}
            </Text>
            <View style={styles.productMetaRow}>
              <Text style={styles.productSpec}>{product.packSpec}</Text>
              <Text style={styles.productDot}>·</Text>
              <NumberFlow
                value={product.priceCents / 100}
                prefix="¥"
                decimals={2}
                fontSize={14}
                fontWeight="800"
                color={COLORS.lightAccentWarm}
              />
            </View>
          </View>
        </Pressable>

        <AddToCartButton
          product={product}
          onAddToCart={onAddToCart}
          primary
          style={styles.addCartButton}
        />
      </View>

      <Text style={styles.disclaimer}>
        试戴仅预览外观，不判断实际佩戴是否合适；照片与前摄画面仅在本机处理。
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  cameraContainer: {
    flex: 1,
    padding: 16,
    backgroundColor: COLORS.lightCardBg,
  },
  container: {
    flex: 1,
    paddingHorizontal: 12,
    paddingBottom: 8,
    backgroundColor: COLORS.lightBg,
  },
  headerRow: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backButton: {
    minWidth: 64,
    minHeight: TOUCH_TARGET,
    paddingHorizontal: 4,
    justifyContent: 'center',
  },
  backText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.lightAccent,
  },
  headerSpacer: { width: 64 },
  title: {
    flex: 1,
    textAlign: 'center',
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.lightTextPrimary,
  },
  modeBar: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
    padding: 4,
    borderRadius: 12,
    backgroundColor: COLORS.lightSurfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.lightCardBorder,
  },
  modeTab: {
    flex: 1,
    minHeight: TOUCH_TARGET,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  modeTabActive: {
    backgroundColor: COLORS.darkStageBg,
  },
  modeTabText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.lightTextSecondary,
  },
  modeTabTextActive: {
    color: COLORS.darkAccent,
    fontWeight: '800',
  },
  scroll: { flex: 1 },
  content: { gap: 8, paddingBottom: 8 },
  stage: {
    minHeight: 296,
    borderRadius: 16,
    backgroundColor: COLORS.darkStageBg,
    paddingHorizontal: STAGE_PADDING,
  },
  previewPending: {
    ...StyleSheet.absoluteFill, left: STAGE_PADDING, right: STAGE_PADDING, opacity: 0,
  },
  previewNotice: {
    borderRadius: 10, backgroundColor: COLORS.lightAccentSoft,
    paddingHorizontal: 12, paddingVertical: 8,
  },
  previewNoticeText: { color: COLORS.lightTextPrimary, fontSize: 14, lineHeight: 21 },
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
    width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: COLORS.darkAccent,
  },
  previewTitle: { flex: 1, color: COLORS.darkTextPrimary, fontSize: 20, fontWeight: '800' },
  viewButton: {
    minHeight: TOUCH_TARGET,
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 1,
  },
  viewButtonText: { color: COLORS.darkAccent, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  compareHint: {
    color: COLORS.darkTextSecondary, fontSize: 12, textAlign: 'center',
    paddingHorizontal: 8, paddingBottom: 12,
  },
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
    width: 34, height: 22, borderRadius: 11, borderWidth: 1,
    borderColor: COLORS.darkAccent, alignItems: 'center', justifyContent: 'center',
  },
  guideIris: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.darkAccent },
  promptTitle: { color: COLORS.darkTextPrimary, fontSize: 23, fontWeight: '800', textAlign: 'center' },
  promptDetail: { color: COLORS.darkTextSecondary, fontSize: 14, lineHeight: 22, textAlign: 'center' },
  sourceRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  sourceButton: {
    minHeight: TOUCH_TARGET,
    minWidth: 104,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  galleryButton: { backgroundColor: COLORS.darkAccent },
  cameraButton: { borderWidth: 1, borderColor: COLORS.darkTextSecondary },
  galleryText: { color: COLORS.darkCtaText, fontSize: 14, fontWeight: '800', textAlign: 'center' },
  cameraText: { color: COLORS.darkTextPrimary, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  buttonDisabled: { opacity: 0.5 },
  changeButton: {
    minHeight: TOUCH_TARGET, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: 10, borderWidth: 1, borderColor: COLORS.lightCardBorder,
  },
  changeButtonOpen: { backgroundColor: COLORS.lightAccentSoft },
  changeButtonText: { color: COLORS.lightTextPrimary, fontSize: 14, fontWeight: '700' },
  changeChevron: {
    width: 7, height: 7, marginTop: -3, borderRightWidth: 1.5, borderBottomWidth: 1.5,
    borderColor: COLORS.lightTextPrimary, transform: [{ rotate: '45deg' }],
  },
  changeChevronOpen: { marginTop: 3, transform: [{ rotate: '225deg' }] },
  changeSources: { padding: 12, backgroundColor: COLORS.darkCardBg, borderRadius: 12 },
  utilityRow: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 8 },
  utilityButton: { minHeight: TOUCH_TARGET, paddingHorizontal: 10, justifyContent: 'center', alignItems: 'center' },
  fixtureText: { color: COLORS.lightTextSecondary, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  endButtonText: { color: COLORS.dangerText, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  productBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderRadius: 14,
    backgroundColor: COLORS.lightCardBg,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: COLORS.lightCardBorder,
  },
  productInfo: {
    flex: 1,
    minHeight: TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  productText: {
    flex: 1,
    gap: 2,
  },
  productName: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.lightTextPrimary,
  },
  productMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
  },
  productSpec: {
    fontSize: 12,
    color: COLORS.lightTextSecondary,
    fontWeight: '600',
  },
  productDot: {
    fontSize: 12,
    color: COLORS.lightTextSecondary,
  },
  addCartButton: {
    minHeight: TOUCH_TARGET,
    borderRadius: 10,
    backgroundColor: COLORS.lightAccent,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  disclaimer: {
    marginTop: 8,
    fontSize: 12,
    color: COLORS.lightTextSecondary,
    textAlign: 'center',
  },
});

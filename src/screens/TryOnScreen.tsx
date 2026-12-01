import { useEffect, useRef, useState } from 'react';
import { useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import {
  ActivityIndicator,
  BackHandler,
  ScrollView,
  StyleSheet,
  Text,
  ToastAndroid,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSharedValue } from 'react-native-reanimated';

import IrisFit, { type TryOnResult } from '../../modules/iris-fit/src/IrisFitModule';
import { useCatalog } from '../catalog/CatalogContext';
import FrontCamera from '../components/FrontCamera';
import LensPreview from '../components/LensPreview';
import { NumberFlow } from '../components/number-flow';
import PhotoCompare from '../components/PhotoCompare';
import { Pressable } from '../components/pressable';
import { useAppReducedMotion } from '../theme/motion';
import { COLORS, SPRINGS } from '../theme/tokens';
import { getEyeDetailCrop } from '../tryOnGeometry';
import { discardCachedPhoto } from '../tryOnInput';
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
  recoveredPhotoUri?: string;
  recoveryNotice?: string;
  onBack: () => void;
  onCameraOpenChange: (open: boolean) => void;
  onOpenProductDetail: (productId: string) => void;
  onAddToCart: (product: Product) => void;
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

function releasePhoto(uri: string) {
  void queuePhotoWork(async () => {
    try {
      await IrisFit.clearTryOnSession();
    } catch {
      // Android may already have torn down the native module.
    } finally {
      discardCachedPhoto(uri);
    }
  });
}

export default function TryOnScreen({
  product,
  source,
  returnPath,
  recoveredPhotoUri,
  recoveryNotice,
  onBack,
  onCameraOpenChange,
  onOpenProductDetail,
  onAddToCart,
}: TryOnScreenProps) {
  const [rendered, setRendered] = useState<{ lensKey: string | null; result: TryOnResult } | null>(null);
  const [showFullPhoto, setShowFullPhoto] = useState(false);
  const [showPhotoSources, setShowPhotoSources] = useState(false);
  const [loading, setLoading] = useState(false);
  const [decodedPreviewUri, setDecodedPreviewUri] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(recoveryNotice ?? null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [inputBusy, setInputBusy] = useState(false);
  const dividerRatio = useSharedValue(0.5);
  const reducedMotion = useAppReducedMotion();
  const { height: windowHeight } = useWindowDimensions();
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const { lensStates, retryLensTexture } = useCatalog();
  const lensState = lensStates[product.lensId];
  const canRetryLens = lensState?.status === 'idle' || lensState?.status === 'error';
  const lensKey = lensState?.status === 'ready' ? lensState.cacheKey : null;
  const result = rendered && rendered.lensKey === lensKey ? rendered.result : null;
  const lensStateRef = useRef(lensState);
  lensStateRef.current = lensState;

  const photoUri = useRef<string | null>(null);
  const requestedLensKey = useRef<string | null>(null);
  const requestId = useRef(0);
  const mounted = useRef(false);
  const choosingInput = useRef(false);
  const imageTiming = useRef<{ uri: string; startedAt: number } | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      requestId.current += 1;
      onCameraOpenChange(false);
      if (photoUri.current) releasePhoto(photoUri.current);
      photoUri.current = null;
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

  useEffect(() => {
    if (recoveredPhotoUri) choosePhoto(recoveredPhotoUri);
  }, [recoveredPhotoUri]);

  useEffect(() => {
    if (photoUri.current && requestedLensKey.current !== lensKey) {
      setRendered(null);
      void render(photoUri.current);
    }
  }, [lensKey]);

  function endTryOn() {
    requestId.current += 1;
    imageTiming.current = null;
    const previous = photoUri.current;
    photoUri.current = null;
    setRendered(null);
    setShowFullPhoto(false);
    resetDivider();
    setLoading(false);
    setShowPhotoSources(false);
    setNotice(null);
    if (previous) releasePhoto(previous);
  }

  function showInputError(message: string) {
    if (photoUri.current) ToastAndroid.show(message, ToastAndroid.LONG);
    else setNotice(message);
  }

  function resetDivider() {
    dividerRatio.value = 0.5;
  }

  async function render(uri: string) {
    const activeLens = lensStateRef.current;
    const id = ++requestId.current;
    imageTiming.current = null;
    setNotice(null);
    if (!activeLens || activeLens.status !== 'ready' || !activeLens.uri) {
      requestedLensKey.current = null;
      setLoading(false);
      setRendered({ lensKey: null, result: { status: 'error', code: 'lens-not-ready' } });
      return;
    }

    const textureUri = activeLens.uri;
    const cacheKey = activeLens.cacheKey;
    requestedLensKey.current = cacheKey;
    const startedAt = performance.now();
    setDecodedPreviewUri(null);
    setLoading(true);
    const next = await queuePhotoWork(async (): Promise<TryOnResult | null> => {
      if (id !== requestId.current) return null;
      try {
        return await IrisFit.renderTryOn(uri, textureUri, cacheKey);
      } catch {
        return { status: 'error', code: 'module-unavailable' };
      }
    });
    if (!next || id !== requestId.current) return;
    if (__DEV__ && next.status === 'ok') {
      imageTiming.current = { uri: next.previewUri, startedAt };
    }
    setRendered({ lensKey: cacheKey, result: next });
    setLoading(false);
  }

  function choosePhoto(uri: string) {
    if (!mounted.current) {
      discardCachedPhoto(uri);
      return;
    }
    const previous = photoUri.current;
    photoUri.current = uri;
    setShowPhotoSources(false);
    if (previous !== uri) {
      if (previous) releasePhoto(previous);
      setRendered(null);
      setShowFullPhoto(false);
      resetDivider();
    }
    void render(uri);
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
      if (mounted.current) showInputError('无法打开相册，请重试。');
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
        showInputError('相机权限未开启，可从相册选图或在系统设置中允许拍照。');
      }
    } catch {
      if (mounted.current) showInputError('无法打开相机，请重试。');
    } finally {
      choosingInput.current = false;
      if (mounted.current) setInputBusy(false);
    }
  }

  function onImagesSettled(uri: string, previewLoaded: boolean) {
    setDecodedPreviewUri(uri);
    const timing = imageTiming.current;
    if (timing?.uri === uri) {
      imageTiming.current = null;
      if (previewLoaded) {
        console.info(
          `IrisFitTryOn status=ok firstImageMs=${Math.round(performance.now() - timing.startedAt)}`,
        );
      }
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
            showInputError('拍照失败，请重试。');
          }}
        />
      </View>
    );
  }

  const preview = result?.status === 'ok' ? result : null;
  const eyeCrop = preview ? getEyeDetailCrop(preview) : null;
  const activeCrop = showFullPhoto ? null : eyeCrop;
  const waitingForImages = preview !== null && decodedPreviewUri !== preview.previewUri;
  const generating = loading || waitingForImages;
  const preparing = lensState?.status === 'downloading';
  const problem = notice ?? (result && result.status !== 'ok' ? failureMessage(result) : null);
  const photoSources = (
    <View style={styles.sourceRow}>
      <Pressable
        disabled={inputBusy}
        feedback={{ haptic: true, hapticType: 'light' }}
        pressAnimation={STAGE_PRESS}
        onPress={() => void chooseFromGallery()}
        style={[styles.sourceButton, styles.galleryButton, inputBusy && styles.buttonDisabled]}
      >
        <Text style={styles.galleryText}>从相册选图</Text>
      </Pressable>
      <Pressable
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
          accessibilityLabel={source === 'cart' ? '返回购物车' : '返回商品详情'}
          onPress={onBack}
          style={styles.backButton}
        >
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>照片试戴</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.stage}>
          {preview && !loading && (
            <View
              style={waitingForImages ? styles.previewPending : undefined}
              pointerEvents={waitingForImages ? 'none' : 'auto'}
              importantForAccessibility={waitingForImages ? 'no-hide-descendants' : 'auto'}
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
                key={preview.previewUri}
                photo={preview}
                crop={activeCrop}
                maxHeight={Math.max(160, Math.min(windowHeight * 0.46, 480))}
                split={dividerRatio}
                animateReveal={waitingForImages}
                onImagesSettled={onImagesSettled}
              />
              <Text style={styles.compareHint}>点按或拖动，对比原图和试戴效果</Text>
            </View>
          )}
          {(!preview || generating) && (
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
        </View>

        {preview && !generating && (
          <>
            <Pressable
              accessibilityState={{ expanded: showPhotoSources }}
              onPress={() => setShowPhotoSources((open) => !open)}
              pressAnimation={STAGE_PRESS}
              style={[styles.changeButton, showPhotoSources && styles.changeButtonOpen]}
            >
              <Text style={styles.changeButtonText}>{showPhotoSources ? '收起换图选项' : '换照片'}</Text>
              <View style={[styles.changeChevron, showPhotoSources && styles.changeChevronOpen]} />
            </Pressable>
            {showPhotoSources && <View style={styles.changeSources}>{photoSources}</View>}
          </>
        )}

        {(__DEV__ || loading || result) && (
          <View style={styles.utilityRow}>
            {__DEV__ && FIXTURES.map(({ label, uri }) => (
              <Pressable
                key={uri}
                disabled={inputBusy}
                onPress={() => choosePhoto(uri)}
                style={[styles.utilityButton, inputBusy && styles.buttonDisabled]}
              >
                <Text style={styles.fixtureText}>{label}</Text>
              </Pressable>
            ))}
            {(loading || result) && (
              <Pressable onPress={endTryOn} style={styles.utilityButton}>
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

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`将 ${product.name} 加入购物车`}
          pressAnimation={{ scale: 0.95, useSpring: true }}
          feedback={{ haptic: true, hapticType: 'medium' }}
          onPress={() => onAddToCart(product)}
          style={styles.addCartButton}
        >
          <Text style={styles.addCartButtonText}>加入购物车</Text>
        </Pressable>
      </View>

      <Text style={styles.disclaimer}>
        试戴仅预览外观，不判断实际佩戴是否合适；照片仅在本机处理。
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
  addCartButtonText: {
    color: COLORS.darkTextPrimary,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '800',
  },
  disclaimer: {
    marginTop: 8,
    fontSize: 12,
    color: COLORS.lightTextSecondary,
    textAlign: 'center',
  },
});

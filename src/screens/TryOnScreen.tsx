import { useEffect, useRef, useState } from 'react';
import { useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import {
  ActivityIndicator,
  BackHandler,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { cancelAnimation, useSharedValue } from 'react-native-reanimated';

import IrisFit, { type TryOnResult } from '../../modules/iris-fit/src/IrisFitModule';
import { useCatalog } from '../catalog/CatalogContext';
import FrontCamera from '../components/FrontCamera';
import LensPreview from '../components/LensPreview';
import { NumberFlow } from '../components/number-flow';
import PhotoCompare from '../components/PhotoCompare';
import { Pressable } from '../components/pressable';
import { COLORS, LAYOUT } from '../theme/tokens';
import { getEyeDetailCrop } from '../tryOnGeometry';
import { discardCachedPhoto } from '../tryOnInput';
import {
  clearPendingTryOnContext,
  savePendingTryOnContext,
  type PendingTryOnContext,
} from '../tryOnRecovery';
import type { Product } from '../types/catalog';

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
  const [showEyeDetail, setShowEyeDetail] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(recoveryNotice ?? null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [inputBusy, setInputBusy] = useState(false);
  const dividerRatio = useSharedValue(0.5);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const { lensStates, retryLensTexture } = useCatalog();
  const lensState = lensStates[product.lensId];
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

  function endTryOn(message: string | null = null) {
    requestId.current += 1;
    imageTiming.current = null;
    const previous = photoUri.current;
    photoUri.current = null;
    setRendered(null);
    setShowEyeDetail(false);
    resetDivider();
    setLoading(false);
    setNotice(message);
    if (previous) releasePhoto(previous);
  }

  function resetDivider() {
    cancelAnimation(dividerRatio);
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
    if (previous !== uri) {
      if (previous) releasePhoto(previous);
      setRendered(null);
      setShowEyeDetail(false);
      resetDivider();
    }
    void render(uri);
  }

  async function chooseFromGallery() {
    if (choosingInput.current) return;
    choosingInput.current = true;
    setInputBusy(true);
    cancelAnimation(dividerRatio);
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
      if (mounted.current) endTryOn('无法打开相册，请重试。');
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
        cancelAnimation(dividerRatio);
        setCameraOpen(true);
      } else {
        endTryOn('相机权限未开启，可从相册选图或在系统设置中允许拍照。');
      }
    } catch {
      if (mounted.current) endTryOn('无法打开相机，请重试。');
    } finally {
      choosingInput.current = false;
      if (mounted.current) setInputBusy(false);
    }
  }

  function previewLoaded(uri: string) {
    const timing = imageTiming.current;
    if (timing?.uri === uri) {
      imageTiming.current = null;
      console.info(
        `IrisFitTryOn status=ok firstImageMs=${Math.round(performance.now() - timing.startedAt)}`,
      );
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
            endTryOn('拍照失败，请重试。');
          }}
        />
      </View>
    );
  }

  const eyeCrop = result?.status === 'ok' ? getEyeDetailCrop(result) : null;

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={source === 'cart' ? '返回购物车' : '返回商品详情'}
          pressAnimation={{ scale: 0.94, useSpring: true }}
          onPress={onBack}
          style={styles.backButton}
        >
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>
          照片试戴
        </Text>
        {eyeCrop ? (
          <Pressable
            accessibilityState={{ selected: showEyeDetail }}
            onPress={() => setShowEyeDetail((current) => !current)}
            style={styles.eyeDetailButton}
          >
            <Text style={styles.eyeDetailText}>{showEyeDetail ? '返回全图' : '双眼细节'}</Text>
          </Pressable>
        ) : (
          <View style={styles.headerSpacer} />
        )}
      </View>

      <View style={styles.actionRow}>
        <Pressable
          accessibilityRole="button"
          disabled={inputBusy}
          pressAnimation={{ scale: 0.96, useSpring: true }}
          feedback={{ haptic: true, hapticType: 'medium' }}
          onPress={() => void chooseFromGallery()}
          style={[styles.inputButton, inputBusy && styles.buttonDisabled]}
        >
          <Text style={styles.inputButtonText}>从相册选图</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={inputBusy}
          pressAnimation={{ scale: 0.96, useSpring: true }}
          feedback={{ haptic: true, hapticType: 'medium' }}
          onPress={() => void openCamera()}
          style={[styles.inputButton, inputBusy && styles.buttonDisabled]}
        >
          <Text style={styles.inputButtonText}>前摄拍照</Text>
        </Pressable>
      </View>

      {(__DEV__ || loading || result) && (
        <View style={styles.utilityRow}>
          {__DEV__ &&
            FIXTURES.map(({ label, uri }) => (
              <Pressable
                key={uri}
                accessibilityRole="button"
                disabled={inputBusy}
                pressAnimation={{ scale: 0.96, useSpring: true }}
                onPress={() => choosePhoto(uri)}
                style={[styles.fixtureButton, inputBusy && styles.buttonDisabled]}
              >
                <Text style={styles.fixtureButtonText}>{label}</Text>
              </Pressable>
            ))}
          {(loading || result) && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="结束试戴"
              pressAnimation={{ scale: 0.95, useSpring: true }}
              onPress={() => endTryOn()}
              style={styles.endButton}
            >
              <Text style={styles.endButtonText}>结束试戴</Text>
            </Pressable>
          )}
        </View>
      )}

      <View style={styles.canvas}>
        {result?.status === 'ok' && (
          <PhotoCompare
            key={result.originalUri}
            photo={result}
            crop={showEyeDetail ? eyeCrop : null}
            split={dividerRatio}
            onPreviewLoad={previewLoaded}
          />
        )}
        {loading && (
          <View style={styles.progress} pointerEvents="none">
            <ActivityIndicator accessibilityLabel="正在处理照片" color={COLORS.lightAccent} />
          </View>
        )}
        {!loading && (notice || (result && result.status !== 'ok')) && (
          <View style={styles.messageBox}>
            <Text accessibilityLiveRegion="polite" style={styles.message}>
              {notice ?? (result && result.status !== 'ok' ? failureMessage(result) : null)}
            </Text>
            {lensState?.status === 'error' && (
              <Pressable
                accessibilityRole="button"
                pressAnimation={{ scale: 0.95, useSpring: true }}
                feedback={{ haptic: true, hapticType: 'light' }}
                onPress={() => void retryLensTexture(product.lensId)}
                style={styles.retryLensButton}
              >
                <Text style={styles.retryLensButtonText}>重新下载试戴纹理</Text>
              </Pressable>
            )}
          </View>
        )}
        {!loading && !notice && !result && (
          <View style={styles.messageBox}>
            <Text style={styles.emptyPrompt}>
              {lensState?.status === 'downloading'
                ? `正在下载「${product.name}」的云端试戴纹理...`
                : lensState?.status === 'error'
                  ? `「${product.name}」云端试戴纹理下载失败，请点击下方按钮重试。`
                  : `选择相册照片或前摄拍照，即可离线试戴「${product.name}」`}
            </Text>
            {lensState?.status === 'error' && (
              <Pressable
                accessibilityRole="button"
                pressAnimation={{ scale: 0.95, useSpring: true }}
                feedback={{ haptic: true, hapticType: 'light' }}
                onPress={() => void retryLensTexture(product.lensId)}
                style={styles.retryLensButton}
              >
                <Text style={styles.retryLensButtonText}>重新下载试戴纹理</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>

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
            surface="dark"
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
                color={COLORS.darkAccent}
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
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    backgroundColor: COLORS.lightBg,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    minWidth: 74,
    minHeight: LAYOUT.minTouchTarget,
    justifyContent: 'center',
  },
  backText: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.lightAccent,
  },
  headerSpacer: {
    minWidth: 74,
  },
  eyeDetailButton: {
    minWidth: 74,
    minHeight: LAYOUT.minTouchTarget,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  eyeDetailText: {
    color: COLORS.lightAccent,
    fontSize: 13,
    fontWeight: '700',
  },
  title: {
    fontSize: 21,
    fontWeight: '800',
    color: COLORS.lightTextPrimary,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  inputButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.lightAccent,
  },
  inputButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  utilityRow: {
    flexDirection: 'row',
    gap: 8,
  },
  fixtureButton: {
    flex: 1,
    minHeight: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.lightCardBg,
    borderWidth: 1,
    borderColor: COLORS.lightCardBorder,
  },
  fixtureButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.lightTextPrimary,
  },
  endButton: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.dangerBg,
  },
  endButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.dangerText,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  canvas: {
    flex: 1,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 18,
    backgroundColor: COLORS.lightSurfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.lightCardBorder,
  },
  progress: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F4F2EE88',
  },
  message: {
    color: COLORS.lightTextPrimary,
    padding: 20,
    textAlign: 'center',
    lineHeight: 20,
    fontWeight: '600',
  },
  emptyPrompt: {
    color: COLORS.lightTextSecondary,
    paddingHorizontal: 24,
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 20,
  },
  messageBox: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 16,
  },
  retryLensButton: {
    minHeight: LAYOUT.minTouchTarget,
    borderRadius: 12,
    backgroundColor: COLORS.darkStageBg,
    paddingHorizontal: 18,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryLensButtonText: {
    color: COLORS.darkTextPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  productBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderRadius: 18,
    backgroundColor: COLORS.darkStageBg,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: COLORS.darkCardBorder,
  },
  productInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  productText: {
    flex: 1,
    gap: 2,
  },
  productName: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.darkTextPrimary,
  },
  productMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  productSpec: {
    fontSize: 12,
    color: COLORS.darkTextSecondary,
    fontWeight: '600',
  },
  productDot: {
    fontSize: 12,
    color: COLORS.darkTextSecondary,
  },
  addCartButton: {
    minHeight: LAYOUT.minTouchTarget,
    borderRadius: 12,
    backgroundColor: COLORS.darkCtaBg,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  addCartButtonText: {
    color: COLORS.darkCtaText,
    fontSize: 13,
    fontWeight: '800',
  },
  disclaimer: {
    fontSize: 11,
    color: COLORS.lightTextSecondary,
    textAlign: 'center',
  },
});

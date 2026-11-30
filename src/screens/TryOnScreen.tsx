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
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import IrisFit, { type TryOnResult } from '../../modules/iris-fit/src/IrisFitModule';
import FrontCamera from '../components/FrontCamera';
import LensPreview from '../components/LensPreview';
import { NumberFlow } from '../components/number-flow';
import PhotoCompare from '../components/PhotoCompare';
import { Pressable } from '../components/pressable';
import SegmentedControl from '../components/segmented-control';
import {
  LENS_OPTIONS,
  getDefaultProductForLens,
  getProductById,
  resolveProductForLensSwitch,
} from '../data/catalog';
import { COLORS, LAYOUT } from '../theme/tokens';
import { getEyeDetailCrop } from '../tryOnGeometry';
import { discardCachedPhoto } from '../tryOnInput';
import { clearPendingTryOnContext, savePendingTryOnContext } from '../tryOnRecovery';
import type { LensId, Product } from '../types/catalog';

const FIXTURES = [
  { label: '试戴样张', uri: 'asset:///irisfit/fixtures/sample_face.png' },
  { label: '无脸对照', uri: 'asset:///irisfit/fixtures/no_face.png' },
] as const;

export type RecoveredTryOnPhoto = {
  uri: string;
  productId: string;
  lensId: LensId;
  token: number;
};

type TryOnScreenProps = {
  initialProductId: string;
  initialLensId: LensId;
  recoveredPhoto: RecoveredTryOnPhoto | null;
  recoveryNotice: string | null;
  onConsumeRecoveredPhoto: () => void;
  onConsumeRecoveryNotice: () => void;
  onBack?: () => void;
  onCameraOpenChange?: (open: boolean) => void;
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
      return __DEV__ ? `试戴处理失败，请重试。 (${result.code})` : '试戴处理失败，请重试。';
  }
}

async function releasePhoto(uri: string | null) {
  try {
    await IrisFit.clearTryOnSession();
  } catch {
    // Android may already have torn down the native module.
  } finally {
    discardCachedPhoto(uri);
  }
}

export default function TryOnScreen({
  initialProductId,
  initialLensId,
  recoveredPhoto,
  recoveryNotice,
  onConsumeRecoveredPhoto,
  onConsumeRecoveryNotice,
  onBack,
  onCameraOpenChange,
  onOpenProductDetail,
  onAddToCart,
}: TryOnScreenProps) {
  const insets = useSafeAreaInsets();
  const [result, setResult] = useState<TryOnResult | null>(null);
  const [showEyeDetail, setShowEyeDetail] = useState(false);
  const [loading, setLoading] = useState(false);
  const [lens, setLens] = useState<LensId>(initialLensId);
  const [activeProductId, setActiveProductId] = useState<string>(initialProductId);
  const [notice, setNotice] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [inputBusy, setInputBusy] = useState(false);
  const [segmentWidth, setSegmentWidth] = useState(0);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  const photoUri = useRef<string | null>(null);
  const requestId = useRef(0);
  const mounted = useRef(false);
  const choosingInput = useRef(false);
  const activeLensRef = useRef<LensId>(initialLensId);
  const activeProductIdRef = useRef<string>(initialProductId);
  const imageTiming = useRef<{ uri: string; startedAt: number } | null>(null);

  const activeProduct =
    getProductById(activeProductId) ?? getDefaultProductForLens(lens);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      requestId.current += 1;
      onCameraOpenChange?.(false);
      void releasePhoto(photoUri.current);
      photoUri.current = null;
    };
  }, [onCameraOpenChange]);

  useEffect(() => {
    onCameraOpenChange?.(cameraOpen);
  }, [cameraOpen, onCameraOpenChange]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!cameraOpen) return false;
      setCameraOpen(false);
      return true;
    });
    return () => subscription.remove();
  }, [cameraOpen]);

  useEffect(() => {
    activeLensRef.current = initialLensId;
    activeProductIdRef.current = initialProductId;
    setLens(initialLensId);
    setActiveProductId(initialProductId);
    if (photoUri.current) {
      void render(photoUri.current, initialLensId);
    }
  }, [initialProductId, initialLensId]);

  useEffect(() => {
    if (!recoveredPhoto) return;
    activeLensRef.current = recoveredPhoto.lensId;
    activeProductIdRef.current = recoveredPhoto.productId;
    setLens(recoveredPhoto.lensId);
    setActiveProductId(recoveredPhoto.productId);
    choosePhoto(recoveredPhoto.uri, recoveredPhoto.lensId);
    onConsumeRecoveredPhoto();
  }, [recoveredPhoto, onConsumeRecoveredPhoto]);

  useEffect(() => {
    if (!recoveryNotice) return;
    setNotice(recoveryNotice);
    onConsumeRecoveryNotice();
  }, [recoveryNotice, onConsumeRecoveryNotice]);

  function endTryOn(message: string | null = null) {
    requestId.current += 1;
    imageTiming.current = null;
    const previous = photoUri.current;
    photoUri.current = null;
    setResult(null);
    setShowEyeDetail(false);
    setLoading(false);
    setNotice(message);
    void releasePhoto(previous);
  }

  async function render(uri: string, lensId: LensId, previous: string | null = null) {
    const id = ++requestId.current;
    const startedAt = performance.now();
    imageTiming.current = null;
    setNotice(null);
    setLoading(true);
    if (previous && previous !== uri) await releasePhoto(previous);
    if (id !== requestId.current) return;

    let next: TryOnResult;
    try {
      next = await IrisFit.renderTryOn(uri, lensId);
    } catch {
      next = { status: 'error', code: 'module-unavailable' };
    }
    if (id !== requestId.current) return;
    if (__DEV__ && next.status === 'ok') {
      imageTiming.current = { uri: next.previewUri, startedAt };
    }
    activeLensRef.current = lensId;
    setResult(next);
    setLens(lensId);
    setLoading(false);
  }

  function choosePhoto(uri: string, targetLens?: LensId) {
    if (!mounted.current) {
      discardCachedPhoto(uri);
      return;
    }
    const chosenLens = targetLens ?? activeLensRef.current;
    const previous = photoUri.current;
    photoUri.current = uri;
    if (previous !== uri) {
      setResult(null);
      setShowEyeDetail(false);
    }
    void render(uri, chosenLens, previous);
  }

  function handleSelectLens(nextLensId: LensId) {
    if (nextLensId === activeLensRef.current) return;
    const nextProduct = resolveProductForLensSwitch(activeProductIdRef.current, nextLensId);
    activeLensRef.current = nextLensId;
    activeProductIdRef.current = nextProduct.id;
    setLens(nextLensId);
    setActiveProductId(nextProduct.id);
    if (photoUri.current) {
      void render(photoUri.current, nextLensId);
    }
  }

  async function chooseFromGallery() {
    if (choosingInput.current) return;
    choosingInput.current = true;
    setInputBusy(true);
    await savePendingTryOnContext({
      productId: activeProductIdRef.current,
      lensId: activeLensRef.current,
    });
    try {
      if (!mounted.current) return;
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
      });
      if (!picked.canceled) {
        choosePhoto(picked.assets[0].uri, activeLensRef.current);
      }
    } catch {
      if (mounted.current) endTryOn('无法打开相册，请重试。');
    } finally {
      clearPendingTryOnContext();
      choosingInput.current = false;
      if (mounted.current) setInputBusy(false);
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
      if (permission.granted) setCameraOpen(true);
      else endTryOn('相机权限未开启，可从相册选图或在系统设置中允许拍照。');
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
            choosePhoto(uri, activeLensRef.current);
          }}
          onFailure={() => {
            setCameraOpen(false);
            endTryOn('拍照失败，请重试。');
          }}
        />
      </View>
    );
  }

  const lensIndex = Math.max(
    0,
    LENS_OPTIONS.findIndex((item) => item.id === lens),
  );
  const bottomDockPadding = LAYOUT.floatingDockHeight + Math.max(12, insets.bottom + 4) + 10;
  const eyeCrop = result?.status === 'ok' ? getEyeDetailCrop(result) : null;

  return (
    <View style={[styles.container, { paddingBottom: bottomDockPadding }]}>
      <View style={styles.headerRow}>
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="返回商品详情"
            pressAnimation={{ scale: 0.94, useSpring: true }}
            onPress={onBack}
            style={styles.backButton}
          >
            <Text style={styles.backText}>‹ 返回</Text>
          </Pressable>
        ) : (
          <View style={styles.headerSpacer} />
        )}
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
                onPress={() => choosePhoto(uri, activeLensRef.current)}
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
            onPreviewLoad={previewLoaded}
          />
        )}
        {loading && (
          <View style={styles.progress} pointerEvents="none">
            <ActivityIndicator accessibilityLabel="正在处理照片" color={COLORS.lightAccent} />
          </View>
        )}
        {!loading && (notice || (result && result.status !== 'ok')) && (
          <Text accessibilityLiveRegion="polite" style={styles.message}>
            {notice ?? (result && result.status !== 'ok' ? failureMessage(result) : null)}
          </Text>
        )}
        {!loading && !notice && !result && (
          <Text style={styles.emptyPrompt}>
            选择相册照片或前摄拍照，即可离线试戴「{activeProduct.name}」
          </Text>
        )}
      </View>

      <View
        style={styles.segmentContainer}
        onLayout={({ nativeEvent }) => {
          const nextWidth = Math.floor(nativeEvent.layout.width);
          if (nextWidth > 0 && nextWidth !== segmentWidth) {
            setSegmentWidth(nextWidth);
          }
        }}
      >
        {segmentWidth > 0 && (
          <SegmentedControl
            width={segmentWidth}
            preset="light"
            segmentedControlBackgroundColor={COLORS.lightSurfaceMuted}
            activeSegmentBackgroundColor={COLORS.lightCardBg}
            paddingVertical={9}
            borderRadius={12}
            currentIndex={lensIndex}
            onChange={(index) => {
              const target = LENS_OPTIONS[index];
              if (target) handleSelectLens(target.id);
            }}
          >
            {LENS_OPTIONS.map((option) => {
              const active = option.id === lens;
              return (
                <Text
                  key={option.id}
                  numberOfLines={1}
                  style={[styles.segmentLabel, active && styles.segmentLabelActive]}
                >
                  {option.label}
                </Text>
              );
            })}
          </SegmentedControl>
        )}
      </View>

      <View style={styles.productBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`查看 ${activeProduct.name} 详情`}
          pressAnimation={{ scale: 0.98, useSpring: true }}
          onPress={() => onOpenProductDetail(activeProduct.id)}
          style={styles.productInfo}
        >
          <LensPreview
            lensId={activeProduct.lensId}
            swatchHex={activeProduct.swatchHex}
            ringHex={activeProduct.ringHex}
            size={46}
            surface="dark"
          />
          <View style={styles.productText}>
            <Text style={styles.productName} numberOfLines={1}>
              {activeProduct.name}
            </Text>
            <View style={styles.productMetaRow}>
              <Text style={styles.productSpec}>{activeProduct.packSpec}</Text>
              <Text style={styles.productDot}>·</Text>
              <NumberFlow
                value={activeProduct.priceCents / 100}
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
          accessibilityLabel={`将 ${activeProduct.name} 加入购物车`}
          pressAnimation={{ scale: 0.95, useSpring: true }}
          feedback={{ haptic: true, hapticType: 'medium' }}
          onPress={() => onAddToCart(activeProduct)}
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
  segmentContainer: {
    marginVertical: -14,
  },
  segmentLabel: {
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.lightTextSecondary,
  },
  segmentLabelActive: {
    color: COLORS.lightTextPrimary,
    fontWeight: '800',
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

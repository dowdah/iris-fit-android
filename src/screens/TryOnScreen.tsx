import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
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

import type { TryOnResult } from '../../modules/iris-fit/src/IrisFitModule';
import { formatCatalogDisplayPackSpec, formatCatalogDisplayPrice } from '../catalog/catalogDiscovery';
import { useCatalog } from '../catalog/CatalogContext';
import type { CartAddResult } from '../cart/CartContext';
import AddToCartButton from '../components/AddToCartButton';
import FrontCamera from '../components/FrontCamera';
import LensPreview from '../components/LensPreview';
import LiveTryOnStage from '../components/LiveTryOnStage';
import { NumberFlow } from '../components/number-flow';
import PhotoCompare from '../components/PhotoCompare';
import PhotoLensComparison, { type PhotoComparisonLayout } from '../components/PhotoLensComparison';
import PhotoSideBySide, { type SideBySideLens } from '../components/PhotoSideBySide';
import PhotoWipe from '../components/PhotoWipe';
import { Pressable } from '../components/pressable';
import { ScreenHeader } from '../components/ui';
import { getProductById } from '../data/catalog';
import { useAppReducedMotion } from '../theme/motion';
import { COLORS, FONTS, SPRINGS } from '../theme/tokens';
import { getEyeDetailCrop } from '../tryOnGeometry';
import { toPhotoInput } from '../tryOnInput';
import {
  getComparisonProductIds, getComparisonTextureError, getRenderedComparisonProduct, getWipeSecondaryId,
  toggleComparisonProduct,
} from '../tryOn/photoComparison';
import { pickPhoto } from '../tryOn/photoPicker';
import type { PhotoInput, PhotoLens, PhotoSessionState } from '../tryOn/photoSession';
import { photoWorkspace } from '../tryOn/photoWorkspace';
import { useSideBySidePhotos } from '../tryOn/useSideBySidePhotos';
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
  accountId: string | null;
  source: PendingTryOnContext['source'];
  returnPath: NonNullable<PendingTryOnContext['returnPath']>;
  initialMode: TryOnMode;
  initialComparisonIds?: readonly string[];
  initialActiveProductId?: string;
  onModeChange: (mode: TryOnMode) => void;
  onTryOnSuccess: (productId: string, mode: TryOnMode) => void;
  liveRenderMode: LiveRenderMode;
  onLiveRenderModeChange: (mode: LiveRenderMode) => void;
  liveDelegate: LiveDelegatePreference;
  onLiveDelegateChange: (delegate: LiveDelegatePreference) => void;
  recoveredPhoto?: PhotoInput;
  legacyRecoveredPhoto?: boolean;
  recoveryNotice?: string;
  onBack: () => void;
  onCameraOpenChange: (open: boolean) => void;
  onOpenProductDetail: (productId: string) => void;
  onAddToCart: (product: Product, variantId?: string) => CartAddResult;
  favoriteProductIds: readonly string[];
  favoriteSaving: boolean;
  onToggleFavorite: (product: Product) => void;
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

export default function TryOnScreen({
  product,
  accountId,
  source,
  returnPath,
  initialMode,
  initialComparisonIds,
  initialActiveProductId,
  onModeChange,
  onTryOnSuccess,
  liveRenderMode,
  onLiveRenderModeChange,
  liveDelegate,
  onLiveDelegateChange,
  recoveredPhoto,
  legacyRecoveredPhoto,
  recoveryNotice,
  onBack,
  onCameraOpenChange,
  onOpenProductDetail,
  onAddToCart,
  favoriteProductIds,
  favoriteSaving,
  onToggleFavorite,
}: TryOnScreenProps) {
  const [mode, setMode] = useState<TryOnMode>(initialMode);
  const [photoState, setPhotoState] = useState<PhotoSessionState>({
    preview: null, candidate: null, loading: false, notice: recoveryNotice ?? null,
  });
  const [showFullPhoto, setShowFullPhoto] = useState(false);
  const [showPhotoSources, setShowPhotoSources] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [inputBusy, setInputBusy] = useState(false);
  const dividerRatio = useSharedValue(0.5);
  const reducedMotion = useAppReducedMotion();
  const { height: windowHeight } = useWindowDimensions();
  const [cameraPermission, requestCameraPermission, refreshCameraPermission] = useCameraPermissions();
  const { catalog, productsById, lensesById, lensStates, retryLensTexture } = useCatalog();
  const [chosenIds, setChosenIds] = useState<readonly string[]>(initialComparisonIds ?? []);
  const [requestedProductId, setRequestedProductId] = useState(initialActiveProductId ?? product.id);
  const [comparisonLayout, setComparisonLayout] = useState<PhotoComparisonLayout>(
    initialComparisonIds?.some(id => id !== product.id) ? 'wipe' : 'original',
  );
  const [parallelProductId, setParallelProductId] = useState<string | null>(null);
  const [wipeSwapped, setWipeSwapped] = useState(false);
  const comparisonIds = useMemo(() => getComparisonProductIds(
    product.id, chosenIds, id => !!getProductById(productsById, id),
  ), [product.id, chosenIds, productsById]);
  const comparisonProducts = comparisonIds.map(id => getProductById(productsById, id) ?? product);
  const activeProduct = comparisonProducts.find(item => item.id === requestedProductId) ?? product;
  const lensState = lensStates[activeProduct.lensId];
  const canRetryLens = lensState?.status === 'idle' || lensState?.status === 'error';
  const lensUri = lensState?.status === 'ready' ? lensState.uri : null;
  const lensKey = lensState?.status === 'ready' ? lensState.cacheKey : null;
  const { preview: committedPreview, candidate: staged, loading, notice } = photoState;
  const committedProduct = getRenderedComparisonProduct(committedPreview?.request.lens, productsById, lensesById);
  const preview = committedProduct ? committedPreview : null;
  const candidate = staged?.request.lens?.productId === activeProduct.id
    && staged.request.lens.cacheKey === lensKey ? staged : null;
  const photoProduct = committedProduct ?? activeProduct;
  const showComparisonStage = mode === 'photo' && !cameraOpen && comparisonLayout !== 'original'
    && comparisonProducts.length > 1 && !!preview && comparisonIds.includes(photoProduct.id);
  const showParallelComparison = showComparisonStage && comparisonLayout === 'parallel';
  const showWipeComparison = showComparisonStage && comparisonLayout === 'wipe';
  const comparisonProductId = comparisonLayout === 'wipe'
    ? getWipeSecondaryId(comparisonIds, photoProduct.id, parallelProductId)
    : parallelProductId;
  const parallelProduct = comparisonProducts.find((item) => item.id === comparisonProductId) ?? photoProduct;
  const displayedProduct = showComparisonStage ? parallelProduct : mode === 'photo' ? photoProduct : product;
  const displayedLens = lensStates[displayedProduct.lensId];
  const productAvailable = mode === 'live' || !committedPreview || !!preview;
  const comparing = !!committedPreview && (!preview || photoProduct.id !== activeProduct.id);
  const preparing = lensState?.status === 'downloading';
  const favorite = favoriteProductIds.includes(displayedProduct.id);

  const parallelTargets: PhotoLens[] = [];
  if (showComparisonStage) {
    for (const item of comparisonProducts) {
      if (item.id === photoProduct.id) continue;
      const texture = lensStates[item.lensId];
      if (texture?.status === 'ready') {
        parallelTargets.push({ productId: item.id, uri: texture.uri, cacheKey: texture.cacheKey });
      }
    }
  }
  const parallel = useSideBySidePhotos(showComparisonStage ? preview?.request.input ?? null : null, parallelTargets);
  const parallelLenses: SideBySideLens[] = showComparisonStage && preview
    ? comparisonProducts.map((item) => {
        if (item.id === photoProduct.id) return { product: item, photo: preview.photo };
        const state = parallel.states[item.id];
        const texture = lensStates[item.lensId];
        const matchesReference = !state?.photo || (state.photo.width === preview.photo.width
          && state.photo.height === preview.photo.height);
        const error = !matchesReference ? '照片尺寸无法对齐'
          : getComparisonTextureError(texture?.status) ?? state?.error;
        return {
          product: item,
          photo: matchesReference ? state?.photo : undefined,
          pending: !error && (!state || state.pending),
          error,
          canRetry: !!error,
        };
      })
    : [];
  const wipeState = showWipeComparison ? parallel.states[parallelProduct.id] : undefined;
  const wipePhoto = wipeState?.photo;
  const wipeError = showWipeComparison
    ? getComparisonTextureError(lensStates[parallelProduct.lensId]?.status) ?? wipeState?.error
    : undefined;
  const wipePending = showWipeComparison && !wipeError && (!wipeState || wipeState.pending);
  const wipeAligned = !!wipePhoto && !!preview
    && wipePhoto.width === preview.photo.width && wipePhoto.height === preview.photo.height;

  const mounted = useRef(false);
  const recordedPreviews = useRef<{ input: PhotoInput | null; ids: Map<string, string> }>({
    input: null, ids: new Map(),
  });
  const choosingInput = useRef(false);
  const inputGeneration = useRef(0);
  const [photoSession] = useState(() => photoWorkspace.createSession({
    onChange: setPhotoState,
    onCommit({ request, startedAt }) {
      if (request.resetView) {
        dividerRatio.value = 0.5;
        setShowFullPhoto(false);
      }
      if (__DEV__) {
        console.info(`IrisFitTryOn status=ok firstImageMs=${Math.round(performance.now() - startedAt)}`);
      }
    },
    describeFailure: failureMessage,
  }, recoveryNotice ?? null));

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      onCameraOpenChange(false);
      photoSession.clear(false);
    };
  }, [onCameraOpenChange, photoSession]);

  useEffect(() => {
    const productId = preview?.request.lens?.productId;
    if (mode !== 'photo' || !preview || !productId || cameraOpen) return;
    // Older picker markers can restore the preview, but cannot identify its activity history.
    if (legacyRecoveredPhoto && preview.request.input === recoveredPhoto) return;
    if (recordedPreviews.current.input !== preview.request.input) {
      recordedPreviews.current = { input: preview.request.input, ids: new Map() };
    }
    const { ids } = recordedPreviews.current;
    function record(id: string, resultId: string) {
      if (ids.get(id) === resultId) return;
      ids.set(id, resultId);
      onTryOnSuccess(id, 'photo');
    }
    record(productId, preview.photo.resultId);
    if (showComparisonStage) {
      for (const id of comparisonIds) {
        const item = parallel.states[id];
        if (item?.loaded && item.photo?.width === preview.photo.width && item.photo.height === preview.photo.height) {
          record(id, item.photo.resultId);
        }
      }
    }
  }, [cameraOpen, comparisonIds, legacyRecoveredPhoto, mode, onTryOnSuccess, parallel.states, preview,
    recoveredPhoto, showComparisonStage]);

  useLayoutEffect(() => {
    photoSession.setLens(lensUri && lensKey
      ? { uri: lensUri, cacheKey: lensKey, productId: activeProduct.id }
      : null);
  }, [lensUri, lensKey, activeProduct.id, photoSession]);

  useEffect(() => {
    if (chosenIds.length !== comparisonIds.length || chosenIds.some((id, index) => id !== comparisonIds[index])) {
      setChosenIds(comparisonIds);
    }
    if (requestedProductId !== activeProduct.id) setRequestedProductId(activeProduct.id);
  }, [activeProduct.id, chosenIds, comparisonIds, requestedProductId]);

  useEffect(() => {
    onCameraOpenChange(cameraOpen);
  }, [cameraOpen, onCameraOpenChange]);

  useEffect(() => {
    setWipeSwapped(false);
  }, [parallelProduct.id]);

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

  function selectComparisonProduct(productId: string) {
    if (productId !== activeProduct.id) {
      setRequestedProductId(productId);
    } else if (canRetryLens) {
      void retryLensTexture(activeProduct.lensId);
    } else if (comparing && notice && !loading) {
      photoSession.retryLens();
    }
  }

  function toggleComparison(id: string) {
    const next = toggleComparisonProduct(
      getComparisonProductIds(product.id, chosenIds, itemId => !!getProductById(productsById, itemId)),
      id,
    );
    setChosenIds(next);
    if (comparisonLayout === 'original' && next.length > 1) {
      setComparisonLayout('wipe');
      setWipeSwapped(false);
      setParallelProductId((current) => current ?? next.find((itemId) => itemId !== product.id) ?? null);
    }
  }

  function changeComparisonLayout(layout: PhotoComparisonLayout) {
    if (layout === comparisonLayout) return;
    if (layout === 'original' && (showParallelComparison || showWipeComparison)) {
      setRequestedProductId(parallelProduct.id);
    } else if (layout === 'parallel') {
      setParallelProductId(activeProduct.id);
    } else if (layout === 'wipe') {
      setWipeSwapped(false);
      setParallelProductId((current) => getWipeSecondaryId(comparisonIds, photoProduct.id, current) ?? null);
    }
    setComparisonLayout(layout);
  }

  function retryParallelProduct(productId: string) {
    const item = comparisonProducts.find((current) => current.id === productId);
    if (!item) return;
    const texture = lensStates[item.lensId];
    if (texture?.status !== 'ready') {
      void retryLensTexture(item.lensId);
      return;
    }
    const result = parallel.states[productId]?.photo;
    if (preview && result && (result.width !== preview.photo.width || result.height !== preview.photo.height)) {
      parallel.settleImage(productId, result.resultId, false);
    }
    parallel.retry(productId);
  }

  useEffect(() => {
    if (recoveredPhoto) {
      setMode('photo');
      onModeChange('photo');
      choosePhoto(recoveredPhoto);
    }
  }, [recoveredPhoto]);

  function endTryOn() {
    inputGeneration.current += 1;
    photoSession.clear();
    setShowFullPhoto(false);
    dividerRatio.value = 0.5;
    setShowPhotoSources(false);
  }

  function choosePhoto(input: PhotoInput) {
    if (!mounted.current) {
      photoWorkspace.discard(input);
      return;
    }
    setShowPhotoSources(false);
    photoSession.choose(input);
  }

  async function chooseFromGallery() {
    if (choosingInput.current) return;
    choosingInput.current = true;
    setInputBusy(true);
    savePendingTryOnContext({
      accountId,
      productId: product.id,
      source,
      returnPath,
      comparisonProductIds: comparisonIds,
      activeProductId: showComparisonStage ? parallelProduct.id : activeProduct.id,
    });
    const generation = inputGeneration.current;
    try {
      const picked = await pickPhoto();
      if (picked.status === 'selected') {
        if (generation === inputGeneration.current) choosePhoto(picked.input);
        else photoWorkspace.discard(picked.input);
      } else if (picked.status === 'error' && mounted.current && generation === inputGeneration.current) {
        photoSession.setNotice('无法读取照片，请重新选图。');
      }
    } catch {
      if (mounted.current && generation === inputGeneration.current) photoSession.setNotice('无法打开相册，请重试。');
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
        photoSession.setNotice('相机权限未开启，可从相册选图或在系统设置中允许拍照。');
      }
    } catch {
      if (mounted.current) photoSession.setNotice('无法打开相机，请重试。');
    } finally {
      choosingInput.current = false;
      if (mounted.current) setInputBusy(false);
    }
  }

  if (cameraOpen) {
    return (
      <View style={styles.cameraContainer}>
        <FrontCamera
          onCancel={() => setCameraOpen(false)}
          onPhoto={(uri) => {
            setCameraOpen(false);
            choosePhoto(toPhotoInput(uri));
          }}
          onFailure={() => {
            setCameraOpen(false);
            photoSession.setNotice('拍照失败，请重试。');
          }}
        />
      </View>
    );
  }

  const generating = loading;
  const problem = notice;
  let previewNotice = problem;
  if (comparing) {
    if (generating) previewNotice = `正在试戴 ${activeProduct.name}。`;
    else if (preparing) previewNotice = `正在下载 ${activeProduct.name} 的试戴纹理。`;
    else if (problem) previewNotice = `${activeProduct.name} · ${problem}`;
  } else if (generating) {
    previewNotice = '正在生成新试戴效果，当前照片仍可对比。';
  }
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
      <ScreenHeader
        title="试戴预览"
        onBack={onBack}
        backLabel={source === 'cart' ? '返回购物车'
          : source === 'favorites' ? '返回我的收藏'
          : source === 'history' ? '返回记录' : '返回商品详情'}
        style={styles.headerRow}
        right={(
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={favorite ? `取消收藏 ${displayedProduct.name}` : `收藏 ${displayedProduct.name}`}
            accessibilityState={{ selected: favorite, busy: favoriteSaving, disabled: favoriteSaving || !productAvailable }}
            disabled={favoriteSaving || !productAvailable}
            feedback={{ haptic: true, hapticType: 'selection' }}
            pressAnimation={STAGE_PRESS}
            onPress={() => onToggleFavorite(displayedProduct)}
            style={[styles.favoriteButton, !productAvailable && styles.buttonDisabled]}
          >
            <Text style={[styles.favoriteText, favorite && styles.favoriteSelected]}>{favorite ? '♥\uFE0E' : '♡'}</Text>
          </Pressable>
        )}
      />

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
              lensState={lensStates[product.lensId]}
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
              onTracked={onTryOnSuccess}
            />
          ) : (
            <>
              {showWipeComparison && preview && (
                <View>
                  <View style={styles.previewHeader}>
                    <View style={styles.previewHeading}>
                      <View
                        style={[styles.lensAccent, {
                          backgroundColor: (wipeSwapped ? photoProduct : parallelProduct).swatchHex,
                        }]}
                        importantForAccessibility="no"
                      />
                      <Text accessibilityRole="header" numberOfLines={1} style={styles.previewTitle}>
                        双款擦除
                      </Text>
                    </View>
                    <View style={styles.previewActions}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="交换 A 与 B 款"
                        onPress={() => setWipeSwapped((swapped) => !swapped)}
                        pressAnimation={STAGE_PRESS}
                        feedback={{ haptic: true, hapticType: 'selection' }}
                        style={styles.viewButton}
                      >
                        <Text style={styles.viewButtonText}>⇄ 交换</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setShowFullPhoto((current) => !current)}
                        pressAnimation={STAGE_PRESS}
                        feedback={{ haptic: true, hapticType: 'selection' }}
                        style={styles.viewButton}
                      >
                        <Text style={styles.viewButtonText}>{showFullPhoto ? '查看双眼细节' : '查看全图'}</Text>
                      </Pressable>
                    </View>
                  </View>
                  {wipeAligned && wipePhoto ? (
                    <PhotoWipe
                      key={`${photoProduct.id}:${parallelProduct.id}:${wipePhoto.resultId}`}
                      photo={preview.photo}
                      crop={showFullPhoto ? null : getEyeDetailCrop(preview.photo)}
                      maxHeight={Math.max(160, Math.min(windowHeight * 0.46, 480))}
                      split={dividerRatio}
                      animateReveal={false}
                      active
                      before={wipeSwapped
                        ? {
                            uri: wipePhoto.previewUri,
                            label: parallelProduct.name,
                            onSettled: (loaded) => parallel.settleImage(parallelProduct.id, wipePhoto.resultId, loaded),
                          }
                        : {
                            uri: preview.photo.previewUri,
                            label: photoProduct.name,
                          }}
                      after={wipeSwapped
                        ? {
                            uri: preview.photo.previewUri,
                            label: photoProduct.name,
                          }
                        : {
                            uri: wipePhoto.previewUri,
                            label: parallelProduct.name,
                            onSettled: (loaded) => parallel.settleImage(parallelProduct.id, wipePhoto.resultId, loaded),
                          }}
                      accessibilityLabel={`${photoProduct.name} 与 ${parallelProduct.name} 擦除对比`}
                      accessibilityHint="左右拖动可调整两款所占比例"
                      onDragStart={() => { void Haptics.selectionAsync().catch(() => {}); }}
                      testID="photo-compare-wipe"
                      sliderTestID="photo-compare-wipe-slider"
                    />
                  ) : (
                    <View style={styles.wipePending}>
                      {wipeError || (wipePhoto && !wipeAligned) ? (
                        <>
                          <Text style={styles.wipePendingText}>
                            {wipeError ?? '照片尺寸无法对齐'}
                          </Text>
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => (wipePhoto && !wipeAligned
                              ? changeComparisonLayout('parallel')
                              : retryParallelProduct(parallelProduct.id))}
                            style={styles.wipeAction}
                          >
                            <Text style={styles.wipeActionText}>
                              {wipePhoto && !wipeAligned ? '切换到并排对比' : '重试'}
                            </Text>
                          </Pressable>
                        </>
                      ) : (
                        <>
                          <ActivityIndicator color={COLORS.gold} size="small" />
                          <Text accessibilityLiveRegion="polite" style={styles.wipePendingText}>
                            正在生成 {parallelProduct.name}
                          </Text>
                        </>
                      )}
                    </View>
                  )}
                  <Text style={styles.compareHint}>拖动分割线，在同一张照片上比较 A/B 两款</Text>
                </View>
              )}
              {showParallelComparison && preview && (
                <PhotoSideBySide
                  lenses={parallelLenses}
                  referencePhoto={preview.photo}
                  showFullPhoto={showFullPhoto}
                  selectedProductId={parallelProduct.id}
                  onToggleFullPhoto={() => setShowFullPhoto((current) => !current)}
                  onSelectProduct={setParallelProductId}
                  onRetry={retryParallelProduct}
                  onImageSettled={parallel.settleImage}
                />
              )}
              {[preview, candidate].map((layer) => {
                if (!layer) return null;
                const pending = layer === candidate;
                if (showComparisonStage && !pending) return null;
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
                          style={[styles.lensAccent, { backgroundColor: (pending ? activeProduct : photoProduct).swatchHex }]}
                          importantForAccessibility="no"
                        />
                        <Text accessibilityRole="header" numberOfLines={1} style={styles.previewTitle}>
                          {pending ? activeProduct.name : photoProduct.name}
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
                      animateReveal={pending && layer.request.resetView}
                      active={!pending}
                      onImagesSettled={photoSession.settleImages}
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
                      <View style={[styles.guideIris, { backgroundColor: activeProduct.swatchHex }]} />
                    </View>
                  </View>
                  {generating || preparing ? (
                    <>
                      <Text accessibilityLiveRegion="polite" style={styles.promptTitle}>
                        {generating ? '正在生成试戴效果' : '正在准备试戴效果'}
                      </Text>
                      <Text style={styles.promptDetail}>照片只在本机处理。</Text>
                      {generating && !reducedMotion && (
                        <ActivityIndicator color={COLORS.gold} size="small" />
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
                          onPress={() => void retryLensTexture(activeProduct.lensId)}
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

        {mode === 'photo' && (preview || comparisonProducts.length > 1) && (
          <PhotoLensComparison
            products={catalog?.products ?? [product]}
            selectedProducts={comparisonProducts}
            favoriteIds={favoriteProductIds}
            activeProductId={preview ? photoProduct.id : committedPreview || generating ? null : activeProduct.id}
            secondaryProductId={showWipeComparison ? parallelProduct.id : null}
            pendingProductId={showWipeComparison
              ? (wipePending ? parallelProduct.id : null)
              : (comparing || !preview) && (generating || preparing) ? activeProduct.id : null}
            layout={comparisonLayout}
            showProductTabs={comparisonLayout !== 'parallel'}
            onChangeLayout={changeComparisonLayout}
            onSelect={(id) => {
              if (comparisonLayout === 'wipe') {
                if (id !== photoProduct.id) setParallelProductId(id);
                return;
              }
              setParallelProductId(null);
              selectComparisonProduct(id);
            }}
            onToggle={toggleComparison}
          />
        )}

        {mode === 'photo' && committedPreview && previewNotice && (
          <View style={styles.previewNotice}>
            <Text accessibilityLiveRegion="polite" style={styles.previewNoticeText}>
              {previewNotice}
            </Text>
            {!generating && !preparing && (canRetryLens || (comparing && !!lensKey)) && (
              <Pressable
                accessibilityRole="button"
                onPress={() => selectComparisonProduct(activeProduct.id)}
                pressAnimation={STAGE_PRESS}
                style={styles.utilityButton}
              >
                <Text style={styles.changeButtonText}>{canRetryLens ? '重试下载试戴效果' : '重试此款试戴'}</Text>
              </Pressable>
            )}
          </View>
        )}
        {mode === 'photo' && preview && !generating && (
          <>
            <View style={styles.actionRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showPhotoSources }}
                onPress={() => setShowPhotoSources((open) => !open)}
                pressAnimation={STAGE_PRESS}
                style={[styles.changeButton, styles.changeButtonFlex, showPhotoSources && styles.changeButtonOpen]}
              >
                <Text style={styles.changeButtonText}>
                  {showPhotoSources ? '收起换图选项' : problem && !comparing ? '重新选图' : '换照片'}
                </Text>
                <View style={[styles.changeChevron, showPhotoSources && styles.changeChevronOpen]} />
              </Pressable>
              {(generating || preview || problem) && (
                <Pressable
                  accessibilityRole="button"
                  onPress={endTryOn}
                  style={styles.endButton}
                >
                  <Text style={styles.endButtonText}>结束试戴</Text>
                </Pressable>
              )}
            </View>
            {showPhotoSources && <View style={styles.changeSources}>{photoSources}</View>}
          </>
        )}

        {mode === 'photo' && __DEV__ && (
          <View style={styles.utilityRow}>
            {FIXTURES.map(({ label, uri }) => (
              <Pressable
                key={uri}
                accessibilityRole="button"
                disabled={inputBusy}
                onPress={() => choosePhoto(toPhotoInput(uri))}
                style={[styles.utilityButton, inputBusy && styles.buttonDisabled]}
              >
                <Text style={styles.fixtureText}>{label}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>

      <View style={styles.productBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`查看 ${displayedProduct.name} 详情`}
          accessibilityState={{ disabled: !productAvailable }}
          disabled={!productAvailable}
          pressAnimation={{ scale: 0.98, useSpring: true }}
          onPress={() => onOpenProductDetail(displayedProduct.id)}
          style={styles.productInfo}
        >
          <LensPreview
            textureUri={displayedLens?.uri ?? null}
            swatchHex={displayedProduct.swatchHex}
            ringHex={displayedProduct.ringHex}
            size={46}
            surface="light"
          />
          <View style={styles.productText}>
            <Text style={styles.productName} numberOfLines={1}>
              {displayedProduct.name}
            </Text>
            <View style={styles.productMetaRow}>
              <Text style={styles.productSpec}>{formatCatalogDisplayPackSpec(displayedProduct)}</Text>
              <Text style={styles.productDot}>·</Text>
              {displayedProduct.variants?.length ? (
                <Text style={styles.productPrice}>{formatCatalogDisplayPrice(displayedProduct)}</Text>
              ) : (
                <NumberFlow fontFamily={FONTS.numeric}
                  value={displayedProduct.priceCents / 100}
                  prefix="¥"
                  decimals={2}
                  fontSize={14}
                  fontWeight="800"
                  color={COLORS.goldInk}
                />
              )}
            </View>
          </View>
        </Pressable>

        {productAvailable && (
          <AddToCartButton
            key={displayedProduct.id}
            product={displayedProduct}
            onAddToCart={onAddToCart}
            waitingForComparison={mode === 'photo' && !showComparisonStage && comparing
              && (loading || preparing || (!!lensUri && !notice))}
            primary
            style={styles.addCartButton}
          />
        )}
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
    backgroundColor: COLORS.surface,
  },
  container: {
    flex: 1,
    paddingHorizontal: 12,
    paddingBottom: 8,
    backgroundColor: COLORS.canvas,
  },
  headerRow: {
    minHeight: 58,
    paddingHorizontal: 0,
    borderBottomWidth: 0,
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
    color: COLORS.ink,
  },
  favoriteButton: {
    width: 64, minHeight: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center',
  },
  favoriteText: { color: COLORS.ink, fontSize: 26 },
  favoriteSelected: { color: COLORS.danger },
  title: {
    flex: 1,
    textAlign: 'center',
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.ink,
  },
  modeBar: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
    padding: 4,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.line,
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
    backgroundColor: COLORS.stage,
  },
  modeTabText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.inkMuted,
  },
  modeTabTextActive: {
    color: COLORS.gold,
    fontWeight: '800',
  },
  scroll: { flex: 1 },
  content: { gap: 8, paddingBottom: 8 },
  stage: {
    minHeight: 296,
    borderRadius: 16,
    backgroundColor: COLORS.stage,
    paddingHorizontal: STAGE_PADDING,
  },
  previewPending: {
    ...StyleSheet.absoluteFill, left: STAGE_PADDING, right: STAGE_PADDING, opacity: 0,
  },
  previewNotice: {
    borderRadius: 10, backgroundColor: COLORS.surfaceWarm,
    paddingHorizontal: 12, paddingVertical: 8,
  },
  wipePending: {
    minHeight: 220,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 24,
  },
  wipePendingText: {
    color: COLORS.onStageMuted,
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
  },
  wipeAction: {
    minHeight: 48,
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: COLORS.gold,
    paddingHorizontal: 16,
  },
  wipeActionText: {
    color: COLORS.stage,
    fontSize: 14,
    fontWeight: '800',
  },
  previewNoticeText: { color: COLORS.ink, fontSize: 14, lineHeight: 21 },
  previewHeader: {
    minHeight: 56,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  previewHeading: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  previewActions: { flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 0 },
  lensAccent: {
    width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: COLORS.gold,
  },
  previewTitle: { flex: 1, color: COLORS.onStage, fontSize: 20, fontWeight: '800' },
  viewButton: {
    minHeight: TOUCH_TARGET,
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 1,
  },
  viewButtonText: { color: COLORS.gold, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  compareHint: {
    color: COLORS.onStageMuted, fontSize: 12, textAlign: 'center',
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
    borderColor: COLORS.gold, alignItems: 'center', justifyContent: 'center',
  },
  guideIris: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.gold },
  promptTitle: { color: COLORS.onStage, fontSize: 23, fontWeight: '800', textAlign: 'center' },
  promptDetail: { color: COLORS.onStageMuted, fontSize: 14, lineHeight: 22, textAlign: 'center' },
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
  galleryButton: { backgroundColor: COLORS.gold },
  cameraButton: { borderWidth: 1, borderColor: COLORS.onStageMuted },
  galleryText: { color: COLORS.stage, fontSize: 14, fontWeight: '800', textAlign: 'center' },
  cameraText: { color: COLORS.onStage, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  buttonDisabled: { opacity: 0.5 },
  changeButton: {
    minHeight: TOUCH_TARGET, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: 10, borderWidth: 1, borderColor: COLORS.line,
  },
  changeButtonFlex: { flex: 1 },
  actionRow: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  endButton: {
    minHeight: TOUCH_TARGET,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.surface,
  },
  changeButtonOpen: { backgroundColor: COLORS.surfaceWarm },
  changeButtonText: { color: COLORS.ink, fontSize: 14, fontWeight: '700' },
  changeChevron: {
    width: 7, height: 7, marginTop: -3, borderRightWidth: 1.5, borderBottomWidth: 1.5,
    borderColor: COLORS.ink, transform: [{ rotate: '45deg' }],
  },
  changeChevronOpen: { marginTop: 3, transform: [{ rotate: '225deg' }] },
  changeSources: { padding: 12, backgroundColor: COLORS.stageRaised, borderRadius: 12 },
  utilityRow: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 8 },
  utilityButton: { minHeight: TOUCH_TARGET, paddingHorizontal: 10, justifyContent: 'center', alignItems: 'center' },
  fixtureText: { color: COLORS.inkMuted, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  endButtonText: { color: COLORS.danger, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  productBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderRadius: 14,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: COLORS.line,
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
    color: COLORS.ink,
  },
  productMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
  },
  productSpec: {
    fontSize: 12,
    color: COLORS.inkMuted,
    fontWeight: '600',
  },
  productDot: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  productPrice: { color: COLORS.goldInk, fontSize: 14, fontWeight: '800' },
  addCartButton: {
    minHeight: TOUCH_TARGET,
    borderRadius: 10,
    backgroundColor: COLORS.ink,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  disclaimer: {
    marginTop: 8,
    fontSize: 12,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
});

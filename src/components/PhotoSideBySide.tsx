import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import type { TryOnPhoto } from '../../modules/iris-fit/src/IrisFitModule';
import { COLORS, LAYOUT } from '../theme/tokens';
import { getEyeDetailCrop } from '../tryOnGeometry';
import type { Product } from '../types/catalog';
import { Pressable } from './pressable';

const TILE_GAP = 8;
const THREE_COLUMN_WIDTH = 340;
const MAX_FRAME_HEIGHT = 290;

export type SideBySideLens = {
  product: Product;
  photo?: TryOnPhoto;
  pending?: boolean;
  error?: string;
  canRetry?: boolean;
};

type PhotoSideBySideProps = {
  lenses: readonly SideBySideLens[];
  referencePhoto: TryOnPhoto;
  showFullPhoto: boolean;
  onToggleFullPhoto: () => void;
  selectedProductId: string;
  onSelectProduct: (id: string) => void;
  onRetry: (id: string) => void;
  onImageSettled: (id: string, resultId: string, loaded: boolean) => void;
};

export default function PhotoSideBySide({
  lenses, referencePhoto, showFullPhoto, onToggleFullPhoto, selectedProductId, onSelectProduct,
  onRetry, onImageSettled,
}: PhotoSideBySideProps) {
  const [availableWidth, setAvailableWidth] = useState(0);
  const eyeCrop = getEyeDetailCrop(referencePhoto);
  const crop = showFullPhoto ? null : eyeCrop;
  const viewport = crop ?? {
    left: 0,
    top: 0,
    right: referencePhoto.width,
    bottom: referencePhoto.height,
  };
  const viewportWidth = viewport.right - viewport.left;
  const viewportHeight = viewport.bottom - viewport.top;
  const columns = lenses.length === 3 && availableWidth >= THREE_COLUMN_WIDTH ? 3 : 2;
  const baseTileWidth = Math.floor((availableWidth - TILE_GAP * (columns - 1)) / columns);
  const tileWidthFor = (index: number) => lenses.length === 3 && columns === 2 && index === 2
    ? availableWidth
    : baseTileWidth;

  return (
    <View style={styles.root}>
      <View style={styles.toolbar}>
        <Text style={styles.viewLabel}>{crop ? '双眼细节' : '全图'}</Text>
        {eyeCrop && (
          <Pressable accessibilityRole="button" onPress={onToggleFullPhoto} style={styles.cropButton}>
            <Text style={styles.action}>{crop ? '查看全图' : '查看双眼细节'}</Text>
          </Pressable>
        )}
      </View>
      <View style={styles.grid} onLayout={({ nativeEvent }) => setAvailableWidth(nativeEvent.layout.width)}>
        {baseTileWidth > 0 && lenses.map(({ product, photo, pending, error, canRetry }, index) => {
          const tileWidth = tileWidthFor(index);
          const scale = tileWidth > 0
            ? Math.min((tileWidth - 2) / viewportWidth, MAX_FRAME_HEIGHT / viewportHeight)
            : 0;
          if (!(scale > 0) || !Number.isFinite(scale)) return null;
          const frame = { width: viewportWidth * scale, height: viewportHeight * scale };
          const image = {
            width: referencePhoto.width * scale,
            height: referencePhoto.height * scale,
            start: -viewport.left * scale,
            top: -viewport.top * scale,
          };
          const selected = product.id === selectedProductId;
          const status = pending ? '正在生成效果' : error ?? (!photo ? '等待试戴效果' : undefined);

          return (
            <View key={product.id} style={[styles.tile, { width: tileWidth }, selected && styles.selectedTile]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={status ? `${product.name}，${status}` : product.name}
                accessibilityHint="对应下方商品栏"
                accessibilityState={{ selected, busy: pending }}
                onPress={() => onSelectProduct(product.id)}
                style={styles.productButton}
              >
                <View style={[styles.imageArea, { height: frame.height }]}>
                  <View style={[styles.frame, frame]}>
                    {photo && (
                      <Image
                        key={photo.resultId}
                        source={{ uri: photo.previewUri }}
                        style={[styles.image, image]}
                        resizeMode="stretch"
                        resizeMethod={crop ? 'scale' : undefined}
                        fadeDuration={0}
                        onLoad={() => onImageSettled(product.id, photo.resultId, true)}
                        onError={() => onImageSettled(product.id, photo.resultId, false)}
                      />
                    )}
                    {(!photo || pending) && (
                      <View pointerEvents="none" style={styles.placeholder}>
                        <Text numberOfLines={2} style={styles.placeholderText}>
                          {pending ? '正在生成' : error ? '效果暂不可用' : '等待试戴'}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>
                <View style={styles.caption}>
                  <View style={[styles.swatch, { backgroundColor: product.swatchHex }]} />
                  <Text numberOfLines={2} style={[styles.name, selected && styles.selectedName]}>
                    {product.name}
                  </Text>
                </View>
              </Pressable>
              {error && (
                <View style={styles.errorArea}>
                  <Text style={styles.errorText}>{error}</Text>
                  {canRetry && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`重试 ${product.name}`}
                      onPress={() => onRetry(product.id)}
                      style={styles.retryButton}
                    >
                      <Text style={styles.action}>重试</Text>
                    </Pressable>
                  )}
                </View>
              )}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignSelf: 'stretch', width: '100%' },
  toolbar: {
    minHeight: LAYOUT.minTouchTarget,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 8,
  },
  viewLabel: { color: COLORS.onStageMuted, fontSize: 13, fontWeight: '600' },
  cropButton: { minHeight: LAYOUT.minTouchTarget, justifyContent: 'center', paddingHorizontal: 6 },
  action: { color: COLORS.gold, fontWeight: '700', fontSize: 13 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: TILE_GAP, alignSelf: 'stretch', width: '100%' },
  tile: {
    borderWidth: 1,
    borderColor: COLORS.lineOnStage,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: COLORS.stageRaised,
  },
  selectedTile: { borderColor: COLORS.gold },
  productButton: { minHeight: LAYOUT.minTouchTarget },
  imageArea: { alignItems: 'center', backgroundColor: COLORS.stage },
  // Image coordinates use the reference photo's physical left origin in every locale.
  frame: { direction: 'ltr', overflow: 'hidden' },
  image: { position: 'absolute' },
  placeholder: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    backgroundColor: 'rgba(23,22,21,0.72)',
  },
  placeholderText: { color: COLORS.onStageMuted, fontSize: 12, textAlign: 'center' },
  caption: {
    minHeight: LAYOUT.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  swatch: { width: 8, height: 8, borderRadius: 4 },
  name: { flex: 1, color: COLORS.onStage, fontSize: 13, fontWeight: '700' },
  selectedName: { color: COLORS.gold },
  errorArea: {
    paddingHorizontal: 9,
    paddingTop: 7,
    paddingBottom: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.lineOnStage,
  },
  errorText: { color: COLORS.onStageMuted, fontSize: 12 },
  retryButton: { minHeight: LAYOUT.minTouchTarget, justifyContent: 'center' },
});

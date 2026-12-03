import { useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, View } from 'react-native';

import { COLORS, CONTROL, RADIUS, SPACE, SPRINGS, TYPE } from '../theme/tokens';
import { MAX_COMPARISON_PRODUCTS } from '../tryOn/photoComparison';
import type { Product } from '../types/catalog';
import { Pressable } from './pressable';
import { AppButton, BottomSheet, SegmentedControl } from './ui';

export type PhotoComparisonLayout = 'wipe' | 'parallel' | 'original';
const layouts: ReadonlyArray<{ id: PhotoComparisonLayout; label: string }> = [
  { id: 'wipe', label: '双款擦除' },
  { id: 'parallel', label: '多款并排' },
  { id: 'original', label: '原图对比' },
];

type PhotoLensComparisonProps = {
  products: readonly Product[];
  selectedProducts: readonly Product[];
  favoriteIds: readonly string[];
  activeProductId: string | null;
  secondaryProductId?: string | null;
  pendingProductId: string | null;
  layout: PhotoComparisonLayout;
  showProductTabs: boolean;
  onChangeLayout: (layout: PhotoComparisonLayout) => void;
  onSelect: (productId: string) => void;
  onToggle: (productId: string) => void;
};

export default function PhotoLensComparison({
  products, selectedProducts, favoriteIds, activeProductId, secondaryProductId,
  pendingProductId, layout, showProductTabs, onChangeLayout, onSelect, onToggle,
}: PhotoLensComparisonProps) {
  const [editing, setEditing] = useState(false);
  const selectedIds = selectedProducts.map(product => product.id);
  const hasComparison = selectedIds.length > 1;
  const baseId = selectedIds[0];
  const full = selectedIds.length >= MAX_COMPARISON_PRODUCTS;
  const choices = editing
    ? [...products].sort((a, b) =>
        Number(b.id === baseId) - Number(a.id === baseId)
        || Number(favoriteIds.includes(b.id)) - Number(favoriteIds.includes(a.id)))
    : [];

  return (
    <View style={hasComparison ? styles.panel : undefined}>
      <View style={styles.heading}>
        <View style={styles.titleBlock}>
          <Text accessibilityRole="header" style={styles.title}>
            {hasComparison ? '对比款式' : '款式对比'}
          </Text>
          <Text style={styles.meta}>
            {hasComparison
              ? `已选 ${selectedIds.length} 款${layout === 'wipe' ? ' · 选 B 款切换擦除对象' : ''}`
              : '选两款或以上，在同一张照片上比较'}
          </Text>
        </View>
        {hasComparison && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="编辑对比款式"
            onPress={() => setEditing(true)}
            style={styles.edit}
          >
            <Text style={styles.editText}>编辑款式</Text>
          </Pressable>
        )}
      </View>

      {hasComparison && (
        <SegmentedControl
          options={layouts}
          value={layout}
          onChange={(id) => onChangeLayout(id as PhotoComparisonLayout)}
          accessibilityLabel="对比方式"
        />
      )}

      {hasComparison && showProductTabs && (
        <View style={styles.railBlock}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.rail}
            accessibilityRole="tablist"
          >
            {selectedProducts.map(product => {
              const isPrimary = product.id === activeProductId;
              const isSecondary = product.id === secondaryProductId;
              const pending = product.id === pendingProductId;
              const marked = layout === 'wipe';
              return (
                <Pressable
                  key={product.id}
                  accessibilityRole="tab"
                  accessibilityLabel={`${product.name}${isPrimary ? '，A 款' : isSecondary ? '，B 款' : ''}`}
                  accessibilityState={{ selected: isPrimary || isSecondary, busy: pending, disabled: marked && isPrimary }}
                  disabled={marked && isPrimary}
                  feedback={{ haptic: true, hapticType: 'selection' }}
                  pressAnimation={{ scale: 0.96, useSpring: true, ...SPRINGS.snappy }}
                  onPress={() => onSelect(product.id)}
                  style={[
                    styles.chip,
                    isPrimary && styles.chipPrimary,
                    isSecondary && styles.chipSecondary,
                    pending && styles.chipPending,
                  ]}
                >
                  {marked && (isPrimary || isSecondary) && (
                    <Text style={[styles.slot, isPrimary ? styles.slotPrimary : styles.slotSecondary]}>
                      {isPrimary ? 'A' : 'B'}
                    </Text>
                  )}
                  <View style={[styles.color, { backgroundColor: product.swatchHex, borderColor: product.ringHex }]} />
                  <Text numberOfLines={1} style={[
                    styles.chipText,
                    isPrimary && styles.chipTextPrimary,
                    isSecondary && styles.chipTextSecondary,
                  ]}>
                    {product.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}

      {!hasComparison && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="添加款式对比"
          onPress={() => setEditing(true)}
          style={styles.addSlot}
        >
          <Text style={styles.addMark}>+</Text>
          <Text style={styles.addText}>添加另一款，开始同图对比</Text>
        </Pressable>
      )}

      <BottomSheet
        visible={editing}
        onClose={() => setEditing(false)}
        title="选择对比款式"
        footer={(
          <AppButton label="完成" onPress={() => setEditing(false)} fullWidth />
        )}
      >
        <Text accessibilityLiveRegion="polite" style={styles.meta}>
          {full
            ? '已选满，移除一款后可继续添加'
            : `已选 ${selectedIds.length} / ${MAX_COMPARISON_PRODUCTS} 款`}
        </Text>
        <FlatList
          data={choices}
          keyExtractor={product => product.id}
          style={styles.list}
          renderItem={({ item }) => {
            const base = item.id === baseId;
            const checked = selectedIds.includes(item.id);
            const disabled = base || (full && !checked);
            return (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityLabel={base ? `${item.name}，初始款式` : item.name}
                accessibilityState={{ checked, disabled }}
                disabled={disabled}
                onPress={() => onToggle(item.id)}
                style={[styles.option, disabled && !base && styles.optionDisabled]}
              >
                <View style={[styles.color, { backgroundColor: item.swatchHex, borderColor: item.ringHex }]} />
                <View style={styles.optionCopy}>
                  <Text style={styles.optionName}>{item.name}</Text>
                  <Text style={styles.meta}>
                    {base ? '初始款式' : favoriteIds.includes(item.id) ? `${item.toneLabel} · 已收藏` : item.toneLabel}
                  </Text>
                </View>
                <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
                  {checked && <Text style={styles.checkmark}>✓</Text>}
                </View>
              </Pressable>
            );
          }}
        />
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    borderRadius: RADIUS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    gap: SPACE.sm,
    backgroundColor: COLORS.surface,
  },
  heading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingLeft: 2,
  },
  titleBlock: { flex: 1, gap: 2 },
  title: { ...TYPE.section, color: COLORS.ink },
  meta: { ...TYPE.caption, color: COLORS.inkMuted },
  edit: {
    minHeight: CONTROL.touch,
    minWidth: CONTROL.touch,
    paddingHorizontal: SPACE.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editText: { ...TYPE.bodyStrong, color: COLORS.goldInk },
  railBlock: { gap: SPACE.xs },
  rail: { gap: SPACE.sm, paddingVertical: SPACE.xs },
  chip: {
    minHeight: CONTROL.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 6,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.canvas,
  },
  chipPrimary: { borderColor: COLORS.gold, backgroundColor: COLORS.stage },
  chipSecondary: { borderColor: COLORS.goldInk, backgroundColor: COLORS.surfaceWarm },
  chipPending: { borderColor: COLORS.goldInk },
  chipText: { ...TYPE.bodyStrong, color: COLORS.ink, maxWidth: 120 },
  chipTextPrimary: { color: COLORS.onStage },
  chipTextSecondary: { color: COLORS.goldInk },
  slot: {
    ...TYPE.micro,
    width: 18,
    height: 18,
    borderRadius: RADIUS.pill,
    textAlign: 'center',
    lineHeight: 18,
    overflow: 'hidden',
  },
  slotPrimary: { backgroundColor: COLORS.gold, color: COLORS.stage },
  slotSecondary: { backgroundColor: COLORS.goldInk, color: COLORS.onStage },
  addSlot: {
    minHeight: 72,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
    marginTop: SPACE.xs,
  },
  addMark: { ...TYPE.title, color: COLORS.goldInk },
  addText: { ...TYPE.body, color: COLORS.inkMuted },
  list: { flexGrow: 0, flexShrink: 1, marginTop: SPACE.xs },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 60,
    gap: SPACE.md,
    paddingVertical: SPACE.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.line,
  },
  optionCopy: { flex: 1, gap: 3 },
  optionDisabled: { opacity: 0.5 },
  optionName: { ...TYPE.bodyStrong, color: COLORS.ink },
  color: { width: 16, height: 16, borderRadius: RADIUS.sm, borderWidth: 1 },
  checkbox: {
    justifyContent: 'center',
    alignItems: 'center',
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: COLORS.inkMuted,
  },
  checkboxChecked: { backgroundColor: COLORS.stage, borderColor: COLORS.stage },
  checkmark: { color: COLORS.gold, fontSize: 14, fontWeight: '800' },
});
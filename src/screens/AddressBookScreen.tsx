import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Alert, BackHandler, Keyboard, ScrollView, StyleSheet, Text, View, type TextInput } from 'react-native';

import { OrderAddress, OrderButton, OrderInput, OrderScreenHeader, orderStyles } from '../components/OrderScreenParts';
import { Pressable } from '../components/pressable';
import {
  MAX_DELIVERY_DETAIL_LENGTH,
  MAX_DELIVERY_RECIPIENT_LENGTH,
  validateDeliveryAddress,
  type DeliveryAddress,
  type DeliveryAddressInput,
} from '../orders/orderLogic';
import { StateView } from '../components/ui';
import { COLORS, LAYOUT } from '../theme/tokens';

type AddressBookScreenProps = {
  addresses: readonly DeliveryAddress[];
  defaultAddressId: string | null;
  selectedAddressId?: string | null;
  mode: 'manage' | 'checkout';
  onBack: () => void;
  onSaveAddress: (input: DeliveryAddressInput) => Promise<DeliveryAddress | null>;
  onRemoveAddress: (id: string) => Promise<boolean>;
  onSetDefaultAddress: (id: string) => Promise<boolean>;
  onSelectAddress: (id: string) => void;
};

const emptyAddress: DeliveryAddressInput = { recipient: '', phone: '', detail: '' };

export default function AddressBookScreen({
  addresses, defaultAddressId, selectedAddressId, mode, onBack, onSaveAddress,
  onRemoveAddress, onSetDefaultAddress, onSelectAddress,
}: AddressBookScreenProps) {
  const [draft, setDraft] = useState<DeliveryAddressInput | null>(null);
  const [attemptedSave, setAttemptedSave] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const working = useRef(false);
  const phoneInput = useRef<ComponentRef<typeof TextInput>>(null);
  const detailInput = useRef<ComponentRef<typeof TextInput>>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const errors = attemptedSave && draft ? validateDeliveryAddress(draft) : {};
  const editing = draft !== null;

  const closeEditor = useCallback(() => {
    if (working.current) return;
    Keyboard.dismiss();
    setDraft(null);
    setFailure(null);
  }, []);

  useEffect(() => {
    if (!editing) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      closeEditor();
      return true;
    });
    return () => subscription.remove();
  }, [closeEditor, editing]);

  function openEditor(address?: DeliveryAddress) {
    if (working.current) return;
    scroll.current?.scrollTo({ y: 0, animated: false });
    setDraft(address ?? emptyAddress);
    setAttemptedSave(false);
    setFailure(null);
  }

  async function save() {
    if (!draft || working.current) return;
    setAttemptedSave(true);
    setFailure(null);
    if (Object.keys(validateDeliveryAddress(draft)).length > 0) return;

    working.current = true;
    setBusy(true);
    Keyboard.dismiss();
    try {
      const address = await onSaveAddress(draft);
      if (!address) {
        setFailure('暂时无法保存收货地址，请重试。');
        return;
      }
      setDraft(null);
      if (mode === 'checkout' && !draft.id) onSelectAddress(address.id);
    } catch {
      setFailure('暂时无法保存收货地址，请重试。');
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  async function updateAddress(action: () => Promise<boolean>, failureMessage: string) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setFailure(null);
    try {
      if (!await action()) setFailure(failureMessage);
    } catch {
      setFailure(failureMessage);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  function remove(address: DeliveryAddress) {
    Alert.alert('删除收货地址', `从地址簿删除「${address.recipient}」的这条收货地址？`, [
      { text: '保留', style: 'cancel' },
      {
        text: '删除', style: 'destructive',
        onPress: () => void updateAddress(() => onRemoveAddress(address.id), '暂时无法删除收货地址，请重试。'),
      },
    ]);
  }

  function changeField(field: 'recipient' | 'phone' | 'detail', value: string) {
    setDraft((current) => current ? { ...current, [field]: value } : current);
    setFailure(null);
  }

  const title = draft
    ? (draft.id ? '编辑地址' : '添加地址')
    : (mode === 'checkout' ? '选择收货地址' : '收货地址');

  return (
    <View style={orderStyles.screen}>
      <OrderScreenHeader title={title} onBack={editing ? closeEditor : onBack} disabled={busy} />
      <ScrollView ref={scroll} style={orderStyles.scroll} contentContainerStyle={orderStyles.content} keyboardShouldPersistTaps="handled">
        {draft ? (
          <>
            <Text style={orderStyles.supporting}>模拟下单可使用测试收货信息。</Text>
            <OrderInput
              label="收件人" value={draft.recipient} error={errors.recipient}
              onChangeText={(value) => changeField('recipient', value)}
              maxLength={MAX_DELIVERY_RECIPIENT_LENGTH} editable={!busy}
              returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => phoneInput.current?.focus()}
            />
            <OrderInput
              inputRef={phoneInput} label="联系电话" value={draft.phone} error={errors.phone}
              onChangeText={(value) => changeField('phone', value)} keyboardType="phone-pad"
              maxLength={32} editable={!busy} returnKeyType="next" submitBehavior="submit"
              onSubmitEditing={() => detailInput.current?.focus()}
            />
            <OrderInput
              inputRef={detailInput} label="详细地址" value={draft.detail} error={errors.detail}
              onChangeText={(value) => changeField('detail', value)} multiline
              placeholder="地区、街道与门牌号" maxLength={MAX_DELIVERY_DETAIL_LENGTH} editable={!busy}
            />
            {failure && <Text accessibilityLiveRegion="polite" style={orderStyles.feedback}>{failure}</Text>}
            <OrderButton label={busy ? '正在保存…' : '保存地址'} onPress={() => void save()} busy={busy} />
          </>
        ) : (
          <>
            {addresses.length === 0 && (
              <StateView
                kind="empty"
                icon="pin"
                title="还没有收货地址"
                body="添加后可用于模拟下单。"
                actionLabel="添加收货地址"
                onAction={() => openEditor()}
              />
            )}
            {addresses.map((address) => {
              const isDefault = defaultAddressId === address.id;
              const isSelected = mode === 'checkout' && selectedAddressId === address.id;
              return (
                <View key={address.id} style={[orderStyles.panel, styles.card, isSelected && styles.activeCard]}>
                  <View style={styles.addressInfo}>
                    <OrderAddress address={address} />
                    {(isDefault || isSelected) && (
                      <Text style={styles.addressStatus}>{isSelected ? '当前选择' : '默认地址'}</Text>
                    )}
                  </View>
                  {mode === 'checkout' && (
                    <OrderButton label={isSelected ? '保持此地址' : '使用此地址'} onPress={() => onSelectAddress(address.id)} disabled={busy} />
                  )}
                  <View style={styles.actions}>
                    {!isDefault && (
                      <Pressable
                        accessibilityRole="button" accessibilityLabel={`设为默认地址，${address.recipient}，${address.detail}`}
                        disabled={busy} style={styles.action} onPress={() => void updateAddress(
                          () => onSetDefaultAddress(address.id), '暂时无法设置默认地址，请重试。',
                        )}
                      >
                        <Text style={styles.actionLabel}>设为默认</Text>
                      </Pressable>
                    )}
                    <Pressable
                      accessibilityRole="button" accessibilityLabel={`编辑地址，${address.recipient}，${address.detail}`}
                      disabled={busy} style={styles.action} onPress={() => openEditor(address)}
                    >
                      <Text style={styles.actionLabel}>编辑</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button" accessibilityLabel={`删除地址，${address.recipient}，${address.detail}`}
                      disabled={busy} style={styles.action} onPress={() => remove(address)}
                    >
                      <Text style={styles.removeLabel}>删除</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
            {failure && <Text accessibilityLiveRegion="polite" style={orderStyles.feedback}>{failure}</Text>}
            {addresses.length > 0 && (
              <OrderButton label={busy ? '正在更新地址…' : '添加收货地址'} onPress={() => openEditor()} busy={busy} />
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 16,
    gap: 10,
  },
  activeCard: {
    borderColor: COLORS.goldInk,
  },
  addressInfo: {
    gap: 8,
  },
  addressStatus: {
    color: COLORS.goldInk,
    fontSize: 14,
    fontWeight: '700',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  action: {
    minWidth: LAYOUT.minTouchTarget,
    minHeight: LAYOUT.minTouchTarget,
    paddingVertical: 4,
    justifyContent: 'center',
  },
  actionLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  removeLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.danger,
  },
});

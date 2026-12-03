import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator, Keyboard, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AccountActivitySections, { type AccountActivitySectionsProps } from '../components/AccountActivitySections';
import AppLineIcon from '../components/AppLineIcon';
import { Pressable } from '../components/pressable';
import { AppButton } from '../components/ui';
import { MAX_PROFILE_NAME_LENGTH, normalizeNewProfileName } from '../orders/orderLogic';
import { COLORS, LAYOUT } from '../theme/tokens';

type AccountScreenProps = Omit<AccountActivitySectionsProps, 'commerceReady' | 'disabled' | 'signedIn' | 'onSignOut'> & {
  profileName: string;
  storageStatus: 'loading' | 'ready' | 'error';
  onRetry: () => void;
  onSaveProfileName: (name: string) => Promise<boolean>;
  user: { id: string; username: string } | null;
  accountStatus: 'loading' | 'guest' | 'signed-in';
  accountBusy: boolean;
  restorePending: boolean;
  onRetrySession: () => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
  active: boolean;
};

export default function AccountScreen({
  profileName, storageStatus, onRetry, onSaveProfileName, user, accountStatus, accountBusy, restorePending,
  onRetrySession, onOpenAuth, onSignOut, active, ...activityProps
}: AccountScreenProps) {
  const insets = useSafeAreaInsets();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<'saved' | 'failed' | 'invalid' | null>(null);
  const savingRef = useRef(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const dockPadding = Math.max(LAYOUT.floatingDockClearance, LAYOUT.floatingDockHeight + insets.bottom + 24);
  const loading = accountStatus === 'loading';
  const profileReady = !loading && storageStatus === 'ready';
  const accountDisabled = accountBusy || loading || saving;
  const name = profileName || user?.username || '访客用户';
  const identity = user ? (profileName ? `账号 ${user.username}` : '已登录') : '访客可直接试戴和收藏';
  const nicknameAction = profileName ? '编辑昵称' : '设置昵称';

  useEffect(() => {
    if (!active && !saving) {
      setEditing(false);
      setDraft('');
      setFeedback(null);
    }
  }, [active, saving]);

  function beginEditing() {
    if (accountDisabled || !profileReady) return;
    setDraft(profileName);
    setFeedback(null);
    setEditing(true);
    scrollRef.current?.scrollTo({ y: 0 });
  }

  function cancelEditing() {
    if (savingRef.current) return;
    Keyboard.dismiss();
    setEditing(false);
    setFeedback(null);
  }

  async function saveNickname() {
    if (savingRef.current || accountDisabled || !profileReady) return;
    const nickname = normalizeNewProfileName(draft);
    if (nickname === null) {
      setFeedback('invalid');
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setFeedback(null);
    try {
      if (await onSaveProfileName(nickname)) {
        Keyboard.dismiss();
        setEditing(false);
        setFeedback('saved');
      } else {
        setFeedback('failed');
      }
    } catch {
      setFeedback('failed');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <View style={styles.screen}>
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: dockPadding }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.profileCard}>
          {loading ? (
            <View style={styles.profileRow}>
              <ActivityIndicator color={COLORS.gold} />
              <Text accessibilityLiveRegion="polite" style={styles.profileDetail}>正在恢复登录状态…</Text>
            </View>
          ) : editing ? (
            <>
              <Text accessibilityRole="header" style={styles.profileName}>编辑昵称</Text>
              <TextInput
                accessibilityLabel="昵称"
                autoFocus
                editable={!accountDisabled}
                maxLength={MAX_PROFILE_NAME_LENGTH}
                onChangeText={(value) => {
                  setDraft(value);
                  setFeedback(null);
                }}
                onSubmitEditing={() => void saveNickname()}
                placeholder="输入昵称"
                placeholderTextColor={COLORS.onStageMuted}
                returnKeyType="done"
                style={styles.input}
                value={draft}
              />
              <Text style={styles.profileDetail}>
                {user ? '留空时显示用户名。' : '留空时显示访客。'}
              </Text>
              {feedback === 'failed' && (
                <Text accessibilityLiveRegion="polite" style={styles.formFeedback}>昵称保存失败，请重试。</Text>
              )}
              {feedback === 'invalid' && (
                <Text accessibilityLiveRegion="polite" style={styles.formFeedback}>
                  请输入单行昵称，最多 {MAX_PROFILE_NAME_LENGTH} 个字符。
                </Text>
              )}
              <View style={styles.profileActions}>
                <ProfileButton label="取消" onPress={cancelEditing} disabled={saving} />
                <ProfileButton
                  label={saving ? '正在保存…' : '保存昵称'}
                  onPress={() => void saveNickname()}
                  disabled={accountDisabled || !profileReady}
                  busy={saving}
                  primary
                />
              </View>
            </>
          ) : (
            <>
              <View style={styles.profileRow}>
                <View style={styles.profileAvatar}>
                  <View style={styles.profileRing} pointerEvents="none" />
                  <View style={styles.profileIcon}>
                    <AppLineIcon name="user" color={COLORS.gold} size={21} />
                  </View>
                </View>
                <View style={styles.profileCopy}>
                  <Text accessibilityRole="header" style={styles.profileName}>{name}</Text>
                  <Text style={styles.profileDetail}>{identity}</Text>
                </View>
              </View>
              {(!user || profileReady) && (
                <View style={[styles.profileActions, user && styles.signedInActions]}>
                  {!user && (
                    <ProfileButton
                      label={accountBusy ? '正在处理…' : '登录或注册'}
                      onPress={onOpenAuth}
                      disabled={accountDisabled}
                      busy={accountBusy}
                      primary
                    />
                  )}
                  {profileReady && (
                    <ProfileButton label={nicknameAction} onPress={beginEditing} disabled={accountDisabled} />
                  )}
                </View>
              )}
            </>
          )}
        </View>

        {restorePending && !loading && !user && (
          <View style={styles.restoreNotice}>
            <View style={styles.restoreRow}>
              <AppLineIcon name="info" color={COLORS.goldInk} size={17} />
              <Text accessibilityLiveRegion="polite" style={styles.restoreText}>暂时无法恢复上次登录</Text>
            </View>
            <View style={styles.restoreActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="重试恢复登录"
                accessibilityState={{ disabled: accountDisabled, busy: accountBusy }}
                disabled={accountDisabled}
                onPress={onRetrySession}
                style={[styles.noticeAction, accountDisabled && styles.disabled]}
              >
                <Text style={styles.noticeActionLabel}>{accountBusy ? '恢复中…' : '重试'}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: accountDisabled }}
                disabled={accountDisabled}
                onPress={onSignOut}
                style={[styles.noticeAction, accountDisabled && styles.disabled]}
              >
                <Text style={[styles.noticeActionLabel, styles.destructive]}>清除上次登录</Text>
              </Pressable>
            </View>
          </View>
        )}

        {storageStatus === 'loading' && !loading && (
          <Text accessibilityLiveRegion="polite" style={styles.secondary}>正在读取本机资料…</Text>
        )}
        {storageStatus === 'error' && (
          <View style={styles.storageNotice}>
            <Text accessibilityLiveRegion="polite" style={styles.restoreText}>暂时无法读取本机资料</Text>
            <Pressable accessibilityRole="button" onPress={onRetry} style={styles.noticeAction}>
              <Text style={styles.noticeActionLabel}>重新读取</Text>
            </Pressable>
          </View>
        )}
        {feedback === 'saved' && (
          <Text accessibilityLiveRegion="polite" style={styles.secondary}>昵称已保存</Text>
        )}

        {!loading && (
          <AccountActivitySections
            {...activityProps}
            commerceReady={profileReady}
            disabled={accountDisabled}
            signedIn={user !== null}
            onSignOut={onSignOut}
          />
        )}
      </ScrollView>
    </View>
  );
}

function ProfileButton({ label, onPress, disabled, primary, busy }: {
  label: string;
  onPress: () => void;
  disabled: boolean;
  primary?: boolean;
  busy?: boolean;
}) {
  return (
    <AppButton
      label={label}
      onPress={onPress}
      disabled={disabled}
      busy={busy}
      tone="dark"
      variant={primary ? 'primary' : 'ghost'}
      style={styles.profileButton}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.canvas },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 12, gap: 12 },
  profileCard: {
    padding: 16,
    borderRadius: 18,
    backgroundColor: COLORS.ink,
    gap: 14,
  },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  profileAvatar: {
    width: 53,
    height: 53,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileRing: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 27,
    borderWidth: 1,
    borderColor: COLORS.gold,
    opacity: 0.35,
  },
  profileIcon: {
    width: 43,
    height: 43,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.lineOnStageStrong,
    backgroundColor: COLORS.stageAccentSurface,
  },
  profileCopy: { flex: 1, gap: 3 },
  profileName: { color: COLORS.onStage, fontSize: 22, fontWeight: '800' },
  profileDetail: { color: COLORS.onStageMuted, fontSize: 13, lineHeight: 19 },
  profileActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  signedInActions: { alignSelf: 'flex-start' },
  profileButton: {
    flexBasis: 108,
    flexGrow: 1,
  },
  input: {
    minHeight: LAYOUT.minTouchTarget,
    borderColor: COLORS.gold,
    borderWidth: 1,
    borderRadius: 12,
    color: COLORS.onStage,
    fontSize: 16,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  formFeedback: { color: COLORS.gold, fontSize: 13, lineHeight: 19 },
  restoreNotice: {
    backgroundColor: COLORS.noticeSurface,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingTop: 3,
  },
  restoreRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  restoreActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  storageNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    paddingHorizontal: 12,
    gap: 8,
  },
  restoreText: {
    flexBasis: 102,
    flexGrow: 1,
    color: COLORS.ink,
    fontSize: 13,
    lineHeight: 19,
    paddingVertical: 7,
  },
  noticeAction: {
    minWidth: LAYOUT.minTouchTarget,
    minHeight: LAYOUT.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    flexShrink: 1,
  },
  noticeActionLabel: { color: COLORS.goldInk, fontSize: 13, fontWeight: '700' },
  secondary: { color: COLORS.inkMuted, fontSize: 13, lineHeight: 19, flexShrink: 1 },
  destructive: { color: COLORS.danger },
  disabled: { opacity: 0.6 },
});

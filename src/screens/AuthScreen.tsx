import { useRef, useState, type ComponentRef } from 'react';
import { Keyboard, ScrollView, StyleSheet, Text, View, type TextInput } from 'react-native';

import {
  ACCOUNT_PASSWORD_MAX_LENGTH,
  ACCOUNT_USERNAME_MAX_LENGTH,
  isValidAccountPassword,
  isValidAccountUsername,
  type AccountResult,
} from '../account/AccountContext';
import { OrderButton, OrderInput, OrderScreenHeader, orderStyles } from '../components/OrderScreenParts';
import { Pressable } from '../components/pressable';
import { COLORS, LAYOUT } from '../theme/tokens';

type AuthScreenProps = {
  configured: boolean;
  busy: boolean;
  onBack: () => void;
  onSignIn: (username: string, password: string) => Promise<AccountResult>;
  onRegister: (username: string, password: string) => Promise<AccountResult>;
};

const authMessages: Record<Exclude<AccountResult, 'ok'>, string> = {
  'invalid-credentials': '用户名或密码不正确，请核对后再试。',
  'username-taken': '此用户名已被使用，请换一个，或登录已有账号。',
  'invalid-input': '请核对用户名和密码的填写要求。',
  unavailable: '暂时无法连接账号服务，请稍后重试。',
  busy: '正在处理上一次操作，请稍候。',
};

export default function AuthScreen({ configured, busy, onBack, onSignIn, onRegister }: AuthScreenProps) {
  const [registering, setRegistering] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submission = useRef(false);
  const passwordInput = useRef<ComponentRef<typeof TextInput>>(null);
  const confirmationInput = useRef<ComponentRef<typeof TextInput>>(null);

  const blocked = busy || submitting;
  const usernameError = attempted && !isValidAccountUsername(username)
    ? '用户名需为 3–24 个字符，以英文字母或数字开头，可用 . _ -。' : undefined;
  const passwordError = attempted && !isValidAccountPassword(password)
    ? '请输入 8–128 个字符的密码，密码不能全为空格。' : undefined;
  const confirmationError = attempted && registering && confirmation !== password
    ? '两次输入的密码不一致。' : undefined;

  async function submit() {
    if (!configured || busy || submission.current) return;
    setAttempted(true);
    setNotice(null);
    if (!isValidAccountUsername(username) || !isValidAccountPassword(password)
      || (registering && confirmation !== password)) return;

    submission.current = true;
    setSubmitting(true);
    Keyboard.dismiss();
    try {
      const result = await (registering ? onRegister : onSignIn)(username, password);
      if (result !== 'ok') setNotice(authMessages[result]);
    } catch {
      setNotice(authMessages.unavailable);
    } finally {
      submission.current = false;
      setSubmitting(false);
    }
  }

  function changeMode() {
    if (submission.current || busy) return;
    setRegistering((previous) => !previous);
    setPassword('');
    setConfirmation('');
    setShowPassword(false);
    setAttempted(false);
    setNotice(null);
  }

  return (
    <View style={orderStyles.screen}>
      <OrderScreenHeader title={registering ? '注册账号' : '登录账号'} onBack={onBack} disabled={blocked} />
      <ScrollView
        style={orderStyles.scroll}
        contentContainerStyle={orderStyles.content}
        keyboardShouldPersistTaps="handled"
      >
        {!configured && (
          <Text accessibilityLiveRegion="polite" style={orderStyles.supporting}>
            账号服务暂未配置。你可以返回并继续以访客身份使用。
          </Text>
        )}
        <OrderInput
          label="用户名" value={username} error={usernameError}
          onChangeText={(value) => { setUsername(value); setNotice(null); }}
          autoCapitalize="none" autoCorrect={false} autoComplete="username"
          maxLength={ACCOUNT_USERNAME_MAX_LENGTH} returnKeyType="next" submitBehavior="submit"
          onSubmitEditing={() => passwordInput.current?.focus()}
          editable={configured && !blocked}
        />
        <View style={styles.credential}>
          <OrderInput
            inputRef={passwordInput} label="密码" value={password} error={passwordError}
            onChangeText={(value) => { setPassword(value); setNotice(null); }}
            autoCapitalize="none" autoCorrect={false} autoComplete={registering ? 'new-password' : 'current-password'}
            secureTextEntry={!showPassword} maxLength={ACCOUNT_PASSWORD_MAX_LENGTH}
            returnKeyType={registering ? 'next' : 'done'} submitBehavior={registering ? 'submit' : 'blurAndSubmit'}
            onSubmitEditing={() => registering ? confirmationInput.current?.focus() : void submit()}
            editable={configured && !blocked}
          />
          <Pressable
            accessibilityRole="button" disabled={blocked || !configured}
            onPress={() => setShowPassword((previous) => !previous)} style={styles.visibilityButton}
          >
            <Text style={styles.visibilityLabel}>{showPassword ? '隐藏密码' : '显示密码'}</Text>
          </Pressable>
        </View>
        {registering && (
          <OrderInput
            inputRef={confirmationInput} label="再次输入密码" value={confirmation} error={confirmationError}
            onChangeText={(value) => { setConfirmation(value); setNotice(null); }}
            autoCapitalize="none" autoCorrect={false} secureTextEntry={!showPassword}
            maxLength={ACCOUNT_PASSWORD_MAX_LENGTH} returnKeyType="done"
            onSubmitEditing={() => void submit()} editable={configured && !blocked}
          />
        )}
        {registering && !attempted && (
          <Text style={orderStyles.supporting}>用户名使用 3–24 个英文字母、数字或 . _ -。密码使用 8–128 个字符。</Text>
        )}
        {notice && <Text accessibilityLiveRegion="polite" style={orderStyles.feedback}>{notice}</Text>}
        <OrderButton
          label={blocked ? (registering ? '正在注册…' : '正在登录…') : (registering ? '注册并登录' : '登录')}
          onPress={() => void submit()} busy={blocked} disabled={!configured}
        />
        <OrderButton
          label={registering ? '已有账号？去登录' : '还没有账号？去注册'}
          onPress={changeMode} disabled={blocked || !configured} secondary
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  credential: {
    gap: 2,
  },
  visibilityButton: {
    alignSelf: 'flex-start',
    justifyContent: 'center',
    minHeight: LAYOUT.minTouchTarget,
    minWidth: LAYOUT.minTouchTarget,
  },
  visibilityLabel: {
    color: COLORS.goldInk,
    fontSize: 15,
    fontWeight: '700',
  },
});

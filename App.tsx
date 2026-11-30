import { useEffect, useRef, useState } from 'react';
import { useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, BackHandler, Button, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import IrisFit, { type TryOnResult } from './modules/iris-fit/src/IrisFitModule';
import FrontCamera from './src/components/FrontCamera';
import PhotoCompare from './src/components/PhotoCompare';
import { discardCachedPhoto } from './src/tryOnInput';

const fixtures = [
  { label: '试戴样张', uri: 'asset:///irisfit/fixtures/sample_face.png' },
  { label: '无脸对照', uri: 'asset:///irisfit/fixtures/no_face.png' },
];

const lenses = [
  { id: 'gray', label: '灰色镜片' },
  { id: 'brown', label: '棕色镜片' },
] as const;

type LensId = (typeof lenses)[number]['id'];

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

export default function App() {
  const [result, setResult] = useState<TryOnResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [lens, setLens] = useState<LensId>('gray');
  const [notice, setNotice] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [inputBusy, setInputBusy] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const photoUri = useRef<string | null>(null);
  const requestId = useRef(0);
  const mounted = useRef(false);
  const choosingInput = useRef(false);
  const inputStarted = useRef(false);
  const imageTiming = useRef<{ uri: string; startedAt: number } | null>(null);

  useEffect(() => {
    mounted.current = true;
    let active = true;

    void ImagePicker.getPendingResultAsync().then((pending) => {
      if (!pending) return;
      if ('canceled' in pending) {
        if (pending.canceled) return;
        const uri = pending.assets[0].uri;
        if (active && !inputStarted.current) choosePhoto(uri);
        else discardCachedPhoto(uri);
      } else if (active && !inputStarted.current) {
        setNotice('无法恢复相册照片，请重新选图。');
      }
    }).catch(() => {
      if (active && !inputStarted.current) setNotice('无法恢复相册照片，请重新选图。');
    });

    return () => {
      active = false;
      mounted.current = false;
      requestId.current += 1;
      void releasePhoto(photoUri.current);
      photoUri.current = null;
    };
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (cameraOpen) {
        setCameraOpen(false);
        return true;
      }
      if (!photoUri.current) return false;
      endTryOn();
      return true;
    });
    return () => subscription.remove();
  }, [cameraOpen]);

  function endTryOn(message: string | null = null) {
    requestId.current += 1;
    imageTiming.current = null;
    const previous = photoUri.current;
    photoUri.current = null;
    setResult(null);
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
    setResult(next);
    setLens(lensId);
    setLoading(false);
  }

  function choosePhoto(uri: string) {
    if (!mounted.current) {
      discardCachedPhoto(uri);
      return;
    }
    inputStarted.current = true;
    const previous = photoUri.current;
    photoUri.current = uri;
    if (previous !== uri) setResult(null);
    void render(uri, 'gray', previous);
  }

  async function chooseFromGallery() {
    if (choosingInput.current) return;
    inputStarted.current = true;
    choosingInput.current = true;
    setInputBusy(true);
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
      });
      if (!picked.canceled) choosePhoto(picked.assets[0].uri);
    } catch {
      if (mounted.current) endTryOn('无法打开相册，请重试。');
    } finally {
      choosingInput.current = false;
      if (mounted.current) setInputBusy(false);
    }
  }

  async function openCamera() {
    if (choosingInput.current) return;
    inputStarted.current = true;
    choosingInput.current = true;
    setInputBusy(true);
    try {
      const permission = cameraPermission?.granted ? cameraPermission : await requestCameraPermission();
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
      console.info(`IrisFitTryOn status=ok firstImageMs=${Math.round(performance.now() - timing.startedAt)}`);
    }
  }

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.container}>
          {cameraOpen ? (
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
          ) : (
            <>
              <Text accessibilityRole="header" style={styles.title}>照片试戴</Text>
              <View style={styles.controls}>
                <Button title="从相册选图" disabled={inputBusy} onPress={() => void chooseFromGallery()} />
                <Button title="前摄拍照" disabled={inputBusy} onPress={() => void openCamera()} />
              </View>
              {__DEV__ && (
                <View style={styles.controls}>
                  {fixtures.map(({ label, uri }) => (
                    <Button key={uri} title={label} disabled={inputBusy} onPress={() => choosePhoto(uri)} />
                  ))}
                </View>
              )}
              <View style={styles.canvas}>
                {result?.status === 'ok' && (
                  <PhotoCompare key={result.originalUri} photo={result} onPreviewLoad={previewLoaded} />
                )}
                {loading && (
                  <View style={styles.progress} pointerEvents="none">
                    <ActivityIndicator accessibilityLabel="正在处理照片" />
                  </View>
                )}
                {!loading && (notice || (result && result.status !== 'ok')) && (
                  <Text accessibilityLiveRegion="polite" style={styles.message}>
                    {notice ?? (result && result.status !== 'ok' ? failureMessage(result) : null)}
                  </Text>
                )}
              </View>
              {result?.status === 'ok' && (
                <View style={styles.controls}>
                  {lenses.map(({ id, label }) => (
                    <Pressable
                      key={id}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: lens === id }}
                      onPress={() => {
                        if (photoUri.current) void render(photoUri.current, id);
                      }}
                      style={[styles.lens, lens === id && styles.lensSelected]}
                    >
                      <Text style={styles.lensLabel}>{label}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
              {(loading || result) && <Button title="结束试戴" onPress={() => endTryOn()} />}
            </>
          )}
          <StatusBar style="dark" />
        </SafeAreaView>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  container: { flex: 1, alignItems: 'center', gap: 12, padding: 20, backgroundColor: '#fff' },
  title: { fontSize: 28, fontWeight: '700', color: '#162125' },
  controls: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  canvas: {
    flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center',
    overflow: 'hidden', borderRadius: 12, backgroundColor: '#f3f5f6',
  },
  progress: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center', justifyContent: 'center', backgroundColor: '#f3f5f680',
  },
  message: { color: '#33434a', padding: 20, textAlign: 'center' },
  lens: { borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: '#f3f5f6' },
  lensSelected: { backgroundColor: '#d7e9eb' },
  lensLabel: { color: '#162125', fontWeight: '600' },
});

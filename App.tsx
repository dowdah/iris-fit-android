import { useEffect, useRef, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Button, Image, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import IrisFit, { type TryOnResult } from './modules/iris-fit/src/IrisFitModule';
import SegmentedControl from './src/components/segmented-control';

const fixtures = [
  { label: '试戴样张', uri: 'asset:///irisfit/fixtures/sample_face.png' },
  { label: '无脸对照', uri: 'asset:///irisfit/fixtures/no_face.png' },
];

const views = ['原图', '试戴'];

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

export default function App() {
  const [result, setResult] = useState<TryOnResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedView, setSelectedView] = useState(1);
  const requestId = useRef(0);
  const imageTiming = useRef<{ uri: string; startedAt: number } | null>(null);
  const { width } = useWindowDimensions();

  useEffect(() => () => {
    requestId.current += 1;
    void IrisFit.clearTryOnSession().catch(() => {});
  }, []);

  async function tryOn(photoUri: string) {
    const id = ++requestId.current;
    const startedAt = performance.now();
    imageTiming.current = null;
    setSelectedView(1);
    setResult(null);
    setLoading(true);

    let next: TryOnResult;
    try {
      next = await IrisFit.renderTryOn(photoUri, 'gray');
    } catch {
      next = { status: 'error', code: 'module-unavailable' };
    }
    if (id !== requestId.current) return;
    if (__DEV__ && next.status === 'ok') {
      imageTiming.current = { uri: next.previewUri, startedAt };
    }
    setResult(next);
    setLoading(false);
  }

  const imageUri = result?.status === 'ok'
    ? (selectedView === 0 ? result.originalUri : result.previewUri)
    : null;

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.container}>
          <Text accessibilityRole="header" style={styles.title}>照片试戴</Text>
          {__DEV__ && (
            <View style={styles.controls}>
              {fixtures.map(({ label, uri }) => (
                <Button key={uri} title={label} onPress={() => void tryOn(uri)} />
              ))}
            </View>
          )}
          <View style={styles.canvas}>
            {loading && <ActivityIndicator accessibilityLabel="正在处理照片" />}
            {imageUri && (
              <Image
                style={styles.image}
                source={{ uri: imageUri }}
                resizeMode="contain"
                accessibilityLabel={selectedView === 0 ? '原图预览' : '试戴预览'}
                onLoad={() => {
                  const timing = imageTiming.current;
                  if (timing?.uri === imageUri) {
                    imageTiming.current = null;
                    console.info(`IrisFitTryOn status=ok firstImageMs=${Math.round(performance.now() - timing.startedAt)}`);
                  }
                }}
              />
            )}
            {result && result.status !== 'ok' && (
              <Text accessibilityLiveRegion="polite" style={styles.message}>
                {failureMessage(result)}
              </Text>
            )}
          </View>
          {imageUri && (
            <SegmentedControl
              currentIndex={selectedView}
              onChange={setSelectedView}
              preset="light"
              width={Math.min(width - 40, 320)}
            >
              {views.map((view) => <Text key={view} style={styles.option}>{view}</Text>)}
            </SegmentedControl>
          )}
          <StatusBar style="dark" />
        </SafeAreaView>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  container: { flex: 1, alignItems: 'center', gap: 16, padding: 20, backgroundColor: '#fff' },
  title: { fontSize: 28, fontWeight: '700', color: '#162125' },
  controls: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 12 },
  canvas: {
    flex: 1,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 12,
    backgroundColor: '#f3f5f6',
  },
  image: { width: '100%', height: '100%' },
  option: { color: '#33434a', fontSize: 16, textAlign: 'center' },
  message: { color: '#33434a', padding: 20, textAlign: 'center' },
});

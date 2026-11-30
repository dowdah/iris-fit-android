import { useEffect, useRef, useState } from 'react';
import { CameraView } from 'expo-camera';
import { Button, StyleSheet, Text, View } from 'react-native';

import { discardCachedPhoto } from '../tryOnInput';

type FrontCameraProps = {
  onCancel: () => void;
  onPhoto: (uri: string) => void;
  onFailure: () => void;
};

export default function FrontCamera({ onCancel, onPhoto, onFailure }: FrontCameraProps) {
  const camera = useRef<CameraView>(null);
  const mounted = useRef(false);
  const inFlight = useRef(false);
  const [ready, setReady] = useState(false);
  const [capturing, setCapturing] = useState(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function capture() {
    if (!camera.current || !ready || inFlight.current) return;
    inFlight.current = true;
    setCapturing(true);
    try {
      const photo = await camera.current.takePictureAsync({ quality: 0.9 });
      if (!mounted.current) {
        discardCachedPhoto(photo?.uri ?? null);
        return;
      }
      if (photo?.uri) onPhoto(photo.uri);
      else onFailure();
    } catch {
      if (mounted.current) onFailure();
    } finally {
      inFlight.current = false;
      if (mounted.current) setCapturing(false);
    }
  }

  return (
    <View style={styles.container}>
      <Text accessibilityRole="header" style={styles.title}>前摄拍照</Text>
      <CameraView
        ref={camera}
        style={styles.preview}
        facing="front"
        mode="picture"
        mirror
        onCameraReady={() => setReady(true)}
        onMountError={onFailure}
      />
      <View style={styles.actions}>
        <Button title="取消" onPress={onCancel} />
        <Button title={capturing ? '正在拍照' : '拍照'} disabled={!ready || capturing} onPress={() => void capture()} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignSelf: 'stretch', gap: 16 },
  title: { fontSize: 22, fontWeight: '700', color: '#162125' },
  preview: { flex: 1, alignSelf: 'stretch' },
  actions: { flexDirection: 'row', justifyContent: 'space-around', gap: 12 },
});

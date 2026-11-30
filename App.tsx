import { useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Button, StyleSheet, Text, View } from 'react-native';

import IrisFit from './modules/iris-fit/src/IrisFitModule';

export default function App() {
  const [kotlinResult, setKotlinResult] = useState('待调用');

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Iris Fit Android</Text>
      <Button title="调用 Kotlin" onPress={() => setKotlinResult(IrisFit.ping())} />
      <Text accessibilityLiveRegion="polite" style={styles.result}>
        {kotlinResult}
      </Text>
      <StatusBar style="dark" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    backgroundColor: '#fff',
  },
  title: {
    color: '#162125',
    fontSize: 28,
    fontWeight: '700',
  },
  result: {
    color: '#33434a',
    fontSize: 16,
  },
});

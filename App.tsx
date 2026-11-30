import { useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Button, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import IrisFit from './modules/iris-fit/src/IrisFitModule';
import SegmentedControl from './src/components/segmented-control';

const options = ['A', 'B'];

export default function App() {
  const [kotlinResult, setKotlinResult] = useState('待调用');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const { width } = useWindowDimensions();

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.container}>
          <Text accessibilityRole="header" style={styles.title}>
            Iris Fit Android
          </Text>
          <Button title="调用 Kotlin" onPress={() => setKotlinResult(IrisFit.ping())} />
          <Text accessibilityLiveRegion="polite" style={styles.result}>
            {kotlinResult}
          </Text>
          <View style={styles.options}>
            <SegmentedControl
              currentIndex={selectedIndex}
              onChange={setSelectedIndex}
              preset="light"
              width={Math.min(width - 48, 320)}
            >
              {options.map((option, index) => (
                <Text
                  key={option}
                  style={[styles.option, index === selectedIndex && styles.selectedOption]}
                >
                  {option}
                </Text>
              ))}
            </SegmentedControl>
            <Text accessibilityLiveRegion="polite" style={styles.result}>
              已选 {options[selectedIndex]}
            </Text>
          </View>
          <StatusBar style="dark" />
        </SafeAreaView>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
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
  options: {
    alignItems: 'center',
  },
  option: {
    color: '#33434a',
    fontSize: 16,
    textAlign: 'center',
  },
  selectedOption: {
    color: '#144b7a',
    fontWeight: '700',
  },
});

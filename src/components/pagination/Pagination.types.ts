import type { StyleProp, ViewProps, ViewStyle } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

export interface PaginationProps extends ViewProps {
  activeIndex: number;
  pageProgress?: SharedValue<number>;
  totalItems: number;
  inactiveColor?: string;
  activeColor?: string;
  dotSize?: number;
  slotWidth?: number;
  availableWidth?: number;
  itemLabels?: readonly string[];
  containerStyle?: StyleProp<ViewStyle>;
  onIndexChange?: (index: number) => void;
}

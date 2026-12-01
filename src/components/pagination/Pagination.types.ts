import type { StyleProp, ViewProps, ViewStyle } from 'react-native';

export interface PaginationProps extends ViewProps {
  activeIndex: number;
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

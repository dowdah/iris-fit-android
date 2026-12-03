import type { StyleProp, TextStyle, ViewStyle } from 'react-native';

export interface INumberFlowProps {
  value: number;
  prefix?: string;
  padStart?: boolean;
  decimals?: number;
  decimalSeparator?: string;
  groupSeparator?: string;
  fontSize?: number;
  color?: string;
  fontWeight?: TextStyle['fontWeight'];
  fontFamily?: string;
  style?: StyleProp<ViewStyle>;
}

export interface IDigitProps {
  value: number;
  place: number;
  active: boolean;
  enter?: boolean;
  fontSize: number;
  color: string;
  fontWeight: TextStyle['fontWeight'];
  fontFamily?: string;
}

export interface ISeparatorProps {
  char: string;
  active: boolean;
  fontSize: number;
  color: string;
  fontWeight: TextStyle['fontWeight'];
  fontFamily?: string;
}

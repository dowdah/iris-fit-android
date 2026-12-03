import type { TextStyle } from 'react-native';

const PALETTE = {
  canvas: '#F7F6F3',
  surface: '#FFFFFF',
  surfaceMuted: '#EFECE6',
  surfaceWarm: '#ECE7DF',
  stage: '#171615',
  stageRaised: '#23211F',
  stageAccentSurface: '#2E2820',
  ink: '#181716',
  inkMuted: '#5A5651',
  onStage: '#FAF8F5',
  onStageMuted: '#BEB8B0',
  gold: '#E8C89B',
  goldInk: '#8A5A32',
  line: '#DCD8D0',
  lineStrong: '#CFC7BA',
  lineOnStage: '#383430',
  lineOnStageStrong: '#726352',
  danger: '#A6342A',
  dangerSurface: '#FBECE9',
  noticeSurface: '#F0E8DC',
  success: '#2F6B4F',
  statusOnline: '#7CE39B',
  statusWarn: '#F0B65B',
  statusError: '#F07167',
  scrim: 'rgba(23,22,21,0.56)',
  glass: 'rgba(255,255,255,0.93)',
} as const;

export const COLORS = PALETTE;

export const RADIUS = {
  sm: 8,
  md: 12,
  control: 14,
  card: 20,
  sheet: 24,
  pill: 999,
} as const;

export const SPACE = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  huge: 32,
  giant: 40,
} as const;

export const CONTROL = {
  touch: 48,
  sm: 36,
  md: 44,
  lg: 52,
  header: 56,
  field: 48,
} as const;

export const ICON = {
  sm: 16,
  md: 20,
  lg: 24,
  xl: 32,
} as const;

export const MOTION = {
  fast: 120,
  base: 180,
  slow: 240,
  reveal: 320,
} as const;

export const OPACITY = {
  disabled: 0.55,
  pressed: 0.9,
} as const;

export const LAYOUT = {
  minTouchTarget: CONTROL.touch,
  floatingDockHeight: 62,
  floatingDockClearance: 108,
  radiusCard: RADIUS.card,
  radiusPill: RADIUS.pill,
  radiusButton: RADIUS.control,
} as const;

export const SPRINGS = {
  snappy: { damping: 20, stiffness: 320, mass: 0.8 },
  bouncy: { damping: 14, stiffness: 240, mass: 0.85 },
  gentle: { damping: 24, stiffness: 180, mass: 1 },
  sheet: { damping: 22, stiffness: 220, mass: 0.9 },
} as const;

export const FONTS = {
  display: 'ArchivoDisplay',
  numeric: 'ArchivoNumeric',
} as const;

export const TYPE = {
  display: { fontSize: 34, lineHeight: 40, fontWeight: '800', letterSpacing: -0.6 },
  headline: { fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.4 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '800', letterSpacing: -0.2 },
  section: { fontSize: 18, lineHeight: 24, fontWeight: '800' },
  body: { fontSize: 15, lineHeight: 22, fontWeight: '500' },
  bodyStrong: { fontSize: 15, lineHeight: 22, fontWeight: '700' },
  caption: { fontSize: 13, lineHeight: 19, fontWeight: '600' },
  micro: { fontSize: 11, lineHeight: 15, fontWeight: '700', letterSpacing: 0.3 },
  numeric: {
    fontSize: 30, lineHeight: 34, fontWeight: '800',
    fontVariant: ['tabular-nums'], fontFamily: FONTS.numeric,
  },
  brand: {
    fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -0.5,
    fontFamily: FONTS.display,
  },
} satisfies Record<string, TextStyle>;
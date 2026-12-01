import type { WithSpringConfig } from 'react-native-reanimated';

import { COLORS, LAYOUT } from '../../theme/tokens';

const CHIP_HEIGHT = LAYOUT.minTouchTarget;
const CHIP_PADDING_X = 16;
const GROUP_GAP = 10;
const PRESS_SCALE = 0.94;
const ACTIVE_SCALE = 1.03;

const DEFAULT_SPRING: WithSpringConfig = {
  damping: 16,
  stiffness: 260,
  mass: 0.75,
  overshootClamping: false,
};

const PRESS_SPRING: WithSpringConfig = {
  damping: 20,
  stiffness: 380,
  mass: 0.45,
};

const CHIP_THEME = {
  activeBg: COLORS.darkStageBg,
  inactiveBg: COLORS.lightCardBg,
  activeBorder: COLORS.darkStageBg,
  inactiveBorder: COLORS.lightCardBorder,
  activeLabel: COLORS.darkTextPrimary,
  inactiveLabel: COLORS.lightTextSecondary,
  activeBadgeBg: COLORS.darkAccentSurface,
  inactiveBadgeBg: COLORS.lightSurfaceMuted,
  activeBadgeText: COLORS.darkAccent,
  inactiveBadgeText: COLORS.lightTextSecondary,
} as const;

export {
  ACTIVE_SCALE,
  CHIP_HEIGHT,
  CHIP_PADDING_X,
  CHIP_THEME,
  DEFAULT_SPRING,
  GROUP_GAP,
  PRESS_SCALE,
  PRESS_SPRING,
};

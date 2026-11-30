export const COLORS = {
  // Dark Obsidian Stage (used for hero showcase cards and detail lens stage)
  darkStageBg: '#0E1316',
  darkCardBg: '#161E23',
  darkCardBorder: '#2C3A42',
  darkTextPrimary: '#F5F8FA',
  darkTextSecondary: '#B6C5CC',
  darkAccent: '#22C3CF',
  darkAccentSurface: '#1B3A40',

  // Warm Paper Light Surface (used for main scrollable pages, light cards, and cart)
  lightBg: '#F4F2EE',
  lightCardBg: '#FFFFFF',
  lightCardBorder: '#CBD4D8',
  lightSurfaceMuted: '#E9ECEB',
  lightTextPrimary: '#141C20',
  lightTextSecondary: '#4B5A61',
  lightAccent: '#0F5E66',
  lightAccentSoft: '#DCEEEF',

  // Semantic accents
  dangerText: '#9E2F28',
  dangerBg: '#F8E7E5',
  dockGlassBg: '#FFFFFFEB',
  dockPillBg: '#141C20',
  dockPillText: '#FFFFFF',
  toastBg: '#11181C',
  toastBorder: '#2C3A42',
} as const;

export const LAYOUT = {
  minTouchTarget: 44,
  floatingDockHeight: 62,
  floatingDockClearance: 108,
  radiusCard: 20,
  radiusPill: 999,
  radiusButton: 14,
} as const;

export const SPRINGS = {
  snappy: { damping: 20, stiffness: 320, mass: 0.8 },
  bouncy: { damping: 14, stiffness: 240, mass: 0.85 },
  gentle: { damping: 24, stiffness: 180, mass: 1 },
} as const;

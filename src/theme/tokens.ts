export const COLORS = {
  // Warm Obsidian Stage (hero carousel cards, detail showcase, try-on product dock)
  darkStageBg: '#171615',
  darkCardBg: '#23211F',
  darkCardBorder: '#383430',
  darkTextPrimary: '#FAF8F5',
  darkTextSecondary: '#BEB8B0',
  darkAccent: '#E8C89B',
  darkAccentSurface: '#2E2820',
  darkCtaBg: '#FAF8F5',
  darkCtaText: '#171615',

  // Warm Alabaster Light Surface (main scrollable pages, light cards, cart)
  lightBg: '#F7F6F3',
  lightCardBg: '#FFFFFF',
  lightCardBorder: '#DCD8D0',
  lightSurfaceMuted: '#EFECE6',
  lightTextPrimary: '#181716',
  lightTextSecondary: '#5A5651',
  lightAccent: '#181716',
  lightAccentWarm: '#8A5A32',
  lightAccentSoft: '#ECE7DF',

  // Semantic accents
  dangerText: '#A6342A',
  dangerBg: '#FBECE9',
  dockGlassBg: '#FFFFFFEE',
  dockPillBg: '#181716',
  dockPillText: '#FAF8F5',
  toastBg: '#181716',
  toastBorder: '#383430',
} as const;

export const LAYOUT = {
  minTouchTarget: 48,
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

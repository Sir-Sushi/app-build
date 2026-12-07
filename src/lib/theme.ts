// "Console + Paper Glass": a warm device body, black display, pressable keys, signal orange,
// hairline grid, check marks, liquid glass. See DESIGN.md.

export const paper = {
  body: '#E7E5E0', // screen ground (device body)
  panel: '#F4F2EE', // raised panel
  key: '#FBFAF7', // light key face
  keyEdge: '#CDCAC3', // light key's bottom edge
  hair: '#CFCCC5', // hairline rules
  mute: '#66635D', // secondary text (4.7:1 on body)
  faint: '#A6A39C', // done / disabled text (decorative only)
  ink: '#1C1C1B', // primary text, section rules
  black: '#161616', // display + black keys
  blackEdge: '#000000',
  displayText: '#F2F0EA',
  displayMute: '#8C8A84',
  displayFace: '#121212', // the black face inside the glass case
  displayTrack: '#3A3936', // unlit bars and tracks on the black display
};

export const orange = { top: '#F26430', base: '#EE5A24', bottom: '#D4460E', edge: '#B23C10', soft: '#FFE0D2' };

export const colors = {
  label: paper.ink,
  secondaryLabel: paper.mute,
  tertiaryLabel: paper.faint,
  separator: paper.hair,
  background: paper.body,
  card: paper.key,
  fill: paper.hair,
  accent: orange.base,
  danger: '#D93A1E',
  success: orange.base,
};

export const font = {
  title: 'InterTight_600SemiBold',
  medium: 'InterTight_500Medium',
  bold: 'InterTight_700Bold',
  caps: 'SpaceGrotesk_500Medium',
  capsBold: 'SpaceGrotesk_700Bold',
  dot: 'Doto_900Black',
};

export const type = {
  title: { fontFamily: font.title, fontSize: 52, lineHeight: 56, letterSpacing: -1.6, color: paper.ink },
  section: { fontFamily: font.title, fontSize: 17, color: paper.ink },
  item: { fontFamily: font.title, fontSize: 16, color: paper.ink },
  body: { fontFamily: font.medium, fontSize: 15, color: paper.ink },
  small: { fontFamily: font.medium, fontSize: 13, color: paper.mute },
  caps: { fontFamily: font.caps, fontSize: 11, letterSpacing: 1.5, textTransform: 'uppercase' as const, color: paper.mute },
  time: { fontFamily: font.capsBold, fontSize: 14, fontVariant: ['tabular-nums' as const] },
};

/** Key faces (gradient + pressable bottom edge). */
export const keys = {
  light: {
    backgroundImage: `linear-gradient(180deg, #FFFFFF, #F1EFEA)`,
    boxShadow: `inset 0 1px 0 #FFFFFF, 0 3px 0 ${paper.keyEdge}, 0 8px 14px rgba(0,0,0,0.12)`,
  },
  black: {
    backgroundImage: `linear-gradient(180deg, #2E2E2D, #1B1B1A)`,
    boxShadow: `inset 0 1px 0 rgba(255,255,255,0.12), 0 3px 0 #000000, 0 8px 14px rgba(0,0,0,0.22)`,
  },
  orange: {
    backgroundImage: `linear-gradient(180deg, ${orange.top}, ${orange.bottom})`,
    boxShadow: `inset 0 1px 0 rgba(255,255,255,0.35), 0 3px 0 ${orange.edge}, 0 8px 16px rgba(238,90,36,0.35)`,
  },
};
export type KeyTone = keyof typeof keys;
export const keyText = {
  light: { title: paper.ink, sub: paper.mute },
  black: { title: paper.displayText, sub: '#B9B6AF' },
  orange: { title: '#FFFFFF', sub: orange.soft },
};

/** School lesson states (week grid, Today's School tags). Text on each face is ≥4.5:1. */
export const lessonColors = {
  exam: { face: orange.edge, edge: orange.edge, text: '#FFFFFF', sub: '#FFE6DA', label: '#FFFFFF' },
  change: { face: orange.soft, edge: orange.edge, text: paper.ink, sub: '#7A3210', label: orange.edge },
  home: { face: '#DDEFE4', edge: '#2E7D57', text: '#1D5239', sub: '#2B6447', label: '#1D5239' },
  off: { face: 'transparent', edge: paper.faint, text: paper.mute, sub: paper.mute, label: paper.mute },
  normal: { face: paper.key, edge: paper.hair, text: paper.ink, sub: paper.mute, label: paper.mute },
  homework: '#2F5FCF', // badge behind a white book symbol
};

/** Each kind of Day item: its symbol badge (face, symbol colour ≥3:1 on it) and its dot on Today's black display (≥3:1 on it). */
/** Row washes on glass panels: the row on now/next, and a pressed row. */
export const rowTint = { live: 'rgba(238,90,36,0.09)', pressed: 'rgba(0,0,0,0.04)' };

export const kindColors = {
  meal: { face: '#DDEFE4', icon: '#2E7D57', symbol: 'fork.knife', dot: '#3FA36B' },
  workout: { face: '#5B47C9', icon: '#FFFFFF', symbol: 'dumbbell.fill', dot: '#9584F0' },
  homework: { face: lessonColors.homework, icon: '#FFFFFF', symbol: 'book.closed.fill', dot: '#5B84E8' },
  study: { face: orange.edge, icon: '#FFFFFF', symbol: 'graduationcap.fill', dot: '#C2552A' },
  task: { face: paper.key, icon: paper.ink, symbol: 'checklist', dot: '#6E6C67' },
  event: { face: paper.key, icon: paper.ink, symbol: 'calendar', dot: '#6E6C67' },
  supplement: { face: '#A8336F', icon: '#FFFFFF', symbol: 'pills.fill', dot: '#E37BB0' }, // berry: white 6.2:1 on it, dot 6.9:1 on the display, badge 4.9:1 on paper
} as const;

/** Camera screens: a black ground with white text, whatever the camera shows. */
export const camera = { ground: '#000000', text: '#FFFFFF' };

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 32 };
export const radius = { s: 8, m: 14, l: 18, xl: 26 };
export const HOUR_HEIGHT = 80; // timeline px per hour

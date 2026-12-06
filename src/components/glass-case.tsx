import { View, type ViewStyle } from 'react-native';
import { paper } from '@/lib/theme';

type Props = {
  children?: React.ReactNode;
  /** Corner radius of the black face. */
  radius: number;
  style?: ViewStyle; // outer box: margins, flex, size
  faceStyle?: ViewStyle; // the black face: padding, height
  label?: string; // makes the face one VoiceOver element; leave out when it holds buttons
};

/**
 * "Clear lens": a black face under one sheet of clear glass. A hairline highlight on the top edge, a faint bright
 * band just inside the border where the glass bends the light, a soft sheen at the top and a soft shadow below.
 * One light source, from above, like the keys.
 */
export function GlassCase({ children, radius, style, faceStyle, label }: Props) {
  const corners = { borderRadius: radius, borderCurve: 'circular' as const };
  return (
    <View style={[{ ...corners, boxShadow: '0 1px 0 rgba(255,255,255,0.9), 0 14px 28px -8px rgba(0,0,0,0.35), 0 2px 6px rgba(0,0,0,0.15)' }, style]}>
      <View accessible={!!label} accessibilityLabel={label} style={[{ flexGrow: 1, ...corners, backgroundColor: paper.displayFace, overflow: 'hidden' }, faceStyle]}>
        {children}
        {/* the glass, above the content */}
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            ...corners,
            backgroundImage: 'linear-gradient(180deg, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0) 22%)',
            boxShadow:
              'inset 0 0 0 1px rgba(255,255,255,0.22), inset 0 1.5px 0 rgba(255,255,255,0.55), inset 0 -1px 0 rgba(255,255,255,0.12), inset 0 0 0 6px rgba(255,255,255,0.035), inset 0 0 14px 2px rgba(255,255,255,0.06)',
          }}
        />
      </View>
    </View>
  );
}

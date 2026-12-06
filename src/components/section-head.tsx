import { Text, View } from 'react-native';
import { orange, paper, space, type } from '@/lib/theme';

/** Styleguide section: an ink hairline, the title left, a small caps count right. */
export function SectionHead({ title, meta, right }: { title: string; meta?: string; right?: React.ReactNode }) {
  return (
    <View
      style={{
        marginHorizontal: space.l,
        marginTop: space.xl,
        marginBottom: space.m,
        paddingTop: space.s,
        borderTopWidth: 1,
        borderTopColor: paper.ink,
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        minHeight: 32,
      }}
    >
      <Text accessibilityRole="header" style={type.section}>
        {title}
      </Text>
      {right ?? (meta ? <Text style={type.caps}>{meta}</Text> : null)}
    </View>
  );
}

/** Big page title on an orange rule, with a caps line below (never above). */
export function PaperTitle({ title, left, rightMeta, actions }: { title: string; left?: string; rightMeta?: string; actions?: React.ReactNode }) {
  return (
    <View style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: space.m }}>
        <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={{ ...type.title, flexShrink: 1 }}>
          {title}
        </Text>
        {actions ? <View style={{ flexDirection: 'row', gap: space.s, paddingBottom: 8 }}>{actions}</View> : null}
      </View>
      <View style={{ height: 1, backgroundColor: orange.base, marginTop: space.s }} />
      {left || rightMeta ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: space.s }}>
          <Text style={type.caps}>{left}</Text>
          <Text style={type.caps}>{rightMeta}</Text>
        </View>
      ) : null}
    </View>
  );
}

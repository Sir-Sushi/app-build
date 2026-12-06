import { Host, Picker, Switch } from '@expo/ui';
import { Text, View } from 'react-native';
import { Glass } from '@/components/glass';
import { font, paper, radius, space, type } from '@/lib/theme';

/** Grouped form section on a glass panel; the caps heading sits above it. */
export function Section({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.s }}>
      {title ? (
        <Text accessibilityRole="header" style={{ ...type.caps, paddingHorizontal: space.l }}>
          {title}
        </Text>
      ) : null}
      <Glass style={{ borderRadius: radius.l, borderCurve: 'continuous', overflow: 'hidden' }}>{children}</Glass>
    </View>
  );
}

export function Row({ label, children, last }: { label: string; children: React.ReactNode; last?: boolean }) {
  return (
    <View
      style={{
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: space.l,
        paddingVertical: 6,
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: paper.hair,
      }}
    >
      <Text style={{ fontFamily: font.medium, fontSize: 16, color: paper.ink }}>{label}</Text>
      {children}
    </View>
  );
}

export function SwitchRow({ label, value, onChange, last }: { label: string; value: boolean; onChange: (v: boolean) => void; last?: boolean }) {
  return (
    <Row label={label} last={last}>
      <Host matchContents>
        <Switch value={value} onValueChange={onChange} />
      </Host>
    </Row>
  );
}

export function PickerRow<T extends string | number>({
  label,
  value,
  options,
  onChange,
  last,
}: {
  label: string;
  value: T;
  options: { label: string; value: T }[];
  onChange: (v: T) => void;
  last?: boolean;
}) {
  return (
    <Row label={label} last={last}>
      <Host matchContents>
        <Picker selectedValue={value} onValueChange={onChange} appearance="menu" accessibilityLabel={label}>
          {options.map((o) => (
            <Picker.Item key={String(o.value)} label={o.label} value={o.value} />
          ))}
        </Picker>
      </Host>
    </Row>
  );
}

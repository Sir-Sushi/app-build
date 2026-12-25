// The home and lock screen widgets. Each function runs in the widget extension's own runtime: only Expo UI views, nothing from
// outside the function, and no app code in this file's imports (the build also bundles it alone, for a widget added before the app
// was ever opened). What the props mean: src/lib/widget-data.ts. Who sends them: src/widgets.ts.
import { Button, Circle, Gauge, HStack, Image, Label, Link, ProgressView, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import {
  accessibilityElement,
  accessibilityHidden,
  accessibilityLabel,
  background,
  border,
  buttonStyle,
  containerBackground,
  contentTransition,
  dynamicTypeSize,
  font,
  foregroundStyle,
  frame,
  gaugeStyle,
  kerning,
  layoutPriority,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  opacity,
  padding,
  shapes,
  strokeBorder,
  textCase,
  tint,
  widgetAccentedRenderingMode,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type Widget, type WidgetEnvironment } from 'expo-widgets';
import type { WidgetEntry, WidgetProps } from '@/lib/widget-data';

type Props = Partial<WidgetProps>; // nothing at all until the app was opened once

const Planner = (props: Props = {}, environment: WidgetEnvironment) => {
  'widget';
  const head = props.next?.[0];
  const symbols = { meal: 'fork.knife', workout: 'dumbbell.fill', homework: 'book.fill', study: 'graduationcap.fill', task: 'checklist', event: 'calendar', supplement: 'pills.fill', lesson: 'graduationcap.fill' } as const;
  const said = props.running
    ? { symbol: symbols.workout, label: 'Workout', title: props.running.name, sub: '', url: 'aioplanner://workout' }
    : head
      ? { symbol: symbols[head.kind], label: head.on ? `Now · to ${head.until}` : `Next · ${head.time}`, title: head.title, sub: head.sub ?? '', url: head.url }
      : props.state === 'done'
        ? { symbol: 'checkmark' as const, label: 'Today', title: 'All done', sub: props.tomorrow ? `Tomorrow ${props.tomorrow.time} · ${props.tomorrow.title}` : 'Nothing planned tomorrow', url: 'aioplanner://' }
        : props.state === 'empty'
          ? { symbol: 'plus' as const, label: 'Today', title: 'Nothing planned', sub: 'Tap to add', url: 'aioplanner://task' }
          : { symbol: 'calendar' as const, label: 'AIO Planner', title: 'Open the app', sub: 'to load your day', url: 'aioplanner://' };

  const quiet = foregroundStyle({ type: 'hierarchical', style: 'secondary' });

  if (environment.widgetFamily === 'accessoryInline')
    return <Label title={head && !props.running ? `${head.on ? 'Now' : head.time} ${said.title}` : said.title} systemImage={said.symbol} modifiers={[widgetURL(said.url)]} />;

  if (environment.widgetFamily === 'accessoryRectangular')
    return (
    <VStack
      alignment="leading"
      spacing={1}
      modifiers={[frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'leading' }), containerBackground('clear', 'widget'), widgetURL(said.url), accessibilityElement('combine')]}
    >
      <Text modifiers={[font({ size: 13, weight: 'semibold' }), monospacedDigit(), lineLimit(1)]}>{said.label}</Text>
      <Text modifiers={[font({ size: 17, weight: 'bold' }), lineLimit(1), minimumScaleFactor(0.8)]}>{said.title}</Text>
      {props.running ? (
        <Text timerInterval={{ lower: new Date(props.running.start), upper: new Date(props.running.start + 24 * 3600 * 1000) }} countsDown={false} modifiers={[font({ size: 13, weight: 'medium' }), monospacedDigit(), quiet, lineLimit(1)]} />
      ) : said.sub ? (
        <Text modifiers={[font({ size: 13, weight: 'medium' }), quiet, lineLimit(1)]}>{said.sub}</Text>
      ) : null}
    </VStack>
    );

  // Home screen: Today's display. Colours copied from src/lib/theme.ts, which this runtime can't read.
  const c = {
    face: '#121212', // paper.displayFace
    text: '#F2F0EA', // paper.displayText
    mute: '#8C8A84', // paper.displayMute
    track: '#3A3936', // paper.displayTrack
    ghost: '#2E2D2A', // GHOST in display-panel.tsx
    off: '#2C2B29', // OFF in display-panel.tsx
    key: '#2E2E2D', // the black key's face
    orange: '#EE5A24', // orange.base
    ink: '#161616', // paper.black: on orange 5.3:1, where white is only 3.4:1
  };
  const tinted = environment.widgetRenderingMode === 'accented'; // iOS paints everything in one colour and drops the backgrounds
  const small = environment.widgetFamily === 'systemSmall';
  const large = environment.widgetFamily === 'systemLarge';
  const opened = props.state != null; // false until the app was opened once
  const known = opened && props.state !== 'stale';

  const caps = (size: number, color: string) => [font({ family: 'SpaceGrotesk-Medium', size }), kerning(1), textCase('uppercase'), foregroundStyle(color), lineLimit(1), minimumScaleFactor(0.85)];
  const body = (size: number, color: string) => [font({ family: 'InterTight-Medium', size }), foregroundStyle(color), lineLimit(1)];
  const bold = (size: number, color: string) => [font({ family: 'InterTight-SemiBold', size }), foregroundStyle(color), lineLimit(1), minimumScaleFactor(0.8)];

  // Each Doto character is 0.6 of the size wide. Fixed widths, because a running text would take all the room it can get; 2 pt to
  // spare inside, because one that is a hair too wide turns into "…". The font keeps its size: scripts/ios/widget-clock.py.
  const clock = (size: number) => {
    const digits = (width: number, color: string) => [font({ family: 'DotoAIO-Black', size }), foregroundStyle(color), lineLimit(1), frame({ width: width + 2, height: size, alignment: 'leading' }), frame({ width, alignment: 'leading' })];
    const now = new Date();
    return (
      <ZStack alignment="leading" modifiers={[accessibilityElement('combine')]}>
        {tinted ? null : <Text modifiers={[...digits(size * 3, c.ghost), accessibilityHidden(true)]}>88:88</Text>}
        <HStack spacing={0}>
          <Text date={now} dateStyle={'hour' as 'time'} modifiers={digits(size * 1.2, c.text)} />
          <Text modifiers={digits(size * 0.6, c.orange)}>:</Text>
          <Text date={now} dateStyle={'minute' as 'time'} modifiers={digits(size * 1.2, c.text)} />
        </HStack>
      </ZStack>
    );
  };

  const tag = known ? <Text modifiers={[...caps(11, c.text), padding({ horizontal: 5, vertical: 1 }), border({ color: c.text, width: 1 })]}>{`${props.weekday} ${props.date}`}</Text> : null;
  const top = (
    <HStack spacing={4} modifiers={[frame({ height: 18 })]}>
      {tag}
      <Spacer />
      {known
        ? [0, 1, 2].map((i) => <Circle key={i} modifiers={[foregroundStyle(i < (props.open ?? 0) ? c.orange : c.off), opacity(tinted && i >= (props.open ?? 0) ? 0.3 : 1), frame({ width: 7, height: 7 }), accessibilityHidden(true)]} />)
        : null}
    </HStack>
  );

  const next = (
    <VStack alignment="leading" spacing={2} modifiers={[frame({ maxWidth: Infinity, alignment: 'leading' }), accessibilityElement('combine')]}>
      {head && !props.running && !head.on ? (
        <Text date={new Date(head.at)} dateStyle={'until' as 'time'} modifiers={caps(11, c.mute)} />
      ) : (
        <Text modifiers={caps(11, c.mute)}>{said.label}</Text>
      )}
      <Text modifiers={bold(18, c.text)}>{said.title}</Text>
      {props.running ? (
        <Text timerInterval={{ lower: new Date(props.running.start), upper: new Date(props.running.start + 24 * 3600 * 1000) }} countsDown={false} modifiers={[...body(13, c.text), monospacedDigit()]} />
      ) : (
        <Text modifiers={body(13, c.text)}>{head ? `${head.time}${head.sub ? ` · ${head.sub}` : ''}` : said.sub}</Text>
      )}
    </VStack>
  );

  // the whole widget opens what it shows; the keys on top of it have their own targets
  const root = [dynamicTypeSize({ max: 'large' }), frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }), tint(c.text), containerBackground(c.face, 'widget'), widgetURL(said.url)];

  if (small)
    return (
      <VStack alignment="leading" spacing={0} modifiers={root}>
        {top}
        <Spacer minLength={4} />
        {clock(42)}
        <Spacer minLength={4} />
        {next}
      </VStack>
    );

  const face = (on: boolean) => [
    frame({ maxWidth: Infinity, minHeight: 48, maxHeight: 48 }),
    ...(tinted
      ? [strokeBorder({ color: c.text, style: { lineWidth: 1.5 }, shape: 'roundedRectangle' as const, cornerRadius: 14 })]
      : [background(on ? c.orange : c.key, shapes.roundedRectangle({ cornerRadius: 14 }))]),
  ];
  const litresOf = (ml: number) => `${Math.round(ml / 10) / 100} L`;
  const litres = litresOf(props.water ?? 0);
  const label = (key: WidgetProps['key'], symbol: 'camera.fill' | 'drop.fill' | 'dumbbell.fill', text: string, under?: string) => {
    const on = props.key === key;
    const color = on && !tinted ? c.ink : c.text;
    return (
      <HStack spacing={7} modifiers={[...face(on), foregroundStyle(color)]}>
        <Image systemName={symbol} size={16} color={color} />
        <VStack alignment="leading" spacing={0}>
          <Text modifiers={bold(14, color)}>{text}</Text>
          {under ? <Text modifiers={[...body(12, color), monospacedDigit(), contentTransition('numericText')]}>{under}</Text> : null}
        </VStack>
      </HStack>
    );
  };
  const gymText = props.gym === 'resume' ? 'Resume workout' : props.gym === 'start' ? `Start ${props.gymTitle}` : 'Open Gym';
  const keys = opened ? (
    <HStack spacing={8}>
      <Link destination={props.foodUrl ?? 'aioplanner://food-photo'} modifiers={[accessibilityLabel(`Photograph ${(props.mealTitle ?? 'food').toLowerCase()}`)]}>
        {label('food', 'camera.fill', 'Food')}
      </Link>
      <Button target="water" onPress={() => {}} modifiers={[buttonStyle('plain'), accessibilityLabel(`Log a glass of water, 250 millilitres. ${litres} today`)]}>
        {label('water', 'drop.fill', '250 ml', litres)}
        {label('water', 'drop.fill', '250 ml', litresOf((props.water ?? 0) + 250)) /* shows from the touch on: scripts/ios/widget-speed.py */}
      </Button>
      <Link destination={props.gymUrl ?? 'aioplanner://gym'} modifiers={[accessibilityLabel(gymText)]}>
        {label('gym', 'dumbbell.fill', props.gym === 'resume' ? 'Resume' : 'Gym')}
      </Link>
    </HStack>
  ) : null;

  if (!large)
    return (
      <VStack alignment="leading" spacing={0} modifiers={root}>
        <HStack alignment="top" spacing={16}>
          <VStack alignment="leading" spacing={7}>
            {clock(44)}
            {known ? <Text modifiers={caps(11, c.text)}>{`${props.weekday} ${props.date}`}</Text> : null}
          </VStack>
          {next}
        </HStack>
        <Spacer minLength={4} />
        {keys}
      </VStack>
    );

  // the day strip's letters (dotCodes in widget-data.ts), in the kinds' dot colours from kindColors
  const dotColors: Record<string, string> = { n: c.orange, l: '#C9C6BF', g: '#9584F0', s: '#C2552A', h: '#5B84E8', m: '#3FA36B', p: '#E37BB0', t: '#6E6C67' };
  const strip = (
    <HStack spacing={3} modifiers={[accessibilityHidden(true)]}>
      {(props.dots ?? '').split('').map((d, i) => (
        <Circle key={i} modifiers={[foregroundStyle(dotColors[d.toLowerCase()] ?? c.off), opacity(d === '.' ? (tinted ? 0.25 : 1) : d === d.toLowerCase() ? 1 : 0.45), frame({ maxWidth: Infinity, minHeight: 6.5, maxHeight: 6.5 })]} />
      ))}
    </HStack>
  );
  const rows = (props.running ? (props.next ?? []).filter((r) => !(r.on && r.kind === 'workout')) : (props.next ?? []).slice(1)).slice(0, 3); // what follows the item above
  const gauge = (value: string, unit: string, share: number) => (
    <VStack alignment="leading" spacing={2} modifiers={[frame({ maxWidth: Infinity, alignment: 'leading' }), accessibilityElement('combine')]}>
      <Text modifiers={[...bold(17, c.text), monospacedDigit(), contentTransition('numericText')]}>{value}</Text>
      <Text modifiers={body(12, c.mute)}>{unit}</Text>
      <ProgressView value={Math.min(1, Math.max(0, share))} modifiers={[tint(c.text), accessibilityHidden(true)]} />
    </VStack>
  );
  const left = (n: number, unit: string, what: string): [string, string] => [`${Math.abs(n)}${unit}`, `${what} ${n < 0 ? 'over' : 'left'}`];
  const goal = props.waterGoal ?? 3000;

  return (
    <VStack alignment="leading" spacing={0} modifiers={root}>
      {top}
      <HStack spacing={16} modifiers={[padding({ top: 9, bottom: 11 })]}>
        {clock(54)}
        {next}
      </HStack>
      {known ? strip : null}
      <VStack alignment="leading" spacing={7} modifiers={[padding({ top: 13 })]}>
        {rows.length
          ? rows.map((r, i) => (
              <HStack key={i} spacing={10} modifiers={[accessibilityElement('combine')]}>
                <Text modifiers={[...caps(13, c.text), frame({ width: 44, alignment: 'leading' })]}>{r.time}</Text>
                <Text modifiers={bold(15, c.text)}>{r.title}</Text>
                <Spacer minLength={4} />
                {r.sub ? <Text modifiers={[...body(13, c.mute), layoutPriority(1)]}>{r.sub}</Text> : null}
              </HStack>
            ))
          : known && <Text modifiers={body(13, c.mute)}>{props.state === 'empty' ? 'Your day is free' : 'Nothing else today'}</Text>}
      </VStack>
      <Spacer minLength={4} />
      {known ? (
        <HStack alignment="bottom" spacing={14} modifiers={[padding({ bottom: 12 })]}>
          {props.kcal != null && props.protein != null ? (
            [gauge(...left(props.kcal, '', 'kcal'), 1 - props.kcal / (props.kcalGoal || 1)), gauge(...left(props.protein, ' g', 'protein'), 1 - props.protein / (props.proteinGoal || 1))]
          ) : (
            <Link destination="aioplanner://food-goal" modifiers={[frame({ maxWidth: Infinity, alignment: 'leading' })]}>
              <VStack alignment="leading" spacing={2}>
                <Text modifiers={bold(17, c.text)}>No food goal</Text>
                <Text modifiers={body(12, c.mute)}>Tap to set one</Text>
              </VStack>
            </Link>
          )}
          {gauge(litres, `of ${goal / 1000} L water`, (props.water ?? 0) / goal)}
        </HStack>
      ) : null}
      {keys}
    </VStack>
  );
};

const Water = (props: Props = {}) => {
  'widget';
  const ml = props.water ?? 0;
  const goal = props.waterGoal ?? 3000;
  const known = props.state != null; // false until the app was opened once
  const litres = String(Math.round(ml / 10) / 100);
  return (
    <Gauge
      value={Math.min(ml, goal)}
      max={goal}
      currentValueLabel={
        <VStack spacing={0}>
          <Image systemName="drop.fill" size={13} modifiers={[widgetAccentedRenderingMode('accented')]} />
          <Text modifiers={[font({ size: 16, weight: 'bold' }), monospacedDigit(), lineLimit(1), minimumScaleFactor(0.7)]}>{known ? litres : '–'}</Text>
        </VStack>
      }
      modifiers={[
        gaugeStyle('circularCapacity'),
        containerBackground('clear', 'widget'),
        widgetURL('aioplanner://food'),
        accessibilityElement('ignore'),
        accessibilityLabel(known ? `Water, ${litres} of ${goal / 1000} litres` : 'Water. Open the app to load it'),
      ]}
    />
  );
};

const Kcal = (props: Props = {}) => {
  'widget';
  const left = props.kcal;
  const goal = props.kcalGoal ?? 1;
  const over = left != null && left < 0;
  return (
    <Gauge
      value={left == null ? 0 : Math.min(goal, Math.max(0, goal - left))}
      max={goal}
      currentValueLabel={
        <VStack spacing={0}>
          <Image systemName="flame.fill" size={13} modifiers={[widgetAccentedRenderingMode('accented')]} />
          <Text modifiers={[font({ size: 16, weight: 'bold' }), monospacedDigit(), lineLimit(1), minimumScaleFactor(0.7)]}>{left == null ? '–' : over ? `+${-left}` : String(left)}</Text>
        </VStack>
      }
      modifiers={[
        gaugeStyle('circularCapacity'),
        containerBackground('clear', 'widget'),
        widgetURL(props.state != null && left == null ? 'aioplanner://food-goal' : 'aioplanner://food'),
        accessibilityElement('ignore'),
        accessibilityLabel(left == null ? (props.state == null ? 'Calories. Open the app to load them' : 'No calorie goal. Tap to set one') : over ? `${-left} calories over` : `${left} calories left`),
      ]}
    />
  );
};

// the names are the widget kinds in app.json; the native water key (scripts/ios/widget-water-tap.py) knows the first two
const widgets: { widget: Widget<Props>; pick: (p: WidgetProps) => Props; sent?: string }[] = [
  { widget: createWidget<Props>('PlannerWidget', Planner), pick: (p) => p },
  { widget: createWidget<Props>('WaterWidget', Water), pick: ({ state, day, water, waterGoal }) => ({ state, day, water, waterGoal }) },
  { widget: createWidget<Props>('KcalWidget', Kcal), pick: ({ state, kcal, kcalGoal }) => ({ state, ...(kcal == null ? null : { kcal, kcalGoal }) }) },
];

/** Hands each widget the moments that look different on it, and only when something changed since the last time (or `force`). */
export function sendTimeline(entries: WidgetEntry[], force = false) {
  for (const w of widgets) {
    const looks = entries.map((e) => ({ at: e.at, props: w.pick(e.props) })).map((e) => ({ ...e, json: JSON.stringify(e.props) }));
    const moments = looks.filter((e, i) => !i || e.json !== looks[i - 1].json);
    const now = JSON.stringify(moments.map((e, i) => [i ? e.at : 0, e.json])); // the first entry's time is just "now"
    if (now === w.sent && !force) continue;
    w.widget.updateTimeline(moments.map((e) => ({ date: new Date(e.at), props: e.props })));
    w.sent = now;
  }
}

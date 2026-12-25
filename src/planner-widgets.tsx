// The home and lock screen widgets. Each function runs in the widget extension's own runtime: only Expo UI views, nothing from
// outside the function, and no app code in this file's imports (the build also bundles it alone, for a widget added before the app
// was ever opened). What the props mean: src/lib/widget-data.ts. Who sends them: src/widgets.ts.
import { Gauge, Image, Label, Text, VStack } from '@expo/ui/swift-ui';
import { accessibilityElement, accessibilityLabel, containerBackground, font, foregroundStyle, frame, gaugeStyle, lineLimit, minimumScaleFactor, monospacedDigit, widgetAccentedRenderingMode, widgetURL } from '@expo/ui/swift-ui/modifiers';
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
const widgets: Widget<Props>[] = [createWidget<Props>('PlannerWidget', Planner), createWidget<Props>('WaterWidget', Water), createWidget<Props>('KcalWidget', Kcal)];

export function sendTimeline(entries: WidgetEntry[]) {
  const timeline = entries.map((e) => ({ date: new Date(e.at), props: e.props }));
  for (const w of widgets) w.updateTimeline(timeline);
}

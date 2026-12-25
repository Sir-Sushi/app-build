"""Build step: make the widgets quick, and fill the rings on the lock screen.

- iOS draws every entry of a timeline before it shows the first one, so our two days (some 70 entries) made each change slow. This
  hands it only the entry for now and the next few, skipping those that look the same at that size, and has it come back for more.
- The water key becomes a toggle: iOS draws both its states ahead, so the new level shows on touch, before the tap has even run.
- Expo leaves out what stands inside a Gauge: the rings' icon and number.
Run from the project root after npm ci and after widget-water-tap.py.
"""
root = 'node_modules/expo-widgets/ios/Widgets/'


def patch(name, *edits):
    s = open(root + name).read()
    for old, new in edits:
        assert s.count(old) == 1, (name, old)
        s = s.replace(old, new)
    open(root + name, 'w').write(s)
    print('patched', root + name)


patch('ViewRenderer.swift', (
    'return renderWithModifiers(GaugeView.self, GaugeProps.self)',
    'return renderWithModifiers(GaugeView.self, GaugeProps.self, updateProps: updateChildren) // AIO: with its labels',
))

patch('Utils.swift', ('func parseTimeline(', '''// AIO: the entry for now and the next few that look different, and whether more follow
func upcomingEntries(_ all: [WidgetsTimelineEntry], family: WidgetFamily, now: Date = Date()) -> (entries: [WidgetsTimelineEntry], more: Bool) {
  func look(_ entry: WidgetsTimelineEntry) -> NSDictionary {
    var props = entry.props ?? [:]
    if family != .systemLarge {
      props.removeValue(forKey: "dots") // the day strip is on the large size only
    }
    return props as NSDictionary
  }
  let current = all.lastIndex { $0.date <= now } ?? 0
  var kept: [WidgetsTimelineEntry] = []
  for entry in all.dropFirst(current) {
    if let last = kept.last, look(last).isEqual(look(entry)) {
      continue
    }
    if kept.count == 8 {
      return (kept, true)
    }
    kept.append(entry)
  }
  return (kept, false)
}

func parseTimeline('''))

patch(
    'TimelineProvider.swift',
    ('''    completion(entries.first ??''', '''    completion(upcomingEntries(entries, family: context.family).entries.first ??'''),
    ('''    let timeline = Timeline<WidgetsTimelineEntry>(entries: entries, policy: .atEnd)
''', '''    // AIO: come back while there are still entries in hand, because iOS may take its time
    let next = upcomingEntries(entries, family: context.family)
    let timeline = Timeline<WidgetsTimelineEntry>(entries: next.entries, policy: next.more ? .after(next.entries[5].date) : .never)
'''),
)

patch(
    'Buttons.swift',
    ('''@available(iOS 17.0, *)
struct WidgetButtonView: ExpoSwiftUI.View {
  @ObservedObject var props: ButtonProps

  var body: some View {
''', '''// AIO: shows the first child, and the second from the moment of a tap until the widget is redrawn
@available(iOS 17.0, *)
struct AIOFlip: ToggleStyle {
  let before: AnyView
  let after: AnyView

  func makeBody(configuration: Configuration) -> some View {
    if configuration.isOn {
      after
    } else {
      before
    }
  }
}

@available(iOS 17.0, *)
struct WidgetButtonView: ExpoSwiftUI.View {
  @ObservedObject var props: ButtonProps

  private func view(_ child: any ExpoSwiftUI.AnyChild) -> AnyView {
    let view: any View = child.childView
    return AnyView(view)
  }

  var body: some View {
    if props.target == "water", let children = props.children, children.count == 2 {
      Toggle(isOn: false, intent: WidgetUserInteraction(source: props.source, target: props.target, entryIndex: nil, environmentString: nil)) {
        EmptyView()
      }
      .toggleStyle(AIOFlip(before: view(children[0]), after: view(children[1])))
      .accessibilityRemoveTraits(.isToggle)
      .accessibilityAddTraits(.isButton)
    } else {
      button
    }
  }

  private var button: some View {
'''),
)

import SwiftUI
import WidgetKit
import AppIntents

struct Tap: AppIntent {
  static var title: LocalizedStringResource = "Tap"
  func perform() async throws -> some IntentResult {
    let d = UserDefaults.standard
    d.set(d.integer(forKey: "n") + 1, forKey: "n")
    try? await Task.sleep(nanoseconds: 1_500_000_000) // slow on purpose: what shows until then is the toggle's own answer
    return .result()
  }
}
struct Swap: ToggleStyle {
  let n: Int
  func makeBody(configuration: Configuration) -> some View {
    Text("key \(configuration.isOn ? n + 1 : n)").font(.title2.bold()).frame(width: 100, height: 44)
      .background(configuration.isOn ? Color.green : Color.orange, in: RoundedRectangle(cornerRadius: 14))
  }
}
struct E: TimelineEntry { let date: Date; let n: Int }
struct P: TimelineProvider {
  func placeholder(in c: Context) -> E { E(date: Date(), n: 0) }
  func getSnapshot(in c: Context, completion: @escaping (E) -> Void) { completion(placeholder(in: c)) }
  func getTimeline(in c: Context, completion: @escaping (Timeline<E>) -> Void) {
    completion(Timeline(entries: [E(date: Date(), n: UserDefaults.standard.integer(forKey: "n"))], policy: .never))
  }
}
func style(_ hour: Bool) -> Date.VerbatimFormatStyle {
  Date.VerbatimFormatStyle(format: hour ? "\(hour: .twoDigits(clock: .twentyFourHour, hourCycle: .zeroBased))" : "\(minute: .twoDigits)", timeZone: .autoupdatingCurrent, calendar: Calendar(identifier: .gregorian))
}
@available(iOS 18.0, *)
struct V: View {
  let e: E
  let s: CGFloat = 44
  func row(_ n: String, _ h: some View, _ m: some View) -> some View {
    HStack(spacing: 0) { Text(n).font(.caption).frame(width: 20); h; Text(":").frame(width: s * 0.6, height: s); m }
  }
  var body: some View {
    let w = s * 1.2
    let h = Text(.currentDate, format: style(true).attributedStyle)
    let m = Text(.currentDate, format: style(false).attributedStyle)
    let fixed = Font.custom("DotoAIO-Black", fixedSize: s)
    VStack(alignment: .leading, spacing: 8) {
      row("A", h.lineLimit(1).frame(width: w, height: s), m.lineLimit(1).frame(width: w, height: s))
      row("G", h.lineLimit(1).frame(width: w + 2, height: s, alignment: .leading).frame(width: w, alignment: .leading), m.lineLimit(1).frame(width: w + 2, height: s, alignment: .leading).frame(width: w, alignment: .leading)).font(fixed)
      Text("Body text").font(.custom("Helvetica", size: 18)).background(.blue)
      Text("Body text").font(.custom("Helvetica", fixedSize: 18)).background(.blue)
      Toggle(isOn: false, intent: Tap()) { EmptyView() }.toggleStyle(Swap(n: e.n))
    }
    .font(.custom("DotoAIO-Black", size: s)).foregroundStyle(.white)
    .dynamicTypeSize(...DynamicTypeSize.large)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .containerBackground(.black, for: .widget)
  }
}
@main struct W: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "Probe", provider: P()) { e in if #available(iOS 18.0, *) { V(e: e) } }
      .configurationDisplayName("Probe").description("Probe").supportedFamilies([.systemLarge])
  }
}

"""Build step: make the widgets' water key work with the app closed.

A widget's key runs in the widget extension, where the app's JS and database are out of reach, and expo-widgets only changes the one
entry that was tapped. For the target "water" this instead: saves the glass as its own small file in the shared folder (one file per
tap, written whole or not at all, so a tap is never lost or counted twice; src/widgets.ts logs them when the app opens), raises the
level in every entry of that day on every widget, and redraws them. Only a saved glass raises the level. Run from the project root
after npm ci.
"""
import re

ml = re.search(r'export const CUP_ML = (\d+);', open('src/food.ts').read()).group(1)
p = 'node_modules/expo-widgets/ios/Widgets/AppIntent.swift'
s = open(p).read()
assert 'AIOWater' not in s
head = '''struct WidgetUserInteraction: AppIntent {'''
guard = '''  func perform() async throws -> some IntentResult {
    guard let source else {
      return .result()
    }

    guard let layout'''
assert s.count(head) == 1 and s.count(guard) == 1
s = s.replace(guard, '''  func perform() async throws -> some IntentResult {
    // AIO: one glass of water
    if target == "water" {
      AIOWater.addGlass()
      return .result()
    }

    guard let source else {
      return .result()
    }

    guard let layout''')
s = s.replace(head, '''// AIO: the widgets' water key
enum AIOWater {
  static let ml = ''' + ml + '''
  private static let lock = NSLock() // two quick taps

  static func addGlass() {
    lock.lock()
    defer { lock.unlock() }
    let now = Date()
    let c = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: now)
    let day = String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)

    guard let group = WidgetsStorage.appGroupIdentifier,
          let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group),
          let data = try? JSONSerialization.data(withJSONObject: ["day": day, "ml": ml]) else { return }
    let taps = container.appendingPathComponent("ExpoWidgets/taps", isDirectory: true)
    do {
      try FileManager.default.createDirectory(at: taps, withIntermediateDirectories: true)
      try data.write(to: taps.appendingPathComponent("water-\\(UUID().uuidString).json"), options: .atomic)
    } catch {
      return
    }

    for kind in ["PlannerWidget", "WaterWidget"] {
      let key = "__expo_widgets_\\(kind)_timeline"
      guard var entries = WidgetsStorage.getArray(forKey: key) as? [[String: Any]] else { continue }
      for i in entries.indices {
        guard var props = entries[i]["props"] as? [String: Any], let entryDay = props["day"] as? String else { continue }
        if entryDay == day {
          props["water"] = ((props["water"] as? Int) ?? 0) + ml
        } else if i == entries.count - 1 && entryDay < day {
          // the app hasn't been opened for days: the last entry now stands for today
          props["day"] = day
          props["water"] = ml
        } else {
          continue
        }
        entries[i]["props"] = props
      }
      WidgetsStorage.set(entries, forKey: key)
    }

    AudioServicesPlaySystemSound(1519) // a tap you can feel, where iOS allows it
    for kind in ["PlannerWidget", "WaterWidget"] {
      WidgetCenter.shared.reloadTimelines(ofKind: kind)
    }
  }
}

''' + head)
if 'import AudioToolbox' not in s:
    s = 'import AudioToolbox\n' + s
open(p, 'w').write(s)
print('patched', p)

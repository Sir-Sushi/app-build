"""Build step: make expo-widgets apply a Live Activity tap natively, before the app's JS wakes up.

The app puts each key's result in the card's props (props.next[target]); the tap intent swaps it in at once,
plays a haptic tick, then still hands the tap to the JS, which saves it and re-syncs the card. Also holds the intent open for 3 s,
so iOS doesn't suspend the app before the JS has handled the tap. Run from the project root after npm ci.
"""
p = 'node_modules/expo-widgets/ios/Widgets/AppIntent.swift'
s = open(p).read()
assert 'struct LiveActivityUserInteraction' in s and 'AIO:' not in s
s = 'import ActivityKit\nimport AudioToolbox\n' + s
i = s.index('struct LiveActivityUserInteraction')
j = s.index('    WidgetsEvents.shared.sendNotification', i)
s = s[:j] + '''    // AIO: a tap you can feel: a system haptic sound, which may play from the background where UIFeedbackGenerator is muted
    AudioServicesPlaySystemSound(1519)

    // AIO: swap in the card the app prepared for this key
    if #available(iOS 16.2, *), let source, let target,
       let activity = Activity<LiveActivityAttributes>.activities.first(where: { $0.id == source }),
       let data = activity.content.state.props?.data(using: .utf8),
       let props = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
       let all = props["next"] as? [String: Any],
       var next = all[target] as? [String: Any] {
      let now = Date().timeIntervalSince1970 * 1000
      // -15/+15 carry only the shift: move the running rest on the card as it is
      if let shift = next["restShift"] as? Double {
        next = props
        next["restUntil"] = max(now + 1000, ((props["restUntil"] as? Double) ?? now) + shift * 1000)
      }
      if let sec = next["restSec"] as? Double {
        next["restFrom"] = now
        next["restUntil"] = now + sec * 1000
        next.removeValue(forKey: "restSec")
      }
      let stale = (next["restUntil"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) }
      if let json = try? JSONSerialization.data(withJSONObject: next), let str = String(data: json, encoding: .utf8) {
        await activity.update(ActivityContent(state: LiveActivityAttributes.ContentState(name: activity.content.state.name, props: str), staleDate: stale))
      }
    }

''' + s[j:]
k = s.index('return .result()', s.index('struct LiveActivityUserInteraction'))
s = s[:k] + 'try? await Task.sleep(nanoseconds: 3_000_000_000)\n    ' + s[k:]
open(p, 'w').write(s)
print('patched', p)

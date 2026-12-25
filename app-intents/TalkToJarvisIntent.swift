import AppIntents
internal import ExpoAppIntents

/// The Action button, Siri and Shortcuts: opens the app with Jarvis listening (src/components/jarvis-wake.tsx).
struct TalkToJarvisIntent: AppIntent {
  static let title: LocalizedStringResource = "Talk to Jarvis"
  static let description = IntentDescription("Opens Jarvis and starts listening.")
  static let openAppWhenRun: Bool = true

  @MainActor
  func perform() async throws -> some IntentResult {
    await AppIntentDispatcher.shared.dispatch(name: "talk")
    return .result()
  }
}

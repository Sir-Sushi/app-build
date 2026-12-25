import AppIntents

/// Makes the intent show up by itself under Settings → Action Button → Shortcut and in the Shortcuts app.
/// Every phrase must contain the app's name. "Jarvis" is a second name for it (INAlternativeAppNames in app.json).
struct AppShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: TalkToJarvisIntent(),
      phrases: [
        "Talk to \(.applicationName)",
        "Ask \(.applicationName)",
      ],
      shortTitle: "Talk to Jarvis",
      systemImageName: "waveform"
    )
  }
}

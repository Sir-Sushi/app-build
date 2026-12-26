internal import AVFAudio
internal import ExpoModulesCore

/// Whether another app is playing sound right now. Jarvis checks it so that waiting for his name never stops the music (src/assistant/wake.ts).
class MusicModule: Module {
  func definition() -> ModuleDefinition {
    Name("MusicModule")

    Function("isPlaying") {
      AVAudioSession.sharedInstance().isOtherAudioPlaying
    }
  }
}

import SwiftUI
import Foundation
@available(macOS 15.0, *)
func run() {
  let now = Date()
  for m in [-3.0, 0.5, 5, 20, 59, 75, 180] {
    let d = now.addingTimeInterval(m*60 + 1)
    print(m, "|", String(SystemFormatStyle.DateReference(to: d, allowedFields: [.hour, .minute], maxFieldCount: 1, thresholdField: .day).format(now).characters), "|", String(SystemFormatStyle.DateOffset(to: d, allowedFields: [.hour, .minute], maxFieldCount: 2, sign: .never).format(now).characters))
  }
  print(String(Date.VerbatimFormatStyle(format: "\(hour: .twoDigits(clock: .twentyFourHour, hourCycle: .zeroBased))", timeZone: .current, calendar: .current).format(now)))
}
if #available(macOS 15.0, *) { run() }

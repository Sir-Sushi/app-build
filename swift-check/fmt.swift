import SwiftUI
import Foundation
@available(macOS 15.0, iOS 18.0, *)
func views(_ d: Date) -> some View {
  VStack {
    Text(.currentDate, format: Date.VerbatimFormatStyle(format: "\(hour: .twoDigits(clock: .twentyFourHour, hourCycle: .zeroBased))", timeZone: .current, calendar: .current).attributedStyle)
    Text(.currentDate, format: Date.VerbatimFormatStyle(format: "\(minute: .twoDigits)", timeZone: .current, calendar: .current).attributedStyle)
    Text(.currentDate, format: SystemFormatStyle.DateReference(to: d, allowedFields: [.hour, .minute], maxFieldCount: 1, thresholdField: .day))
    Text(.currentDate, format: SystemFormatStyle.DateOffset(to: d, allowedFields: [.hour, .minute], maxFieldCount: 2, sign: .never))
  }
}
enum Style { case hour, minute }
func clock(_ style: Style, _ date: Date?) -> Text {
  let digits = Date.VerbatimFormatStyle(
    format: style == .hour ? "\(hour: .twoDigits(clock: .twentyFourHour, hourCycle: .zeroBased))" : "\(minute: .twoDigits)",
    timeZone: .autoupdatingCurrent,
    calendar: Calendar(identifier: .gregorian)
  )
  if #available(iOS 18.0, tvOS 18.0, macOS 15.0, *) {
    return Text(.currentDate, format: digits.attributedStyle)
  } else {
    return Text((date ?? Date()).formatted(digits))
  }
}

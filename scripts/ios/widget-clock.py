"""Build step: let a widget show the time by itself.

Expo's <Text date> is drawn once per timeline entry, and iOS allows far too few entries for a clock. From iOS 18 SwiftUI keeps a text
with a time source current without redrawing the widget. This adds three styles to Text for it: dateStyle "hour" and "minute", always
two digits and 24 h, as separate texts so the colon between them can be orange; and "until", how long until `date` ("in 20 minutes").
Before iOS 18 they show the time of the last redraw. It also keeps the clock's font (Doto) at its size whatever the iPhone's text
size: larger digits don't fit their fixed box, and iOS then shows "…" for them.
Run from the project root after npm ci.
"""
p = 'node_modules/@expo/ui/ios/TextView.swift'
s = open(p).read()


def put(old, new):
    global s
    assert s.count(old) == 1, old
    s = s.replace(old, new)


put('case timer, relative, offset, date, time\n', 'case timer, relative, offset, date, time\n  case hour, minute, until // AIO: a clock that runs by itself\n')
put('    case .time: return .time\n', '    case .time, .hour, .minute, .until: return .time\n')
put('''    } else if let date = props.date {
''', '''    } else if let style = props.dateStyle, style == .hour || style == .minute {
      // AIO
      let digits = Date.VerbatimFormatStyle(
        format: style == .hour ? "\\(hour: .twoDigits(clock: .twentyFourHour, hourCycle: .zeroBased))" : "\\(minute: .twoDigits)",
        timeZone: .autoupdatingCurrent,
        calendar: Calendar(identifier: .gregorian)
      )
      if #available(iOS 18.0, tvOS 18.0, macOS 15.0, *) {
        text = Text(.currentDate, format: digits.attributedStyle)
      } else {
        text = Text((props.date ?? Date()).formatted(digits))
      }
    } else if #available(iOS 18.0, tvOS 18.0, macOS 15.0, *), props.dateStyle == .until, let date = props.date {
      // the app is in English, whatever the phone's language
      text = Text(.currentDate, format: SystemFormatStyle.DateReference(to: date, allowedFields: [.hour, .minute], maxFieldCount: 1, thresholdField: .day).locale(Locale(identifier: "en_GB")))
    } else if let date = props.date {
''')
open(p, 'w').write(s)
print('patched', p)

p = 'node_modules/@expo/ui/ios/Modifiers/FontModifier.swift'
s = open(p).read()
put('''        Font.custom(family, size: baseSize)
''', '''        // AIO: the clock doesn't grow with the text size
        family.hasPrefix("Doto") ? Font.custom(family, fixedSize: baseSize) : Font.custom(family, size: baseSize)
''')
open(p, 'w').write(s)
print('patched', p)

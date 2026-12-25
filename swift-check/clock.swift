import SwiftUI
import AppKit
import CoreText

@available(macOS 15.0, *)
@MainActor func run() {
  CTFontManagerRegisterFontsForURL(URL(fileURLWithPath: "swift-check/doto-black-aio.ttf") as CFURL, .process, nil)
  print("font", NSFont(name: "DotoAIO-Black", size: 44) as Any)
  let size: CGFloat = 44
  func style(_ hour: Bool) -> Date.VerbatimFormatStyle {
    Date.VerbatimFormatStyle(format: hour ? "\(hour: .twoDigits(clock: .twentyFourHour, hourCycle: .zeroBased))" : "\(minute: .twoDigits)", timeZone: .autoupdatingCurrent, calendar: Calendar(identifier: .gregorian))
  }
  let f = Font.custom("DotoAIO-Black", size: size)
  func measure(_ n: String, _ v: some View) {
    let h = NSHostingView(rootView: v)
    print(n, "fitting", h.fittingSize)
  }
  measure("static 23", Text("23").font(f).lineLimit(1))
  measure("live attributed", Text(.currentDate, format: style(true).attributedStyle).font(f).lineLimit(1))
  measure("live plain", Text(.currentDate, format: style(true)).font(f).lineLimit(1))
  measure("live attributed fixed", Text(.currentDate, format: style(true).attributedStyle).font(f).lineLimit(1).fixedSize())
  func row(_ v: some View) -> some View { v.font(f).lineLimit(1) }
  let w = size * 1.2
  let all = VStack(alignment: .leading, spacing: 6) {
    row(HStack(spacing: 0) { // A as shipped
      Text(.currentDate, format: style(true).attributedStyle).lineLimit(1).frame(width: w, height: size)
      Text(":").frame(width: size * 0.6, height: size)
      Text(.currentDate, format: style(false).attributedStyle).lineLimit(1).frame(width: w, height: size)
    })
    row(HStack(spacing: 0) { // B fixed size
      Text(.currentDate, format: style(true).attributedStyle).fixedSize().frame(width: w, height: size, alignment: .leading)
      Text(":").frame(width: size * 0.6, height: size)
      Text(.currentDate, format: style(false).attributedStyle).fixedSize().frame(width: w, height: size, alignment: .leading)
    })
    row(HStack(spacing: 0) { // C plain style
      Text(.currentDate, format: style(true)).frame(width: w, height: size)
      Text(":").frame(width: size * 0.6, height: size)
      Text(.currentDate, format: style(false)).frame(width: w, height: size)
    })
  }.padding(8).foregroundStyle(.white).background(.black)
  let host = NSHostingView(rootView: all)
  host.frame = NSRect(origin: .zero, size: host.fittingSize)
  let win = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
  win.contentView = host
  host.layoutSubtreeIfNeeded()
  RunLoop.main.run(until: Date().addingTimeInterval(1))
  let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds)!
  host.cacheDisplay(in: host.bounds, to: rep)
  print("PNG", rep.representation(using: .png, properties: [:])!.base64EncodedString())
}
if #available(macOS 15.0, *) { MainActor.assumeIsolated { _ = NSApplication.shared; run() } }

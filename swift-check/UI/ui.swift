import XCTest
final class UI: XCTestCase {
  func shot(_ n: String) {
    let im = XCUIScreen.main.screenshot().image
    let w: CGFloat = 640, h = w * im.size.height / im.size.width
    let f = UIGraphicsImageRendererFormat(); f.scale = 1
    let small = UIGraphicsImageRenderer(size: CGSize(width: w, height: h), format: f).image { _ in im.draw(in: CGRect(x: 0, y: 0, width: w, height: h)) }
    let b = small.jpegData(compressionQuality: 0.7)!.base64EncodedString()
    try? b.write(toFile: "/tmp/shots/\(n).b64", atomically: true, encoding: .utf8)
  }
  func testAdd() {
    let app = XCUIApplication(); app.launch(); sleep(2)
    XCUIDevice.shared.press(.home); sleep(2)
    let sb = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    shot("0-home")
    let blank = sb.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.7))
    blank.press(forDuration: 2.5); sleep(1)
    shot("1-edit")
    let edit = sb.buttons["Edit"].firstMatch
    if edit.waitForExistence(timeout: 5) { edit.tap(); sleep(1) }
    let add = sb.buttons["Add Widget"].firstMatch
    if add.waitForExistence(timeout: 5) { add.tap(); sleep(3) }
    shot("2-gallery")
    let search = sb.searchFields.firstMatch
    if search.waitForExistence(timeout: 10) { search.tap(); search.typeText("Probe"); sleep(3) }
    shot("3-search")
    let cell = sb.collectionViews.cells.matching(NSPredicate(format: "label CONTAINS 'Probe'")).firstMatch
    if cell.waitForExistence(timeout: 5) { cell.tap() } else { sb.staticTexts["Probe"].firstMatch.tap() }
    sleep(3); shot("4-detail")
    let put = sb.buttons.matching(NSPredicate(format: "label CONTAINS 'Add Widget'")).firstMatch
    if put.waitForExistence(timeout: 5) { put.tap(); sleep(2) }
    XCUIDevice.shared.press(.home); sleep(6)
    shot("5-placed")
    print(sb.debugDescription)
    let key = sb.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'key'")).firstMatch
    if key.exists {
      let c = key.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
      c.tap(); shot("6-tapped"); sleep(4); shot("7-reloaded")
      c.tap(); c.tap(); shot("8-twice"); sleep(6); shot("9-after")
    }
  }
}

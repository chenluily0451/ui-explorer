import AppKit
import ScreenCaptureKit

// Only return the tab content. Never write a desktop or whole-window capture.
@MainActor func capture() async throws {
    guard #available(macOS 14.0, *), CGPreflightScreenCaptureAccess() else {exit(2)}
    let args = CommandLine.arguments.dropFirst().compactMap { Double($0) }
    guard args.count == 7 else {exit(3)}
    let bounds = CGRect(x:args[0], y:args[1], width:args[2], height:args[3])
    let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly:true)
    let windows = content.windows.filter {
        $0.owningApplication?.bundleIdentifier == "com.google.Chrome" && $0.windowLayer == 0 && $0.frame == bounds
    }
    guard windows.count == 1 else {exit(4)}
    let filter = SCContentFilter(desktopIndependentWindow:windows[0])
    let scale = 1.0
    let width = Int((bounds.width*scale).rounded())
    let height = Int((bounds.height*scale).rounded())
    let viewportHeight = Int((args[5]*scale).rounded())
    guard abs(args[4]*scale-Double(width)) <= 1,viewportHeight>0,viewportHeight<height else {exit(5)}
    let cfg = SCStreamConfiguration()
    cfg.width=width
    cfg.height=height
    cfg.ignoreShadowsSingleWindow=true
    cfg.showsCursor=false
    let image = try await SCScreenshotManager.captureImage(contentFilter:filter, configuration:cfg)
    guard image.width == width, image.height == height,
          let crop = image.cropping(to:CGRect(x:0,y:height-viewportHeight,width:width,height:viewportHeight)),
          let png=NSBitmapImageRep(cgImage:crop).representation(using:.png, properties:[:]) else {exit(6)}
    FileHandle.standardOutput.write(png)
}
_ = NSApplication.shared
do {try await capture()} catch {exit(7)}

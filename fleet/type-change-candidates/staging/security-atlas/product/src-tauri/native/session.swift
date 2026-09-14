import Foundation
import AppKit

DispatchQueue.global().async {
    _ = FileHandle.standardInput.readDataToEndOfFile()
    exit(0)
}

let send: @Sendable (Notification) -> Void = { _ in
    FileHandle.standardOutput.write(Data([76]))
}
let center = NSWorkspace.shared.notificationCenter
let sleeping = center.addObserver(forName: NSWorkspace.willSleepNotification, object: nil, queue: nil, using: send)
let inactive = center.addObserver(forName: NSWorkspace.sessionDidResignActiveNotification, object: nil, queue: nil, using: send)
let locked = DistributedNotificationCenter.default().addObserver(forName: NSNotification.Name("com.apple.screenIsLocked"), object: nil, queue: nil, using: send)
RunLoop.main.run()

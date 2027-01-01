import SwiftUI

// UI-test carrier only. No web view, product assets, network, account or permission.
@main
struct AAOSProbeApp: App {
    var body: some Scene {
        WindowGroup {
            Text("AAOS isolated simulator UI-test carrier")
                .accessibilityIdentifier("aaos.qa.carrier")
        }
    }
}

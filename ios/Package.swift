// swift-tools-version: 6.0
import PackageDescription
let package = Package(
    name: "LearnHarness",
    platforms: [.iOS(.v17)],
    products: [.library(name:"LearnHarness",targets:["LearnHarness"])],
    targets: [.target(name:"LearnHarness",path:".",
        exclude:["Assets.xcassets","project.yml","xtool.yml","iPad-Info.plist"],
        sources:["LearnHarness.swift","Subscriptions.swift"],
        resources:[.copy("Offline")])],
    swiftLanguageModes:[.v5]
)

# Linux and iPad test guide

This project has two local build descriptions. `ios/Package.swift` and `ios/xtool.yml` are for Linux. `ios/project.yml` generates the Xcode project used by the release workflow. Both paths include the same Swift app, account bridge and prebuilt interface. No JavaScript build is required for installation.

## Native build and signing

The short path if an unsigned IPA has been built in GitHub Actions is to use the official [xtool Linux instructions](https://xtool.sh/documentation/xtooldocs/installation-linux) to install xtool and configure your signing identity. Use the iPad's USB-C cable, unlock it, trust your computer, and enable Developer Mode for development installs. In your own terminal run the following commands.

```sh
xtool devices
xtool auth login
xtool install --usb HarnessPocket-unsigned.ipa
```

Use your own Apple account locally. Never paste a password, verification code, developer key or token into chat or a repository. Read any certificate or application replacement prompts before proceeding. This project has no signing identity. You may need to trust your developer identity in iPad Settings after installing. The PC can be turned off after installation. A development profile must be renewed when it expires.

For a local source build use Swift 6.4, xtool 1.27 and a compatible Apple SDK from your own [Xcode download](https://developer.apple.com/download/all/?q=Xcode). Downloading Xcode can require Apple sign-in and accepting Apple's license. Run from the source project root.

```sh
xtool sdk install "/path/to/Xcode.xip" --slim
cd ios
xtool dev build --ipa -c release
xtool auth login
xtool dev run --usb
```

The build currently targets iPadOS 17 or later. Use a bundle identifier you can provision. Preserve the identifier and signing team across updates. A signing error or empty SDK path must be resolved before native tests. The unsigned IPA produced by CI is an alternative to compiling locally.

## USB interface test without signing

This runs in a temporary Safari automation window. It exercises the actual packaged interface with in-memory test storage and fake accounts. It cannot validate native Keychain storage, OAuth callbacks, live subscription eligibility or Files access. No WebDriverAgent installation, screen-unlock credentials, cloud account or model is used.

1. On iPadOS 18, turn on Web Inspector and Remote Automation in Settings → Apps → Safari → Advanced. See [Apple's WebDriver setup](https://developer.apple.com/documentation/safari-developer-tools/ios-enabling-webdriver).
2. Connect the unlocked iPad by USB. Leave it awake. Use a trusted Linux PC with usbmuxd running. Disconnect any other iOS test devices.
3. From the project root, use [pymobiledevice3](https://github.com/doronz88/pymobiledevice3) and Python 3.13. With uv installed, run the command below. The test loads its files over USB into the new automation tab. It closes only that test tab.

```sh
uv run --python 3.13 --with pymobiledevice3==11.84.0 python tests/ipad-usb.py
```

4. Check the output for PASS. Turn off both Safari developer switches afterward if you enabled them for the test. Safari can refuse an automation session while the iPad is locked or another client owns it. Keep the iPad awake, open Safari, and retry. The runner explicitly loads about:blank before the fixture so hash-based lesson navigation works on iPadOS 18.

## Native account checks

Use a disposable lesson and a small usage budget. The subscription flows below are implemented and tested with simulated responses. Provider-side eligibility and live device logins remain unverified.

1. Launch the signed app with no PC address and no sync folder. Turn your computer off. Keep the iPad connected to the internet.
2. Select **ChatGPT** from Subscriptions. Tap **Sign in with ChatGPT**. Review the app name and plan permission. Complete sign-in in the system browser sheet. Select a model from the returned list. Save. Ask for a short lesson, answer a recall question and check the next reply.
3. Repeat for **GitHub Copilot** and **Grok**. The app displays a device code and verification host. Use **Copy code and continue**. Check the provider, client name, permissions and code before approving. Cancel if they are unexpected. These two flows use the upstream Pi connectors, which may appear under provider-specific client names. Account policies can prevent access. No policy changes are attempted by this app.
4. Confirm that Strong handles lessons, Cheap handles graph and flashcard generation, and Vision handles lessons containing images. Leave the two optional slots at their default to use one model. All slots belong to the selected provider. Use a model that supports the relevant tools and image inputs.
5. Force-quit and reopen the app. Verify that the saved connection works without another login, including after token expiry. Disconnect the account locally. Confirm that further requests require explicit reconnection. Local disconnect does not revoke the remote grant or cancel your plan. Manage remote access with the provider.
6. Verify airplane-mode submissions, recovery after restart, sync in both directions and a conflicting offline edit. Use a dedicated private folder and confirm that its files contain no credentials, model configuration, notes database or flashcard schedule.
7. Test Pencil drawing, opening Notes in a lesson, flashcard generation, review and relaunch, and the plugin preferences. Test rotation, software keyboard visibility, large PDFs, images and device locking.

## Verification boundary

- Built the release on Linux using xtool 1.27.0, Swift 6.4.4 and the iPhoneOS 27.3 SDK extracted from Xcode 27.3. Verified the arm64 executable, iPad device family, iPadOS 17 minimum version and every bundled offline resource against source. No Apple SDK or signing material is included in the downloads.
- Signed and installed 0.1.0 over USB on an M1 iPad Air running iPadOS 18.7.8. The Safari test on this device passed the sample lesson, three simulated subscription choices, notes and conflict checks, Drawing Pad preferences, rich renderer registration, card generation and FSRS review. The 0.1.2 update also installed successfully. A separate 0.1.2 USB Safari run passed Grok 4.5 effort menu and high-effort bridge checks, home and lesson viewport bounds and all three rich SVG renderers. It used simulated accounts. Native overlay visibility and live model replies require a separate check.
- Node and Linux WebKit ran the bundled account code against test endpoints. A WebKit integration test selected each plan through the interface, completed a lesson request with the corresponding adapter and reloaded the stored reply. It rejected writes containing simulated credentials. The tests cover authorization, signed identity checks, model restrictions, inference, refresh, invalid nonce, missing scope, interrupted responses, rate limits, disconnect and credential isolation.
- Linux WebKit rendered SMILES, ABC and TikZ samples to SVG from the local bundle. It ran the account picker, local lesson, note and conflict checks, Drawing Pad preferences, rich renderer registration, flashcard generation, review scheduling and duplicate review protection. Chrome and WebKit tested offline reload and handoff to the real packaged PC server with simulated model and file services.

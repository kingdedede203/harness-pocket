# LearnHarness for iPad and PC

**Standalone personal preview for an 11-inch iPad, iPadOS 17 or later.** Built from [LearnHarness 0.9.3](https://github.com/amosblomqvist/learnharness/tree/60302c52a81f55b264c996d10a921969cb388fa5). The iPad runs the bundled interface, lesson logic and local storage. It sends requests directly to your chosen model provider. You can turn the PC off or skip sync altogether.

**Current status** — The Swift app was built on Linux and the first release installed over USB on an M1 iPad Air. A separate Safari test on that iPad passed with simulated accounts. Local Chrome and WebKit tests verified handoff to the packaged desktop app. Live provider access and cloud-folder delivery still need confirmation. This preview does not have complete desktop parity. See [Provider support and compatibility](COMPATIBILITY.md) before deciding whether to switch. Keep backups of important lessons.

## Subscription and plugin preview

The iPad app now includes direct ChatGPT, GitHub Copilot and Grok sign-in, with independent Strong, Cheap and Vision selections within a connection. Sign-in and plan requests have been tested with simulated providers. They still require verification on a signed device and eligible accounts. See [the Linux and iPad guide](IPAD-TESTING.md) for build instructions, USB tests and the current verification boundary.

### Setting effort in 0.1.4

Open This device and choose your connected subscription. Select a model and effort for Strong, Cheap and Vision, then tap Save provider. Cheap and Vision can use the Strong model at a different effort. Choose Same as Strong to inherit both. Each list reflects the levels supported by the model. The composer can still override Strong for an individual lesson.

### Changes in 0.1.2 and 0.1.3

- ChatGPT sign-in migrates the saved installation identifier to the [host ID format OpenAI specifies](https://developers.openai.com/siwc/token-sharing-open-source). Retry sign-in normally. No deletion or reset is needed.
- Choose effort using the pill beside the model. The home screen sets the default for new lessons. Each lesson can have its own model and effort on this device. The levels come from the desktop SDK. For example, Grok 4.5 has low, medium, high and xhigh. Account permissions can still restrict requests.
- The app extends under the system bars, requests hidden overlays and disables zoom and the outer scroll indicators. Swipe inside the sidebar, transcript or settings to scroll. iPadOS can still display system controls during gestures and multitasking.
- Failed requests show a provider and reason when available. Starting with 0.1.3, reopening a failed lesson and viewing its Resume button also show the saved reason. Old attempts from 0.1.0 lack these details. A sign-in alone does not establish model access.

### Session folders on iPad

Tap the folder icon beside session search to add a folder. The ellipsis beside a session or folder opens its actions, including Move to folder. You can rename folders and create subfolders. Removing a folder moves its contents up one level. Folder placement stays on the device.

### Opening long desktop conversations

The desktop companion renders the most recent messages first. Use **Load older messages** at the start of the visible transcript to reveal earlier pages. In-app Find opens the full history. The saved record and the tutor still receive the full conversation.

## 1. Get the iPad app

This source package includes the compiled interface in `ios/Offline`. The native build needs no LearnHarness server, Node setup, cloud account or embedded API key.

- **On Linux with the unsigned IPA** — Connect your unlocked iPad and use the [xtool installation steps](IPAD-TESTING.md#native-build-and-signing). No Swift or Xcode download is needed to sign a prebuilt IPA. Reinstall with the same Apple team and bundle identifier to preserve local data.
- **From a built GitHub release** — Download `LearnHarness-unsigned.ipa` from a release you trust. It needs Apple-compatible signing and provisioning for your iPad before installation. An unsigned IPA cannot be installed by tapping the file.
- **From the included GitHub workflow** — Place the contents of this folder at the root of your repository, including `.github`. Run **Actions → Build LearnHarness → Run workflow**. The iPad job runs on macOS and produces an artifact named **ipad**. Extract it and sign the IPA with your own provisioning setup. No Apple secrets are required to produce the unsigned artifact.
- **From a Mac with Xcode** — Install [XcodeGen](https://github.com/yonaskolb/XcodeGen). Run `cd ios && xcodegen generate && open LearnHarness.xcodeproj`. Choose your signing team, set your own unique bundle identifier, select the connected iPad and run. Keep that identifier consistent for updates. [Apple's Personal Team profiles](https://developer.apple.com/help/account/basics/about-your-developer-account/) expire after seven days. Do not delete the installed app to renew a profile. Deleting it can remove unsynced data.

For low-friction distribution beyond personal signing, a maintainer can arrange a signed distribution channel such as TestFlight. This package includes no account credentials, signed archive or TestFlight invitation.

## 2. Start a lesson with the PC off

1. Open the app. For subscriptions, select **ChatGPT**, **GitHub Copilot** or **Grok**, complete the browser confirmation, choose a model and save. Use an account authorized for the selected service. Subscription requests never switch to API-key billing on failure. For API access, select **OpenAI API**, **Anthropic API**, **Google Gemini API**, **xAI API** or **OpenAI-compatible**. Supply a model ID with function calling and your own API key. Use a vision-capable model for sketches and pictures. A custom endpoint needs the full HTTPS API base including its version path. Save the provider.
2. Choose Teach or Practice and ask a question. Use the paperclip to add files to your draft, or the pencil to draw and attach an image. Check the draft before sending. Text inserted into a lesson becomes part of its history.
3. Tap the status button beside Settings for provider controls, pending replies, transcript export and optional sync. **Extract this lesson** sends the new tutor prose to your provider for one extra model call. Graph additions stay local until you enable graph sync.
4. **Flashcards** appears in the sidebar. Create a deck and cards manually, or generate cards from notes or graph material using the Cheap role. Use a lesson’s **Open Notes** and **Drawing Pad** controls for written and handwritten work. Use the Study tools checkboxes in device settings to enable or disable bundled plugins. Disabled plugins keep their saved data. Plugin data remains local.
5. If the network goes away, main replies are saved locally. With the app open, an offline submission resumes on network return. A failed or interrupted request can require **Resume**. Check the transcript first to avoid paying twice. If several messages are entered before reconnection, the tutor can answer them together.

The native app keeps a provider key in device-only Keychain storage and uses protected local files for lessons. **Forget provider and key** removes the connection. Anyone using your unlocked app can send requests. The provider receives necessary lesson history, including submitted attachments. Keychain storage cannot protect a key on a compromised device. Use personal credentials with limited spending permissions. Never include your key in source or distributions.

## 3. Optional conversation and graph sync

Enable graph sync separately on both devices. On iPad, check **Sync knowledge graph** in **This device**. On the PC, use **Sync → Sync knowledge graph**. The choice is remembered.

Both devices publish propositions, reasoning links, provenance IDs, extraction coverage (lesson ID, content fingerprint, token count and processing time) and imported source labels in `lhg1-*.json` files alongside conversation records. New entries merge after the folder provider delivers them. Repeated scans deduplicate matching IDs and chains. Graph removals stay local and shared copies can restore entries. Graph layout, credentials, extraction billing data and original source paths stay local. Use a private folder. No model request runs when graph data arrives.

Use a **new, private folder** mirrored by a storage provider that supports both writable [iPad Files directories](https://developer.apple.com/documentation/uikit/providing-access-to-directories) and a normal desktop directory. For example, try an iCloud Drive folder with iCloud for Windows. For Linux choose a provider with a Linux sync client and a writable folder picker on iPad. Check that a small file travels both ways first. Some providers expose individual files only. Mark the directory available offline where possible.

**The folder contains readable conversation JSON.** It can include embedded images, private tool output and text from files. Anyone with write access can alter future model context. Never use a public folder, repository, entire drive, LearnHarness profile or credentials folder. Each device publishes all eligible local conversations when enabled. Use one dedicated folder per personal workspace and separate backups.

### iPad

Tap the device status button → **Choose folder**. Select the dedicated folder in Files and confirm access. You can do this before or after setting up the PC. Use **Sync now** to check, and **Disconnect** to stop future folder access. If Files revokes authorization, select the folder again. The iPad does not need a PC address or pairing code.

### PC

Download the [latest release](https://github.com/kingdedede203/harness-pocket/releases/latest). Run the EXE on Windows, install the DEB on Debian or Ubuntu, or use the RPM on Fedora. Launch **LearnHarness Companion** from the applications menu. The ZIP and tar.gz are portable alternatives.

Use the included companion PC build for ongoing work. It bundles the original production server, a dedicated Electron window and core plugins. The stock Electron installation has a different profile and will not pick up sync changes. Extract the archive fully. Keep its files together.

**Optional one-time import, before first launch.** Quit the old desktop app, back up its data, then run the command for your platform inside the extracted companion folder.

```sh
./node host/import.mjs "$HOME/.config/LearnHarness/data"
```

```powershell
.\node.exe host/import.mjs "$env:APPDATA\LearnHarness\data"
```

The importer copies chat records and top-level graph records to an unused destination and leaves the old profile alone. It skips credential files, settings, jobs and plugin data. Use a fresh profile if the destination is already populated. Never run two servers on the same profile.

**Open the app** with `./Start` on Linux or `Start.cmd` on Windows. The window connects to its own local tutor automatically. Close the previous companion server before starting it.

1. Select **Sync → Choose folder…** and choose the same private mirrored folder as the iPad. Confirm the folder and optionally enable **Sync knowledge graph**.
2. Use **Sync → Sync now** to check the folder. **Folder checked** means the local scan finished. The cloud client handles delivery. **Disconnect folder** stops transfers and keeps existing files.
3. The app remembers the folder. Its default workspace is `~/.learnharness-companion`. If an earlier launcher used a custom profile, set `LH_PROFILE` to that directory or put its absolute path on one line in `~/.learnharness-companion/desktop-profile.txt`. A different workspace has its own sessions, sign-ins and sync preferences.

For the optional browser host, run `./node host/start.mjs --sync "/path/to/private/folder"` on Linux or `.\node.exe host\start.mjs --sync "C:\path\to\private\folder"` on Windows. Open the printed address and pair using the terminal code. Add `--sync-graph` for graph sync. Browser **Connected** describes access to the host. Each workspace retains its own queued replies. Use the same `LH_PROFILE` for the browser host and standalone app if using a custom profile.

### When Files shows a newer date than the lesson

Check **Sync now** on both devices. In iPad device settings, check the open lesson's revision and side thread count. The iPad listens for folder changes while active and checks again periodically. The desktop writes a stable snapshot for earlier clients and a second copy under a fresh `lhv-…` name when the contents change. These are two delivery paths for the same lesson ID. The desktop retires its obsolete, unmodified delivery copies. Allow space for up to twice the desktop snapshot size.

A file provider can cache even the list of filenames. If the lesson stays behind, refresh your private sync folder in Files. On the iPad use **Refresh from Files…** and select the latest LearnHarness JSON files from that folder. The picker uses the same validation, conflict rules and local deletion history as automatic sync. Enable graph sync first to read graph files. Keep the shared folder private.

### What the status means

The iPad attempts to publish on local saves and checks the folder about every 12 seconds in the foreground. The PC checks about every 4.5 seconds when the companion is running. The storage provider controls cloud delivery. **Folder checked** confirms a local folder check. Older iPad builds call it **Synced**. It cannot confirm delivery to a sleeping PC. Open both apps in turn and verify the last message appears before continuing the same lesson. When disconnected, each keeps its own durable copy. Competing offline conversations can produce a second sidebar entry ending in **(offline copy)**. Deleting a synced lesson hides its ID on that profile. Other devices and the shared folder retain their copies. Fresh profiles can import them. See [deletion and conflict rules](SYNC-VERIFICATION.md).

For the full record format, limits and excluded data, see [the sync notes](COMPATIBILITY.md#what-happens-when-devices-switch). The separate browser mode in `web/` can still use the PC remotely via a private HTTPS proxy. That mode requires a live host for tutoring. Never expose the service publicly.

## Rebuild and test

Use Node 24, Git and Linux Chrome. The checked-in iPad interface can be rebuilt from the pinned upstream source with these commands. The same checkout builds the packaged PC app.

```sh
git clone https://github.com/amosblomqvist/learnharness.git upstream
git -C upstream checkout 60302c52a81f55b264c996d10a921969cb388fa5
cd upstream
npm ci
npm run plugins:setup
npm run plugins:build-core
node --import tsx ../mobile/build.mjs
npm run build
node scripts/build-server.mjs
cd ..
node tests/subscriptions.test.mjs
node tests/turns.test.mjs
node tests/replication.test.mjs
node host/package.mjs upstream
node tests/independent.mjs upstream LearnHarness-Host
node tests/browser.mjs upstream LearnHarness-Host
```

For plugin and account UI tests, run `node tests/ipad-smoke.mjs` with `LH_WEBKIT` pointing to a directory with Playwright and WebKit installed. The same variable enables WebKit for `tests/subscriptions.test.mjs`. By default that test runs locally in Node. Set `CHROME` to override the Chrome executable. For Linux WebKit, set `LH_WEBKIT` to a directory with Playwright and its WebKit browser installed. The independent test loads the actual local UI, simulates the Swift bridge, disconnects networking, reloads, answers a recall question, builds a plan, starts a separate PC profile and verifies a round trip. It also checks practice, provider request formats, sketches, note attachments, local graph extraction and Markdown export. The PC browser test covers the optional remote reader and queue. Neither test submits to a paid API.

Before sharing a release, verify a physical iPad installation, Keychain persistence and forgetting, locked-device behavior, Files permission after a restart, actual cloud convergence, Pencil input, PDF import, rotation and paid provider tool calls with a small test budget. Test offline edits to both copies with a disposable lesson. Confirm a backup branch appears and subsequent retries add no further copies.

Manual runs produce artifacts for testing. Pushing a `companion-v*` tag matching the iPad marketing version publishes a GitHub release automatically once all three builds pass. The release includes desktop installers, portable archives, an unsigned IPA and SHA256SUMS. The workflow builds Windows and Linux x64 packages plus an unsigned iPad IPA. It uses the precompiled iPad resources. Regenerate them after editing `mobile/` or `sync/records.mjs`.

## Source and license

AGPL-3.0-only. See [LICENSE](LICENSE). LearnHarness, the interface and the icon originate with Amos Blomqvist and contributors. This independent project adds a local tutor, Swift wrapper, sketch input, folder replication, PC gateway and release workflow. The desktop archive includes the pinned source in `upstream-source.zip` and the Node license separately. Notices for the iPad scripts and fonts are included under `ios/Offline`. Keep the corresponding source available when distributing builds or serving modifications.


## Publishing your fork

This repository ships the companion source and bundled iPad web assets. The release workflow builds the desktop packages and an unsigned iPad IPA. Personal profiles, Dropbox folders, credentials and provisioning files belong outside this repository. Push the main branch to your GitHub remote. Push a tag such as `companion-v0.1.12` when you want GitHub Actions to publish a release.

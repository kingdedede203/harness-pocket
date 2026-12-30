![Harness Pocket — Start a lesson on your PC. Pick it up on your iPad.](brand/banner.png)

[**Download the latest release**](https://github.com/kingdedede203/harness-pocket/releases/latest) · [Setup guide](GUIDE.md) · [Supported providers and features](COMPATIBILITY.md)

Harness Pocket is an AI tutor for iPad, Windows, and Linux. Both apps work independently. You can study on your iPad while your PC is off.

## Start a lesson

1. **Install the app.** On Windows, run the EXE. On Linux, install the DEB or RPM. On iPadOS 17 or later, [sign and install the unsigned IPA](IPAD-TESTING.md#native-build-and-signing).
2. **Connect a model.** Open Settings on PC or tap the device button next to Settings on iPad. Sign in with ChatGPT, GitHub Copilot, or Grok, or enter an API key.
3. **Choose Teaching** and type what you want to learn.

## Sync your devices

Choose the same private cloud folder under **Sync → Choose folder** on PC and **This device → Choose folder** on iPad. Dropbox works with Linux and iPad Files. Enable **Sync knowledge graph** on both devices to share concepts and extraction progress.

The folder contains readable conversations and attachments. Wait for the latest reply to appear before switching devices. [Troubleshoot sync](GUIDE.md#when-files-shows-a-newer-date-than-the-lesson)

## License

[AGPL-3.0-only](LICENSE). Harness Pocket is an independent fork of [LearnHarness](https://github.com/amosblomqvist/learnharness/tree/60302c52a81f55b264c996d10a921969cb388fa5) by Amos Blomqvist and contributors. This fork adds an iPad app, desktop packaging, and folder sync. The new pocket icon draws on the two circles in the original LearnHarness mark.

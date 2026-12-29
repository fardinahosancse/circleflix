# LocalCast Share

LocalFlix on an Android phone or TV, played from your computer over the home network.

```
Computer (LocalFlix)                            Phone (LocalCast Share)
library, provider, internet, history   ──────►  the same pages in a web view
original file, byte for byte           ──────►  mpv unpacks and shows it
```

## Why the phone has its own mpv

A film is stored compressed. Something has to unpack it into pictures, and unpacked 1080p video is about
75 MB per second, more than most home Wi-Fi carries. If the computer did the unpacking, it would have to
compress the pictures again before sending them: worse quality, delay, and a busy computer. The phone would
still need a player for the result. So the computer sends the file as it is, and mpv on the phone does what
mpv on the computer does. Subtitles, audio tracks and all formats work the same way.

## The server (`src/main/share.js`)

Off until it is switched on in Settings. TCP and UDP port 8420.

- **Finding it:** the phone asks the network over UDP, the computer answers with its name and port. An address can be typed instead.
- **Pairing:** a 6-digit code, valid for one phone. Five wrong codes give a new code and a pause of a minute. The phone gets its own random key; the computer stores only its hash. Every phone can be removed in Settings.
- **Who may connect:** private network addresses only. Requests made for another host name or by another web page are refused.
- **What a phone may do:** the calls listed in `api()`, such as browse, play, history, list and own preferences. It cannot change folders, downloads, providers or keys, and never sees a path of the computer.
- **Provider videos** pass through the computer, and only from the servers named in the provider file, redirects included.
- **Not encrypted.** A computer at home has no certificate, so use it only in a Wi-Fi you trust.

`src/renderer/phone.js` gives the desktop's pages the same `window.lf` over the network, and `phone.css` lays them out for a phone. A change in the pages needs no new app.

## On a TV

The same APK. It appears on the TV's home screen and uses the desktop's layout, larger (`tv.css`). `tv.js` moves the focus with the arrow keys. In the player, left and right jump, OK pauses or presses *Skip intro*, up or down opens the controls, and the play and skip keys of the remote control work too.

To try it on a phone emulator, use a debug build:

```
adb shell am start -S -n net.localflix.share/.MainActivity --ez tv true
```

## The app (`android/`)

Kotlin, one activity with three layers: mpv's picture, the player controls, the pages. It finds and pairs the computer and plays through [libmpv-android](https://github.com/jarnedemeulemeester/libmpv-android) with the phone's hardware decoder. Android 8 or newer.

In the emulator the computer is `10.0.2.2:8420`.

`gradlew assembleRelease` signs with the Android key of the computer it runs on (`~/.android/debug.keystore`). Android installs an update over the old version only if the same key signed it, so build every published APK on the same computer and keep a copy of that file somewhere safe. Never add it to this repository.

## Not there yet

- Playing on when the app is in the background
- Downloading to the phone
- iPhone

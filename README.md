<div align="center">
  <img src="src/renderer/logo.svg" width="420" alt="LocalFlix">
  <p><b>Your own movies and series, with the feel of a streaming service.</b><br>
  Works offline. Plays everything with <a href="https://mpv.io">mpv</a>. Watch on your phone too.</p>

  <a href="https://github.com/fardinahosancse/circleflix/releases/latest"><img src="https://img.shields.io/github/v/release/fardinahosancse/circleflix?color=ffb02e&label=download" alt="Latest release"></a>
  <a href="https://github.com/fardinahosancse/circleflix/actions/workflows/release.yml"><img src="https://github.com/fardinahosancse/circleflix/actions/workflows/release.yml/badge.svg" alt="Build"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20%2B%20Android-blue" alt="Windows and Android">
</div>

![Home](docs/screenshots/home.jpg)

LocalFlix was called CircleFlix in version 1. Installing it replaces CircleFlix and keeps your profile, history and list.

## Download

From the **[Releases page](https://github.com/fardinahosancse/circleflix/releases/latest)**:

| File | What it is |
| --- | --- |
| `LocalFlix-Setup-x.y.z.exe` | LocalFlix for Windows, installed with a Start menu entry |
| `LocalFlix-Portable-x.y.z.exe` | LocalFlix for Windows as a single file, nothing to install |
| `LocalCast-Share-x.y.z.apk` | The Android app that plays from your computer (Android 8 or newer) |

None of them is signed with a store certificate, so the first start asks once more: on Windows choose
**More info → Run anyway**, on Android allow installing from your browser or file manager.

## Features

### Your library
- Add folders or files. Movies, series and episodes are recognised from their names
- Posters, descriptions and logos are looked up online and kept for offline use. Only title and year are sent, and it can be switched off
- Continue watching, My list, history, recommendations, *Surprise me* and search
- Collections, own details and posters, duplicates, a check for damaged files
- Several profiles, each with its own history, list, statistics and dark or light theme. A private session leaves no history

![Title page](docs/screenshots/title.jpg)

### The player
- All common formats, decoded on the graphics card where possible
- Audio tracks, two subtitles at once, subtitle size, colour and timing, chapters, speed, A-B repeat, picture and sound settings
- Subtitle search with your own OpenSubtitles or SubDL key. *Match to the voices* corrects a subtitle that is off
- Skips intros and credits, found by comparing the sound of two episodes
- Equalizer, clearer voices, bookmarks, own keyboard shortcuts, mpv scripts and shaders
- Opens addresses too: http, ftp, rtsp and more. Picture-in-picture

![Player](docs/screenshots/player.jpg)

### On your phone and TV: LocalCast Share
- The same LocalFlix on Android and Android TV. Files, provider and internet stay on the computer, the phone or TV only streams
- The computer sends the original file and mpv on the phone plays it: no loss of quality, hardly any load on the computer
- Progress is shared with the computer. [How it works](docs/LOCALCAST.md)

| Home | Title page |
| --- | --- |
| <img src="docs/screenshots/phone-home.jpg" width="320" alt="Home on the phone"> | <img src="docs/screenshots/phone-title.jpg" width="320" alt="Title page on the phone"> |

![Player on the phone](docs/screenshots/phone-player.jpg)

On a TV everything works with the arrow keys, OK and Back of the remote control:

![LocalFlix on a TV](docs/screenshots/tv.jpg)

### Online mode (optional)
- Connects one movie server of your local network, described by a [provider file](docs/PROVIDERS.md). CircleFTP is included
- Downloads with a queue, pause and resume, into a `LocalFlix` folder in a place you choose

![Online mode](docs/screenshots/online.jpg)

> **Unofficial project.** LocalFlix is not affiliated with Circle Network or any other provider. It hosts no
> content; it plays your files and what your connection can already reach.

## Watch on your phone or TV

1. On the computer: **Settings → Integrations → LocalCast Share**, switch it on.
2. Install the APK and open it on a phone or Android TV in the same home network.
3. Choose your computer and enter the 6-digit code.

LocalFlix has to stay open. If Windows asks, allow it on *private* networks.

![Settings](docs/screenshots/settings.jpg)

## Keyboard shortcuts

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| `Space` / `K` | Play / pause | `F` | Full screen |
| `←` / `→` | Back / forward | `M` | Mute |
| `↑` / `↓` | Volume | `C` / `A` | Subtitles / audio |
| `N` / `P` | Next / previous episode | `E` | Episodes |
| `[` / `]` | Slower / faster | `I` | Picture-in-picture |
| `Z` / `X` | Subtitles earlier / later | `S` | Screenshot |
| `Ctrl+O` | Open a file or address | `/` | Search |

## Run from source

Requires [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/fardinahosancse/circleflix.git
cd circleflix
npm install
npm start
```

`npm test` runs the tests, `npm run dist` builds the Windows files into `dist/`.
The Android app is a normal Gradle project: open `android/` in Android Studio, or run `gradlew assembleRelease` there.

```
src/main/       Library, player, downloads, providers, phone server
src/renderer/   Pages and player controls, also used by the phone
android/        LocalCast Share
build/          Icon, installer, mpv download
docs/           Provider files, LocalCast Share, screenshots
```

## Releasing

Pushing a tag `vX.Y.Z` runs [the workflow](.github/workflows/release.yml), which builds the Windows files and
publishes the release. The APK is built and added from the developer's computer, because
[Android updates need the same signing key](docs/LOCALCAST.md#the-app-android) every time.

## Roadmap

What is built, and what is left out on purpose: [docs/ROADMAP.md](docs/ROADMAP.md). Everything from A to Z, with what is pending: [docs/localflix/LOG.md](docs/localflix/LOG.md).

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## Bugs and feedback

Found a problem? **[Open an issue](https://github.com/fardinahosancse/circleflix/issues)** with the title you were watching and what happened.

## Credits and licenses

- Developer: **[S.M.Fardin Ahosan](https://github.com/fardinahosancse)**
- LocalFlix source code: [MIT](LICENSE)
- Playback: [mpv](https://mpv.io), a separate program on Windows ([license](build/mpv-license.txt)). On Android through
  [libmpv-android](https://github.com/jarnedemeulemeester/libmpv-android), which makes the APK as a whole GPL-3.0-or-later
- Icons: [Lucide](https://lucide.dev) (ISC). Fonts: Bebas Neue and Plus Jakarta Sans (OFL)
- This product uses the TMDB API but is not endorsed or certified by TMDB

# LocalFlix: the full log

Everything about LocalFlix from A to Z: what was asked for, what is done, what is pending, what was left out and why.
This is a living document. [How to keep it up to date](#how-to-keep-this-log-up-to-date) is at the end.

| | |
| --- | --- |
| Last update | 29 December 2026 |
| Published | [LocalFlix 2.2.0](https://github.com/fardinahosancse/circleflix/releases/tag/v2.2.0) for Windows and LocalCast Share 2.2.0 for Android phones and TVs |
| Automatic tests | 37, all pass |

**Status words**

| Word | Meaning |
| --- | --- |
| Done | Built, and checked in the running app or by an automatic test |
| Built | The code is there, but nobody has tried this exact part in the real app or on a real device |
| Pending | Still to do |
| Left out | Decided against, with the reason |

## Contents

1. [What LocalFlix is](#1-what-localflix-is)
2. [Pending](#2-pending)
3. [Timeline](#3-timeline)
4. [Every request and its result](#4-every-request-and-its-result)
5. [Done: the Windows app](#5-done-the-windows-app)
6. [Done: phone and TV](#6-done-phone-and-tv)
7. [Done: design](#7-done-design)
8. [A to Z of features](#8-a-to-z-of-features)
9. [Left out, and why](#9-left-out-and-why)
10. [Decisions](#10-decisions)
11. [Problems found and fixed](#11-problems-found-and-fixed)
12. [How it was tested](#12-how-it-was-tested)
13. [How it is built](#13-how-it-is-built)
14. [Known limits](#14-known-limits)
15. [How to release](#15-how-to-release)
16. [How to keep this log up to date](#how-to-keep-this-log-up-to-date)

---

## 1. What LocalFlix is

A film and series library for your own files, with a player built on [mpv](https://mpv.io). It works without
the internet. Two things are optional: a movie server in the local network (Online mode), and an Android app that shows
the same library on a phone or TV and plays the files from the computer.

It began as CircleFlix, a player for the CircleFTP servers. Version 2 turned that around: your own library first, the
server second.

The idea behind it: the playback of mpv, the formats of VLC, the order of Jellyfin, a modern look, light, and local first.

---

## 2. Pending

### 2.1 To do next

| # | What | Why it is open |
| --- | --- | --- |
| 1 | Try LocalCast Share on a real Android TV | Only tested on a phone emulator set to TV size, with the keys of a remote control |
| 2 | Try LocalCast Share on a real phone | Only tested on an emulator |
| 3 | Install 2.x over a real CircleFlix 1.x | The takeover of old data is written, the installer itself was not run over an old installation |

### 2.2 Built, but not tried in the real app

| Part | What was checked | What is missing |
| --- | --- | --- |
| M3U import and export | Reading and writing, by automatic test | The two file dialogs |
| Adding an audio file in the player | Nothing beyond the code | Choose a file and listen |
| Saving a problem report | Nothing beyond the code | Save one and read it |
| Leave out a folder | The library part, by automatic test | The button and its folder dialog |
| TMDB, OpenSubtitles and SubDL | Answers of test servers | Real accounts with real keys |
| Finding the computer by itself over Wi-Fi | Pairing by typed address in the emulator | Real Wi-Fi with a real phone |
| The question of the Windows firewall | Nothing | First start of LocalCast Share on a clean computer |
| APK for real phones (arm64, armv7) | It builds and is signed | Starting it on a real device |

### 2.3 Small things

| What | Detail |
| --- | --- |
| Genre links | A genre on a title page opens under *Movies*, even when the title is a series. The page shows both kinds, only the marked tab is misleading |
| Player picture of the phone in the README | Still shows the look of 2.0.0 |
| Keyboard table in the README | Shows the most used keys. The full list is in Settings and [below](#keyboard-shortcuts) |
| Windows warning on first start | The exe files are not signed, so Windows shows "More info → Run anyway". A certificate costs money every year |

### 2.4 Ideas, not started

| Idea | Note |
| --- | --- |
| Sound continues when the phone app is in the background | Playback pauses today |
| Downloads to the phone | Needs storage handling and rules for playing offline |
| iPhone and iPad | Needs a separate app and an Apple developer account |

---

## 3. Timeline

### 21 November 2026: CircleFlix 1.0.0

| Commit | What |
| --- | --- |
| `5d24255` | CircleFlix 1.0.0, a player for CircleFTP in the style of a streaming service |
| `d9de50a` | Clear messages for servers that do not answer and files that are missing |
| `677749c` | Window at its standard size, maximized or full screen |
| `7ee09ce` | Profile picture upload fixed, photo cropper added |
| `fb58164` | A season added at once keeps the order of its episodes |
| `c14336b` | Downloads page with one folder per title |
| `8671300` | README and changelog |
| `dfda48e` | GitHub builds and publishes the Windows files |

### 29 December 2026: LocalFlix 2.0.0

| Commit | What |
| --- | --- |
| `c7b453c` | New name, offline library, mpv player, provider files, integrations, profiles, LocalCast Share for Android |
| `0db8539` | White outline LF icon without a background |

Published as [v2.0.0](https://github.com/fardinahosancse/circleflix/releases/tag/v2.0.0) with three files:
`LocalFlix-Setup-2.0.0.exe`, `LocalFlix-Portable-2.0.0.exe` and `LocalCast-Share-1.0.0.apk`.

### 29 December 2026: LocalFlix 2.2.0

The version number 2.1.0 was prepared but never published: its video could stay black. The tag `v2.1.0` has no release. From 2.2.0 on, the Windows and the Android app carry the same number.

The rest of the roadmap, Android TV, the quieter design, and this log. The short form is in the [changelog](../../CHANGELOG.md).

---

## 4. Every request and its result

| # | Request | Result | Status |
| --- | --- | --- | --- |
| 1 | Rename CircleFlix to LocalFlix | App, installer, pages, documents. The repository keeps its address | Done |
| 2 | Make it an offline player with its own library | Folders and files, automatic titles, artwork, history, profiles | Done |
| 3 | The new installer replaces the old app | Same app id as CircleFlix, old data is read once and never changed | Built |
| 4 | Use mpv instead of converting with FFmpeg | mpv 0.42.0 plays the original file | Done |
| 5 | OpenSubtitles and SubDL as integrations, one search for both, results in groups | Connect in Settings, one search, grouped per service | Built, needs real keys |
| 6 | TMDB artwork for local videos, with token or key | Connect in Settings, either works | Built, needs real keys |
| 7 | TMDB only for local videos that are there | Never asked about provider titles or missing files, fixed by an automatic test | Done |
| 8 | Work through the roadmap in phases | See [chapter 5](#5-done-the-windows-app) and [chapter 9](#9-left-out-and-why) | Done |
| 9 | Providers as JSON files | [Provider files](../PROVIDERS.md). CircleFTP is one of them | Done |
| 10 | Fresh installation, Offline and Online switch, Local at the bottom, LocalFlix download folder, repair of cancel | All in 2.0.0 | Done |
| 11 | A look like Prime Video | Slim side bar, large hero, tabs, rows, numbered chart | Done |
| 12 | Why is FFmpeg needed when streaming directly? | It is not. FFmpeg was removed, mpv does all of it | Done |
| 13 | Android app called LocalCast Share | Published as version 1.0.0 | Done |
| 14 | Why does the phone need mpv too? | Explained in [LOCALCAST.md](../LOCALCAST.md#why-the-phone-has-its-own-mpv) and in [Decisions](#10-decisions) | Done |
| 15 | New logo everywhere | App, installer, phone, README | Done |
| 16 | Opening animation | Letters drop, stand, and light runs over them | Done |
| 17 | Push to GitHub, exe and APK in one release | [v2.0.0](https://github.com/fardinahosancse/circleflix/releases/tag/v2.0.0) | Done |
| 18 | README and all documents with proper pictures | Done for 2.0.0, renewed for 2.2.0 except one picture | Done |
| 19 | Icon as a white outline without a background | Done. Android launchers always need a background, there it is the dark colour of the app | Done |
| 20 | The remaining player features | See [Player](#52-player) | Done |
| 21 | No phone as a remote control | Not built | Left out |
| 22 | Android TV | See [TV](#62-android-tv) | Done on an emulator, real TV pending |
| 23 | Follow the unslop skill and make the design beautiful | See [Design](#7-done-design) | Done |
| 24 | This log in its own folder, on GitHub | `docs/localflix/LOG.md` | Done |
| 25 | Video is black although it plays | Fixed, see [chapter 11](#11-problems-found-and-fixed) | Done |
| 26 | Side bar see-through like Prime Video | The picture reaches under it, with a soft shade | Done |
| 27 | Version on the opening screen and at the logo | Bottom right corner on computer, phone and TV. At the logo when the side bar is open | Done |
| 28 | Same version for Windows and Android | Both are 2.2.0 | Done |

---

## 5. Done: the Windows app

### 5.1 Library

| Feature | Since | Detail |
| --- | --- | --- |
| Folders and single files | 2.0.0 | Add by button or by dropping them on the window |
| Watching folders | 2.0.0 | New files appear by themselves. A drive that is not connected keeps its titles |
| Titles from file names | 2.0.0 | `The.Office.US.S02E01.720p.mkv` becomes The Office US, season 2, episode 1. Folder names fill in what is missing |
| Artwork and details | 2.0.0 | TMDB first when connected, then Cinemeta, TVmaze and iTunes. Only title and year are sent. Can be switched off |
| Pictures from the video | 2.0.0 | When no poster is found |
| Wrong title or poster | 2.0.0 | Search again, or choose your own picture |
| Search, filters, sorting | 2.0.0 | By title, year, genre, actor and director |
| Home | 2.0.0 | Continue watching, tonight's picks, recently added, genres, *Surprise me* |
| Edit details | 2.2.0 | Your own title, year, genres and description win over every catalog |
| Collections | 2.2.0 | Any titles in your order, played one after another |
| M3U playlists | 2.2.0 | Import and export. Files are written relative to the playlist, so the folder can be moved |
| Leave out a folder | 2.2.0 | A folder inside a library folder can be skipped |
| Duplicates | 2.2.0 | Lists the same film or episode with the best quality first. LocalFlix never deletes files |
| Check for damage | 2.2.0 | Reads picture and sound of every file of a title and lists the places with errors |

### 5.2 Player

**Playing**

| Feature | Since |
| --- | --- |
| All formats mpv can play, decoded on the graphics card where possible | 2.0.0 |
| Files, and addresses such as http, ftp and rtsp | 2.0.0 |
| Resume, next episode with countdown, episode list | 2.0.0 |
| Chapters, speed, single frames, repeat a part, screenshots | 2.0.0 |
| Picture in picture, sleep timer | 2.0.0 |
| Preview picture on the seek bar | 2.0.0 |
| Ask before continuing in the middle | 2.2.0 |
| Skip intros and credits, by button or by itself | 2.2.0 |
| Next episode offered when the credits begin | 2.2.0 |
| Bookmarks with names, jump to a typed time | 2.2.0 |
| Own keyboard shortcuts, mouse click and mouse wheel | 2.2.0 |

**Subtitles**

| Feature | Since |
| --- | --- |
| Tracks in the video, files next to it, files dropped on the player | 2.0.0 |
| Two subtitles at once | 2.0.0 |
| Search in OpenSubtitles and SubDL, by itself if you like | 2.0.0 |
| Delay, and sync by pressing a button when a line is heard | 2.0.0 |
| Size, position, colour, dark box | 2.0.0 |
| **Match to the voices**: listens to the video and corrects a shifted subtitle, and one made for another frame rate | 2.2.0 |
| Font, outline, shadow, four ready-made styles | 2.2.0 |
| Subtitles move up while the controls are visible | 2.2.0 |

**Sound**

| Feature | Since |
| --- | --- |
| Audio track, remembered language, delay, output device | 2.0.0 |
| Even out loud and quiet parts | 2.0.0 |
| Equalizer, clearer voices | 2.2.0 |
| Speaker layout | 2.2.0 |
| Audio from a separate file | 2.2.0 |
| Own volume for one title | 2.2.0 |

**Picture**

| Feature | Since |
| --- | --- |
| Shape, rotation, crop, deinterlace, brightness, contrast, colours | 2.0.0 |
| Ready-made looks, and settings remembered per title | 2.2.0 |
| Quality levels Light, Normal and High | 2.2.0 |
| Read ahead 128 MB, 512 MB or 1 GB for videos from the network | 2.2.0 |

**For the curious**

| Feature | Since |
| --- | --- |
| Live playback details | 2.2.0 |
| Problem report without folder names or addresses | 2.2.0 |
| Add-ons: mpv scripts (`.lua`, `.js`) and picture shaders (`.glsl`, `.hook`), off until switched on | 2.2.0 |

#### Keyboard shortcuts

Every key can be changed in **Settings → Keyboard shortcuts**, separately for each profile.

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| `Space` | Play or pause | `C` | Subtitle panel |
| `←` `→` | Skip back, forward | `T` | Subtitles on or off |
| `O` | Skip intro or credits | `Z` `X` | Subtitles earlier, later |
| `N` `P` | Next, previous episode | `A` | Audio panel |
| `Page up` `Page down` | Next, previous chapter | `V` | Picture and tools |
| `Home` | Go to the start | `E` | Episode list |
| `G` | Jump to a time | `F` | Full screen |
| `B` | Add a bookmark | `I` | Picture in picture |
| `↑` `↓` | Louder, quieter | `[` `]` | Slower, faster |
| `M` | Mute | `Backspace` | Normal speed |
| `R` | Repeat a part | `,` `.` | Previous, next frame |
| `S` | Screenshot | `D` | Playback details |

The digits jump to 10 to 90 percent and `Esc` goes back. These cannot be changed.

### 5.3 Online mode, providers and downloads

| Feature | Since | Detail |
| --- | --- | --- |
| Offline and Online switch | 2.0.0 | Offline contacts no movie server. A fresh installation starts offline |
| Provider files | 2.0.0 | One JSON file describes a server: its folders or its catalog. [All fields](../PROVIDERS.md) |
| CircleFTP | 1.0.0 | Included. A provider file since 2.0.0 |
| Download queue | 1.0.0 | Two at a time, pause, resume, also after a restart |
| LocalFlix folder | 2.0.0 | Downloads go to a `LocalFlix` folder in the place you choose |

### 5.4 Profiles, privacy and settings

| Feature | Since | Detail |
| --- | --- | --- |
| Several profiles | 2.0.0 | Own history, list, statistics, player settings and theme |
| Statistics | 1.0.0 | Time watched, time of day, most watched |
| Dark and light theme | 1.0.0 | Saved per profile |
| Encrypted keys | 2.0.0 | With the Windows account. Never shown to a page or a phone |
| Private session | 2.2.0 | Nothing is written down until it ends or LocalFlix closes. Phones keep their own history |
| Limited history | 2.2.0 | Forever, 1 year, 90 days or 30 days |
| Size of text and buttons | 2.2.0 | 90 to 150 percent |
| Window | 2.2.0 | Opens maximized if it was closed that way |

---

## 6. Done: phone and TV

### 6.1 LocalCast Share on a phone

| Feature | Since | Detail |
| --- | --- | --- |
| Same pages as on the computer | 1.0.0 | Laid out for a phone. A change of the pages needs no new app |
| Original file, no conversion | 1.0.0 | mpv on the phone unpacks it, the computer has almost nothing to do |
| Finds the computer | 1.0.0 | Over the home network, or by typed address |
| Pairing | 1.0.0 | 6-digit code for one phone. Five wrong codes give a new code and a pause of a minute |
| Shared progress | 1.0.0 | Stop on the phone, continue on the computer |
| Remove a phone | 1.0.0 | In Settings, at once |
| Subtitle outline, shadow and speed, equalizer, bookmarks | 2.2.0 | As on the computer |

A phone sees no folder names, cannot change folders, downloads, providers or keys, and works only from private network addresses.

### 6.2 Android TV

Since 2.2.0, in the same APK.

| Feature | Detail |
| --- | --- |
| Entry on the TV's home screen | With its own banner. No touch screen needed |
| Large layout | The desktop's pages at about 1.7 times the size, with room at the edges |
| Arrow keys, OK and Back | Moves through rows, menus, dialogs and settings, and returns to the last place after a video |
| In the player | Left and right skip, OK pauses or presses *Skip intro*, up or down opens the controls |
| Media keys | Play, pause, stop, back, forward, next, previous and subtitles |

---

## 7. Done: design

| Step | What changed |
| --- | --- |
| 2.0.0 | Slim side bar, large hero, tabs, rows, numbered chart, new logo, opening animation |
| 2.2.0 colour | Neutral greys instead of blue surfaces. Amber is the only accent: progress, selection, switches |
| 2.2.0 type | Fewer and lighter weights, no labels in capitals. The large film title type stays |
| 2.2.0 shapes | Five corner sizes instead of more than fifteen, fewer frames |
| 2.2.0 motion | Cards no longer jump or grow. A white ring marks the one you point at |
| 2.2.0 pages | Settings with names on the left and controls on the right, statistics as large numbers, calm folder list |
| 2.2.0 side bar | No surface of its own. The picture of a title runs under it |
| 2.2.0 detail | The line with a round head from the seek bar marks everything that is partly watched |

The direction came from the [unslop](https://heydamir.design/unslop) guide by Damir Sokolovsky (CC BY 4.0).

---

## 8. A to Z of features

| Feature | Status | Where |
| --- | --- | --- |
| Add-ons (scripts, shaders) | Done | Settings → Player add-ons |
| Android phone app | Done on an emulator | LocalCast Share |
| Android TV | Done on an emulator | LocalCast Share |
| Artwork from the internet | Done | Settings → Artwork |
| Audio from another file | Built | Player → Audio |
| Audio visualisation | Left out | |
| Bookmarks | Done | Player, `B` and `G` |
| Chapters | Done | Player |
| Clearer voices | Done | Player → Audio |
| Collections | Done | My list |
| Continue watching | Done | Home |
| Credits, skip | Done | Player, `O` |
| Damage check | Done | Title page → … |
| Details, own | Done | Title page → … |
| DLNA | Left out | |
| Downloads | Done | Online mode |
| Downloads to the phone | Pending, idea | |
| Duplicates | Done | Settings → Library folders |
| Episodes and next episode | Done | Player |
| Equalizer | Done | Player → Audio |
| Folder, leave out | Built | Settings → Library folders |
| Graphics card decoding | Done | Settings → Playback |
| History, limited | Done | Settings → Privacy |
| Intros, skip | Done | Player, `O` |
| iPhone app | Pending, idea | |
| Jump to a time | Done | Player, `G` |
| Keyboard shortcuts, own | Done | Settings |
| Light theme | Done | Settings → Appearance |
| M3U playlists | Built | My list |
| Mouse click and wheel | Done | Settings → Playback |
| Network addresses | Done | Open, `Ctrl+O` |
| Offline and Online | Done | Top bar |
| OpenSubtitles | Built, needs a real key | Settings → Integrations |
| Phone as a remote control | Left out | |
| Picture in picture | Done | Player, `I` |
| Picture quality levels | Done | Settings → Playback |
| Private session | Done | Settings → Privacy |
| Profiles | Done | Side bar |
| Provider files | Done | Settings → Internet provider |
| Read ahead | Done | Settings → Playback |
| Repeat a part | Done | Player, `R` |
| Report for problems | Built | Player |
| Resume, or ask first | Done | Settings → Playback |
| Screenshots | Done | Player, `S` |
| Search | Done | Top bar, `/` |
| Sleep timer | Done | Player |
| Speaker layout | Done | Player → Audio |
| Statistics | Done | Profile |
| SubDL | Built, needs a real key | Settings → Integrations |
| Subtitle match to the voices | Done | Player → Subtitles |
| Subtitle styles | Done | Player → Subtitles |
| Subtitle translation | Left out | |
| Subtitles, two at once | Done | Player → Subtitles |
| Sync between computers | Left out | |
| TMDB | Built, needs a real key | Settings → Integrations |
| Volume per title | Done | Player → Audio |
| Watch together | Left out | |
| Zoom of the window | Done | Settings → Appearance |

---

## 9. Left out, and why

| Feature | Reason |
| --- | --- |
| Phone as a remote control | Decided against |
| Subtitle translation | Needs a paid service, or a language model of several gigabytes |
| Watch together | Needs a server both sides can reach |
| Sync between computers | Needs a server or an account. Phones and TVs already share the computer's history |
| DLNA | LocalCast Share does the same with resume, subtitles and pairing, which DLNA lacks |
| Sound visualisation | LocalFlix plays films and series, not music |
| Converting video | The original file is always played. Converting costs quality, time and power |

---

## 10. Decisions

| Decision | Reason |
| --- | --- |
| mpv is a separate program | A crash of the player does not take the app with it, and mpv can be updated alone |
| The controls lie in a transparent window above the video | mpv draws straight to the screen with the graphics card, the controls stay a normal page |
| The phone has its own mpv | Unpacked 1080p video is about 75 MB per second, too much for most home Wi-Fi. The computer would have to compress it again: worse quality, delay, a busy computer. So it sends the original file |
| The app id is still `net.circleflix.app` | Only then does the installer replace CircleFlix |
| Old data is read, never changed | Going back to CircleFlix stays possible |
| TMDB only for local videos | Requested. Provider titles are never sent |
| Pages can only use a fixed list of mpv commands | mpv also has commands that start programs or write files |
| LocalCast Share is off by default and not encrypted | A computer at home has no certificate. It accepts only private addresses and paired devices. Use it only in a network you trust |
| The APK is signed on one computer | Android updates an app only if the same key signed it. The key never goes into the repository |

---

## 11. Problems found and fixed

| Problem | Fix | Version |
| --- | --- | --- |
| Sound out of step after seeking | Fixed in the old player, gone with mpv | 1.0.0 |
| Profile picture refused every image | Upload repaired, cropper added | 1.0.0 |
| Cancelled downloads left files and empty folders | Everything of the download is removed | 2.0.0 |
| Cancelling one episode broke another that was starting | Each download is stopped on its own | 2.0.0 |
| A finished download was lost when another program held the file | It is tried again for a moment | 2.0.0 |
| Check for damage took as long as the film | The sound clock is switched off | 2.2.0 |
| Check for damage stopped forever at a damaged place | Picture and sound are read one after the other | 2.2.0 |
| The library could be written after the app had closed | Late work is ignored. Found by an automatic test | 2.2.0 |
| Video stayed black while the sound played | Chromium could put a black window of its own above the one mpv draws into. `src/main/on-top.lua` keeps mpv on top | 2.2.0 |
| Subtitles were hidden behind the controls | They move up while the controls are visible | 2.2.0 |

---

## 12. How it was tested

### Automatic tests

`npm test` runs 37 tests. GitHub runs them for every push.

| File | What it covers |
| --- | --- |
| `downloads.test.js` | Folder, queue, cancel, pause, locked files |
| `library.test.js` | TMDB only for local videos that are there, duplicates, left-out folders, own details |
| `names.test.js` | Titles, years, seasons and episodes from file names |
| `providers.test.js` | CircleFTP file, other servers, folder pages, mistakes, limits to its own servers |
| `share.test.js` | Pairing, guessing codes, no paths for phones, allowed calls, removed phones |
| `sound.test.js` | Matching subtitles, other frame rate, no wrong match, shared opening |
| `store.test.js` | Private session, limited history, bookmarks, collections, playlists, add-ons |
| `subtitles.test.js` | Search in two services, wrong key, one service down |
| `tmdb.test.js` | Exact title, token and key, other catalogs as a fallback |

### Tried in the running app

| What | Result |
| --- | --- |
| Subtitle moved by 7.3 seconds | Corrected by 7.18 seconds, in half a second |
| Intro and credits of three episodes | Found in about 10 seconds |
| Damage check | A good file has no problems, a damaged file lists them, a missing file is named |
| Collections, bookmarks, equalizer, looks, keys, add-ons, zoom, private session | Work |
| "Continue watching?" question | Appears and continues at the right place |
| TV: pairing, home, menus, settings, player, Back | Work with remote control keys on the emulator |
| Equalizer on Android | The filter exists in the phone's mpv |
| Pages in the dark and the light theme | Checked by eye |

What has not been tried is in [Pending](#2-pending).

---

## 13. How it is built

| Part | Made with |
| --- | --- |
| Windows app | Electron 45, plain JavaScript, HTML and CSS, no framework |
| Player | mpv 0.42.0, controlled over a pipe |
| Installer | electron-builder: setup and portable |
| Android app | Kotlin, one activity, `dev.jdtech.mpv:libmpv` 1.1.0, Android 8 or newer |

| File | Job |
| --- | --- |
| `src/main/library.js` | Library index, folders, artwork, duplicates |
| `src/main/names.js` | Titles from file names |
| `src/main/metadata.js`, `tmdb.js` | Details and pictures |
| `src/main/player.js`, `mpv.js`, `on-top.lua` | Player windows and mpv |
| `src/main/sound.js` | Matching subtitles, finding intros and credits |
| `src/main/subtitles.js`, `integrations.js` | Subtitle services and encrypted keys |
| `src/main/providers/` | Provider files |
| `src/main/downloads.js` | Downloads |
| `src/main/share.js` | Server for phones and TVs |
| `src/main/store.js` | Profiles, history, settings |
| `src/main/m3u.js`, `addons.js` | Playlists, add-ons |
| `src/renderer/` | Pages and player controls |
| `src/renderer/phone.js`, `phone.css` | The pages on a phone |
| `src/renderer/tv.js`, `tv.css` | The pages on a TV |
| `android/` | LocalCast Share |

The data of LocalFlix is in `%APPDATA%\LocalFlix`. Profiles, history and settings are in `localflix-data.json`, the library index is in `library.json`.
Removing a folder from the library never deletes a video.

---

## 14. Known limits

- Matching to the voices needs a subtitle file and a video on the computer. A version of the film with other cuts gets "No clear match" instead of a wrong result.
- Finding intros needs two episodes of the same series with the same music, on the computer.
- Add-on scripts can do everything a program can. Use only files from people you trust.
- LocalFlix must stay open while a phone or TV plays from it.
- One provider at a time.
- Windows and Android only.

---

## 15. How to release

1. Set the same version in `package.json`, `package-lock.json` and `versionName` in `android/app/build.gradle.kts`, and raise `versionCode` there by one.
2. Update the changelog and this log. Run `npm test`.
3. Push `main`, then push a tag such as `v2.2.0`. GitHub builds both exe files and publishes the release.
4. On the computer that holds the signing key, run `gradlew assembleRelease` in `android/`.
5. Add the APK to the release: `gh release upload v2.2.0 LocalCast-Share-2.2.0.apk`.
6. Check that the release page lists two exe files and one APK.

---

## How to keep this log up to date

With every change:

1. Change the date and the numbers in the table at the top.
2. Move finished items out of [Pending](#2-pending) and into chapter 5, 6 or 7.
3. Change the status in the [A to Z](#8-a-to-z-of-features).
4. Add a new request to [chapter 4](#4-every-request-and-its-result), and a fixed problem to [chapter 11](#11-problems-found-and-fixed).
5. Say *Done* only for something that was tried. Otherwise it is *Built*.

Related: [Changelog](../../CHANGELOG.md) · [Roadmap](../ROADMAP.md) · [LocalCast Share](../LOCALCAST.md) · [Provider files](../PROVIDERS.md)

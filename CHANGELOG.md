# Changelog

All notable changes to LocalFlix (CircleFlix in version 1) are listed here.

## 2.2.0 — 2026-12-29

LocalFlix and LocalCast Share now share one version number. Version 2.1.0 was never published, its changes are listed here.

### Player
- Match a subtitle to the voices: LocalFlix listens to the video and moves the subtitle, also for another frame rate
- Skip intros and credits, with a button or by itself; the next episode is offered when the credits begin
- Bookmarks, jump to a time, live playback details, a report for problems
- Equalizer, clearer voices, speaker layout, external audio files, separate volume per title
- Subtitle font, outline, shadow and ready-made styles; picture settings are remembered per title
- Own keyboard shortcuts, mouse click and wheel, "ask me" before continuing
- Three picture quality levels, read-ahead size, mpv scripts and shaders as add-ons

### Library
- Collections, played one after another, with M3U import and export
- Edit title, year, genres and description yourself
- Leave out folders, list duplicates, check files for damage
- Private session, limited history, size of text and buttons; the window opens maximized if it was closed that way

### LocalCast Share
- Android TV: starts from the TV's home screen and works with the remote control
- Outline, shadow and speed of subtitles work on the phone too

### Design
- Quieter pages: neutral greys, one accent colour, fewer frames and effects, settings in two columns
- Subtitles move up while the controls are visible
- The picture of a title reaches under the side bar, which is only a soft shade now
- The version is shown on the opening screen, and next to the logo when the side bar is open

### Fixed
- Video stayed black while the sound played, although the seek bar showed previews

## 2.0.0 — 2026-12-29

CircleFlix is now **LocalFlix**: your own library first, with an optional provider. The installer replaces
CircleFlix 1.x and keeps profile, history and list.

### New
- Library of your own folders and files, with automatic posters, details and thumbnails
- New player built on mpv instead of FFmpeg conversion: all common formats, graphics card decoding, two subtitles, chapters, A-B repeat, picture and sound settings, picture-in-picture
- Open any file or address: http, ftp, rtsp and more
- **LocalCast Share**: an Android app that shows your LocalFlix and streams from the computer
- Several profiles with their own history, list and statistics
- Offline and Online mode. Providers are JSON files; CircleFTP is included
- Integrations with your own key: TMDB, OpenSubtitles, SubDL
- New look, new logo and opening animation

### Changed
- Downloads go to a `LocalFlix` folder in a place you choose

### Fixed
- Cancelled downloads leave no files or empty folders behind
- Cancelling one episode no longer breaks another that is just starting
- A finished download is no longer lost when another program holds the file for a moment

## 1.0.0 — 2026-11-21

First public release.

### Catalog
- Home with trending titles, fresh uploads, per-category rows and Continue Watching
- Movies, Series and Browse pages limited to video categories, with a year filter
- FTP Library: browse every CircleFTP index server as a poster grid, with filter and sorting
- Search across the whole catalog

### Player
- Plays MKV/MP4 with EAC3/AC3/DTS audio and HEVC video through a bundled FFmpeg gateway
- Audio-language and subtitle switching (embedded tracks and sidecar files), three subtitle sizes
- Seek anywhere, playback speed, next-episode countdown, fullscreen, keyboard shortcuts
- Live download speed and cached-ahead indicator on the seek bar
- Mini player: keep watching in a corner while browsing

### Downloads
- Download a single file, a whole season, or a whole FTP folder
- Two parallel downloads with a queue, pause/resume, resumable after restart
- Files organised as `Downloads/Circle Download/<Title (Year)>/<Season>/<file>`
- Downloads page groups files into one expandable folder per title, seasons inside
- Finished downloads play from disk

### Profile and app
- First-run welcome: name (required) and picture (optional) with a photo cropper
- Profile page: total watch time, favourite time of day, favourite categories, most watched titles
- Watch history with progress and resume, My List
- Dark and light themes
- Opening animation, version label, About section with repository and bug-report links
- Window locked to default size or maximised/fullscreen

### Fixed before release
- Audio out of sync with the picture after seeking
- Loading spinner staying on screen while the video was playing
- Unclear error when a server is offline or a file is missing
- Profile picture upload rejecting every image

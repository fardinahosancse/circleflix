# Roadmap

What LocalFlix does, and what it leaves out on purpose. Checked against the code on 29 December 2026.

## Built

| Area | What works |
| --- | --- |
| Playback | Every format mpv plays, graphics card decoding, resume (or ask first), next episode, chapters, speed 0.25 to 4×, single frames, repeat a part, jump to a time, bookmarks, screenshots, picture in picture, sleep timer, network addresses |
| Intros and credits | Taken from chapter names, or found by comparing the sound of two episodes. A button skips them, or LocalFlix does it by itself |
| Subtitles | Files next to the video, OpenSubtitles, SubDL, two lines at once, matching to the voices, delay, sync by line, size, position, outline, shadow, font, colour, box, ready-made styles |
| Sound | Track and language per title, external audio file, delay, output device, speaker layout, equalizer, clearer voices, evening out loud and quiet parts, volume to 200 %, separate volume per title |
| Picture | Shape, rotation, crop, deinterlace, brightness and colours per title, ready-made looks, three quality levels, mpv shaders |
| Library | Folder watching, movies and series, TMDB artwork for local videos, own details and posters, search, filters, collections, M3U import and export, left-out folders, duplicates, check for damaged files |
| Control | Own keyboard shortcuts, mouse click and wheel, profiles, themes, size of text and buttons |
| Privacy | No account, no tracking, encrypted keys, private session, limited history, an offline mode that contacts no movie server |
| Problems | Live playback details, a report without folder names or addresses |
| Extending | JSON provider files, mpv scripts and shaders as add-ons |
| Other screens | LocalCast Share for Android phones and TVs |

## Not built

| Feature | Why |
| --- | --- |
| Subtitle translation | Needs a paid translation service, or a language model of several gigabytes |
| Watch together | Needs a server both sides can reach |
| Sync between computers | Needs a server or an account. Phones and TVs already share the computer's history |
| DLNA | LocalCast Share does the same with resume, subtitles and pairing, which DLNA lacks |
| Phone as a remote control | Decided against |
| Sound visualisation | LocalFlix plays films and series, not music |

## Limits worth knowing

- Matching to the voices needs a subtitle file and a video on this computer. It shifts the whole file and corrects
  the frame rate. A version of the film with other cuts gets "No clear match" instead of a wrong result.
- Finding intros needs two episodes of the same series with the same music, both on this computer.
- Scripts in the add-on folder can do everything a program can. They stay off until you switch them on.

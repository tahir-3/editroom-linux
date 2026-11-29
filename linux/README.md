# Editroom (Linux)

A Linux build of [Editroom](https://github.com/robbietilton/Editroom): a
Swift macOS video editor ported to run on Linux as a desktop application.

This is **not** a source lift-and-shift. Editroom is built on macOS-only
frameworks (SwiftUI, AppKit, AVFoundation, Core Media, Core Image, Metal,
Sparkle). The portable part is the project model and editing logic; the Linux
app replaces the macOS media/UI stack with FFprobe/FFmpeg for import and
export and a native Electron/Chromium interface.

## What works on Linux right now

- Open and save `.room` projects with the original JSON schema, including
  fields that this build does not yet render.
- Import video and audio files through `ffprobe`/`ffmpeg`.
- Sequential V1 timeline editing: add linked video/audio clips, split, trim,
  remove with ripple, and constant-speed retiming.
- Export to H.264/AAC MP4 and WAV, with ordered clips, trims, scale/pad,
  loudness-free fixed encoding, and mp4 faststart.
- Basic multi-clip concatenation in timeline order.
- A desktop GUI: open, save, import media, timeline display, and export.

## What is intentionally not in this first release

- Speed ramps, reverse, freeze frames, HDR/Log, LUT grading, captions,
  ducking, audible solo/mute, seamless edit handoff, scrub caches.
- AI/Magic, MCP, Sparkle updates, Vision/Speech, agents, and macOS-specific
  menu cleanup.
- More than one visible video track.

These are reported as errors rather than silently rendered differently.

## Setup

Node 22.12 or newer is required for the Electron package. System `ffmpeg`,
`ffprobe`, and `libx264` must be installed.

```sh
npm install
npm run start
```

`npm run start` is a shorthand for:

```sh
./node_modules/.bin/electron --no-sandbox .
```

or use the launcher:

```sh
./start-linux.sh
```

## Tests

```sh
cd linux
node --test test/*.test.mjs
```

The suite covers project schema and persistence, timeline operations, media
probing, and real FFmpeg MP4 exports including a constant-speed test.

## Project format

`.room` files use the same `SavedDocument` schema as the Mac app:

```json
{
  "version": 1,
  "project": { ... }
}
```

Load and save preserve unknown project fields, while media paths are stored
relative to the project folder when saved from the same directory.

## Limitations

- Only the bottom visible video track (V1) can be exported.
- Video and audio must be linked pairs; extra audio tracks error out.
- Clips must not have gaps or overlap and cannot use unsupported timing or
  effects yet.
- Audio speed is limited by the FFmpeg `atempo` filter and is derived from
  the video clip speed.

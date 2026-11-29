# Editroom (Linux)

A Linux build of [Editroom](https://github.com/robbietilton/Editroom): a
Swift macOS video editor ported to run on Linux as a desktop application.

This is **not** a source lift-and-shift. Editroom is built on macOS-only
frameworks (SwiftUI, AppKit, AVFoundation, Core Media, Core Image, Metal,
Sparkle). The portable part is the project model and editing logic; the Linux
app replaces the macOS media/UI stack with FFprobe/FFmpeg for import and
export and a native Electron/Chromium interface.

## Repository layout

- `linux/src/core/` — Node.js ESM core: `.room` project model, timeline
  mutations, media probing, and FFmpeg-based export.
- `linux/test/` — `node --test` suites for project, timeline, and render.
- `electron-app/` — thin Electron desktop UI: project open/save, media import,
  timeline, and export controls.

## Run from source

```bash
npm i
npm run start
```

`npm run start` must be run from inside `electron-app/`.

### Run headless (no GPU)

```bash
xvfb-run -a npm run start
```

## Run the tests

```bash
node --test test/*.test.mjs
```

## Run export end-to-end

The core exports real H.264/AAC MP4 and WAV output by default:

```bash
node -e "import('./linux/src/core/render.mjs').then(async ({renderProject}) => {
  const project = await import('./linux/test/fixtures/default-room.cjs').then(m => m.default || m);
  await renderProject(project, '/tmp/out.mp4');
});"
```

## What is intentionally not in this first release

- Speed ramps, reverse, freeze frames, HDR/Log, LUT grading, captions,
  ducking, audible solo/mute, seamless edit handoff, scrub caches.
- AI/Magic, MCP, Sparkle updates, Vision/Speech, agents.
- More than one visible video track.

Unsupported effects are reported by the renderer when they are present rather
than silently producing wrong output.

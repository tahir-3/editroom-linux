import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { probeMedia } from '../src/core/media.mjs';
import { createProject } from '../src/core/project.mjs';
import { addAssetToTimeline, setClipSpeed, trimTail } from '../src/core/timeline.mjs';
import { renderProject } from '../src/core/render.mjs';

const run = promisify(execFile);

async function makeVideo(directory, name = 'input.mp4', source = 'testsrc2=size=160x120:rate=25:duration=2') {
  const file = path.join(directory, name);
  await run('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', source,
    '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000:duration=2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file,
  ]);
  return file;
}

test('renderProject exports a real trimmed MP4 with H.264 video and AAC audio', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'editroom-render-'));
  const input = await makeVideo(dir);
  const output = path.join(dir, 'output.mp4');
  const asset = await probeMedia(input);
  let project = createProject();
  project.width = 160;
  project.height = 120;
  project.fps = 25;
  project.assets.push(asset);
  project = addAssetToTimeline(project, asset.id, 0);
  project = trimTail(project, project.clips.find((clip) => clip.kind === 'video').id, 1.5);

  await renderProject(project, output);
  const rendered = await probeMedia(output);
  assert.ok(Math.abs(rendered.duration - 1.5) < 0.08);
  assert.equal(rendered.width, 160);
  assert.equal(rendered.height, 120);
  assert.equal(rendered.fps, 25);
  assert.equal(rendered.hasAudio, true);
});

test('renderProject concatenates V1 clips in timeline order', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'editroom-concat-'));
  const redFile = await makeVideo(dir, 'red.mp4', 'color=c=red:s=160x120:r=25:d=2');
  const blueFile = await makeVideo(dir, 'blue.mp4', 'color=c=blue:s=160x120:r=25:d=2');
  const red = await probeMedia(redFile);
  const blue = await probeMedia(blueFile);
  let project = createProject();
  Object.assign(project, { width: 160, height: 120, fps: 25, assets: [red, blue] });
  project = addAssetToTimeline(project, red.id, 0);
  project = addAssetToTimeline(project, blue.id, 2);
  const output = path.join(dir, 'ordered.mp4');

  await renderProject(project, output);
  const rendered = await probeMedia(output);
  assert.ok(Math.abs(rendered.duration - 4) < 0.08);

  async function centrePixel(at) {
    const result = await run('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-ss', String(at), '-i', output,
      '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-',
    ], { encoding: 'buffer', maxBuffer: 1024 * 1024 });
    const pixel = result.stdout.subarray(0, 3);
    return [...pixel];
  }
  const first = await centrePixel(0.5);
  const second = await centrePixel(2.5);
  assert.ok(first[0] > 180 && first[2] < 80, `expected red first frame, got ${first}`);
  assert.ok(second[2] > 180 && second[0] < 80, `expected blue second frame, got ${second}`);
});

test('renderProject applies constant speed to both video and audio duration', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'editroom-speed-'));
  const input = await makeVideo(dir);
  const output = path.join(dir, 'double-speed.mp4');
  const asset = await probeMedia(input);
  let project = createProject();
  Object.assign(project, { width: 160, height: 120, fps: 25, assets: [asset] });
  project = addAssetToTimeline(project, asset.id, 0);
  project = setClipSpeed(project, project.clips.find((clip) => clip.kind === 'video').id, 2);

  await renderProject(project, output);
  const rendered = await probeMedia(output);
  assert.ok(Math.abs(rendered.duration - 1) < 0.08);
  assert.equal(rendered.hasAudio, true);
});

async function makeAudio(directory, name = 'clip.wav') {
  const file = path.join(directory, name);
  await run('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000:duration=2',
    file,
  ]);
  return file;
}

test('renderProject exports an audio-only WAV', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'editroom-wav-'));
  const input = await makeAudio(dir);
  const output = path.join(dir, 'out.wav');
  const asset = await probeMedia(input);
  let project = createProject();
  project.assets.push(asset);
  project = addAssetToTimeline(project, asset.id, 0);

  await renderProject(project, output, { format: 'wav' });
  const rendered = await probeMedia(output);
  assert.ok(Math.abs(rendered.duration - 2) < 0.05);
  assert.equal(rendered.kind, 'audio');
});

test('renderProject refuses a WAV export from a video timeline', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'editroom-wav-error-'));
  const videoFile = await makeVideo(dir, 'video.mp4', 'testsrc2=size=160x120:rate=25:duration=2');
  const output = path.join(dir, 'out.wav');
  const asset = await probeMedia(videoFile);
  let project = createProject();
  Object.assign(project, { width: 160, height: 120, fps: 25, assets: [asset] });
  project = addAssetToTimeline(project, asset.id, 0);

  await assert.rejects(() => renderProject(project, output, { format: 'wav' }), /audio-only/);
});

test('renderProject refuses MP4 export from an audio-only timeline', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'editroom-wav-error-'));
  const input = await makeAudio(dir);
  const output = path.join(dir, 'out.mp4');
  const asset = await probeMedia(input);
  let project = createProject();
  project.assets.push(asset);
  project = addAssetToTimeline(project, asset.id, 0);

  await assert.rejects(() => renderProject(project, output, { format: 'mp4' }), /video/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { probeMedia } from '../src/core/media.mjs';
import { createProject, saveProject, loadProject } from '../src/core/project.mjs';
import { addAssetToTimeline, splitAtTime, trimHead, trimTail, setClipSpeed, removeClip, setClipFade, setClipGrade } from '../src/core/timeline.mjs';
import { renderProject } from '../src/core/render.mjs';

const run = promisify(execFile);
const testVideo = '/home/tahir/Downloads/Telegram Desktop/video_2026-11-30_10-12-59.mp4';
const testVideoAsset = await probeMedia(testVideo);

// Verify the imported video asset matches what ffprobe reported
test('media import: probeMedia returns real values for test video', () => {
  assert.ok(testVideoAsset.id);
  assert.equal(testVideoAsset.path, path.resolve(testVideo));
  assert.equal(testVideoAsset.name, 'video_2026-11-30_10-12-59');
  assert.equal(testVideoAsset.kind, 'video');
  assert.ok(testVideoAsset.duration > 59);
  assert.equal(testVideoAsset.width, 852);
  assert.equal(testVideoAsset.height, 480);
  assert.equal(testVideoAsset.fps, 30);
  assert.equal(testVideoAsset.hasAudio, true);
});

test('project:new creates a new project with default structure', () => {
  const project = createProject();
  assert.ok(project.width);
  assert.ok(project.height);
  assert.ok(project.fps);
  assert.ok(project.videoTracks.length >= 1);
  assert.ok(project.audioTracks.length >= 1);
  assert.ok(Array.isArray(project.clips));
  assert.ok(Array.isArray(project.assets));
});

test('project:save + project:load round-trips a project without losing data', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'editroom-save-'));
  const file = path.join(dir, 'test.room');
  const project = createProject();
  project.assets.push(testVideoAsset);
  const edited = addAssetToTimeline(project, testVideoAsset.id, 2.5);
  const saved = await saveProject(edited, file);
  assert.ok(saved.assets.length >= 1);
  const loaded = await loadProject(file);
  assert.equal(loaded.assets[0].id, testVideoAsset.id);
  assert.equal(loaded.assets[0].path, path.resolve(testVideo));
  assert.equal(loaded.clips.length, 2);
});

test('timeline:add: adds a video+audio linked clip to the timeline', () => {
  const project = createProject();
  project.assets.push(testVideoAsset);
  const edited = addAssetToTimeline(project, testVideoAsset.id, 2.5);
  const video = edited.clips.find((c) => c.kind === 'video');
  const audio = edited.clips.find((c) => c.kind === 'audio');
  assert.equal(video.trackID, project.videoTracks[0].id);
  assert.equal(audio.trackID, project.audioTracks[0].id);
  assert.equal(video.assetID, testVideoAsset.id);
  assert.equal(audio.assetID, testVideoAsset.id);
  assert.equal(video.start, 2.5);
  assert.ok(video.linkID && audio.linkID && video.linkID === audio.linkID);
  assert.ok(video.duration > 59);
});

test('timeline:split: splits a clip at a given time', () => {
  const project = createProject();
  project.assets.push(testVideoAsset);
  const projectWithClip = addAssetToTimeline(project, testVideoAsset.id, 0);
  const id = projectWithClip.clips.find((c) => c.kind === 'video').id;

  const edited = splitAtTime(projectWithClip, 10);
  const videos = edited.clips.filter((c) => c.kind === 'video').sort((a, b) => a.start - b.start);
  const audios = edited.clips.filter((c) => c.kind === 'audio').sort((a, b) => a.start - b.start);

  assert.equal(edited.clips.length, 4);
  assert.equal(videos[0].duration, 10);
  assert.equal(videos[1].start, 10);
  assert.equal(videos[1].sourceStart, 10);
  assert.equal(videos[0].linkID, audios[0].linkID);
  assert.equal(videos[1].linkID, audios[1].linkID);
});

test('timeline:trimHead: trims from the beginning and advances source offsets', () => {
  const project = createProject();
  project.assets.push(testVideoAsset);
  const projectWithClip = addAssetToTimeline(project, testVideoAsset.id, 0);
  const id = projectWithClip.clips.find((c) => c.kind === 'video').id;

  const edited = trimHead(projectWithClip, id, 15);
  const video = edited.clips.find((c) => c.kind === 'video');
  const audio = edited.clips.find((c) => c.kind === 'audio');

  assert.equal(video.start, 15);
  assert.equal(audio.start, 15);
  assert.equal(video.sourceStart, 15);
  assert.equal(audio.sourceStart, 15);
  assert.ok(video.duration < projectWithClip.clips[0].duration);
  assert.equal(projectWithClip.clips[0].start, 0);
});

test('timeline:trimTail: shortens a clip without changing source offsets', () => {
  const project = createProject();
  project.assets.push(testVideoAsset);
  const projectWithClip = addAssetToTimeline(project, testVideoAsset.id, 0);
  const id = projectWithClip.clips.find((c) => c.kind === 'video').id;

  const edited = trimTail(projectWithClip, id, 20);
  const video = edited.clips.find((c) => c.kind === 'video');
  const audio = edited.clips.find((c) => c.kind === 'audio');

  assert.equal(video.start, 0);
  assert.equal(video.duration, 20);
  assert.equal(audio.duration, 20);
  assert.equal(video.sourceStart, 0);
  assert.equal(audio.sourceStart, 0);
});

test('timeline:speed: doubles a clip and shrinks its duration', () => {
  const project = createProject();
  project.assets.push(testVideoAsset);
  const projectWithClip = addAssetToTimeline(project, testVideoAsset.id, 0);
  const id = projectWithClip.clips.find((c) => c.kind === 'video').id;

  const edited = setClipSpeed(projectWithClip, id, 2);
  const video = edited.clips.find((c) => c.kind === 'video');
  const audio = edited.clips.find((c) => c.kind === 'audio');

  assert.equal(video.speed, 2);
  assert.equal(audio.speed, 2);
  assert.ok(video.duration < projectWithClip.clips[0].duration);
  assert.ok(Math.abs(video.duration * video.speed - testVideoAsset.duration) < 1);
});

test('timeline:remove: removes a linked clip pair', () => {
  const project = createProject();
  project.assets.push(testVideoAsset);
  const projectWithClip = addAssetToTimeline(project, testVideoAsset.id, 0);
  const id = projectWithClip.clips.find((c) => c.kind === 'video').id;

  const edited = removeClip(projectWithClip, id, false);
  assert.equal(edited.clips.some((c) => c.assetID === testVideoAsset.id), false);
  assert.equal(edited.clips.length, 0);
});

test('renderProject: exports the test video to a valid MP4', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'editroom-fulltest-'));
  const output = path.join(dir, 'full-export.mp4');
  const project = createProject();
  Object.assign(project, { width: 852, height: 480, fps: 30, assets: [testVideoAsset] });
  const projectWithClip = addAssetToTimeline(project, testVideoAsset.id, 0);
  const trimmed = trimTail(projectWithClip, projectWithClip.clips.find((c) => c.kind === 'video').id, 10);

  await renderProject(trimmed, output);
  const rendered = await probeMedia(output);
  assert.ok(rendered.duration >= 9.5 && rendered.duration <= 10.5);
  assert.equal(rendered.width, 852);
  assert.equal(rendered.height, 480);
  assert.equal(rendered.fps, 30);
  assert.equal(rendered.hasAudio, true);
});

test('renderProject: exports a trimmed clip with speed applied', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'editroom-speed-'));
  const output = path.join(dir, 'speed.mp4');
  const project = createProject();
  Object.assign(project, { width: 852, height: 480, fps: 30, assets: [testVideoAsset] });
  const projectWithClip = addAssetToTimeline(project, testVideoAsset.id, 0);
  const sped = setClipSpeed(projectWithClip, projectWithClip.clips.find((c) => c.kind === 'video').id, 2);
  const trimmed = trimTail(sped, sped.clips.find((c) => c.kind === 'video').id, 15);

  await renderProject(trimmed, output);
  const rendered = await probeMedia(output);
  // Clip: 59.6s video at 2x speed = 29.8s, then trimmed to 15s => output is 15s
  assert.ok(rendered.duration >= 14.5 && rendered.duration <= 15.5);
  assert.equal(rendered.hasAudio, true);
});

// --- Helpers for quantitative effect verification ---

async function frameStats(videoPath, seekSec = 0) {
  const metaFile = path.join(tmpdir(), `editroom-meta-${randomUUID()}.txt`);
  const args = ['-hide_banner', '-loglevel', 'error'];
  if (seekSec > 0) args.push('-ss', String(seekSec));
  args.push('-i', videoPath, '-vf', `signalstats,metadata=print:file=${metaFile}`,
    '-frames:v', '1', '-an', '-f', 'null', '-');
  await run('ffmpeg', args);
  const text = await readFile(metaFile, 'utf8');
  await unlink(metaFile);
  const yavg = parseFloat(text.match(/lavfi\.signalstats\.YAVG=(\S+)/)[1]);
  const satavg = parseFloat(text.match(/lavfi\.signalstats\.SATAVG=(\S+)/)[1]);
  return { yavg, satavg };
}

async function meanVolumeDb(videoPath, seekSec, durationSec) {
  const args = ['-hide_banner'];
  if (seekSec > 0) args.push('-ss', String(seekSec));
  args.push('-i', videoPath, '-t', String(durationSec), '-vn', '-af', 'volumedetect', '-f', 'null', '-');
  const { stderr } = await run('ffmpeg', args);
  const match = stderr.match(/mean_volume:\s*(-?[\d.]+) dB/);
  assert.ok(match, 'volumedetect should report mean_volume');
  return parseFloat(match[1]);
}

function projectWithTrimmedClip(duration = 10) {
  const project = createProject();
  Object.assign(project, { width: 852, height: 480, fps: 30, assets: [testVideoAsset] });
  const withClip = addAssetToTimeline(project, testVideoAsset.id, 0);
  const videoId = withClip.clips.find((c) => c.kind === 'video').id;
  return trimTail(withClip, videoId, duration);
}

test('renderProject: video fade-in starts black and fade-out ends black', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'editroom-fade-'));
  const output = path.join(dir, 'fade.mp4');
  const project = projectWithTrimmedClip(10);
  for (const clip of project.clips) {
    clip.fadeIn = 2;
    clip.fadeOut = 2;
  }
  await renderProject(project, output);
  const rendered = await probeMedia(output);
  assert.ok(rendered.duration >= 9.5 && rendered.duration <= 10.5);

  const first = await frameStats(output, 0);
  const middle = await frameStats(output, 5);
  const last = await frameStats(output, 9.5);
  assert.ok(first.yavg < 25, `fade-in frame should be near black, got ${first.yavg}`);
  assert.ok(middle.yavg > 90, `mid-clip frame should be bright, got ${middle.yavg}`);
  assert.ok(last.yavg < 60, `fade-out frame should be darkening, got ${last.yavg}`);
});

test('renderProject: audio fade-in starts silent and fade-out ends quiet', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'editroom-afade-'));
  const output = path.join(dir, 'afade.mp4');
  const project = projectWithTrimmedClip(10);
  for (const clip of project.clips) {
    clip.fadeIn = 2;
    clip.fadeOut = 2;
  }
  await renderProject(project, output);

  const startDb = await meanVolumeDb(output, 0, 0.2);
  const middleDb = await meanVolumeDb(output, 5, 0.2);
  const endDb = await meanVolumeDb(output, 9.5, 0.2);
  assert.ok(startDb < -60, `audio at start should be near silent, got ${startDb} dB`);
  assert.ok(middleDb > -40, `audio mid-clip should be audible, got ${middleDb} dB`);
  assert.ok(endDb < -30, `audio at end should be fading out, got ${endDb} dB`);
});

test('renderProject: basic color grade changes brightness and saturation', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'editroom-grade-'));
  const plain = path.join(dir, 'plain.mp4');
  const graded = path.join(dir, 'graded.mp4');

  const plainProject = projectWithTrimmedClip(10);
  await renderProject(plainProject, plain);

  const gradedProject = projectWithTrimmedClip(10);
  for (const clip of gradedProject.clips) {
    if (clip.kind === 'video') {
      clip.grade = { exposure: 2, contrast: 50, saturation: 100 };
    }
  }
  await renderProject(gradedProject, graded);

  const before = await frameStats(plain, 5);
  const after = await frameStats(graded, 5);
  assert.ok(after.yavg > before.yavg + 20,
    `graded frame should be brighter: ${before.yavg} -> ${after.yavg}`);
  assert.ok(after.satavg > before.satavg + 3,
    `graded frame should be more saturated: ${before.satavg} -> ${after.satavg}`);
});

test('renderProject: a neutral or disabled grade is a no-op', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'editroom-grade-off-'));
  const output = path.join(dir, 'grade-off.mp4');
  const project = projectWithTrimmedClip(10);
  for (const clip of project.clips) {
    if (clip.kind === 'video') {
      clip.grade = { exposure: 2, contrast: 50, saturation: 100, off: true };
    }
  }
  await renderProject(project, output);
  const graded = await frameStats(output, 5);
  const plainProject = projectWithTrimmedClip(10);
  const plainOut = path.join(dir, 'plain.mp4');
  await renderProject(plainProject, plainOut);
  const plain = await frameStats(plainOut, 5);
  assert.ok(Math.abs(graded.yavg - plain.yavg) < 1,
    `disabled grade should not change the image: ${plain.yavg} vs ${graded.yavg}`);
});

test('renderProject: rejects unsupported LUT looks with a clear error', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'editroom-lut-'));
  const output = path.join(dir, 'lut.mp4');
  const project = projectWithTrimmedClip(10);
  for (const clip of project.clips) {
    if (clip.kind === 'video') {
      clip.grade = { look: '/path/to/fake.cube', exposure: 1 };
    }
  }
  await assert.rejects(
    () => renderProject(project, output),
    /Color LUTs \("look"\) are not supported/,
  );
});

test('timeline:setClipFade: applies fades to a linked video+audio pair', () => {
  const project = createProject();
  project.assets.push(testVideoAsset);
  const withClip = addAssetToTimeline(project, testVideoAsset.id, 0);
  const videoId = withClip.clips.find((c) => c.kind === 'video').id;
  const edited = setClipFade(withClip, videoId, 1.5, 2);
  const video = edited.clips.find((c) => c.kind === 'video');
  const audio = edited.clips.find((c) => c.kind === 'audio');
  assert.equal(video.fadeIn, 1.5);
  assert.equal(video.fadeOut, 2);
  assert.equal(audio.fadeIn, 1.5);
  assert.equal(audio.fadeOut, 2);
});

test('timeline:setClipFade: clamps fades to the clip duration', () => {
  const project = createProject();
  project.assets.push(testVideoAsset);
  const withClip = addAssetToTimeline(project, testVideoAsset.id, 0);
  const videoId = withClip.clips.find((c) => c.kind === 'video').id;
  const edited = setClipFade(withClip, videoId, 100, 100);
  const video = edited.clips.find((c) => c.kind === 'video');
  assert.equal(video.fadeIn, video.duration);
  assert.equal(video.fadeOut, 0);
});

test('timeline:setClipGrade: stores a grade on a single clip', () => {
  const project = createProject();
  project.assets.push(testVideoAsset);
  const withClip = addAssetToTimeline(project, testVideoAsset.id, 0);
  const videoId = withClip.clips.find((c) => c.kind === 'video').id;
  const grade = { exposure: 1, contrast: 20, saturation: 30, temperature: 5, tint: -3 };
  const edited = setClipGrade(withClip, videoId, grade);
  const video = edited.clips.find((c) => c.kind === 'video');
  const audio = edited.clips.find((c) => c.kind === 'audio');
  assert.deepEqual(video.grade, grade);
  assert.equal(audio.grade, undefined);
});

test('timeline:setClipGrade: rejects LUT looks', () => {
  const project = createProject();
  project.assets.push(testVideoAsset);
  const withClip = addAssetToTimeline(project, testVideoAsset.id, 0);
  const videoId = withClip.clips.find((c) => c.kind === 'video').id;
  assert.throws(
    () => setClipGrade(withClip, videoId, { look: '/tmp/fake.cube' }),
    /Color LUTs \("look"\) are not supported/,
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject } from '../src/core/project.mjs';
import { addAssetToTimeline, removeClip, setClipSpeed, splitAtTime, trimHead, trimTail } from '../src/core/timeline.mjs';

function videoAsset() {
  return {
    id: '7f435b28-830a-4f39-a21f-c1fc54dc16d5',
    path: '/tmp/example.mp4',
    name: 'example',
    kind: 'video',
    duration: 8.25,
    width: 1920,
    height: 1080,
    fps: 30,
    hasAudio: true,
  };
}

test('addAssetToTimeline creates a linked video and audio pair without mutating the input', () => {
  const original = createProject();
  original.assets.push(videoAsset());
  const edited = addAssetToTimeline(original, original.assets[0].id, 2.5);
  const video = edited.clips.find((clip) => clip.kind === 'video');
  const audio = edited.clips.find((clip) => clip.kind === 'audio');

  assert.equal(original.clips.length, 0);
  assert.equal(edited.clips.length, 2);
  assert.equal(video.trackID, edited.videoTracks[0].id);
  assert.equal(audio.trackID, edited.audioTracks[0].id);
  assert.equal(video.assetID, original.assets[0].id);
  assert.equal(audio.assetID, original.assets[0].id);
  assert.equal(video.start, 2.5);
  assert.equal(video.duration, 8.233333333333333);
  assert.equal(video.sourceStart, 0);
  assert.equal(video.speed, 1);
  assert.equal(video.gainDB, 0);
  assert.equal(video.text.string, 'Text');
  assert.equal(video.linkID, audio.linkID);
  assert.match(video.linkID, /^[0-9a-f-]{36}$/i);
});

test('splitAtTime splits linked clips and preserves source offsets and right-hand links', () => {
  let project = createProject();
  project.assets.push(videoAsset());
  project = addAssetToTimeline(project, project.assets[0].id, 2.5);
  const originalVideo = project.clips.find((clip) => clip.kind === 'video');
  const originalAudio = project.clips.find((clip) => clip.kind === 'audio');

  const edited = splitAtTime(project, 4);
  const videos = edited.clips.filter((clip) => clip.kind === 'video').sort((a, b) => a.start - b.start);
  const audios = edited.clips.filter((clip) => clip.kind === 'audio').sort((a, b) => a.start - b.start);

  assert.equal(edited.clips.length, 4);
  assert.equal(project.clips.length, 2);
  assert.equal(videos[0].duration, 1.5);
  assert.equal(videos[1].start, 4);
  assert.equal(videos[1].sourceStart, 1.5);
  assert.equal(audios[1].sourceStart, 1.5);
  assert.equal(videos[0].id, originalVideo.id);
  assert.equal(audios[0].id, originalAudio.id);
  assert.equal(videos[0].linkID, originalVideo.linkID);
  assert.equal(videos[1].linkID, audios[1].linkID);
  assert.notEqual(videos[1].linkID, videos[0].linkID);
});

test('trimHead trims a linked pair and advances both source offsets', () => {
  let project = createProject();
  project.assets.push(videoAsset());
  project = addAssetToTimeline(project, project.assets[0].id, 2.5);
  const id = project.clips.find((clip) => clip.kind === 'video').id;

  const edited = trimHead(project, id, 4);
  const video = edited.clips.find((clip) => clip.kind === 'video');
  const audio = edited.clips.find((clip) => clip.kind === 'audio');

  assert.equal(video.start, 4);
  assert.equal(audio.start, 4);
  assert.equal(video.duration, project.clips[0].duration - 1.5);
  assert.equal(audio.duration, project.clips[1].duration - 1.5);
  assert.equal(video.sourceStart, 1.5);
  assert.equal(audio.sourceStart, 1.5);
  assert.equal(project.clips[0].start, 2.5);
});

test('trimTail shortens a linked pair without changing source offsets', () => {
  let project = createProject();
  project.assets.push(videoAsset());
  project = addAssetToTimeline(project, project.assets[0].id, 2.5);
  const id = project.clips.find((clip) => clip.kind === 'video').id;

  const edited = trimTail(project, id, 8);
  const video = edited.clips.find((clip) => clip.kind === 'video');
  const audio = edited.clips.find((clip) => clip.kind === 'audio');

  assert.equal(video.start, 2.5);
  assert.equal(video.duration, 5.5);
  assert.equal(audio.duration, 5.5);
  assert.equal(video.sourceStart, 0);
  assert.equal(audio.sourceStart, 0);
  assert.equal(project.clips[0].duration, 8.233333333333333);
});

test('removeClip removes a linked pair and ripple-closes later clips on the same tracks', () => {
  let project = createProject();
  const first = videoAsset();
  const second = { ...first, id: '37f32dd1-e38d-4a26-a1c2-870f90e0bc80', name: 'second', duration: 3 };
  project.assets.push(first, second);
  project = addAssetToTimeline(project, first.id, 0);
  project = addAssetToTimeline(project, second.id, 9);
  const firstID = project.clips.find((clip) => clip.assetID === first.id && clip.kind === 'video').id;

  const edited = removeClip(project, firstID, true);
  const remaining = edited.clips.filter((clip) => clip.assetID === second.id);

  assert.equal(edited.clips.some((clip) => clip.assetID === first.id), false);
  assert.equal(remaining.length, 2);
  assert.ok(remaining.every((clip) => Math.abs(clip.start - 0.7666666666666666) < 1e-9));
  assert.equal(project.clips.length, 4);
});

test('setClipSpeed retimes a linked pair and preserves its source span within one frame', () => {
  let project = createProject();
  project.assets.push(videoAsset());
  project = addAssetToTimeline(project, project.assets[0].id, 0);
  const originalDuration = project.clips[0].duration;
  const id = project.clips.find((clip) => clip.kind === 'video').id;

  const edited = setClipSpeed(project, id, 2);
  const video = edited.clips.find((clip) => clip.kind === 'video');
  const audio = edited.clips.find((clip) => clip.kind === 'audio');

  assert.equal(video.duration, 4.1);
  assert.equal(audio.duration, 4.1);
  assert.equal(video.speed, 2);
  assert.equal(audio.speed, 2);
  assert.ok(Math.abs(video.duration * video.speed - originalDuration) <= 1 / project.fps);
  assert.equal(project.clips[0].speed, 1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createProject, loadProject, saveProject } from '../src/core/project.mjs';

test('createProject matches Editroom default sequence and track schema', () => {
  const project = createProject();
  assert.equal(project.width, 1920);
  assert.equal(project.height, 1080);
  assert.equal(project.fps, 30);
  assert.equal(project.settingsLocked, false);
  assert.equal(project.videoTracks.length, 2);
  assert.equal(project.audioTracks.length, 2);
  assert.deepEqual(project.clips, []);
  assert.deepEqual(project.assets, []);
  for (const track of [...project.videoTracks, ...project.audioTracks]) {
    assert.match(track.id, /^[0-9a-f-]{36}$/i);
    assert.equal(track.hidden, false);
    assert.equal(track.muted, false);
    assert.equal(track.gainDB, 0);
    assert.equal(track.solo, false);
    assert.equal(track.locked, false);
    assert.equal(track.duckDB, -12);
  }
  assert.ok(project.videoTracks.every((track) => track.kind === 'video'));
  assert.ok(project.audioTracks.every((track) => track.kind === 'audio'));
});

test('saveProject and loadProject preserve unknown fields and stamp relative media paths', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'editroom-project-'));
  const file = path.join(dir, 'edit.room');
  const project = createProject();
  project.futureSetting = { keep: true };
  project.assets.push({
    id: '7f435b28-830a-4f39-a21f-c1fc54dc16d5',
    path: path.join(dir, 'media', 'clip.mp4'),
    name: 'clip',
    kind: 'video',
    duration: 2,
    width: 1920,
    height: 1080,
    fps: 30,
    hasAudio: true,
    futureAssetField: 'keep-me',
  });

  const saved = await saveProject(project, file);
  const raw = JSON.parse(await readFile(file, 'utf8'));
  const loaded = await loadProject(file);

  assert.equal(raw.version, 1);
  assert.equal(raw.project.assets[0].relativePath, path.join('media', 'clip.mp4'));
  assert.equal(saved.assets[0].relativePath, path.join('media', 'clip.mp4'));
  assert.equal(project.assets[0].relativePath, undefined);
  assert.deepEqual(loaded.futureSetting, { keep: true });
  assert.equal(loaded.assets[0].futureAssetField, 'keep-me');
});

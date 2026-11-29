import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { probeMedia } from '../src/core/media.mjs';

const run = promisify(execFile);

test('probeMedia imports real video dimensions, frame rate, duration, and audio presence', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'editroom-media-'));
  const file = path.join(dir, 'fixture.mp4');
  await run('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=25:duration=1.2',
    '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000:duration=1.2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file,
  ]);

  const asset = await probeMedia(file);
  assert.match(asset.id, /^[0-9a-f-]{36}$/i);
  assert.equal(asset.path, file);
  assert.equal(asset.name, 'fixture');
  assert.equal(asset.kind, 'video');
  assert.ok(Math.abs(asset.duration - 1.2) < 0.05);
  assert.equal(asset.width, 160);
  assert.equal(asset.height, 120);
  assert.equal(asset.fps, 25);
  assert.equal(asset.hasAudio, true);
});

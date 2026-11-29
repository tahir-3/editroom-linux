import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

function parseRate(value) {
  if (!value || value === '0/0') return 0;
  const [numerator, denominator] = value.split('/').map(Number);
  if (!Number.isFinite(numerator)) return 0;
  if (denominator === undefined) return numerator;
  return denominator > 0 ? numerator / denominator : 0;
}

export async function probeMedia(filePath) {
  const absolute = path.resolve(filePath);
  let output;
  try {
    const result = await run('ffprobe', [
      '-v', 'error', '-show_streams', '-show_format', '-of', 'json', absolute,
    ], { maxBuffer: 16 * 1024 * 1024 });
    output = JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`FFprobe could not read ${absolute}: ${error.message}`);
  }

  const video = (output.streams ?? []).find((stream) => stream.codec_type === 'video');
  const audio = (output.streams ?? []).find((stream) => stream.codec_type === 'audio');
  if (!video && !audio) throw new Error('The file contains no video or audio stream.');
  const duration = Number(output.format?.duration ?? video?.duration ?? audio?.duration ?? 0);
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error('The media has no readable duration.');
  }
  const extension = path.extname(absolute);
  return {
    id: randomUUID(),
    path: absolute,
    name: path.basename(absolute, extension),
    kind: video ? 'video' : 'audio',
    duration,
    width: video?.width ?? 0,
    height: video?.height ?? 0,
    fps: video ? parseRate(video.avg_frame_rate) || parseRate(video.r_frame_rate) : 0,
    hasAudio: Boolean(audio),
  };
}

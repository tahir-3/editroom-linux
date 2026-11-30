import { execFile } from 'node:child_process';
import { statSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const run = (args) => new Promise((resolve, reject) => {
  execFile('ffmpeg', args, (error, stdout) => {
    if (error) {
      error.message = error.message + (error.stderr ? '\nSTDERR: ' + error.stderr.toString() : '');
      reject(error);
    } else {
      resolve({ stdout });
    }
  });
});

function seconds(value) {
  return Number(value.toFixed(9)).toString();
}

function linear(db) {
  return db <= -59.5 ? 0 : 10 ** (db / 20);
}

function tempoChain(speed) {
  const filters = [];
  let remaining = speed;
  while (remaining > 2) {
    filters.push('atempo=2');
    remaining /= 2;
  }
  while (remaining < 0.5) {
    filters.push('atempo=0.5');
    remaining /= 0.5;
  }
  filters.push(`atempo=${seconds(remaining)}`);
  return filters.join(',');
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// Map the original app's five basic ColorGrade adjustments onto ffmpeg filters.
// exposure (stops) -> eq brightness (scaled), contrast/saturation -> eq multipliers,
// temperature/tint -> colorbalance midtones. Colour wheels, per-range levels and
// .cube looks are not applied by this Linux renderer.
function gradeFilter(grade) {
  if (!grade || grade.off === true) return '';
  const parts = [];
  const exposure = clamp(Number(grade.exposure) || 0, -2, 2);
  const contrast = clamp(Number(grade.contrast) || 0, -50, 50);
  const saturation = clamp(Number(grade.saturation) || 0, -100, 100);
  const brightness = exposure * 0.1;
  const contrastMul = 1 + contrast / 50 * 0.6;
  const saturationMul = 1 + saturation / 100;
  if (brightness !== 0 || contrastMul !== 1 || saturationMul !== 1) {
    parts.push(`eq=brightness=${seconds(brightness)}:contrast=${seconds(contrastMul)}:saturation=${seconds(saturationMul)}`);
  }
  const temperature = clamp(Number(grade.temperature) || 0, -50, 50);
  const tint = clamp(Number(grade.tint) || 0, -50, 50);
  const rm = temperature / 50 * 0.12;
  const gm = -tint / 50 * 0.1;
  if (rm !== 0 || gm !== 0) {
    parts.push(`colorbalance=rm=${seconds(rm)}:gm=${seconds(gm)}:bm=${seconds(-rm)}`);
  }
  return parts.join(',');
}

export async function renderProject(project, outputPath, { format = 'mp4' } = {}) {
  const primaryTrack = project.videoTracks[0];
  const unsupportedLayer = project.clips.some((clip) => clip.trackID !== primaryTrack.id
    && project.videoTracks.some((track) => track.id === clip.trackID && !track.hidden));
  if (primaryTrack.hidden || unsupportedLayer) {
    throw new Error('The Linux MVP exports only the bottom visible video track (V1).');
  }

  const videoClips = project.clips
    .filter((clip) => clip.trackID === primaryTrack.id && clip.kind === 'video')
    .sort((a, b) => a.start - b.start);
  const audioClips = project.clips
    .filter((clip) => clip.kind === 'audio')
    .sort((a, b) => a.start - b.start);

  const linkedAudio = new Map(
    videoClips.map((clip) => [clip.linkID, clip])
  );

  const videoSegments = [];
  let cursor = 0;
  for (const clip of videoClips) {
    if (Math.abs(clip.start - cursor) > 1e-6) {
      throw new Error('Gaps and overlapping video clips are not supported by this renderer yet.');
    }
    cursor = clip.start + clip.duration;
    if (clip.ramp || clip.reversed || clip.freeze || clip.transform || clip.transitionIn) {
      throw new Error('A video clip uses timing or effects that this Linux renderer does not support yet.');
    }
    if (clip.grade && clip.grade.look) {
      throw new Error('Color LUTs ("look") are not supported by the Linux renderer yet. Basic grade adjustments are.');
    }
    const asset = project.assets.find((item) => item.id === clip.assetID);
    if (!asset) throw new Error('A clip references missing media.');
    let audioTrack = project.audioTracks.find((track) => track.id === clip.trackID);
    if (!audioTrack && clip.linkID) {
      const linkedClip = linkedAudio.get(clip.linkID);
      if (linkedClip) {
        audioTrack = project.audioTracks.find((track) => track.id === linkedClip.trackID);
      }
    }
    if (!audioTrack) audioTrack = project.audioTracks[0];
    const linked = linkedAudio.get(clip.linkID);
    const anySolo = project.audioTracks.some((track) => track.solo);
    const audible = Boolean(linked && asset.hasAudio && audioTrack && !audioTrack.muted
      && (!anySolo || audioTrack.solo));
    videoSegments.push({ clip, asset, linked, audioTrack, audible, inputIndex: videoSegments.length });
  }

  const hasVideo = videoSegments.length > 0;
  if (format === 'wav' && hasVideo) {
    throw new Error('WAV export requires an audio-only timeline.');
  }
  if (format === 'mp4' && !hasVideo) {
    throw new Error('MP4 export requires at least one video clip.');
  }

  const audioSegments = [];
  if (format === 'wav') {
    cursor = 0;
    for (const clip of audioClips) {
      if (Math.abs(clip.start - cursor) > 1e-6) {
        throw new Error('Gaps and overlapping audio clips are not supported by this renderer yet.');
      }
      cursor = clip.start + clip.duration;
      if (clip.ramp || clip.reversed || clip.freeze || clip.transform || clip.transitionIn) {
        throw new Error('Audio speed changes, reverse, and effects are not supported in WAV export yet.');
      }
      const asset = project.assets.find((item) => item.id === clip.assetID);
      if (!asset) throw new Error('A clip references missing media.');
      let audioTrack = project.audioTracks.find((track) => track.id === clip.trackID);
      if (!audioTrack) {
        const linked = linkedAudio.get(clip.linkID);
        audioTrack = linked ? project.audioTracks.find((track) => track.id === linked.trackID) : null;
      }
      if (!audioTrack) audioTrack = project.audioTracks[0];
      const anySolo = project.audioTracks.some((track) => track.solo);
      const linked = linkedAudio.get(clip.linkID);
      const audible = Boolean(linked && asset.hasAudio && asset.kind === 'audio' && audioTrack && !audioTrack.muted
        && (!anySolo || audioTrack.solo));
      audioSegments.push({ clip, asset, linked, audioTrack, audible, inputIndex: audioSegments.length });
    }
    if (!audioSegments.length) {
      throw new Error('Audio-only export requires at least one audible audio clip.');
    }
  } else {
    for (const { clip, asset, linked, audioTrack, audible, inputIndex } of videoSegments) {
      if (!audible) {
        throw new Error('A video clip needs a usable linked audio track for MP4 export.');
      }
      audioSegments.push({ clip, asset, linked, audioTrack, audible, inputIndex });
    }
    if (!audioSegments.length) {
      throw new Error('MP4 export requires at least one video clip with an audio track.');
    }
  }

  const videoFilters = [];
  const audioFilters = [];
  const filters = [];
  for (const { clip, asset, linked, audioTrack, audible, inputIndex } of videoSegments) {
    const parts = [
      `[${inputIndex}:v:0]trim=start=${seconds(clip.sourceStart)}:duration=${seconds(clip.duration * clip.speed)},`
      + `setpts=(PTS-STARTPTS)/${clip.speed}`,
      `scale=${project.width}:${project.height}:force_original_aspect_ratio=decrease`,
      `pad=${project.width}:${project.height}:(ow-iw)/2:(oh-ih)/2:black`,
    ];
    const fadeIn = clamp(Number(clip.fadeIn) || 0, 0, clip.duration);
    const fadeOut = clamp(Number(clip.fadeOut) || 0, 0, clip.duration);
    if (fadeIn > 0) {
      parts.push(`fade=t=in:st=0:d=${seconds(fadeIn)}`);
    }
    if (fadeOut > 0) {
      parts.push(`fade=t=out:st=${seconds(Math.max(0, clip.duration - fadeOut))}:d=${seconds(fadeOut)}`);
    }
    const grade = gradeFilter(clip.grade);
    if (grade) parts.push(grade);
    parts.push(`fps=${project.fps},format=yuv420p,setsar=1[v${inputIndex}]`);
    videoFilters.push(parts.join(','));
  }
  for (const { clip, asset, linked, audioTrack, audible, inputIndex } of audioSegments) {
    const gain = linear(audioTrack.gainDB);
    const parts = [
      `[${inputIndex}:a:0]atrim=start=${seconds(clip.sourceStart)}:duration=${seconds(clip.duration * clip.speed)},`
      + `asetpts=PTS-STARTPTS,${tempoChain(clip.speed)}`,
      `volume=${gain},aresample=48000`,
    ];
    const fadeIn = clamp(Number(clip.fadeIn) || 0, 0, clip.duration);
    const fadeOut = clamp(Number(clip.fadeOut) || 0, 0, clip.duration);
    if (fadeIn > 0) {
      parts.push(`afade=t=in:st=0:d=${seconds(fadeIn)}`);
    }
    if (fadeOut > 0) {
      parts.push(`afade=t=out:st=${seconds(Math.max(0, clip.duration - fadeOut))}:d=${seconds(fadeOut)}`);
    }
    parts.push(`aformat=sample_rates=48000:channel_layouts=stereo[a${inputIndex}]`);
    audioFilters.push(parts.join(','));
  }

  if (videoFilters.length) {
    const videoOutFilter = videoFilters.length === 1
      ? '[v0]concat=n=1:v=1:a=0[vout]'
      : videoFilters.map((_, i) => `[v${i}]`).join('') + `concat=n=${videoFilters.length}:v=1:a=0[vout]`;
    filters.push(`${videoFilters.join(';')};${videoOutFilter}`);
  }
  if (audioFilters.length) {
    const audioOutFilter = audioFilters.length === 1
      ? '[a0]concat=n=1:v=0:a=1[aout]'
      : audioFilters.map((_, i) => `[a${i}]`).join('') + `concat=n=${audioFilters.length}:v=0:a=1[aout]`;
    filters.push(`${audioFilters.join(';')};${audioOutFilter}`);
  }

  const maps = [];
  if (audioSegments.length) maps.push('-map', '[aout]');
  if (videoSegments.length) maps.push('-map', '[vout]');
  const args = [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
    ...videoSegments.flatMap((segment) => ['-i', segment.asset.path]),
    ...audioSegments.flatMap((segment) => ['-i', segment.asset.path]),
    '-filter_complex', filters.join(';'), ...maps,
  ];
  if (format === 'wav') {
    args.push('-c:a', 'pcm_s24le');
  } else {
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p');
    if (audioSegments.length) args.push('-c:a', 'aac', '-b:a', '192k');
  }
  args.push('-movflags', '+faststart', path.resolve(outputPath));
  try {
    await run(args);
  } catch (error) {
    throw error;
  }
}

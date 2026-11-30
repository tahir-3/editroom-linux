import { randomUUID } from 'node:crypto';

function makeClip(trackID, kind, assetID, start, duration) {
  return {
    id: randomUUID(),
    trackID,
    kind,
    assetID,
    start,
    duration,
    sourceStart: 0,
    speed: 1,
    fadeIn: 0,
    fadeOut: 0,
    gainDB: 0,
    color: { r: 0.16, g: 0.16, b: 0.2, a: 1 },
    text: {
      string: 'Text',
      fontName: '',
      bold: true,
      size: 110,
      color: { r: 1, g: 1, b: 1, a: 1 },
      x: 0.5,
      y: 0.5,
    },
  };
}

export function addAssetToTimeline(project, assetID, start = 0) {
  const asset = project.assets.find((item) => item.id === assetID);
  if (!asset) throw new Error('Media asset not found.');
  const duration = asset.kind === 'image'
    ? 5
    : Math.max(1 / project.fps, Math.floor(asset.duration * project.fps + 1e-6) / project.fps);

  if (asset.kind === 'audio') {
    const clip = makeClip(project.audioTracks[0].id, 'audio', assetID, start, duration);
    return { ...project, clips: [...project.clips, clip] };
  }

  const clipKind = asset.kind === 'image' ? 'image' : 'video';
  const video = makeClip(project.videoTracks[0].id, clipKind, assetID, start, duration);
  if (asset.kind === 'image' || !asset.hasAudio) {
    return { ...project, clips: [...project.clips, video] };
  }

  const linkID = randomUUID();
  video.linkID = linkID;
  const audio = makeClip(project.audioTracks[0].id, 'audio', assetID, start, duration);
  audio.linkID = linkID;
  return { ...project, clips: [...project.clips, video, audio] };
}

export function splitAtTime(project, time) {
  const minimum = 0.5 / project.fps;
  const locked = new Set([...project.videoTracks, ...project.audioTracks]
    .filter((track) => track.locked).map((track) => track.id));
  const rightLinks = new Map();
  const clips = [];

  for (const clip of project.clips) {
    if (locked.has(clip.trackID) || time <= clip.start + minimum || time >= clip.start + clip.duration - minimum) {
      clips.push(clip);
      continue;
    }
    if (clip.ramp || clip.reversed) {
      throw new Error('Splitting speed-ramped or reversed clips is not supported in the Linux MVP.');
    }

    const leftDuration = time - clip.start;
    const left = {
      ...clip,
      duration: leftDuration,
      fadeIn: Math.min(clip.fadeIn, leftDuration),
      fadeOut: 0,
    };
    const remaining = clip.duration - leftDuration;
    const right = {
      ...clip,
      id: randomUUID(),
      start: time,
      duration: remaining,
      sourceStart: clip.sourceStart + leftDuration * clip.speed,
      fadeIn: 0,
      fadeOut: Math.min(clip.fadeOut, remaining),
    };
    if (clip.linkID) {
      if (!rightLinks.has(clip.linkID)) rightLinks.set(clip.linkID, randomUUID());
      right.linkID = rightLinks.get(clip.linkID);
    }
    clips.push(left, right);
  }
  return { ...project, clips };
}

function linkedIDs(project, id) {
  const target = project.clips.find((clip) => clip.id === id);
  if (!target) throw new Error('Clip not found.');
  if (!target.linkID) return new Set([id]);
  return new Set(project.clips.filter((clip) => clip.linkID === target.linkID).map((clip) => clip.id));
}

export function trimHead(project, id, time) {
  const target = project.clips.find((clip) => clip.id === id);
  if (!target) throw new Error('Clip not found.');
  const ids = linkedIDs(project, id);
  const clips = project.clips.map((clip) => {
    if (!ids.has(clip.id)) return clip;
    const at = time + clip.start - target.start;
    const delta = at - clip.start;
    if (delta <= 0 || delta >= clip.duration - 1 / project.fps) {
      throw new Error('The trim must leave at least one frame.');
    }
    if (clip.ramp || clip.reversed || clip.transform?.zoom) {
      throw new Error('This clip uses an effect that the Linux MVP cannot trim yet.');
    }
    return {
      ...clip,
      start: at,
      duration: clip.duration - delta,
      sourceStart: clip.sourceStart + delta * clip.speed,
      fadeIn: 0,
      fadeOut: Math.min(clip.fadeOut, clip.duration - delta),
    };
  });
  return { ...project, clips };
}

export function trimTail(project, id, time) {
  const target = project.clips.find((clip) => clip.id === id);
  if (!target) throw new Error('Clip not found.');
  const ids = linkedIDs(project, id);
  const clips = project.clips.map((clip) => {
    if (!ids.has(clip.id)) return clip;
    const at = time + clip.start - target.start;
    const duration = at - clip.start;
    if (duration < 1 / project.fps || duration > clip.duration) {
      throw new Error('The trim must leave at least one frame and cannot extend the clip.');
    }
    if (clip.transform?.zoom) {
      throw new Error('This clip uses an effect that the Linux MVP cannot trim yet.');
    }
    return {
      ...clip,
      duration,
      fadeIn: Math.min(clip.fadeIn, duration),
      fadeOut: 0,
    };
  });
  return { ...project, clips };
}

export function setClipSpeed(project, id, value) {
  const speed = Math.min(100, Math.max(0.05, Number(value)));
  if (!Number.isFinite(speed)) throw new Error('Speed must be a finite number.');
  const ids = linkedIDs(project, id);
  const originals = new Map(project.clips.filter((clip) => ids.has(clip.id)).map((clip) => [clip.id, clip]));
  const shifts = new Map();
  let clips = project.clips.map((clip) => {
    if (!ids.has(clip.id)) return clip;
    if (clip.ramp || clip.reversed || clip.freeze) {
      throw new Error('Speed ramps, reverse, and freeze frames are not supported in the Linux MVP.');
    }
    const sourceLength = clip.duration * clip.speed;
    const duration = Math.max(1 / project.fps, Math.round(sourceLength / speed * project.fps) / project.fps);
    shifts.set(clip.trackID, duration - clip.duration);
    return {
      ...clip,
      speed,
      duration,
      fadeIn: Math.min(clip.fadeIn, duration),
      fadeOut: Math.max(0, Math.min(clip.fadeOut, duration - Math.min(clip.fadeIn, duration))),
    };
  });
  clips = clips.map((clip) => {
    if (ids.has(clip.id) || !shifts.has(clip.trackID)) return clip;
    const original = [...originals.values()].find((item) => item.trackID === clip.trackID);
    return original && clip.start >= original.start + original.duration - 1e-6
      ? { ...clip, start: Math.max(0, clip.start + shifts.get(clip.trackID)) }
      : clip;
  });
  return { ...project, clips };
}

export function setClipFade(project, id, fadeIn, fadeOut) {
  const ids = linkedIDs(project, id);
  const target = project.clips.find((clip) => clip.id === id);
  const inValue = clampNumber(fadeIn, 0, target.duration);
  const outValue = clampNumber(fadeOut, 0, target.duration - inValue);
  const clips = project.clips.map((clip) => {
    if (!ids.has(clip.id)) return clip;
    return { ...clip, fadeIn: inValue, fadeOut: outValue };
  });
  return { ...project, clips };
}

export function setClipGrade(project, id, grade) {
  const target = project.clips.find((clip) => clip.id === id);
  if (!target) throw new Error('Clip not found.');
  if (grade && grade.look) {
    throw new Error('Color LUTs ("look") are not supported by the Linux renderer yet. Basic grade adjustments are.');
  }
  const clips = project.clips.map((clip) => clip.id === id
    ? { ...clip, grade: grade ? { ...grade } : undefined }
    : clip);
  return { ...project, clips };
}

function clampNumber(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error('Value must be a finite number.');
  return Math.min(max, Math.max(min, number));
}

export function removeClip(project, id, ripple = false) {
  const ids = linkedIDs(project, id);
  const removed = project.clips.filter((clip) => ids.has(clip.id));
  const tracks = new Map([...project.videoTracks, ...project.audioTracks].map((track) => [track.id, track]));
  if (removed.some((clip) => tracks.get(clip.trackID)?.locked)) {
    throw new Error('Unlock the track before deleting its clips.');
  }
  let clips = project.clips.filter((clip) => !ids.has(clip.id));
  if (ripple) {
    for (const item of removed) {
      clips = clips.map((clip) => clip.trackID === item.trackID && clip.start >= item.start + item.duration - 1e-6
        ? { ...clip, start: Math.max(0, clip.start - item.duration) }
        : clip);
    }
  }
  return { ...project, clips };
}

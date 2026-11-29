import { randomUUID } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

function createTrack(kind) {
  return {
    id: randomUUID(),
    kind,
    hidden: false,
    muted: false,
    gainDB: 0,
    solo: false,
    locked: false,
    duckDB: -12,
  };
}

export function createProject() {
  return {
    width: 1920,
    height: 1080,
    fps: 30,
    settingsLocked: false,
    videoTracks: [createTrack('video'), createTrack('video')],
    audioTracks: [createTrack('audio'), createTrack('audio')],
    clips: [],
    assets: [],
  };
}

export async function saveProject(project, filePath) {
  const directory = path.dirname(filePath);
  const saved = {
    ...project,
    assets: project.assets.map((asset) => ({
      ...asset,
      relativePath: path.relative(directory, asset.path),
    })),
  };
  const temporary = path.join(directory, `.${path.basename(filePath)}.${process.pid}.tmp`);
  await writeFile(temporary, `${JSON.stringify({ version: 1, project: saved }, null, 2)}\n`);
  await rename(temporary, filePath);
  return saved;
}

export async function loadProject(filePath) {
  const document = JSON.parse(await readFile(filePath, 'utf8'));
  if (!document || typeof document.project !== 'object' || document.project === null) {
    throw new Error('Not an Editroom project document.');
  }
  return document.project;
}

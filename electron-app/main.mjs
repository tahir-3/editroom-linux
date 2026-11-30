import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
import { fileURLToPath } from 'node:url';
const __filename = fileURLToPath(import.meta.url);
const coreRoot = path.resolve(__filename, '..', '..', 'linux', 'src', 'core');

async function loadCore(module) {
  try {
    return import(path.join(coreRoot, module));
  } catch (error) {
    throw new Error(`Could not load ${module}: ${error.message}`);
  }
}

let mainWindow;

function ensureWindow() {
  if (mainWindow) return mainWindow;
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'Editroom (Linux)',
    webPreferences: {
      preload: path.resolve(__filename, '..', 'preload.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile(path.resolve(__filename, '..', 'index.html'));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  return mainWindow;
}

async function openMedia() {
  const window = ensureWindow();
  const result = await dialog.showOpenDialog(window, {
    title: 'Import media',
    properties: ['openFile'],
    filters: [
      { name: 'Video and audio', extensions: ['mp4', 'mov', 'mkv', 'avi', 'webm', 'mov', 'mp3', 'wav', 'm4a', 'flac'] },
      { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'] },
    ],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
}

function askForString(window, message, defaultValue = '') {
  return dialog.showMessageBox(window, {
    type: 'input',
    message,
    detail: defaultValue,
    buttons: ['OK', 'Cancel'],
    defaultId: 0,
  }).then((outcome) => {
    if (outcome.response !== 0) throw new Error('Operation cancelled.');
    return outcome.response === 1 ? '' : outcome.detail;
  });
}

async function askForProjectFile() {
  const window = ensureWindow();
  const result = await dialog.showOpenDialog(window, {
    title: 'Open Editroom project',
    properties: ['openFile'],
    filters: [{ name: 'Editroom project', extensions: ['room'] }],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
}

async function chooseFile(extension, defaultName) {
  const window = ensureWindow();
  const result = await dialog.showSaveDialog(window, {
    title: 'Save file',
    defaultPath: defaultName,
    filters: [{ name: extension === 'room' ? 'Editroom project' : 'Media', extensions: [extension] }],
  });
  return result.canceled ? null : result.filePath;
}

async function probePath(absolutePath) {
  const media = await loadCore('media.mjs');
  const asset = await media.probeMedia(absolutePath);
  if (!asset) throw new Error('Could not probe the selected media.');
  return asset;
}

async function render(outputPath, projectJson) {
  const render = await loadCore('render.mjs');
  const project = JSON.parse(projectJson);
  return render.renderProject(project, outputPath);
}

function createProject() {
  return JSON.stringify(createProjectStructure());
}

async function createProjectStructure() {
  return (await loadCore('project.mjs')).createProject();
}

ipcMain.handle('project:new', async () => {
  try {
    const project = await createProject();
    return { ok: true, project };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('project:load', async () => {
  const file = await askForProjectFile();
  if (!file) return { ok: false, canceled: true };
  try {
    const { loadProject } = await loadCore('project.mjs');
    const project = await loadProject(file);
    return { ok: true, project: JSON.stringify(project) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('project:save', async (projectJson) => {
  if (!projectJson) return { ok: false, error: 'No project data.' };
  const file = await chooseFile('room', 'Untitled.room');
  if (!file) return { ok: false, canceled: true };
  try {
    const { saveProject } = await loadCore('project.mjs');
    const project = await saveProject(JSON.parse(projectJson), file);
    return { ok: true, project: JSON.stringify(project) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('media:import', async () => {
  const window = ensureWindow();
  const file = await openMedia();
  if (!file) return { ok: false, canceled: true };
  try {
    const asset = await probePath(file);
    return { ok: true, asset };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

function addAssetToProject(projectJson, asset, start) {
  const project = JSON.parse(projectJson);
  const { addAssetToTimeline } = require(path.join(coreRoot, 'timeline.mjs'));
  return JSON.stringify(addAssetToTimeline(project, asset.id, Number(start)));
}

ipcMain.handle('timeline:add', async (event, projectJson, asset, start = 0) => {
  try {
    return { ok: true, project: addAssetToProject(projectJson, asset, start) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('timeline:split', async (event, projectJson, clipId, time) => {
  try {
    const { splitAtTime } = await loadCore('timeline.mjs');
    const project = await splitAtTime(JSON.parse(projectJson), Number(time));
    return { ok: true, project: JSON.stringify(project) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('timeline:trimHead', async (event, projectJson, clipId, time) => {
  try {
    const { trimHead } = await loadCore('timeline.mjs');
    const project = await trimHead(JSON.parse(projectJson), clipId, Number(time));
    return { ok: true, project: JSON.stringify(project) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('timeline:trimTail', async (event, projectJson, clipId, time) => {
  try {
    const { trimTail } = await loadCore('timeline.mjs');
    const project = await trimTail(JSON.parse(projectJson), clipId, Number(time));
    return { ok: true, project: JSON.stringify(project) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('timeline:remove', async (event, projectJson, clipId, ripple = false) => {
  try {
    const { removeClip } = await loadCore('timeline.mjs');
    const project = await removeClip(JSON.parse(projectJson), clipId, ripple);
    return { ok: true, project: JSON.stringify(project) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('timeline:speed', async (event, projectJson, clipId, speed) => {
  try {
    const { setClipSpeed } = await loadCore('timeline.mjs');
    const project = await setClipSpeed(JSON.parse(projectJson), clipId, Number(speed));
    return { ok: true, project: JSON.stringify(project) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('timeline:fade', async (event, projectJson, clipId, fadeIn, fadeOut) => {
  try {
    const { setClipFade } = await loadCore('timeline.mjs');
    const project = await setClipFade(JSON.parse(projectJson), clipId, Number(fadeIn), Number(fadeOut));
    return { ok: true, project: JSON.stringify(project) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('timeline:grade', async (event, projectJson, clipId, grade) => {
  try {
    const { setClipGrade } = await loadCore('timeline.mjs');
    const project = await setClipGrade(JSON.parse(projectJson), clipId, grade || undefined);
    return { ok: true, project: JSON.stringify(project) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('render:export', async (event, projectJson, outputPath) => {
  try {
    const out = await render(outputPath, projectJson);
    shell.openExternal(path.dirname(out).replace(/^\/home/, '~/'));
    return { ok: true, path: out };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

app.whenReady().then(() => {
  ensureWindow();
  app.on('activate', () => {
    if (!mainWindow) ensureWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'linux') app.quit();
});

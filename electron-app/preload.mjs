const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('editroom', {
  newProject: () => ipcRenderer.invoke('project:new'),
  loadProject: () => ipcRenderer.invoke('project:load'),
  saveProject: (projectJson) => ipcRenderer.invoke('project:save', projectJson),
  importMedia: () => ipcRenderer.invoke('media:import'),
  addAsset: (projectJson, asset, start) => ipcRenderer.invoke('timeline:add', projectJson, asset, start),
  splitClip: (projectJson, clipId, time) => ipcRenderer.invoke('timeline:split', projectJson, clipId, time),
  trimHead: (projectJson, clipId, time) => ipcRenderer.invoke('timeline:trimHead', projectJson, clipId, time),
  trimTail: (projectJson, clipId, time) => ipcRenderer.invoke('timeline:trimTail', projectJson, clipId, time),
  removeClip: (projectJson, clipId, ripple) => ipcRenderer.invoke('timeline:remove', projectJson, clipId, ripple),
  setSpeed: (projectJson, clipId, speed) => ipcRenderer.invoke('timeline:speed', projectJson, clipId, speed),
  setFade: (projectJson, clipId, fadeIn, fadeOut) => ipcRenderer.invoke('timeline:fade', projectJson, clipId, fadeIn, fadeOut),
  setGrade: (projectJson, clipId, grade) => ipcRenderer.invoke('timeline:grade', projectJson, clipId, grade),
  exportProject: (projectJson, outputPath) => ipcRenderer.invoke('render:export', projectJson, outputPath),
});

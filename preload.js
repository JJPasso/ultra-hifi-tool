const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // ── Existing channels ──
  openAudioFile: () => ipcRenderer.invoke('dialog:openAudio'),
  readAudioFile: (filePath) => ipcRenderer.invoke('file:readAudio', filePath),
  getMetadata: (filePath) => ipcRenderer.invoke('file:metadata', filePath),

  // ── Library channels ──
  addLibraryFolder: (folderPath) => ipcRenderer.invoke('library:addFolder', folderPath),
  scanLibrary: () => ipcRenderer.invoke('library:scan'),
  searchLibrary: (query) => ipcRenderer.invoke('library:search', query),
  getLibraryTracks: (sortField, sortAsc) => ipcRenderer.invoke('library:getTracks', sortField, sortAsc),
  removeLibraryTrack: (filePath) => ipcRenderer.invoke('library:removeTrack', filePath),
  onLibraryScanComplete: (callback) => {
    ipcRenderer.on('library:scanComplete', (_event, tracks) => callback(tracks));
  },

  // ── Search channels ──
  searchYouTube: (query) => ipcRenderer.invoke('search:youtube', query),
  searchSoundCloud: (query) => ipcRenderer.invoke('search:soundcloud', query),
  searchSpotify: (query) => ipcRenderer.invoke('search:spotify', query),

  // ── Download channels ──
  startDownload: (options) => ipcRenderer.invoke('download:start', options),
  cancelDownload: (downloadId) => ipcRenderer.invoke('download:cancel', downloadId),
  onDownloadProgress: (callback) => {
    ipcRenderer.on('download:progress', (_event, data) => callback(data));
  },
  onDownloadComplete: (callback) => {
    ipcRenderer.on('download:complete', (_event, data) => callback(data));
  },
  onDownloadError: (callback) => {
    ipcRenderer.on('download:error', (_event, data) => callback(data));
  },

  // ── yt-dlp check ──
  checkYtdlp: () => ipcRenderer.invoke('ytdlp:check'),

  // ── Spotify credentials ──
  setSpotifyCredentials: (clientId, clientSecret) => ipcRenderer.invoke('spotify:setCredentials', clientId, clientSecret),
  clearSpotifyCredentials: () => ipcRenderer.invoke('spotify:clearCredentials'),

  // ── Stems ──
  separateStems: (filePath) => ipcRenderer.invoke('stems:separate', filePath),
  checkStems: (filePath) => ipcRenderer.invoke('stems:check', filePath),
  cancelStems: (filePath) => ipcRenderer.invoke('stems:cancel', filePath),
  checkDemucs: () => ipcRenderer.invoke('demucs:check'),
  onStemsProgress: (callback) => {
    ipcRenderer.on('stems:progress', (_event, data) => callback(data));
  },
  onStemsComplete: (callback) => {
    ipcRenderer.on('stems:complete', (_event, data) => callback(data));
  },
  onStemsError: (callback) => {
    ipcRenderer.on('stems:error', (_event, data) => callback(data));
  },

  // ── Hot Cues ──
  saveHotCues: (trackId, hotCues) => ipcRenderer.invoke('hotcue:save', trackId, hotCues),
  loadHotCues: (trackId) => ipcRenderer.invoke('hotcue:load', trackId),

  // ── Sampler ──
  saveSamplerConfig: (config) => ipcRenderer.invoke('sampler:save', config),
  loadSamplerConfig: () => ipcRenderer.invoke('sampler:load'),
});

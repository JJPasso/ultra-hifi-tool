/**
 * IPC Handlers for the Music Browser & Library feature.
 * Registers all browser-related IPC channels in the main process.
 *
 * Handlers implemented:
 *   - Task 2: LibraryIndex (library:* channels) ✓
 *   - Task 3: DownloadManager (search:youtube, search:soundcloud, download:*, ytdlp:check) ✓
 *   - Task 4: SpotifyClient (search:spotify) ✓
 */
const { ipcMain, dialog, app } = require('electron');
const path = require('path');
const { LibraryIndex } = require('./LibraryIndex');
const { DownloadManager } = require('./DownloadManager');
const { SpotifyClient } = require('./SpotifyClient');
const { SpotifyCredentialStore } = require('./SpotifyCredentialStore');
const { StemManager } = require('./StemManager');
const { HotCueStore } = require('./HotCueStore');
const { SamplerStore } = require('./SamplerStore');

// Singletons
let libraryIndex = null;
let downloadManager = null;
let stemManager = null;
let hotCueStore = null;
let samplerStore = null;

// Singleton SpotifyClient – initialised lazily on first use
let spotifyClient = null;

/**
 * Returns (and lazily creates) the shared LibraryIndex instance.
 * The index file lives at <userData>/library-index.json.
 */
function getLibraryIndex() {
  if (!libraryIndex) {
    const indexPath = path.join(app.getPath('userData'), 'library-index.json');
    libraryIndex = new LibraryIndex(indexPath);
    libraryIndex.load();
  }
  return libraryIndex;
}

/**
 * Returns (and lazily creates) the shared DownloadManager instance.
 * Downloads are stored in <userData>/downloads/.
 *
 * @param {Electron.BrowserWindow} mainWindow - Main window for sending events
 */
function getDownloadManager(mainWindow) {
  if (!downloadManager) {
    const downloadsPath = path.join(app.getPath('userData'), 'downloads');
    const indexer = getLibraryIndex();

    // Ensure the downloads folder is a watched folder so tracks appear in Local tab
    if (!indexer.watchedFolders.includes(downloadsPath)) {
      indexer.watchedFolders.push(downloadsPath);
      indexer.save();
    }

    downloadManager = new DownloadManager(downloadsPath, indexer);

    // Wire callbacks to send IPC events to the renderer
    downloadManager.onProgress = (id, percent, status) => {
      try {
        mainWindow.webContents.send('download:progress', { id, percent, status });
      } catch (_e) { /* window may be closed */ }
    };

    downloadManager.onComplete = (id, trackInfo) => {
      try {
        mainWindow.webContents.send('download:complete', { id, ...trackInfo });
      } catch (_e) { /* window may be closed */ }
    };

    downloadManager.onError = (id, error) => {
      try {
        mainWindow.webContents.send('download:error', { id, error });
      } catch (_e) { /* window may be closed */ }
    };
  }
  return downloadManager;
}

let spotifyCredentialStore = null;

function getSpotifyCredentialStore() {
  if (!spotifyCredentialStore) {
    spotifyCredentialStore = new SpotifyCredentialStore(app.getPath('userData'));
  }
  return spotifyCredentialStore;
}

/**
 * Returns (and lazily creates) the shared SpotifyClient instance.
 * Credential priority: environment variables, then credentials saved from
 * the Spotify tab (encrypted in userData). Empty if neither is set.
 */
function getSpotifyClient() {
  if (!spotifyClient) {
    let clientId = process.env.SPOTIFY_CLIENT_ID || '';
    let clientSecret = process.env.SPOTIFY_CLIENT_SECRET || '';
    if (!clientId || !clientSecret) {
      const stored = getSpotifyCredentialStore().load();
      if (stored) ({ clientId, clientSecret } = stored);
    }
    spotifyClient = new SpotifyClient(clientId, clientSecret);
  }
  return spotifyClient;
}

/**
 * Registers all browser IPC handlers.
 * @param {Electron.BrowserWindow} mainWindow - The main application window
 */
function registerBrowserIPC(mainWindow) {

  // ── Library channels ──

  ipcMain.handle('library:addFolder', async (_event, folderPath) => {
    // If no folderPath provided, open a folder picker dialog
    if (!folderPath) {
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Seleccionar carpeta de música',
        properties: ['openDirectory']
      });
      if (result.canceled || !result.filePaths.length) return null;
      folderPath = result.filePaths[0];
    }

    const index = getLibraryIndex();
    const tracks = await index.scanFolder(folderPath);
    return { folderPath, tracks };
  });

  ipcMain.handle('library:scan', async () => {
    const index = getLibraryIndex();

    // Re-scan all watched folders
    const allTracks = [];
    for (const folder of index.watchedFolders) {
      const tracks = await index.scanFolder(folder);
      allTracks.push(...tracks);
    }

    // Prune entries whose files no longer exist
    index.pruneOrphans();

    return { tracks: allTracks };
  });

  ipcMain.handle('library:search', async (_event, query) => {
    const index = getLibraryIndex();
    return index.search(query);
  });

  ipcMain.handle('library:getTracks', async (_event, sortField, sortAsc) => {
    const index = getLibraryIndex();
    const fs = require('fs');
    // Scan downloads folder for new files
    const downloadsPath = path.join(app.getPath('userData'), 'downloads');
    if (fs.existsSync(downloadsPath)) {
      await index.scanFolder(downloadsPath);
    }
    // Scan stems folder recursively for stem WAV files
    const stemsPath = path.join(app.getPath('userData'), 'stems');
    if (fs.existsSync(stemsPath)) {
      await index.scanFolder(stemsPath);
      // Mark WAV files in stems folder as source='stem', skip temp files
      for (const [fp, track] of index.tracks) {
        if (fp.startsWith(stemsPath)) {
          const base = path.basename(fp, '.wav');
          // Skip temp conversion files
          if (base === '_input') { index.tracks.delete(fp); continue; }
          if (track.source !== 'stem' && ['vocals', 'drums', 'bass', 'other'].includes(base)) {
            const parentName = path.basename(path.dirname(fp)).replace(/_[a-f0-9]+$/, '').replace(/_/g, ' ');
            track.source = 'stem';
            track.title = `${parentName} [${base.toUpperCase()}]`;
            track.artist = 'Stem';
          }
        }
      }
      index.save();
    }
    return index.getAllTracks(sortField, sortAsc);
  });

  // ── Search channels ──

  ipcMain.handle('library:removeTrack', async (_event, filePath) => {
    const index = getLibraryIndex();
    return index.removeTrack(filePath, true);
  });

  ipcMain.handle('search:youtube', async (_event, query) => {
    try {
      const dm = getDownloadManager(mainWindow);
      return await dm.searchYouTube(query);
    } catch (err) {
      console.error('YouTube search error:', err.message);
      return [];
    }
  });

  ipcMain.handle('search:soundcloud', async (_event, query) => {
    try {
      const dm = getDownloadManager(mainWindow);
      return await dm.searchSoundCloud(query);
    } catch (err) {
      console.error('SoundCloud search error:', err.message);
      return [];
    }
  });

  ipcMain.handle('search:spotify', async (_event, query) => {
    try {
      const client = getSpotifyClient();

      // If credentials are not configured, return an error object
      if (!client.clientId || !client.clientSecret) {
        return { error: 'Spotify credentials are not configured.', needsCredentials: true };
      }

      return await client.searchTracks(query);
    } catch (err) {
      console.error('Spotify search error:', err.message);
      return { error: err.message, needsCredentials: /authentication failed|credentials/i.test(err.message) };
    }
  });

  ipcMain.handle('spotify:setCredentials', async (_event, clientId, clientSecret) => {
    clientId = typeof clientId === 'string' ? clientId.trim() : '';
    clientSecret = typeof clientSecret === 'string' ? clientSecret.trim() : '';
    if (!/^[A-Za-z0-9]{16,64}$/.test(clientId) || !/^[A-Za-z0-9]{16,64}$/.test(clientSecret)) {
      return { success: false, error: 'Client ID and Client Secret must be alphanumeric (copy them from the Spotify Developer Dashboard).' };
    }
    try {
      // Validate against Spotify before persisting
      const candidate = new SpotifyClient(clientId, clientSecret);
      await candidate.authenticate();
      getSpotifyCredentialStore().save(clientId, clientSecret);
      spotifyClient = candidate;
      return { success: true };
    } catch (err) {
      console.error('Spotify credential error:', err.message);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('spotify:clearCredentials', async () => {
    try {
      getSpotifyCredentialStore().clear();
      spotifyClient = null;
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  // ── Download channels ──

  ipcMain.handle('download:start', async (_event, options) => {
    try {
      const dm = getDownloadManager(mainWindow);
      const { url, source, title, artist, thumbnail } = options || {};

      if (!url || !source) {
        return { id: null, error: 'Missing url or source' };
      }

      const id = dm.enqueue(url, source, { title, artist, thumbnail });
      return { id };
    } catch (err) {
      console.error('Download start error:', err.message);
      return { id: null, error: err.message };
    }
  });

  ipcMain.handle('download:cancel', async (_event, downloadId) => {
    try {
      const dm = getDownloadManager(mainWindow);
      const success = dm.cancel(downloadId);
      return { success };
    } catch (err) {
      console.error('Download cancel error:', err.message);
      return { success: false, error: err.message };
    }
  });

  // Note: download:progress, download:complete, download:error are sent
  // from main → renderer via mainWindow.webContents.send() and do not
  // need ipcMain.handle registrations.

  // ── yt-dlp check ──

  ipcMain.handle('ytdlp:check', async () => {
    try {
      const dm = getDownloadManager(mainWindow);
      return await dm.checkYtdlpInstalled();
    } catch (err) {
      console.error('yt-dlp check error:', err.message);
      return { installed: false };
    }
  });

  // ── Stems channels ──

  function getStemManager() {
    if (!stemManager) {
      const stemsDir = path.join(app.getPath('userData'), 'stems');
      stemManager = new StemManager(stemsDir);

      stemManager.onProgress = (trackPath, percent, status) => {
        try { mainWindow.webContents.send('stems:progress', { trackPath, percent, status }); } catch (_e) {}
      };
      stemManager.onComplete = (trackPath, stems) => {
        try { mainWindow.webContents.send('stems:complete', { trackPath, stems }); } catch (_e) {}
      };
      stemManager.onError = (trackPath, error) => {
        try { mainWindow.webContents.send('stems:error', { trackPath, error }); } catch (_e) {}
      };
    }
    return stemManager;
  }

  ipcMain.handle('stems:separate', async (_event, filePath) => {
    try {
      const sm = getStemManager();
      const stems = await sm.separate(filePath);
      return { stems };
    } catch (err) {
      return { error: err.message };
    }
  });

  ipcMain.handle('stems:check', async (_event, filePath) => {
    try {
      const sm = getStemManager();
      return sm.checkCache(filePath);
    } catch (err) {
      return { cached: false, stems: null };
    }
  });

  ipcMain.handle('stems:cancel', async (_event, filePath) => {
    try {
      const sm = getStemManager();
      return { success: sm.cancel(filePath) };
    } catch (err) {
      return { success: false };
    }
  });

  ipcMain.handle('demucs:check', async () => {
    try {
      const sm = getStemManager();
      return await sm.checkInstalled();
    } catch (err) {
      return { installed: false };
    }
  });

  // ── Hot Cue persistence channels ──

  function getHotCueStore() {
    if (!hotCueStore) {
      hotCueStore = new HotCueStore(app.getPath('userData'));
    }
    return hotCueStore;
  }

  ipcMain.handle('hotcue:save', async (_event, trackId, hotCues) => {
    try {
      const store = getHotCueStore();
      await store.save(trackId, hotCues);
      return { success: true };
    } catch (err) {
      console.error('Hot cue save error:', err.message);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('hotcue:load', async (_event, trackId) => {
    try {
      const store = getHotCueStore();
      return await store.load(trackId);
    } catch (err) {
      console.error('Hot cue load error:', err.message);
      return { hotCues: new Array(8).fill(null) };
    }
  });

  // ── Sampler persistence channels ──

  function getSamplerStore() {
    if (!samplerStore) {
      samplerStore = new SamplerStore(app.getPath('userData'));
    }
    return samplerStore;
  }

  ipcMain.handle('sampler:save', async (_event, config) => {
    try {
      const store = getSamplerStore();
      await store.save(config);
      return { success: true };
    } catch (err) {
      console.error('Sampler save error:', err.message);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('sampler:load', async () => {
    try {
      const store = getSamplerStore();
      return await store.load();
    } catch (err) {
      console.error('Sampler load error:', err.message);
      return { slots: { 0: new Array(8).fill(null), 1: new Array(8).fill(null) } };
    }
  });
}

module.exports = { registerBrowserIPC, getLibraryIndex };

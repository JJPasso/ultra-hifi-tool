const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { registerBrowserIPC } = require('./src/main/ipcHandlers');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 850,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#0a0a0f',
    title: 'DJ Mixer Pro',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'src', 'renderer', 'index.html'));
  mainWindow.setMenuBarVisibility(false);

  // Register Music Browser & Library IPC handlers
  registerBrowserIPC(mainWindow);
}

// IPC: abrir diálogo para seleccionar archivo de audio
ipcMain.handle('dialog:openAudio', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Seleccionar pista de audio',
    filters: [
      { name: 'Audio', extensions: ['mp3', 'wav', 'flac', 'ogg', 'aac', 'm4a'] }
    ],
    properties: ['openFile']
  });

  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

// IPC: leer archivo de audio y devolver los bytes como ArrayBuffer
ipcMain.handle('file:readAudio', async (_event, filePath) => {
  try {
    const buffer = fs.readFileSync(filePath);
    // Devolver como Uint8Array (se serializa automáticamente por IPC)
    return { data: buffer, name: path.basename(filePath) };
  } catch (err) {
    console.error('Error reading audio file:', err);
    return null;
  }
});

// IPC: extract metadata (title, artist, album art) from audio file
ipcMain.handle('file:metadata', async (_event, filePath) => {
  try {
    const mm = require('music-metadata');
    const metadata = await mm.parseFile(filePath);
    const result = {
      title: metadata.common.title || null,
      artist: metadata.common.artist || null,
      album: metadata.common.album || null,
      artwork: null,
    };
    if (metadata.common.picture && metadata.common.picture.length > 0) {
      const pic = metadata.common.picture[0];
      const base64 = Buffer.from(pic.data).toString('base64');
      result.artwork = `data:${pic.format};base64,${base64}`;
    }
    return result;
  } catch (err) {
    return { title: null, artist: null, album: null, artwork: null };
  }
});

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

/**
 * DownloadManager - Gestiona búsquedas y descargas de audio via yt-dlp.
 *
 * Ejecuta yt-dlp como proceso hijo para buscar en YouTube/SoundCloud
 * y descargar audio en formato mp3. Mantiene una cola de descargas
 * con límite de concurrencia (max 2 simultáneas).
 *
 * Seguridad: todos los argumentos se pasan como array a spawn(),
 * nunca se interpolan en un string de shell.
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

/**
 * Find the yt-dlp executable. Checks common install locations on Windows.
 * Falls back to just 'yt-dlp' (relies on PATH).
 */
function findYtdlp() {
  // Common Windows locations for pip-installed scripts
  const candidates = [
    'yt-dlp', // PATH
  ];

  // Add Python Scripts directories
  const localAppData = process.env.LOCALAPPDATA || '';
  if (localAppData) {
    // Scan for any Python version in LocalAppData
    try {
      const pythonDir = path.join(localAppData, 'Python');
      if (fs.existsSync(pythonDir)) {
        const entries = fs.readdirSync(pythonDir);
        for (const entry of entries) {
          const scriptsDir = path.join(pythonDir, entry, 'Scripts', 'yt-dlp.exe');
          if (fs.existsSync(scriptsDir)) candidates.unshift(scriptsDir);
        }
      }
    } catch (_e) { /* ignore */ }

    // Also check Programs/Python
    try {
      const progDir = path.join(localAppData, 'Programs', 'Python');
      if (fs.existsSync(progDir)) {
        const entries = fs.readdirSync(progDir);
        for (const entry of entries) {
          const scriptsDir = path.join(progDir, entry, 'Scripts', 'yt-dlp.exe');
          if (fs.existsSync(scriptsDir)) candidates.unshift(scriptsDir);
        }
      }
    } catch (_e) { /* ignore */ }
  }

  // Check user profile pip location
  const userProfile = process.env.USERPROFILE || '';
  if (userProfile) {
    const appDataScripts = path.join(userProfile, 'AppData', 'Roaming', 'Python', 'Scripts', 'yt-dlp.exe');
    if (fs.existsSync(appDataScripts)) candidates.unshift(appDataScripts);
  }

  // Return the first one that exists as a full path, or 'yt-dlp' as fallback
  for (const c of candidates) {
    if (c !== 'yt-dlp' && fs.existsSync(c)) return c;
  }
  return 'yt-dlp';
}

const YTDLP_PATH = findYtdlp();

class DownloadManager {
  /**
   * @param {string} libraryPath - Ruta absoluta a la carpeta de descargas
   * @param {import('./LibraryIndex').LibraryIndex} indexer - Instancia de LibraryIndex
   */
  constructor(libraryPath, indexer) {
    this.libraryPath = libraryPath;
    this.indexer = indexer;

    /** @type {import('../types').DownloadTask[]} */
    this.queue = [];

    /** @type {Map<string, import('child_process').ChildProcess>} id → ChildProcess */
    this.activeDownloads = new Map();

    /** Máximo de descargas simultáneas */
    this.maxConcurrent = 2;

    // Callbacks – los asigna ipcHandlers al inicializar
    /** @type {((id: string, percent: number, status: string) => void) | null} */
    this.onProgress = null;
    /** @type {((id: string, trackInfo: object) => void) | null} */
    this.onComplete = null;
    /** @type {((id: string, error: string) => void) | null} */
    this.onError = null;

    // Asegurar que la carpeta de descargas existe
    if (!fs.existsSync(this.libraryPath)) {
      fs.mkdirSync(this.libraryPath, { recursive: true });
    }
  }

  // ── Search ───────────────────────────────────────────────────

  /**
   * Busca en YouTube via yt-dlp.
   * Retorna hasta 10 resultados con metadatos básicos.
   *
   * @param {string} query - Texto de búsqueda
   * @returns {Promise<object[]>} Array de SearchResult
   */
  async searchYouTube(query) {
    const sanitized = this._sanitizeQuery(query);
    if (!sanitized) return [];

    const args = [
      '--dump-json',
      '--flat-playlist',
      '--no-download',
      `ytsearch10:${sanitized}`,
    ];

    const output = await this._execYtdlp(args);
    return this._parseSearchResults(output, 'youtube');
  }

  /**
   * Busca en SoundCloud via yt-dlp.
   * Retorna resultados con metadatos básicos.
   *
   * @param {string} query - Texto de búsqueda
   * @returns {Promise<object[]>} Array de SearchResult
   */
  async searchSoundCloud(query) {
    const sanitized = this._sanitizeQuery(query);
    if (!sanitized) return [];

    const args = [
      '--dump-json',
      '--flat-playlist',
      '--no-download',
      `scsearch10:${sanitized}`,
    ];

    const output = await this._execYtdlp(args);
    return this._parseSearchResults(output, 'soundcloud');
  }

  // ── Download queue ───────────────────────────────────────────

  /**
   * Agrega una descarga a la cola.
   *
   * @param {string} url    - URL del recurso (YouTube o SoundCloud)
   * @param {string} source - 'youtube' | 'soundcloud'
   * @param {object} metadata - { title, artist?, thumbnail? }
   * @returns {string} ID único de la tarea de descarga
   */
  enqueue(url, source, metadata = {}) {
    const task = {
      id: crypto.randomUUID(),
      url,
      source,
      title: metadata.title || 'Unknown',
      artist: metadata.artist || 'Unknown',
      thumbnail: metadata.thumbnail || '',
      status: 'queued',
      progress: 0,
      outputPath: null,
      error: null,
      createdAt: Date.now(),
    };

    this.queue.push(task);
    this._processQueue();
    return task.id;
  }

  /**
   * Procesa la cola: inicia descargas pendientes hasta el límite de concurrencia.
   * Se invoca después de enqueue() y cuando una descarga termina.
   */
  _processQueue() {
    while (
      this.activeDownloads.size < this.maxConcurrent &&
      this.queue.some((t) => t.status === 'queued')
    ) {
      const task = this.queue.find((t) => t.status === 'queued');
      if (!task) break;

      task.status = 'downloading';
      this.onProgress?.(task.id, 0, task.status);

      this._downloadWithYtdlp(task).finally(() => {
        this.activeDownloads.delete(task.id);
        this._processQueue();
      });
    }
  }

  // ── Download execution ───────────────────────────────────────

  /**
   * Ejecuta yt-dlp para descargar y convertir a mp3.
   * Parsea progreso desde stderr y notifica via callbacks.
   *
   * @param {object} task - DownloadTask
   * @returns {Promise<string>} Ruta del archivo descargado
   */
  _downloadWithYtdlp(task) {
    return new Promise((resolve, reject) => {
      const outputTemplate = path.join(this.libraryPath, '%(title)s.%(ext)s');

      // Use -x (extract audio) with best quality.
      // Skip --audio-format mp3 to avoid requiring ffmpeg.
      // yt-dlp will download the best audio stream in its native format.
      const args = [
        '-x',
        '--audio-quality', '0',
        '--no-playlist',
        '--newline',
        '--output', outputTemplate,
        task.url,
      ];

      const proc = spawn(YTDLP_PATH, args);
      this.activeDownloads.set(task.id, proc);

      let stderrBuffer = '';

      proc.stdout.on('data', (data) => {
        // yt-dlp with --newline prints progress to stdout as well
        const line = data.toString();
        this._parseProgress(task, line);
      });

      proc.stderr.on('data', (data) => {
        stderrBuffer += data.toString();
        const lines = stderrBuffer.split('\n');
        // Keep the last incomplete line in the buffer
        stderrBuffer = lines.pop() || '';

        for (const line of lines) {
          this._parseProgress(task, line);
        }
      });

      proc.on('error', (err) => {
        task.status = 'error';
        task.error = err.message;
        this.onError?.(task.id, task.error);
        reject(err);
      });

      proc.on('close', (code) => {
        if (task.status === 'cancelled') {
          // Already handled by cancel()
          return resolve(null);
        }

        if (code === 0) {
          const outputPath = this._findOutputFile(task.title);
          task.outputPath = outputPath;
          task.status = 'complete';
          task.progress = 100;

          // Index the downloaded file in the library
          if (outputPath) {
            console.log('[DownloadManager] Indexing downloaded file:', outputPath);
            this.indexer.addTrack(outputPath, {
              title: task.title,
              artist: task.artist || 'Unknown',
              source: task.source,
              sourceUrl: task.url,
            });
            console.log('[DownloadManager] Index now has', this.indexer.tracks.size, 'tracks');
          } else {
            console.warn('[DownloadManager] Could not find output file for:', task.title);
          }

          this.onComplete?.(task.id, {
            filePath: outputPath,
            title: task.title,
            artist: task.artist,
            source: task.source,
          });
          resolve(outputPath);
        } else {
          task.status = 'error';
          task.error = `yt-dlp exited with code ${code}`;
          this.onError?.(task.id, task.error);
          reject(new Error(task.error));
        }
      });
    });
  }

  /**
   * Parses a line of yt-dlp output for progress percentage.
   * Updates task state and fires onProgress callback.
   *
   * @param {object} task - DownloadTask
   * @param {string} line - Output line from yt-dlp
   */
  _parseProgress(task, line) {
    if (task.status === 'cancelled') return;

    const match = line.match(/(\d+\.?\d*)%/);
    if (match) {
      const percent = Math.min(parseFloat(match[1]), 100);

      // Progress should be monotonically increasing
      if (percent >= task.progress) {
        task.progress = percent;
      }

      // Detect conversion phase
      if (line.toLowerCase().includes('converting') ||
          line.toLowerCase().includes('post-process') ||
          line.toLowerCase().includes('destination')) {
        task.status = 'converting';
      } else if (task.status !== 'converting') {
        task.status = 'downloading';
      }

      this.onProgress?.(task.id, task.progress, task.status);
    }
  }

  // ── Cancel ───────────────────────────────────────────────────

  /**
   * Cancela una descarga activa o en cola.
   * Si está activa, mata el proceso hijo y limpia archivos parciales.
   *
   * @param {string} downloadId - ID de la tarea a cancelar
   * @returns {boolean} true si se canceló exitosamente
   */
  cancel(downloadId) {
    const task = this.queue.find((t) => t.id === downloadId);
    if (!task) return false;

    // Already finished
    if (task.status === 'complete' || task.status === 'error' || task.status === 'cancelled') {
      return false;
    }

    task.status = 'cancelled';
    task.error = 'Cancelled by user';

    // Kill the child process if it's running
    const proc = this.activeDownloads.get(downloadId);
    if (proc) {
      try {
        proc.kill('SIGTERM');
        // Force kill after 3 seconds if still alive
        setTimeout(() => {
          try { proc.kill('SIGKILL'); } catch (_e) { /* already dead */ }
        }, 3000);
      } catch (_e) {
        // Process may have already exited
      }
      this.activeDownloads.delete(downloadId);
    }

    // Clean up partial files
    this._cleanPartialFiles(task.title);

    return true;
  }

  // ── yt-dlp availability ──────────────────────────────────────

  /**
   * Verifica si yt-dlp está instalado y accesible en PATH.
   *
   * @returns {Promise<{installed: boolean, version?: string}>}
   */
  checkYtdlpInstalled() {
    return new Promise((resolve) => {
      const proc = spawn(YTDLP_PATH, ['--version']);
      let version = '';

      proc.stdout.on('data', (data) => {
        version += data.toString().trim();
      });

      proc.on('error', () => {
        resolve({ installed: false });
      });

      proc.on('close', (code) => {
        if (code === 0 && version) {
          resolve({ installed: true, version });
        } else {
          resolve({ installed: false });
        }
      });
    });
  }

  // ── Internal helpers ─────────────────────────────────────────

  /**
   * Sanitiza un query de búsqueda para uso seguro con yt-dlp.
   * Elimina caracteres de control y limita la longitud.
   * Nota: como usamos spawn() con array de args, no hay riesgo de
   * inyección de shell, pero sanitizamos igualmente por defensa en profundidad.
   *
   * @param {string} query - Query del usuario
   * @returns {string} Query sanitizado
   */
  _sanitizeQuery(query) {
    if (!query || typeof query !== 'string') return '';

    return query
      // Remove control characters (U+0000 to U+001F, U+007F to U+009F)
      .replace(/[\x00-\x1f\x7f-\x9f]/g, '')
      // Limit length to prevent abuse
      .substring(0, 200)
      .trim();
  }

  /**
   * Ejecuta yt-dlp con los argumentos dados y retorna stdout completo.
   * Usa spawn() con array de args para seguridad (no shell interpolation).
   *
   * @param {string[]} args - Argumentos para yt-dlp
   * @returns {Promise<string>} stdout completo
   */
  _execYtdlp(args) {
    return new Promise((resolve, reject) => {
      const proc = spawn(YTDLP_PATH, args);
      let stdout = '';
      let stderr = '';

      proc.stdout.on('data', (data) => {
        stdout += data.toString();
      });

      proc.stderr.on('data', (data) => {
        stderr += data.toString();
      });

      proc.on('error', (err) => {
        reject(new Error(`Failed to execute yt-dlp: ${err.message}`));
      });

      proc.on('close', (code) => {
        if (code === 0) {
          resolve(stdout);
        } else {
          reject(new Error(`yt-dlp exited with code ${code}: ${stderr.slice(0, 500)}`));
        }
      });
    });
  }

  /**
   * Parsea la salida JSON de yt-dlp (una línea JSON por resultado)
   * y la convierte a un array de SearchResult.
   *
   * @param {string} output - stdout de yt-dlp --dump-json
   * @param {string} source - 'youtube' | 'soundcloud'
   * @returns {object[]} Array de SearchResult
   */
  _parseSearchResults(output, source) {
    const lines = output.split('\n').filter((l) => l.trim());
    const results = [];

    for (const line of lines) {
      try {
        const data = JSON.parse(line);
        results.push({
          id: data.id || crypto.randomUUID(),
          title: data.title || 'Untitled',
          artist: data.uploader || data.channel || data.artist || 'Unknown',
          duration: data.duration || 0,
          thumbnail: data.thumbnail || data.thumbnails?.[0]?.url || '',
          url: data.webpage_url || data.url || '',
          source,
          previewUrl: null,
          isDownloadable: true,
        });
      } catch (_e) {
        // Skip malformed JSON lines (e.g. warnings from yt-dlp)
        continue;
      }
    }

    return results;
  }

  /**
   * Busca el archivo de salida más reciente en libraryPath que coincida
   * con el título del track. yt-dlp usa %(title)s como nombre, así que
   * buscamos archivos .mp3 recientes.
   *
   * @param {string} title - Título esperado del track
   * @returns {string|null} Ruta absoluta al archivo o null
   */
  _findOutputFile(title) {
    const AUDIO_EXTS = new Set(['.mp3', '.m4a', '.opus', '.ogg', '.wav', '.flac', '.aac', '.webm']);
    try {
      const files = fs.readdirSync(this.libraryPath);
      const audioFiles = files
        .filter((f) => AUDIO_EXTS.has(path.extname(f).toLowerCase()))
        .map((f) => {
          const fullPath = path.join(this.libraryPath, f);
          const stat = fs.statSync(fullPath);
          return { name: f, path: fullPath, mtime: stat.mtimeMs };
        })
        .sort((a, b) => b.mtime - a.mtime);

      // Try exact title match (any extension)
      const sanitizedTitle = title.replace(/[<>:"/\\|?*]/g, '_');
      const exactMatch = audioFiles.find(
        (f) => path.basename(f.name, path.extname(f.name)) === sanitizedTitle
      );
      if (exactMatch) return exactMatch.path;

      // Fall back to most recently modified audio file
      if (audioFiles.length > 0) {
        return audioFiles[0].path;
      }
    } catch (_e) {
      // Directory read error
    }
    return null;
  }

  /**
   * Limpia archivos parciales que coincidan con el título.
   * Busca archivos .part, .temp, y archivos incompletos.
   *
   * @param {string} title - Título del track
   */
  _cleanPartialFiles(title) {
    try {
      const files = fs.readdirSync(this.libraryPath);
      const sanitizedTitle = title ? title.replace(/[<>:"/\\|?*]/g, '_') : '';

      for (const file of files) {
        const isPartial =
          file.endsWith('.part') ||
          file.endsWith('.temp') ||
          file.endsWith('.part-Frag0') ||
          file.endsWith('.ytdl');

        const matchesTitle =
          sanitizedTitle && file.includes(sanitizedTitle);

        if (isPartial || (matchesTitle && isPartial)) {
          try {
            fs.unlinkSync(path.join(this.libraryPath, file));
          } catch (_e) {
            // File may have been cleaned up already
          }
        }
      }
    } catch (_e) {
      // Directory read error – nothing to clean
    }
  }

  /**
   * Returns the current state of the download queue.
   * Useful for the renderer to display active/queued downloads.
   *
   * @returns {object[]} Array of DownloadTask (without process references)
   */
  getQueueStatus() {
    return this.queue.map((task) => ({
      id: task.id,
      url: task.url,
      source: task.source,
      title: task.title,
      artist: task.artist,
      thumbnail: task.thumbnail,
      status: task.status,
      progress: task.progress,
      outputPath: task.outputPath,
      error: task.error,
      createdAt: task.createdAt,
    }));
  }
}

module.exports = { DownloadManager };

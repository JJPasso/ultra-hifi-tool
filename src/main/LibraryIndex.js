/**
 * LibraryIndex - Índice persistente de la biblioteca local de audio.
 *
 * Almacena metadatos (TrackMeta) de cada archivo de audio encontrado
 * en las carpetas vigiladas. El índice se persiste como JSON en disco
 * y se mantiene en memoria (Map) para búsquedas rápidas.
 */
const fs = require('fs');
const path = require('path');

const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.flac', '.ogg', '.aac', '.m4a', '.opus', '.webm']);

class LibraryIndex {
  /**
   * @param {string} indexPath - Ruta absoluta al archivo JSON del índice
   */
  constructor(indexPath) {
    this.indexPath = indexPath;
    /** @type {Map<string, import('./types').TrackMeta>} filePath -> TrackMeta */
    this.tracks = new Map();
    /** @type {string[]} Carpetas vigiladas */
    this.watchedFolders = [];
  }

  // ── Persistence ──────────────────────────────────────────────

  /**
   * Carga el índice desde disco. Si el archivo no existe o es inválido,
   * inicia con un índice vacío.
   */
  load() {
    try {
      if (fs.existsSync(this.indexPath)) {
        const raw = fs.readFileSync(this.indexPath, 'utf-8');
        const data = JSON.parse(raw);

        this.watchedFolders = Array.isArray(data.watchedFolders)
          ? data.watchedFolders
          : [];

        this.tracks = new Map();
        if (data.tracks && typeof data.tracks === 'object') {
          for (const [filePath, meta] of Object.entries(data.tracks)) {
            this.tracks.set(filePath, meta);
          }
        }
      }
    } catch (_err) {
      // Archivo corrupto o inexistente – empezar limpio
      this.tracks = new Map();
      this.watchedFolders = [];
    }
  }

  /**
   * Persiste el índice a disco de forma síncrona.
   * Crea el directorio padre si no existe.
   */
  save() {
    const dir = path.dirname(this.indexPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const data = {
      watchedFolders: this.watchedFolders,
      tracks: Object.fromEntries(this.tracks),
    };

    fs.writeFileSync(this.indexPath, JSON.stringify(data, null, 2), 'utf-8');
  }

  // ── Scanning ─────────────────────────────────────────────────

  /**
   * Escanea una carpeta recursivamente buscando archivos de audio.
   * Archivos ya indexados cuyo mtime no cambió se reutilizan del cache.
   *
   * @param {string} folderPath - Ruta absoluta de la carpeta a escanear
   * @returns {Promise<object[]>} Tracks encontrados
   */
  async scanFolder(folderPath) {
    // Validar que la ruta es segura
    const resolved = path.resolve(folderPath);

    const tracks = [];

    const walk = async (dir) => {
      let entries;
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch (_err) {
        // Directorio inaccesible – saltar
        return;
      }

      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);

        if (entry.isDirectory()) {
          await walk(fullPath);
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (!AUDIO_EXTENSIONS.has(ext)) continue;

          // Cache por mtime: si ya existe y no cambió, reutilizar
          const existing = this.tracks.get(fullPath);
          let stat;
          try {
            stat = await fs.promises.stat(fullPath);
          } catch (_err) {
            continue; // archivo inaccesible
          }

          if (existing && existing.mtime === stat.mtimeMs) {
            tracks.push(existing);
            continue;
          }

          // Crear nueva entrada de metadatos
          const meta = {
            filePath: fullPath,
            fileName: entry.name,
            title: path.basename(entry.name, ext),
            artist: 'Unknown',
            album: '',
            duration: 0,
            bpm: null,
            key: null,
            fileSize: stat.size,
            format: ext.slice(1), // sin el punto
            addedAt: Date.now(),
            source: 'local',
            sourceUrl: null,
            mtime: stat.mtimeMs,
          };

          this.tracks.set(fullPath, meta);
          tracks.push(meta);
        }
      }
    };

    await walk(resolved);

    // Agregar carpeta a la lista de vigiladas (sin duplicados)
    if (!this.watchedFolders.includes(resolved)) {
      this.watchedFolders.push(resolved);
    }

    this.save();
    return tracks;
  }

  // ── Search ───────────────────────────────────────────────────

  /**
   * Busca tracks por query en título, artista y fileName (case-insensitive).
   * Si el query está vacío retorna todos los tracks.
   *
   * @param {string} query
   * @returns {object[]}
   */
  search(query) {
    const q = (query || '').toLowerCase().trim();
    if (!q) return this.getAllTracks();

    const results = [];
    for (const track of this.tracks.values()) {
      if (
        track.title.toLowerCase().includes(q) ||
        track.artist.toLowerCase().includes(q) ||
        track.fileName.toLowerCase().includes(q)
      ) {
        results.push(track);
      }
    }
    return results;
  }

  // ── Sorting ──────────────────────────────────────────────────

  /**
   * Retorna todos los tracks ordenados por el campo indicado.
   *
   * @param {string}  [sortField='title'] - Campo por el que ordenar
   * @param {boolean} [sortAsc=true]      - true = ascendente, false = descendente
   * @returns {object[]}
   */
  getAllTracks(sortField = 'title', sortAsc = true) {
    const all = Array.from(this.tracks.values());

    all.sort((a, b) => {
      let valA = a[sortField];
      let valB = b[sortField];

      // Manejar nulls – empujar al final
      if (valA == null && valB == null) return 0;
      if (valA == null) return 1;
      if (valB == null) return -1;

      // Comparación numérica vs string
      if (typeof valA === 'number' && typeof valB === 'number') {
        return sortAsc ? valA - valB : valB - valA;
      }

      // Comparación string case-insensitive
      const strA = String(valA).toLowerCase();
      const strB = String(valB).toLowerCase();
      const cmp = strA.localeCompare(strB);
      return sortAsc ? cmp : -cmp;
    });

    return all;
  }

  // ── Index maintenance ────────────────────────────────────────

  /**
   * Agrega un track individual al índice.
   * Si el filePath ya existe, se actualiza la entrada.
   *
   * @param {string} filePath - Ruta absoluta al archivo
   * @param {object} metadata - Metadatos parciales a mezclar con los defaults
   */
  addTrack(filePath, metadata = {}) {
    const resolved = path.resolve(filePath);
    const ext = path.extname(resolved).toLowerCase();

    const existing = this.tracks.get(resolved);

    const meta = {
      filePath: resolved,
      fileName: path.basename(resolved),
      title: path.basename(resolved, ext),
      artist: 'Unknown',
      album: '',
      duration: 0,
      bpm: null,
      key: null,
      fileSize: 0,
      format: ext.slice(1),
      addedAt: Date.now(),
      source: 'local',
      sourceUrl: null,
      mtime: 0,
      // Preservar campos existentes, luego aplicar los nuevos
      ...existing,
      ...metadata,
      // Estos siempre se fijan al valor resuelto
      filePath: resolved,
      fileName: path.basename(resolved),
    };

    // Intentar obtener stat para fileSize y mtime
    try {
      const stat = fs.statSync(resolved);
      meta.fileSize = stat.size;
      meta.mtime = stat.mtimeMs;
    } catch (_err) {
      // Archivo puede no existir aún (pre-descarga)
    }

    this.tracks.set(resolved, meta);
    this.save();
  }

  /**
   * Elimina del índice los tracks cuyo archivo ya no existe en disco.
   * @returns {number} Cantidad de entradas eliminadas
   */
  pruneOrphans() {
    let removed = 0;
    for (const [filePath] of this.tracks) {
      if (!fs.existsSync(filePath)) {
        this.tracks.delete(filePath);
        removed++;
      }
    }
    if (removed > 0) {
      this.save();
    }
    return removed;
  }

  /**
   * Remove a track from the index and optionally delete the file from disk.
   * Also removes associated stems if the track is a source track.
   * @param {string} filePath
   * @param {boolean} deleteFile - Also delete the file from disk
   * @returns {{ removed: number, freedBytes: number }}
   */
  removeTrack(filePath, deleteFile = true) {
    const resolved = path.resolve(filePath);
    let removed = 0;
    let freedBytes = 0;

    // Get track info before removing
    const track = this.tracks.get(resolved);
    const trackTitle = track?.title || path.basename(resolved, path.extname(resolved));

    // Remove the track itself
    if (this.tracks.has(resolved)) {
      if (deleteFile && fs.existsSync(resolved)) {
        try {
          const stat = fs.statSync(resolved);
          freedBytes += stat.size;
          fs.unlinkSync(resolved);
        } catch (_e) {}
      }
      this.tracks.delete(resolved);
      removed++;
    }

    // Remove associated stems (tracks whose title starts with this track's title and source='stem')
    const stemsToRemove = [];
    for (const [fp, t] of this.tracks) {
      if (t.source === 'stem' && t.title && t.title.startsWith(trackTitle + ' [')) {
        stemsToRemove.push(fp);
      }
    }
    for (const fp of stemsToRemove) {
      if (deleteFile && fs.existsSync(fp)) {
        try {
          const stat = fs.statSync(fp);
          freedBytes += stat.size;
          fs.unlinkSync(fp);
        } catch (_e) {}
      }
      this.tracks.delete(fp);
      removed++;
    }

    // Also try to remove the stem cache directory
    if (stemsToRemove.length > 0) {
      const stemDir = path.dirname(stemsToRemove[0]);
      try {
        // Remove _input.wav too
        const inputWav = path.join(stemDir, '_input.wav');
        if (fs.existsSync(inputWav)) fs.unlinkSync(inputWav);
        // Try to remove the directory if empty
        const remaining = fs.readdirSync(stemDir);
        if (remaining.length === 0) fs.rmdirSync(stemDir);
      } catch (_e) {}
    }

    if (removed > 0) this.save();
    return { removed, freedBytes };
  }

  // ── Security ─────────────────────────────────────────────────

  /**
   * Valida que una ruta resuelta esté dentro de alguno de los directorios
   * permitidos (carpetas vigiladas). Previene path traversal.
   *
   * @param {string} filePath - Ruta a validar
   * @param {string[]} [allowedDirs] - Directorios permitidos (default: watchedFolders)
   * @returns {boolean} true si la ruta es válida
   */
  isPathAllowed(filePath, allowedDirs) {
    const resolved = path.resolve(filePath);
    const dirs = allowedDirs || this.watchedFolders;

    if (!dirs || dirs.length === 0) return false;

    return dirs.some((dir) => {
      const resolvedDir = path.resolve(dir);
      // La ruta resuelta debe empezar con el directorio permitido + separador
      // o ser exactamente el directorio permitido
      return (
        resolved === resolvedDir ||
        resolved.startsWith(resolvedDir + path.sep)
      );
    });
  }
}

module.exports = { LibraryIndex, AUDIO_EXTENSIONS };

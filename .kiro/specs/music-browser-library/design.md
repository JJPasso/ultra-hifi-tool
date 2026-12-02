# Design Document: Music Browser & Library

## Overview

El Music Browser & Library es un panel integrado en DJ Mixer Pro que permite a los DJs buscar, descargar y gestionar pistas de audio desde múltiples fuentes: archivos locales, YouTube, SoundCloud y Spotify. El panel se ubica en la parte inferior de la interfaz principal y ofrece pestañas para cada fuente, una biblioteca local indexada con metadatos (título, artista, BPM, key, duración), y la capacidad de cargar pistas directamente a cualquiera de los dos decks mediante clic o drag & drop.

La arquitectura sigue el patrón existente de Electron: el proceso main maneja operaciones de filesystem, descargas y ejecución de herramientas externas (yt-dlp), mientras que el renderer gestiona la UI del browser y se comunica vía IPC. Las descargas de YouTube y SoundCloud se realizan mediante yt-dlp como proceso hijo, Spotify se limita a búsqueda de catálogo y previews de 30 segundos (sin descarga completa por restricciones de la API), y los archivos locales se indexan en un cache JSON persistente.

**Nota legal**: La descarga de contenido con copyright debe realizarse respetando las leyes locales y los términos de servicio de cada plataforma. Esta funcionalidad se proporciona para uso con contenido propio o con licencia adecuada.

## Architecture

```mermaid
graph TD
    subgraph Renderer["Renderer Process"]
        BP[BrowserPanel UI]
        LT[LocalTab]
        YT[YouTubeTab]
        SCT[SoundCloudTab]
        SPT[SpotifyTab]
        DQ[DownloadQueue UI]
        BP --> LT
        BP --> YT
        BP --> SCT
        BP --> SPT
        BP --> DQ
    end

    subgraph Main["Main Process"]
        LS[LibraryScanner]
        LI[LibraryIndex - JSON Cache]
        DM[DownloadManager]
        YTD[yt-dlp wrapper]
        SPA[SpotifyAPI Client]
        IPC[IPC Handlers]
    end

    LT -->|ipc: library:scan| IPC
    LT -->|ipc: library:search| IPC
    YT -->|ipc: search:youtube| IPC
    SCT -->|ipc: search:soundcloud| IPC
    SPT -->|ipc: search:spotify| IPC
    DQ -->|ipc: download:start| IPC
    DQ -->|ipc: download:cancel| IPC

    IPC --> LS
    IPC --> DM
    IPC --> SPA
    LS --> LI
    DM --> YTD
    DM -->|progress events| IPC
    IPC -->|ipc: download:progress| DQ

    BP -->|load to deck| APP[app.js - Deck Load]
```

## Sequence Diagrams

### Búsqueda y descarga desde YouTube

```mermaid
sequenceDiagram
    participant U as Usuario
    participant R as Renderer (BrowserPanel)
    participant M as Main Process
    participant YT as yt-dlp

    U->>R: Escribe query en tab YouTube
    R->>M: ipc: search:youtube(query)
    M->>YT: yt-dlp --dump-json "ytsearch10:query"
    YT-->>M: JSON con resultados
    M-->>R: Array de SearchResult
    R->>U: Muestra lista de resultados

    U->>R: Click "Descargar" en resultado
    R->>M: ipc: download:start({url, source: 'youtube'})
    M->>YT: yt-dlp -x --audio-format mp3 url
    
    loop Progreso
        YT-->>M: stderr con % progreso
        M-->>R: ipc: download:progress({id, percent})
        R->>U: Actualiza barra de progreso
    end

    YT-->>M: Descarga completa
    M->>M: Indexar archivo en LibraryIndex
    M-->>R: ipc: download:complete({id, track})
    R->>U: Track aparece en biblioteca local
```

### Carga de pista desde biblioteca al deck

```mermaid
sequenceDiagram
    participant U as Usuario
    participant R as Renderer (BrowserPanel)
    participant A as app.js
    participant M as Main Process
    participant D as Deck

    U->>R: Click "Load to A" o drag to deck
    R->>A: loadTrackFromBrowser(deckId, filePath)
    A->>M: ipc: file:readAudio(filePath)
    M-->>A: {data: Buffer, name: string}
    A->>D: deck.loadFromBuffer(data, name)
    D-->>A: {trackName, bpm, duration, key}
    A->>R: Actualiza UI del deck
```

### Escaneo de carpeta local

```mermaid
sequenceDiagram
    participant U as Usuario
    participant R as Renderer (LocalTab)
    participant M as Main Process
    participant FS as FileSystem
    participant LI as LibraryIndex

    U->>R: Click "Agregar carpeta"
    R->>M: ipc: library:addFolder(folderPath)
    M->>FS: Escanear recursivamente
    
    loop Por cada archivo de audio
        FS-->>M: filePath
        M->>M: Extraer metadatos (título, artista, duración)
        M->>LI: Agregar entrada al índice
    end

    M->>LI: Persistir índice a disco
    M-->>R: ipc: library:scanComplete(tracks[])
    R->>U: Muestra tracks en lista
```

## Components and Interfaces

### Component 1: BrowserPanel (Renderer)

**Purpose**: Panel principal de UI que contiene las pestañas y gestiona la navegación entre fuentes.

```javascript
// src/ui/BrowserPanel.js
class BrowserPanel {
  constructor(containerEl) {
    this.container = containerEl;
    this.activeTab = 'local';       // 'local' | 'youtube' | 'soundcloud' | 'spotify'
    this.tabs = {};                  // { tabName: TabInstance }
    this.onLoadToDeck = null;        // callback(deckId, filePath)
    this.isCollapsed = false;
  }

  // Inicializa el panel y crea las pestañas
  init() { /* ... */ }

  // Cambia la pestaña activa
  switchTab(tabName) { /* ... */ }

  // Colapsa/expande el panel
  toggleCollapse() { /* ... */ }

  // Registra callback para cargar pista al deck
  setLoadHandler(callback) { /* ... */ }
}
```

**Responsibilities**:
- Renderizar la barra de pestañas (Local, YouTube, SoundCloud, Spotify)
- Gestionar el estado activo de cada pestaña
- Proporcionar mecanismo de colapso/expansión del panel
- Delegar eventos de "cargar al deck" al app.js principal

### Component 2: LocalTab (Renderer)

**Purpose**: Pestaña para navegar y buscar en la biblioteca local de archivos de audio.

```javascript
// src/ui/tabs/LocalTab.js
class LocalTab {
  constructor(containerEl) {
    this.container = containerEl;
    this.tracks = [];                // TrackInfo[]
    this.filteredTracks = [];
    this.sortField = 'title';        // 'title' | 'artist' | 'bpm' | 'key' | 'duration'
    this.sortAsc = true;
    this.searchQuery = '';
    this.watchedFolders = [];        // string[]
  }

  // Renderiza la lista de tracks con metadatos
  render() { /* ... */ }

  // Filtra tracks por query de búsqueda
  search(query) { /* ... */ }

  // Ordena tracks por campo
  sort(field) { /* ... */ }

  // Solicita agregar una carpeta al escaneo
  async addFolder() { /* ... */ }

  // Solicita re-escaneo de carpetas
  async rescan() { /* ... */ }
}
```

**Responsibilities**:
- Mostrar lista de tracks con columnas: título, artista, BPM, key, duración
- Filtrado en tiempo real por texto
- Ordenamiento por cualquier columna
- Gestión de carpetas vigiladas
- Drag & drop de tracks hacia los decks

### Component 3: SearchTab (Renderer - Base para YouTube/SoundCloud/Spotify)

**Purpose**: Clase base para las pestañas de búsqueda en servicios externos.

```javascript
// src/ui/tabs/SearchTab.js
class SearchTab {
  constructor(containerEl, source) {
    this.container = containerEl;
    this.source = source;            // 'youtube' | 'soundcloud' | 'spotify'
    this.results = [];               // SearchResult[]
    this.isSearching = false;
    this.searchQuery = '';
  }

  // Ejecuta búsqueda en el servicio
  async search(query) { /* ... */ }

  // Renderiza resultados
  renderResults() { /* ... */ }

  // Inicia descarga de un resultado
  async download(result) { /* ... */ }
}
```

### Component 4: DownloadManager (Main Process)

**Purpose**: Gestiona la cola de descargas, ejecuta yt-dlp y reporta progreso.

```javascript
// src/main/DownloadManager.js
class DownloadManager {
  constructor(libraryPath, indexer) {
    this.libraryPath = libraryPath;  // Ruta a carpeta de biblioteca
    this.indexer = indexer;           // LibraryIndex instance
    this.queue = [];                  // DownloadTask[]
    this.activeDownloads = new Map(); // id -> ChildProcess
    this.maxConcurrent = 2;
    this.onProgress = null;          // callback(id, percent, status)
    this.onComplete = null;          // callback(id, trackInfo)
    this.onError = null;             // callback(id, error)
  }

  // Agrega descarga a la cola
  enqueue(url, source, metadata) { /* ... */ }

  // Cancela una descarga activa o en cola
  cancel(downloadId) { /* ... */ }

  // Procesa la cola
  _processQueue() { /* ... */ }

  // Ejecuta yt-dlp para YouTube/SoundCloud
  async _downloadWithYtdlp(task) { /* ... */ }

  // Busca en YouTube via yt-dlp
  async searchYouTube(query) { /* ... */ }

  // Busca en SoundCloud via yt-dlp
  async searchSoundCloud(query) { /* ... */ }
}
```

**Responsibilities**:
- Gestionar cola de descargas con límite de concurrencia
- Ejecutar yt-dlp como proceso hijo para descargas
- Parsear progreso de yt-dlp desde stderr
- Reportar progreso al renderer vía IPC
- Indexar archivos descargados automáticamente

### Component 5: LibraryIndex (Main Process)

**Purpose**: Índice persistente de la biblioteca local con metadatos de cada track.

```javascript
// src/main/LibraryIndex.js
class LibraryIndex {
  constructor(indexPath) {
    this.indexPath = indexPath;       // Ruta al archivo JSON del índice
    this.tracks = new Map();         // filePath -> TrackMeta
    this.watchedFolders = [];        // string[]
  }

  // Carga el índice desde disco
  load() { /* ... */ }

  // Persiste el índice a disco
  save() { /* ... */ }

  // Escanea una carpeta y agrega tracks al índice
  async scanFolder(folderPath) { /* ... */ }

  // Busca tracks por query (título, artista)
  search(query) { /* ... */ }

  // Obtiene todos los tracks ordenados
  getAllTracks(sortField, sortAsc) { /* ... */ }

  // Agrega un track individual al índice
  addTrack(filePath, metadata) { /* ... */ }

  // Elimina tracks cuyo archivo ya no existe
  pruneOrphans() { /* ... */ }
}
```

**Responsibilities**:
- Persistir índice de tracks en archivo JSON
- Escanear carpetas recursivamente buscando archivos de audio
- Extraer metadatos básicos (nombre, tamaño, fecha)
- Búsqueda rápida por texto en campos indexados
- Limpieza de entradas huérfanas

### Component 6: SpotifyClient (Main Process)

**Purpose**: Cliente para la API de Spotify (búsqueda de catálogo y previews).

```javascript
// src/main/SpotifyClient.js
class SpotifyClient {
  constructor(clientId, clientSecret) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.accessToken = null;
    this.tokenExpiry = 0;
  }

  // Autentica con Client Credentials Flow
  async authenticate() { /* ... */ }

  // Busca tracks en el catálogo de Spotify
  async searchTracks(query, limit = 20) { /* ... */ }

  // Obtiene URL de preview de 30s (si disponible)
  getPreviewUrl(track) { /* ... */ }
}
```

**Responsibilities**:
- Autenticación OAuth2 con Client Credentials Flow
- Búsqueda en catálogo de Spotify
- Obtención de previews de 30 segundos
- Manejo de rate limiting y renovación de tokens

## Data Models

### TrackMeta

```javascript
/**
 * Metadatos de un track en la biblioteca local.
 * @typedef {Object} TrackMeta
 */
const TrackMeta = {
  filePath: '',        // string - Ruta absoluta al archivo
  fileName: '',        // string - Nombre del archivo
  title: '',           // string - Título del track (de metadatos o nombre)
  artist: '',          // string - Artista
  album: '',           // string - Álbum
  duration: 0,         // number - Duración en segundos
  bpm: null,           // number | null - BPM detectado
  key: null,           // string | null - Key musical detectada
  fileSize: 0,         // number - Tamaño en bytes
  format: '',          // string - 'mp3' | 'wav' | 'flac' | 'ogg' | 'aac' | 'm4a'
  addedAt: 0,          // number - Timestamp de cuando se agregó
  source: 'local',     // string - 'local' | 'youtube' | 'soundcloud'
  sourceUrl: null,     // string | null - URL original si fue descargado
};
```

**Validation Rules**:
- `filePath` debe ser una ruta absoluta válida y el archivo debe existir
- `format` debe ser uno de: mp3, wav, flac, ogg, aac, m4a
- `duration` debe ser >= 0
- `source` debe ser uno de: local, youtube, soundcloud

### SearchResult

```javascript
/**
 * Resultado de búsqueda de un servicio externo.
 * @typedef {Object} SearchResult
 */
const SearchResult = {
  id: '',              // string - ID único del resultado
  title: '',           // string - Título del track/video
  artist: '',          // string - Artista/canal
  duration: 0,         // number - Duración en segundos
  thumbnail: '',       // string - URL de thumbnail
  url: '',             // string - URL del recurso
  source: '',          // string - 'youtube' | 'soundcloud' | 'spotify'
  previewUrl: null,    // string | null - URL de preview (Spotify)
  isDownloadable: true // boolean - Si se puede descargar
};
```

**Validation Rules**:
- `id` y `url` no pueden estar vacíos
- `source` debe ser uno de: youtube, soundcloud, spotify
- `isDownloadable` es false para resultados de Spotify (solo preview)

### DownloadTask

```javascript
/**
 * Tarea de descarga en la cola.
 * @typedef {Object} DownloadTask
 */
const DownloadTask = {
  id: '',              // string - UUID único
  url: '',             // string - URL a descargar
  source: '',          // string - 'youtube' | 'soundcloud'
  title: '',           // string - Título para mostrar
  status: 'queued',    // string - 'queued' | 'downloading' | 'converting' | 'complete' | 'error' | 'cancelled'
  progress: 0,         // number - 0-100 porcentaje
  outputPath: null,    // string | null - Ruta del archivo descargado
  error: null,         // string | null - Mensaje de error
  createdAt: 0,        // number - Timestamp de creación
};
```

**Validation Rules**:
- `source` solo puede ser 'youtube' o 'soundcloud' (Spotify no permite descarga)
- `progress` debe estar entre 0 y 100
- `status` sigue la máquina de estados: queued → downloading → converting → complete/error


## Algorithmic Pseudocode

### Algoritmo de Descarga con yt-dlp

```javascript
/**
 * ALGORITHM downloadWithYtdlp
 * INPUT: task (DownloadTask)
 * OUTPUT: filePath (string) - ruta del archivo descargado
 * 
 * PRECONDITIONS:
 *   - task.url es una URL válida de YouTube o SoundCloud
 *   - task.source es 'youtube' o 'soundcloud'
 *   - yt-dlp está instalado y accesible en PATH
 *   - libraryPath existe y tiene permisos de escritura
 * 
 * POSTCONDITIONS:
 *   - El archivo de audio existe en libraryPath
 *   - El formato de salida es mp3 (320kbps) o el mejor disponible
 *   - onProgress fue llamado con valores 0-100 durante la descarga
 *   - El track fue indexado en LibraryIndex
 */
async function downloadWithYtdlp(task) {
  const outputTemplate = path.join(this.libraryPath, '%(title)s.%(ext)s');
  
  const args = [
    '-x',                          // Extraer solo audio
    '--audio-format', 'mp3',       // Convertir a mp3
    '--audio-quality', '0',        // Mejor calidad
    '--no-playlist',               // No descargar playlists
    '--output', outputTemplate,    // Template de nombre
    '--newline',                   // Progreso en líneas separadas
    task.url
  ];

  const process = spawn('yt-dlp', args);
  
  // LOOP INVARIANT: progress es monotónicamente creciente de 0 a 100
  process.stderr.on('data', (data) => {
    const line = data.toString();
    const match = line.match(/(\d+\.?\d*)%/);
    if (match) {
      const percent = parseFloat(match[1]);
      // ASSERT: percent >= task.progress (monotónicamente creciente)
      task.progress = percent;
      task.status = percent < 100 ? 'downloading' : 'converting';
      this.onProgress?.(task.id, percent, task.status);
    }
  });

  return new Promise((resolve, reject) => {
    process.on('close', (code) => {
      if (code === 0) {
        // POSTCONDITION: archivo existe en outputPath
        const outputPath = findOutputFile(this.libraryPath, task.title);
        task.outputPath = outputPath;
        task.status = 'complete';
        task.progress = 100;
        this.indexer.addTrack(outputPath, { source: task.source, sourceUrl: task.url });
        this.onComplete?.(task.id, { filePath: outputPath });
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
```

### Algoritmo de Búsqueda en YouTube

```javascript
/**
 * ALGORITHM searchYouTube
 * INPUT: query (string) - texto de búsqueda
 * OUTPUT: results (SearchResult[]) - hasta 10 resultados
 * 
 * PRECONDITIONS:
 *   - query es un string no vacío
 *   - yt-dlp está instalado y accesible
 * 
 * POSTCONDITIONS:
 *   - results.length <= 10
 *   - Cada resultado tiene id, title, artist, duration, url válidos
 *   - Cada resultado tiene source === 'youtube'
 *   - Cada resultado tiene isDownloadable === true
 */
async function searchYouTube(query) {
  const args = [
    '--dump-json',                 // Solo metadata, no descargar
    '--flat-playlist',             // No resolver cada video
    '--no-download',
    `ytsearch10:${query}`          // Buscar hasta 10 resultados
  ];

  const output = await execYtdlp(args);
  const lines = output.split('\n').filter(l => l.trim());
  
  // LOOP INVARIANT: results contiene solo SearchResult válidos
  const results = [];
  for (const line of lines) {
    const data = JSON.parse(line);
    // ASSERT: data tiene campos requeridos (id, title, duration, url)
    results.push({
      id: data.id,
      title: data.title,
      artist: data.uploader || data.channel || 'Unknown',
      duration: data.duration || 0,
      thumbnail: data.thumbnail || '',
      url: data.webpage_url || data.url,
      source: 'youtube',
      previewUrl: null,
      isDownloadable: true
    });
  }
  
  // POSTCONDITION: results.length <= 10
  return results;
}
```

### Algoritmo de Escaneo de Biblioteca Local

```javascript
/**
 * ALGORITHM scanFolder
 * INPUT: folderPath (string) - ruta de la carpeta a escanear
 * OUTPUT: tracks (TrackMeta[]) - tracks encontrados
 * 
 * PRECONDITIONS:
 *   - folderPath es una ruta válida a un directorio existente
 *   - El proceso tiene permisos de lectura en folderPath
 * 
 * POSTCONDITIONS:
 *   - Todos los archivos de audio en folderPath (recursivo) están indexados
 *   - Solo se indexan formatos soportados: mp3, wav, flac, ogg, aac, m4a
 *   - El índice está persistido en disco
 *   - Archivos ya indexados no se re-procesan (check por mtime)
 * 
 * LOOP INVARIANT:
 *   - tracks contiene solo TrackMeta válidos con filePath existente
 *   - No hay duplicados en tracks (por filePath)
 */
async function scanFolder(folderPath) {
  const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.flac', '.ogg', '.aac', '.m4a']);
  const tracks = [];

  async function walk(dir) {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      
      if (entry.isDirectory()) {
        await walk(fullPath);  // Recursión
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        
        if (!AUDIO_EXTENSIONS.has(ext)) continue;
        
        // Check si ya está indexado y no cambió
        const existing = this.tracks.get(fullPath);
        const stat = await fs.promises.stat(fullPath);
        
        if (existing && existing.mtime === stat.mtimeMs) {
          tracks.push(existing);
          continue;  // Skip re-procesamiento
        }
        
        // Extraer metadatos básicos
        const meta = {
          filePath: fullPath,
          fileName: entry.name,
          title: path.basename(entry.name, ext),
          artist: 'Unknown',
          album: '',
          duration: 0,       // Se calcula al cargar en deck
          bpm: null,          // Se calcula al cargar en deck
          key: null,          // Se calcula al cargar en deck
          fileSize: stat.size,
          format: ext.slice(1),
          addedAt: Date.now(),
          source: 'local',
          sourceUrl: null,
          mtime: stat.mtimeMs
        };
        
        this.tracks.set(fullPath, meta);
        tracks.push(meta);
      }
    }
  }

  await walk(folderPath);
  
  // Agregar carpeta a la lista de vigiladas
  if (!this.watchedFolders.includes(folderPath)) {
    this.watchedFolders.push(folderPath);
  }
  
  await this.save();
  
  // POSTCONDITION: todos los tracks tienen filePath válido
  return tracks;
}
```

### Algoritmo de Gestión de Cola de Descargas

```javascript
/**
 * ALGORITHM processQueue
 * INPUT: (implícito) this.queue, this.activeDownloads
 * OUTPUT: (side effect) inicia descargas pendientes
 * 
 * PRECONDITIONS:
 *   - this.maxConcurrent > 0
 * 
 * POSTCONDITIONS:
 *   - activeDownloads.size <= maxConcurrent
 *   - Todos los tasks 'queued' se procesan en orden FIFO
 * 
 * LOOP INVARIANT:
 *   - activeDownloads.size <= maxConcurrent en todo momento
 */
function processQueue() {
  while (
    this.activeDownloads.size < this.maxConcurrent &&
    this.queue.some(t => t.status === 'queued')
  ) {
    const task = this.queue.find(t => t.status === 'queued');
    if (!task) break;
    
    task.status = 'downloading';
    
    const downloadPromise = this._downloadWithYtdlp(task)
      .finally(() => {
        this.activeDownloads.delete(task.id);
        this._processQueue();  // Procesar siguiente en cola
      });
    
    this.activeDownloads.set(task.id, downloadPromise);
  }
}
```

## Key Functions with Formal Specifications

### Function: BrowserPanel.loadToDeck()

```javascript
/**
 * Carga un track de la biblioteca al deck especificado.
 */
function loadToDeck(deckId, filePath) {
  // Delega al handler registrado en app.js
  this.onLoadToDeck?.(deckId, filePath);
}
```

**Preconditions:**
- `deckId` es 'a' o 'b'
- `filePath` es una ruta absoluta a un archivo de audio existente
- El archivo tiene un formato soportado (mp3, wav, flac, ogg, aac, m4a)

**Postconditions:**
- El deck especificado inicia la carga del archivo
- La UI del deck se actualiza con la información del track
- El track previo en el deck (si existía) se detiene

### Function: DownloadManager.enqueue()

```javascript
/**
 * Agrega una descarga a la cola.
 * @returns {string} downloadId
 */
function enqueue(url, source, metadata) {
  const task = {
    id: crypto.randomUUID(),
    url,
    source,
    title: metadata.title || 'Unknown',
    status: 'queued',
    progress: 0,
    outputPath: null,
    error: null,
    createdAt: Date.now()
  };
  this.queue.push(task);
  this._processQueue();
  return task.id;
}
```

**Preconditions:**
- `url` es una URL válida de YouTube o SoundCloud
- `source` es 'youtube' o 'soundcloud'
- `metadata` contiene al menos `title`

**Postconditions:**
- Un nuevo DownloadTask se agrega a la cola con status 'queued'
- Se retorna un UUID único para el task
- `_processQueue()` se invoca para iniciar la descarga si hay capacidad

### Function: LibraryIndex.search()

```javascript
/**
 * Busca tracks por query en título y artista.
 * @returns {TrackMeta[]}
 */
function search(query) {
  const q = query.toLowerCase().trim();
  if (!q) return this.getAllTracks();
  
  const results = [];
  for (const [, track] of this.tracks) {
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
```

**Preconditions:**
- `query` es un string (puede estar vacío)

**Postconditions:**
- Si query está vacío, retorna todos los tracks
- Si query no está vacío, retorna solo tracks donde título, artista o fileName contienen el query (case-insensitive)
- El array retornado no contiene duplicados
- No modifica el índice

**Loop Invariants:**
- `results` contiene solo tracks que coinciden con el query

### Function: SpotifyClient.searchTracks()

```javascript
/**
 * Busca tracks en el catálogo de Spotify.
 * @returns {SearchResult[]}
 */
async function searchTracks(query, limit = 20) {
  await this._ensureAuthenticated();
  
  const response = await fetch(
    `https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}&type=track&limit=${limit}`,
    { headers: { 'Authorization': `Bearer ${this.accessToken}` } }
  );
  
  const data = await response.json();
  
  return data.tracks.items.map(track => ({
    id: track.id,
    title: track.name,
    artist: track.artists.map(a => a.name).join(', '),
    duration: Math.round(track.duration_ms / 1000),
    thumbnail: track.album.images[0]?.url || '',
    url: track.external_urls.spotify,
    source: 'spotify',
    previewUrl: track.preview_url,    // 30s preview o null
    isDownloadable: false             // Spotify no permite descarga
  }));
}
```

**Preconditions:**
- `query` es un string no vacío
- `limit` es un entero positivo <= 50
- Las credenciales de Spotify (clientId, clientSecret) son válidas

**Postconditions:**
- Retorna array de SearchResult con source === 'spotify'
- Cada resultado tiene isDownloadable === false
- previewUrl puede ser null si Spotify no ofrece preview para ese track
- results.length <= limit

## Example Usage

```javascript
// Ejemplo 1: Inicializar el browser panel en app.js
const browserPanel = new BrowserPanel(document.getElementById('browser-panel'));
browserPanel.init();
browserPanel.setLoadHandler((deckId, filePath) => {
  loadTrack(deckId, filePath);  // Usa la función existente de app.js
});

// Ejemplo 2: Buscar en YouTube desde el renderer
const results = await window.api.searchYouTube('deep house mix 2024');
// results = [{ id: 'abc123', title: 'Deep House Mix', artist: 'DJ Channel', ... }]

// Ejemplo 3: Descargar un track
const downloadId = await window.api.startDownload({
  url: 'https://youtube.com/watch?v=abc123',
  source: 'youtube',
  title: 'Deep House Mix'
});

// Escuchar progreso
window.api.onDownloadProgress((id, percent, status) => {
  console.log(`Download ${id}: ${percent}% (${status})`);
});

// Ejemplo 4: Escanear carpeta local
await window.api.addLibraryFolder('/home/user/Music/DJ Sets');
const tracks = await window.api.getLibraryTracks();
// tracks = [{ filePath: '/home/user/Music/DJ Sets/track1.mp3', title: 'Track 1', ... }]

// Ejemplo 5: Buscar en biblioteca local
const filtered = await window.api.searchLibrary('house');
// filtered = tracks que contienen 'house' en título o artista

// Ejemplo 6: Cargar track de biblioteca al deck A
browserPanel.loadToDeck('a', '/home/user/Music/DJ Sets/track1.mp3');

// Ejemplo 7: Buscar en Spotify (solo preview)
const spotifyResults = await window.api.searchSpotify('daft punk');
// spotifyResults = [{ ..., previewUrl: 'https://p.scdn.co/...', isDownloadable: false }]
```

## Correctness Properties

Las siguientes propiedades deben mantenerse en todo momento:

1. **Integridad de la cola de descargas**: En todo momento, `activeDownloads.size <= maxConcurrent`. Nunca se ejecutan más descargas simultáneas que el límite configurado.

2. **Progreso monotónico**: Para cualquier DownloadTask, el valor de `progress` solo puede incrementar (0 → 100). Nunca decrece durante una descarga activa.

3. **Máquina de estados de descarga**: El status de un DownloadTask sigue estrictamente: `queued → downloading → converting → complete` o `queued → downloading → error` o `queued → cancelled`. No hay transiciones inválidas.

4. **Unicidad del índice**: Para cualquier `filePath`, existe como máximo una entrada en LibraryIndex. No hay duplicados.

5. **Consistencia de formatos**: Solo se indexan archivos con extensiones en el conjunto {mp3, wav, flac, ogg, aac, m4a}. Ningún otro formato aparece en el índice.

6. **Integridad de búsqueda**: Para cualquier query `q` y resultado `r` de `LibraryIndex.search(q)`, se cumple que `r.title.includes(q) || r.artist.includes(q) || r.fileName.includes(q)` (case-insensitive).

7. **Spotify no-download**: Para cualquier SearchResult con `source === 'spotify'`, `isDownloadable === false`. Nunca se intenta descargar un track de Spotify.

8. **Persistencia del índice**: Después de cualquier operación de escritura (scanFolder, addTrack, pruneOrphans), el índice se persiste a disco. Un reinicio de la app recupera el estado completo.

9. **Carga al deck válida**: Solo se puede cargar al deck un archivo que existe en disco y tiene un formato soportado. Intentar cargar un archivo inexistente o con formato no soportado resulta en un error manejado.

10. **Aislamiento de procesos**: Las descargas (yt-dlp) se ejecutan como procesos hijos aislados. Un crash de yt-dlp no afecta al proceso principal de Electron.

## Error Handling

### Error Scenario 1: yt-dlp no instalado

**Condition**: El usuario intenta buscar o descargar pero yt-dlp no está en PATH
**Response**: Mostrar mensaje informativo con instrucciones de instalación. Deshabilitar pestañas YouTube/SoundCloud.
**Recovery**: Al detectar yt-dlp disponible (check periódico o manual), rehabilitar las pestañas.

### Error Scenario 2: Descarga fallida

**Condition**: yt-dlp retorna código de error (video no disponible, red caída, etc.)
**Response**: Marcar task como 'error' con mensaje descriptivo. Mostrar error en la UI de descargas.
**Recovery**: Permitir reintentar la descarga. Continuar procesando la cola con los demás tasks.

### Error Scenario 3: Carpeta local inaccesible

**Condition**: Una carpeta vigilada fue eliminada o los permisos cambiaron
**Response**: Marcar la carpeta como inaccesible en el índice. Mostrar warning en la UI.
**Recovery**: Ejecutar `pruneOrphans()` para limpiar entradas huérfanas. Permitir re-agregar la carpeta.

### Error Scenario 4: Credenciales de Spotify inválidas

**Condition**: clientId/clientSecret incorrectos o expirados
**Response**: Mostrar error de autenticación en la pestaña de Spotify. No crashear la app.
**Recovery**: Permitir al usuario configurar nuevas credenciales desde settings.

### Error Scenario 5: Disco lleno durante descarga

**Condition**: No hay espacio suficiente para completar la descarga
**Response**: yt-dlp falla, se captura el error. Limpiar archivo parcial. Marcar task como error.
**Recovery**: Notificar al usuario sobre espacio insuficiente. Pausar cola de descargas.

### Error Scenario 6: Archivo de audio corrupto en biblioteca

**Condition**: Un archivo indexado no se puede decodificar al cargarlo en el deck
**Response**: El deck muestra "Error al cargar". El archivo permanece en el índice pero se marca como problemático.
**Recovery**: Permitir al usuario eliminar la entrada del índice o re-descargar.

## Testing Strategy

### Unit Testing Approach

- **LibraryIndex**: Testear operaciones CRUD del índice, búsqueda, ordenamiento, persistencia y pruneOrphans
- **DownloadManager**: Testear gestión de cola, límite de concurrencia, cancelación, y parsing de progreso de yt-dlp
- **SpotifyClient**: Testear autenticación, búsqueda, manejo de errores de API
- **SearchTab**: Testear renderizado de resultados, estados de búsqueda
- **BrowserPanel**: Testear navegación de pestañas, colapso/expansión

### Property-Based Testing Approach

**Property Test Library**: fast-check

- **Propiedad de búsqueda**: Para cualquier conjunto de tracks y query, todos los resultados de search() contienen el query en algún campo
- **Propiedad de cola**: Para cualquier secuencia de enqueue/cancel, activeDownloads.size nunca excede maxConcurrent
- **Propiedad de índice**: Para cualquier secuencia de addTrack/pruneOrphans, no hay duplicados por filePath
- **Propiedad de formato**: Para cualquier archivo escaneado e indexado, su formato está en el conjunto de formatos soportados

### Integration Testing Approach

- Testear flujo completo: búsqueda → descarga → indexación → carga al deck
- Testear IPC entre main y renderer para todas las operaciones
- Testear drag & drop desde browser panel a los decks
- Testear persistencia del índice entre reinicios de la app

## Performance Considerations

- **Escaneo de carpetas**: Usar escaneo asíncrono con `fs.promises` para no bloquear el proceso main. Para carpetas grandes (>10,000 archivos), emitir progreso incremental.
- **Índice en memoria**: Mantener el índice completo en memoria (Map) para búsquedas instantáneas. Persistir a disco solo en operaciones de escritura.
- **Búsqueda debounced**: En la UI, aplicar debounce de 300ms a las búsquedas para evitar llamadas excesivas.
- **Thumbnails**: Cachear thumbnails de resultados de búsqueda. Usar lazy loading para imágenes fuera del viewport.
- **Descargas concurrentes**: Limitar a 2 descargas simultáneas para no saturar la red ni el CPU (conversión de audio).
- **Virtual scrolling**: Para bibliotecas grandes, implementar virtual scrolling en la lista de tracks para mantener el DOM ligero.

## Security Considerations

- **Content Security Policy**: Actualizar el CSP en index.html para permitir conexiones a las APIs de Spotify y carga de thumbnails externos (`img-src`).
- **Sanitización de input**: Sanitizar queries de búsqueda antes de pasarlos a yt-dlp para prevenir inyección de comandos.
- **Credenciales de Spotify**: Almacenar clientId/clientSecret de forma segura (electron-store o similar), nunca en código fuente.
- **Validación de rutas**: Validar que las rutas de archivos no escapen del directorio de biblioteca (path traversal).
- **yt-dlp como proceso hijo**: Ejecutar con permisos mínimos. No pasar input del usuario directamente como argumentos sin sanitizar.
- **Nota legal**: Incluir disclaimer sobre uso responsable y respeto a derechos de autor.

## Dependencies

| Dependencia | Propósito | Tipo |
|---|---|---|
| yt-dlp | Búsqueda y descarga de YouTube/SoundCloud | Binario externo (debe estar en PATH) |
| node:child_process | Ejecutar yt-dlp como proceso hijo | Built-in Node.js |
| node:fs/promises | Operaciones de filesystem asíncronas | Built-in Node.js |
| node:path | Manipulación de rutas | Built-in Node.js |
| node:crypto | Generación de UUIDs | Built-in Node.js |
| electron (dialog) | Diálogo de selección de carpetas | Ya incluido |
| Spotify Web API | Búsqueda de catálogo y previews | API REST externa |

**No se requieren dependencias npm adicionales** para la funcionalidad core. El proyecto ya tiene Electron como dependencia. yt-dlp es un binario externo que el usuario debe instalar por separado.

Opcionalmente, se podría considerar:
- `music-metadata` (npm) para extraer metadatos ID3 de archivos de audio locales
- `electron-store` (npm) para persistir configuración de forma segura

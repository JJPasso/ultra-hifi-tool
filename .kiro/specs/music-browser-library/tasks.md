# Tasks: Music Browser & Library

## Task 1: Infraestructura Base y IPC
> Requirement: 1, 7, 8

- [x] 1.1 Crear estructura de carpetas: `src/main/` para módulos del proceso main, `src/ui/tabs/` para componentes de pestañas
- [x] 1.2 Actualizar `preload.js` con todos los canales IPC necesarios (library:*, search:*, download:*, ytdlp:check)
- [x] 1.3 Crear `src/main/ipcHandlers.js` con los handlers IPC registrados en main.js para todas las operaciones del browser
- [x] 1.4 Actualizar `main.js` para importar y registrar los IPC handlers del browser
- [x] 1.5 Actualizar Content Security Policy en `index.html` para permitir conexiones a API de Spotify y carga de thumbnails externos

## Task 2: LibraryIndex - Índice Persistente
> Requirement: 2

- [x] 2.1 Crear `src/main/LibraryIndex.js` con clase LibraryIndex: constructor, load(), save() para persistencia JSON
- [x] 2.2 Implementar `scanFolder(folderPath)` con escaneo recursivo de archivos de audio (mp3, wav, flac, ogg, aac, m4a) y cache por mtime
- [x] 2.3 Implementar `search(query)` con búsqueda case-insensitive en título, artista y fileName
- [x] 2.4 Implementar `getAllTracks(sortField, sortAsc)` con ordenamiento por campo
- [x] 2.5 Implementar `addTrack(filePath, metadata)` y `pruneOrphans()` para mantenimiento del índice
- [x] 2.6 Implementar validación de rutas para prevenir path traversal (ruta resuelta debe estar dentro de directorios permitidos)

## Task 3: DownloadManager - Descargas con yt-dlp
> Requirement: 3, 4, 8

- [x] 3.1 Crear `src/main/DownloadManager.js` con clase DownloadManager: constructor, cola de descargas, límite de concurrencia (max 2)
- [x] 3.2 Implementar `searchYouTube(query)` ejecutando yt-dlp con --dump-json y parseando resultados a SearchResult[]
- [x] 3.3 Implementar `searchSoundCloud(query)` ejecutando yt-dlp con --dump-json para SoundCloud
- [x] 3.4 Implementar `enqueue(url, source, metadata)` y `_processQueue()` con máquina de estados (queued → downloading → converting → complete/error)
- [x] 3.5 Implementar `_downloadWithYtdlp(task)` con spawn de yt-dlp, parsing de progreso desde stderr, y conversión a mp3
- [x] 3.6 Implementar `cancel(downloadId)` que mata el proceso hijo y limpia archivos parciales
- [x] 3.7 Implementar sanitización de queries antes de pasar a yt-dlp (escapar caracteres especiales, usar argumentos seguros)
- [x] 3.8 Implementar `checkYtdlpInstalled()` que verifica si yt-dlp está disponible en PATH

## Task 4: SpotifyClient - API de Spotify
> Requirement: 5

- [x] 4.1 Crear `src/main/SpotifyClient.js` con clase SpotifyClient: constructor con clientId/clientSecret
- [x] 4.2 Implementar `authenticate()` con Client Credentials Flow de OAuth2
- [x] 4.3 Implementar `searchTracks(query, limit)` que busca en catálogo y retorna SearchResult[] con isDownloadable=false
- [x] 4.4 Implementar manejo de errores de autenticación y rate limiting

## Task 5: BrowserPanel - UI Principal
> Requirement: 1

- [x] 5.1 Crear `src/ui/BrowserPanel.js` con clase BrowserPanel: constructor, init(), switchTab(), toggleCollapse()
- [x] 5.2 Agregar HTML del panel del browser en `index.html`: contenedor, barra de pestañas (Local, YouTube, SoundCloud, Spotify), botón colapsar, área de contenido
- [x] 5.3 Agregar estilos CSS del panel del browser en `styles.css`: layout inferior, pestañas, estados activo/inactivo, animación de colapso
- [x] 5.4 Integrar BrowserPanel en `app.js`: instanciar, registrar handler de carga al deck

## Task 6: LocalTab - Pestaña de Archivos Locales
> Requirement: 2, 6

- [x] 6.1 Crear `src/ui/tabs/LocalTab.js` con clase LocalTab: constructor, render(), search(), sort()
- [x] 6.2 Implementar UI de lista de tracks con columnas ordenables (título, artista, BPM, key, duración)
- [x] 6.3 Implementar campo de búsqueda con debounce de 300ms
- [x] 6.4 Implementar botón "Agregar carpeta" que invoca IPC library:addFolder
- [x] 6.5 Implementar botones "Load to A" / "Load to B" en cada track
- [x] 6.6 Implementar drag & drop de tracks desde la lista hacia los decks

## Task 7: SearchTab - Pestañas de YouTube y SoundCloud
> Requirement: 3, 4

- [x] 7.1 Crear `src/ui/tabs/SearchTab.js` con clase base SearchTab: constructor, search(), renderResults(), download()
- [x] 7.2 Implementar UI de búsqueda: campo de texto, botón buscar, lista de resultados con thumbnail, título, artista, duración
- [x] 7.3 Implementar botón "Descargar" en cada resultado que invoca IPC download:start
- [x] 7.4 Implementar indicador de progreso de descarga en cada resultado (barra de progreso, estado)
- [x] 7.5 Implementar estado deshabilitado cuando yt-dlp no está instalado, con mensaje de instrucciones

## Task 8: SpotifyTab - Pestaña de Spotify
> Requirement: 5

- [x] 8.1 Crear `src/ui/tabs/SpotifyTab.js` extendiendo SearchTab con comportamiento específico de Spotify
- [x] 8.2 Implementar UI de resultados sin botón de descarga, con botón de preview (play 30s)
- [x] 8.3 Implementar reproducción de preview de 30 segundos usando Audio API
- [x] 8.4 Implementar estado de error cuando credenciales no están configuradas, con opción de configurar

## Task 9: Cola de Descargas UI
> Requirement: 4

- [x] 9.1 Agregar sección de descargas activas en el panel del browser (visible desde cualquier pestaña)
- [x] 9.2 Implementar lista de descargas con: título, barra de progreso, estado, botón cancelar
- [x] 9.3 Implementar listeners de IPC para download:progress, download:complete, download:error
- [x] 9.4 Implementar botón "Reintentar" para descargas fallidas

## Task 10: Integración y Pruebas
> Requirement: 6, 7

- [x] 10.1 Integrar flujo completo: búsqueda → descarga → indexación → aparición en biblioteca local
- [x] 10.2 Verificar carga de tracks descargados al deck (clic y drag & drop)
- [x] 10.3 Verificar persistencia del índice entre reinicios de la app
- [x] 10.4 Verificar manejo de errores: yt-dlp no instalado, descarga fallida, Spotify sin credenciales
- [x] 10.5 Ajustar layout responsive del panel del browser para diferentes tamaños de ventana

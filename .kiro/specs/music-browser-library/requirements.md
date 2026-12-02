# Requirements: Music Browser & Library

## Requirement 1: Panel del Browser

### Description
El Music Browser es un panel colapsable en la parte inferior de la interfaz que permite navegar entre múltiples fuentes de audio mediante pestañas.

### Acceptance Criteria

#### AC 1.1: Panel visible en la interfaz
- GIVEN la aplicación está abierta
- WHEN el usuario ve la interfaz principal
- THEN existe un panel de browser en la parte inferior, debajo de los decks y el mixer

#### AC 1.2: Pestañas de fuentes
- GIVEN el panel del browser está visible
- WHEN el usuario observa la barra de pestañas
- THEN hay 4 pestañas: "Local", "YouTube", "SoundCloud", "Spotify"

#### AC 1.3: Colapsar y expandir
- GIVEN el panel del browser está visible
- WHEN el usuario hace clic en el botón de colapsar
- THEN el panel se colapsa mostrando solo la barra de pestañas
- WHEN el usuario hace clic nuevamente
- THEN el panel se expande mostrando el contenido de la pestaña activa

#### AC 1.4: Una sola pestaña activa
- GIVEN el panel del browser está visible
- WHEN el usuario hace clic en cualquier pestaña
- THEN solo esa pestaña se muestra como activa y su contenido es visible
- AND las demás pestañas se muestran como inactivas

---

## Requirement 2: Navegador de Archivos Locales

### Description
La pestaña "Local" permite al usuario agregar carpetas de su sistema, escanearlas recursivamente para encontrar archivos de audio, y navegar la biblioteca con búsqueda y ordenamiento.

### Acceptance Criteria

#### AC 2.1: Agregar carpetas
- GIVEN la pestaña "Local" está activa
- WHEN el usuario hace clic en "Agregar carpeta"
- THEN se abre un diálogo de selección de carpeta del sistema
- WHEN el usuario selecciona una carpeta
- THEN la carpeta se agrega a la lista de carpetas vigiladas y se inicia el escaneo

#### AC 2.2: Escaneo recursivo de archivos de audio
- GIVEN una carpeta ha sido agregada
- WHEN el escaneo se ejecuta
- THEN se encuentran recursivamente todos los archivos con extensiones: mp3, wav, flac, ogg, aac, m4a
- AND archivos con otras extensiones son ignorados

#### AC 2.3: Mostrar metadatos de tracks
- GIVEN el escaneo ha completado
- WHEN los tracks se muestran en la lista
- THEN cada track muestra: título, artista, BPM, key, duración
- AND el título se deriva del nombre del archivo si no hay metadatos ID3

#### AC 2.4: Filtrar por búsqueda
- GIVEN hay tracks en la biblioteca local
- WHEN el usuario escribe texto en el campo de búsqueda
- THEN solo se muestran tracks cuyo título, artista o nombre de archivo contienen el texto (case-insensitive)
- AND la búsqueda se aplica con debounce de 300ms

#### AC 2.5: Ordenar por columna
- GIVEN hay tracks en la biblioteca local
- WHEN el usuario hace clic en el encabezado de una columna (título, artista, BPM, key, duración)
- THEN los tracks se ordenan por esa columna
- AND un segundo clic invierte el orden (ascendente/descendente)

#### AC 2.6: Cache inteligente
- GIVEN una carpeta ya fue escaneada previamente
- WHEN se ejecuta un re-escaneo
- THEN los archivos que no cambiaron (mismo mtime) no se re-procesan
- AND los archivos nuevos o modificados sí se procesan

---

## Requirement 3: Búsqueda en YouTube y SoundCloud

### Description
Las pestañas "YouTube" y "SoundCloud" permiten buscar contenido por texto y ver resultados con información relevante. La búsqueda se realiza mediante yt-dlp en el proceso main.

### Acceptance Criteria

#### AC 3.1: Buscar en YouTube
- GIVEN la pestaña "YouTube" está activa y yt-dlp está instalado
- WHEN el usuario escribe un query y presiona Enter o el botón de búsqueda
- THEN se muestran hasta 10 resultados de YouTube
- AND cada resultado muestra: título, canal, duración y thumbnail

#### AC 3.2: Buscar en SoundCloud
- GIVEN la pestaña "SoundCloud" está activa y yt-dlp está instalado
- WHEN el usuario escribe un query y presiona Enter o el botón de búsqueda
- THEN se muestran resultados de SoundCloud
- AND cada resultado muestra: título, artista, duración y thumbnail

#### AC 3.3: Botón de descarga en resultados
- GIVEN hay resultados de búsqueda de YouTube o SoundCloud
- WHEN el usuario ve un resultado
- THEN cada resultado tiene un botón "Descargar" visible

#### AC 3.4: Iniciar descarga desde YouTube
- GIVEN hay resultados de búsqueda de YouTube
- WHEN el usuario hace clic en "Descargar" en un resultado
- THEN se inicia la descarga del audio en formato mp3
- AND el resultado muestra indicador de descarga en progreso

#### AC 3.5: Iniciar descarga desde SoundCloud
- GIVEN hay resultados de búsqueda de SoundCloud
- WHEN el usuario hace clic en "Descargar" en un resultado
- THEN se inicia la descarga del audio en formato mp3
- AND el resultado muestra indicador de descarga en progreso

---

## Requirement 4: Gestión de Descargas

### Description
Las descargas se gestionan mediante una cola con límite de concurrencia, mostrando progreso en tiempo real y permitiendo cancelación.

### Acceptance Criteria

#### AC 4.1: Progreso en tiempo real
- GIVEN una descarga está en progreso
- WHEN yt-dlp reporta avance
- THEN la UI muestra una barra de progreso actualizada (0-100%)
- AND el estado cambia de "downloading" a "converting" cuando corresponde

#### AC 4.2: Límite de concurrencia
- GIVEN hay más de 2 descargas solicitadas
- WHEN se procesan las descargas
- THEN máximo 2 descargas se ejecutan simultáneamente
- AND las demás permanecen en estado "queued" hasta que haya capacidad

#### AC 4.3: Cancelar descarga
- GIVEN hay una descarga activa o en cola
- WHEN el usuario hace clic en "Cancelar"
- THEN la descarga se detiene (si estaba activa, se mata el proceso yt-dlp)
- AND el estado cambia a "cancelled"
- AND se limpia cualquier archivo parcial

#### AC 4.4: Guardar en carpeta de biblioteca
- GIVEN una descarga se completa exitosamente
- WHEN el archivo se guarda
- THEN se almacena en la carpeta de biblioteca local de la app

#### AC 4.5: Indexación automática
- GIVEN una descarga se completa exitosamente
- WHEN el archivo se guarda en la biblioteca
- THEN el track se agrega automáticamente al índice de la biblioteca
- AND aparece en la pestaña "Local" sin necesidad de re-escaneo manual

---

## Requirement 5: Integración con Spotify

### Description
La pestaña "Spotify" permite buscar en el catálogo de Spotify y reproducir previews de 30 segundos. No se permite descarga completa por restricciones de la API.

### Acceptance Criteria

#### AC 5.1: Buscar en catálogo de Spotify
- GIVEN la pestaña "Spotify" está activa y las credenciales son válidas
- WHEN el usuario escribe un query y busca
- THEN se muestran hasta 20 resultados del catálogo de Spotify
- AND cada resultado muestra: título, artista, duración y carátula del álbum

#### AC 5.2: Preview de 30 segundos
- GIVEN hay resultados de Spotify con preview disponible
- WHEN el usuario hace clic en el botón de preview
- THEN se reproduce un fragmento de 30 segundos del track

#### AC 5.3: Sin descarga completa
- GIVEN hay resultados de Spotify
- WHEN el usuario ve un resultado
- THEN NO hay botón de "Descargar" (solo preview)
- AND se muestra un indicador de que Spotify solo permite previews

---

## Requirement 6: Carga de Tracks al Deck

### Description
Los tracks de la biblioteca pueden cargarse a cualquiera de los dos decks (A o B) mediante clic o drag & drop desde el panel del browser.

### Acceptance Criteria

#### AC 6.1: Cargar al deck por clic
- GIVEN hay un track en la biblioteca (local o descargado)
- WHEN el usuario hace clic en "Load to A" o "Load to B" junto al track
- THEN el archivo se carga en el deck correspondiente
- AND la UI del deck se actualiza con título, BPM, key y duración

#### AC 6.2: Cargar al deck por drag & drop
- GIVEN hay un track en la biblioteca
- WHEN el usuario arrastra el track hacia el área de waveform de un deck
- THEN el archivo se carga en ese deck
- AND se muestra feedback visual durante el arrastre (highlight del deck destino)

#### AC 6.3: Validación de formato
- GIVEN el usuario intenta cargar un archivo al deck
- WHEN el archivo tiene un formato no soportado
- THEN se muestra un mensaje de error
- AND el deck no se modifica

---

## Requirement 7: Manejo de Errores y Resiliencia

### Description
La aplicación maneja graciosamente los errores comunes: yt-dlp no instalado, descargas fallidas, credenciales inválidas, y persistencia del índice.

### Acceptance Criteria

#### AC 7.1: yt-dlp no disponible
- GIVEN yt-dlp no está instalado en el sistema
- WHEN el usuario abre las pestañas YouTube o SoundCloud
- THEN se muestra un mensaje informativo con instrucciones de instalación
- AND la funcionalidad de búsqueda y descarga está deshabilitada

#### AC 7.2: Descarga fallida
- GIVEN una descarga está en progreso
- WHEN yt-dlp falla (video no disponible, error de red, etc.)
- THEN el estado cambia a "error" con mensaje descriptivo
- AND se muestra un botón "Reintentar"
- AND la cola continúa procesando las demás descargas

#### AC 7.3: Credenciales de Spotify inválidas
- GIVEN las credenciales de Spotify no están configuradas o son inválidas
- WHEN el usuario abre la pestaña Spotify
- THEN se muestra un mensaje de error de autenticación
- AND se ofrece opción para configurar credenciales

#### AC 7.4: Persistencia del índice
- GIVEN hay tracks indexados en la biblioteca
- WHEN la aplicación se cierra y se vuelve a abrir
- THEN todos los tracks previamente indexados están disponibles
- AND no se requiere re-escaneo de carpetas

---

## Requirement 8: Seguridad

### Description
La aplicación implementa medidas de seguridad para prevenir inyección de comandos, path traversal, y manejo seguro de credenciales.

### Acceptance Criteria

#### AC 8.1: Sanitización de queries
- GIVEN el usuario ingresa un query de búsqueda
- WHEN el query se pasa a yt-dlp
- THEN caracteres especiales de shell son escapados o el query se pasa como argumento seguro (no interpolado en string de comando)

#### AC 8.2: Validación de rutas
- GIVEN el sistema procesa una ruta de archivo
- WHEN la ruta contiene secuencias de path traversal (../, etc.)
- THEN la operación se rechaza
- AND la ruta resuelta siempre está dentro del directorio de biblioteca permitido

---

## IPC Channel Reference

| Canal IPC | Dirección | Propósito |
|---|---|---|
| `library:addFolder` | renderer → main | Agregar carpeta al escaneo |
| `library:scan` | renderer → main | Solicitar re-escaneo |
| `library:scanComplete` | main → renderer | Notificar escaneo completo con tracks |
| `library:search` | renderer → main | Buscar en índice local |
| `library:getTracks` | renderer → main | Obtener todos los tracks |
| `search:youtube` | renderer → main | Buscar en YouTube |
| `search:soundcloud` | renderer → main | Buscar en SoundCloud |
| `search:spotify` | renderer → main | Buscar en Spotify |
| `download:start` | renderer → main | Iniciar descarga |
| `download:cancel` | renderer → main | Cancelar descarga |
| `download:progress` | main → renderer | Reportar progreso |
| `download:complete` | main → renderer | Notificar descarga completa |
| `download:error` | main → renderer | Notificar error de descarga |
| `ytdlp:check` | renderer → main | Verificar si yt-dlp está instalado |

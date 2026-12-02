# DJ Mixer Pro

Mixer de DJ de dos decks para Windows, hecho con Electron. Tiene waveform por frecuencias,
detección de BPM y tonalidad, efectos, hot cues, sampler, separación de stems y soporte MIDI
para controladores Pioneer DDJ.

## Requisitos

- Windows 10/11 x64
- Node.js 22 o superior
- Opcional, para funciones extra:
  - [`yt-dlp`](https://github.com/yt-dlp/yt-dlp): búsqueda y descarga desde YouTube y SoundCloud
  - Python con `demucs`: separación de stems
  - `ffmpeg` (o el paquete Python `imageio-ffmpeg`): conversión de audio para stems
  - App en el [Spotify Developer Dashboard](https://developer.spotify.com/dashboard): búsqueda en Spotify

## Uso

```powershell
npm install
npm start
```

Las credenciales de Spotify se cargan desde la pestaña Spotify de la app y se guardan cifradas
en `%APPDATA%\dj-mixer-pro\`. También se pueden pasar con las variables `SPOTIFY_CLIENT_ID` y
`SPOTIFY_CLIENT_SECRET`.

## Generar el .exe

```powershell
node build.js
```

Detalles, requisitos y errores comunes en [BUILD.md](BUILD.md).

## Estructura

| Carpeta | Contenido |
|---|---|
| `main.js`, `preload.js` | Proceso principal de Electron y puente IPC |
| `src/main/` | Librería, descargas, stems, Spotify, persistencia |
| `src/renderer/` | Interfaz principal (HTML, CSS, `app.js`) |
| `src/audio/` | Motor de audio: decks, efectos, BPM, tonalidad, scratch, sampler |
| `src/midi/` | Mapeo MIDI, LEDs y modos de pads |
| `src/ui/` | Componentes de interfaz y pestañas del browser |
| `.kiro/specs/` | Especificaciones de diseño de cada funcionalidad |

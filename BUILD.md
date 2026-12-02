# Generar el .exe de DJ Mixer Pro (Windows)

Guía corta para personas y agentes de IA. Todo lo necesario para compilar está acá:
no hace falta leer `src/`, `.kiro/specs/` ni `package-lock.json` para generar el .exe.

## TL;DR

```powershell
npm install        # solo la primera vez (o si falta node_modules)
node build.js      # genera el .exe (~1 min, ~285 MB)
```

Resultado: `dist\DJMixerPro-win32-x64\DJ Mixer Pro.exe`.
Para distribuir, comprimí la carpeta `dist\DJMixerPro-win32-x64` entera. El .exe solo no funciona.

## Datos del proyecto

| Item | Valor |
|---|---|
| Tipo | App Electron 35 (CommonJS en main, ES modules en renderer) |
| Entrada | `main.js` → carga `src/renderer/index.html`, preload `preload.js` |
| Node probado | 24.x |
| Dependencia de runtime | `music-metadata` (único paquete npm usado en main) |
| Herramientas externas (no se empaquetan) | `yt-dlp`, Python + `demucs`, `ffmpeg` |

## Qué hace `build.js`

1. Copia `node_modules\electron\dist\` a `dist\DJMixerPro-win32-x64\`.
2. Renombra `electron.exe` a `DJ Mixer Pro.exe`.
3. Copia `main.js`, `preload.js`, `package.json` y `src\` a `resources\app\` (sin asar).
4. Copia `package-lock.json` y corre `npm ci --omit=dev` en `resources\app\`, para incluir
   `music-metadata` (14 paquetes, ~3 s). Necesita npm en el PATH al compilar, no al ejecutar.

Según su comentario, existe porque `@electron/packager` y `electron-builder` fallan
al renombrar archivos cuando el repo está dentro de OneDrive o el antivirus bloquea archivos.
`build.js` es el único método probado en este repo; usalo en lugar de los scripts de npm.

## Otras opciones (no recomendadas aquí)

| Comando | Herramienta | Nota |
|---|---|---|
| `npm run build` | `@electron/packager` | Falla con OneDrive/antivirus. Sale en `dist\DJ Mixer Pro-win32-x64\` |
| `npm run build:dir` | `electron-builder --dir` | Igual. Sale en `dist\win-unpacked\` |

Si el repo se mueve fuera de OneDrive (por ejemplo a `C:\dev\`), estas opciones pueden funcionar.

Si se agrega una dependencia nueva usada en main, ponela en `dependencies` (no en
`devDependencies`) y corré `npm install` antes de compilar, para que quede en `package-lock.json`.

## Requisitos en la PC donde corre el .exe

La app funciona sin estas herramientas, pero las funciones que las usan quedan desactivadas:

| Función | Necesita | Dónde la busca |
|---|---|---|
| Búsqueda y descarga YouTube/SoundCloud | `yt-dlp` | PATH o `%LOCALAPPDATA%\Python*\Scripts\` (`src/main/DownloadManager.js`) |
| Separación de stems | Python + `demucs` | `python` en PATH o `%LOCALAPPDATA%\Python*\python.exe` (`src/main/StemManager.js`) |
| Conversión de audio para stems | `ffmpeg` | Paquete `imageio_ffmpeg` de Python, o PATH |
| Búsqueda en Spotify | Client ID/Secret | Se cargan en la pestaña Spotify, o variables `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` |

Las credenciales de Spotify se guardan cifradas (DPAPI) en `%APPDATA%\dj-mixer-pro\spotify-credentials.json`.
No se pueden copiar a otra PC ni a otro usuario: hay que cargarlas de nuevo.

## Verificar el build

```powershell
Test-Path "dist\DJMixerPro-win32-x64\DJ Mixer Pro.exe"   # True
Test-Path "dist\DJMixerPro-win32-x64\resources\app\node_modules\music-metadata"   # True
& "dist\DJMixerPro-win32-x64\DJ Mixer Pro.exe"            # abre la ventana "DJ Mixer Pro"
```

## Errores comunes

| Síntoma | Causa | Solución |
|---|---|---|
| `Cannot find module 'electron'` | Falta `node_modules` | `npm install` |
| `npm ci` falla con "lock file out of sync" | `package.json` cambió sin actualizar el lock | `npm install` en la raíz y repetir |
| `EBUSY` / `EPERM` al copiar | El .exe anterior sigue abierto | Cerrar "DJ Mixer Pro" (`Get-Process "DJ Mixer Pro" \| Stop-Process`) y repetir |
| `EPERM` al renombrar con packager/builder | OneDrive o antivirus | Usar `node build.js` |
| Windows SmartScreen avisa al abrir | El .exe no está firmado | "Más información" → "Ejecutar de todas formas" |

## Lo que una IA no necesita leer para compilar

- `.kiro/specs/**`: especificaciones de diseño (~200 KB).
- `package-lock.json` (~160 KB).
- `src/renderer/app.js`, `styles.css`, `index.html`: UI, no afectan el build.
- `dist/`: salida generada.

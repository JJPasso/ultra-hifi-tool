# Documento de Diseño: Funcionalidades Avanzadas DDJ-SB3

## Resumen

Este documento describe la arquitectura técnica para 9 funcionalidades avanzadas que maximizan el potencial del controlador Pioneer DDJ-SB3-N en DJ Mixer Pro. Las funcionalidades se integran con el subsistema MIDI existente (`MidiMapper`, `PadModeManager`, `LedManager`) y el motor de audio (`AudioEngine`, `Deck`).

### Decisiones de Diseño Clave

1. **Nuevos módulos de audio en `src/audio/`** — ScratchEngine, SamplerEngine, SlicerEngine, SlipEngine y TransitionAssistant se implementan como clases independientes que operan sobre instancias de Deck existentes, sin modificar la cadena de audio base.

2. **Extensión del PadModeManager** — El ciclo de modos se extiende de 3 a 6 modos. Cada nuevo modo tiene su handler dedicado, siguiendo el patrón existente (`setHandler`).

3. **Scratch via playbackRate manipulation** — Web Audio API no soporta reproducción en reversa nativa con `AudioBufferSourceNode`. El scratch se implementa mediante manipulación de `playbackRate` para avance y un buffer invertido pre-calculado para retroceso.

4. **Slip mode como wrapper de posición** — SlipEngine mantiene un contador de tiempo virtual que avanza independientemente, sin crear nodos de audio adicionales.

5. **Sampler como AudioBufferSourceNodes independientes** — Cada sample se reproduce como un nodo separado conectado al master bus, sin interferir con los decks.

## Arquitectura

```mermaid
graph TD
    subgraph "Renderer Process"
        MM["MidiMapper"]
        PMM["PadModeManager (6 modes)"]
        
        subgraph "New Audio Modules"
            SE["ScratchEngine"]
            SAM["SamplerEngine"]
            BJE["BeatJumpEngine"]
            SLE["SlicerEngine"]
            SLP["SlipEngine"]
            TA["TransitionAssistant"]
        end
        
        subgraph "Existing"
            DECK_A["Deck A"]
            DECK_B["Deck B"]
            AE["AudioEngine"]
            LED["LedManager"]
            HCM["HotCueManager"]
        end
        
        subgraph "UI Enhancements"
            JWD["JogWheelDisplay"]
            SPU["SamplerUI"]
        end
        
        APP["app.js (wiring)"]
    end
    
    subgraph "Main Process"
        SS["SamplerStore (IPC)"]
    end
    
    MM -->|"jog.touchOn/Off"| SE
    MM -->|"deck.jog"| SE
    MM -->|"pad.press"| PMM
    PMM -->|"sampler"| SAM
    PMM -->|"beatjump"| BJE
    PMM -->|"slicer"| SLE
    PMM -->|"hotcue+velocity"| HCM
    PMM -->|"fx+velocity"| APP
    
    SE -->|"playbackRate / reverse"| DECK_A
    SE -->|"playbackRate / reverse"| DECK_B
    SLP -->|"position tracking"| DECK_A
    SLP -->|"position tracking"| DECK_B
    SAM -->|"AudioBufferSourceNode"| AE
    BJE -->|"seek"| DECK_A
    BJE -->|"seek"| DECK_B
    SLE -->|"slice playback"| AE
    TA -->|"volume automation"| DECK_A
    TA -->|"volume automation"| DECK_B
    TA -->|"crossfade"| APP
    
    LED -->|"beat pulse"| MM
    LED -->|"mode patterns"| PMM
    LED -->|"transition chase"| TA
    
    SAM <-->|"IPC save/load"| SS
```

## Componentes e Interfaces

### 1. ScratchEngine (`src/audio/ScratchEngine.js`)

Gestiona el modo scratch por deck, manipulando la reproducción del audio en respuesta al jog wheel cuando el touch sensor está activo.

```javascript
class ScratchEngine {
  constructor()
  
  // State per deck
  _state: { 0: { active: false, reverseBuffer: null, reverseSource: null }, 1: { ... } }
  
  /**
   * Activate scratch mode — stops normal playback, enables jog-to-audio mapping.
   * Pre-computes a reversed AudioBuffer for backward scratch.
   */
  activate(deck: Deck): void
  
  /**
   * Deactivate scratch mode — resumes normal playback from current position.
   */
  deactivate(deck: Deck): void
  
  /**
   * Process jog wheel delta while scratch is active.
   * Positive delta = forward (increase playbackRate briefly)
   * Negative delta = switch to reverse buffer playback
   * @param delta — signed jog delta from jogDelta()
   * @param deck — the Deck instance
   */
  processJogDelta(deck: Deck, delta: number): void
  
  /**
   * Trigger vinyl brake effect — gradual slowdown to stop.
   * @param deck — the Deck instance
   * @param duration — brake time in seconds (0.5–3.0)
   */
  vinylBrake(deck: Deck, duration: number): void
  
  /**
   * Trigger backspin effect — reverse playback with exponential deceleration.
   * @param deck — the Deck instance
   * @param initialSpeed — initial reverse speed multiplier
   */
  backspin(deck: Deck, initialSpeed: number): void
  
  isActive(deckIndex: number): boolean
}
```

**Implementación del scratch:**
- Al activar, se pausa el deck y se guarda la posición actual
- Los deltas positivos del jog avanzan `pauseOffset` y reproducen micro-segmentos hacia adelante
- Los deltas negativos usan un `AudioBuffer` invertido (pre-calculado al activar) para reproducir hacia atrás
- La velocidad de scratch es proporcional a la magnitud del delta: `speed = |delta| * scratchSensitivity`
- Al desactivar, se reanuda la reproducción normal desde la posición actual

**Implementación del vinyl brake:**
- Usa `playbackRate.linearRampToValueAtTime(0, currentTime + duration)` para desacelerar gradualmente
- Un timer verifica cuando `playbackRate` llega a ~0.01 y ejecuta `deck.pause()`

**Implementación del backspin:**
- Crea un `AudioBufferSourceNode` con el buffer invertido
- Inicia con `playbackRate = initialSpeed` y aplica `exponentialRampToValueAtTime(0.01, currentTime + duration)`
- Al finalizar, vuelve a la posición original

**Creación del buffer invertido:**
```javascript
_createReverseBuffer(audioBuffer) {
  const reversed = new AudioBuffer({
    length: audioBuffer.length,
    numberOfChannels: audioBuffer.numberOfChannels,
    sampleRate: audioBuffer.sampleRate
  });
  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
    const src = audioBuffer.getChannelData(ch);
    const dst = reversed.getChannelData(ch);
    for (let i = 0; i < src.length; i++) {
      dst[i] = src[src.length - 1 - i];
    }
  }
  return reversed;
}
```

### 2. SamplerEngine (`src/audio/SamplerEngine.js`)

Motor de samples con 8 slots por deck, disparo por pads con sensibilidad de velocidad.

```javascript
class SamplerEngine extends EventTarget {
  // Events: 'sampleloaded', 'samplecleared', 'sampleplaying'
  
  constructor(audioEngine: AudioEngine)
  
  /**
   * Per-deck sample slots: { 0: Array(8), 1: Array(8) }
   * Each slot: null | { buffer: AudioBuffer, name: string, filePath: string }
   */
  slots: { 0: Array(8).fill(null), 1: Array(8).fill(null) }
  
  /** Active source nodes for retriggering */
  _activeSources: { 0: Array(8).fill(null), 1: Array(8).fill(null) }
  
  /**
   * Load an audio file into a sample slot.
   * Reads file via IPC, decodes to AudioBuffer.
   */
  async loadSample(deckIndex: number, slotIndex: number, filePath: string): Promise<void>
  
  /**
   * Clear a sample slot.
   */
  clearSlot(deckIndex: number, slotIndex: number): void
  
  /**
   * Trigger a sample — called by PadModeManager in sampler mode.
   * @param velocity — MIDI velocity 0–127, mapped to volume
   */
  triggerSample(deckIndex: number, slotIndex: number, velocity: number): void
  
  /**
   * Stop a playing sample.
   */
  stopSample(deckIndex: number, slotIndex: number): void
  
  /**
   * Get slot info for UI display.
   */
  getSlots(deckIndex: number): Array
  
  /**
   * Save sample configuration to disk via IPC.
   */
  async saveConfig(): Promise<void>
  
  /**
   * Load sample configuration from disk and decode all samples.
   */
  async loadConfig(): Promise<void>
}
```

**Cadena de audio del sampler:**
```
AudioBufferSourceNode → GainNode (velocity volume) → AudioEngine.masterGain
```

**Mapeo de velocidad a volumen:**
```javascript
const volume = 0.01 + (velocity / 127) * 0.99; // 1→0.01, 127→1.0
gainNode.gain.value = volume;
```

### 3. BeatJumpEngine (`src/audio/BeatJumpEngine.js`)

Navegación por beats exactos, sin interrumpir la reproducción.

```javascript
class BeatJumpEngine {
  constructor()
  
  /** Beat jump sizes mapped to pad indices */
  static FORWARD_SIZES = [1, 2, 4, 8];   // pads 0-3
  static BACKWARD_SIZES = [1, 2, 4, 8];  // pads 4-7
  
  /**
   * Execute a beat jump.
   * @param deck — Deck instance
   * @param beats — number of beats to jump (positive=forward, negative=backward)
   */
  jump(deck: Deck, beats: number): void
  
  /**
   * Pad press handler — called by PadModeManager in beatjump mode.
   */
  onPadPress(deckIndex: number, padIndex: number, velocity: number): void
  
  /**
   * Shift+jog handler for large jumps (16/32 beats).
   */
  onShiftJog(deckIndex: number, delta: number): void
}
```

**Implementación del salto:**
```javascript
jump(deck, beats) {
  const beatDuration = 60 / deck.bpm;
  const jumpSeconds = beatDuration * beats;
  const currentPos = deck.getCurrentTime();
  const newPos = Math.max(0, Math.min(currentPos + jumpSeconds, deck.buffer.duration));
  
  if (deck.isPlaying) {
    // Adjust startTime to avoid pause/play glitch (same pattern as _alignPhase)
    const offset = newPos - currentPos;
    deck.startTime -= offset / deck.playbackRate;
  } else {
    deck.pauseOffset = newPos;
  }
}
```

### 4. SlicerEngine (`src/audio/SlicerEngine.js`)

Corta el audio en 8 slices de un beat y los reproduce con los pads.

```javascript
class SlicerEngine {
  constructor(audioEngine: AudioEngine)
  
  /**
   * Per-deck slicer state
   * { slices: [{start, end}], activeSlice: number|null, source: AudioBufferSourceNode|null }
   */
  _state: { 0: null, 1: null }
  
  /**
   * Calculate 8 slices from the current position.
   * Each slice = 1 beat duration.
   */
  updateSlices(deck: Deck): void
  
  /**
   * Play a specific slice.
   * Creates an AudioBufferSourceNode with offset and duration.
   */
  playSlice(deck: Deck, sliceIndex: number): void
  
  /**
   * Stop the currently playing slice.
   */
  stopSlice(deck: Deck, sliceIndex: number): void
  
  /**
   * Pad press handler for PadModeManager.
   */
  onPadPress(deckIndex: number, padIndex: number, velocity: number): void
  
  /**
   * Pad release handler.
   */
  onPadRelease(deckIndex: number, padIndex: number): void
  
  /**
   * Get current slice positions for UI visualization.
   */
  getSlices(deckIndex: number): Array
}
```

**Reproducción de slice:**
```javascript
playSlice(deck, sliceIndex) {
  const state = this._state[deck.id === 'a' ? 0 : 1];
  if (!state || !state.slices[sliceIndex]) return;
  
  const slice = state.slices[sliceIndex];
  const source = this._audioEngine.ctx.createBufferSource();
  source.buffer = deck.buffer;
  source.playbackRate.value = deck.playbackRate;
  source.connect(this._audioEngine.masterGain);
  source.start(0, slice.start, slice.end - slice.start);
  state.activeSource = source;
}
```

### 5. SlipEngine (`src/audio/SlipEngine.js`)

Mantiene una posición virtual que avanza en background durante acciones temporales.

```javascript
class SlipEngine {
  constructor()
  
  /**
   * Per-deck slip state
   */
  _state: {
    0: { active: false, virtualPosition: 0, startRealTime: 0, startVirtualPos: 0 },
    1: { ... }
  }
  
  /**
   * Activate slip mode for a deck.
   * Starts tracking virtual position from current playback position.
   */
  activate(deck: Deck): void
  
  /**
   * Deactivate slip mode.
   * Keeps current real position (does NOT snap back).
   */
  deactivate(deck: Deck): void
  
  /**
   * Snap back to virtual position.
   * Called when a temporary action (scratch, loop, hot cue jump) ends.
   */
  snapBack(deck: Deck): void
  
  /**
   * Get the current virtual position.
   * Advances based on elapsed real time × playbackRate.
   */
  getVirtualPosition(deck: Deck): number
  
  /**
   * Check if slip mode is active for a deck.
   */
  isActive(deckIndex: number): boolean
  
  /**
   * Update virtual position (called in render loop).
   */
  update(deck: Deck): void
}
```

**Cálculo de posición virtual:**
```javascript
getVirtualPosition(deck) {
  const state = this._state[deckIndex];
  if (!state.active) return deck.getCurrentTime();
  
  const elapsed = deck.ctx.currentTime - state.startRealTime;
  return state.startVirtualPos + elapsed * deck.playbackRate;
}
```

### 6. TransitionAssistant (`src/audio/TransitionAssistant.js`)

Crossfade automático sincronizado al beat entre decks.

```javascript
class TransitionAssistant extends EventTarget {
  // Events: 'transitionstart', 'transitionprogress', 'transitioncomplete', 'transitioncancel'
  
  constructor()
  
  _active: boolean
  _fromDeck: Deck | null
  _toDeck: Deck | null
  _duration: number        // in bars
  _progress: number        // 0.0 to 1.0
  _stepInterval: number    // timer ID
  _manualOverride: boolean
  
  /**
   * Start an automatic transition.
   * @param fromDeck — deck currently playing (will fade out)
   * @param toDeck — deck to fade in
   * @param bars — transition length in bars (4, 8, 16, 32)
   */
  start(fromDeck: Deck, toDeck: Deck, bars: number): void
  
  /**
   * Cancel the current transition.
   */
  cancel(): void
  
  /**
   * Check if a transition is active.
   */
  isActive(): boolean
  
  /**
   * Get current transition progress (0–1).
   */
  getProgress(): number
  
  /**
   * Called when crossfader is moved manually — cancels auto transition.
   */
  onManualCrossfade(): void
}
```

**Implementación de la transición:**
```javascript
start(fromDeck, toDeck, bars) {
  // 1. Sync toDeck to fromDeck
  toDeck.harmonicSyncTo(fromDeck);
  
  // 2. Start toDeck if not playing
  if (!toDeck.isPlaying) toDeck.play();
  
  // 3. Calculate step timing
  const beatInterval = 60 / fromDeck.bpm;
  const totalBeats = bars * 4;
  const stepInterval = beatInterval * 1000; // ms per beat
  
  // 4. Volume automation per beat
  let beatCount = 0;
  this._stepInterval = setInterval(() => {
    beatCount++;
    const progress = beatCount / totalBeats;
    
    fromDeck.setVolume(1.0 - progress);
    toDeck.setVolume(progress);
    
    this._progress = progress;
    this.dispatchEvent(new CustomEvent('transitionprogress', { detail: { progress } }));
    
    if (progress >= 1.0) {
      this._complete();
    }
  }, stepInterval);
}
```

### 7. Extensión de PadModeManager

El `PadModeManager` existente se extiende para soportar 6 modos:

```javascript
// Updated MODES array
const MODES = ['hotcue', 'loop', 'fx', 'sampler', 'beatjump', 'slicer'];

// New handler setters
setSamplerHandler(handler)   // { triggerSample(deck, pad, vel), stopSample(deck, pad) }
setBeatJumpHandler(handler)  // { onPadPress(deck, pad, vel) }
setSlicerHandler(handler)    // { onPadPress(deck, pad, vel), onPadRelease(deck, pad) }
```

**Routing actualizado en `handlePadPress`:**
```javascript
case 'sampler':
  if (this._samplerHandler) {
    this._samplerHandler.triggerSample(deckIndex, padIndex, velocity);
  }
  break;

case 'beatjump':
  if (this._beatJumpHandler) {
    this._beatJumpHandler.onPadPress(deckIndex, padIndex, velocity);
  }
  break;

case 'slicer':
  if (this._slicerHandler) {
    this._slicerHandler.onPadPress(deckIndex, padIndex, velocity);
  }
  break;
```

### 8. Extensión de LedManager

Nuevos métodos para retroalimentación LED avanzada:

```javascript
// Beat pulse — called from render loop on downbeat
pulseBeat(channel: number): void

// Mode-specific LED patterns
setModePattern(channel: number, mode: string, hotCues?: Array): void

// Transition chase animation
startTransitionChase(channel: number): void
updateTransitionChase(channel: number, progress: number): void
stopTransitionChase(channel: number): void

// Flash all pads
flashAll(channel: number, durationMs: number): void
```

**Patrones LED por modo:**

| Modo | Patrón |
|---|---|
| hotcue | Pads con cue asignado = ON, vacíos = OFF |
| loop | Todos ON (brillo completo) |
| fx | Parpadeo secuencial (chase) |
| sampler | Alternancia par/impar |
| beatjump | Mitad superior (0-3) ON, mitad inferior (4-7) dim |
| slicer | Chase progresivo siguiendo la posición |

### 9. JogWheelDisplay (mejora en `app.js` + `styles.css`)

No es un módulo separado — se implementa como mejoras al jog wheel existente en el render loop y CSS:

```javascript
// In render loop:
// 1. Rotation speed based on BPM
const rotationPerFrame = (deck.bpm / 60) * (360 / 4) * (1/60); // degrees per frame at 60fps
jogRotation += rotationPerFrame * deck.playbackRate;

// 2. BPM display in jog center
jogCenter.textContent = deck.bpm ? deck.bpm.toFixed(1) : 'JOG';

// 3. State color ring
jogRing.style.borderColor = deck.isPlaying ? '#00ff66' : (cueing ? '#ffcc00' : '#333');
```

### 10. SamplerStore (`src/main/SamplerStore.js`)

Persistencia de configuración de sampler en el proceso principal.

```javascript
class SamplerStore {
  constructor(userDataPath: string)
  
  /**
   * Save sampler configuration.
   * @param config — { slots: { 0: [{filePath, name}×8], 1: [{filePath, name}×8] } }
   */
  async save(config: object): Promise<void>
  
  /**
   * Load sampler configuration.
   * @returns config object or default empty config
   */
  async load(): Promise<object>
}
```

Archivo: `{userData}/sampler-config.json`

## Modelos de Datos

### Sampler Config (persistido)

```json
{
  "slots": {
    "0": [
      { "filePath": "C:/samples/kick.wav", "name": "kick.wav" },
      null,
      { "filePath": "C:/samples/snare.wav", "name": "snare.wav" },
      null, null, null, null, null
    ],
    "1": [null, null, null, null, null, null, null, null]
  }
}
```

### Slicer State (en memoria)

```javascript
{
  deckIndex: 0,
  slices: [
    { start: 45.0, end: 45.5 },  // pad 0 — 1 beat
    { start: 45.5, end: 46.0 },  // pad 1
    { start: 46.0, end: 46.5 },  // pad 2
    { start: 46.5, end: 47.0 },  // pad 3
    { start: 47.0, end: 47.5 },  // pad 4
    { start: 47.5, end: 48.0 },  // pad 5
    { start: 48.0, end: 48.5 },  // pad 6
    { start: 48.5, end: 49.0 },  // pad 7
  ],
  basePosition: 45.0,  // position when slices were calculated
  activeSource: null    // currently playing AudioBufferSourceNode
}
```

### Slip State (en memoria)

```javascript
{
  active: true,
  startRealTime: 123.456,      // AudioContext.currentTime when slip activated
  startVirtualPos: 45.0,       // deck position when slip activated
  playbackRate: 1.02           // playbackRate at activation
}
```

### Transition State (en memoria)

```javascript
{
  active: true,
  fromDeckId: 'a',
  toDeckId: 'b',
  bars: 16,
  totalBeats: 64,
  currentBeat: 32,
  progress: 0.5,
  startTime: 1234567890
}
```

### Pad Mode Extended Cycle

```javascript
const MODES = ['hotcue', 'loop', 'fx', 'sampler', 'beatjump', 'slicer'];
// Period: 6 (cycling 6 times returns to original mode)
```

### Beat Jump Pad Mapping

| Pad | Dirección | Beats |
|---|---|---|
| 0 | Adelante | 1 |
| 1 | Adelante | 2 |
| 2 | Adelante | 4 |
| 3 | Adelante | 8 |
| 4 | Atrás | 1 |
| 5 | Atrás | 2 |
| 6 | Atrás | 4 |
| 7 | Atrás | 8 |

### IPC Channels (nuevos)

| Canal | Dirección | Payload |
|---|---|---|
| `sampler:save` | Renderer → Main | `{ slots: object }` |
| `sampler:load` | Renderer → Main | `{}` → returns `{ slots: object }` |
| `sampler:loadFile` | Renderer → Main | `{ filePath: string }` → returns `{ data: Buffer, name: string }` |

## Manejo de Errores

### Scratch Engine

| Condición | Manejo |
|---|---|
| Buffer no cargado al activar scratch | Ignorar activación, log warning |
| Jog delta mientras scratch inactivo | Usar nudge normal (comportamiento existente) |
| Vinyl brake en deck pausado | Ignorar, log info |
| Backspin sin touch sensor activo | Ignorar |

### Sampler Engine

| Condición | Manejo |
|---|---|
| Archivo de sample no encontrado | Mostrar error en UI, slot queda vacío |
| Archivo no decodificable | Mostrar error en UI, slot queda vacío |
| Trigger en slot vacío | Ignorar silenciosamente |
| Config JSON corrupto | Retornar config vacía, log warning |

### Slicer Engine

| Condición | Manejo |
|---|---|
| BPM = 0 o no detectado | Ignorar pulsaciones de pad |
| Slices exceden duración del track | Truncar último slice a fin del track |
| Pad press sin track cargado | Ignorar |

### Slip Engine

| Condición | Manejo |
|---|---|
| Posición virtual excede duración | Desactivar slip, posicionar al final |
| Activar slip sin track cargado | Ignorar |
| Cambio de playbackRate durante slip | Actualizar rate en el cálculo virtual |

### Transition Assistant

| Condición | Manejo |
|---|---|
| Crossfader movido manualmente | Cancelar transición, emitir 'transitioncancel' |
| Deck entrante sin track | No iniciar transición, log warning |
| Deck saliente se detiene | Cancelar transición |

## Estrategia de Testing

### Tests Unitarios

- **ScratchEngine:** Activación/desactivación, creación de buffer invertido, mapeo de delta a velocidad
- **SamplerEngine:** Carga/descarga de slots, trigger con velocidad, retrigger, persistencia round-trip
- **BeatJumpEngine:** Saltos correctos por beats, clamping a límites del track, saltos durante reproducción
- **SlicerEngine:** Cálculo de slices, actualización al avanzar, reproducción de slice individual
- **SlipEngine:** Posición virtual avanza correctamente, snap-back a posición correcta, desactivación
- **TransitionAssistant:** Progreso de volumen, cancelación por crossfader, sincronización al beat
- **PadModeManager:** Ciclo de 6 modos (periodicidad 6), routing correcto a cada handler
- **LedManager:** Patrones correctos por modo, pulso al beat, chase de transición

### Tests de Integración

- **Scratch + Slip:** Activar slip, hacer scratch, verificar que snap-back va a posición virtual correcta
- **Sampler + Velocity:** Trigger sample con diferentes velocidades, verificar volumen proporcional
- **Auto-DJ + LED:** Iniciar transición, verificar chase LED progresa con el crossfade
- **Beat Jump durante reproducción:** Verificar que no hay glitch de audio al saltar

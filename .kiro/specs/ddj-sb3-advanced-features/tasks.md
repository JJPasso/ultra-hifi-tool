# Tareas: Funcionalidades Avanzadas DDJ-SB3

## Task 1: Extender PadModeManager a 6 modos
- [x] 1.1 Actualizar el array `MODES` en `src/midi/PadModeManager.js` de 3 a 6 modos: `['hotcue', 'loop', 'fx', 'sampler', 'beatjump', 'slicer']`
- [x] 1.2 Agregar métodos `setSamplerHandler(handler)`, `setBeatJumpHandler(handler)`, `setSlicerHandler(handler)`
- [x] 1.3 Actualizar `handlePadPress()` con cases para 'sampler', 'beatjump', 'slicer'
- [x] 1.4 Actualizar `handlePadRelease()` con case para 'slicer' (momentary slice playback)
- [x] 1.5 Actualizar la UI del pad mode label en `app.js` para mostrar los 6 nombres de modo
> **Requisitos:** 13.1, 13.2, 13.3, 13.4

## Task 2: Implementar BeatJumpEngine
- [x] 2.1 Crear `src/audio/BeatJumpEngine.js` con constantes `FORWARD_SIZES = [1,2,4,8]` y `BACKWARD_SIZES = [1,2,4,8]`
- [x] 2.2 Implementar `jump(deck, beats)` que calcula `(60/bpm)*beats` segundos y ajusta `startTime` (playing) o `pauseOffset` (paused) sin glitch
- [x] 2.3 Implementar `onPadPress(deckIndex, padIndex, velocity)` — pads 0-3 saltan adelante, pads 4-7 saltan atrás
- [x] 2.4 Implementar clamping: posición no puede ser < 0 ni > duración del track
- [x] 2.5 Cablear BeatJumpEngine en `app.js`: registrar como handler en PadModeManager, resolver deck por deckIndex
> **Requisitos:** 5.1, 5.2, 5.3, 5.4, 5.5

## Task 3: Implementar ScratchEngine
- [x] 3.1 Crear `src/audio/ScratchEngine.js` con estado per-deck `{ active, reverseBuffer, reverseSource, lastDelta }`
- [x] 3.2 Implementar `_createReverseBuffer(audioBuffer)` que invierte las muestras de cada canal
- [x] 3.3 Implementar `activate(deck)` — pausa deck, pre-calcula buffer invertido, marca scratch activo
- [x] 3.4 Implementar `deactivate(deck)` — reanuda reproducción normal desde posición actual
- [x] 3.5 Implementar `processJogDelta(deck, delta)` — deltas positivos avanzan pauseOffset y reproducen micro-segmentos, deltas negativos usan buffer invertido
- [x] 3.6 Implementar `vinylBrake(deck, duration)` — `playbackRate.linearRampToValueAtTime(0)` con timer para pausar al llegar a ~0
- [x] 3.7 Implementar `backspin(deck, initialSpeed)` — reproduce buffer invertido con `exponentialRampToValueAtTime` para desacelerar
- [x] 3.8 Cablear ScratchEngine en `app.js`: `jog.touchOn` → activate, `jog.touchOff` → deactivate, `deck.jog` → processJogDelta cuando scratch activo
- [x] 3.9 Cablear vinyl brake: `Shift + Cue` → vinylBrake, detectar backspin por giro rápido hacia atrás con touch activo
> **Requisitos:** 1.1, 1.2, 1.3, 1.4, 2.1, 2.2, 2.3, 2.4

## Task 4: Implementar SlipEngine
- [x] 4.1 Crear `src/audio/SlipEngine.js` con estado per-deck `{ active, startRealTime, startVirtualPos, playbackRate }`
- [x] 4.2 Implementar `activate(deck)` — guarda posición actual y currentTime del AudioContext
- [x] 4.3 Implementar `deactivate(deck)` — detiene tracking, mantiene posición real actual
- [x] 4.4 Implementar `getVirtualPosition(deck)` — calcula `startVirtualPos + elapsed * playbackRate`
- [x] 4.5 Implementar `snapBack(deck)` — reposiciona deck a la posición virtual actual (seek sin glitch)
- [x] 4.6 Implementar `update(deck)` — verificar si posición virtual excede duración, auto-desactivar si es así
- [x] 4.7 Cablear SlipEngine en `app.js`: `Shift + Play` → toggle slip, integrar snapBack al finalizar scratch/loop/hotcue jump
- [x] 4.8 Agregar indicador visual de slip mode: parpadeo del botón Play LED via LedManager
> **Requisitos:** 7.1, 7.2, 7.3, 7.4, 7.5, 7.6

## Task 5: Implementar SamplerEngine
- [x] 5.1 Crear `src/audio/SamplerEngine.js` con 8 slots per-deck y array de sources activos
- [x] 5.2 Implementar `loadSample(deckIndex, slotIndex, filePath)` — lee archivo via IPC, decodifica a AudioBuffer
- [x] 5.3 Implementar `clearSlot(deckIndex, slotIndex)` — libera buffer, marca vacío
- [x] 5.4 Implementar `triggerSample(deckIndex, slotIndex, velocity)` — crea AudioBufferSourceNode, aplica volumen por velocidad (`0.01 + (vel/127)*0.99`), conecta a masterGain, reproduce
- [x] 5.5 Implementar retrigger: si el sample ya está sonando, detener instancia anterior antes de crear nueva
- [x] 5.6 Implementar `stopSample(deckIndex, slotIndex)` — detiene source activo
- [x] 5.7 Cablear SamplerEngine en `app.js`: registrar como handler en PadModeManager
> **Requisitos:** 3.1, 3.2, 3.3, 3.4, 3.5, 4.1, 4.2, 4.3, 4.4, 4.5

## Task 6: Persistencia del Sampler
- [x] 6.1 Crear `src/main/SamplerStore.js` con `save(config)` y `load()` — JSON en `{userData}/sampler-config.json`
- [x] 6.2 Agregar IPC handlers en `ipcHandlers.js`: `sampler:save`, `sampler:load`
- [x] 6.3 Agregar canales IPC en `preload.js`: `saveSamplerConfig`, `loadSamplerConfig`
- [x] 6.4 Implementar `saveConfig()` y `loadConfig()` en SamplerEngine — guardar rutas de archivos, al cargar decodificar cada archivo
- [x] 6.5 Llamar `loadConfig()` al inicializar el SamplerEngine en boot
> **Requisitos:** 14.1, 14.2, 14.3, 14.4

## Task 7: Implementar SlicerEngine
- [x] 7.1 Crear `src/audio/SlicerEngine.js` con estado per-deck `{ slices, activeSource, basePosition }`
- [x] 7.2 Implementar `updateSlices(deck)` — calcula 8 slices consecutivos de 1 beat desde posición actual
- [x] 7.3 Implementar `playSlice(deck, sliceIndex)` — crea AudioBufferSourceNode con offset y duration, conecta a masterGain
- [x] 7.4 Implementar `stopSlice(deck, sliceIndex)` — detiene source activo
- [x] 7.5 Implementar auto-update: cuando la reproducción avanza más allá del último slice, recalcular desde nueva posición
- [x] 7.6 Cablear SlicerEngine en `app.js`: registrar como handler en PadModeManager, pad press → playSlice, pad release → stopSlice
> **Requisitos:** 6.1, 6.2, 6.3, 6.4, 6.5, 6.6

## Task 8: Implementar TransitionAssistant (Auto-DJ)
- [x] 8.1 Crear `src/audio/TransitionAssistant.js` con estado de transición y EventTarget
- [x] 8.2 Implementar `start(fromDeck, toDeck, bars)` — sync BPM, iniciar toDeck, crear timer por beat para automatizar volúmenes
- [x] 8.3 Implementar progreso de volumen: `fromDeck.setVolume(1-progress)`, `toDeck.setVolume(progress)` en cada beat
- [x] 8.4 Implementar `cancel()` — limpiar timer, emitir 'transitioncancel'
- [x] 8.5 Implementar `onManualCrossfade()` — detectar movimiento manual del crossfader y cancelar transición
- [x] 8.6 Implementar `_complete()` — detener fromDeck, posicionar crossfader, emitir 'transitioncomplete'
- [x] 8.7 Agregar botón AUTO-DJ en la UI (en la sección center mixer) con selector de duración (4/8/16/32 bars)
- [x] 8.8 Cablear TransitionAssistant en `app.js`: botón → start, crossfader onChange → onManualCrossfade
> **Requisitos:** 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7

## Task 9: Sensibilidad de velocidad en pads
- [x] 9.1 Modificar `HotCueManager.onPadPress()` para recibir y usar velocity — al hacer jump, aplicar volumen temporal proporcional a velocity
- [x] 9.2 Implementar volumen temporal en hot cue jump: crear GainNode transitorio con `gain = 0.01 + (velocity/127)*0.99`, fade back a 1.0 después de 200ms
- [x] 9.3 Modificar el FX pad handler en `app.js` para usar velocity como wet/dry mix: `mix = 0.05 + (velocity/127)*0.95`
- [x] 9.4 Asegurar que PadModeManager pasa velocity a todos los handlers (ya lo hace, verificar)
> **Requisitos:** 9.1, 9.2, 9.3

## Task 10: Retroalimentación LED mejorada — Pulso al beat
- [x] 10.1 Agregar método `pulseBeat(channel)` en LedManager — envía Note On a todos los pads, luego Note Off después de 50ms
- [x] 10.2 En el render loop de `app.js`, detectar downbeat (cada 4 beats) y llamar `pulseBeat()` para el deck activo
- [x] 10.3 Implementar patrones LED por modo en `setModePattern(channel, mode, hotCues)` — diferentes patrones según el modo activo
- [x] 10.4 Llamar `setModePattern()` en cada `modechange` event del PadModeManager
> **Requisitos:** 10.1, 10.2, 10.3

## Task 11: Retroalimentación LED — Animaciones de transición
- [x] 11.1 Agregar métodos `startTransitionChase(channel)`, `updateTransitionChase(channel, progress)`, `stopTransitionChase(channel)` en LedManager
- [x] 11.2 Implementar chase secuencial: iluminar pads 0→7 proporcionalmente al progreso (0%→100%)
- [x] 11.3 Implementar `flashAll(channel, durationMs)` — todos los pads ON, luego OFF después de duration
- [x] 11.4 Cablear en `app.js`: TransitionAssistant events → LedManager chase/flash
> **Requisitos:** 11.1, 11.2

## Task 12: Mejora visual del Jog Wheel
- [x] 12.1 Actualizar CSS del jog wheel: agregar borde de color por estado (verde=playing, amarillo=cueing, sin color=paused)
- [x] 12.2 Mostrar BPM actual en el centro del jog wheel (reemplazar texto "JOG" por BPM cuando hay track cargado)
- [x] 12.3 Actualizar render loop: rotación proporcional a BPM (`(bpm/60) * (360/4) * (1/60)` grados por frame)
- [x] 12.4 Cuando scratch está activo, reflejar movimiento del jog físico en la rotación visual
- [x] 12.5 Agregar indicador de estado de reproducción (playing/paused/cueing) como clase CSS en el jog
> **Requisitos:** 12.1, 12.2, 12.3, 12.4, 12.5

## Task 13: UI del Sampler
- [x] 13.1 Agregar sección de sampler en la UI — 8 slots por deck con nombre del sample y botón de carga/clear
- [x] 13.2 Implementar diálogo de carga de sample (reutilizar patrón de openAudioFile)
- [x] 13.3 Mostrar indicador visual cuando un sample está reproduciéndose (highlight del slot)
- [x] 13.4 Integrar la UI del sampler en el panel del browser o como sección colapsable en cada deck
> **Requisitos:** 3.3, 3.4, 3.5

## Task 14: Shift+Jog para Beat Jump grande
- [x] 14.1 Detectar Shift + jog rotation en MidiMapper/app.js cuando el modo es beatjump
- [x] 14.2 Implementar saltos de 16 beats (adelante) y 32 beats (atrás) por incremento de jog
- [x] 14.3 Cablear en `app.js`: verificar modo actual del PadModeManager, si es beatjump y shift está held, redirigir jog a BeatJumpEngine
> **Requisitos:** 5.6

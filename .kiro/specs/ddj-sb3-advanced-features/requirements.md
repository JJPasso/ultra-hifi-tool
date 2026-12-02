# Documento de Requisitos: Funcionalidades Avanzadas DDJ-SB3

## Introducción

Este documento define los requisitos para un conjunto de funcionalidades avanzadas que maximizan el potencial del controlador Pioneer DDJ-SB3-N dentro de la aplicación DJ Mixer Pro (Electron). Las funcionalidades incluyen: Modo Scratch Avanzado, Pads de Sampler, Beat Jump, Modo Slicer, Modo Slip, Auto-DJ / Asistente de Transición, Sensibilidad de Velocidad en Pads, Retroalimentación LED Mejorada y Mejora Visual del Jog Wheel. Todas las funcionalidades se integran con el subsistema MIDI existente (`MidiMapper`, `PadModeManager`, `LedManager`, `HotCueManager`) y el motor de audio basado en Web Audio API.

## Glosario

- **Deck**: Unidad de reproducción de audio (Deck A o Deck B), representada por la clase `Deck` en `src/audio/Deck.js`.
- **Jog_Wheel**: Rueda giratoria del DDJ-SB3 que envía datos CC de rotación (CC `0x22`) y estado de toque (Note `0x36`) por canales MIDI 0/1.
- **Touch_Sensor**: Sensor capacitivo en la superficie del Jog_Wheel que detecta contacto físico del DJ, reportado como Note On/Off `0x36`.
- **Pad**: Botón de rendimiento sensible a velocidad en el DDJ-SB3 (8 por deck), que envía Note On en canales MIDI 7 (Deck A) y 8 (Deck B) con valores de velocidad 0–127.
- **PadModeManager**: Módulo existente (`src/midi/PadModeManager.js`) que gestiona el modo activo de los pads por deck y enruta las pulsaciones al handler correspondiente.
- **MidiMapper**: Módulo existente (`src/midi/MidiMapper.js`) que parsea mensajes MIDI entrantes y los despacha como acciones nombradas.
- **LedManager**: Módulo existente (`src/midi/LedManager.js`) que envía mensajes MIDI de salida al DDJ-SB3 para retroalimentación LED.
- **AudioEngine**: Motor de audio central (`src/audio/AudioEngine.js`) basado en Web Audio API con AudioContext a 48kHz.
- **BeatGrid**: Array de posiciones temporales de beats detectados por `BeatDetector`, alineados al downbeat.
- **BPM**: Beats por minuto, detectado automáticamente por `BeatDetector` al cargar una pista.
- **Slip_Buffer**: Posición virtual de reproducción que avanza en segundo plano mientras el DJ realiza acciones temporales (scratch, loop, hot cue).
- **Sample_Slot**: Ranura de almacenamiento para un clip de audio corto (one-shot) que puede ser disparado por un Pad.
- **Slicer_Slice**: Segmento de audio alineado a un beat, representando una porción consecutiva de la pista activa.
- **Crossfade_Transition**: Transición automática sincronizada al beat entre dos Decks, con fade-out del deck actual y fade-in del siguiente.
- **Bar**: Compás musical compuesto por 4 beats consecutivos en el BeatGrid.

## Requisitos

### Requisito 1: Modo Scratch Avanzado — Detección de Toque y Activación

**Historia de Usuario:** Como DJ, quiero que al tocar la superficie del jog wheel se active el modo scratch, para poder manipular el audio como si fuera un vinilo real.

#### Criterios de Aceptación

1. WHEN el Touch_Sensor del Jog_Wheel reporta Note On (`0x36`) en el canal MIDI del Deck correspondiente, THE ScratchEngine SHALL activar el modo scratch para ese Deck, deteniendo la reproducción normal y permitiendo manipulación directa del audio.
2. WHEN el Touch_Sensor del Jog_Wheel reporta Note Off (`0x36`), THE ScratchEngine SHALL desactivar el modo scratch y reanudar la reproducción normal desde la posición actual.
3. WHILE el modo scratch está activo para un Deck, THE ScratchEngine SHALL aplicar pitch bending proporcional a la velocidad de rotación del Jog_Wheel, donde la velocidad se calcula a partir de los valores delta CC `0x22` recibidos.
4. WHILE el modo scratch está activo, THE ScratchEngine SHALL mapear valores delta positivos del Jog_Wheel (1–63) a avance de audio y valores delta negativos (65–127, interpretados como -63 a -1) a retroceso de audio.

### Requisito 2: Modo Scratch Avanzado — Efectos de Vinilo

**Historia de Usuario:** Como DJ, quiero aplicar efectos de vinilo como frenado y backspin, para crear transiciones y efectos creativos durante mis sets.

#### Criterios de Aceptación

1. WHEN el DJ activa el efecto vinyl brake (mediante Shift + Cue en el Deck correspondiente), THE ScratchEngine SHALL reducir gradualmente la velocidad de reproducción del Deck desde la velocidad actual hasta cero en un período configurable entre 0.5 y 3.0 segundos.
2. WHEN el efecto vinyl brake completa la desaceleración hasta velocidad cero, THE ScratchEngine SHALL detener la reproducción del Deck y mantener la posición actual.
3. WHEN el DJ activa el efecto backspin (mediante Shift + un giro rápido hacia atrás del Jog_Wheel mientras el Touch_Sensor está activo), THE ScratchEngine SHALL reproducir el audio en reversa con desaceleración gradual hasta detenerse.
4. WHILE el efecto backspin está activo, THE ScratchEngine SHALL aplicar una curva de desaceleración exponencial que reduzca la velocidad de retroceso desde la velocidad inicial del giro hasta cero.

### Requisito 3: Pads de Sampler — Carga y Gestión de Samples

**Historia de Usuario:** Como DJ, quiero cargar clips de audio cortos en ranuras de sampler, para poder disparar one-shots y samples en vivo durante mis sets.

#### Criterios de Aceptación

1. THE SamplerEngine SHALL proporcionar 8 Sample_Slots por Deck, cada uno capaz de almacenar un clip de audio decodificado como AudioBuffer.
2. WHEN el DJ carga un archivo de audio en un Sample_Slot a través de la interfaz de usuario, THE SamplerEngine SHALL decodificar el archivo usando `AudioContext.decodeAudioData()` y almacenar el AudioBuffer resultante en el slot correspondiente.
3. WHEN un Sample_Slot contiene un AudioBuffer cargado, THE SamplerEngine SHALL indicar visualmente en la UI que el slot está ocupado, mostrando el nombre del archivo truncado a 12 caracteres.
4. WHEN el DJ solicita vaciar un Sample_Slot ocupado, THE SamplerEngine SHALL liberar el AudioBuffer asociado y marcar el slot como vacío.
5. IF el archivo de audio proporcionado para carga no puede ser decodificado, THEN THE SamplerEngine SHALL mostrar un mensaje de error descriptivo en la UI y mantener el slot vacío.

### Requisito 4: Pads de Sampler — Disparo y Reproducción

**Historia de Usuario:** Como DJ, quiero disparar samples con los pads del controlador con control de volumen por velocidad, para integrar samples en mi mezcla de forma expresiva.

#### Criterios de Aceptación

1. WHILE el PadModeManager está en modo "sampler" para un Deck, WHEN el DJ presiona un Pad (Note On en canal MIDI 7 u 8, notas `0x00`–`0x07`), THE SamplerEngine SHALL reproducir el AudioBuffer del Sample_Slot correspondiente al índice del Pad.
2. WHEN el DJ presiona un Pad con un Sample_Slot vacío en modo sampler, THE SamplerEngine SHALL ignorar la pulsación sin producir audio ni error.
3. WHEN un sample se dispara mediante un Pad, THE SamplerEngine SHALL crear un nuevo `AudioBufferSourceNode`, conectarlo al bus master del AudioEngine, y reproducirlo desde el inicio.
4. WHEN un sample se dispara mientras el mismo sample ya está reproduciéndose, THE SamplerEngine SHALL detener la instancia anterior y comenzar una nueva reproducción desde el inicio.
5. THE SamplerEngine SHALL aplicar un volumen de reproducción proporcional a la velocidad MIDI del Pad, donde velocidad 1 corresponde a volumen 0.01 y velocidad 127 corresponde a volumen 1.0, usando interpolación lineal.

### Requisito 5: Beat Jump — Navegación por Beats

**Historia de Usuario:** Como DJ, quiero saltar hacia adelante o atrás por cantidades exactas de beats, para navegar rápidamente por las pistas y saltar intros u outros.

#### Criterios de Aceptación

1. WHILE el PadModeManager está en modo "beatjump" para un Deck, WHEN el DJ presiona los Pads 0–3, THE BeatJumpEngine SHALL saltar hacia adelante en la pista por 1, 2, 4 u 8 beats respectivamente, calculados como `(60 / BPM_actual) * cantidad_beats` segundos.
2. WHILE el PadModeManager está en modo "beatjump" para un Deck, WHEN el DJ presiona los Pads 4–7, THE BeatJumpEngine SHALL saltar hacia atrás en la pista por 1, 2, 4 u 8 beats respectivamente.
3. WHEN el BeatJumpEngine ejecuta un salto, THE BeatJumpEngine SHALL mover la posición de reproducción del Deck a la nueva posición sin interrumpir la reproducción si el Deck está en estado playing.
4. IF la posición resultante de un salto hacia adelante excede la duración de la pista, THEN THE BeatJumpEngine SHALL posicionar la reproducción al final de la pista.
5. IF la posición resultante de un salto hacia atrás es menor que cero, THEN THE BeatJumpEngine SHALL posicionar la reproducción al inicio de la pista (posición 0).
6. WHEN el DJ mantiene Shift y gira el Jog_Wheel mientras el modo beatjump está activo, THE BeatJumpEngine SHALL ejecutar saltos de 16 beats por cada incremento de rotación hacia adelante y 32 beats por cada incremento hacia atrás.

### Requisito 6: Modo Slicer — Corte y Reproducción por Slices

**Historia de Usuario:** Como DJ, quiero cortar el audio en segmentos alineados al beat y tocarlos con los pads como un instrumento, para crear patrones rítmicos creativos en vivo.

#### Criterios de Aceptación

1. WHILE el PadModeManager está en modo "slicer" para un Deck, THE SlicerEngine SHALL dividir el audio a partir de la posición actual en 8 Slicer_Slices consecutivos, cada uno con una duración de exactamente un beat (`60 / BPM_actual` segundos).
2. WHILE el modo slicer está activo, WHEN el DJ presiona un Pad (0–7), THE SlicerEngine SHALL reproducir el Slicer_Slice correspondiente al índice del Pad desde su posición de inicio hasta su posición de fin.
3. WHEN el DJ suelta un Pad en modo slicer, THE SlicerEngine SHALL detener la reproducción del slice correspondiente.
4. WHILE el modo slicer está activo, THE SlicerEngine SHALL actualizar las posiciones de los 8 slices cada vez que la reproducción del Deck avanza más allá del último slice, recalculando los slices desde la nueva posición actual.
5. WHILE el modo slicer está activo y ningún Pad está presionado, THE Deck SHALL continuar la reproducción normal de la pista.
6. IF el Deck no tiene una pista cargada o el BPM es cero, THEN THE SlicerEngine SHALL ignorar las pulsaciones de Pad en modo slicer.

### Requisito 7: Modo Slip — Reproducción en Segundo Plano

**Historia de Usuario:** Como DJ, quiero que el audio continúe avanzando en segundo plano mientras hago scratch, loops o uso hot cues, para que al terminar la acción la reproducción vuelva al punto donde estaría normalmente.

#### Criterios de Aceptación

1. WHEN el DJ activa el modo slip (mediante Shift + Play en el Deck correspondiente), THE SlipEngine SHALL iniciar el seguimiento de una posición virtual (Slip_Buffer) que avanza continuamente al ritmo de reproducción actual del Deck.
2. WHILE el modo slip está activo y el DJ realiza una acción temporal (scratch, loop o salto a hot cue), THE SlipEngine SHALL mantener el Slip_Buffer avanzando independientemente de la posición real de reproducción del Deck.
3. WHEN el DJ finaliza una acción temporal mientras el modo slip está activo, THE SlipEngine SHALL reposicionar la reproducción del Deck a la posición actual del Slip_Buffer, creando un salto instantáneo al punto donde la pista habría estado sin la interrupción.
4. WHEN el DJ desactiva el modo slip (mediante Shift + Play nuevamente), THE SlipEngine SHALL detener el seguimiento del Slip_Buffer y mantener la posición de reproducción actual del Deck.
5. WHILE el modo slip está activo, THE LedManager SHALL iluminar el LED del botón Play del Deck correspondiente con un patrón de parpadeo para indicar visualmente que el modo slip está habilitado.
6. IF el Slip_Buffer avanza más allá de la duración total de la pista, THEN THE SlipEngine SHALL posicionar el Slip_Buffer al final de la pista y desactivar automáticamente el modo slip.

### Requisito 8: Auto-DJ / Asistente de Transición — Crossfade Automático

**Historia de Usuario:** Como DJ, quiero transiciones automáticas sincronizadas al beat entre los dos decks, para poder preparar la siguiente pista mientras la transición ocurre automáticamente.

#### Criterios de Aceptación

1. WHEN el DJ activa el Auto-DJ, THE TransitionAssistant SHALL iniciar una transición de crossfade sincronizada al beat desde el Deck actualmente en reproducción hacia el otro Deck.
2. WHEN una transición Auto-DJ se inicia, THE TransitionAssistant SHALL sincronizar el BPM del Deck entrante al BPM del Deck saliente usando la función `harmonicSyncTo()` existente.
3. WHILE una transición Auto-DJ está en progreso, THE TransitionAssistant SHALL reducir gradualmente el volumen del Deck saliente de 1.0 a 0.0 y aumentar el volumen del Deck entrante de 0.0 a 1.0, distribuyendo el cambio uniformemente a lo largo de la duración configurada.
4. THE TransitionAssistant SHALL soportar duraciones de transición configurables de 4, 8, 16 y 32 Bars, donde cada Bar equivale a 4 beats.
5. WHEN una transición Auto-DJ completa, THE TransitionAssistant SHALL detener la reproducción del Deck saliente y establecer el crossfader en la posición correspondiente al Deck entrante.
6. WHILE una transición Auto-DJ está en progreso, THE TransitionAssistant SHALL alinear cada paso de volumen al downbeat más cercano del BeatGrid para mantener la sincronización musical.
7. IF el DJ mueve manualmente el crossfader durante una transición Auto-DJ activa, THEN THE TransitionAssistant SHALL cancelar la transición automática y ceder el control al DJ.

### Requisito 9: Sensibilidad de Velocidad en Pads

**Historia de Usuario:** Como DJ, quiero que la fuerza con la que golpeo los pads controle el volumen de reproducción de hot cues o la intensidad de efectos, para tener mayor expresividad en mi performance.

#### Criterios de Aceptación

1. WHILE el PadModeManager está en modo "hotcue", WHEN el DJ presiona un Pad con un hot cue asignado, THE HotCueManager SHALL aplicar un volumen de reproducción proporcional a la velocidad MIDI recibida, donde velocidad 127 corresponde a volumen 1.0 y velocidad 1 corresponde a volumen 0.01.
2. WHILE el PadModeManager está en modo "fx", WHEN el DJ presiona un Pad de efecto, THE PadModeManager SHALL aplicar una intensidad de efecto (wet/dry mix) proporcional a la velocidad MIDI, donde velocidad 127 corresponde a mix 1.0 y velocidad 1 corresponde a mix 0.05.
3. THE PadModeManager SHALL pasar el valor de velocidad MIDI (0–127) a todos los handlers de modo de pad en cada pulsación, permitiendo que cada handler implemente su propia curva de respuesta.

### Requisito 10: Retroalimentación LED Mejorada — Pulso al Beat

**Historia de Usuario:** Como DJ, quiero que los LEDs del controlador pulsen al ritmo de la música, para tener retroalimentación visual del tempo durante mi set.

#### Criterios de Aceptación

1. WHILE un Deck está reproduciendo audio, THE LedManager SHALL enviar un pulso de LED (Note On seguido de Note Off tras 50ms) en el downbeat (cada 4 beats) del BeatGrid del Deck activo.
2. WHEN el PadModeManager cambia de modo para un Deck, THE LedManager SHALL actualizar los LEDs de los 8 pads del Deck para reflejar el nuevo modo activo, usando un patrón de iluminación específico por modo.
3. THE LedManager SHALL asignar patrones de iluminación de pads diferenciados por modo: todos los pads con hot cue asignado encendidos en modo "hotcue", todos los pads encendidos en modo "loop", parpadeo secuencial en modo "fx", alternancia par/impar en modo "sampler", chase progresivo en modo "slicer", y mitad superior/inferior en modo "beatjump".

### Requisito 11: Retroalimentación LED Mejorada — Animaciones de Transición

**Historia de Usuario:** Como DJ, quiero animaciones LED durante las transiciones entre decks, para tener una indicación visual del progreso de la transición.

#### Criterios de Aceptación

1. WHILE una transición Auto-DJ está en progreso, THE LedManager SHALL ejecutar un patrón de chase LED secuencial en los pads, donde los pads se iluminan progresivamente del pad 0 al pad 7 proporcionalmente al progreso de la transición (0% a 100%).
2. WHEN una transición Auto-DJ completa, THE LedManager SHALL ejecutar una animación de flash completo (todos los pads encendidos durante 200ms, luego apagados) para indicar la finalización.

### Requisito 12: Mejora Visual del Jog Wheel — Indicador de Rotación

**Historia de Usuario:** Como DJ, quiero ver en la interfaz un indicador visual estilo vinilo que rote sincronizado con la reproducción, para tener referencia visual de la posición y estado de la pista.

#### Criterios de Aceptación

1. WHILE un Deck está reproduciendo audio, THE JogWheelDisplay SHALL rotar el indicador visual del jog wheel en la UI a una velocidad proporcional al `playbackRate` actual del Deck, completando una rotación completa cada `60 / BPM_actual * 4` segundos (una vuelta por compás).
2. WHEN un Deck está pausado, THE JogWheelDisplay SHALL detener la rotación del indicador visual y mantener la posición angular actual.
3. THE JogWheelDisplay SHALL mostrar el BPM actual del Deck dentro del área central del jog wheel en la UI, actualizado en tiempo real cuando cambia el tempo.
4. THE JogWheelDisplay SHALL mostrar el estado de reproducción del Deck (playing, paused, cueing) mediante un indicador de color en el borde del jog wheel: verde para playing, amarillo para cueing, sin color para paused.
5. WHILE el modo scratch está activo en un Deck, THE JogWheelDisplay SHALL reflejar el movimiento del Jog_Wheel físico en el indicador visual, rotando en la dirección y velocidad correspondiente a los datos MIDI recibidos.

### Requisito 13: Extensión del Ciclo de Modos de Pad

**Historia de Usuario:** Como DJ, quiero acceder a los nuevos modos de pad (sampler, beat jump, slicer) mediante el ciclo de modos existente, para poder cambiar entre todos los modos disponibles con el controlador.

#### Criterios de Aceptación

1. THE PadModeManager SHALL extender el ciclo de modos de pad de 3 modos (Hot Cue → Loop → FX) a 6 modos: Hot Cue → Loop → FX → Sampler → Beat Jump → Slicer → Hot Cue.
2. WHEN el DJ activa el cambio de modo (Shift + pad designado), THE PadModeManager SHALL avanzar al siguiente modo en el ciclo y emitir un evento `modechange` con el nuevo modo.
3. FOR ALL modos en el ciclo, ciclando 6 veces desde cualquier modo inicial SHALL retornar al modo original (periodicidad 6).
4. WHEN el modo cambia, THE PadModeManager SHALL notificar al LedManager para actualizar el patrón de iluminación de los pads según el nuevo modo activo.

### Requisito 14: Persistencia de Configuración de Sampler

**Historia de Usuario:** Como DJ, quiero que los samples cargados se guarden entre sesiones, para no tener que recargarlos cada vez que abro la aplicación.

#### Criterios de Aceptación

1. WHEN el DJ carga un sample en un Sample_Slot, THE SamplerEngine SHALL guardar la ruta del archivo del sample en un archivo JSON de configuración mediante IPC al proceso principal.
2. WHEN la aplicación se inicia, THE SamplerEngine SHALL cargar las rutas de samples guardadas desde el archivo JSON de configuración y decodificar automáticamente los archivos de audio correspondientes.
3. IF un archivo de sample guardado no existe en la ruta almacenada al momento de la carga, THEN THE SamplerEngine SHALL marcar el slot como vacío y registrar una advertencia en el log.
4. FOR ALL configuraciones de sampler válidas, guardar y luego cargar la configuración SHALL producir un estado de Sample_Slots equivalente al original, preservando la asociación entre índice de slot y ruta de archivo (propiedad round-trip).


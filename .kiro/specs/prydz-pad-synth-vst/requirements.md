# Documento de Requisitos

## Introducción

Plugin sintetizador VST diseñado para generar pads lush, evolutivos y cinemáticos inspirados en el estilo sonoro de Erik Prydz. El sintetizador incluye filtros envolventes configurables que permiten transiciones entre sonidos limpios y agresivos/violentos, ofreciendo control expresivo sobre la textura y el carácter tonal de los pads.

## Glosario

- **Motor_de_Sintesis**: Núcleo de procesamiento de audio que genera las formas de onda y aplica la síntesis sustractiva/wavetable para producir los sonidos de pad
- **Filtro_Envolvente**: Módulo que modula la frecuencia de corte del filtro a lo largo del tiempo usando una envolvente ADSR dedicada, creando movimiento tonal en el sonido
- **Oscilador**: Generador de forma de onda que produce la señal de audio base (saw, square, sine, wavetable)
- **Envolvente_ADSR**: Generador de envolvente con parámetros Attack, Decay, Sustain y Release que controla la amplitud o el filtro
- **LFO**: Oscilador de baja frecuencia usado para modular parámetros del sintetizador creando movimiento y evolución en el sonido
- **Host_DAW**: Aplicación de audio digital (Ableton, FL Studio, Logic, etc.) que carga y ejecuta el plugin VST
- **Matriz_de_Modulacion**: Sistema que permite conectar fuentes de modulación (LFOs, envolventes) a destinos (frecuencia de corte, resonancia, amplitud)
- **Modo_Limpio**: Configuración del filtro envolvente con resonancia baja y curvas suaves que produce un sonido pulido y transparente
- **Modo_Agresivo**: Configuración del filtro envolvente con resonancia alta, saturación y curvas pronunciadas que produce un sonido violento y cortante
- **Preset**: Configuración almacenada de todos los parámetros del sintetizador que puede ser cargada y guardada por el usuario
- **Unison**: Técnica de detuning múltiple de voces del mismo oscilador para crear un sonido más amplio y denso
- **Interfaz_Grafica**: Panel visual del plugin que muestra controles, visualizaciones y permite la interacción del usuario

## Requisitos

### Requisito 1: Generación de Osciladores para Pads

**Historia de Usuario:** Como productor musical, quiero generar formas de onda ricas y densas, para poder crear la base sonora de pads al estilo Erik Prydz.

#### Criterios de Aceptación

1. THE Motor_de_Sintesis SHALL proveer al menos 3 osciladores simultáneos con formas de onda seleccionables (saw, square, sine, triangle, wavetable)
2. THE Motor_de_Sintesis SHALL soportar detuning independiente por oscilador en un rango de -100 a +100 cents
3. THE Motor_de_Sintesis SHALL soportar modo Unison con al menos 4 voces por oscilador y control de spread configurable de 0% a 100%
4. WHEN el usuario selecciona una forma de onda wavetable, THE Motor_de_Sintesis SHALL permitir la interpolación entre posiciones de la tabla de ondas
5. THE Motor_de_Sintesis SHALL mezclar las señales de los osciladores con control de volumen individual por oscilador en un rango de -inf dB a 0 dB

### Requisito 2: Filtro Envolvente con Modo Limpio

**Historia de Usuario:** Como productor musical, quiero aplicar filtros envolventes con sonido limpio y transparente, para poder crear pads suaves y etéreos.

#### Criterios de Aceptación

1. THE Filtro_Envolvente SHALL proveer un filtro lowpass con pendiente seleccionable de 12dB/oct y 24dB/oct
2. THE Filtro_Envolvente SHALL proveer un filtro highpass con pendiente seleccionable de 12dB/oct y 24dB/oct
3. WHILE el Modo_Limpio está activo, THE Filtro_Envolvente SHALL limitar la resonancia a un rango de 0% a 40% para evitar auto-oscilación
4. WHILE el Modo_Limpio está activo, THE Filtro_Envolvente SHALL aplicar curvas de envolvente suaves con interpolación exponencial
5. THE Filtro_Envolvente SHALL proveer una envolvente ADSR dedicada con rangos: Attack 0ms-10s, Decay 0ms-10s, Sustain 0%-100%, Release 0ms-20s
6. WHEN el usuario modifica la frecuencia de corte, THE Filtro_Envolvente SHALL actualizar el parámetro sin producir artefactos audibles (clicks o zipper noise)

### Requisito 3: Filtro Envolvente con Modo Agresivo

**Historia de Usuario:** Como productor musical, quiero aplicar filtros envolventes con sonido violento y cortante, para poder crear pads con carácter agresivo y energético.

#### Criterios de Aceptación

1. WHILE el Modo_Agresivo está activo, THE Filtro_Envolvente SHALL permitir resonancia en un rango de 0% a 100%, incluyendo auto-oscilación controlada
2. WHILE el Modo_Agresivo está activo, THE Filtro_Envolvente SHALL aplicar saturación configurable a la señal filtrada con intensidad de 0% a 100%
3. WHILE el Modo_Agresivo está activo, THE Filtro_Envolvente SHALL aplicar curvas de envolvente con opciones linear, exponencial y logarítmica
4. THE Filtro_Envolvente SHALL proveer un control de "Drive" que añade distorsión armónica pre-filtro con intensidad de 0dB a +24dB
5. WHEN la resonancia supera el 80% en Modo_Agresivo, THE Filtro_Envolvente SHALL aplicar un limitador soft-clip para prevenir daño a los altavoces
6. THE Filtro_Envolvente SHALL permitir transición continua entre Modo_Limpio y Modo_Agresivo mediante un control morphing de 0% a 100%

### Requisito 4: Modulación y Movimiento del Sonido

**Historia de Usuario:** Como productor musical, quiero modular los parámetros del sintetizador con LFOs y envolventes, para poder crear pads evolutivos y cinemáticos.

#### Criterios de Aceptación

1. THE Motor_de_Sintesis SHALL proveer al menos 2 LFOs con formas de onda sine, triangle, saw, square y random (sample & hold)
2. THE Motor_de_Sintesis SHALL permitir sincronización de los LFOs al tempo del Host_DAW con divisiones de 1/64 a 8 compases
3. THE Matriz_de_Modulacion SHALL permitir asignar cualquier fuente de modulación a cualquier destino con cantidad bipolar de -100% a +100%
4. THE Matriz_de_Modulacion SHALL soportar al menos 8 slots de modulación simultáneos
5. WHEN el Host_DAW envía información de tempo, THE Motor_de_Sintesis SHALL sincronizar los LFOs al tempo recibido sin drift perceptible
6. THE Motor_de_Sintesis SHALL proveer al menos 2 envolventes ADSR adicionales asignables como fuentes de modulación

### Requisito 5: Envolvente de Amplitud

**Historia de Usuario:** Como productor musical, quiero controlar la envolvente de amplitud de los pads, para poder definir cómo el sonido aparece y desaparece en el tiempo.

#### Criterios de Aceptación

1. THE Motor_de_Sintesis SHALL proveer una envolvente de amplitud ADSR con rangos: Attack 0ms-30s, Decay 0ms-30s, Sustain 0%-100%, Release 0ms-60s
2. THE Motor_de_Sintesis SHALL soportar curvas de envolvente configurables (linear, exponencial, logarítmica) por segmento
3. WHEN el usuario activa una nota MIDI, THE Motor_de_Sintesis SHALL iniciar la fase de Attack de la envolvente de amplitud en un tiempo menor a 1ms
4. WHEN el usuario libera una nota MIDI, THE Motor_de_Sintesis SHALL iniciar la fase de Release desde el nivel de amplitud actual

### Requisito 6: Efectos Integrados

**Historia de Usuario:** Como productor musical, quiero aplicar efectos de audio integrados, para poder dar profundidad y espacio a los pads sin necesitar plugins externos.

#### Criterios de Aceptación

1. THE Motor_de_Sintesis SHALL proveer un módulo de reverb con controles de size (0%-100%), damping (0%-100%), pre-delay (0ms-200ms) y mix (0%-100%)
2. THE Motor_de_Sintesis SHALL proveer un módulo de delay con controles de time (1ms-5000ms o sync al tempo), feedback (0%-95%) y mix (0%-100%)
3. THE Motor_de_Sintesis SHALL proveer un módulo de chorus con controles de rate (0.01Hz-10Hz), depth (0%-100%) y mix (0%-100%)
4. THE Motor_de_Sintesis SHALL permitir activar o desactivar cada módulo de efecto de forma independiente
5. WHEN los efectos están en modo sync, THE Motor_de_Sintesis SHALL sincronizar los tiempos de delay al tempo del Host_DAW

### Requisito 7: Compatibilidad VST y Comunicación con el DAW

**Historia de Usuario:** Como productor musical, quiero que el sintetizador funcione como plugin VST en mi DAW, para poder integrarlo en mi flujo de producción habitual.

#### Criterios de Aceptación

1. THE Motor_de_Sintesis SHALL implementar la especificación VST3 para compatibilidad con DAWs modernos
2. THE Motor_de_Sintesis SHALL procesar audio en buffer sizes de 32 a 4096 samples sin glitches
3. THE Motor_de_Sintesis SHALL soportar sample rates de 44100Hz, 48000Hz, 88200Hz y 96000Hz
4. THE Motor_de_Sintesis SHALL reportar todos los parámetros automatizables al Host_DAW para permitir automatización
5. WHEN el Host_DAW envía un mensaje MIDI note-on, THE Motor_de_Sintesis SHALL producir audio en el buffer actual o el siguiente
6. THE Motor_de_Sintesis SHALL soportar polifonía de al menos 16 voces simultáneas
7. IF la carga de CPU supera el 80% del tiempo de buffer disponible, THEN THE Motor_de_Sintesis SHALL reducir voces usando voice stealing por prioridad de nota más antigua

### Requisito 8: Sistema de Presets

**Historia de Usuario:** Como productor musical, quiero guardar y cargar presets, para poder reutilizar sonidos que he diseñado y acceder a presets de fábrica inspirados en Erik Prydz.

#### Criterios de Aceptación

1. THE Motor_de_Sintesis SHALL incluir al menos 32 presets de fábrica categorizados (Lush Pads, Aggressive Pads, Evolving Pads, Cinematic Pads)
2. THE Motor_de_Sintesis SHALL permitir guardar el estado completo de todos los parámetros como un preset de usuario
3. THE Motor_de_Sintesis SHALL permitir cargar presets de usuario desde el sistema de archivos
4. WHEN el usuario guarda un preset, THE Motor_de_Sintesis SHALL serializar todos los parámetros en un archivo con formato definido
5. WHEN el usuario carga un preset, THE Motor_de_Sintesis SHALL deserializar el archivo y restaurar todos los parámetros del sintetizador
6. FOR ALL presets válidos, guardar y luego cargar un preset SHALL producir un estado idéntico al original (propiedad round-trip)

### Requisito 9: Interfaz Gráfica del Plugin

**Historia de Usuario:** Como productor musical, quiero una interfaz visual clara e intuitiva, para poder diseñar sonidos de forma eficiente y ver el estado de los parámetros.

#### Criterios de Aceptación

1. THE Interfaz_Grafica SHALL mostrar representaciones visuales de todas las envolventes ADSR en tiempo real
2. THE Interfaz_Grafica SHALL mostrar la respuesta en frecuencia del filtro actualizada en tiempo real
3. THE Interfaz_Grafica SHALL proveer controles tipo knob y slider para todos los parámetros editables
4. THE Interfaz_Grafica SHALL ser redimensionable manteniendo la proporción de los elementos
5. WHEN el usuario hace doble clic en un control, THE Interfaz_Grafica SHALL permitir ingresar un valor numérico exacto
6. THE Interfaz_Grafica SHALL indicar visualmente el modo activo del filtro (Limpio/Agresivo) con diferenciación de color

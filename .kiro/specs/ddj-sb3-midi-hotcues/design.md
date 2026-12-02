# Design Document: DDJ-SB3 MIDI Controller & Hot Cues

## Overview

This feature integrates full Pioneer DDJ-SB3 MIDI controller support into the DJ Mixer Pro Electron application, along with a Hot Cue system with persistent storage and waveform visualization. The DDJ-SB3 communicates over standard USB MIDI (class-compliant), with Deck 1 on MIDI channel 0 (`0x90`/`0xB0`) and Deck 2 on MIDI channel 1 (`0x91`/`0xB1`). The design replaces the placeholder `src/midi/MidiController.js` with a modular MIDI subsystem composed of five cooperating modules: Controller Detector, MIDI Mapper, LED Manager, Hot Cue Manager (with persistence), and Pad Mode Manager.

The system uses the Web MIDI API available in Electron's Chromium renderer process. All MIDI processing runs in the renderer to minimize latency between physical control input and audio/UI response. Hot cue data persists to JSON files on disk via IPC to the main process.

### Key Design Decisions

1. **Renderer-side MIDI processing** — The Web MIDI API runs in the renderer process. Routing MIDI through IPC to the main process would add latency. All MIDI message handling, mapping, and LED output happens in the renderer.

2. **Static mapping table** — The DDJ-SB3 has a fixed MIDI protocol (no user-configurable MIDI mapping on the hardware). A static lookup table is simpler and faster than a configurable mapping engine.

3. **Event-driven architecture** — The MIDI subsystem emits events that the existing app.js wires to deck/UI functions. This keeps the MIDI layer decoupled from audio and UI code.

4. **File-path-based track identity** — Hot cues are keyed by the absolute file path of the track. This is simple and deterministic for local files, which is the only source that supports hot cues.

## Architecture

```mermaid
graph TD
    subgraph "Renderer Process"
        MIDI_API["Web MIDI API"]
        CD["ControllerDetector"]
        MM["MidiMapper"]
        LED["LedManager"]
        HCM["HotCueManager"]
        PMM["PadModeManager"]
        WO["WaveformOverlay"]
        APP["app.js"]
        DECK_A["Deck A"]
        DECK_B["Deck B"]
        WF_A["FrequencyWaveform A"]
        WF_B["FrequencyWaveform B"]
        BP["BrowserPanel"]
    end

    subgraph "Main Process"
        HCS["HotCueStore (IPC)"]
        FS["File System"]
    end

    MIDI_API -->|"statechange"| CD
    MIDI_API -->|"midimessage"| MM
    CD -->|"open ports"| MM
    CD -->|"output port"| LED
    MM -->|"transport events"| APP
    MM -->|"mixer events"| APP
    MM -->|"pad press"| PMM
    PMM -->|"hot cue action"| HCM
    PMM -->|"loop action"| APP
    PMM -->|"fx action"| APP
    APP -->|"deck commands"| DECK_A
    APP -->|"deck commands"| DECK_B
    HCM -->|"set/delete cue"| WO
    HCM -->|"LED update"| LED
    HCM <-->|"IPC save/load"| HCS
    HCS -->|"read/write JSON"| FS
    WO -->|"draw markers"| WF_A
    WO -->|"draw markers"| WF_B
    LED -->|"MIDI out"| MIDI_API
    MM -->|"browse events"| BP
```

### Module Responsibilities

| Module | File | Responsibility |
|---|---|---|
| ControllerDetector | `src/midi/ControllerDetector.js` | Detect DDJ-SB3 via Web MIDI API, open input/output ports, handle connect/disconnect |
| MidiMapper | `src/midi/MidiMapper.js` | Parse incoming MIDI messages, look up the static mapping table, dispatch actions |
| LedManager | `src/midi/LedManager.js` | Send MIDI note-on/off messages to the DDJ-SB3 output port for LED feedback |
| HotCueManager | `src/midi/HotCueManager.js` | Manage hot cue state per deck (set, jump, delete), coordinate with LedManager and WaveformOverlay |
| PadModeManager | `src/midi/PadModeManager.js` | Track current pad mode per deck, route pad presses to the correct handler |
| HotCueStore | `src/main/HotCueStore.js` | Main-process module for reading/writing hot cue JSON files to disk |
| WaveformOverlay | (integrated into `FrequencyWaveform.js`) | Render hot cue marker lines and labels on overview and detail canvases |

## Components and Interfaces

### ControllerDetector

```javascript
class ControllerDetector extends EventTarget {
  // Events: 'connected', 'disconnected'
  
  async init()                    // Request MIDI access, scan for DDJ-SB3
  getInput(): MIDIInput | null    // Current MIDI input port
  getOutput(): MIDIOutput | null  // Current MIDI output port
  isConnected(): boolean
  destroy()                       // Clean up listeners
}
```

Detection matches device name containing `"DDJ-SB3"` (case-insensitive). On `statechange`, re-scans ports. Emits `'connected'` with `{ input, output }` and `'disconnected'`.

### MidiMapper

```javascript
class MidiMapper {
  constructor(controllerDetector, options)
  
  // Registers action handlers
  on(action: string, callback: Function)
  
  // Internal: called on every MIDI message
  _onMessage(event: MIDIMessageEvent)
  
  // Shift state per channel
  _shiftState: { 0: false, 1: false }
  
  // 14-bit tempo MSB accumulator per channel
  _tempoMSB: { 0: 0, 1: 0 }
}
```

**MIDI Mapping Table (DDJ-SB3)**

| Control | Type | MIDI Number | Channel | App Action |
|---|---|---|---|---|
| Play | Note On | `0x0B` | 0/1 | `deck.togglePlay` |
| Cue | Note On | `0x0C` | 0/1 | `deck.cue` |
| Sync | Note On | `0x58` | 0/1 | `deck.harmonicSync` |
| Shift | Note On/Off | `0x3F` | 0/1 | `shift.toggle` |
| Volume Fader | CC | `0x13` | 0/1 | `deck.setVolume` (0–127 → 0.0–1.0) |
| Crossfader | CC | `0x1F` | 6 | `mixer.crossfade` (0–127 → 0.0–1.0) |
| EQ HI | CC | `0x07` | 0/1 | `deck.setEQ('hi')` (0–127 → -26 to +6 dB) |
| EQ MID | CC | `0x0B` | 0/1 | `deck.setEQ('mid')` (0–127 → -26 to +6 dB) |
| EQ LOW | CC | `0x0F` | 0/1 | `deck.setEQ('low')` (0–127 → -26 to +6 dB) |
| Trim | CC | `0x04` | 0/1 | `deck.setEQ('gain')` (0–127 → -12 to +12 dB) |
| Filter | CC | `0x17` | 6 | `deck.setFilterCut` (0–127 → 0.0–1.0) |
| Tempo MSB | CC | `0x00` | 0/1 | (accumulate MSB) |
| Tempo LSB | CC | `0x20` | 0/1 | `deck.setPitch` (14-bit → -8% to +8%) |
| Jog Platter | CC | `0x22` | 0/1 | `deck.nudge` (signed: 1–63 fwd, 65–127 bwd) |
| Jog Touch | Note On/Off | `0x36` | 0/1 | `jog.touchState` |
| Browse Rotate | CC | `0x40` | 6 | `browser.scroll` (1–63 down, 65–127 up) |
| Browse Press | Note On | `0x41` | 6 | `browser.select` |
| Load | Note On | `0x46` | 6 | `deck.loadSelected` |
| Headphone Cue | Note On | `0x54` | 0/1 | `deck.togglePFL` |
| Pad 0–7 (Hot Cue) | Note On | `0x00–0x07` | 7/8 | `pad.press(index)` |
| Pad 0–7 (Shift+Hot Cue) | Note On | `0x08–0x0F` | 7/8 | `pad.shiftPress(index)` |
| Loop Half | Note On | `0x12` | 0/1 | `deck.loopHalf` |
| Loop Double | Note On | `0x13` | 0/1 | `deck.loopDouble` |
| Auto Loop | Note On | `0x14` | 0/1 | `deck.toggleLoop` |

**Note on DDJ-SB3 pad channels:** The DDJ-SB3 sends performance pad messages on dedicated MIDI channels — channel 7 (`0x97`) for Deck 1 pads and channel 8 (`0x98`) for Deck 2 pads in Hot Cue mode. The pad mode determines which status byte range is used. The MidiMapper handles this by checking the status byte high nibble and the channel to determine both the deck and the pad mode context.

### Value Mapping Functions

```javascript
// 7-bit CC to range
function mapCC7(value, min, max) {
  return min + (value / 127) * (max - min);
}

// 14-bit CC to range (MSB << 7 | LSB)
function mapCC14(msb, lsb, min, max) {
  const combined = (msb << 7) | lsb;
  return min + (combined / 16383) * (max - min);
}

// Jog wheel signed delta
function jogDelta(value) {
  return value < 64 ? value : value - 128;
}
```

### LedManager

```javascript
class LedManager {
  constructor(midiOutput)
  
  setPadLed(channel, padIndex, velocity)   // Note On with velocity for color
  clearPadLed(channel, padIndex)           // Note Off
  setButtonLed(channel, note, on)          // For play, cue, sync LEDs
  updateAllPadLeds(channel, hotCues, mode) // Refresh all 8 pads
}
```

LED messages are sent as standard MIDI Note On (velocity > 0 = on, specific velocity values for colors) and Note Off (velocity 0 = off). The DDJ-SB3 pad LEDs respond to velocity values for color selection. The pad LED notes mirror the input pad notes (`0x00–0x07` on channels 7/8 for hot cue mode).

**LED Color Velocity Map (DDJ-SB3 pad LEDs):**

| Pad | Color | Velocity |
|---|---|---|
| 1 | Red | `0x7F` |
| 2 | Orange | `0x7F` |
| 3 | Yellow | `0x7F` |
| 4 | Green | `0x7F` |
| 5 | Cyan | `0x7F` |
| 6 | Blue | `0x7F` |
| 7 | Purple | `0x7F` |
| 8 | Pink | `0x7F` |

> **Note:** The DDJ-SB3 has single-color pad LEDs (not RGB). All lit pads use velocity `0x7F` (full brightness). The color distinction is purely in the software UI (waveform markers). The LED simply indicates whether a hot cue is set (on) or empty (off).

### PadModeManager

```javascript
class PadModeManager extends EventTarget {
  // Events: 'modechange'
  
  constructor()
  
  getMode(deckIndex): 'hotcue' | 'loop' | 'fx'
  cycleMode(deckIndex)           // Hot Cue → Loop → FX → Hot Cue
  handlePadPress(deckIndex, padIndex, velocity)
  handlePadRelease(deckIndex, padIndex)
  
  // Registers mode-specific handlers
  setHotCueHandler(handler)
  setLoopHandler(handler)
  setFxHandler(handler)
}
```

**Pad Mode State Machine:**

```mermaid
stateDiagram-v2
    [*] --> HotCue : App Start
    HotCue --> Loop : Shift + Mode Pad
    Loop --> FX : Shift + Mode Pad
    FX --> HotCue : Shift + Mode Pad
```

Each deck maintains its own independent pad mode state. Mode switching is triggered by Shift + the designated mode-switch pad (the HOT CUE mode button, note `0x1B`).

### HotCueManager

```javascript
class HotCueManager extends EventTarget {
  // Events: 'hotcueset', 'hotcuedeleted', 'hotcuesloaded'
  
  constructor(ledManager)
  
  // Per-deck hot cue arrays: [null or { position, color, padIndex }] × 8
  hotCues: { 0: Array(8), 1: Array(8) }
  
  setHotCue(deckIndex, padIndex, positionSeconds)
  jumpToHotCue(deckIndex, padIndex): number | null  // Returns position or null
  deleteHotCue(deckIndex, padIndex)
  
  getHotCues(deckIndex): Array
  
  async loadForTrack(deckIndex, trackId)
  async saveForTrack(deckIndex, trackId)
  
  clearDeck(deckIndex)
}
```

### HotCueStore (Main Process)

```javascript
// src/main/HotCueStore.js — IPC handlers
class HotCueStore {
  constructor(userDataPath)
  
  async save(trackId, hotCues)   // Write JSON to disk
  async load(trackId): object    // Read JSON from disk, return {} on error
}
```

Storage path: `{userData}/hotcues/{hashedTrackId}.json`

The track ID is derived from the file path using a simple hash (e.g., base64 of the path) to avoid filesystem-unsafe characters.

## Data Models

### Hot Cue Data (per track)

```json
{
  "trackId": "/path/to/track.mp3",
  "hotCues": [
    { "padIndex": 0, "position": 32.456, "color": "#ff0000" },
    { "padIndex": 1, "position": 64.789, "color": "#ff8800" },
    null,
    null,
    null,
    null,
    null,
    null
  ]
}
```

### Hot Cue Color Palette

| Pad Index | Color Name | Hex Code |
|---|---|---|
| 0 | Red | `#ff0000` |
| 1 | Orange | `#ff8800` |
| 2 | Yellow | `#ffff00` |
| 3 | Green | `#00cc00` |
| 4 | Cyan | `#00ccff` |
| 5 | Blue | `#0066ff` |
| 6 | Purple | `#aa00ff` |
| 7 | Pink | `#ff44aa` |

### Pad Mode State (per deck)

```javascript
{
  mode: 'hotcue' | 'loop' | 'fx',
  deckIndex: 0 | 1
}
```

### MIDI Message Structure

```javascript
// Incoming MIDI message (3 bytes)
{
  status: 0x90,  // High nibble = message type, low nibble = channel
  data1: 0x0B,   // Note number or CC number
  data2: 0x7F    // Velocity or CC value
}

// Parsed:
{
  type: 'noteon' | 'noteoff' | 'cc',
  channel: 0-15,
  note: 0-127,      // for note messages
  velocity: 0-127,   // for note messages
  cc: 0-127,         // for CC messages
  value: 0-127       // for CC messages
}
```

### IPC Channels (new)

| Channel | Direction | Payload |
|---|---|---|
| `hotcue:save` | Renderer → Main | `{ trackId: string, hotCues: array }` |
| `hotcue:load` | Renderer → Main | `{ trackId: string }` → returns `{ hotCues: array }` |


## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: 7-bit CC linear mapping

*For any* 7-bit CC value (0–127) and any target range [min, max], the `mapCC7` function SHALL return `min + (value / 127) * (max - min)`, and the result SHALL always be within the closed interval [min, max].

**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 3.12, 3.13, 16.1**

### Property 2: 14-bit CC linear mapping

*For any* MSB value (0–127) and LSB value (0–127), the `mapCC14` function SHALL combine them as `(msb << 7) | lsb` and return `min + (combined / 16383) * (max - min)`, and the result SHALL always be within the closed interval [min, max].

**Validates: Requirements 4.1, 4.2, 16.2**

### Property 3: Jog wheel signed delta interpretation

*For any* jog wheel CC value (0–127), the `jogDelta` function SHALL return the value unchanged if it is in the range 1–63 (positive/forward), and SHALL return `value - 128` if it is in the range 65–127 (negative/backward). A value of 0 SHALL return 0.

**Validates: Requirements 4.3, 4.4, 16.3**

### Property 4: Hot cue set/jump round-trip

*For any* deck index (0 or 1), pad index (0–7), and position value (a non-negative number less than the track duration), setting a hot cue at that position and then jumping to it SHALL return the exact same position value.

**Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5**

### Property 5: Hot cue delete clears slot

*For any* deck index (0 or 1) and pad index (0–7) that has a hot cue set, deleting the hot cue SHALL result in the slot being null, and subsequently pressing that pad SHALL set a new hot cue (not jump).

**Validates: Requirements 9.1, 9.2**

### Property 6: Hot cue persistence round-trip

*For any* valid hot cue data array (8 elements, each either null or an object with padIndex, position, and color), serializing to JSON and then deserializing SHALL produce an equivalent array where every non-null entry preserves its padIndex, position, and color values.

**Validates: Requirements 10.1, 10.2, 10.3**

### Property 7: Pad mode cycling is periodic with period 3

*For any* starting pad mode, cycling the mode 3 times SHALL return to the original mode. The cycle order SHALL be Hot Cue → Loop → FX → Hot Cue.

**Validates: Requirements 13.2**

### Property 8: Loop pad mapping completeness

*For any* pad index (0–7) in Loop mode, the pad SHALL map to a specific loop beat size: [0.25, 0.5, 1, 2, 4, 8, 16, 'toggle']. Each pad index SHALL map to exactly one loop action, and no two pad indices SHALL map to the same action.

**Validates: Requirements 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8**

### Property 9: FX pad mapping completeness

*For any* pad index (0–7) in FX mode, the pad SHALL map to a specific effect type: ['echo', 'reverb', 'flanger', 'phaser', 'delay', 'bitcrusher', 'filter-lp', 'filter-hp']. Each pad index SHALL map to exactly one effect, and no two pad indices SHALL map to the same effect.

**Validates: Requirements 15.1, 15.3**

## Error Handling

### MIDI Connection Errors

| Error Condition | Handling |
|---|---|
| Web MIDI API unavailable | Show notification "MIDI not available in this browser". Log warning. App continues without MIDI. |
| MIDI access denied by user | Show notification "MIDI access denied". Log warning. App continues without MIDI. |
| DDJ-SB3 not found | No error — MIDI status indicator shows disconnected. App listens for future connections. |
| DDJ-SB3 disconnects mid-session | Release ports, update status indicator, log info. App continues with UI-only controls. |
| MIDI output send fails | Catch error, log warning. LED feedback degrades gracefully — no crash. |

### Hot Cue Persistence Errors

| Error Condition | Handling |
|---|---|
| Hot cue JSON file missing | Return empty hot cue array. Log info (not an error — new track). |
| Hot cue JSON file corrupted | Return empty hot cue array. Log warning with file path. |
| Disk write fails on save | Log error. Hot cues remain in memory but won't persist. Show brief toast notification. |
| Track ID cannot be derived | Use empty string as fallback key. Log warning. |

### MIDI Message Errors

| Error Condition | Handling |
|---|---|
| Unknown MIDI message type | Ignore silently. Log at debug level only. |
| CC value out of expected range | Clamp to valid range before mapping. |
| Note-on with velocity 0 | Treat as note-off (standard MIDI convention). |

## Testing Strategy

### Property-Based Tests

Property-based testing is appropriate for this feature because the core mapping functions (`mapCC7`, `mapCC14`, `jogDelta`) are pure functions with clear input/output behavior, and the hot cue manager has round-trip properties (set/jump, save/load).

**Library:** [fast-check](https://github.com/dubzzz/fast-check) (JavaScript property-based testing library)

**Configuration:** Minimum 100 iterations per property test.

**Tag format:** `Feature: ddj-sb3-midi-hotcues, Property {number}: {property_text}`

Each correctness property (1–9) will be implemented as a single property-based test:

1. **mapCC7 linear mapping** — Generate random `{ value: 0–127, min: float, max: float }`, verify formula and range bounds.
2. **mapCC14 linear mapping** — Generate random `{ msb: 0–127, lsb: 0–127, min: float, max: float }`, verify formula and range bounds.
3. **jogDelta signed interpretation** — Generate random `{ value: 0–127 }`, verify sign and magnitude.
4. **Hot cue set/jump round-trip** — Generate random `{ deckIndex: 0|1, padIndex: 0–7, position: float }`, set then jump, verify equality.
5. **Hot cue delete clears slot** — Generate random `{ deckIndex: 0|1, padIndex: 0–7 }`, set then delete, verify null.
6. **Hot cue persistence round-trip** — Generate random hot cue arrays, serialize then deserialize, verify deep equality.
7. **Pad mode cycling period 3** — Generate random starting modes, cycle 3 times, verify return to start.
8. **Loop pad mapping** — Generate random pad indices 0–7, verify correct beat size.
9. **FX pad mapping** — Generate random pad indices 0–7, verify correct effect type.

### Unit Tests (Example-Based)

Unit tests cover specific scenarios, integration points, and edge cases:

- **ControllerDetector:** Device name matching, port opening, statechange handling, error cases (API unavailable, access denied)
- **MidiMapper:** Specific MIDI message routing (play, cue, sync, shift state toggle), channel-to-deck mapping
- **LedManager:** Correct MIDI output bytes for pad on/off, button LED updates
- **HotCueManager:** Waveform marker update calls, LED update calls on set/delete, batch LED update on track load
- **PadModeManager:** Default mode is 'hotcue', mode change event emission, pad routing in each mode
- **Edge cases:** Note-on with velocity 0 treated as note-off, corrupt JSON file handling, missing hot cue file handling

### Integration Tests

- **End-to-end MIDI flow:** Simulate a MIDI message from input → MidiMapper → Deck action, verify the deck method is called with correct parameters.
- **Hot cue persistence flow:** Set hot cues → save to disk → clear memory → load from disk → verify restored state matches.
- **Track load with hot cues:** Load a track → verify hot cues are loaded from disk → verify LED states are updated → verify waveform markers are drawn.

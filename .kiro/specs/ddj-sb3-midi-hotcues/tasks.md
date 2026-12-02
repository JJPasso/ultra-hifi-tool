# Tasks: DDJ-SB3 MIDI Controller & Hot Cues

## Task 1: Create MIDI value mapping utility functions
- [x] 1.1 Create `src/midi/MidiMapping.js` with `mapCC7(value, min, max)`, `mapCC14(msb, lsb, min, max)`, and `jogDelta(value)` pure functions
- [ ] 1.2 Write property-based tests for `mapCC7` (Property 1: 7-bit CC linear mapping) using fast-check
- [ ] 1.3 Write property-based tests for `mapCC14` (Property 2: 14-bit CC linear mapping) using fast-check
- [ ] 1.4 Write property-based tests for `jogDelta` (Property 3: Jog wheel signed delta) using fast-check
> **Requirements:** 16.1, 16.2, 16.3, 3.1–3.13, 4.1–4.4

## Task 2: Implement ControllerDetector
- [x] 2.1 Create `src/midi/ControllerDetector.js` that requests Web MIDI API access, scans for DDJ-SB3 by device name, opens input/output ports, and listens for statechange events
- [x] 2.2 Add connected/disconnected event emission and port getter methods
- [x] 2.3 Handle error cases: Web MIDI API unavailable, access denied, device not found
- [ ] 2.4 Write unit tests for ControllerDetector with mocked Web MIDI API (device matching, connect/disconnect, error handling)
> **Requirements:** 1.1, 1.2, 1.3, 1.6

## Task 3: Implement MidiMapper with static DDJ-SB3 mapping table
- [x] 3.1 Create `src/midi/MidiMapper.js` with the static mapping table (note/CC → action) for all DDJ-SB3 controls
- [x] 3.2 Implement MIDI message parsing (status byte → type + channel, data1, data2)
- [x] 3.3 Implement shift state tracking per channel (note 0x3F on/off)
- [x] 3.4 Implement 14-bit tempo slider accumulation (MSB CC 0x00, LSB CC 0x20)
- [x] 3.5 Implement action dispatch system with `on(action, callback)` registration
- [ ] 3.6 Write unit tests for MidiMapper: message parsing, shift state, transport button routing, mixer CC routing, tempo 14-bit assembly
> **Requirements:** 2.1–2.7, 3.1–3.13, 4.1–4.6, 5.1–5.5, 6.1–6.2, 7.1–7.3

## Task 4: Implement LedManager
- [x] 4.1 Create `src/midi/LedManager.js` with methods to send MIDI note-on/off to the DDJ-SB3 output port
- [x] 4.2 Implement `setPadLed(channel, padIndex, velocity)` and `clearPadLed(channel, padIndex)`
- [x] 4.3 Implement `setButtonLed(channel, note, on)` for transport button LEDs (play, cue, sync)
- [x] 4.4 Implement `updateAllPadLeds(channel, hotCues, mode)` for batch LED refresh
- [ ] 4.5 Write unit tests for LedManager with mocked MIDI output (verify correct bytes sent)
> **Requirements:** 2.7, 6.3, 12.1–12.4, 15.4

## Task 5: Implement PadModeManager
- [x] 5.1 Create `src/midi/PadModeManager.js` with per-deck mode state (default: 'hotcue')
- [x] 5.2 Implement `cycleMode(deckIndex)` with Hot Cue → Loop → FX → Hot Cue cycle
- [x] 5.3 Implement pad press/release routing to mode-specific handlers
- [x] 5.4 Implement mode change event emission
- [ ] 5.5 Write property-based test for pad mode cycling (Property 7: period 3)
- [ ] 5.6 Write property-based tests for loop pad mapping (Property 8) and FX pad mapping (Property 9)
- [ ] 5.7 Write unit tests for PadModeManager: default mode, event emission, routing
> **Requirements:** 13.1–13.4, 14.1–14.8, 15.1–15.3

## Task 6: Implement HotCueManager
- [x] 6.1 Create `src/midi/HotCueManager.js` with per-deck hot cue arrays (8 slots each)
- [x] 6.2 Implement `setHotCue(deckIndex, padIndex, position)` with color assignment from palette
- [x] 6.3 Implement `jumpToHotCue(deckIndex, padIndex)` returning stored position
- [x] 6.4 Implement `deleteHotCue(deckIndex, padIndex)` clearing the slot
- [x] 6.5 Integrate with LedManager for LED updates on set/delete/load
- [ ] 6.6 Write property-based test for hot cue set/jump round-trip (Property 4)
- [ ] 6.7 Write property-based test for hot cue delete clears slot (Property 5)
- [ ] 6.8 Write unit tests for HotCueManager: LED integration, color assignment, edge cases
> **Requirements:** 8.1–8.5, 9.1–9.3, 11.2, 12.1–12.4

## Task 7: Implement HotCueStore (persistence)
- [x] 7.1 Create `src/main/HotCueStore.js` with `save(trackId, hotCues)` and `load(trackId)` methods using JSON file I/O
- [x] 7.2 Implement track ID hashing from file path for filesystem-safe filenames
- [x] 7.3 Add IPC handlers in main process: `hotcue:save` and `hotcue:load`
- [x] 7.4 Add IPC channels to `preload.js`: `saveHotCues(trackId, hotCues)` and `loadHotCues(trackId)`
- [x] 7.5 Integrate HotCueManager with HotCueStore: save on set/delete, load on track load
- [x] 7.6 Handle error cases: missing file returns empty array, corrupt JSON returns empty array with warning
- [ ] 7.7 Write property-based test for persistence round-trip (Property 6)
- [ ] 7.8 Write unit tests for HotCueStore: save/load, missing file, corrupt file, track ID hashing
> **Requirements:** 10.1–10.4

## Task 8: Add hot cue waveform markers to FrequencyWaveform
- [x] 8.1 Add `setHotCues(hotCues)` method to FrequencyWaveform that stores hot cue data for rendering
- [x] 8.2 Implement hot cue marker rendering in `drawOverview`: vertical colored lines at cue positions with pad number labels
- [x] 8.3 Implement hot cue marker rendering in `drawDetail`: vertical colored lines at cue positions with pad number labels (using timeToX conversion)
- [x] 8.4 Wire HotCueManager events to FrequencyWaveform: update markers on set, delete, and track load
- [ ] 8.5 Write unit tests for marker data management (setHotCues, clear on track change)
> **Requirements:** 11.1–11.4

## Task 9: Wire MIDI subsystem into app.js
- [x] 9.1 Import and initialize ControllerDetector, MidiMapper, LedManager, PadModeManager, and HotCueManager in app.js boot sequence
- [x] 9.2 Wire MidiMapper transport actions (play, cue, sync) to existing deck methods
- [x] 9.3 Wire MidiMapper mixer actions (volume, crossfader, EQ, trim, filter) to existing deck methods using mapCC7
- [x] 9.4 Wire MidiMapper tempo and jog wheel actions to existing deck methods
- [x] 9.5 Wire MidiMapper browse/load actions to BrowserPanel
- [x] 9.6 Wire PadModeManager hot cue actions to HotCueManager, loop actions to deck loop methods, FX actions to deck effect methods
- [x] 9.7 Wire HotCueManager events to FrequencyWaveform overlay and LedManager
- [x] 9.8 Update track load flow to load hot cues from HotCueStore and refresh LED/waveform state
> **Requirements:** 2.1–2.7, 3.1–3.13, 4.1–4.6, 5.1–5.5, 8.1–8.5, 9.1–9.3

## Task 10: Update UI for MIDI status and pad mode display
- [x] 10.1 Wire ControllerDetector connected/disconnected events to the MIDI status indicator in the header (`#midi-status`)
- [x] 10.2 Add pad mode display element to each deck section showing current mode (Hot Cue / Loop / FX)
- [x] 10.3 Wire PadModeManager mode change events to the pad mode display elements
- [x] 10.4 Add headphone cue (PFL) toggle wiring from MidiMapper to existing PFL buttons
> **Requirements:** 1.4, 1.5, 6.1–6.3, 13.4

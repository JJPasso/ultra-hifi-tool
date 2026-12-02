# Requirements Document

## Introduction

This feature adds full Pioneer DDJ-SB3 MIDI controller support and Hot Cue functionality to the DJ Mixer Pro Electron application. The DDJ-SB3 communicates over standard USB MIDI, with Deck 1 on MIDI channel 0 and Deck 2 on MIDI channel 1. The feature maps all physical controls (jog wheels, faders, knobs, pads, transport buttons) to the existing app functions, provides LED feedback to the controller, and introduces a Hot Cue system with 8 cue points per deck that persist per track. Performance pads support multiple modes (Hot Cue, Loop, FX) toggled via the Shift button.

## Glossary

- **Controller_Detector**: The subsystem responsible for detecting and identifying the Pioneer DDJ-SB3 device via the Web MIDI API.
- **MIDI_Mapper**: The subsystem that receives incoming MIDI messages from the DDJ-SB3 and dispatches them to the appropriate application functions based on a device-specific mapping table.
- **LED_Manager**: The subsystem that sends MIDI messages back to the DDJ-SB3 to control button and pad LEDs.
- **Hot_Cue_Manager**: The subsystem that manages hot cue points (set, jump, delete) for each deck, including persistence and waveform marker rendering.
- **Pad_Mode_Manager**: The subsystem that tracks the current performance pad mode (Hot Cue, Loop, FX) per deck and routes pad presses to the correct handler.
- **Hot_Cue_Store**: The persistent storage layer that saves and loads hot cue data per track to disk via the Electron main process.
- **Waveform_Overlay**: The rendering layer within FrequencyWaveform that draws hot cue position markers and colors on the waveform canvases.
- **Deck**: The existing audio deck module (Deck A or Deck B) that handles playback, EQ, effects, and loops.
- **DDJ-SB3**: The Pioneer DDJ-SB3-N DJ controller hardware device.
- **Performance_Pad**: One of the 8 rubber pads on each deck of the DDJ-SB3, mapped to MIDI notes 0x00–0x07 per channel.
- **Shift_Button**: The Shift button on the DDJ-SB3 (note 0x3F per channel) that enables secondary functions for controls.

## Requirements

### Requirement 1: DDJ-SB3 Auto-Detection

**User Story:** As a DJ, I want the application to automatically detect my Pioneer DDJ-SB3 when I connect it via USB, so that I can start using the controller without manual configuration.

#### Acceptance Criteria

1. WHEN the application starts with a DDJ-SB3 connected, THE Controller_Detector SHALL identify the DDJ-SB3 by matching the MIDI device name and open the MIDI input and output ports within 3 seconds.
2. WHEN a DDJ-SB3 is connected after the application has started, THE Controller_Detector SHALL detect the new device via the Web MIDI API `statechange` event and open the MIDI input and output ports within 3 seconds.
3. WHEN a DDJ-SB3 is disconnected, THE Controller_Detector SHALL detect the disconnection via the `statechange` event and release the MIDI ports.
4. WHEN the DDJ-SB3 is detected, THE Controller_Detector SHALL update the MIDI status indicator in the application header to show a connected state.
5. WHEN the DDJ-SB3 is disconnected, THE Controller_Detector SHALL update the MIDI status indicator to show a disconnected state.
6. IF the Web MIDI API is unavailable or access is denied, THEN THE Controller_Detector SHALL display a notification indicating that MIDI is not available.

### Requirement 2: Transport Control Mapping

**User Story:** As a DJ, I want the Play, Cue, and Sync buttons on my DDJ-SB3 to control deck playback, so that I can mix tracks using the physical controller.

#### Acceptance Criteria

1. WHEN the Play button (note 0x0B) is pressed on channel 0, THE MIDI_Mapper SHALL toggle playback on Deck A.
2. WHEN the Play button (note 0x0B) is pressed on channel 1, THE MIDI_Mapper SHALL toggle playback on Deck B.
3. WHEN the Cue button (note 0x0C) is pressed on channel 0, THE MIDI_Mapper SHALL trigger the cue function on Deck A.
4. WHEN the Cue button (note 0x0C) is pressed on channel 1, THE MIDI_Mapper SHALL trigger the cue function on Deck B.
5. WHEN the Sync button (note 0x58) is pressed on channel 0, THE MIDI_Mapper SHALL trigger harmonic sync on Deck A to Deck B.
6. WHEN the Sync button (note 0x58) is pressed on channel 1, THE MIDI_Mapper SHALL trigger harmonic sync on Deck B to Deck A.
7. WHEN playback state changes on a deck, THE LED_Manager SHALL send a MIDI note-on message to the Play button LED to reflect the current play/pause state.

### Requirement 3: Mixer Control Mapping

**User Story:** As a DJ, I want the volume faders, crossfader, EQ knobs, trim knobs, and filter knobs on my DDJ-SB3 to control the mixer, so that I can blend and shape audio using physical controls.

#### Acceptance Criteria

1. WHEN the volume fader (CC 0x13) on channel 0 changes, THE MIDI_Mapper SHALL set the volume of Deck A proportionally to the fader value (0–127 mapped to 0.0–1.0).
2. WHEN the volume fader (CC 0x13) on channel 1 changes, THE MIDI_Mapper SHALL set the volume of Deck B proportionally to the fader value.
3. WHEN the crossfader (CC 0x1F on channel 0) changes, THE MIDI_Mapper SHALL set the crossfader position proportionally to the value (0 = full Deck A, 127 = full Deck B).
4. WHEN the EQ HI knob (CC 0x07) on channel 0 changes, THE MIDI_Mapper SHALL set the high EQ band of Deck A proportionally (0–127 mapped to -26 dB to +6 dB).
5. WHEN the EQ MID knob (CC 0x0B) on channel 0 changes, THE MIDI_Mapper SHALL set the mid EQ band of Deck A proportionally (0–127 mapped to -26 dB to +6 dB).
6. WHEN the EQ LOW knob (CC 0x0F) on channel 0 changes, THE MIDI_Mapper SHALL set the low EQ band of Deck A proportionally (0–127 mapped to -26 dB to +6 dB).
7. WHEN the EQ HI knob (CC 0x07) on channel 1 changes, THE MIDI_Mapper SHALL set the high EQ band of Deck B proportionally.
8. WHEN the EQ MID knob (CC 0x0B) on channel 1 changes, THE MIDI_Mapper SHALL set the mid EQ band of Deck B proportionally.
9. WHEN the EQ LOW knob (CC 0x0F) on channel 1 changes, THE MIDI_Mapper SHALL set the low EQ band of Deck B proportionally.
10. WHEN the Trim knob (CC 0x04) on channel 0 changes, THE MIDI_Mapper SHALL set the input gain of Deck A proportionally (0–127 mapped to -12 dB to +12 dB).
11. WHEN the Trim knob (CC 0x04) on channel 1 changes, THE MIDI_Mapper SHALL set the input gain of Deck B proportionally.
12. WHEN the Filter knob (CC 0x17) on channel 0 changes, THE MIDI_Mapper SHALL set the filter cut position of Deck A proportionally (0–127 mapped to 0.0–1.0).
13. WHEN the Filter knob (CC 0x17) on channel 1 changes, THE MIDI_Mapper SHALL set the filter cut position of Deck B proportionally.

### Requirement 4: Tempo Slider and Jog Wheel Mapping

**User Story:** As a DJ, I want the tempo sliders and jog wheels on my DDJ-SB3 to control pitch and scratching, so that I can beatmatch and scratch using the physical controls.

#### Acceptance Criteria

1. WHEN the Tempo slider (CC 0x00 with fine CC 0x20) on channel 0 changes, THE MIDI_Mapper SHALL set the pitch of Deck A using the 14-bit combined value mapped to the range -8% to +8%.
2. WHEN the Tempo slider (CC 0x00 with fine CC 0x20) on channel 1 changes, THE MIDI_Mapper SHALL set the pitch of Deck B using the 14-bit combined value mapped to the range -8% to +8%.
3. WHEN the jog wheel rotation (CC 0x22) on channel 0 sends a value, THE MIDI_Mapper SHALL nudge Deck A forward or backward proportionally to the rotation delta (values 1–63 for forward, 65–127 for backward).
4. WHEN the jog wheel rotation (CC 0x22) on channel 1 sends a value, THE MIDI_Mapper SHALL nudge Deck B forward or backward proportionally to the rotation delta.
5. WHILE the jog wheel touch sensor (CC 0x21) on channel 0 indicates touch (value > 0), THE MIDI_Mapper SHALL apply scratch sensitivity to jog wheel rotation on Deck A.
6. WHILE the jog wheel touch sensor (CC 0x21) on channel 1 indicates touch (value > 0), THE MIDI_Mapper SHALL apply scratch sensitivity to jog wheel rotation on Deck B.

### Requirement 5: Library Navigation and Track Loading

**User Story:** As a DJ, I want to use the Browse encoder and Load buttons on my DDJ-SB3 to navigate my music library and load tracks, so that I can select music without touching the computer.

#### Acceptance Criteria

1. WHEN the Browse encoder (CC 0x40 on channel 0) is rotated clockwise (value 1–63), THE MIDI_Mapper SHALL scroll the browser panel track list down by one item per tick.
2. WHEN the Browse encoder (CC 0x40 on channel 0) is rotated counter-clockwise (value 65–127), THE MIDI_Mapper SHALL scroll the browser panel track list up by one item per tick.
3. WHEN the Browse encoder is pressed (note-on event), THE MIDI_Mapper SHALL select the currently highlighted track in the browser panel.
4. WHEN the Load button (note 0x46) on channel 0 is pressed, THE MIDI_Mapper SHALL load the currently selected track from the browser panel into Deck A.
5. WHEN the Load button (note 0x46) on channel 1 is pressed, THE MIDI_Mapper SHALL load the currently selected track from the browser panel into Deck B.

### Requirement 6: Headphone Cue Mapping

**User Story:** As a DJ, I want the headphone cue buttons on my DDJ-SB3 to toggle pre-fader listen for each deck, so that I can preview tracks in my headphones.

#### Acceptance Criteria

1. WHEN the headphone cue button on channel 0 is pressed, THE MIDI_Mapper SHALL toggle the PFL (pre-fader listen) state for Deck A.
2. WHEN the headphone cue button on channel 1 is pressed, THE MIDI_Mapper SHALL toggle the PFL (pre-fader listen) state for Deck B.
3. WHEN the PFL state changes on a deck, THE LED_Manager SHALL send a MIDI message to the headphone cue button LED to reflect the current PFL state.

### Requirement 7: Shift Button Secondary Functions

**User Story:** As a DJ, I want the Shift button on my DDJ-SB3 to enable secondary functions for controls, so that I can access additional features from the same physical buttons.

#### Acceptance Criteria

1. WHILE the Shift button (note 0x3F) on channel 0 is held, THE MIDI_Mapper SHALL route Deck A control messages to their secondary function handlers.
2. WHILE the Shift button (note 0x3F) on channel 1 is held, THE MIDI_Mapper SHALL route Deck B control messages to their secondary function handlers.
3. WHEN the Shift button is released, THE MIDI_Mapper SHALL revert to primary function routing for the corresponding deck.

### Requirement 8: Hot Cue Set and Jump

**User Story:** As a DJ, I want to set hot cue points by pressing empty performance pads and jump to them by pressing set pads, so that I can quickly navigate to key moments in a track.

#### Acceptance Criteria

1. WHILE the Pad_Mode_Manager is in Hot Cue mode, WHEN a Performance_Pad (notes 0x00–0x07) with no hot cue assigned is pressed on channel 0, THE Hot_Cue_Manager SHALL store the current playback position of Deck A as a hot cue for that pad index.
2. WHILE the Pad_Mode_Manager is in Hot Cue mode, WHEN a Performance_Pad with no hot cue assigned is pressed on channel 1, THE Hot_Cue_Manager SHALL store the current playback position of Deck B as a hot cue for that pad index.
3. WHILE the Pad_Mode_Manager is in Hot Cue mode, WHEN a Performance_Pad with an existing hot cue is pressed on channel 0, THE Hot_Cue_Manager SHALL seek Deck A to the stored hot cue position and start playback.
4. WHILE the Pad_Mode_Manager is in Hot Cue mode, WHEN a Performance_Pad with an existing hot cue is pressed on channel 1, THE Hot_Cue_Manager SHALL seek Deck B to the stored hot cue position and start playback.
5. THE Hot_Cue_Manager SHALL support 8 independent hot cue points per deck, one for each Performance_Pad.

### Requirement 9: Hot Cue Deletion

**User Story:** As a DJ, I want to delete hot cue points using Shift + pad, so that I can reassign cue points to different positions.

#### Acceptance Criteria

1. WHILE the Shift button is held AND the Pad_Mode_Manager is in Hot Cue mode, WHEN a Performance_Pad with an existing hot cue is pressed on channel 0, THE Hot_Cue_Manager SHALL delete the hot cue for that pad index on Deck A.
2. WHILE the Shift button is held AND the Pad_Mode_Manager is in Hot Cue mode, WHEN a Performance_Pad with an existing hot cue is pressed on channel 1, THE Hot_Cue_Manager SHALL delete the hot cue for that pad index on Deck B.
3. WHEN a hot cue is deleted, THE Hot_Cue_Manager SHALL remove the corresponding waveform marker and update the pad LED to off.

### Requirement 10: Hot Cue Persistence

**User Story:** As a DJ, I want my hot cue points to be saved and restored when I reload a track, so that I do not lose my cue points between sessions.

#### Acceptance Criteria

1. WHEN a hot cue is set or deleted, THE Hot_Cue_Store SHALL save the hot cue data for the current track to a JSON file on disk, keyed by a unique track identifier derived from the file path.
2. WHEN a track is loaded into a deck, THE Hot_Cue_Store SHALL load any previously saved hot cue data for that track and restore the hot cue points.
3. THE Hot_Cue_Store SHALL store each hot cue as an object containing the pad index, position in seconds, and assigned color.
4. IF the hot cue data file is missing or corrupted, THEN THE Hot_Cue_Store SHALL treat the track as having no saved hot cues and log a warning.

### Requirement 11: Hot Cue Waveform Markers

**User Story:** As a DJ, I want to see visual markers on the waveform showing where my hot cues are, so that I can visually identify cue points during playback.

#### Acceptance Criteria

1. WHEN a hot cue is set on a deck, THE Waveform_Overlay SHALL render a vertical marker line at the hot cue position on both the overview and detail waveform canvases for that deck.
2. THE Waveform_Overlay SHALL assign each of the 8 hot cue pads a distinct color from a predefined palette: pad 1 = red, pad 2 = orange, pad 3 = yellow, pad 4 = green, pad 5 = cyan, pad 6 = blue, pad 7 = purple, pad 8 = pink.
3. WHEN a hot cue is deleted, THE Waveform_Overlay SHALL remove the corresponding marker from the waveform canvases.
4. THE Waveform_Overlay SHALL render a small label (pad number) above each hot cue marker line.

### Requirement 12: Hot Cue LED Feedback

**User Story:** As a DJ, I want the performance pad LEDs on my DDJ-SB3 to light up when a hot cue is set, so that I can see which pads have cue points assigned.

#### Acceptance Criteria

1. WHEN a hot cue is set on pad index N for Deck A, THE LED_Manager SHALL send a MIDI note-on message for note N on channel 0 with the velocity corresponding to the hot cue color.
2. WHEN a hot cue is set on pad index N for Deck B, THE LED_Manager SHALL send a MIDI note-on message for note N on channel 1 with the velocity corresponding to the hot cue color.
3. WHEN a hot cue is deleted from pad index N, THE LED_Manager SHALL send a MIDI note-off message for note N on the corresponding channel to turn off the LED.
4. WHEN a track is loaded and hot cues are restored, THE LED_Manager SHALL update all pad LEDs to reflect the restored hot cue states.

### Requirement 13: Performance Pad Mode Switching

**User Story:** As a DJ, I want to switch between Hot Cue, Loop, and FX modes on the performance pads, so that I can use the pads for different functions during a set.

#### Acceptance Criteria

1. THE Pad_Mode_Manager SHALL default to Hot Cue mode when the application starts.
2. WHEN the Shift button is held and a designated mode-switch pad is pressed, THE Pad_Mode_Manager SHALL cycle the pad mode for the corresponding deck through the sequence: Hot Cue → Loop → FX → Hot Cue.
3. WHEN the pad mode changes, THE LED_Manager SHALL update all 8 pad LEDs to reflect the new mode state.
4. WHEN the pad mode changes, THE Pad_Mode_Manager SHALL emit a mode change event so the UI can display the current mode.

### Requirement 14: Loop Pad Mode

**User Story:** As a DJ, I want the performance pads to trigger different loop sizes when in Loop mode, so that I can quickly set loops of various lengths.

#### Acceptance Criteria

1. WHILE the Pad_Mode_Manager is in Loop mode, WHEN Performance_Pad 0 is pressed, THE MIDI_Mapper SHALL trigger an auto-loop of 1/4 beat on the corresponding deck.
2. WHILE the Pad_Mode_Manager is in Loop mode, WHEN Performance_Pad 1 is pressed, THE MIDI_Mapper SHALL trigger an auto-loop of 1/2 beat on the corresponding deck.
3. WHILE the Pad_Mode_Manager is in Loop mode, WHEN Performance_Pad 2 is pressed, THE MIDI_Mapper SHALL trigger an auto-loop of 1 beat on the corresponding deck.
4. WHILE the Pad_Mode_Manager is in Loop mode, WHEN Performance_Pad 3 is pressed, THE MIDI_Mapper SHALL trigger an auto-loop of 2 beats on the corresponding deck.
5. WHILE the Pad_Mode_Manager is in Loop mode, WHEN Performance_Pad 4 is pressed, THE MIDI_Mapper SHALL trigger an auto-loop of 4 beats on the corresponding deck.
6. WHILE the Pad_Mode_Manager is in Loop mode, WHEN Performance_Pad 5 is pressed, THE MIDI_Mapper SHALL trigger an auto-loop of 8 beats on the corresponding deck.
7. WHILE the Pad_Mode_Manager is in Loop mode, WHEN Performance_Pad 6 is pressed, THE MIDI_Mapper SHALL trigger an auto-loop of 16 beats on the corresponding deck.
8. WHILE the Pad_Mode_Manager is in Loop mode, WHEN Performance_Pad 7 is pressed, THE MIDI_Mapper SHALL toggle the active loop on or off on the corresponding deck.

### Requirement 15: FX Pad Mode

**User Story:** As a DJ, I want the performance pads to trigger effects when in FX mode, so that I can apply creative effects during a performance.

#### Acceptance Criteria

1. WHILE the Pad_Mode_Manager is in FX mode, WHEN a Performance_Pad is pressed, THE MIDI_Mapper SHALL activate the effect assigned to that pad index on the corresponding deck.
2. WHILE the Pad_Mode_Manager is in FX mode, WHEN a Performance_Pad is released, THE MIDI_Mapper SHALL deactivate the effect assigned to that pad index on the corresponding deck.
3. THE Pad_Mode_Manager SHALL assign the following effects to pads in FX mode: pad 0 = echo, pad 1 = reverb, pad 2 = flanger, pad 3 = phaser, pad 4 = delay, pad 5 = bitcrusher, pad 6 = filter-lp, pad 7 = filter-hp.
4. WHILE an effect is active via a Performance_Pad, THE LED_Manager SHALL illuminate the corresponding pad LED.

### Requirement 16: MIDI Value Mapping Accuracy

**User Story:** As a DJ, I want all MIDI control values to be accurately mapped to application parameter ranges, so that the physical controls feel responsive and predictable.

#### Acceptance Criteria

1. THE MIDI_Mapper SHALL map 7-bit CC values (0–127) to application parameter ranges using linear interpolation with the formula: `appValue = minRange + (ccValue / 127) * (maxRange - minRange)`.
2. THE MIDI_Mapper SHALL map 14-bit CC values (0–16383) to application parameter ranges using linear interpolation with the formula: `appValue = minRange + (combinedValue / 16383) * (maxRange - minRange)`.
3. THE MIDI_Mapper SHALL interpret jog wheel rotation CC values as signed: values 1–63 as positive (forward) and values 65–127 as negative (backward, computed as value - 128).
4. THE MIDI_Mapper SHALL process incoming MIDI messages within 5 milliseconds of receipt to maintain low-latency control response.

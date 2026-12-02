/**
 * App — Main renderer. Wires UI, audio engine, decks, mixer, FX, MIDI.
 */
import { AudioEngine } from '../audio/AudioEngine.js';
import { Deck } from '../audio/Deck.js';
import { FrequencyWaveform } from '../ui/FrequencyWaveform.js';
import { VUMeter } from '../ui/VUMeter.js';
import { RotaryKnob } from '../ui/RotaryKnob.js';
import { KeyDetector } from '../audio/KeyDetector.js';
import { BrowserPanel } from '../ui/BrowserPanel.js';
import { Fader } from '../ui/Fader.js';
import { ControllerDetector } from '../midi/ControllerDetector.js';
import { MidiMapper } from '../midi/MidiMapper.js';
import { LedManager } from '../midi/LedManager.js';
import { PadModeManager, MODE_LABELS } from '../midi/PadModeManager.js';
import { HotCueManager } from '../midi/HotCueManager.js';
import { BeatJumpEngine } from '../audio/BeatJumpEngine.js';
import { ScratchEngine } from '../audio/ScratchEngine.js';
import { SlipEngine } from '../audio/SlipEngine.js';
import { SamplerEngine } from '../audio/SamplerEngine.js';
import { SlicerEngine } from '../audio/SlicerEngine.js';
import { TransitionAssistant } from '../audio/TransitionAssistant.js';

// ── State ──
let engine, deckA, deckB;
let wfA, wfB;
let vuA, vuB, vuMaster;
let knobs = {};
let faderVolA, faderVolB, faderCross;
let started = false;
let browserPanel = null;

// ── MIDI subsystem ──
let controllerDetector, midiMapper, ledManager, padModeManager, hotCueManager;
let beatJumpEngine;
let scratchEngine;
let slipEngine;
let samplerEngine;
let slicerEngine;
let transitionAssistant;

const $ = (id) => document.getElementById(id);

// ── Bootstrap ──
async function boot() {
  if (started) return;
  engine = new AudioEngine();
  await engine.init();
  deckA = new Deck(engine, 'a');
  deckB = new Deck(engine, 'b');
  wfA = new FrequencyWaveform($('waveform-a'), $('waveform-detail-a'));
  wfB = new FrequencyWaveform($('waveform-b'), $('waveform-detail-b'));
  vuA = new VUMeter($('vu-a'), 'vertical');
  vuB = new VUMeter($('vu-b'), 'vertical');
  vuMaster = new VUMeter($('vu-master'), 'horizontal');
  loop();
  started = true;

  // Wire MIDI modules that depend on audio engine (sampler, slicer, etc.)
  if (samplerEngine) {
    samplerEngine._engine = engine;
    samplerEngine.loadConfig();
  }
  if (slicerEngine) {
    slicerEngine._engine = engine;
  }
}

document.addEventListener('click', () => {
  if (!started) boot();
  if (engine?.ctx?.state === 'suspended') engine.ctx.resume();
}, { once: false });

// ═══════════════════════════════════════════
//  MIDI SUBSYSTEM WIRING
// ═══════════════════════════════════════════

function initMidi() {
  // Create MIDI modules
  controllerDetector = new ControllerDetector();
  ledManager = new LedManager();
  midiMapper = new MidiMapper(controllerDetector);
  padModeManager = new PadModeManager();
  hotCueManager = new HotCueManager(ledManager);

  // ── Controller detection events → LED manager + status indicator ──
  controllerDetector.addEventListener('connected', (e) => {
    const { output } = e.detail;
    ledManager.setOutput(output);
    const dot = document.querySelector('#midi-status .midi-dot');
    if (dot) dot.classList.add('on');
  });

  controllerDetector.addEventListener('disconnected', () => {
    ledManager.setOutput(null);
    const dot = document.querySelector('#midi-status .midi-dot');
    if (dot) dot.classList.remove('on');
  });

  // Start detection
  controllerDetector.init();

  // Helper: resolve deck from deckIndex (0→deckA, 1→deckB)
  const getDeck = (di) => di === 0 ? deckA : deckB;
  const getDeckId = (di) => di === 0 ? 'a' : 'b';

  // ── Transport actions ──
  midiMapper.on('deck.togglePlay', ({ deckIndex }) => {
    if (deckIndex == null) return;
    // Shift + Play → toggle slip mode
    if (midiMapper.isShiftHeld(deckIndex)) {
      if (slipEngine) {
        const active = slipEngine.toggle(getDeck(deckIndex));
        // Visual feedback: blink play button when slip is active
        const id = getDeckId(deckIndex);
        const btn = $(`play-${id}`);
        if (btn) btn.classList.toggle('slip-active', active);
      }
      return;
    }
    togglePlay(getDeckId(deckIndex));
  });

  midiMapper.on('deck.harmonicSync', ({ deckIndex }) => {
    if (deckIndex == null) return;
    sync(getDeckId(deckIndex));
  });

  // ── Mixer actions ──
  midiMapper.on('deck.setVolume', ({ deckIndex, value }) => {
    if (deckIndex == null) return;
    const deck = getDeck(deckIndex);
    deck?.setVolume(value);
    // Update canvas fader to reflect MIDI position
    const fader = deckIndex === 0 ? faderVolA : faderVolB;
    if (fader) fader.setValue(value);
  });

  midiMapper.on('mixer.crossfade', ({ value }) => {
    // Cancel auto-transition if DJ moves crossfader manually
    if (transitionAssistant && transitionAssistant.isActive()) {
      transitionAssistant.onManualCrossfade();
    }
    crossfade(value);
    if (faderCross) faderCross.setValue(value);
  });

  midiMapper.on('deck.setEQ.hi', ({ deckIndex, value }) => {
    if (deckIndex == null) return;
    getDeck(deckIndex)?.setEQ('hi', value);
    const knob = deckIndex === 0 ? knobs.hiA : knobs.hiB;
    if (knob) knob.setValue(value);
  });

  midiMapper.on('deck.setEQ.mid', ({ deckIndex, value }) => {
    if (deckIndex == null) return;
    getDeck(deckIndex)?.setEQ('mid', value);
    const knob = deckIndex === 0 ? knobs.midA : knobs.midB;
    if (knob) knob.setValue(value);
  });

  midiMapper.on('deck.setEQ.low', ({ deckIndex, value }) => {
    if (deckIndex == null) return;
    getDeck(deckIndex)?.setEQ('low', value);
    const knob = deckIndex === 0 ? knobs.lowA : knobs.lowB;
    if (knob) knob.setValue(value);
  });

  midiMapper.on('deck.setTrim', ({ deckIndex, value }) => {
    if (deckIndex == null) return;
    getDeck(deckIndex)?.setEQ('gain', value);
    const knob = deckIndex === 0 ? knobs.gainA : knobs.gainB;
    if (knob) knob.setValue(value);
  });

  midiMapper.on('deck.setFilterCut', ({ deckIndex, value }) => {
    // DDJ-SB3 sends filter on channel 0/1, so deckIndex is 0 or 1
    if (deckIndex == null) return;
    getDeck(deckIndex)?.setFilterCut(value);
    const knob = deckIndex === 0 ? knobs.filterA : knobs.filterB;
    if (knob) knob.setValue(value);
  });

  // ── Tempo and jog wheel ──
  midiMapper.on('deck.setPitch', ({ deckIndex, value }) => {
    if (deckIndex == null) return;
    const id = getDeckId(deckIndex);
    pitchChange(id, value);
    $(`pitch-${id}`).value = Math.max(-8, Math.min(8, value));
  });

  midiMapper.on('deck.jog', ({ deckIndex, value }) => {
    if (deckIndex == null) return;
    const deck = getDeck(deckIndex);
    if (!deck) return;
    // Shift+jog in beatjump mode → large jumps
    if (beatJumpEngine && padModeManager.getMode(deckIndex) === 'beatjump' && midiMapper.isShiftHeld(deckIndex)) {
      beatJumpEngine.onShiftJog(deckIndex, value);
      return;
    }
    // Outer ring: pitch bend / nudge (gentle)
    deck.nudge(value * 0.003);
  });

  // Jog platter touch surface (CC 0x23) — scratch when touch is held
  midiMapper.on('deck.jogTouch', ({ deckIndex, value }) => {
    if (deckIndex == null) return;
    const deck = getDeck(deckIndex);
    if (!deck) return;
    if (scratchEngine && scratchEngine.isActive(deckIndex)) {
      scratchEngine.processJogDelta(deck, value);
    } else {
      // Platter without touch held: nudge
      deck.nudge(value * 0.003);
    }
  });

  // ── Scratch Engine ──
  scratchEngine = new ScratchEngine();

  // ── Slip Engine ──
  slipEngine = new SlipEngine();

  // Jog touch on → activate scratch
  midiMapper.on('jog.touchOn', ({ deckIndex }) => {
    if (deckIndex == null) return;
    const deck = getDeck(deckIndex);
    if (deck?.buffer) {
      scratchEngine.activate(deck);
    }
  });

  // Jog touch off → deactivate scratch, snap back if slip active
  midiMapper.on('jog.touchOff', ({ deckIndex }) => {
    if (deckIndex == null) return;
    const deck = getDeck(deckIndex);
    if (deck) {
      scratchEngine.deactivate(deck);
      if (slipEngine.isActive(deckIndex)) {
        slipEngine.snapBack(deck);
      }
    }
  });

  // Shift + Cue → vinyl brake
  midiMapper.on('deck.cue', ({ deckIndex }) => {
    if (deckIndex == null) return;
    if (midiMapper.isShiftHeld(deckIndex)) {
      scratchEngine.vinylBrake(getDeck(deckIndex));
      return;
    }
    getDeck(deckIndex)?.cue();
  });

  // ── Browse / Load ──
  midiMapper.on('browser.scroll', ({ value }) => {
    if (!browserPanel) return;
    const localTab = browserPanel.tabs?.local;
    if (localTab && localTab.scrollBy) {
      localTab.scrollBy(value);
    }
  });

  midiMapper.on('browser.select', () => {
    if (!browserPanel) return;
    const localTab = browserPanel.tabs?.local;
    if (localTab && localTab.selectCurrent) {
      localTab.selectCurrent();
    }
  });

  midiMapper.on('deck.loadSelected', ({ deckIndex, channel }) => {
    if (!browserPanel) return;
    const localTab = browserPanel.tabs?.local;
    if (!localTab) return;
    const filePath = localTab.getSelectedTrackPath();
    if (!filePath) return;
    const id = deckIndex != null ? getDeckId(deckIndex) : (midiMapper.isShiftHeld(1) ? 'b' : 'a');
    boot().then(() => loadTrack(id, filePath));
  });

  // ── PFL (headphone cue) ──
  midiMapper.on('deck.togglePFL', ({ deckIndex }) => {
    if (deckIndex == null) return;
    const id = getDeckId(deckIndex);
    const btn = $(`pfl-${id}`);
    if (btn) btn.classList.toggle('active');
  });

  // ── Pad mode routing ──
  // Wire pad presses to PadModeManager
  midiMapper.on('pad.press', ({ deckIndex, padIndex, velocity }) => {
    padModeManager.handlePadPress(deckIndex, padIndex, velocity);
  });

  midiMapper.on('pad.release', ({ deckIndex, padIndex }) => {
    padModeManager.handlePadRelease(deckIndex, padIndex);
  });

  midiMapper.on('pad.shiftPress', ({ deckIndex, padIndex }) => {
    padModeManager.handleShiftPadPress(deckIndex, padIndex);
  });

  // Mode cycling via shift + mode button (note 0x1B)
  // The DDJ-SB3 uses shift + HOT CUE button to cycle modes
  // This is handled by the shift+pad press on a specific pad
  // For simplicity, we'll use shift+pad 0 as mode cycle trigger
  // Actually, per the design, mode switching is via Shift + designated mode-switch pad
  // We'll handle this in the MidiMapper if needed, or via a dedicated note

  // ── PadModeManager handlers ──
  padModeManager.setHotCueHandler(hotCueManager);

  // ── BeatJumpEngine ──
  beatJumpEngine = new BeatJumpEngine();
  beatJumpEngine.setDeckResolver(getDeck);
  padModeManager.setBeatJumpHandler(beatJumpEngine);

  // ── SamplerEngine ──
  // Engine may not be ready yet — pass null, will be set in boot()
  samplerEngine = new SamplerEngine(engine || { ctx: null, masterGain: null });
  padModeManager.setSamplerHandler(samplerEngine);

  // ── SlicerEngine ──
  slicerEngine = new SlicerEngine(engine || { ctx: null, masterGain: null });
  slicerEngine.setDeckResolver(getDeck);
  padModeManager.setSlicerHandler(slicerEngine);

  // ── TransitionAssistant ──
  transitionAssistant = new TransitionAssistant();

  padModeManager.setLoopHandler({
    onLoopPad(deckIndex, padIndex, size) {
      const deck = getDeck(deckIndex);
      if (!deck) return;
      if (size === 'toggle') {
        deck.toggleLoop();
      } else {
        deck.autoLoop(size);
      }
    }
  });

  padModeManager.setFxHandler({
    onFxPadPress(deckIndex, padIndex, fxType, velocity) {
      const deck = getDeck(deckIndex);
      if (!deck) return;
      deck.setEffect(fxType);
      deck.fxOn = true;
      // Velocity sensitivity: set wet/dry mix proportional to velocity
      const mix = 0.05 + ((velocity || 127) / 127) * 0.95;
      deck.setFXMix(mix);
      // Reconnect source with effect
      if (deck.isPlaying) {
        const pos = deck.getCurrentTime();
        deck.pause();
        deck.pauseOffset = pos;
        deck.play();
      }
    },
    onFxPadRelease(deckIndex, padIndex, fxType) {
      const deck = getDeck(deckIndex);
      if (!deck) return;
      deck.setEffect('none');
      deck.fxOn = false;
      if (deck.isPlaying) {
        const pos = deck.getCurrentTime();
        deck.pause();
        deck.pauseOffset = pos;
        deck.play();
      }
    }
  });

  // ── HotCueManager events ──
  hotCueManager.addEventListener('hotcuerequest', (e) => {
    const { deckIndex, padIndex } = e.detail;
    const deck = getDeck(deckIndex);
    if (!deck?.buffer) return;
    const position = deck.getCurrentTime();
    hotCueManager.setHotCue(deckIndex, padIndex, position);
    // Save to store
    if (deck._loadedFilePath) {
      hotCueManager.saveForTrack(deckIndex, deck._loadedFilePath);
    }
  });

  hotCueManager.addEventListener('hotcuejump', (e) => {
    const { deckIndex, position, velocity } = e.detail;
    const deck = getDeck(deckIndex);
    if (!deck?.buffer) return;
    deck.seek(position / deck.buffer.duration);
    if (!deck.isPlaying) deck.play();
    const id = getDeckId(deckIndex);
    $(`play-${id}`).classList.add('active');
    $(`play-icon-${id}`).textContent = '⏸';

    // Velocity sensitivity: apply temporary volume based on pad hit strength
    if (velocity < 127) {
      const vol = 0.01 + (velocity / 127) * 0.99;
      const savedVol = deck.gainNode.gain.value;
      deck.gainNode.gain.setValueAtTime(vol * savedVol, deck.ctx.currentTime);
      deck.gainNode.gain.linearRampToValueAtTime(savedVol, deck.ctx.currentTime + 0.2);
    }

    // If slip mode is active, snap back after jump
    if (slipEngine && slipEngine.isActive(deckIndex)) {
      // Don't snap back immediately — let the DJ hear the cue point
      // Snap back will happen on next scratch deactivation or manually
    }
  });

  hotCueManager.addEventListener('hotcueset', (e) => {
    const { deckIndex } = e.detail;
    const wf = deckIndex === 0 ? wfA : wfB;
    if (wf) wf.setHotCues(hotCueManager.getHotCues(deckIndex));
    // Save to store
    const deck = getDeck(deckIndex);
    if (deck?._loadedFilePath) {
      hotCueManager.saveForTrack(deckIndex, deck._loadedFilePath);
    }
  });

  hotCueManager.addEventListener('hotcuedeleted', (e) => {
    const { deckIndex } = e.detail;
    const wf = deckIndex === 0 ? wfA : wfB;
    if (wf) wf.setHotCues(hotCueManager.getHotCues(deckIndex));
    // Save to store
    const deck = getDeck(deckIndex);
    if (deck?._loadedFilePath) {
      hotCueManager.saveForTrack(deckIndex, deck._loadedFilePath);
    }
  });

  hotCueManager.addEventListener('hotcuesloaded', (e) => {
    const { deckIndex, hotCues } = e.detail;
    const wf = deckIndex === 0 ? wfA : wfB;
    if (wf) wf.setHotCues(hotCues);
  });

  // ── PadModeManager events → UI ──
  padModeManager.addEventListener('modechange', (e) => {
    const { deckIndex, mode } = e.detail;
    const id = getDeckId(deckIndex);
    const label = $(`pad-mode-${id}`);
    if (label) {
      label.textContent = MODE_LABELS[mode] || mode.toUpperCase();
    }
    // Update LED pattern for new mode
    if (ledManager) {
      const channel = deckIndex === 0 ? 7 : 8;
      const hotCues = hotCueManager ? hotCueManager.getHotCues(deckIndex) : null;
      ledManager.setModePattern(channel, mode, hotCues);
    }
  });

  // ── Loop controls from MIDI ──
  midiMapper.on('deck.loopHalf', ({ deckIndex }) => {
    if (deckIndex == null) return;
    getDeck(deckIndex)?.loopHalf();
    updateLoopSizeDisplay(getDeckId(deckIndex));
  });

  midiMapper.on('deck.loopDouble', ({ deckIndex }) => {
    if (deckIndex == null) return;
    getDeck(deckIndex)?.loopDouble();
    updateLoopSizeDisplay(getDeckId(deckIndex));
  });

  midiMapper.on('deck.toggleLoop', ({ deckIndex }) => {
    if (deckIndex == null) return;
    const id = getDeckId(deckIndex);
    const active = getDeck(deckIndex)?.toggleLoop();
    $(`loop-toggle-${id}`).classList.toggle('active', active);
  });
}

// ── UI wiring ──
document.addEventListener('DOMContentLoaded', () => {
  // Load
  $('load-a').addEventListener('click', () => pickAndLoad('a'));
  $('load-b').addEventListener('click', () => pickAndLoad('b'));

  // Transport
  $('play-a').addEventListener('click', () => togglePlay('a'));
  $('play-b').addEventListener('click', () => togglePlay('b'));
  $('cue-a').addEventListener('click', () => deckA?.cue());
  $('cue-b').addEventListener('click', () => deckB?.cue());
  $('sync-a').addEventListener('click', () => sync('a'));
  $('sync-b').addEventListener('click', () => sync('b'));

  // Waveform seek
  $('waveform-a').addEventListener('click', (e) => seekWf('a', e));
  $('waveform-b').addEventListener('click', (e) => seekWf('b', e));

  // Jog wheels
  initJog('jog-a', 'a');
  initJog('jog-b', 'b');

  // Pitch
  $('pitch-a').addEventListener('input', (e) => pitchChange('a', e.target.value));
  $('pitch-b').addEventListener('input', (e) => pitchChange('b', e.target.value));

  // ── MIXER STRIP CONTROLS (Rotary Knobs) ──

  // Gain knobs
  knobs.gainA = new RotaryKnob($('knob-gain-a'), { min: -12, max: 12, value: 0, step: 0.5, defaultValue: 0, accentColor: '#00ccff' });
  knobs.gainA.onChange = (v) => deckA?.setEQ('gain', v);
  knobs.gainB = new RotaryKnob($('knob-gain-b'), { min: -12, max: 12, value: 0, step: 0.5, defaultValue: 0, accentColor: '#ff3388' });
  knobs.gainB.onChange = (v) => deckB?.setEQ('gain', v);

  const eqOpts = { min: -26, max: 6, value: 0, step: 0.5, defaultValue: 0 };
  ['hi','mid','low'].forEach(band => {
    knobs[`${band}A`] = new RotaryKnob($(`knob-${band}-a`), { ...eqOpts, accentColor: '#00ccff' });
    knobs[`${band}A`].onChange = (v) => deckA?.setEQ(band, v);
    knobs[`${band}B`] = new RotaryKnob($(`knob-${band}-b`), { ...eqOpts, accentColor: '#ff3388' });
    knobs[`${band}B`].onChange = (v) => deckB?.setEQ(band, v);

    $(`kill-${band}-a`).addEventListener('click', () => {
      const killed = deckA?.toggleKill(band);
      $(`kill-${band}-a`).classList.toggle('active', killed);
    });
    $(`kill-${band}-b`).addEventListener('click', () => {
      const killed = deckB?.toggleKill(band);
      $(`kill-${band}-b`).classList.toggle('active', killed);
    });
  });

  knobs.filterA = new RotaryKnob($('knob-filter-a'), { min: 0, max: 1, value: 0.5, step: 0.01, defaultValue: 0.5, accentColor: '#00ccff' });
  knobs.filterA.onChange = (v) => deckA?.setFilterCut(v);
  knobs.filterB = new RotaryKnob($('knob-filter-b'), { min: 0, max: 1, value: 0.5, step: 0.01, defaultValue: 0.5, accentColor: '#ff3388' });
  knobs.filterB.onChange = (v) => deckB?.setFilterCut(v);

  // Color FX select
  $('fx-sel-a').addEventListener('change', (e) => {
    const v = e.target.value;
    if (v === 'none') { deckA?.setEffect('none'); }
    else { deckA?.setEffect(v); deckA?.toggleFX(); }
  });
  $('fx-sel-b').addEventListener('change', (e) => {
    const v = e.target.value;
    if (v === 'none') { deckB?.setEffect('none'); }
    else { deckB?.setEffect(v); deckB?.toggleFX(); }
  });

  // Volume faders (canvas-based)
  faderVolA = new Fader($('fader-vol-a'), 'vertical', { min: 0, max: 1, value: 0.8, ticks: ['-∞', '', '-20', '', '-10', '', '-5', '', '0'] });
  faderVolA.onChange = (v) => deckA?.setVolume(v);
  faderVolB = new Fader($('fader-vol-b'), 'vertical', { min: 0, max: 1, value: 0.8, ticks: ['-∞', '', '-20', '', '-10', '', '-5', '', '0'] });
  faderVolB.onChange = (v) => deckB?.setVolume(v);

  // Master
  $('master-volume').addEventListener('input', (e) => engine?.setMasterVolume(+e.target.value));

  // PFL
  $('pfl-a').addEventListener('click', () => $('pfl-a').classList.toggle('active'));
  $('pfl-b').addEventListener('click', () => $('pfl-b').classList.toggle('active'));

  // Crossfader (canvas-based)
  faderCross = new Fader($('fader-crossfader'), 'horizontal', { min: 0, max: 1, value: 0.5 });
  faderCross.onChange = (v) => {
    // Cancel auto-transition if DJ moves crossfader manually
    if (transitionAssistant && transitionAssistant.isActive()) {
      transitionAssistant.onManualCrossfade();
    }
    crossfade(v);
  };

  // Master Play
  $('master-play').addEventListener('click', () => masterPlay());

  // Auto-DJ
  $('auto-dj-btn').addEventListener('click', () => {
    if (!transitionAssistant) return;
    if (transitionAssistant.isActive()) {
      transitionAssistant.cancel();
      $('auto-dj-btn').classList.remove('active');
      return;
    }
    // Determine which deck is playing (from) and which to transition to
    const fromDeck = deckA?.isPlaying ? deckA : (deckB?.isPlaying ? deckB : null);
    const toDeck = fromDeck === deckA ? deckB : deckA;
    if (!fromDeck || !toDeck?.buffer) return;
    const bars = parseInt($('auto-dj-bars').value) || 16;
    transitionAssistant.start(fromDeck, toDeck, bars, (progress) => {
      crossfade(progress);
      if (faderCross) faderCross.setValue(progress);
    });
    $('auto-dj-btn').classList.add('active');
    // Update UI on completion
    transitionAssistant.addEventListener('transitioncomplete', () => {
      $('auto-dj-btn').classList.remove('active');
      // Update play button states
      if (!deckA?.isPlaying) { $('play-a').classList.remove('active'); $('play-icon-a').textContent = '▶'; }
      if (deckA?.isPlaying) { $('play-a').classList.add('active'); $('play-icon-a').textContent = '⏸'; }
      if (!deckB?.isPlaying) { $('play-b').classList.remove('active'); $('play-icon-b').textContent = '▶'; }
      if (deckB?.isPlaying) { $('play-b').classList.add('active'); $('play-icon-b').textContent = '⏸'; }
    }, { once: true });
    transitionAssistant.addEventListener('transitioncancel', () => {
      $('auto-dj-btn').classList.remove('active');
    }, { once: true });
  });

  // Pitch double-click reset
  ['pitch-a','pitch-b'].forEach(id => {
    $(id).addEventListener('dblclick', (e) => { e.target.value = 0; e.target.dispatchEvent(new Event('input')); });
  });

  // Drag & drop
  initDrop('waveform-wrap-a', 'a');
  initDrop('waveform-wrap-b', 'b');

  // Keyboard shortcuts
  document.addEventListener('keydown', onKey);

  // Key adjustment arrows
  $('key-up-a').addEventListener('click', () => shiftKey('a', 1));
  $('key-down-a').addEventListener('click', () => shiftKey('a', -1));
  $('key-up-b').addEventListener('click', () => shiftKey('b', 1));
  $('key-down-b').addEventListener('click', () => shiftKey('b', -1));

  // Key match buttons
  $('key-match-a').addEventListener('click', () => matchKey('a'));
  $('key-match-b').addEventListener('click', () => matchKey('b'));

  // ── WAVEFORM MODE SELECTORS (shared bar applies to both decks) ──
  document.querySelectorAll('.wf-mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mode;
      if (wfA) wfA.setMode(mode);
      if (wfB) wfB.setMode(mode);
      document.querySelectorAll('.wf-mode-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  document.querySelectorAll('.wf-color-sel').forEach(sel => {
    sel.addEventListener('change', (e) => {
      if (wfA) wfA.setColorScheme(e.target.value);
      if (wfB) wfB.setColorScheme(e.target.value);
    });
  });

  document.querySelectorAll('.wf-grid-cb').forEach(cb => {
    cb.addEventListener('change', (e) => {
      if (wfA) wfA.setGridlines(e.target.checked);
      if (wfB) wfB.setGridlines(e.target.checked);
    });
  });

  // ── LOOP CONTROLS ──
  ['a','b'].forEach(id => {
    const deck = () => id === 'a' ? deckA : deckB;

    // Loop IN / OUT
    $(`loop-in-${id}`).addEventListener('click', () => {
      deck()?.setLoopIn();
      $(`loop-in-${id}`).classList.add('active');
    });
    $(`loop-out-${id}`).addEventListener('click', () => {
      deck()?.setLoopOut();
      $(`loop-out-${id}`).classList.add('active');
      $(`loop-toggle-${id}`).classList.toggle('active', deck()?.loopActive);
    });

    // Toggle loop
    $(`loop-toggle-${id}`).addEventListener('click', () => {
      const active = deck()?.toggleLoop();
      $(`loop-toggle-${id}`).classList.toggle('active', active);
      if (!active) {
        $(`loop-in-${id}`).classList.remove('active');
        $(`loop-out-${id}`).classList.remove('active');
      }
    });

    // Half / Double
    $(`loop-half-${id}`).addEventListener('click', () => {
      deck()?.loopHalf();
      updateLoopSizeDisplay(id);
    });
    $(`loop-double-${id}`).addEventListener('click', () => {
      deck()?.loopDouble();
      updateLoopSizeDisplay(id);
    });

    // Loop Roll toggle
    $(`loop-roll-${id}`).addEventListener('click', () => {
      const roll = deck()?.toggleLoopRoll();
      $(`loop-roll-${id}`).classList.toggle('active', roll);
    });

    // Direct loop buttons (1/4, 1/2, 1, 2, 4, 8, 16)
    document.querySelectorAll(`.btn-loop-d[data-deck="${id}"]`).forEach(btn => {
      btn.addEventListener('click', () => {
        const beats = parseFloat(btn.dataset.beats);
        const d = deck();
        if (!d) return;
        if (d.loopRollMode) {
          d.loopRollStart(beats);
        } else {
          d.autoLoop(beats);
        }
        $(`loop-toggle-${id}`).classList.add('active');
        updateLoopSizeDisplay(id);
        // Highlight active button
        document.querySelectorAll(`.btn-loop-d[data-deck="${id}"]`).forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });
  });

  // ── BROWSER PANEL (init immediately, no need to wait for audio boot) ──
  const bpEl = document.getElementById('browser-panel');
  if (bpEl) {
    browserPanel = new BrowserPanel(bpEl);
    browserPanel.setLoadHandler((deckId, filePath) => {
      // Boot audio engine if needed, then load track
      boot().then(() => loadTrack(deckId, filePath));
    });
    browserPanel.init();
  }

  // ── MIDI subsystem (init immediately, doesn't need audio engine) ──
  initMidi();
});

// ── Load track ──
async function pickAndLoad(id) {
  await boot();
  const filePath = await window.api.openAudioFile();
  if (!filePath) return;
  await loadTrack(id, filePath);
}

async function loadTrack(id, filePath) {
  await boot();
  const deck = id === 'a' ? deckA : deckB;
  const other = id === 'a' ? deckB : deckA;
  const wf = id === 'a' ? wfA : wfB;
  $(`track-name-${id}`).textContent = 'Cargando...';
  try {
    const result = await window.api.readAudioFile(filePath);
    if (!result) { $(`track-name-${id}`).textContent = 'Error al leer'; return; }
    const info = await deck.loadFromBuffer(result.data, result.name);
    deck._loadedFilePath = filePath; // Store for stem separation
    $(`track-name-${id}`).textContent = info.trackName;
    $(`bpm-${id}`).textContent = info.bpm.toFixed(1);
    $(`time-${id}`).textContent = fmt(deck.pauseOffset);
    $(`remain-${id}`).textContent = '-' + fmt(info.duration - deck.pauseOffset);
    $(`pitch-${id}`).value = 0;
    $(`pitch-val-${id}`).textContent = '0.0%';

    // Show detected key & Camelot code
    if (info.key) {
      $(`key-${id}`).textContent = info.key.label;
      $(`camelot-${id}`).textContent = info.key.camelot;
    }

    // Load artwork and metadata from ID3 tags
    try {
      const meta = await window.api.getMetadata(filePath);
      if (meta) {
        if (meta.artwork) {
          $(`artwork-${id}`).src = meta.artwork;
          $(`artwork-${id}`).classList.add('visible');
        } else {
          $(`artwork-${id}`).classList.remove('visible');
        }
        // Use ID3 title/artist if available
        if (meta.title) $(`track-name-${id}`).textContent = meta.title;
        if (meta.artist) $(`track-artist-${id}`).textContent = meta.artist;
      }
    } catch (_e) {
      $(`artwork-${id}`).classList.remove('visible');
    }

    wf.analyze(deck.buffer);

    // Load hot cues from store
    const deckIndex = id === 'a' ? 0 : 1;
    if (hotCueManager) {
      await hotCueManager.loadForTrack(deckIndex, filePath);
      wf.setHotCues(hotCueManager.getHotCues(deckIndex));
    }

    // Auto sync: match BPM + key + phase to the other deck if it has a track loaded
    if (other?.buffer && other?.bpm) {
      deck.harmonicSyncTo(other);
      updateSyncUI(id, deck);
    }

    updateKeyCompat();

  } catch (err) {
    console.error('Error loading track:', err);
    $(`track-name-${id}`).textContent = 'Error al cargar';
  }
}

// ── Drag & Drop ──
function initDrop(wrapId, deckId) {
  const el = $(wrapId);
  el.addEventListener('dragover', (e) => { e.preventDefault(); el.style.outline = '2px solid ' + (deckId === 'a' ? '#00ccff' : '#ff3388'); });
  el.addEventListener('dragleave', () => { el.style.outline = 'none'; });
  el.addEventListener('drop', async (e) => {
    e.preventDefault(); el.style.outline = 'none';
    // Check for track path from browser panel drag
    const trackPath = e.dataTransfer.getData('application/x-dj-track');
    if (trackPath) { await loadTrack(deckId, trackPath); return; }
    const file = e.dataTransfer.files[0];
    if (!file) return;
    if (file.path) { await loadTrack(deckId, file.path); }
    else { await loadTrackFromFile(deckId, file); }
  });
}

async function loadTrackFromFile(id, file) {
  await boot();
  const deck = id === 'a' ? deckA : deckB;
  const wf = id === 'a' ? wfA : wfB;
  $(`track-name-${id}`).textContent = 'Cargando...';
  try {
    const ab = await file.arrayBuffer();
    const info = await deck.loadFromBuffer(ab, file.name);
    $(`track-name-${id}`).textContent = info.trackName;
    $(`bpm-${id}`).textContent = info.bpm.toFixed(1);
    $(`time-${id}`).textContent = fmt(deck.pauseOffset);
    $(`remain-${id}`).textContent = '-' + fmt(info.duration - deck.pauseOffset);
    $(`pitch-${id}`).value = 0;
    $(`pitch-val-${id}`).textContent = '0.0%';
    wf.analyze(deck.buffer);
  } catch (err) { console.error(err); $(`track-name-${id}`).textContent = 'Error'; }
}

// ── Transport ──
function togglePlay(id) {
  const deck = id === 'a' ? deckA : deckB;
  const other = id === 'a' ? deckB : deckA;
  if (!deck) return;

  const playing = deck.togglePlay();
  $(`play-${id}`).classList.toggle('active', playing);
  $(`play-icon-${id}`).textContent = playing ? '⏸' : '▶';

  // When starting playback and other deck is playing, sync tempo + phase
  if (playing && other?.isPlaying && other?.bpm && deck?.bpm) {
    // Match tempo first
    const ratio = other.bpm / deck.originalBPM;
    deck.setPitch((ratio - 1) * 100);
    updateSyncUI(id, deck);
    // Then align phase
    deck._alignPhase(other);
  }
}

function sync(id) {
  const deck = id === 'a' ? deckA : deckB;
  const other = id === 'a' ? deckB : deckA;
  if (!deck || !other) return;

  deck.harmonicSyncTo(other);
  updateSyncUI(id, deck);

  const btn = $(`sync-${id}`);
  btn.classList.add('active');
  setTimeout(() => btn.classList.remove('active'), 500);
  updateKeyCompat();
}

function seekWf(id, e) {
  const deck = id === 'a' ? deckA : deckB;
  if (!deck?.buffer) return;
  const rect = e.target.getBoundingClientRect();
  deck.seek((e.clientX - rect.left) / rect.width);
}

function initJog(jogId, deckId) {
  const jog = $(jogId);
  let dragging = false, lastA = 0, rot = 0;
  const angle = (e) => { const r = jog.getBoundingClientRect(); return Math.atan2(e.clientY-r.top-r.height/2, e.clientX-r.left-r.width/2); };
  jog.addEventListener('mousedown', (e) => { dragging = true; lastA = angle(e); });
  document.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const a = angle(e); let d = a - lastA;
    if (d > Math.PI) d -= 2*Math.PI; if (d < -Math.PI) d += 2*Math.PI;
    rot += d; jog.style.transform = `rotate(${rot}rad)`;
    (deckId === 'a' ? deckA : deckB)?.nudge(d * 0.3); lastA = a;
  });
  document.addEventListener('mouseup', () => { dragging = false; });
}

function pitchChange(id, val) {
  const v = parseFloat(val);
  (id === 'a' ? deckA : deckB)?.setPitch(v);
  $(`pitch-val-${id}`).textContent = (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
  const deck = id === 'a' ? deckA : deckB;
  if (deck) $(`bpm-${id}`).textContent = deck.bpm.toFixed(1);
}

function crossfade(v) {
  if (!deckA || !deckB) return;
  deckA.setCross(Math.cos(v * Math.PI / 2));
  deckB.setCross(Math.sin(v * Math.PI / 2));
}

function masterPlay() {
  if (!deckA?.buffer && !deckB?.buffer) return;

  const bothPlaying = deckA?.isPlaying && deckB?.isPlaying;

  if (bothPlaying) {
    // Stop both
    if (deckA?.isPlaying) { deckA.pause(); $('play-a').classList.remove('active'); $('play-icon-a').textContent = '▶'; }
    if (deckB?.isPlaying) { deckB.pause(); $('play-b').classList.remove('active'); $('play-icon-b').textContent = '▶'; }
    $('master-play').classList.remove('active');
    $('master-play-icon').textContent = '▶▶';
  } else {
    // Sync B to A (or A to B) before playing
    if (deckA?.buffer && deckB?.buffer) {
      deckB.harmonicSyncTo(deckA);
      updateSyncUI('b', deckB);
    }
    // Play both
    if (deckA?.buffer && !deckA.isPlaying) { deckA.play(); $('play-a').classList.add('active'); $('play-icon-a').textContent = '⏸'; }
    if (deckB?.buffer && !deckB.isPlaying) {
      deckB.play();
      // Align phase right after starting
      if (deckA?.isPlaying) deckB._alignPhase(deckA);
      $('play-b').classList.add('active');
      $('play-icon-b').textContent = '⏸';
    }
    $('master-play').classList.add('active');
    $('master-play-icon').textContent = '⏸⏸';
  }
}

function shiftKey(id, semitones) {
  const deck = id === 'a' ? deckA : deckB;
  if (!deck) return;
  const currentPitch = (deck.playbackRate - 1) * 100;
  const shiftPercent = (Math.pow(2, semitones / 12) - 1) * 100;
  const newPitch = currentPitch + shiftPercent;
  const clamped = Math.max(-16, Math.min(16, newPitch));
  deck.setPitch(clamped);
  $(`pitch-${id}`).value = Math.max(-8, Math.min(8, clamped));
  $(`pitch-val-${id}`).textContent = (clamped >= 0 ? '+' : '') + clamped.toFixed(1) + '%';
  $(`bpm-${id}`).textContent = deck.bpm.toFixed(1);

  // Update displayed key
  deck.keyShiftSemitones += semitones;
  updateKeyDisplay(id);
}

/**
 * Match this deck's key to the other deck by shifting pitch in semitones.
 */
function matchKey(id) {
  const deck = id === 'a' ? deckA : deckB;
  const other = id === 'a' ? deckB : deckA;
  if (!deck?.keyInfo || !other?.keyInfo) return;

  // Calculate shift needed from the CURRENT shifted key, not the original
  const currentKey = KeyDetector.shiftedKey(deck.keyInfo, deck.keyShiftSemitones);
  const otherKey = other.keyInfo;
  const otherCurrentKey = KeyDetector.shiftedKey(otherKey, other.keyShiftSemitones);

  const semitones = KeyDetector.harmonicShift(otherCurrentKey, currentKey);
  if (semitones === 0) {
    $(`key-match-${id}`).classList.add('matched');
    setTimeout(() => $(`key-match-${id}`).classList.remove('matched'), 1000);
    return;
  }

  shiftKey(id, semitones);

  $(`key-match-${id}`).classList.add('matched');
  setTimeout(() => $(`key-match-${id}`).classList.remove('matched'), 1500);
  updateKeyCompat();
}

/**
 * Update the key display for a deck based on accumulated semitone shifts.
 */
function updateKeyDisplay(id) {
  const deck = id === 'a' ? deckA : deckB;
  if (!deck?.keyInfo) return;

  const shifted = KeyDetector.shiftedKey(deck.keyInfo, deck.keyShiftSemitones);
  if (shifted) {
    $(`key-${id}`).textContent = shifted.label;
    $(`camelot-${id}`).textContent = shifted.camelot;
  }
  updateKeyCompat();
}

function onKey(e) {
  // Don't capture shortcuts when typing in an input or textarea
  const tag = e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  const k = e.key.toLowerCase();
  if (k === 'q') togglePlay('a');
  if (k === 'p') togglePlay('b');
  if (k === 'w') deckA?.cue();
  if (k === 'o') deckB?.cue();
  if (k === 'e') sync('a');
  if (k === 'i') sync('b');
  if (k === ' ') { e.preventDefault(); masterPlay(); }
}

// ── Render loop ──
let jogRotA = 0, jogRotB = 0;

function loop() {
  requestAnimationFrame(loop);

  if (deckA?.buffer) {
    const p = deckA.getCurrentTime() / deckA.buffer.duration;
    const loopA = deckA.loopActive ? { active: true, loopIn: deckA.loopIn, loopOut: deckA.loopOut } : null;
    wfA.drawOverview(p, deckA.beats, deckA.buffer.duration, '#00aaff', loopA);
    wfA.drawDetail(p, deckA.originalBPM, deckA.beats, deckA.buffer.duration, '#00aaff', loopA);
    $('playhead-a').style.left = (p * 100) + '%';
    $('time-a').textContent = fmt(deckA.getCurrentTime());
    $('remain-a').textContent = '-' + fmt(deckA.buffer.duration - deckA.getCurrentTime());
  }
  if (deckB?.buffer) {
    const p = deckB.getCurrentTime() / deckB.buffer.duration;
    const loopB = deckB.loopActive ? { active: true, loopIn: deckB.loopIn, loopOut: deckB.loopOut } : null;
    wfB.drawOverview(p, deckB.beats, deckB.buffer.duration, '#ff2266', loopB);
    wfB.drawDetail(p, deckB.originalBPM, deckB.beats, deckB.buffer.duration, '#ff2266', loopB);
    $('playhead-b').style.left = (p * 100) + '%';
    $('time-b').textContent = fmt(deckB.getCurrentTime());
    $('remain-b').textContent = '-' + fmt(deckB.buffer.duration - deckB.getCurrentTime());
  }

  // VU meters (dual per channel + master)
  const lvlA = deckA?.getLevel() || 0;
  const lvlB = deckB?.getLevel() || 0;
  if (vuA) vuA.draw(lvlA);
  if (vuB) vuB.draw(lvlB);
  if (vuMaster) vuMaster.draw(engine?.getMasterLevel() || 0);

  // Beat dots + LED beat pulse
  if (deckA?.isOnBeat()) {
    $('beat-dot-a').classList.add('on'); setTimeout(() => $('beat-dot-a').classList.remove('on'), 80);
    // LED beat pulse on downbeat (every 4 beats)
    if (ledManager && deckA.isOnBeat(0.03)) {
      const t = deckA.getCurrentTime();
      const beatInterval = 60 / deckA.originalBPM;
      const beatIdx = Math.round(t / beatInterval);
      if (beatIdx % 4 === 0) ledManager.pulseBeat(7); // channel 7 = deck 1 pads
    }
  }
  if (deckB?.isOnBeat()) {
    $('beat-dot-b').classList.add('on'); setTimeout(() => $('beat-dot-b').classList.remove('on'), 80);
    if (ledManager && deckB.isOnBeat(0.03)) {
      const t = deckB.getCurrentTime();
      const beatInterval = 60 / deckB.originalBPM;
      const beatIdx = Math.round(t / beatInterval);
      if (beatIdx % 4 === 0) ledManager.pulseBeat(8); // channel 8 = deck 2 pads
    }
  }

  // Loop progress bars
  if (deckA?.loopActive) {
    $('loop-fill-a').style.width = (deckA.getLoopProgress() * 100) + '%';
  } else {
    $('loop-fill-a').style.width = '0%';
  }
  if (deckB?.loopActive) {
    $('loop-fill-b').style.width = (deckB.getLoopProgress() * 100) + '%';
  } else {
    $('loop-fill-b').style.width = '0%';
  }

  // Jog rotation + state display
  if (deckA?.buffer) {
    if (deckA.isPlaying) {
      jogRotA += (deckA.bpm / 60) * (360 / 4) * (1 / 60) * deckA.playbackRate;
      $('jog-a').style.transform = `rotate(${jogRotA}deg)`;
      $('jog-a').classList.add('playing');
      $('jog-a').classList.remove('cueing');
    } else {
      $('jog-a').classList.remove('playing');
    }
    // Show BPM in jog center
    const jogCenterA = $('jog-a').querySelector('.jog-center');
    if (jogCenterA && deckA.bpm) jogCenterA.textContent = deckA.bpm.toFixed(0);
    // Scratch state
    if (scratchEngine?.isActive(0)) {
      $('jog-a').classList.add('scratching');
    } else {
      $('jog-a').classList.remove('scratching');
    }
  }
  if (deckB?.buffer) {
    if (deckB.isPlaying) {
      jogRotB += (deckB.bpm / 60) * (360 / 4) * (1 / 60) * deckB.playbackRate;
      $('jog-b').style.transform = `rotate(${jogRotB}deg)`;
      $('jog-b').classList.add('playing');
      $('jog-b').classList.remove('cueing');
    } else {
      $('jog-b').classList.remove('playing');
    }
    const jogCenterB = $('jog-b').querySelector('.jog-center');
    if (jogCenterB && deckB.bpm) jogCenterB.textContent = deckB.bpm.toFixed(0);
    if (scratchEngine?.isActive(1)) {
      $('jog-b').classList.add('scratching');
    } else {
      $('jog-b').classList.remove('scratching');
    }
  }

  // Slip engine update
  if (slipEngine) {
    if (deckA) slipEngine.update(deckA);
    if (deckB) slipEngine.update(deckB);
  }

  syncStatus();
}

function syncStatus() {
  if (!deckA || !deckB) return;
  const el = $('sync-msg');
  if (deckA.bpm && deckB.bpm) {
    const diff = Math.abs(deckA.bpm - deckB.bpm);
    if (diff < 0.5) { el.textContent = `Sync ✓ ${deckA.bpm.toFixed(1)} BPM`; el.classList.add('synced'); }
    else { el.textContent = `Δ ${diff.toFixed(1)} BPM`; el.classList.remove('synced'); }
  } else { el.textContent = '—'; el.classList.remove('synced'); }
}

function updateSyncUI(id, deck) {
  const pct = (deck.playbackRate - 1) * 100;
  $(`pitch-${id}`).value = Math.max(-8, Math.min(8, pct));
  $(`pitch-val-${id}`).textContent = (pct >= 0 ? '+' : '') + pct.toFixed(1) + '%';
  $(`bpm-${id}`).textContent = deck.bpm.toFixed(1);
}

function updateLoopSizeDisplay(id) {
  const deck = id === 'a' ? deckA : deckB;
  if (!deck) return;
  const beats = deck.loopBeats;
  let label;
  if (beats < 1) label = '1/' + Math.round(1 / beats);
  else label = String(beats);
  $(`loop-size-${id}`).textContent = label;
}

function updateKeyCompat() {
  if (!deckA?.keyInfo || !deckB?.keyInfo) return;
  const keyA = KeyDetector.shiftedKey(deckA.keyInfo, deckA.keyShiftSemitones);
  const keyB = KeyDetector.shiftedKey(deckB.keyInfo, deckB.keyShiftSemitones);
  const shift = KeyDetector.harmonicShift(keyA, keyB);
  const compatible = shift === 0;

  const camA = $('camelot-a');
  const camB = $('camelot-b');
  camA.classList.toggle('compatible', compatible);
  camA.classList.toggle('incompatible', !compatible);
  camB.classList.toggle('compatible', compatible);
  camB.classList.toggle('incompatible', !compatible);
}

function fmt(s) {
  if (!s || isNaN(s)) return '0:00';
  return `${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
}

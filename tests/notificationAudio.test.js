import test from 'node:test';
import assert from 'node:assert/strict';
import { COMPLETION_CHIME_NOTES, ERROR_CHIME_NOTES, prepareNotificationAudio, playNotificationNotes } from '../src/core/customization/notificationAudio.js';
import { maybePlayCompletionChime, maybePlayGenerationErrorChime } from '../src/core/customization/customizationRuntimeStore.js';

test('notification audio reuses an unlocked context and disconnects ended notes', async () => {
  const previous = globalThis.window;
  let created = 0;
  let disconnected = 0;
  const oscillators = [];
  const frequencies = [];
  const pitchRamps = [];
  const ramps = [];
  class AudioContext {
    constructor() { created++; this.state = 'suspended'; this.currentTime = 0; }
    async resume() { this.state = 'running'; }
    createOscillator() {
      const oscillator = { frequency: {
        setValueAtTime(value) { frequencies.push(value); },
        exponentialRampToValueAtTime(value, time) { pitchRamps.push([value, time]); },
      }, connect() {}, start() {}, stop() {},
        disconnect() { disconnected++; } };
      oscillators.push(oscillator);
      return oscillator;
    }
    createGain() {
      return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime(value, time) { ramps.push([value, time]); } }, connect() {},
        disconnect() { disconnected++; } };
    }
  }
  globalThis.window = { AudioContext };
  try {
    const context = prepareNotificationAudio();
    await Promise.resolve();
    assert.equal(context.state, 'running');
    playNotificationNotes([[587, 0, 0.22], [880, 0.11, 0.34]]);
    assert.equal(prepareNotificationAudio(), context);
    assert.equal(created, 1);
    assert.equal(oscillators.length, 2);
    assert.deepEqual(ramps[0], [0.075, 0.02]);
    maybePlayCompletionChime({ playCompletionSound: false });
    assert.equal(oscillators.length, 2);
    maybePlayCompletionChime({ playCompletionSound: true, soundOnlyWhenUnfocused: false });
    assert.equal(oscillators.length, 6);
    assert.deepEqual(pitchRamps, []);
    assert.deepEqual(frequencies.slice(2), COMPLETION_CHIME_NOTES.map(([frequency]) => frequency));
    assert.deepEqual(ramps[4], [0.055, 0.006]);
    assert.equal(created, 1);
    maybePlayGenerationErrorChime({ playErrorSound: false, playCompletionSound: true });
    assert.equal(oscillators.length, 6);
    maybePlayGenerationErrorChime({ playErrorSound: true, playCompletionSound: false, soundOnlyWhenUnfocused: true });
    assert.equal(oscillators.length, 8);
    assert.deepEqual(frequencies.slice(6), ERROR_CHIME_NOTES.map(([frequency]) => frequency));
    assert.deepEqual(pitchRamps, []);
    assert.deepEqual(frequencies.slice(6), [392, 196]);
    assert.deepEqual(ramps[12], [0.085, 0.008]);
    assert.deepEqual(ramps[14], [0.09, 0.138]);
    oscillators.forEach((oscillator) => oscillator.onended());
    assert.equal(disconnected, 16);
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});
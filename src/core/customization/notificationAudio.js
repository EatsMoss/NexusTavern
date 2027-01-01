let audioContext = null;

// An ascending major third with quiet octave partials and a bell-like decay.
export const COMPLETION_CHIME_NOTES = [
  [1046.5, 0, 0.32, 0.055, 0.006],
  [2093, 0, 0.18, 0.012, 0.004],
  [1318.51, 0.095, 0.58, 0.065, 0.006],
  [2637.02, 0.095, 0.3, 0.014, 0.004],
];

export const ERROR_CHIME_NOTES = [
  [392, 0, 0.2, 0.085, 0.008],
  [196, 0.13, 0.38, 0.09, 0.008],
];

export function prepareNotificationAudio() {
  if (typeof window === 'undefined') return null;
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return null;
  try {
    if (!audioContext || audioContext.state === 'closed') audioContext = new AudioContext();
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
    return audioContext;
  } catch {
    return null;
  }
}

export function playNotificationNotes(notes) {
  const context = prepareNotificationAudio();
  if (!context) return;
  const play = () => {
    if (context.state !== 'running') return;
    const now = context.currentTime;
    for (const [frequency, offset, duration, volume = 0.075, attack = 0.02] of notes) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, now + offset);
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(volume, now + offset + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + duration);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      oscillator.start(now + offset);
      oscillator.stop(now + offset + duration + 0.02);
    }
  };
  try {
    if (context.state === 'running') play();
    else context.resume().then(play).catch(() => {});
  } catch {
    // Audio is optional when the browser or device disallows playback.
  }
}
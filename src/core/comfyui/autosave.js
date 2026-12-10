export function createComfyAutosave(write, onStatus, delay = 0) {
  let pending = null;
  let running = false;
  let stopped = false;
  let timer = null;
  async function drain() {
    if (running || stopped) return;
    running = true;
    while (pending && !stopped) {
      const item = pending;
      pending = null;
      onStatus('Saving changes…');
      try {
        await write(item);
        if (!stopped && !pending) onStatus('All changes saved');
      } catch (error) {
        if (!stopped) onStatus(`Not saved: ${error.message}`);
      }
    }
    running = false;
  }
  return {
    enqueue(item) {
      if (stopped) return;
      pending = item;
      if (timer !== null) clearTimeout(timer);
      if (delay && !running) {
        onStatus('Changes pending…');
        timer = setTimeout(() => { timer = null; void drain(); }, delay);
      } else void drain();
    },
    flush() {
      if (timer !== null) { clearTimeout(timer); timer = null; }
      return drain();
    },
    stop() { stopped = true; pending = null; if (timer !== null) clearTimeout(timer); },
  };
}
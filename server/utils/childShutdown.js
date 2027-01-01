/** Wait for an owned child to exit; escalate only that child after a bounded grace period. */
export async function stopOwnedChild(child, timeoutMs = 2000) {
  if (!child || child.exitCode !== null || child.signalCode) return;
  await new Promise((resolve, reject) => {
    let timer;
    let forceTimer;
    const cleanup = () => { clearTimeout(timer); clearTimeout(forceTimer); child.off('exit', done); };
    const done = () => { cleanup(); resolve(); };
    child.once('exit', done);
    timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch (error) { cleanup(); reject(error); return; }
      forceTimer = setTimeout(() => { cleanup(); reject(new Error('Owned child did not exit after forced termination.')); }, 1000);
    }, timeoutMs);
    try { child.kill(); } catch (error) { cleanup(); reject(error); }
  });
}
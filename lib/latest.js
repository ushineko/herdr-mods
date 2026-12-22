// One run at a time, and the latest request always seen (herdr-mods spec 039).
//
// latest(run) returns poke(). A poke while idle starts run(). A poke while run()
// is in flight queues exactly one more run after it; further pokes meanwhile add
// nothing. With { gap, after }, a run doesn't start sooner than `gap` ms after the
// last one started: a poke inside the gap starts it once the gap is over, by one
// `after(ms, fn)` timer (cx.timer.after). It is driven by pokes only: nothing runs
// on its own.

export function latest(run, { gap = 0, after = null, now = Date.now } = {}) {
  let busy = false;
  let again = false;
  let waiting = false;
  let last = -Infinity;
  const start = () => {
    const wait = gap - (now() - last);
    if (wait > 0 && after) {
      if (!waiting) {
        waiting = true;
        after(wait, () => { waiting = false; start(); });
      }
      return;
    }
    busy = true;
    again = false;
    last = now();
    Promise.resolve()
      .then(run)
      .catch(() => {})
      .finally(() => {
        busy = false;
        if (again) start();
      });
  };
  return () => {
    if (busy) { again = true; return; }
    if (waiting) return;
    start();
  };
}

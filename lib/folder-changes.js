// herdr-mods spec 042: the app's watchFolder hands a folder's change to the calls
// waiting at that moment and then forgets it. With several watchers of one folder
// (chats of agents in the same project share its log folder), one busy reading when
// the change came missed it: the change went to another, and it waited for the next.
// Every watcher counts the changes it is told of here, so all of them see each one.
//
//   const since = changes(dir);          // before reading what the folder holds
//   ...read...
//   await Promise.race([own watch .then(() => changed(dir)), nextChange(dir, since)]);

const folders = new Map(); // dir -> { n, next, wake }

function folder(dir) {
  let f = folders.get(dir);
  if (!f) folders.set(dir, (f = { n: 0, next: null, wake: null }));
  return f;
}

// How many changes of `dir` were counted so far.
export function changes(dir) {
  return folder(dir).n;
}

// A watch of `dir` saw a change: wakes every nextChange waiting on it.
export function changed(dir) {
  const f = folder(dir);
  f.n++;
  const wake = f.wake;
  f.next = f.wake = null;
  wake?.();
}

// Settles once a change of `dir` is counted after `since` (at once if one was).
// Every caller waiting on a folder shares one promise.
export function nextChange(dir, since) {
  const f = folder(dir);
  if (f.n > since) return Promise.resolve();
  return (f.next ??= new Promise((r) => { f.wake = r; }));
}

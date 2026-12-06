// The terminals bar's priority button (spec 034): what a user-configured
// priority toggle reports, and what the button says and does about it.
// Pure: no herdr imports. The config lives at ~/.config/herdr-mods/priority.json;
// herdr-mods knows nothing of how a machine prioritises work, only these commands.

export const STATES = ["locked", "unlocked", "mixed", "none"];
const KINDS = ["status", "lock", "unlock"];

const isArgv = (a) => Array.isArray(a) && a.length > 0 && a.every((x) => typeof x === "string" && x !== "");

/** The config from the file's text: `{config}`, `{config: null}` when there is no file,
 *  or `{config: null, error}` when it can't be read as JSON. */
export function parseConfig(text) {
  if (text == null || text.trim() === "") return { config: null, error: null };
  try {
    const config = JSON.parse(text);
    if (!config || typeof config !== "object" || Array.isArray(config)) {
      return { config: null, error: "priority.json is not an object" };
    }
    return { config, error: null };
  } catch (e) {
    return { config: null, error: `priority.json: ${e.message}` };
  }
}

/** The platform's commands, or null when the config has no complete entry for it:
 *  `{status, lock, unlock}` (argv arrays), `defaultDuration` (string or null) and
 *  `durations` (the menu's list). */
export function commandsFor(config, platform) {
  const entry = config?.[platform];
  if (!entry || typeof entry !== "object") return null;
  if (!KINDS.every((k) => isArgv(entry[k]))) return null;
  const str = (x) => (typeof x === "string" && x.trim() !== "" ? x.trim() : null);
  const durations = Array.isArray(config.durations) ? config.durations.map(str).filter(Boolean) : [];
  return {
    status: entry.status,
    lock: entry.lock,
    unlock: entry.unlock,
    defaultDuration: str(config.default_duration),
    durations,
  };
}

/** The unlock argv with `{duration}` filled in; with no duration, a token that is only
 *  `{duration}` is dropped and the placeholder is removed from any other token. */
export function unlockArgv(unlock, duration) {
  if (duration) return unlock.map((x) => x.split("{duration}").join(duration));
  return unlock.filter((x) => x !== "{duration}").map((x) => x.split("{duration}").join(""));
}

/** What `status` printed: `{state, relockAt}` (relockAt in epoch seconds, or null), or `{error}`. */
export function parseStatus(stdout) {
  let v;
  try {
    v = JSON.parse(String(stdout ?? "").trim());
  } catch {
    return { error: "status did not print JSON" };
  }
  const state = v?.state;
  if (!STATES.includes(state)) return { error: `unknown state: ${JSON.stringify(state ?? null)}` };
  const at = Number(v.relock_at);
  return { state, relockAt: v.relock_at != null && Number.isFinite(at) && at > 0 ? at : null };
}

/** A failed run as one short line for the tooltip. */
export function failure(result) {
  const line = String(result?.stderr || result?.stdout || "").split("\n").map((s) => s.trim()).find(Boolean);
  return line ? `${line}` : `exit code ${result?.code ?? "?"}`;
}

const pad = (n) => String(n).padStart(2, "0");
/** Local wall-clock time, "14:05". */
export function clock(epochSeconds) {
  const d = new Date(epochSeconds * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Lit while the machine is unlocked (spec 034 D2): unlocked or mixed. */
export function isLit(status) {
  return status?.state === "unlocked" || status?.state === "mixed";
}

/** What a click does (D3): unlock for the default duration when locked, lock when
 *  unlocked or mixed, nothing otherwise. */
export function clickAction(status, defaultDuration) {
  if (status?.state === "locked") return { kind: "unlock", duration: defaultDuration ?? null };
  if (status?.state === "unlocked" || status?.state === "mixed") return { kind: "lock" };
  return null;
}

/** The state in words, with the re-lock time when there is one. */
export function stateText(status) {
  if (!status) return "Priority: checking…";
  if (status.error) return `Priority: ${status.error}`;
  const relock = status.relockAt ? ` (re-locks at ${clock(status.relockAt)})` : "";
  if (status.state === "none") return "Priority: nothing to act on";
  return `Priority: ${status.state}${relock}`;
}

/** The button's tooltip (D5): the state, then what a click does. */
export function tooltip(status, defaultDuration) {
  const act = clickAction(status, defaultDuration);
  const what = !act ? "" : act.kind === "lock" ? "Click to lock" : act.duration ? `Click to unlock for ${act.duration}` : "Click to unlock";
  return what ? `${stateText(status)}. ${what}` : stateText(status);
}

/** The right-click menu (D4): the state as a note, then the actions. */
export function menuRows(status, durations) {
  return [
    { note: stateText(status) },
    ...(durations ?? []).map((d) => ({ label: `Unlock for ${d}`, icon: "timer", action: { kind: "unlock", duration: d } })),
    { label: "Unlock (no limit)", icon: "lock-open", action: { kind: "unlock", duration: null } },
    { label: "Lock", icon: "lock", action: { kind: "lock" } },
  ];
}

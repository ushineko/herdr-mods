// What dock-follow needs to resume, after a herdr-core restart (reboot), the
// Claude Code conversations and machine connections it ended. Pure.

// The command typed into a restored shell to resume a conversation.
// Linux starts Claude through the claude-work / claude-max wrappers (each its own
// login): the terminal's claude.profile label says which, else the app home does
// (a -work home is work). macOS has no wrappers: plain claude unless the label
// names a profile. Windows has no wrappers at all: plain claude (#47).
// `installed`: the wrappers the machine has (wrappersFound), or null when unknown.
// A wrapper it lacks falls back to plain claude (spec 043); unknown keeps the wrapper.
export function resumeCommand(sid, { profile = "", workHome = false, platform = "linux", installed = null } = {}) {
  if (!/^[0-9a-f-]{8,}$/i.test(String(sid ?? ""))) return null;
  let cmd = platform === "windows" ? "claude"
    : profile === "work" ? "claude-work" : profile === "max" ? "claude-max"
    : platform !== "linux" ? "claude" : workHome ? "claude-work" : "claude-max";
  if (cmd !== "claude" && installed && !installed.includes(cmd)) cmd = "claude";
  // The leading space keeps it out of the shell's history.
  return ` ${cmd} --resume ${sid}`;
}

// The wrappers resumeCommand may type, and the shell line that finds them
// (`command -v` prints a path, or the bare name, for each one it finds).
export const WRAPPERS = ["claude-max", "claude-work"];
export const WRAPPER_PROBE = `command -v ${WRAPPERS.join(" ")}; true`;

// The wrappers in WRAPPER_PROBE's output.
export function wrappersFound(stdout) {
  const names = String(stdout ?? "").split(/\r?\n/).map((l) => l.trim().split("/").pop());
  return WRAPPERS.filter((w) => names.includes(w));
}

// A restored shell is ready for typing once its screen shows anything (its prompt):
// text sent before that is lost (spec 029).
export function shellReady(screen) {
  return /\S/.test(String(screen ?? ""));
}

// The resume command for this conversation reached the screen (it was typed).
export function commandShown(screen, sid) {
  return !!sid && String(screen ?? "").includes(`--resume ${sid}`);
}

// A terminal (terminals() entry) runs Claude Code.
export function runsClaude(t) {
  return !!t && (t.agent === "claude-code" || t.program?.key === "claude");
}

// Names of the machines in `hc machine ls --json` output waiting for a login.
export function needsLogin(ls) {
  return (ls?.machines ?? []).filter((m) => m?.state === "needs_login" && m.name).map((m) => m.name);
}

// What dock-follow needs to resume, after a herdr-core restart (reboot), the
// Claude Code conversations and machine connections it ended. Pure.

// The command typed into a restored shell to resume a conversation.
// Linux starts Claude through the claude-work / claude-max wrappers (each its own
// login): the terminal's claude.profile label says which, else the app home does
// (a -work home is work). macOS has no wrappers: plain claude unless the label
// names a profile. Windows has no wrappers at all: plain claude (#47).
export function resumeCommand(sid, { profile = "", workHome = false, platform = "linux" } = {}) {
  if (!/^[0-9a-f-]{8,}$/i.test(String(sid ?? ""))) return null;
  const cmd = platform === "windows" ? "claude"
    : profile === "work" ? "claude-work" : profile === "max" ? "claude-max"
    : platform !== "linux" ? "claude" : workHome ? "claude-work" : "claude-max";
  // The leading space keeps it out of the shell's history.
  return ` ${cmd} --resume ${sid}`;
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

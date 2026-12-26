// dock-follow: the window's housekeeping, in a 0px block of the terminals-dock layout
// (it draws nothing). The name is kept so the layouts' block id does not change.
//
// Since spec 004 (herdr-mods) the dock shows the native nav and git panels, which
// follow the focused terminal themselves; this mod no longer drives yazi or lazygit.
// What it does:
//   - sets the window title, so the two linux-desktop windows (default, work) differ;
//   - resumes Claude conversations a herdr-core restart ended (see resumeAgents),
//     and logs in again the machines it left waiting for a login (spec 029);
//   - reads the agent request inbox (inbox.js, spec 005).
//
// Only this machine's terminals count as Claude terminals: terminals() also lists
// other machines' terminals, which may carry the same names.
//
// The usage strip it used to keep running (a hayami-tui terminal in the lower dock)
// went in spec 010: mods/hayami-usage draws usage under the dock's nav and git.

import { View, div } from "gpui-kit";
import { terminals, hc, exec, home, appHome, checking, nextCommand, notify, setWindowTitle, window } from "herdr";
import { resumeCommand, wrappersFound, WRAPPER_PROBE, shellReady, commandShown, runsClaude, needsLogin } from "./lib/resume.js";
import { Inbox } from "./inbox.js"; // herdr-mods spec 005: agent requests

export default class DockFollow extends View {
  init(_props, cx) {
    if (checking()) return;
    this.inbox = new Inbox(cx);
    // Which session this window is, for the taskbar and KWin rules: both
    // windows share the app id "herdr-app", so the title tells them apart.
    setWindowTitle(/-work$/.test(appHome()) ? "Herdr (work)" : "Herdr (default)");
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "resume") await this.resumeAgents(cx, true);
      }
    });
    // Resume Claude conversations a herdr-core restart (reboot) ended: now,
    // and whenever the core has restarted since the last look.
    this.coreStart = 0;
    cx.spawn(async (cx) => {
      await cx.sleep(3000);
      for (;;) {
        try { await this.resumeAgents(cx, false); } catch (e) { console.log("resumeAgents", String(e)); }
        await cx.sleep(30000);
      }
    });
  }

  // When this window's herdr-core started (epoch ms), from `hc server status`.
  async coreStarted() {
    const r = await hc(["server", "status", "--json"]);
    if (r.code !== 0) return 0;
    const s = JSON.parse(r.stdout);
    return s.uptime_ms != null ? Date.now() - s.uptime_ms : 0;
  }

  // A terminal the herdr-app-claude-tag hook (.sh, .ps1 on Windows) labelled with a conversation
  // before the core (re)started, and which no longer runs Claude, lost that
  // Claude to the restart: type the resume into its restored shell. `force`
  // (palette "Resume Claude conversations") skips the core-restart check.
  // The machines the restart left waiting for a login are logged in again too.
  // One run at a time: the palette during an automatic run would type twice.
  async resumeAgents(cx, force) {
    if (this.resuming) return;
    this.resuming = true;
    try { await this.resumeAgentsOnce(cx, force); } finally { this.resuming = false; }
  }

  async resumeAgentsOnce(cx, force) {
    const started = await this.coreStarted();
    if (!force && (!started || Math.abs(started - this.coreStart) < 5000)) return;
    this.coreStart = started;
    cx.spawn(async (cx) => {
      try { await this.reloginMachines(cx); } catch (e) { console.log("reloginMachines", String(e)); }
    });
    const work = /-work$/.test(appHome());
    const platform = window()?.platform;
    const installed = await this.wrappers(platform);
    const jobs = [];
    for (const t of terminals()) {
      const sid = t.labels?.["claude.session"];
      // This machine's terminals only: another machine's labels belong to
      // the app (and core restarts) over there.
      if (!sid || t.state !== "live" || t.address.includes("/")) continue;
      if (runsClaude(t)) continue;
      const at = Number(t.labels?.["claude.at"] ?? 0);
      if (!force && at >= started) continue;
      if (!resumeCommand(sid, { platform })) continue;
      const name = t.where || t.address;
      jobs.push(this.resumeOne(cx, t.address, { workHome: work, platform, installed }).then((ok) => ({ ok, name })));
    }
    const done = await Promise.all(jobs);
    const resumed = done.filter((d) => d.ok).map((d) => d.name);
    const failed = done.filter((d) => !d.ok).map((d) => d.name);
    if (resumed.length) notify({ title: `Resumed ${resumed.length} Claude session${resumed.length > 1 ? "s" : ""}`, body: resumed.join(", "), level: "info" });
    if (failed.length) notify({ title: `Could not resume ${failed.length} Claude session${failed.length > 1 ? "s" : ""}`, body: `${failed.join(", ")}. Palette: Resume Claude conversations lost to a restart.`, level: "warning" });
  }

  // The claude wrappers this machine has, so a machine without them resumes
  // with plain claude (spec 043); null when the check fails (keep the wrapper).
  async wrappers(platform) {
    if (platform === "windows") return null;
    try {
      const r = await exec("sh", ["-c", WRAPPER_PROBE], { timeout: 5000 });
      return r.code === 0 ? wrappersFound(r.stdout) : null;
    } catch { return null; }
  }

  // Types the resume into one restored shell once it has drawn its prompt (text
  // sent earlier is lost), and confirms Claude Code runs and stays running (a
  // conversation that is gone exits at once). It is typed again only when it
  // never reached the screen. claude.at is stamped on success only, so a
  // failure stays eligible (spec 029). The labels are read again first:
  // terminals() can lag a change just made.
  async resumeOne(cx, address, opts) {
    const g = await hc(["get", address, "--json"]);
    const labels = g.code === 0 ? JSON.parse(g.stdout).labels ?? {} : {};
    const sid = labels["claude.session"];
    const cmd = resumeCommand(sid, { ...opts, profile: labels["claude.profile"] });
    if (!cmd) return false;
    const screen = async () => { const r = await hc(["read", address]); return r.code === 0 ? r.stdout : ""; };
    const running = () => runsClaude(terminals().find((x) => x.address === address));
    await until(cx, 30000, async () => shellReady(await screen()));
    await cx.sleep(1000);
    for (let i = 0; i < 3; i++) {
      await hc(["send", address, cmd]);
      if (await until(cx, 20000, running)) {
        await cx.sleep(5000);
        if (!running()) return false;
        await hc(["label", address, `claude.at=${Date.now()}`]);
        return true;
      }
      if (commandShown(await screen(), sid)) return false;
    }
    return false;
  }

  // Machines left in needs_login: a core started before the SSH key agent had the
  // key (linux-desktop: the Mac's connection starts it at boot). `hc machine login`
  // needs a terminal, so it runs in a hidden one, killed after 60 s if it waits
  // for a password. Two tries per machine over 3 minutes (spec 029).
  async reloginMachines(cx) {
    const tries = {};
    let waiting = [];
    for (let round = 0; round < 10; round++) {
      if (round) await cx.sleep(20000);
      const r = await hc(["machine", "ls", "--json"]);
      if (r.code !== 0) continue;
      waiting = needsLogin(JSON.parse(r.stdout));
      if (!waiting.length) return;
      for (const m of waiting) {
        if ((tries[m] ?? 0) >= 2) continue;
        tries[m] = (tries[m] ?? 0) + 1;
        const run = await hc(["run", "--bg", "--no-parent", "--rm", "--json", "--cwd", home(), "hc", "machine", "login", m]);
        const address = run.code === 0 ? JSON.parse(run.stdout).address : null;
        if (address) cx.spawn(async (cx) => {
          await cx.sleep(60000);
          if (terminals().some((x) => x.address === address && x.state === "live")) await hc(["kill", address]);
        });
      }
    }
    if (waiting.length) notify({ title: `Machine${waiting.length > 1 ? "s" : ""} waiting for a login`, body: waiting.map((m) => `hc machine login ${m}`).join("\n"), level: "warning" });
  }

  render() {
    return div();
  }
}

// Polls `test` (sync or async) once a second until it is true or `ms` pass.
async function until(cx, ms, test) {
  for (let waited = 0; ; waited += 1000) {
    if (await test()) return true;
    if (waited >= ms) return false;
    await cx.sleep(1000);
  }
}

// OpenCode in the chat (spec 054): its session read and driven through OpenCode's own
// server (`opencode api`, D1) on the terminal's machine, in its folder. The chat's
// screen reading is not used for it: the messages come structured and grow while a reply
// streams (D4), and its permission requests and questions come as data (R4).
import { exec } from "herdr";
import { Transcript } from "./parse.js";
import { program } from "./sdk.js";
import { apiCommand, apiData, matchSession, transcriptCalls, working, permissionCard, formCard, contextGauge } from "./lib/opencode.js";

const MESSAGES = 200; // at most (D4)
export const POLL_WORKING_MS = 1000, POLL_IDLE_MS = 5000;

/** One call to OpenCode's server on machine `on`, in folder `cwd`: its data, or throws. */
export async function api(operation, params, body, { on = null, cwd = null } = {}) {
  const [, args] = apiCommand(operation, params, body);
  const bin = await program("opencode", on);
  const r = await exec(bin, args, { ...(on ? { on } : {}), ...(cwd ? { cwd } : {}), timeout: 30000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || `opencode api ${operation} failed`).trim().split("\n")[0]);
  return apiData(r.stdout);
}

/**
 * The session a terminal shows (D2): { id } | { ask: [...] } | null. `pinned`: a session
 * the person picked for this terminal, kept while it's still in the folder.
 */
export async function findSession(term, { on, pinned = null } = {}) {
  const cwd = term?.cwd ?? term?.foreground?.cwd ?? null;
  const sessions = await api("session.list", {}, undefined, { on, cwd });
  if (pinned && (sessions ?? []).some((s) => s.id === pinned)) return { id: pinned };
  return matchSession(sessions, { title: term?.title ?? term?.status?.title ?? "", directory: cwd });
}

/** The transcript built from the session's newest messages (each entry keyed by its message). */
export function transcriptOf(messages) {
  const t = new Transcript("opencode");
  for (const c of transcriptCalls(messages)) {
    if (c[0] === "key") { t.lineKey = c[1]; t.lineN = 0; continue; }
    t[c[0]](...c.slice(1));
  }
  return t;
}

/** One read of the session: its transcript, whether it works, what it asks, its gauge. */
export async function readSession(id, { on, cwd }) {
  const [messages, active, permissions, forms, usage, session] = await Promise.all([
    api("session.message.list", { sessionID: id, limit: MESSAGES, order: "desc" }, undefined, { on, cwd }),
    api("session.active", {}, undefined, { on, cwd }).catch(() => ({})),
    api("session.permission.list", { sessionID: id }, undefined, { on, cwd }).catch(() => []),
    api("session.form.list", { sessionID: id }, undefined, { on, cwd }).catch(() => []),
    api("experimental.session.contextUsage", { sessionID: id }, undefined, { on, cwd }).catch(() => null),
    api("session.get", { sessionID: id }, undefined, { on, cwd }).catch(() => null),
  ]);
  const runs = Boolean(active && typeof active === "object" && id in active);
  const t = transcriptOf(messages ?? []);
  // The session's model and variant, as the chat's model menu names them (provider/model).
  const m = session?.model;
  if (m) { t.model = `${m.providerID}/${m.id}`; t.effort = m.variant ?? null; }
  t.title = session?.title ?? null;
  return {
    t,
    working: working(messages ?? [], runs),
    cards: [...(permissions ?? []).map(permissionCard), ...(forms ?? []).map(formCard)],
    gauge: contextGauge(usage),
    signature: JSON.stringify([messages, permissions, forms, runs, m]),
  };
}

/** A message for the session: queued behind a turn that works (R3), as Codex's are. */
export const sendMessage = (id, text, busy, where) => api("session.prompt", { sessionID: id }, { text, delivery: busy ? "queue" : "steer" }, where);
export const interrupt = (id, where) => api("session.interrupt", { sessionID: id }, {}, where);
export const replyPermission = (id, requestID, decision, where) => api("session.permission.reply", { sessionID: id, requestID }, { decision }, where);
export const replyForm = (id, formID, answer, where) => api("session.form.reply", { sessionID: id, formID }, { answer }, where);
export const switchModel = (id, model, where) => api("session.switchModel", { sessionID: id }, { model }, where);

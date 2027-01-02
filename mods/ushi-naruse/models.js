// Models and effort levels for Claude Code and Codex: what can be picked,
// how to start an agent with them, and how to switch a running one.
import { hc } from "herdr";
import { onAgent } from "./source.js";
import { exec } from "herdr";
import { parseModels, savedModel, joinModel, AGY_RESTORE_PY } from "./lib/antigravity.js";
import { program } from "./sdk.js";
import { api as ocApi } from "./opencode.js";
import { sameModel, switchMark, switchDone } from "./lib/model-pick.js";

// Until a chat has the list Claude reports (commands.js; spec 035 R4), and for the
// New chat form.
export const CLAUDE_MODELS = [
  { id: "claude-opus-5-5", name: "Opus 5.5", alias: "opus" },
  { id: "claude-sonnet-5-5", name: "Sonnet 5.5", alias: "sonnet" },
  { id: "claude-fable-5-2", name: "Fable 5.2", alias: "fable" },
  { id: "claude-haiku-5-5", name: "Haiku 5.5", alias: "haiku" },
].map((m) => ({ ...m, resolved: m.id }));
const CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max"];

// A file under the agent machine's home; "" when there's none. Windows: PowerShell
// (herdr-mods, spec 014).
const cat = async (path, on) =>
  (await onAgent(on, 'cat "$HOME/$1" 2>/dev/null', "$f = Join-Path $env:USERPROFILE $args[0]; if ([IO.File]::Exists($f)) { [IO.File]::ReadAllText($f) }", [path])).stdout;

// { models: [{ id, name, efforts }], model, effort }: the choices and the defaults.
export async function catalog(kind, on) {
  if (kind === "claude") {
    let s = {};
    try { s = JSON.parse(await cat(".claude/settings.json", on)); } catch {}
    const model = CLAUDE_MODELS.find((m) => m.alias === s.model || m.id === s.model)?.id ?? CLAUDE_MODELS[0].id;
    const effort = s.modelSettings?.[model]?.effortLevel ?? s.effortLevel ?? "medium";
    return { models: CLAUDE_MODELS.map((m) => ({ ...m, efforts: CLAUDE_EFFORTS })), model, effort };
  }
  // herdr-mods spec 054: OpenCode's models through its server; ids are provider/model,
  // its variants the efforts. The menu lists the default model's provider (OpenRouter
  // alone lists hundreds); the session's own provider is added by the chat.
  if (kind === "opencode") {
    const [list, def] = await Promise.all([ocApi("model.list", {}, undefined, { on }), ocApi("model.default", {}, undefined, { on }).catch(() => null)]);
    return opencodeCatalog(list ?? [], def);
  }
  if (kind === "antigravity") {
    const r = await exec(await program(kind, on), ["models"], { on, timeout: 30000 });
    const models = parseModels(r.stdout);
    const now = savedModel(await agySaved(on), models);
    return { models, model: now?.model ?? models[0]?.id, effort: now?.effort ?? models[0]?.efforts.find((e) => e === "high") ?? null };
  }
  let c = {};
  try { c = JSON.parse(await cat(".codex/models_cache.json", on)); } catch {}
  const models = (c.models ?? []).filter((m) => m.visibility === "list").map((m) => ({
    id: m.slug, name: m.display_name ?? m.slug,
    efforts: (m.supported_reasoning_levels ?? []).map((l) => l.effort),
  }));
  const toml = await cat(".codex/config.toml", on);
  return {
    models,
    model: /^model\s*=\s*"([^"]+)"/m.exec(toml)?.[1] ?? models[0]?.id,
    effort: /^model_reasoning_effort\s*=\s*"([^"]+)"/m.exec(toml)?.[1] ?? "medium",
  };
}

// agy's saved default model, by its label ("" for none).
const AGY_SETTINGS = ".gemini/antigravity-cli/settings.json";
async function agySaved(on) {
  try { return JSON.parse(await cat(AGY_SETTINGS, on)).model ?? ""; } catch { return ""; }
}

export const modelName = (models, id) =>
  models?.find((m) => m.id === id)?.name ?? models?.find((m) => sameModel(id, m.resolved ?? m.id))?.name
    ?? CLAUDE_MODELS.find((m) => sameModel(id, m.id))?.name ?? id ?? "";

export function launchArgv(kind, model, effort, task) {
  const argv = kind === "antigravity" ? ["agy", ...(model ? ["--model", joinModel(model, effort)] : [])] : kind === "codex"
    ? ["codex", ...(model ? ["-m", model] : []), ...(effort ? ["-c", `model_reasoning_effort="${effort}"`] : [])]
    : ["claude", ...(model ? ["--model", model] : []), ...(effort ? ["--effort", effort] : [])];
  if (task) argv.push(task);
  return argv;
}

// A Claude command sent until its log says it took ("Set model to …"); true when
// it did. One sent within about 2 s of /model is dropped (spec 035), so it is
// sent again, up to three times, each watched for about 4 s (a remote log is
// read every 1.5 s). While the agent works or asks something the watch waits:
// Claude asks before a switch that re-reads the conversation ("Switch model?"),
// and the person answers that in the chat; "No" ends the switch (false). A
// command sent again only goes to an idle agent, never into its question.
async function sendSeen(term, text, log, what, value, sleep, busy) {
  const mark = switchMark(log());
  let asked = false;
  for (let i = 0; i < 3; i++) {
    await hc(["send", ...(i ? ["--if", "idle"] : []), term, text]);
    for (let w = 0; w < 16; w++) {
      await sleep(250);
      if (switchDone(log(), mark, what, value)) return true;
      const b = busy();
      if (b) { if (b === "asking") asked = true; w = -1; }
    }
    if (asked) return false;
  }
  throw new Error(`${text} didn't take; pick again`);
}

// Codex switches for the session only. Claude's /model and /effort also save
// themselves as the default for new sessions, so its settings file is put back.
// `log()` gives the chat's transcript of the session, as it is read; `busy()`
// "asking", "working" or null. False when the person turned the switch down.
export async function switchModel(term, kind, model, effort, on, sleep, log, busy) {
  if (kind === "codex") { await hc(["send", term, `/model ${model}${effort ? ` --reasoning=${effort}` : ""}`]); return true; }
  // agy: the id names the effort too. It queues a command sent while it works, and
  // saves the model as its default, which is put back (spec 044 R6).
  if (kind === "antigravity") {
    if (busy()) throw new Error("Antigravity can switch once it stops working");
    const was = await agySaved(on);
    // Side by side: `hc send` returns seconds later (it looks for a turn this starts).
    const [r] = await Promise.all([
      hc(["send", term, `/model ${joinModel(model, effort)}`]),
      exec("python3", ["-c", AGY_RESTORE_PY, `~/${AGY_SETTINGS}`, was, "8"], { on, timeout: 15000 }),
    ]);
    if (r.code !== 0) throw new Error(r.stderr.trim() || "the switch wasn't sent");
    return true;
  }
  const f = '"$HOME/.claude/settings.json"';
  const settings = "$f = Join-Path $env:USERPROFILE '.claude\\settings.json'; ";
  await onAgent(on, `cp ${f} ${f}.chat-bak`, settings + "Copy-Item -LiteralPath $f -Destination ($f + '.chat-bak') -Force", []);
  try {
    if (model) {
      if (!(await sendSeen(term, `/model ${model}`, log, "model", null, sleep, busy))) return false;
      // Past the moment it drops a command, so /effort usually takes at once.
      if (effort) await sleep(2000);
    }
    if (effort && !(await sendSeen(term, `/effort ${effort}`, log, "effort", effort, sleep, busy))) return false;
    return true;
  } finally {
    await onAgent(on, `cp ${f}.chat-bak ${f} && rm -f ${f}.chat-bak`,
      settings + "Copy-Item -LiteralPath ($f + '.chat-bak') -Destination $f -Force; Remove-Item -LiteralPath ($f + '.chat-bak') -Force", []);
  }
}

// herdr-mods spec 054: OpenCode's model list as the chat's catalogue. Pure.
export function opencodeCatalog(list, def, providers = null) {
  const keep = new Set(providers ?? [def?.providerID].filter(Boolean));
  const models = list.filter((m) => !keep.size || keep.has(m.providerID)).filter((m) => m.enabled !== false)
    .map((m) => ({ id: `${m.providerID}/${m.id}`, name: m.name ?? m.id, efforts: (m.variants ?? []).map((v) => v.id), providerID: m.providerID, model: m.id }));
  return { models, model: def ? `${def.providerID}/${def.id}` : models[0]?.id, effort: null, all: list };
}

#!/usr/bin/env bash
# Tag the Herdr desktop app terminal running this Claude Code session with its
# conversation id, so the app's dock-follow mod can resume it after the
# herdr-core server restarts (reboot). No-op outside Herdr app terminals
# (HC_TERMINAL_ID unset), so herdr TUI panes are unaffected.
#
# A session Claude Code's daemon hosts (CLAUDE_CODE_SESSION_KIND=bg) runs hooks with
# the daemon's environment, not its terminal's: there the terminal is found by
# herdr-mods' herdr-terminal (spec 028, herdr-mods #61) instead, by folder on start
# and by this conversation's label on end; nothing happens without it.
#
#   herdr-app-claude-tag.sh start   SessionStart: label the terminal
#   herdr-app-claude-tag.sh end     SessionEnd:   drop the label when the person
#                                   ended the session (clear / logout / exit at
#                                   the prompt); keep it for anything else, e.g.
#                                   the process being killed by a reboot
#
# Labels: claude.session=<id>, claude.profile=<CLAUDE_PROFILE>, claude.at=<epoch ms>.
# Linux and macOS (herdr-mods spec 029); Windows: herdr-app-claude-tag.ps1.
# Needs jq. Register it in ~/.claude/settings.json: see INSTALL.md, step 6.
set -u

hc="$HOME/.local/bin/herdr-core"
[[ -x "$hc" ]] || exit 0
command -v jq >/dev/null 2>&1 || exit 0

# Programs' sessions (claude -p, the Agent SDK: CLAUDE_CODE_ENTRYPOINT sdk-cli, sdk-ts,
# ...) are not the terminal's conversation. herdr-mods' chat (ushi-naruse) runs
# `claude -p --resume <id> --fork-session` from the app, without HC_TERMINAL_ID, in
# the chat's folder: the lookup below found the chat's Claude terminal by that
# folder and labelled it with the throwaway fork, which then could not be resumed
# after a reboot (herdr-mods #62).
case "${CLAUDE_CODE_ENTRYPOINT:-}" in sdk*) exit 0 ;; esac

input=$(cat)
mode="${1:-start}"
sid=$(jq -r '.session_id // empty' <<<"$input")

# label TERMINAL K=V...: as this terminal, or on the session herdr-terminal found
# (without the daemon's HC_* variables).
if [[ -n "${HC_TERMINAL_ID:-}" && "${CLAUDE_CODE_SESSION_KIND:-}" != bg ]]; then
  term=$HC_TERMINAL_ID daemon=false
  label() { "$hc" label "$@" >/dev/null 2>&1; }
else
  find="$HOME/.local/bin/herdr-terminal"
  [[ -x "$find" && -n "$sid" ]] || exit 0
  daemon=true
  case "$mode" in
    start) args=(--no-env --session-id "" --cwd "$(jq -r '.cwd // empty' <<<"$input")") ;;
    *) args=(--no-env --label-only --session-id "$sid") ;;
  esac
  found=$(CLAUDECODE=1 HERDR_HC="$hc" "$find" "${args[@]}" 2>/dev/null) || exit 0
  read -r session term <<<"$found"
  label() { env -u HC_TERMINAL_ID -u HC_TERMINAL_SOCKET -u HC_SCOPE -u HC_SOCKET HC_SESSION="$session" "$hc" label "$@" >/dev/null 2>&1; }
fi

# Epoch milliseconds: GNU date has %3N; BSD date (macOS) prints it literally,
# so whole seconds are used there.
now_ms() {
  local t
  t=$(date +%s%3N 2>/dev/null)
  [[ $t =~ ^[0-9]+$ ]] || t=$(($(date +%s) * 1000))
  printf '%s' "$t"
}

case "$mode" in
  start)
    [[ -n "$sid" ]] || exit 0
    # The daemon has no CLAUDE_PROFILE: keep the terminal's own then.
    profile=("claude.profile=${CLAUDE_PROFILE:-}")
    if $daemon && [[ -z "${CLAUDE_PROFILE:-}" ]]; then profile=(); fi
    label "$term" "claude.session=$sid" ${profile[@]+"${profile[@]}"} "claude.at=$(now_ms)"
    ;;
  end)
    reason=$(jq -r '.reason // empty' <<<"$input")
    case "$reason" in
      clear | logout | prompt_input_exit)
        label "$term" "claude.session=" "claude.profile=" "claude.at="
        ;;
    esac
    ;;
esac
exit 0

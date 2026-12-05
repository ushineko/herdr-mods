# Tag the Herdr desktop app terminal running this Claude Code session with its
# conversation id, so the app's dock-follow mod can resume it after the
# herdr-core server restarts (reboot). Windows' counterpart of
# herdr-app-claude-tag.sh beside it. No-op outside Herdr app
# terminals (HC_TERMINAL_ID unset), so herdr TUI panes are unaffected.
#
#   herdr-app-claude-tag.ps1 start   SessionStart: label the terminal
#   herdr-app-claude-tag.ps1 end     SessionEnd:   drop the label when the person
#                                    ended the session (clear / logout / exit at
#                                    the prompt); keep it for anything else, e.g.
#                                    the process being killed by a reboot
#
# Labels: claude.session=<id>, claude.profile=<CLAUDE_PROFILE>, claude.at=<epoch ms>.
# See herdr-mods #47. Register it in ~/.claude/settings.json: see INSTALL.md, step 6.

param([string]$Mode = "start")

if ([string]::IsNullOrWhiteSpace($env:HC_TERMINAL_ID)) { exit 0 }
# claude -p and Agent SDK sessions (an agent running claude -p in this terminal) are
# not the terminal's conversation (herdr-mods #62).
if ("$env:CLAUDE_CODE_ENTRYPOINT" -like 'sdk*') { exit 0 }
$hc = Join-Path $env:LOCALAPPDATA 'Programs\herdr-core\herdr-core.exe'
if (-not (Test-Path -LiteralPath $hc)) { exit 0 }

try {
    $payload = [Console]::In.ReadToEnd() | ConvertFrom-Json
} catch {
    exit 0
}

switch ($Mode) {
    "start" {
        $sid = [string]$payload.session_id
        if ([string]::IsNullOrWhiteSpace($sid)) { exit 0 }
        $at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        & $hc label $env:HC_TERMINAL_ID "claude.session=$sid" "claude.profile=$($env:CLAUDE_PROFILE)" "claude.at=$at" *> $null
    }
    "end" {
        if (@("clear", "logout", "prompt_input_exit") -contains [string]$payload.reason) {
            & $hc label $env:HC_TERMINAL_ID "claude.session=" "claude.profile=" "claude.at=" *> $null
        }
    }
}
exit 0

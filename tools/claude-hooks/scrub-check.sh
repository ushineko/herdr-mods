#!/usr/bin/env bash
# Claude Code PreToolUse hook: keeps the operator's real names out of this public
# repository. It denies a tool call that would put a match of a pattern from
# .claude/scrub-patterns (gitignored; one extended regex per line, case ignored,
# # comments) into:
#   - a tracked file (Write content, Edit new_string; gitignored files are skipped),
#   - a commit (the command's message and the staged diff's added lines),
#   - GitHub text (gh issue / pr / release / api commands, and a local --body-file).
# Without the patterns file it does nothing, so other checkouts are unaffected.
# Registered in .claude/settings.json.
set -uo pipefail

input=$(cat)
root=${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}
patterns="$root/.claude/scrub-patterns"
[[ -s $patterns ]] || exit 0

pats=$(grep -vE '^[[:space:]]*(#|$)' "$patterns")
[[ -n $pats ]] || exit 0

field() { jq -r "$1 // empty" <<<"$input"; }

deny() {
  jq -n --arg r "$1" '{hookSpecificOutput: {hookEventName: "PreToolUse",
    permissionDecision: "deny", permissionDecisionReason: $r}}'
  exit 0
}

# Prints the distinct matched strings of $1 (empty if none).
hits() { grep -oiEf <(printf '%s\n' "$pats") <<<"$1" | sort -fu | paste -sd, -; }

check() { # text, what
  local h
  h=$(hits "$1")
  [[ -z $h ]] || deny "$2 contains the operator's real names ($h). This repository is public: use the placeholders listed in .claude/CLAUDE.md (mapping in .claude/CLAUDE.local.md)."
}

tool=$(field .tool_name)
case $tool in
  Write | Edit)
    file=$(field .tool_input.file_path)
    [[ -n $file ]] || exit 0
    dir=$(dirname "$file")
    [[ -d $dir ]] || dir=$root
    top=$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null) || exit 0
    [[ $top == "$root" ]] || exit 0
    git -C "$root" check-ignore -q "$file" && exit 0
    if [[ $tool == Write ]]; then text=$(field .tool_input.content); else text=$(field .tool_input.new_string); fi
    check "$text" "The text for ${file#"$root"/}"
    ;;
  Bash)
    cmd=$(field .tool_input.command)
    # A machine named in `hc exec --on <name>` only routes the command; it isn't published.
    scan=$(sed -E 's/--on[ =][^ ]+//g' <<<"$cmd")
    # Nor is a local path in it: Claude's own folders (the home folder spelled with
    # dashes, as in its project and task paths) and arguments naming files that exist.
    enc=${HOME//\//-}
    scan=${scan//"$enc"/}
    while IFS= read -r tok; do
      p=${tok/#\~/$HOME}
      [[ -e $p ]] && scan=${scan//"$tok"/}
    done < <(grep -oE "(~|$HOME)/[^ \"';|&)]*" <<<"$scan" | sort -u)
    if grep -qE '(^|[^[:alnum:]_-])gh +(issue|pr|release|api)([^[:alnum:]_-]|$)' <<<"$scan"; then
      check "$scan" "This GitHub command"
      bf=$(grep -oE -- '(--body-file|-F) +[^ ;|&]+' <<<"$cmd" | awk '{print $2}' | head -1)
      [[ -n $bf && -f $bf ]] && check "$(cat "$bf")" "The body file $bf"
    fi
    if grep -qE '(^|[^[:alnum:]_-])git( +-C +[^ ]+)? +commit([^[:alnum:]_-]|$)' <<<"$scan"; then
      # Only this repository's commits: the folder is `git -C <dir>`, else the last
      # `cd <dir>` before the commit, else the session's cwd. Other repositories
      # (private ones named after real hosts) are their own business.
      cwd=$(field .cwd)
      dir=$(grep -oE 'git +-C +[^ ;|&]+ +commit' <<<"$cmd" | tail -1 | awk '{print $3}')
      [[ -n $dir ]] || dir=$(sed -E 's/git( +-C +[^ ]+)? +commit.*//' <<<"$cmd" | grep -oE "(^|[;&|'\"(] *)cd +[^ ;|&'\"]+" | tail -1 | awk '{print $NF}')
      dir=${dir/#\~/$HOME}
      [[ -n $dir ]] || dir=${cwd:-$root}
      [[ $dir == /* ]] || dir=${cwd:-$root}/$dir
      if [[ $(git -C "$dir" rev-parse --show-toplevel 2>/dev/null) == "$root" ]]; then
        check "$scan" "This commit command"
        added=$(git -C "$root" diff --cached -U0 | grep -E '^\+[^+]')
        # `git commit -a` also takes unstaged changes to tracked files.
        grep -qE 'commit[^;|&]* (-a|--all|-[a-zA-Z]*a[a-zA-Z]*)( |$)' <<<"$scan" &&
          added+=$'\n'$(git -C "$root" diff -U0 | grep -E '^\+[^+]')
        check "$added" "The staged changes"
      fi
    fi
    ;;
esac
exit 0

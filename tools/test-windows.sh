#!/usr/bin/env bash
# Run the unit tests on a Windows test machine (Windows 11, node, git, PowerShell 5.1),
# reached over SSH as $HERDR_WIN_HOST (default win-vm). Run it where that host is
# reachable and this repository is cloned at ~/git/herdr-mods; from another machine:
#   hc exec --on <that machine> -- bash -c "HERDR_WIN_HOST=<host>; $(cat tools/test-windows.sh)"
# It sends origin/main (pushed work only), runs the tests in a temp folder with a
# private TEMP, and removes the folder and the archive afterwards. REF=<ref> sends
# another ref (a branch, a tag).
# That checkout may be shared (other sessions commit there): it is only fetched,
# never pulled, checked out or otherwise changed.
set -euo pipefail
win=${HERDR_WIN_HOST:-win-vm}
ref=${REF:-origin/main}
cd ~/git/herdr-mods && git fetch -q origin
t=$(mktemp -d); trap 'rm -rf -- "${t:?}"' EXIT
git archive -o "$t/hm.tar" "$ref"
name="herdr-mods-test-$$"
scp -q -o BatchMode=yes "$t/hm.tar" "$win:AppData/Local/Temp/$name.tar"
ps=$(cat <<PS
\$ErrorActionPreference = 'Stop'
\$ProgressPreference = 'SilentlyContinue'
\$base = Join-Path \$env:TEMP '$name'
\$tar = \$base + '.tar'
try {
  New-Item -ItemType Directory -Path \$base | Out-Null
  New-Item -ItemType Directory -Path (Join-Path \$base 'tmp') | Out-Null
  tar -x -f \$tar -C \$base
  Set-Location \$base
  \$env:TEMP = Join-Path \$base 'tmp'; \$env:TMP = \$env:TEMP
  \$files = @(Get-ChildItem tests\*.test.js) + @(Get-ChildItem vendor\cria\tests\*.test.mjs) | ForEach-Object { \$_.FullName }
  \$out = & node --test --test-reporter=tap @files 2>&1 | ForEach-Object { "\$_" }
  \$out | Where-Object { \$_ -match '^(# (tests|pass|fail|skipped) |not ok)' }
  \$i = 0; foreach (\$l in \$out) { if (\$l -match '^not ok') { \$out[\$i..([Math]::Min(\$i+14, \$out.Count-1))] }; \$i++ }
} finally {
  Set-Location \$env:USERPROFILE
  Remove-Item -LiteralPath \$base -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath \$tar -Force -ErrorAction SilentlyContinue
  "cleanup: " + (-not (Test-Path \$base)) + " " + (-not (Test-Path \$tar))
}
PS
)
enc=$(printf '%s' "$ps" | iconv -f UTF-8 -t UTF-16LE | base64 -w0)
ssh -o BatchMode=yes "$win" "powershell -NoProfile -NonInteractive -EncodedCommand $enc" 2>&1 | grep -v -E '^#< CLIXML|^<Objs'

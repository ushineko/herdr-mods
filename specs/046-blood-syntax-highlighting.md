# 046 — Syntax highlighting for Blood (.blood) in the viewer

**Issue**: #84

## Status: COMPLETE

## Context

Blood (github.com/anomalyco/blood, Anomaly, December 2026, MIT) is a compiled
language; its files are `.blood`. The viewer (cria-file-preview) shows them as plain
text. Its code view is the app's editor (`EditorState`), which colours text with
syntect, from the Sublime grammars built into the app only
(`crates/herdr-shell/src/syntax.rs` in the fork); a mod can't add a grammar.

Blood ships a TextMate grammar (`editors/textmate/blood.tmLanguage.json`), a
tree-sitter grammar and Zed/Neovim queries. syntect reads `.sublime-syntax`, not
TextMate JSON.

Another, unrelated language is also named Blood (github.com/jkindrix/blood); this
spec is about Anomaly's (operator, 2026-12-31).

## Decisions (operator, 2026-12-31)

- D1 The app fork loads extra `.sublime-syntax` grammars from the app home
  (fork spec 009); herdr-mods ships Blood's and installs it there.
- D2 On the released app, `.blood` files use the built-in Rust grammar.

## Requirements

- R1 **Grammar.** `syntaxes/blood.sublime-syntax`: Anomaly's TextMate grammar
  (dev branch, 2026-12-31) converted to sublime-syntax, keeping its rules: `//` and
  `///` comments (no block comments); strings with escapes, `$$`, `$name` and `${…}`
  interpolation; raw `r"…"`/`r#"…"#`, block `"""`, byte and C strings; chars; numbers
  (radix prefixes, `_`, suffixes); declaration, modifier, control, contextual
  concurrency and other keywords; `true`/`false`, `self`/`Self`; primitive types;
  `@attributes`; function calls; `.Variant`; Capitalized types; operators. Scopes are
  chosen so the app's colour names apply: booleans `constant.language.boolean`,
  attributes `entity.name.function.decorator`, variants `constant.other.enummember`.
  `syntaxes/LICENSE-blood.txt` carries Anomaly's MIT notice.
- R2 **Install.** `install.sh` copies `syntaxes/*.sublime-syntax` (and the licence)
  into each app home's `syntaxes/`, comparing by content like mods; a `--link` home
  gets the same files. Windows (Git Bash) included.
- R3 **Viewer.** `lib/filetype.js` treats `.blood` as code. The code view asks the
  app's grammars (`syntaxes()`, fork spec 009) and uses `blood` when one claims the
  extension, else `rs`. The released app has no `syntaxes()`: the mod reads it through
  a namespace import, so it still loads there.
- R4 **Pure helper.** The language choice is a pure function in `lib/filetype.js`
  (extension, the grammars listed or null → the editor language), unit tested.

## Acceptance criteria

- [x] AC1 Unit tests: `.blood` is code; the language is `blood` when a grammar
  claims the extension, `rs` when none does or the list is missing (released app).
- [x] AC2 `npm test` (Mac: 548 pass, 15 skipped), `./run-tests.sh` (linux-desktop:
  548 pass, 15 skipped), `tools/test-windows.sh` (win-vm: 527 pass, 36 skipped) pass.
- [x] AC3 `herdr-app check` passes for cria-file-preview on the fork and on the
  released app (sandbox); `herdr-app status` shows no errors.
- [x] AC4 Real window, fork: a `.blood` sample file (Anomaly's README and guide
  examples) shows keywords, strings with interpolation, comments, numbers, types,
  attributes and function calls coloured (`herdr-app shot`).
- [x] AC5 Released app (sandbox): the same file opens, coloured by the Rust grammar,
  with no errors.
- [x] AC6 `install.sh` puts the grammar in the default home and the `--link` home on
  linux-desktop, and in the app home on mac-laptop and win-vm; a second run changes
  nothing.

## Notes

- A grammar added or changed while the app runs is read on the next start (fork spec
  009).

## Progress

- 2026-12-31, grammar check: a scratch syntect test (not committed) loaded
  `syntaxes/blood.sublime-syntax` through the fork's folder loader and printed each
  token's colour name for `tests/fixtures/blood/sample.blood`: keywords (incl.
  `namespace`, `needs`, `provide`, `test`), types, function calls, numbers (radix,
  suffixes, `_`), booleans, `@derive`, raw and block strings, `$name`, `${…}` with a
  coloured expression, the `$$` escape and comments all as intended. `.Fs` in
  `std.sys.Fs` takes the variant colour, as in Blood's own grammar.
- 2026-12-31, the fork's sandbox on linux-desktop (fork a367ab9, this working tree
  installed, `terminals-dock` layout), `sample.blood` in the viewer:
  - AC4 (fork build): coloured by the Blood grammar; `needs` and `namespace` as
    keywords, the `${…}` expression coloured inside its string.
  - AC5 (released 0.1.18, same home): opens with no errors, coloured by the Rust
    grammar (`needs`, `namespace` and type names plain).
  - AC3: `herdr-app check` passed for cria-file-preview on both; `errors: []`.
- 2026-12-31, AC6: `install.sh` (841d278) put `blood.sublime-syntax` and its licence
  in `syntaxes/` of linux-desktop's default and work homes, mac-laptop's and
  win-vm's; a second run printed nothing on each.
- 2026-12-31, after the fork build (43fd18f) went onto every machine: the operator
  opened a .blood file in the viewer: "syntax highlighting works".

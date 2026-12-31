# Validation report: spec 046, Blood syntax highlighting in the viewer

- **Spec**: specs/046-blood-syntax-highlighting.md (#84)
- **Date**: 2026-12-31
- **Status**: all criteria met. Spec COMPLETE. The colouring needs the app fork's
  build with its spec 009; until a machine runs that build, `.blood` opens with the
  Rust grammar (the designed fallback).

## Phase 3: tests

| Machine | Command | Tests | Pass | Fail | Skipped |
|---|---|---|---|---|---|
| mac-laptop | `npm test` | 563 | 548 | 0 | 15 |
| linux-desktop | `./run-tests.sh` | 563 | 548 | 0 | 15 |
| win-vm | `tools/test-windows.sh` | 563 | 527 | 0 | 36 |

- 3 new tests in `tests/filetype.test.js`: `.blood` is code; `editorLanguage` picks
  `blood` when the app lists a grammar for it (by extension or name) and `rs` when it
  doesn't or can't list them; other languages pass through.
- The grammar was checked with syntect itself: a scratch test (not committed) loaded
  it through the fork's folder loader and printed each token's colour name for
  `tests/fixtures/blood/sample.blood` (spec Progress).
- Real window: the fork build and the released 0.1.18 in the fork's sandbox (AC3–AC5).
- Fork side (its spec 009): `cargo test` for herdr-shell and herdr-app passes on
  linux-desktop (745 + 742 and the integration tests, notices included); on
  mac-laptop the same except `a_readonly_script_editor_remains_selectable`, a
  clipboard test that fails there with or without the change.

## Phase 4: code quality

- The language choice is one pure function (`editorLanguage`) with a fallback table;
  the viewer change is one line plus the namespace import.
- The grammar keeps Blood's rule structure one to one, so a later grammar update can
  be diffed against Blood's TextMate file.
- No refactoring needed.

## Phase 5: security

- `gitleaks dir` on every changed file in both repositories: no leaks. No new npm
  dependencies (`npm audit` can't run: no lockfile).
- Fork: one new crate, yaml-rust 0.4.5 (with linked-hash-map), through syntect's
  `yaml-load` feature; MIT/Apache-2.0, recorded in THIRD-PARTY-NOTICES. yaml-rust is
  unmaintained upstream; `cargo deny` checks only direct workspace dependencies for
  that, and it is used here only to parse grammar files from the app home.
- Grammars are read only from the app's own folder, which only the user writes. A
  file that doesn't parse is skipped and logged.
- The grammar came from Blood's MIT repository and was read in full before
  conversion; it holds regular expressions and scope names only.
- `install.sh` copies grammar files and never deletes anything in `syntaxes/`.

## Phase 5.5: release safety

- Additive in both repositories. herdr-mods rollback: revert the commits and run
  `./install.sh`; the copied grammar is then unused (or delete
  `<app home>/syntaxes/blood.sublime-syntax`). Fork rollback: revert its three spec 009
  commits; mods fall back to the Rust grammar on their own.

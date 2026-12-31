// Any text file: read-only source with syntax colors and line numbers.
// herdr-mods addition (spec 046): a language the app may lack a grammar for (Blood)
// falls back to a built-in one. syntaxes() is the app fork's (its spec 009), read
// through the namespace so this file still loads on the released app.
import * as host from "herdr";
import { languageOf } from "../kinds.js";
import { editorLanguage } from "../lib/filetype.js";
import { readLongText, codeState, codeView } from "./text.js";
import { wrapButton } from "./controls.js";

export default {
  id: "code",
  async load(file, env) {
    const text = (await readLongText(file, env.on)).text, language = editorLanguage(languageOf(file), typeof host.syntaxes === "function" ? host.syntaxes() : null);
    return { text, language, editor: codeState(text, language) };
  },
  toolbar: (state) => wrapButton(state, state.language),
  render: (state) => codeView(state.editor),
  release: (state) => state.editor?.release(),
};

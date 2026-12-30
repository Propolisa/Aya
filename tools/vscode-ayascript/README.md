# Ayascript for VS Code

Highlighting, completion, hovers and errors as you type for `.aya` files, answered by the repo's own checker
(`scripts/ayascript.mjs serve`, the code Aya's editor runs). Ctrl Enter runs the file in Aya, in the project the
`ayascript.project` setting names.

- Ctrl Shift Enter test drives it: ephemeral, the project left as it was, the videos it returns saved beside it
  (or in the `ayascript.out` folder).
- Install: `node tools/vscode-ayascript/install.mjs`, then reload VS Code.
- When commands change: run **Ayascript: Refresh Vocabulary from Aya**, or `node scripts/ayascript.mjs vocabulary`.

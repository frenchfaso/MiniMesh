# SlopStudio

## Modeling

Open the app in the integrated browser and discover WebMCP tools in that tab.
Call `mm_query` with `{"op":"start"}` for current state and a short workflow.
Use `mm_help` with one of `search` (English goal), `topic` (guide) or `commands` (signatures).
Read [Start](docs/slopstudio.md#start) if working from files. Load only the relevant
sections. Use the existing tab for edits and a fresh tab for experiments.
Verify each meaningful pass with a screenshot of the tab you edited.

## Repository work

- Write UI, code, documentation and tool messages in English.
- Keep modeling accessible through the shared dispatcher in `src/main.js`. Update
  `src/api/commands.js`, `docs/slopstudio.md` and tests together when changing tuples.
- Keep generated models, sheets, screenshots and working files out of Git.
- Run `npm test` and `npm run build`. For visual changes check the actual preview.
  Save active work before development reloads.

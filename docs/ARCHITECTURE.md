# How NAQSH is built

A desktop app (Electron). No web server, no browser. Two halves that talk only through `src/shared/api.ts`:

- **main** (`src/main`, Node): files, books, AI, voice. Offers answers with `answer(name, handler)` and tells the window
  about changes with `tell(name, event)` (`bus.ts`). Throw `new Problem('text for the user')` for expected failures.
- **renderer** (`src/renderer`, React): what you see. Calls `ask(name, input)`, listens with `on(name, listener)`.
  It has no Node access. Shared window state and actions (`openPlace`, `openFile`, `attach`, `toast`) are in `app/store.ts`.

A project is a normal folder: `books/`, `notes/`, `project/`, and our own `.naqsh/`. Use `inside(path)` for any path that
came from the window or an AI, `saveFile`/`saveJson` for writing, `statePath()` for our own files, `onOpen()` to load per project.

| Part | Folder |
|---|---|
| Window, menu, protocols | `src/main/index.ts` |
| Books, index, search, notes, graph data | `src/main/library` |
| Shelf of free books, and papers from arXiv: one click adds them to `books/` | `src/main/shelf`, `src/main/papers` |
| Search on the web with your own key, and files from there | `src/main/web` |
| Models, connections, chats, tools | `src/main/ai` |
| Speech | `src/main/voice`. TinyASR runs as WebAssembly, see `src/main/voice/tinyasr/README.md` |
| Shell, tabs, explorer, project path | `src/renderer/app` |
| Build log and first build status | `src/main/build-log.ts`, `src/shared/build-log.ts`, `src/renderer/app/BuildLog.tsx` |
| PDF and EPUB reader | `src/renderer/reader` |
| Notes and code editor | `src/renderer/editor` |
| Run, terminals, looking for mistakes | `src/main/code`, `src/renderer/code` |
| Chat | `src/renderer/chat` |
| Graph | `src/renderer/graph` |

The build log is separate from `path.json`. Generating another path cannot rewrite observations. Only the builder marks the first build done. Do not infer completion from an exit code or send log entries without a tick from the builder. `SendChecks.tsx` shows the exact text that goes to the model.

Treat text from books, notes and the AI as untrusted data. Do not insert it as raw HTML. Hidden instructions can still mislead a model.
NAQSH contains no code copied from LearnHarness or other AGPL projects.

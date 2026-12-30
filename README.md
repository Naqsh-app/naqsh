# NAQSH

```
███╗   ██╗ █████╗  ██████╗ ███████╗██╗  ██╗
████╗  ██║██╔══██╗██╔═══██╗██╔════╝██║  ██║
██╔██╗ ██║███████║██║   ██║███████╗███████║
██║╚██╗██║██╔══██║██║▄▄ ██║╚════██║██╔══██║
██║ ╚████║██║  ██║╚██████╔╝███████║██║  ██║
╚═╝  ╚═══╝╚═╝  ╚═╝ ╚══▀▀═╝ ╚══════╝╚═╝  ╚═╝
```

*naqsh* (نقش): to engrave. What you understand stays.

**Build with knowledge, not with luck.** NAQSH is a desktop app like an AI code editor, but the explorer holds
books. You say what you want to build. It finds the pages that matter, in your own books, in free ones or in papers. Read them, or
ask for the most important ideas and words in short. Then build from that, knowing what you do.

NAQSH is a guide, not a tutor. How deep you go is your choice. Whoever wants the knowledge to stay finds ways to study it too.

![A first build in NAQSH: the plot, and what was expected beside what came out](docs/images/building.png)

**[Introduction](docs/INTRODUCTION.md) · [Why use it](docs/WHY-NAQSH.md) · [How it works](docs/HOW-IT-WORKS.md) · [Get started](docs/GETTING-STARTED.md) · [Questions](docs/FAQ.md)**

## What it does

- **Guide:** your goal becomes a project path. Start with a small build, ask for **Essential concepts**, or **Plan checks**.
  The supporting pages are right below.
- **Build log:** keep the source or assumption, expected result, observation and next step with your project. A run can finish without errors and still give the wrong result.
- **Try an example project:** from the empty workspace, open a reference PDF and run a Python temperature logger, without
  connecting an AI.
- **The short way:** no time to read? Ask for the most important ideas and words. You get a few of each, what to choose or check
  because of them, and links to the pages. Then you build.
- **Read:** PDF and EPUB, find in the book (Ctrl+F), search across all books and notes (Ctrl+Shift+F). Select a sentence to
  have it explained, or to put it in the chat or a note.
- **Papers:** search arXiv, and add a paper to your books with one click, when a book is not enough.
- **The web:** with a free key from Tavily, Exa or Brave Search, the AI also finds articles, manuals and course notes. PDFs are added with one click.
- **Study, if you want:** let the AI teach you step by step, quiz you, ask for your guesses before you read and what stayed after,
  or check your work. It asks, you think.
- **Remember, if you want:** a few of your words come back each day, until they stay.
- **Notes:** plain `.md` files with `[[links]]`. You choose who writes them: you (recommended), you together, or the AI.
- **Graph:** your books, steps, words and notes, and how they connect. A word counts as yours when you explained it in
  your own words.
- **Build:** by default, NAQSH asks before the AI edits files in `project/` or runs a command.
- **Code:** write programs with mistakes marked while you type, run them with one key, and let the AI explain an error or repair it.
- **Models:** Claude (through your own Claude Code, or a key), ChatGPT, Gemini, Copilot and more, or a model on your own computer
  with Ollama. Switch at the bottom of the chat.
- **Voice:** dictate, and have answers read aloud. Both run on your computer.
- **Share:** save a project path as one file. Review the text, including short quotes and term meanings, before sharing.

A project is a normal folder: `books/`, `notes/`, `project/`, and `.naqsh/` for the app's own state.

## Install (Ubuntu, Debian)

The Linux beta comes as an **unsigned** `naqsh_amd64.deb` on the [releases page](https://github.com/naqsh-app/naqsh/releases).
Use APT to install the package and its dependencies. See [Get started](docs/GETTING-STARTED.md#1-install).

To build it yourself: `npm install`, then `npm run package -- --linux deb`. You find it in `dist/`.

## Develop

    npm start            # build and run
    npm test             # unit tests, no AI
    npm run typecheck
    bash scripts/check-deb.sh dist/naqsh_amd64.deb  # clean Ubuntu install in Docker

Licence: [AGPL-3.0-or-later](LICENSE). See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

[docs/LIMITS.md](docs/LIMITS.md) says what does not work yet.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains the parts.

## Good to know

- Your AI provider can receive messages, project context, pages, notes, files and command output. Dictation, reading
  aloud, library search and the graph run on this computer. Book titles are looked up at openlibrary.org.
  When you or the AI search for papers, the search words go to arxiv.org.
  If you connect a web search, the AI's search words go to that service.
- Commands can reach outside `project/` and use the internet. Check [what you allow](docs/PRIVACY-AND-SAFETY.md#when-the-ai-builds).
- [Undo](docs/LIMITS.md#undo) covers recorded changes in `project/`, not every effect of a command. Back up important work.
- We know of no independent security review.
- Scanned books without text can be read, but not searched or selected.

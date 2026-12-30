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
- **Build:** the AI works in your project folder. You see and allow every change and every command, or let it work by itself.
- **Code:** write programs with mistakes marked while you type, run them with one key, and let the AI explain an error or repair it.
- **Models:** Claude (through your own Claude Code, or a key), ChatGPT, Gemini, Copilot and more, or a model on your own computer
  with Ollama. Switch at the bottom of the chat.
- **Voice:** dictate, and have answers read aloud. Both run on your computer.
- **Share:** save a project path as one file for others. It never contains the books or your notes.

A project is a normal folder: `books/`, `notes/`, `project/`, and `.naqsh/` for the app's own state.

## Install (Ubuntu, Debian)

Download `naqsh_amd64.deb` from the [releases](https://github.com/naqsh-app/naqsh/releases) and double-click it. It is a beta for Linux.
[Get started](docs/GETTING-STARTED.md) shows the rest.

To build it yourself: `npm install`, then `npm run package -- --linux deb`. You find it in `dist/`.

## Develop

    npm start            # build and run
    npm test             # unit tests, no AI
    npm run typecheck

Licence: [AGPL-3.0-or-later](LICENSE). See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

[docs/LIMITS.md](docs/LIMITS.md) says what does not work yet.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains the parts.

## Good to know

- Your messages, and the pages, notes and project files the AI reads, go to the AI provider you choose. Dictation, reading
  aloud, search and the graph stay on this computer. Book titles are looked up at openlibrary.org.
  When you or the AI search for papers, the search words go to arxiv.org.
  If you connect a web search, the AI's search words go to that service.
- Everything the AI changes can be taken back with one click. On Linux, its commands can change only the project folder. On Windows
  and macOS they can reach further, and the question before each command says so. Commands can use the internet: read them first.
  Commands that you let run by themselves have no internet and none of your other files, and exist only on Linux.
- Nobody independent has tested the security yet.
- Linux comes first: it is tested on Ubuntu 24.04. An earlier version was tried on one Windows computer. macOS was never tried.
- Scanned books without text can be read, but not searched or selected.

# Known limits

Checked for version 0.8.0 on Ubuntu 24.04. This list says what we know does not work, or was not tested.

## Not tested
- Version 0.8.0 on Windows. An earlier version was tried on one computer. macOS was never tried.
- Complete chats with ChatGPT, Gemini, Grok and Copilot accounts, and local models on a real Ollama.
- A real screen reader, and a disk that is really full.
- Nobody outside the project has tested the security.

## Protection
- On Windows and macOS, commands of the AI are not confined. The question before each command says so.
- The AI can run commands without asking only on a Linux that can lock them in (kernel 6.2 or newer). Elsewhere they always ask.
- What you start yourself with Run or in the terminal is not confined.
- An allowed command can use the internet and services on this computer, and can read most files that are not in the usual places for keys.
- NAQSH knows files with keys by their names, such as `.env`, `secrets.toml` or `id_ed25519`. It cannot know a key in a file with another name.
- When such a file comes into the project while a command runs that nobody was asked about, NAQSH stops the command within about a second. In
  that second the command can read it.
- A project from someone else that says the AI writes the notes is treated as "Together": each note and each meaning is asked about. The AI
  writes notes without asking only in a project where you chose that yourself in Settings, on this computer.

## Files
- A part of an EPUB with more than 40,000 tags or 2 million signs is shown as text, without pictures and layout. After 3 million letters it is cut, and says so.
- A project whose books, notes or project folder is itself a link does not open.
- Notes in UTF-16 or old Windows encodings cannot be edited. They are not changed.
- Undo also takes back what you edited in the project folder while a command was running. "Put back" returns it.
- If you rename a project folder while it is open, the next save makes the old folder again, with that note.
- Projects with tens of thousands of files are slow.

## Code
- **Plan checks** asks for a test plan. The AI can make mistakes. Compare actual results with the source. A command exit code describes only that process. Saved chats can be edited, and older chats may have no exit status recorded.
- Mistakes are marked in Python, C, C++ and JSON only, and not on Windows. For Python these are mistakes of grammar and unknown names, not of types. On macOS the compiler is not confined while it looks.
- On Windows, in a narrow terminal, a long file name in the output is broken over two lines. The link on it does not work then. "Go to line" does for Python, not always for compilers.
- Run compiles one C or C++ file. For programs of several files, use the terminal.
- There is no completion by AI while you type, no jump to a definition, no debugger, and no view of Git.

## Books
- Scanned pages have no text, so they cannot be searched.
- A few broken books keep the window busy. NAQSH then asks if you want to start the window again.
- After a project moves to another place, its books are read again once.
- An answer links to a paper on arXiv only when a search in this chat found it, or when you named it. Addresses on other sites are not
  checked. Paper links in chats from before version 0.6.1 are shown as words.
- A linked book counts only on the computer where you linked it. On another computer you add it again.
- What the AI finds on the web was checked by nobody. It has read only a few lines of each result until the file is in your library.
- NAQSH adds only PDF and EPUB files with a direct link. It does not log in anywhere, and it does not turn web pages into books.
- Sites known for copies without permission are left out. The list cannot be complete.
- The search on the web was tested on Linux with a real Tavily key. For Exa and Brave Search we tested only that they refuse a wrong key.
- Papers come only from arXiv. Other fields, such as medicine, are hardly there. Formulas in titles are simplified.
- How well the AI teaches depends on the model. It was tried with Claude Sonnet 5.6.
- Open tabs are not restored, and the download of the speech models cannot be cancelled.

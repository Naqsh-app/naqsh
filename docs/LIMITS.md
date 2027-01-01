# Known limits

Version 0.8.5. The package is installed on a minimal Ubuntu 24.04 before each release. Version 0.8.2 was also started from its menu entry as a normal user, in a virtual machine, with the sandbox on. See [installation and signing](GETTING-STARTED.md#1-install).

## Not tested
- Version 0.8.5 on Windows. An earlier version was tried on one computer. We have not tried macOS on real hardware.
- Complete chats with ChatGPT, Gemini, Grok and Copilot accounts, and local models on a real Ollama.
- A real screen reader, and a disk that is really full.
- We know of no independent security review.

## Protection
- Linux confinement needs a working helper, Landlock version 3 or later and seccomp. Without it, an approved command can change files outside `project/`. See [command permissions](PRIVACY-AND-SAFETY.md#when-the-ai-builds).
- Checks for secrets can miss files or values. An automatic command can read a new key file before NAQSH detects it and tries to stop the command.
- If an imported project says the AI writes notes, NAQSH uses **Together** unless you chose AI notes for that folder on this computer.

## Undo
**Undo** reverses the recorded file changes in `project/` for one answer. **Put back** reapplies them.
NAQSH keeps copies in `.naqsh/undo/` for the last 30 answers with recorded changes across all chats in the project.
Deleting a chat removes its copies.

- Before an AI command, NAQSH saves up to 20,000 files, 10 MB per file and 300 MB total. It skips links, unreadable files and folders such as `.git`, `node_modules`, `.venv`, `build`, `dist`, `out` and `target`.
- Check the file list at the end of the answer. The **Undo does not cover** warning names up to six gaps and counts the rest. Some changes can go undetected.
- Avoid editing files while a command runs. NAQSH compares files before and after the command, so Undo can remove your edits too. If file contents change later, Undo can refuse to proceed.
- Undo cannot reverse network requests or changes outside `project/`. Keep a separate backup.

## Files
- A part of an EPUB with more than 40,000 tags or 2 million signs is shown as text, without pictures and layout. After 3 million letters it is cut, and says so.
- A project whose books, notes or project folder is itself a link does not open.
- Notes in UTF-16 or old Windows encodings cannot be edited. They are not changed.
- If you rename a project folder while it is open, the next save makes the old folder again, with that note.
- Projects with tens of thousands of files are slow.

## Code
- **Build log** entries and the first build's status are editable records, not independent verification. A revised goal or first build no longer shows the old completion mark. Earlier checks stay in the project. Save your check before leaving the project. The log holds up to 1,000 checks or 4 MB.
- **Plan checks** asks for a test plan. The AI can make mistakes. Compare actual results with the source. A command exit code describes only that process. Saved chats can be edited, and older chats may have no exit status recorded.
- Mistakes are marked in Python, C, C++ and JSON only, and not on Windows. For Python these are mistakes of grammar and unknown names, not of types. Without Linux confinement, code checkers run with your permissions.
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
- **Dictation makes mistakes with numbers.** In one of our tests "320 millivolts" became "320000 volts". Check numbers and units before you send or record them.
- The small speech models hear one language at a time. Dialects can be harder for them than formal Arabic. Very fast speech, or a very quiet sentence, can lose words without a mark. We tested with public recordings and computer voices, not yet with many real people.
- Open tabs are not restored, and the download of the speech models cannot be cancelled.

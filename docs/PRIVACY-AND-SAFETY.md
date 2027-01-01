# Privacy and safety

In plain words. The technical version is in [SECURITY.md](../SECURITY.md).

## Your data

**There is no NAQSH account and no NAQSH server.** We do not receive your books, notes, chats or project, and the app does not
send us statistics.

| What | Where it goes |
|---|---|
| Books, notes, words, graph, chats | Stored on your computer |
| Messages, project context, pages, notes, files and command output used by the AI | Sent to the model you chose, local or remote |
| Your voice | The recording stays on your computer and is not kept. The text goes to the model you chose when you send it. With Hands-free on, that is as soon as you stop |
| Words the AI or you search books with, at most 150 letters for the AI | openlibrary.org |
| Search words for papers | arxiv.org |
| Words the AI searches the web with, at most 150 letters | Tavily, Exa or Brave Search. Only if you connect one |
| A file from the web that you click to add | The site it lies on sees your internet address, as when you open it in a browser |
| Keys and sign-ins | Stored on your computer. Programs running as you may be able to read them. |

What an AI provider does with your messages is written in its own rules. Look at them before you use private material.

## When the AI builds

By default, NAQSH asks before a direct edit in `project/` or a shell command. It shows the proposed edit or command, not every effect of a script.
The AI can read files and save a project path without asking. Your choice of who writes notes also affects term meanings.

- **Allow** approves one action. **Allow all** lets later actions of the same kind run in that chat without another prompt. Quitting the app clears chat approvals.
- **Auto: files** allows direct edits. **Auto: all** also allows restricted commands on supported Linux systems. NAQSH remembers this choice for the project folder on this computer. Switching to **Ask me first** does not clear chat approvals.
- **Auto: all** alone does not approve commands that request internet access, lack confinement or trigger a key warning. An **Allow all** choice in the chat can still cover them.

### What commands can access

- **With Linux confinement**, NAQSH limits file writes to `project/`, temporary folders and a package cache. A standard command can still read most other files, see process command lines and contact the internet or local services. NAQSH blocks some common locations for keys and browser data.
- **For restricted commands under Auto: all**, NAQSH blocks direct network access and limits reads in your home folder. These commands can still read files outside `project/`, including system files and developer tools. Command output can go to the AI even when the command is offline.
- **Without confinement**, even on Linux, a command can read, change or delete files wherever your account can. The approval prompt warns you. **Run** and the **terminal** also use your own permissions, regardless of the AI settings.

The AI's file reader blocks names such as `.env`, but commands can read those files. NAQSH tries to hide keys in the output. It can miss them. Keep secrets out of the project.

## Books and projects from others

The reader blocks scripts and remote content in books. Text in a book or project can still mislead the AI into proposing a command or sending a search query.

A shared path can include your goal, steps, term meanings, source links and short quotes. Review it before sharing.

**Build log** entries are saved in `.naqsh/build-log.json`. NAQSH does not include them in shared paths. The AI gets a check only when you tick it and send it. No check is ticked for you. What waits in the message box goes only with the message box, not with other buttons. You see the exact text first. After that it is part of that chat, on your computer and at your AI provider. Recording from Run saves the filename and exit code, not the terminal output. Sharing the whole folder shares the log and other project state. Do not put secrets in it.

## What you should do

1. Read each command and any scripts it runs before you allow it.
2. Do not run programs from a project you do not trust.
3. Back up important work. [Undo](LIMITS.md#undo) can miss changes or include your own edits.

## What we cannot promise

NAQSH is a beta. We know of no independent security review. See [Known limits](LIMITS.md).
Please report security problems privately as described in [SECURITY.md](../SECURITY.md).

# Privacy and safety

In plain words. The technical version is in [SECURITY.md](../SECURITY.md).

## Your data

**There is no NAQSH account and no NAQSH server.** We do not receive your books, notes, chats or project, and the app does not
send us statistics.

| What | Where it goes |
|---|---|
| Books, notes, words, graph, chats | They stay on your computer |
| Your messages, and the pages, notes and files the AI reads | To the AI provider you chose. With a model on your own computer they stay there |
| Your voice | It stays on your computer |
| Words the AI or you search books with, at most 150 letters for the AI | openlibrary.org |
| Search words for papers | arxiv.org |
| Words the AI searches the web with, at most 150 letters | Tavily, Exa or Brave Search. Only if you connect one |
| A file from the web that you click to add | The site it lies on sees your internet address, as when you open it in a browser |
| Keys and sign-ins | In a file on your computer that only your user account can read |

What an AI provider does with your messages is written in its own rules. Look at them before you use private material.

## When the AI builds

- It asks before it changes a project file or runs a command, and shows everything that will happen.
- You can allow one kind of action for a whole chat. Do that only when you know why.
- You can let it work by itself in one project: only files, or files and commands. A project from someone else cannot switch this on.
  Commands that nobody was asked about have no internet, and cannot read your other files. If the project has files with keys, such as `.env`, NAQSH asks anyway. That matters because a page of a book can
  hold hidden orders for the AI. Where this lock does not exist, commands always ask.
- The AI cannot open files such as `.env`. If a command prints a key from one, the AI gets `[hidden key]`. This is a help, not a guarantee:
  a command can print a key in another form, and NAQSH does not know a key that lies in a file with an ordinary name.
- One click takes back the changes of an answer.
- On Linux, a command can write only in your project, in temporary folders and in its own cache. It cannot read the usual places for
  keys, passwords and browser data. It can use the internet, read most other files, and see which other programs run and with which
  command line.
- On Windows and macOS this protection does not exist yet. The question before each command says so.

**What you start yourself** (the Run button and the terminal) is not locked in. It can do what you can do, as in any other editor. In a project
that was not made on this computer, NAQSH asks once if you trust it.

If you choose that the AI writes your notes, it saves new notes and the project path without asking.

## Books and projects from others

People share books, paths and whole projects, so NAQSH treats them with care:

- A book cannot run programs or load anything from the internet.
- A project from someone else cannot make NAQSH read or change files outside its folder.
- A shared path holds only steps, words and book titles.
- Hidden signs that could disguise a command are made visible.

## What you should do

1. Read each command before you allow it.
2. Do not run programs from a project of someone you do not trust.
3. Keep a copy of important work. NAQSH is a beta.

## What we cannot promise

NAQSH is a beta, and nobody independent has tested its security yet. What it does not do is in [Known limits](LIMITS.md). If you find a
problem, please tell us privately, as [SECURITY.md](../SECURITY.md) describes.

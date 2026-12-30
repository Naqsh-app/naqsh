# Security

Please report problems privately, through "Report a vulnerability" on the project's GitHub page, not in a public issue.

**What protects you**
- The window can reach your computer only through a small list of calls.
- The AI asks before it changes a file of your project or runs a command, unless you allowed that yourself.
- On Linux, commands of the AI are confined: they can write only in your project, in temporary folders and in a cache of their own, and
  cannot read the usual places for keys, sign-ins and browser data. In /proc they can see which other programs run and with which
  command line, but not their environment. Commands that nobody was asked about also have no internet and cannot read your other files.
- A command in a project with files such as `.env` is always asked about. The keys found in them are hidden in what the AI gets to see.
- Keys and sign-ins stay in a file that only your user account can read.
- Books cannot run scripts or load anything from the internet. A paper is downloaded only after you click, and only from arxiv.org.
- A file from the web is downloaded only after you click, only encrypted, never from this computer or your own network, and it must really be
  a PDF or an EPUB. The key of a search service goes only to that service.

**What does not protect you**
- On Windows and macOS, commands of the AI are not confined. The question before each command says so.
- A command you allow can use the internet and read most of your other files. Read it before you allow it.
- Hiding keys is a help, not a guarantee. A command you allow can print a key in another form, and a key in a file with an ordinary
  name is not known to us.
- Hidden orders in a book can still make the AI search for something odd. A search is at most 150 letters and goes only to Open Library,
  arXiv or the search service you connected.
- Programs you start yourself, with Run or in the terminal, have your own rights.
- NAQSH is a beta. Nobody independent has tested its security.

More in plain words: [Privacy and safety](docs/PRIVACY-AND-SAFETY.md) and [Known limits](docs/LIMITS.md).

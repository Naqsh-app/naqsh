# What NAQSH can do

Version 0.8.5. What does not work yet is in [Known limits](LIMITS.md).

## Start with a small build
- **Build log:** record a check on the project path or from a finished Run. Link a source page, compare expected and observed results and write down the next step. You decide when the first build is done. You can reopen it or ask for a next build.
- **Your checks and the AI:** the AI does not see the build log. Tick **Send my checks too** before **Suggest next build**, or press **Ask about my checks**. You choose the checks and see the exact text first.
- **Decision and why:** a check can hold what you decided because of it. The latest decision is shown when you open the project again.
- **Project path:** the first build comes first. Start building, ask for **Essential concepts**, or choose **Plan checks** for expected results. Read the supporting pages when you want.
- **Try an example project:** a two-page sensor reference and a Python simulation with three checks. No model or hardware needed. Run requires Python 3.
- **Command results:** the chat shows recorded exit codes, timeouts and stops. They describe what ran, not whether a design is correct.

## Find out what to read
- **Your own books:** PDF and EPUB. Copy them into the project or link a whole folder.
- **40 free books** to add with one click, about programming, computer systems, electronics, control, robotics, signals, machine
  learning, mathematics, physics, games, design and business. Two are in Arabic, two in French. The files come from the authors and
  publishers.
- **Research papers** from arXiv, by search or as an answer in the chat.
- **The web:** when your books, the free shelf and arXiv have nothing that fits, the AI searches online for articles, manuals, course notes and
  free books. You connect Tavily, Exa or Brave Search with your own key; all three had a free allowance in December 2026. A PDF or EPUB is
  added with one click. Anything else opens in your browser: save it as a PDF, drop it into the window, and the AI can use it.
- **Share a path** as one small file with steps, term meanings and short quotes. It does not bundle books, notes or chats.

## Read
- Find in the book, table of contents, zoom, dark pages, two books side by side.
- Search in all books and notes at once. In our test, a search in a book with 573 pages took about 30 milliseconds.
- Select a sentence to have it explained, to put it in the chat, or to add it to a note with its page.

![Free books](images/free-books.png)

## Study
- **Teach me, Quiz me, Before I read, After I read, Check my work.** More in [How it helps you learn](LEARNING-METHOD.md).
- **Remember:** words come back after 1, 3, 7, 16, 35 and 90 days.
- **Words:** a list of all terms of your project, with their page and your own explanation.
- **Graph:** steps, words, notes and books, and how they connect.

![Ways to study](images/study-menu.png)

## Write
- Plain Markdown notes with `[[links]]`, saved while you type.
- Links from a note to the exact sentence in a book.
- You decide who writes: you, you and the AI together, or the AI.
- Arabic and other languages written from right to left work, also line by line in one note.

## Build
- **Guide** finds what to read, **Ask** explains, **Build** changes files in your project.
- **Ask me first** is the default for direct edits in `project/` and shell commands. You can approve one action or allow more of the same kind in that chat.
- Below the message box, you can allow automatic edits for this project. On supported Linux systems, you can also allow restricted commands. See [command access](PRIVACY-AND-SAFETY.md#what-commands-can-access).
- **Undo** and **Put back** apply to the [recorded file changes](LIMITS.md#undo) in one answer.

## Write code
- Colours, folding, words to complete, several cursors, and the right indentation for each language.
- **Mistakes are marked while you type** in Python, C, C++ and JSON. NAQSH can run Python or a compiler to check the text without running your program.
- **Run** (F5) for Python, C, C++, JavaScript, TypeScript, Go, Java, Rust and shell files. The language has to be installed on your computer.
  C and C++ are compiled into the folder `build`. A Python project with a `.venv` uses it.
- When a program fails: go to the line, let the AI **explain the error** (it asks you first what you think), or let it **fix it**.
- **Pictures** that your program makes, such as a plot, open in a tab and change when you run it again.
- A real terminal below the editor, also for programs that ask you something.
- Send selected lines to the chat with Ctrl+L.

What NAQSH does not have: completion by AI while you type, jumping to a definition, and a debugger.

## Choose your AI
- Claude, through your own Claude Code or with a key. ChatGPT, Gemini, Grok, GitHub Copilot, Mistral, DeepSeek, OpenRouter and more.
- Exact versions, for example Claude Opus 5.6 or 5.5, and thinking levels.
- Models on your own computer with Ollama or a similar server.
- Tokens and estimated cost are shown under the chat.

We tried a full chat with Claude. See [Known limits](LIMITS.md#not-tested) for gaps in testing.

![Choosing a model](images/models.png)

## Speak and listen
- Dictate, and have answers read aloud. Both run on your computer.
- Arabic, English and French have a small model each (TinyASR, about 35 MB). It hears one language at a time. For a mix or another language there is Whisper (about 375 MB).
- When you spoke and no words came out, `[...]` marks the place. Hands-free does not send such a message.
- Hands-free: what you say is sent as a question in Ask mode, and the answer is read aloud. You start and stop the microphone yourself. The answer can only look things up: it cannot change notes, words, your project path or files, and it cannot run commands. What waits in the message box stays there. If you change the chat, the model or the project while you speak, your words wait in the message box.

## Make it yours
- Seven colour themes: Lapis, Zellige, Pomegranate, Ink, Paper, Saffron and Jasmine.
- Wallpapers with stars or letters, or your own picture. In a project each star is one of your words, and it fills with colour when
  you explained it yourself.
- Works with the keyboard alone, from a small window to a very wide one.

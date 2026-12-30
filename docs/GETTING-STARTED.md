# Get started

You need about ten minutes, and an AI you can connect.

## 1. Install

NAQSH runs on Linux with a 64-bit Intel or AMD processor. It was tried on Ubuntu 24.04.

1. Download `naqsh_amd64.deb` from the [releases page](https://github.com/naqsh-app/naqsh/releases).
2. Double-click it, or run `sudo apt install ./naqsh_amd64.deb` in the folder where it is.
3. Open **NAQSH** from your applications.

You can also build it yourself. The [README](../README.md) says how.

## 2. Connect an AI

The first screen asks which AI you want to use. Choose what you already have:

| You have | Choose | Cost |
|---|---|---|
| Claude Pro or Max, and Claude Code on this computer | Claude (Claude Code), then **Use it** | Part of your plan |
| A ChatGPT plan | ChatGPT / OpenAI, then **Sign in** | Part of your plan |
| No plan | Google Gemini, then **Use a key** | Google gives a free key, with limits |
| A key from Anthropic, OpenAI, xAI, Mistral and others | That provider, then **Use a key** | You pay for what you use |
| A strong computer | A model on your own computer (Ollama) | No cost per message |

You can add more later and switch at the bottom of the chat. For learning, choose a strong model. Small models make more mistakes.

## 3. Your first project

To try NAQSH without an AI, choose **Look around first**, then **Try an example project** in the empty window. It creates a separate temperature logger project. Open page 1 of the sensor reference, then open `convert.py` and review it. With Python 3 installed, press F5. Look for `250 mV = 25 C`. This is a simulation, not a hardware test.

With a model connected, write in the chat on the right.

1. **Write your goal** in one sentence. Good goals can be seen or measured:
   - "Make my motor stop shaking"
   - "A weather station that sends data to my phone"
   - "Understand and train a small neural network from scratch"
2. **Look at First build** at the top of the project path. Choose **Start building** for a plan, **Essential concepts** for the ideas behind it, or **Plan checks** for inputs and expected results. A plan does not run any checks.
3. **Check the result.** Expand the steps in the answer to see commands and recorded exit codes. Check the output against what you expected. An exit code of zero alone does not prove the result is right.
4. **Read in depth if you want.** Open a page, or add a missing book and choose **Find the pages**. Select a sentence to ask about it. Use **Study** for practice.

Next time the app opens with the project you had open last. All the others are under **Projects**, the first button on the
left side.

## 4. Useful keys

| Key | What it does |
|---|---|
| Ctrl+P | Go to anything: books, notes, commands |
| Ctrl+F | Find in this book |
| Ctrl+Shift+F | Search all books and notes |
| Ctrl+L | Go to the chat |
| `/` in the chat | Ways to study |
| F5 | Run the program you have open |
| Ctrl+` | Show or hide the terminal |
| Ctrl+/ | Make a comment, in code |
| Ctrl+Shift+N | New project |
| Ctrl+N | New note |
| Ctrl+G | Graph |
| Ctrl+D | Dictate. In code: select the next place with the same word |
| Ctrl+B and Ctrl+J | Hide or show the left side and the chat |
| Ctrl+\ | Put two things side by side |

## 5. Tips

- **Small goals first.** An afternoon is a good size for the first thing you build.
- **No time to read?** Write "give me the most important ideas and words in short". Then build from those.
- **Write your own notes**, even short ones. The AI can write them, but you learn less.
- **Say what you have**: "I have an Arduino and one servo". The path fits better.
- **Read each command** before you allow it. Let the AI work by itself only when you could have said yes yourself.
- **A few minutes a day** with "Remember" and "Quiz me" helps more than one long evening.

## If something does not work

- **"No AI is connected"**: open Settings with the wheel at the bottom left.
- **The AI answers slowly**: a lower thinking level, next to the model name, is faster.
- **A scanned book finds nothing**: scanned pages are pictures without text. NAQSH cannot search them yet.
- **Something else**: see the [questions](FAQ.md) and [known limits](LIMITS.md), or open an issue on GitHub.

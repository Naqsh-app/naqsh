# Introducing NAQSH

**Build with knowledge, not with luck.**

NAQSH is a desktop app that guides you through building what you want, so that you know what you are doing. It looks like a modern AI
code editor, with one big difference: next to your project you find **books**.

You write what you want to build. NAQSH finds what matters for it: a short path of exact pages, and the words you need. You read them
beside the AI, or you ask for the most important ideas and words in short. Then you build, step by step, and you know why it works.

![A first prompt becomes a project path](images/reading-path.png)

![The first build, with expected and observed results](images/building.png)

## The name

*Naqsh* (نقش) is an Arabic word for engraving. An old saying compares learning when you are young to engraving in stone: it stays.
That is the idea of the app. What you understand stays with you. What a machine wrote for you does not.

## The problem

Today an AI can write a program for you in a minute. That feels like progress until something breaks:

- You cannot tell if the answer is right.
- You do not know the word for what is wrong, so you cannot ask for it.
- You change numbers until it seems to work, and hope.

The missing part is not more code. It is a small amount of knowledge at the right moment.

## The idea

For most projects you do not need a whole course. You need a few ideas, in the right order, from a source you can trust. NAQSH finds
them, and stays beside you while you build.

It is a guide, not a tutor. You choose how deep you go:

- **The short way:** ask for the most important ideas and words of your subject, and build from those.
- **The deep way:** read the pages, let the AI ask you questions, and keep the knowledge for good. This part is optional. It is for those
  who want to leave with more in their head than when they came.

| Step | What happens |
|---|---|
| 1. Say your goal | "Make a small robot arm stop where I want, without shaking" |
| 2. Get a path | A few short steps with exact pages, and the first small thing worth building |
| 3. Read, or get it in short | The book opens on the right page, with the sentence marked. Or the AI gives you the main ideas and words, with links to the pages |
| 4. Go deeper, if you want | Explain words yourself, get quizzed, write notes that grow into a graph |
| 5. Build | Write code yourself or review the AI's proposed edits and commands. You can change [what needs approval](PRIVACY-AND-SAFETY.md#when-the-ai-builds). |
| 6. Check | Compare the result with the prediction. Save your observations and your next step in the build log. |

## Who it is for

- **Students** who build projects and want more than a grade.
- **Makers and self-taught builders** who are tired of code they cannot explain.
- **Engineers** who enter a new field and need its words quickly.
- **Teachers** who want to give a group the same good path through real books.

## Where it stands

NAQSH is free and open source (AGPL-3.0). It is a **beta for Linux**, tried on Ubuntu 24.04. Windows and macOS versions are prepared
but not tested. You bring your own AI, for example a Claude or ChatGPT plan, a key, or a model on your own computer.

Next: [Why NAQSH](WHY-NAQSH.md) · [How it works](HOW-IT-WORKS.md) · [Get started](GETTING-STARTED.md)

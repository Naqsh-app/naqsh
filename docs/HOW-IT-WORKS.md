# How NAQSH works

One example from beginning to end. The pictures come from a real session with Claude. The learner was played by a second AI, so that no
private chat is shown.

## 1. You say what you want to build

> Make a small robot arm stop where I want, without shaking

NAQSH opens in its main window: books and notes on the left, the chat on the right. No form and no course to choose. One sentence in the
chat is enough, and your project begins.

![The first window](images/home.png)

## 2. You get a project path

The AI looks for the few ideas that decide whether this project works. It searches your books, reads the pages, and puts them in
order. In this example it took less than half a minute and gave five steps:

1. How the arm corrects itself, like a spring and a brake
2. How to judge the motion and tune the settings
3. How to stop the arm from sagging under its own weight
4. Why a gentle start and stop shakes less
5. What software cannot fix: weak motors and loose gears

Each step has the pages, the words you will learn, and the reason why **your** project needs it. The app checks that every page and
quote exists before it shows the path. A source that is not in your library yet is shown as such, and nobody has checked its pages.

The first build is at the top, with the reading steps below it. Choose **Essential concepts** for a summary, or **Plan checks** for a
way to test the result.

![The project path](images/reading-path.png)

**You do not have the book?** NAQSH has a shelf of 40 free books that you add with one click. For newer topics it can find research
papers on arXiv. If a good book is not free, it tells you which one and which chapters.

## 3. You read, or you get it in short

The book opens on the page, with the sentence marked. Select something you do not understand and ask. The answer uses your books and
links to the pages it used.

![Reading beside the chat](images/reading.png)

**You do not want to read?** Write that. The AI gives you the few ideas and words that decide whether your project works, what to choose or
check because of each, and links to the pages. Then you go on with step 6.

## 4. You make it yours, if you want

This step and the next are for those who want the knowledge to stay. You can build without them. Press **Study** or type `/`:

- **Before I read:** guess first, even if you are wrong.
- **Teach me:** one small step at a time.
- **After I read:** close the book and write what stayed.
- **Quiz me:** questions that become harder when you are right.
- **Check my work:** an honest look at what you built.

In the example the learner asked why the arm shakes. The AI did not explain it. It gave a small number example and asked:
*"At the exact moment the arm reaches 45 degrees, how hard is the motor pushing, and is the arm standing still or moving?"*
Whoever answers that has found the reason alone.

![A lesson](images/teach-me.png)

## 5. Your knowledge becomes a map

Books, steps, words and notes are connected in a graph. A word lights up when you explained it correctly in your own words. Notes are
plain text files, and you link them with `[[double brackets]]`.

![The graph](images/graph.png)

## 6. You build

Switch to **Build**. For anything new, the AI first writes a short plan with the words you learned, and the test that will show whether
it works. Then it proposes one small change at a time. You see each change and each command, and you allow it or not. After that it runs
the test and tells you the real result, also when it failed.

When you trust the way it works, you can let it go on without asking, for files or also for commands. You can also write the code yourself,
run it with F5, and let the AI explain the error when it fails.

Everything it changed can be taken back with one click.

## 7. It stays

Tomorrow, **Remember** asks you a few words again. The ones you know come back later and later, the others sooner.

## What happens inside

| Part | Where it runs |
|---|---|
| Your books, notes, search, graph, words | On your computer |
| Dictation and reading aloud | On your computer, after a download of about 520 MB |
| The AI that answers | At the provider you chose, or on your computer with a local model |
| Free books and papers | Downloaded from the author, the publisher or arXiv, when you click |
| Web search, if you connect one | Your key goes only to that service. It gets the search words, not your files |

There is no NAQSH server and no NAQSH account.

A project is a normal folder:

```
My robot arm/
  books/      your PDF and EPUB files
  notes/      your notes, plain Markdown
  project/    what you build
  .naqsh/     the path, the words and the chats
```

Next: [Get started](GETTING-STARTED.md) · [All features](FEATURES.md) · [Privacy and safety](PRIVACY-AND-SAFETY.md)

# How NAQSH works

One example from beginning to end. The pictures come from a real session with Claude. The answers of the user were
written by an AI too, so that no private chat is shown.

## 1. You say what you want to build

> Make a small robot arm stop where I want, without shaking

NAQSH opens in its main window: books and notes on the left, the chat on the right. No form and no course to choose. One sentence in the
chat is enough, and your project begins.

![The first window](images/home.png)

## 2. You get a project path

The AI looks for the few ideas that decide whether this project works. It searches your books, reads the pages, and puts them in
order. In this example it gave a first build, a simulation of one joint, and six steps:

1. How a controller uses a sensor to correct the arm
2. A software spring and a software brake
3. Judging the motion and tuning it
4. Holding the arm up against gravity
5. Asking for a gentle move, not a jump
6. When the problem is the hardware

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

**You do not want to read?** Press **Essential concepts**. The AI gives you the few ideas and words that decide whether your project
works, what to choose or check because of each, and links to the pages. It says which parts are its own assumptions. Then you go on
with step 6.

![Essential concepts](images/essential-concepts.png)

## 4. You make it yours, if you want

This step and the next are for those who want the knowledge to stay. You can build without them. Press **Study** or type `/`:

- **Before I read:** guess first, even if you are wrong.
- **Teach me:** one small step at a time.
- **After I read:** close the book and write what stayed.
- **Quiz me:** questions that become harder when you are right.
- **Check my work:** an honest look at what you built.

In the example the learner asked why the arm shakes. The AI did not explain it. It gave a simple case and asked:
*"You let go of the arm at rest, some distance from the target, on the smooth table with no friction. Describe what it does from then
on, including what the push does along the way."*
Whoever answers that has found the reason alone.

![A lesson](images/teach-me.png)

## 5. Your knowledge becomes a map

Books, steps, words and notes are connected in a graph. A word lights up when you explained it correctly in your own words. Notes are
plain text files, and you link them with `[[double brackets]]`.

![The graph](images/graph.png)

## 6. You build

Press **Start building**. For anything new, the AI first writes a short plan with the words you learned, and the test that will show whether
it works. In the example it said before it wrote any code: with this spring alone the arm will stop at about 38.4 degrees, not at 45,
because gravity pulls it down.

By default, NAQSH asks before each direct edit or command. In this example the AI ran the simulation. It stopped at 38.41 and
38.39 degrees. The plot opened beside the answer.

![The result beside the plot](images/building.png)

This was a simulation with assumed numbers. It says nothing yet about a real arm, and the answer says so too.

In **Build log**, you can keep that distinction with the result. For this check, choose **Simulation**. Record the prediction (38.4°), the two observations (38.41° and 38.39°) and the assumed arm parameters. A useful next step is to compare those parameters with measurements before choosing a motor.

You can change [what needs approval](PRIVACY-AND-SAFETY.md#when-the-ai-builds). Check the file list under the answer.
[Undo](LIMITS.md#undo) covers recorded changes in `project/`, not everything a command does.

You can also write the code yourself, run it with F5 and ask the AI about errors.

## 7. It stays

Tomorrow, **Remember** asks you a few words again. The ones you know come back later and later, the others sooner.

## What happens inside

| Part | Where it runs |
|---|---|
| Your books, notes, library search, graph, words | Stored or processed locally. Text the AI uses goes to your chosen model. |
| Dictation and reading aloud | On your computer, after a download: about 35 MB to dictate Arabic, English or French, 375 MB for other languages, 150 MB to read aloud |
| The AI that answers | At the provider you chose, or on your computer with a local model |
| Free books and papers | Downloaded from the author, the publisher or arXiv, when you click |
| Web search, if you connect one | The search service gets your key and the search words the AI chooses. |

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

# foliate-js, vendored

From https://github.com/johnfactotum/foliate-js at commit `78914aef4466eb960965702401634c2cb348e9b1` (2026-05-01), MIT, see `LICENSE`.
Not the npm package of that name, which somebody else published.

Only what EPUB needs: `epub.js`, `epubcfi.js`, `paginator.js`, `fixed-layout.js`, and `vendor/zip.js`
(a build of zip.js, https://github.com/gildas-lormeau/zip.js, BSD-3-Clause, see `vendor/LICENSE-zip.txt`).

Changes, each marked with "NAQSH" in the code:
- `paginator.js` and `fixed-layout.js`: the frames that show a book are sandboxed without `allow-scripts`.
- `paginator.js`: `expand` does nothing once the frame is gone, instead of throwing.
- `paginator.js`: `scroller` gives the reader the scrolling element.

- `epub.js`: the addresses in a style sheet are found with a pattern that cannot become slow, and `srcset` and processing
  instructions are left alone, because `clean.ts` takes them out.

The `.d.ts` files are ours.

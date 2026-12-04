# Gala Feud

A host-led family survey game for the 2026 gala. The host manages teams manually while the screen displays the question and reveals answers. It runs as a static site: no build step, dependencies, or backend required.

## Play locally

Serve the repository root over HTTP so the browser can load the question JSON. For example, with Node.js installed:

```sh
npx serve .
```

Open the local URL printed by the command. The current round and revealed answers are saved in that browser's local storage.

## Edit questions

Edit [data/questions.json](data/questions.json). Keep exactly 15 rounds and six answers per round. Change each answer's `text` to update what appears on the board.

## Publish with GitHub Pages

1. Push this repository to GitHub.
2. Open the repository's **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, select the branch containing the game and the `/(root)` folder, then save.
4. Open the Pages URL GitHub provides.

Reveal answers by clicking a tile or using keys `1` through `6`. Space reveals the next answer; left and right arrows change rounds. **Present** enters a clean fullscreen board; press `F` or `Escape` to leave it. Revealed answers, round, and sound setting persist in the current browser; **New game** clears the board. Sound cues are generated in the browser and do not require audio files.

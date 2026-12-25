# Solitaire

Klondike, FreeCell and Hearts as an installable, offline-capable web app.

- **Winnable deals**: every deal is proven solvable by a solver (in a Web Worker) before it's shown. Toggleable.
- **Real hints**: each hint is the next step of an actual winning line, and following hints stays on that line.
- **A back for every deal**: the deal number sets the gearing of an engraved rosette. Win a deal and its back is kept in the cabinet, where it can be dealt again.
- Original court cards, table light that follows the time of day, and a rose-window finale.
- Tap-to-move or drag, unlimited undo, draw 1 / draw 3, auto-finish, optional safe auto-play.
- Stats per mode (win %, streaks, best time/moves/score), resume on reload, themes, left-handed layout.
- Procedural SVG cards and synthesised sound. The only bundled assets are two typefaces, Besley for the cards and Bigshot One for the interface (both SIL Open Font License).

## Develop

```sh
npm install
npm run dev     # http://localhost:5173
npm test        # rules + solver tests (every solution is replayed through the rules engine)
npm run build   # static site in dist/
```

## Structure

- `src/core/`: game-agnostic cards and RNG, Klondike rules (pure functions), solver, and the game record (saves are a replayable list of moves). No DOM.
- `src/worker/`: solver worker (deal generation, hints).
- `src/ui/`: renderer and input (`game.ts`), layout, card art (`cardFace.ts`, `courts.ts`, `cardBack.ts`), finale, sound, storage.
- `src/sw.js`: service worker; each build precaches itself as one complete set.
- `src/main.ts`: HUD, sheets (menu, settings, stats, win), keyboard.

A new solitaire adds a rules module beside `klondike.ts` and `freecell.ts`, an entry in `rules.ts`, and a layout if it needs one. The table (`src/ui/game.ts`) plays anything that satisfies `Rules`.

Hearts has its own table (`src/ui/heartsTable.ts`), rules (`src/core/hearts.ts`) and computer opponents (`src/core/heartsAI.ts`), who decide only from what a player in their seat could know.

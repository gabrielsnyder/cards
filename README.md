# Solitaire

Classic Klondike solitaire as an installable, offline-capable web app.

- **Winnable deals**: every deal is proven solvable by a solver (in a Web Worker) before it's shown. Toggleable.
- **Real hints**: the hint comes from an actual winning line from your current position, and the game tells you when no win can be found.
- Tap-to-move or drag, unlimited undo, draw 1 / draw 3, auto-finish, optional safe auto-play.
- Stats per mode (win %, streaks, best time/moves/score), resume on reload, themes, left-handed layout.
- Procedural SVG cards and synthesised sound: no image or audio assets.

## Develop

```sh
npm install
npm run dev     # http://localhost:5173
npm test        # rules + solver tests (every solution is replayed through the rules engine)
npm run build   # static site in dist/
```

## Structure

- `src/core/`: game-agnostic cards and RNG, Klondike rules (pure functions), solver. No DOM.
- `src/worker/`: solver worker (deal generation, hints).
- `src/ui/`: renderer and input (`game.ts`), layout, card art, sound, storage.
- `src/main.ts`: HUD, sheets (menu, settings, stats, win), keyboard.

New solo games should add a rules module beside `klondike.ts`; the card art, sound, storage and sheet UI are reusable.

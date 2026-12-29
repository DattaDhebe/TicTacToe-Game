# Tic Tac Toe

[![Game tests](https://github.com/DattaDhebe/TicTacToe-Game/actions/workflows/test.yml/badge.svg?branch=master)](https://github.com/DattaDhebe/TicTacToe-Game/actions/workflows/test.yml)

Play against the computer or share a screen with a friend. Run the HTML game in a modern browser or play the Bash version in a terminal. Both work offline after download.

[![Tic Tac Toe game preview. Coral X beats mint O on the diagonal from square 1 to 9. Click to play.](assets/gameplay.svg)](https://dattadhebe.github.io/TicTacToe-Game/)

**[Play in your browser](https://dattadhebe.github.io/TicTacToe-Game/)** · [Download ZIP](https://github.com/DattaDhebe/TicTacToe-Game/archive/refs/heads/master.zip) · [Terminal game](#play-in-a-terminal)

## How to play

X opens. Take turns picking an empty square. Complete a row, column or diagonal to win. A full board without a winner is a draw.

**Try the move in the animation.** Choose **2 Players** and play `1 → 2 → 5 → 4 → 9`. X wins on the diagonal. Replay the first three moves and try O on **9** instead. That blocks the diagonal, but X can now play **7** to threaten two lines at once. Only one of **3** and **4** can be blocked.

### Browser controls

For offline play, extract the ZIP and open [docs/index.html](docs/index.html) from the extracted folder. Keep its scripts, stylesheet, artwork and fonts together. No installation or build step is required.

| Action | Control |
| --- | --- |
| Place a mark | Tap or click a square, or press **1–9**. The top row is **1–3** and the bottom row is **7–9**. |
| Navigate with the keyboard | Tab to the board, move with the arrow keys and press **Enter** or **Space**. |
| Find a strong move | **Hint** highlights the square that Hard would choose. You decide whether to play it. |
| Take back a move | **Undo** removes the last turn in local play or your move and the CPU reply in solo play. It works until the round ends. |
| Play again | **New round** clears the board and keeps scores. **Reset scores** clears the board and the active scoreboard after confirmation. |
| Sound and motion | Use the speaker button for sound effects. Animations respect the reduced-motion preference on your device. |

### Choose an opponent

| Mode | How it plays |
| --- | --- |
| **Easy** | The computer picks a random free square. |
| **Medium** | It wins if it can, blocks an immediate threat, then picks a random free square. |
| **Hard** | It explores possible replies using [minimax](docs/engine.js). With perfect play from both sides, the game ends in a draw. |
| **2 Players** | Player 1 takes X and Player 2 takes O on the same device. |

You play X against the browser CPU. Each difficulty and local play have separate win and draw counts. The game saves those counts in browser storage when available. The current board resets on reload. No sign-in or remote score service is required.

## Play in a terminal

Use Bash on Linux, macOS, Windows Subsystem for Linux or Git Bash. From the repository folder, run one of these commands.

```bash
bash TicTacToe.sh          # Play against the computer
bash TicTacToe.sh --local  # Two people at one keyboard
bash TicTacToe.sh --help   # Show controls
```

In solo play, press **Enter** for the coin toss. The winner takes X and goes first. The computer follows the Medium strategy. Enter a free square number and press **Enter**. Invalid or occupied squares leave the same player on turn. Enter **q** to quit or **y** after a round to play again.

## Development

| File | Purpose |
| --- | --- |
| [TicTacToe.sh](TicTacToe.sh) | Standalone terminal game, coin toss, input validation and replay |
| [docs/index.html](docs/index.html) · [style.css](docs/style.css) | Board, dialogs, keyboard focus and responsive layout |
| [docs/game.js](docs/game.js) | Turns, CPU timer, hints, undo, sound and score storage |
| [docs/engine.js](docs/engine.js) | Win detection, move selection and minimax search |
| [docs/art/](docs/art/) · [assets/gameplay.svg](assets/gameplay.svg) | Original vector characters, title and animated README preview |
| [tests/](tests/) | Terminal, strategy and browser regression tests |

The browser game uses plain HTML, CSS and JavaScript. Its bundled [Nunito Bold](docs/fonts/) subset is distributed under the [SIL Open Font License](docs/fonts/OFL.txt).

### Run the checks

Use Bash and Node.js 22 for the first three checks. The browser test also needs Python 3 and Google Chrome. Set `CHROME_BIN` to use a different Chromium executable. No npm packages are needed.

```bash
bash tests/terminal.sh
node --check docs/game.js
node --test tests/engine.test.js
python3 tests/browser.py
```

The [test workflow](.github/workflows/test.yml) runs on pushes and pull requests. The strategy tests check every row, column and diagonal, distinguish last-move wins from draws, and explore every legal opponent reply against Hard playing either mark. The browser checks exercise five viewport sizes and play through wins, draws, hints, undo and resets in a temporary profile.

### GitHub Pages

The [published game](https://dattadhebe.github.io/TicTacToe-Game/) serves a copy of `docs/` at the root of the [gh-pages branch](https://github.com/DattaDhebe/TicTacToe-Game/tree/gh-pages). The test workflow checks changes on `master`. To publish a new tested version from a local clone, first review the changes to the site and then update the publishing branch.

```bash
git fetch origin master gh-pages
git diff --stat origin/gh-pages^{tree} origin/master:docs
```

If the site files look right, publish that exact folder with a fast-forward commit.

```bash
site=$(git commit-tree origin/master:docs -p origin/gh-pages -m "Publish game from $(git rev-parse --short origin/master)")
git push origin "$site:refs/heads/gh-pages"
```

### Publish a fork

In **Settings → Pages**, select **Deploy from a branch**, choose the branch containing the game and select **/docs**. Save and use the address GitHub displays. Update the play links, download URL and test badge in your fork’s README.

Found a bug? [Open an issue](https://github.com/DattaDhebe/TicTacToe-Game/issues/new) with the game mode, move sequence, expected result and browser or Bash version.

Created by [Datta Dhebe](https://github.com/DattaDhebe).

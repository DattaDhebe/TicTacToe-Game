# Tic-Tac-Toe · Bash

A terminal game exercise using Bash arrays, board state, player symbols and row/column checks.

**BASH · TIC-TAC-TOE · LEARNING**

## What is included

The implementation is contained in [TicTacToe.sh](TicTacToe.sh). It demonstrates a three-by-three board, display functions, cell updates and checks for occupied positions.

## Check the script before playing

This is a historical practice project. The current script prints the board and exits before the coin toss. It needs Bash 4 or later for associative arrays.

From the repository root, check the syntax without starting the game.

```bash
bash -n TicTacToe.sh
```

On Bash 5.2, the check exits with status 2 and reports an unexpected `then` on line 302. The preceding line in [`checkWinOrLoss`](TicTacToe.sh#L301-L305) starts with `f` instead of `if`.

Once the syntax check passes, you can try the game interactively on Linux or WSL.

```bash
bash TicTacToe.sh
```

A successful syntax check only confirms that Bash can parse the script. The turn loop and win checks still need testing. Press Ctrl+C to stop the script.

---

Part of [Datta Dhebe's engineering portfolio](https://github.com/DattaDhebe).

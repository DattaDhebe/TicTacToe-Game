#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
bash -n TicTacToe.sh
source ./TicTacToe.sh

fail() {
    printf 'FAIL: %s\n' "$1" >&2
    exit 1
}

expect() {
    [[ $1 == *"$2"* ]] || fail "Missing '$2' in output: $1"
}

local_game() {
    printf '%s\n' "$@" | bash TicTacToe.sh --local
}

# Exercise all rows, columns and diagonals through the actual turn loop.
for moves in '1 4 2 5 3' '4 1 5 2 6' '7 1 8 2 9' \
             '1 2 4 5 7' '2 1 5 4 8' '3 1 6 4 9' \
             '1 2 5 4 9' '3 1 5 2 7'; do
    read -r -a sequence <<< "$moves"
    output=$(local_game "${sequence[@]}")
    expect "$output" 'X wins!'
done
output=$(local_game 1 2 3 5 8 6 4 7 9)
expect "$output" 'Draw!'
output=$(local_game 1 2 3 4 5 6 8 7 9)
expect "$output" 'X wins!'
[[ $output != *'Draw!'* ]] || fail 'Win on square nine counted as a draw'

# A rejected move must leave the same player on turn. Replay must clear the board.
output=$(local_game '' 0 10 01 x '2+1' 1 1 4 2 5 3 y 1 4 2 5 9 6 n)
expect "$output" 'Enter one number from 1 to 9.'
expect "$output" 'Square 1 is occupied.'
expect "$output" 'X wins!'
expect "$output" 'O wins!'
output=$(local_game q 1 4 2 5 3)
[[ $output != *'wins!'* ]] || fail 'Continued after quit'
output=$(bash TicTacToe.sh --local </dev/null)
expect "$output" 'Thanks for playing!'
output=$(printf '\n1\nq\n' | bash TicTacToe.sh)
expect "$output" 'You are'
expect "$output" 'Computer ('
expect "$output" 'Thanks for playing!'
output=$(bash TicTacToe.sh --help)
expect "$output" '--local'
if bash TicTacToe.sh --oops >/dev/null 2>&1; then fail 'Accepted unknown flag'; fi

# Both players threaten a win. Finishing a line takes priority over blocking.
board=(_ X X 3 O O 6 7 8 9)
[[ $(cpu_move O X) == 6 ]] || fail 'O missed a win'
[[ $(cpu_move X O) == 3 ]] || fail 'X missed a win'
board=(_ X X 3 4 O 6 7 8 9)
[[ $(cpu_move O X) == 3 ]] || fail 'O missed a block'
board=(_ X 2 3 4 O 6 7 8 9)
[[ $(cpu_move X O) == [2346789] ]] || fail 'Computer chose an occupied square'
board=(_ X O X X O O O X X)
if cpu_move O X >/dev/null; then fail 'Computer played on a full board'; fi
printf 'Terminal game tests passed.\n'

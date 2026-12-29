#!/usr/bin/env bash
# Empty squares show their own numbers. Index zero stays unused.
board=()

show_board() {
    local start
    printf '\n'
    for start in 1 4 7; do
        printf '  %s | %s | %s\n' "${board[start]}" "${board[start+1]}" "${board[start+2]}"
        if (( start < 7 )); then
            printf ' ---+---+---\n'
        fi
    done
    printf '\n'
}

has_line() {
    local line a b c
    for line in '1 2 3' '4 5 6' '7 8 9' '1 4 7' '2 5 8' '3 6 9' '1 5 9' '3 5 7'; do
        read -r a b c <<< "$line"
        if [[ ${board[a]} == "$1" && ${board[b]} == "$1" && ${board[c]} == "$1" ]]; then
            return 0
        fi
    done
    return 1
}

cpu_move() {
    local cpu=$1 opponent=$2 mark cell
    local options=()
    for cell in {1..9}; do
        if [[ ${board[cell]} == "$cell" ]]; then
            options+=("$cell")
        fi
    done
    (( ${#options[@]} )) || return 1

    # Try a winning move first, then block an immediate loss.
    for mark in "$cpu" "$opponent"; do
        for cell in "${options[@]}"; do
            board[cell]=$mark
            if has_line "$mark"; then
                board[cell]=$cell
                printf '%s\n' "$cell"
                return 0
            fi
            board[cell]=$cell
        done
    done
    printf '%s\n' "${options[RANDOM % ${#options[@]}]}"
}

play_round() {
    local mode=$1 turn=X other=O cpu='' move count=0
    board=(_ {1..9})

    if [[ $mode == cpu ]]; then
        read -r -p 'Press Enter to toss a coin (q to quit) > ' move || return 1
        [[ $move == [qQ] ]] && return 1
        if (( RANDOM % 2 )); then
            cpu=O
            printf 'You are X. You go first.\n'
        else
            cpu=X
            printf 'You are O. Computer goes first.\n'
        fi
    fi

    show_board
    while (( count < 9 )); do
        if [[ $turn == "$cpu" ]]; then
            move=$(cpu_move "$turn" "$other") || return 1
            printf 'Computer (%s) plays %s.\n' "$turn" "$move"
        else
            read -r -p "$turn  Pick a square (1-9, q to quit) > " move || return 1
            if [[ $move == [qQ] ]]; then
                return 1
            elif [[ $move != [1-9] ]]; then
                printf 'Enter one number from 1 to 9.\n'
                continue
            elif [[ ${board[move]} != "$move" ]]; then
                printf 'Square %s is occupied. Try again.\n' "$move"
                continue
            fi
        fi

        board[move]=$turn
        count=$((count + 1))
        show_board
        if has_line "$turn"; then
            printf '%s wins!\n' "$turn"
            return 0
        fi
        other=$turn
        if [[ $turn == X ]]; then turn=O; else turn=X; fi
    done
    printf 'Draw!\n'
}

main() {
    local mode=cpu again
    if (( $# == 1 )) && [[ $1 == --local ]]; then
        mode=local
    elif (( $# == 1 )) && [[ $1 == --help || $1 == -h ]]; then
        printf '%s\n' 'Usage: bash TicTacToe.sh [--local]' \
            'Play against the computer (coin toss), or pass --local for two players.' \
            'X starts. Pick a free square from 1 to 9, or enter q to quit.' \
            'Complete a row, column or diagonal to win.'
        return 0
    elif (( $# )); then
        printf 'Usage: bash TicTacToe.sh [--local | --help]\n' >&2
        return 2
    fi

    printf 'Tic-Tac-Toe  /  X starts  /  Three in a row wins\n'
    while play_round "$mode"; do
        read -r -p 'Play again? [y/N] ' again || break
        [[ $again == [yY] || $again == [yY][eE][sS] ]] || break
    done
    printf 'Thanks for playing!\n'
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
    main "$@"
fi

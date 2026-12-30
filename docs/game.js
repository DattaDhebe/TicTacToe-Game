(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const board = byId('board');
  const isOnline = document.documentElement.dataset.rooms === 'true';
  const badges = startBadges(isOnline);
  let rooms;
  const level = byId('level');
  const sound = byId('sound');
  const confirmation = byId('confirm');
  const reaction = byId('reaction');
  let reactionTimer;
  const cells = Array.from({ length: 9 }, (_, index) => {
    const button = document.createElement('button');
    button.className = 'cell';
    button.dataset.key = index + 1;
    button.innerHTML = '<svg aria-hidden="true"><use/></svg>';
    button.addEventListener('click', () => play(index));
    board.append(button);
    return button;
  });

  // The move list is the only source of board state. X plays on even indexes.
  let moves = [];
  let firstMoveAt;
  let mode = 'cpu';
  let difficulty = level.value;
  let hint = null;
  let pendingCPU;
  let audio;
  const clips = new Map();
  let stopClip;
  let pendingCue;
  const scores = new Map();
  const storagePrefix = 'dhebe-tictactoe:';
  const markAt = index => index % 2 ? 'O' : 'X';
  const scoreKey = () => mode === 'cpu' ? difficulty : 'local';
  const position = () => {
    const squares = Array(9).fill('');
    moves.forEach((cell, index) => { squares[cell] = markAt(index); });
    return squares;
  };

  function getScore() {
    const key = scoreKey();
    if (!scores.has(key)) {
      let saved;
      try {
        saved = JSON.parse(localStorage.getItem(storagePrefix + key));
      } catch { /* Use in-memory scores when storage is unavailable. */ }
      const valid = ['X', 'O', 'draw'].every(k => Number.isSafeInteger(saved?.[k]) && saved[k] >= 0);
      scores.set(key, valid ? saved : { X: 0, O: 0, draw: 0 });
    }
    return scores.get(key);
  }

  function saveScore() {
    const score = getScore();
    try {
      localStorage.setItem(storagePrefix + scoreKey(), JSON.stringify(score));
    } catch { /* The in-memory score is still current. */ }
  }

  window.addEventListener('storage', event => {
    if (isOnline) return;
    if (event.key === null) scores.clear();
    else if (event.key.startsWith(storagePrefix)) scores.delete(event.key.slice(storagePrefix.length));
    else return;
    render();
  });

  function effect(frequency) {
    if (sound.getAttribute('aria-pressed') !== 'true' || !audio) return;
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    const now = audio.currentTime;
    tone.frequency.setValueAtTime(frequency, now);
    tone.frequency.exponentialRampToValueAtTime(frequency * .55, now + .1);
    gain.gain.setValueAtTime(.075, now);
    gain.gain.exponentialRampToValueAtTime(.001, now + .14);
    tone.connect(gain).connect(audio.destination);
    tone.start();
    tone.stop(now + .15);
  }

  // Decode once after the player enables sound. Network moves can then use
  // the same unlocked context as the short, synthesized board clicks.
  function loadClips() {
    if (clips.size || location.protocol === 'file:') return;
    for (const name of ['win', 'loss', 'draw']) {
      const clip = fetch('sounds/' + name + '.mp3')
        .then(response => response.arrayBuffer())
        .then(bytes => audio.decodeAudioData(bytes))
        .catch(() => null);
      clips.set(name, clip);
    }
  }

  async function playClip(name) {
    if (sound.getAttribute('aria-pressed') !== 'true') return;
    // Opening the downloaded game directly permits media playback but not fetch.
    if (location.protocol === 'file:') {
      const track = new Audio('sounds/' + name + '.mp3');
      stopClip = () => track.pause();
      await track.play().catch(() => {});
      return;
    }
    const source = audio.createBufferSource();
    const stop = () => { if (source.buffer) source.stop(); };
    stopClip = stop;
    const buffer = await clips.get(name);
    if (stopClip !== stop) return; // Skipped or muted while the sound was loading.
    if (!buffer) {
      effect({ win: 840, loss: 260, draw: 480 }[name]);
      return;
    }
    source.buffer = buffer;
    source.connect(audio.destination);
    source.start();
  }

  function silenceClip() {
    pendingCue = null;
    stopClip?.();
    stopClip = null;
  }

  sound.addEventListener('click', () => {
    const enabled = sound.getAttribute('aria-pressed') !== 'true';
    try {
      audio ??= new AudioContext();
      if (enabled) {
        audio.resume();
        loadClips();
      } else {
        silenceClip();
      }
    } catch {
      byId('announcement').textContent = 'Sound is unavailable in this browser.';
      sound.disabled = true;
      return;
    }
    sound.setAttribute('aria-pressed', enabled);
    sound.querySelector('use').setAttribute('href', enabled ? '#sound-on' : '#sound-off');
    sound.title = enabled ? 'Turn sound off' : 'Turn sound on';
    effect(650);
  });

  function render() {
    const squares = position();
    const end = TicTacToe.result(squares);
    const turn = markAt(moves.length);
    const single = mode === 'cpu';
    const waiting = single && turn === 'O' && !end;
    const score = getScore();

    byId('cpu').setAttribute('aria-pressed', single);
    byId('local').setAttribute('aria-pressed', !single);
    byId('difficulty').hidden = !single;
    level.value = difficulty;
    byId('x-name').textContent = single ? 'You' : 'Player 1';
    byId('o-name').textContent = single ? 'CPU' : 'Player 2';
    byId('x-score').textContent = score.X;
    byId('o-score').textContent = score.O;
    byId('draws').textContent = score.draw;
    byId('undo').disabled = !moves.length || !!end;
    byId('hint').disabled = !!(waiting || end);
    byId('round').querySelector('span').textContent = end ? 'Play again' : 'New round';
    byId('stage').dataset.active = end ? end.winner || 'draw' : turn;
    const status = byId('status');
    if (end) {
      const outcome = single ? { X: 'You win!', O: 'CPU wins!' } : { X: 'X wins!', O: 'O wins!' };
      status.textContent = end.winner ? outcome[end.winner] : 'Draw!';
    } else {
      status.textContent = single ? (waiting ? 'Thinking…' : 'Your turn') : turn + '’s turn';
    }

    drawBoard(squares, turn, end, waiting);
  }

  function drawBoard(squares, turn, end, waiting) {
    cells.forEach((cell, i) => {
      const mark = squares[i];
      cell.setAttribute('aria-disabled', !!(mark || waiting || end));
      cell.setAttribute('aria-label', 'Square ' + (i + 1) + ', ' + (mark || 'empty') + (hint === i ? ', suggested' : ''));
      cell.classList.toggle('occupied', !!mark);
      cell.classList.toggle('won', !!end?.line.includes(i));
      cell.classList.toggle('suggested', hint === i);
      cell.querySelector('use').setAttribute('href', (mark || turn) === 'X' ? '#x-mark' : '#o-mark');
    });
  }

  function closeReaction() {
    clearTimeout(reactionTimer);
    silenceClip();
    if (reaction.open) {
      reaction.close();
      badges.celebrate();
    }
  }

  byId('dismiss-reaction').onclick = closeReaction;
  reaction.oncancel = closeReaction;

  // A background tab can receive the last move before its player returns.
  function timeReaction() {
    clearTimeout(reactionTimer);
    if (!reaction.open || document.hidden) return;
    if (pendingCue) {
      playClip(pendingCue);
      pendingCue = null;
    }
    reactionTimer = setTimeout(closeReaction, 3000);
  }
  document.addEventListener('visibilitychange', timeReaction);

  function showReaction(winner, you, match) {
    const result = !winner ? 'draw' : !you ? 'shared' : winner === you ? 'win' : 'loss';
    const round = isOnline ? {
      mode: match.random ? 'random' : 'friend',
      round: match.round, moves: match.board.filter(Boolean).length, resultId: match.resultId,
    } : { mode: scoreKey(), moves: moves.length };
    badges.finish({ ...round, result, elapsedMs: match.elapsedMs });
    pendingCue = result === 'shared' ? 'win' : result;
    reaction.dataset.result = result;
    reaction.dataset.winner = winner || '';
    byId('reaction-title').textContent = result === 'draw' ? "It's a draw!" :
      result === 'loss' ? 'You lost!' : 'Congratulations!';
    byId('reaction-message').textContent = {
      win: 'You win!',
      loss: 'Better luck next round!',
      draw: 'The cat stole the trophy!',
      shared: (winner === 'X' ? 'Player 1' : 'Player 2') + ' (' + winner + ') wins!',
    }[result];
    reaction.querySelector('.happy .face-mark').textContent = winner;
    reaction.querySelector('.sad .face-mark').textContent = winner === 'X' ? 'O' : 'X';

    const shower = byId('shower');
    if (!shower.childElementCount) {
      for (let i = 0; i < 60; i++) {
        const piece = document.createElement('i');
        piece.style.left = (i + .5) * 100 / 60 + '%';
        piece.style.setProperty('--fall', 1.6 + Math.random() * 1.5 + 's');
        piece.style.setProperty('--offset', -Math.random() * 3 + 's');
        shower.append(piece);
      }
    }
    reaction.showModal();
    timeReaction();
  }

  function place(index) {
    const placedAt = performance.now();
    // Starting over or undoing every move restarts timing on the next mark.
    if (!moves.length) firstMoveAt = placedAt;
    hint = null;
    const mark = markAt(moves.length);
    moves.push(index);
    const end = TicTacToe.result(position());
    if (end) {
      getScore()[end.winner || 'draw']++;
      saveScore();
    }
    if (!end) effect(mark === 'X' ? 545 : 375);
    byId('announcement').textContent = mark + ' played square ' + (index + 1) + '.';
    render();
    if (end) showReaction(end.winner, mode === 'cpu' ? 'X' : null, { elapsedMs: Math.round(placedAt - firstMoveAt) });
    if (!end && mode === 'cpu' && mark === 'X') scheduleCPU();
  }

  // Pause a pending CPU turn while a dialog covers the board.
  function scheduleCPU() {
    clearTimeout(pendingCPU);
    pendingCPU = setTimeout(() => {
      if (document.querySelector('dialog[open]')) return;
      place(TicTacToe.chooseMove(position(), 'O', difficulty));
    }, 480);
  }

  function resumeRound() {
    if (mode === 'cpu' && moves.length % 2 && !TicTacToe.result(position())) scheduleCPU();
  }

  function play(index) {
    if (cells[index].getAttribute('aria-disabled') !== 'false') return;
    if (isOnline) rooms.play(index);
    else place(index);
  }

  function newRound() {
    clearTimeout(pendingCPU);
    closeReaction();
    moves = [];
    hint = null;
    byId('announcement').textContent = 'New round. X starts.';
    render();
  }

  byId('undo').addEventListener('click', () => {
    clearTimeout(pendingCPU);
    // If O already replied, restore the board from before the pair of moves.
    const count = mode === 'cpu' && moves.length % 2 === 0 ? 2 : 1;
    moves.splice(-count);
    hint = null;
    byId('announcement').textContent = 'Move undone.';
    render();
  });

  byId('hint').addEventListener('click', () => {
    hint = TicTacToe.chooseMove(position(), markAt(moves.length), 'hard');
    render();
    byId('announcement').textContent = 'Try square ' + (hint + 1) + '.';
  });

  function confirmAction(title, detail, button, action) {
    byId('confirm-title').textContent = title;
    byId('confirm-text').textContent = detail;
    byId('approve').textContent = button;
    confirmation.returnValue = 'cancel';
    confirmation.onclose = () => {
      if (confirmation.returnValue === 'ok') action();
      else resumeRound();
    };
    clearTimeout(pendingCPU);
    confirmation.showModal();
  }

  function start(nextMode, nextDifficulty) {
    const change = () => {
      mode = nextMode;
      difficulty = nextDifficulty;
      newRound();
    };
    if (moves.length && !TicTacToe.result(position())) {
      confirmAction('Start a new round?', 'This will clear the current board. Your scores will stay saved.', 'Start round', change);
    } else {
      change();
    }
  }

  byId('cpu').addEventListener('click', () => { if (mode !== 'cpu') start('cpu', difficulty); });
  byId('local').addEventListener('click', () => { if (mode !== 'local') start('local', difficulty); });
  level.addEventListener('change', () => {
    const selected = level.value;
    level.value = difficulty;
    start(mode, selected);
  });
  byId('round').addEventListener('click', () => start(mode, difficulty));
  byId('reset').addEventListener('click', () => {
    const name = mode === 'local' ? 'two-player mode' : 'the ' + difficulty + ' CPU';
    confirmAction('Reset scores?', 'Clear this board and all wins and draws for ' + name + '?', 'Reset', () => {
      scores.set(scoreKey(), { X: 0, O: 0, draw: 0 });
      saveScore();
      newRound();
    });
  });
  byId('help').addEventListener('click', () => {
    clearTimeout(pendingCPU);
    byId('instructions').showModal();
  });
  byId('instructions').addEventListener('close', resumeRound);
  if (!isOnline) byId('badge-case').addEventListener('close', resumeRound);

  document.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.repeat ||
        event.target === level || event.target instanceof HTMLInputElement ||
        document.querySelector('dialog[open]') || (isOnline && byId('online-panel').hidden)) return;
    if (/^[1-9]$/.test(event.key)) {
      const i = Number(event.key) - 1;
      cells[i].focus();
      play(i);
      return;
    }
    const i = cells.indexOf(event.target);
    if (i < 0) return;
    const movesByKey = {
      ArrowLeft: i % 3 ? i - 1 : i,
      ArrowRight: i % 3 === 2 ? i : i + 1,
      ArrowUp: i > 2 ? i - 3 : i,
      ArrowDown: i < 6 ? i + 3 : i,
    };
    if (Object.hasOwn(movesByKey, event.key)) {
      event.preventDefault();
      cells[movesByKey[event.key]].focus();
    }
  });

  if (isOnline) {
    rooms = startOnlineGame({ drawBoard, confirmAction, effect, showReaction, closeReaction });
  } else {
    if (typeof startLeaderboard === 'function') {
      startLeaderboard();
      byId('leaderboard-dialog')?.addEventListener('close', resumeRound);
    }
    render();
  }
})();

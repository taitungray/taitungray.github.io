import { getUniqueIdiomItems } from './state.js';
import { createDuelRounds, scoreDuelAnswer } from './duel-rounds.js';

const PLAYERS = ['玩家 1', '玩家 2'];

function append(parent, tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  parent.append(node);
  return node;
}

function button(parent, label, action, className = 'btn btn-secondary') {
  const node = append(parent, 'button', label, className);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function playerToken(parent, player) {
  const token = append(parent, 'span', String(player + 1), 'duel-token');
  token.dataset.player = player;
  token.setAttribute('aria-hidden', 'true');
  return token;
}

export function initDuel() {
  const entry = document.getElementById('mode-duel');
  const dialog = document.getElementById('duel-dialog');
  const stage = document.getElementById('duel-stage');
  const exit = document.getElementById('duel-exit');
  const continueButton = document.getElementById('duel-continue');
  let rounds = [];
  let turns = [];
  let results = [];
  let cards = [];
  let players = PLAYERS;
  let firstPlayer = 0;
  let phase = 'intro';
  let timed = false;
  let editingRematch = false;
  let stopTimer = () => {};
  let syncTimer = () => {};

  function resetStage(nextPhase, heading, label) {
    stopTimer();
    phase = nextPhase;
    stage.dataset.phase = nextPhase;
    stage.replaceChildren();
    dialog.scrollTop = 0;
    if (label) append(stage, 'p', label, 'duel-label');
    const title = append(stage, 'h3', heading);
    title.tabIndex = -1;
    title.focus();
  }

  function revealStage() {
    exit.hidden = true;
    stage.hidden = false;
    syncTimer();
    const heading = stage.querySelector('h3');
    heading?.focus();
  }

  function close() {
    stopTimer();
    dialog.close();
    if (window.history.state?.idiomDuel) window.history.back();
  }

  function back() {
    if (!exit.hidden) {
      revealStage();
      return;
    }
    if (phase === 'review' || (phase === 'intro' && editingRematch)) {
      editingRematch = false;
      showResults();
      return;
    }
    if (phase !== 'handoff' && phase !== 'question') {
      close();
      return;
    }
    stage.hidden = true;
    syncTimer();
    exit.hidden = false;
    continueButton.focus();
  }

  function start(rematch = false, settings = {}) {
    const previousIds = rematch
      ? new Set(rounds.flat().map(({ item }) => item.id))
      : new Set();
    const nextRounds = createDuelRounds(getUniqueIdiomItems(), previousIds);
    if (!nextRounds.length) {
      if (rematch) {
        showResults();
        append(stage, 'p', '可用的對戰題目不足，暫時無法再戰。', 'duel-label').setAttribute('role', 'status');
        return;
      }
      resetStage('intro', '目前無法開局');
      append(stage, 'p', '可用的對戰題目不足，請回到大廳後再試。');
      button(stage, '回主畫面', close);
      return;
    }
    rounds = nextRounds;
    players = settings.players ?? players;
    timed = settings.timed ?? timed;
    firstPlayer = settings.firstPlayer ?? (rematch ? 1 - firstPlayer : 0);
    editingRematch = false;
    turns = rounds.flatMap((pair, round) => {
      const first = (firstPlayer + round) % 2;
      return [first, 1 - first].map(player => ({ player, question: pair[player], round }));
    });
    results = [];
    cards = [true, true];
    handoff();
  }

  function intro(rematch = false) {
    editingRematch = rematch;
    const settings = {
      players: rematch ? players : PLAYERS,
      firstPlayer: rematch ? 1 - firstPlayer : 0,
      timed: rematch && timed
    };
    resetStage('intro', rematch ? '下局設定' : '同一支手機，輪流猜成語');
    const heading = stage.querySelector('h3');
    const intro = append(stage, 'div', '', 'duel-intro-panel');
    intro.append(heading);
    append(intro, 'p', '每人答 5 題，各有一次加倍機會。答完一起揭曉比分。');
    const setup = append(stage, 'div', '', 'duel-setup');
    const preset = append(setup, 'div', '', 'duel-preset');
    preset.setAttribute('role', 'group');
    preset.setAttribute('aria-label', '玩家稱呼');
    const updateOrder = () => {
      orderButtons.forEach(({ choice, name, position }, index) => {
        const starts = index === settings.firstPlayer;
        name.textContent = settings.players[index];
        position.textContent = starts ? '先答' : '後答';
        choice.setAttribute('aria-pressed', String(starts));
      });
    };
    const selectNames = family => {
      settings.players = family ? ['孩子', '家長'] : PLAYERS;
      standard.setAttribute('aria-pressed', String(!family));
      parentChild.setAttribute('aria-pressed', String(family));
      updateOrder();
    };
    const standard = button(preset, '玩家 1／2', () => selectNames(false), 'btn duel-toggle');
    const parentChild = button(preset, '孩子／家長', () => selectNames(true), 'btn duel-toggle');
    const orderLabel = append(setup, 'p', '第一輪誰先答？', 'duel-order-label');
    orderLabel.id = 'duel-order-label';
    const order = append(setup, 'div', '', 'duel-order');
    order.setAttribute('role', 'group');
    order.setAttribute('aria-labelledby', orderLabel.id);
    const orderButtons = PLAYERS.map((_, index) => {
      const choice = button(order, '', () => {
        settings.firstPlayer = index;
        updateOrder();
      }, 'btn duel-order-choice');
      playerToken(choice, index);
      const copy = append(choice, 'span', '', 'duel-order-copy');
      const name = append(copy, 'strong');
      const position = append(copy, 'small');
      return { choice, name, position };
    });
    selectNames(settings.players !== PLAYERS);
    const timerSetting = append(setup, 'label', '', 'duel-timer-setting');
    const timerCheckbox = append(timerSetting, 'input');
    timerCheckbox.type = 'checkbox';
    timerCheckbox.checked = settings.timed;
    timerCheckbox.addEventListener('change', () => { settings.timed = timerCheckbox.checked; });
    append(timerSetting, 'span', '每題限時 30 秒');
    button(setup, rematch ? '開始再戰' : '開始對戰', () => start(rematch, settings), 'btn btn-primary');
    heading.focus();
  }

  function handoff() {
    const turn = turns[results.length];
    if (!turn) {
      showResults();
      return;
    }

    const name = players[turn.player];
    const samePlayer = results.at(-1)?.player === turn.player;
    resetStage('handoff', samePlayer ? name + '繼續答' : '換' + name + '上場',
      '第 ' + (turn.round + 1) + '／' + rounds.length + ' 輪');
    const heading = stage.querySelector('h3');
    const playerCard = append(stage, 'div', '', 'duel-handoff-player');
    playerCard.dataset.player = turn.player;
    playerToken(playerCard, turn.player);
    playerCard.append(heading);
    append(playerCard, 'p', turn.question.type === 'image' ? '看圖猜成語' : '成語填空');

    const actions = append(stage, 'div', '', 'duel-handoff-actions');
    let doubled = false;
    if (cards[turn.player]) {
      const boost = button(actions, '', () => {
        doubled = !doubled;
        boost.setAttribute('aria-pressed', String(doubled));
        state.textContent = doubled ? '已選用' : '選用';
        guide.textContent = doubled
          ? '本題答對得 2 分，開始答題前可以取消。'
          : '每人一張，可以留到後面的題目。';
      }, 'btn duel-boost');
      boost.setAttribute('aria-label', '本題使用加倍牌');
      boost.setAttribute('aria-pressed', 'false');
      const emblem = append(boost, 'span', '×2', 'duel-boost-symbol');
      emblem.setAttribute('aria-hidden', 'true');
      const copy = append(boost, 'span', '', 'duel-boost-copy');
      append(copy, 'strong', '加倍牌');
      append(copy, 'span', '答對得 2 分');
      const state = append(boost, 'span', '選用', 'duel-boost-state');
      state.setAttribute('aria-hidden', 'true');
      const guide = append(actions, 'p', '每人一張，可以留到後面的題目。', 'duel-boost-guide');
      guide.id = 'duel-boost-guide';
      guide.setAttribute('aria-live', 'polite');
      boost.setAttribute('aria-describedby', guide.id);
    } else {
      append(actions, 'p', '加倍牌已用完', 'duel-boost-used');
    }
    button(actions, '開始答題', () => {
      if (doubled) cards[turn.player] = false;
      showQuestion(turn, doubled);
    }, 'btn btn-primary');
    heading.focus();
  }

  function showQuestion(turn, doubled) {
    const { question, player, round } = turn;
    resetStage('question', question.type === 'image' ? '圖片在說哪個成語？' : '選出缺少的字');
    const heading = stage.querySelector('h3');
    const status = append(stage, 'div', '', 'duel-turn-status');
    stage.prepend(status);
    const badge = append(status, 'span', '', 'duel-turn-player');
    badge.dataset.player = player;
    playerToken(badge, player);
    append(badge, 'span', players[player] + (doubled ? ' · 加倍' : ''));
    append(status, 'span', '第 ' + (round + 1) + '／' + rounds.length + ' 輪', 'duel-turn-round');
    const progress = append(status, 'div', '', 'duel-round-progress');
    progress.setAttribute('aria-hidden', 'true');
    rounds.forEach((_, index) => {
      const segment = append(progress, 'span');
      if (index <= round) segment.classList.add('reached');
    });

    let selected = null;
    let timeExpired = () => false;
    const submit = selectedAnswer => {
      if (phase !== 'question' || turns[results.length] !== turn) return;
      const timedOut = timeExpired();
      const answer = timedOut ? null : selectedAnswer;
      results.push({ ...turn, answer, timedOut, doubled, points: scoreDuelAnswer(question, answer, doubled) });
      handoff();
    };

    const startTimer = () => {
      if (!timed || phase !== 'question' || turns[results.length] !== turn || !dialog.open) return;
      const duration = 30_000;
      const timer = append(status, 'label', '', 'duel-timer');
      const timerLabel = append(timer, 'span', '答題時間');
      const meter = append(timer, 'progress');
      meter.max = duration / 1000;
      let remaining = duration;
      let deadline = null;
      let interval;
      timeExpired = () => deadline === null ? remaining <= 0 : performance.now() >= deadline;

      const render = () => {
        const low = remaining <= 5000;
        meter.value = remaining / 1000;
        const label = low ? '時間快到了' : '答題時間';
        if (timerLabel.textContent !== label) timerLabel.textContent = label;
        timer.classList.toggle('duel-timer-low', low);
      };
      const tick = () => {
        remaining = Math.max(0, deadline - performance.now());
        render();
        if (!remaining) submit(null);
      };
      syncTimer = () => {
        if (stage.hidden || document.hidden) {
          if (deadline === null) return;
          remaining = Math.max(0, deadline - performance.now());
          deadline = null;
          clearInterval(interval);
          render();
        } else if (deadline === null) {
          deadline = performance.now() + remaining;
          interval = setInterval(tick, 100);
          tick();
        }
      };
      stopTimer = () => {
        clearInterval(interval);
        document.removeEventListener('visibilitychange', syncTimer);
        syncTimer = stopTimer = () => {};
      };
      document.addEventListener('visibilitychange', syncTimer);
      render();
      syncTimer();
    };

    const questionBody = append(stage, 'div', '', 'duel-question-body');
    questionBody.append(heading);
    if (question.prompt) append(questionBody, 'p', question.prompt, 'duel-prompt');
    const imagePanel = append(questionBody, 'div', '', 'duel-media');
    imagePanel.hidden = question.type !== 'image';
    heading.focus();
    const answerPanel = append(stage, 'div', '', 'duel-answer-panel');
    const options = append(answerPanel, 'div', '', 'duel-options');
    const actions = append(answerPanel, 'div', '', 'duel-actions');
    const confirm = button(actions, '確認答案', () => submit(selected), 'btn btn-primary');
    confirm.disabled = true;
    button(actions, '跳過', () => submit(null));

    const choices = question.options.map(option => {
      const choice = button(options, option, () => {
        selected = option;
        choices.forEach(node => node.setAttribute('aria-pressed', String(node === choice)));
        confirm.disabled = false;
      }, 'fill-option-btn duel-choice');
      choice.setAttribute('aria-pressed', 'false');
      return choice;
    });

    if (question.type === 'image') {
      options.hidden = actions.hidden = true;
      const loadImage = () => {
        imagePanel.replaceChildren();
        append(imagePanel, 'p', '載入圖片中…').setAttribute('role', 'status');
        const image = document.createElement('img');
        image.className = 'duel-image';
        image.alt = '請依插畫選出成語';
        image.draggable = false;
        image.addEventListener('load', () => {
          imagePanel.replaceChildren(image);
          options.hidden = actions.hidden = false;
          startTimer();
        }, { once: true });
        image.addEventListener('error', () => {
          imagePanel.replaceChildren();
          append(imagePanel, 'p', '圖片載入失敗。');
          button(imagePanel, '重新載入', loadImage);
        }, { once: true });
        image.src = question.item.image;
      };
      loadImage();
    } else {
      startTimer();
    }
  }

  function showResults() {
    const totals = players.map((_, index) =>
      results.filter(turn => turn.player === index).reduce((sum, turn) => sum + turn.points, 0));
    const winner = totals[0] > totals[1] ? 0 : 1;
    resetStage('results', totals[0] === totals[1] ? '平手！' : players[winner] + '獲勝！');
    const arena = append(stage, 'div', '', 'duel-results-arena');
    const heading = stage.querySelector('h3');
    const celebration = append(arena, 'img', '', 'duel-celebration');
    celebration.src = 'assets/icons/ui_celebrate.webp';
    celebration.alt = '';
    arena.append(heading);
    const score = append(arena, 'div', '', 'duel-score');
    players.forEach((name, index) => {
      const card = append(score, 'div');
      card.dataset.player = index;
      playerToken(card, index);
      const answers = results.filter(turn => turn.player === index);
      const correct = answers.filter(turn => turn.points > 0).length;
      const timedOut = answers.filter(turn => turn.timedOut).length;
      const skipped = answers.filter(turn => turn.answer === null && !turn.timedOut).length;
      append(card, 'span', name, 'duel-player-name');
      append(card, 'strong', String(totals[index]), 'duel-points');
      const misses = answers.length - correct - skipped - timedOut;
      append(card, 'p', '答對 ' + correct + ' ・ 答錯 ' + misses
        + (skipped ? ' ・ 跳過 ' + skipped : '') + (timedOut ? ' ・ 超時 ' + timedOut : ''));
      const roundsPlayed = append(card, 'div', '', 'duel-score-rounds');
      roundsPlayed.setAttribute('aria-label', '各輪結果');
      answers.forEach(({ points, answer, timedOut, round }) => {
        const mark = append(roundsPlayed, 'span', timedOut ? '時' : points ? '✓' : answer === null ? '–' : '×');
        mark.dataset.result = timedOut ? 'timeout' : points ? 'correct' : answer === null ? 'skipped' : 'wrong';
        const outcome = timedOut ? '超時' : points ? '答對' : answer === null ? '跳過' : '答錯';
        mark.setAttribute('aria-label', '第 ' + (round + 1) + ' 輪，' + outcome);
      });
      const boost = answers.find(turn => turn.doubled);
      if (boost) append(card, 'p', '第 ' + (boost.round + 1) + ' 輪加倍：' + (boost.points ? '得 2 分' : '得 0 分'));
    });

    const actions = append(arena, 'div', '', 'duel-actions');
    button(actions, '再戰一局', () => start(true), 'btn btn-primary');
    button(actions, '調整下局設定', () => intro(true));

    const misses = results.filter(turn => !turn.points);
    if (!misses.length) {
      append(arena, 'p', '兩位都答對了所有題目！', 'duel-perfect');
      heading.focus();
      return;
    }
    button(actions, '錯題回顧 · ' + misses.length + ' 題', () => showReview(misses));
    heading.focus();
  }

  function showReview(misses) {
    resetStage('review', '錯題回顧');
    const review = append(stage, 'section', '', 'duel-review-deck');
    const card = append(review, 'article', '', 'duel-review-card');
    card.setAttribute('aria-live', 'polite');
    const navigation = append(review, 'div', '', 'duel-deck-nav');
    let index = 0;
    const previous = button(navigation, '上一題', () => renderMiss(index - 1));
    const counter = append(navigation, 'span');
    const next = button(navigation, '下一題', () => renderMiss(index + 1));

    function renderMiss(nextIndex) {
      index = nextIndex;
      const { question, player, answer, timedOut } = misses[index];
      card.dataset.player = player;
      card.replaceChildren();
      append(card, 'span', players[player], 'duel-review-author');
      append(card, 'h5', question.item.idiom);
      if (question.prompt) append(card, 'p', question.prompt, 'duel-review-prompt');
      append(card, 'p', timedOut ? '本題超時' : answer === null ? '本題跳過' : '你的答案：' + answer);
      append(card, 'p', '正確答案：' + question.answer, 'duel-review-answer');
      if (question.item.explanation || question.item.example) {
        append(card, 'p', question.item.explanation || question.item.example);
      }
      counter.textContent = (index + 1) + '／' + misses.length;
      previous.disabled = index === 0;
      next.disabled = index === misses.length - 1;
    }

    renderMiss(0);
    button(review, '回結算', showResults, 'btn btn-primary duel-review-back');
  }

  entry.addEventListener('click', () => {
    if (dialog.open) return;
    dialog.showModal();
    window.history.pushState({ ...window.history.state, idiomDuel: true }, '');
    intro();
  });
  window.addEventListener('popstate', () => {
    if (!dialog.open || window.history.state?.idiomDuel) return;
    if (phase === 'handoff' || phase === 'question' || phase === 'review' || editingRematch) {
      window.history.pushState({ ...window.history.state, idiomDuel: true }, '');
      back();
    } else {
      dialog.close();
    }
  });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    back();
  });
  dialog.addEventListener('close', () => {
    stopTimer();
    revealStage();
    stage.replaceChildren();
    entry.focus();
  });
  document.getElementById('duel-back').addEventListener('click', back);
  document.getElementById('duel-leave').addEventListener('click', close);
  continueButton.addEventListener('click', revealStage);
  return { get open() { return dialog.open; }, back };
}

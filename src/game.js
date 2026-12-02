// [과제 목적] 새총 입력, 발사 기록, 배달 상태와 시범을 관리한다.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const canvas = $('world');
  const context = canvas.getContext('2d');
  const P = Physics;
  const R = FlightRecord;
  const D = Painter;
  const starKey = 'baramsae-post-stars-v1';
  const challengeKey = 'baramsae-wind-best-';
  const bestChallenges = new Map();
  const aimStep = 0.25;
  const minLaunchSpeed = 1;
  const pickRadius = 43;
  const keyboardDefault = { angle: 32, speed: 13 };
  const burstTime = 7;
  let section = 'home';
  let state;
  let drag;
  let savedPlayer;
  let generation = 0;
  let best = [0, 0, 0];
  let accumulator = 0;
  let previousFrame = 0;
  let muted = false;
  let method = 'euler';

  try {
    const saved = JSON.parse(localStorage.getItem(starKey));
    if (Array.isArray(saved))
      best = best.map((_, i) => Math.min(3, Math.max(0, Math.floor(+saved[i] || 0))));
  } catch {}

  const status = (message) => {
    $('status').textContent = message;
  };

  function routes() {
    $('routes').replaceChildren();
    for (const stage of Stages) {
      const button = document.createElement('button');
      const stars = best[stage.id - 1];
      button.className = 'route';
      button.innerHTML =
        '<img src="assets/stamp-' +
        stage.id +
        '.webp" alt="">' +
        '<span><strong>' +
        stage.name +
        '</strong><em>' +
        stage.place +
        (stars ? ' · ' + '★'.repeat(stars) : '') +
        '</em></span>';
      button.onclick = () => start(stage);
      $('routes').append(button);
    }
    $('progress').textContent = '★ ' + best.reduce((sum, stars) => sum + stars, 0) + ' / 9';
  }

  function showAim() {
    if (!state || section !== 'game') return;
    const { activeShot, lastShot, finishedShot, aim, demo } = state;
    const previous = demo ? null : lastShot;
    $('lastShot').hidden = !previous;
    $('lastShot').textContent = previous
      ? '지난 발사 ' + R.aimLabel(previous.input) + ' · ' + P.methods[previous.integration.method]
      : '';
    const outcome = demo ? finishedShot : finishedShot || previous;
    $('shotOutcome').hidden = !outcome;
    $('shotOutcome').textContent = outcome
      ? R.resultLabel(outcome) + ' · x ' + outcome.outcome.x.toFixed(2) + ' m'
      : '';
    $('currentAim').textContent = aim
      ? '현재 조준 ' + R.aimLabel(aim)
      : activeShot
        ? '비행 중 ' + R.aimLabel(activeShot.input)
        : finishedShot
          ? '마지막 발사 ' + R.aimLabel(finishedShot.input)
          : '우사기를 당기면 각도와 속도가 표시돼요.';
    $('aimDifference').hidden = !(previous && aim);
    $('aimDifference').textContent = previous && aim ? R.difference(previous.input, aim) : '';
    $('method').disabled = Boolean(drag) || state.phase !== 'ready' || Boolean(state.challenge);
  }

  function clearAim() {
    if (drag) {
      const id = drag.id;
      drag = null;
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    }
    if (state?.phase === 'ready') state.aim = null;
    showAim();
  }

  function show(place) {
    clearAim();
    generation++;
    section = place;
    previousFrame = 0;
    accumulator = 0;
    document.body.dataset.view = place;
    for (const id of ['home', 'map', 'game', 'lab']) {
      $(id).hidden = !(id === place || (place === 'home' && id === 'map'));
    }
    document
      .querySelectorAll('nav button')
      .forEach((button) =>
        button.classList.toggle(
          'active',
          button.dataset.nav === (place === 'game' ? 'map' : place),
        ),
      );
    if (place === 'map' || place === 'home') {
      routes();
      setChallengeBusy(false);
      $('challengeStatus').hidden = true;
    }
    window.scrollTo(0, 0);
  }

  function syncReadouts() {
    const { stage, activeShot, demo, shots } = state;
    const [wx, wy] = activeShot ? P.windAt(stage, activeShot.flight) : [stage.wind, 0];
    if (wy) $('wind').textContent = '↗ 상공풍 ' + wx + ' / ' + wy + ' m/s';
    else if (wx === 0) $('wind').textContent = '⚑ 무풍 0 m/s';
    else $('wind').textContent = (wx < 0 ? '← 맞바람 ' : '→ 뒷바람 ') + Math.abs(wx) + ' m/s';
    $('attempts').textContent = demo
      ? '컴퓨터 시범'
      : '남은 편지 ' + (P.shotLimit - shots) + ' / ' + P.shotLimit;
    const line = $('challengePlaying');
    line.hidden = !state.challenge;
    if (!state.challenge) return;
    const stars = state.phase === 'delivered' && !demo ? P.shotLimit + 1 - shots : 0;
    const best = challengeStars(state.challenge.code);
    line.textContent =
      state.challenge.code +
      ' · ' +
      shots +
      ' / ' +
      P.shotLimit +
      '회 사용 · 별 ' +
      stars +
      ' · 최고 ' +
      (best ? '★'.repeat(best) + ' (' + (P.shotLimit + 1 - best) + '회)' : '기록 없음');
  }

  function challengeStars(code) {
    if (!bestChallenges.has(code)) {
      let stored = 0;
      try {
        stored = Number(localStorage.getItem(challengeKey + code));
      } catch {}
      bestChallenges.set(code, Math.min(3, Math.max(0, Math.floor(stored || 0))));
    }
    return bestChallenges.get(code);
  }

  function storeWin() {
    const stars = P.shotLimit + 1 - state.shots;
    if (state.challenge) {
      const code = state.challenge.code;
      const score = Math.max(stars, challengeStars(code));
      bestChallenges.set(code, score);
      try {
        localStorage.setItem(challengeKey + code, String(score));
      } catch {}
    } else {
      const i = state.stage.id - 1;
      best[i] = Math.max(best[i], stars);
      try {
        localStorage.setItem(starKey, JSON.stringify(best));
      } catch {}
    }
  }

  function refresh() {
    syncReadouts();
    $('demo').disabled = state.phase !== 'ready';
    $('trail').checked = state.trail;
    $('method').value = state.integration.method;
    showAim();
  }

  function start(stage, challenge = null) {
    show('game');
    savedPlayer = null;
    state = {
      stage,
      challenge,
      integration: challenge?.integration ?? P.settings(method),
      phase: 'ready',
      shots: 0,
      removed: [],
      activeShot: null,
      lastShot: null,
      finishedShot: null,
      aim: null,
      demo: false,
      bits: [],
      shake: 0,
      endAt: 0,
      trail: $('trail').checked,
    };
    $('result').hidden = true;
    $('stageNum').textContent = challenge ? 'WIND CHALLENGE' : 'DELIVERY ROUTE  /  0' + stage.id;
    $('stageTitle').textContent = stage.name;
    status(challenge ? '바람 도전 · ' + P.methods[state.integration.method] : stage.hint);
    refresh();
    canvas.focus({ preventScroll: true });
  }

  function aimAt(angle, speed) {
    return {
      angle: Math.round(angle),
      speed: Math.min(P.maxSpeed, Math.max(0, Math.round(speed / aimStep) * aimStep)),
    };
  }

  function launch(input) {
    if (state.phase !== 'ready' || input.speed < minLaunchSpeed) return;
    if (!state.demo) state.shots++;
    state.activeShot = R.begin(
      state.stage,
      input,
      state.removed,
      state.integration,
      state.challenge?.code,
    );
    state.phase = 'flying';
    state.aim = null;
    accumulator = 0;
    Sound.play('launch');
    status(state.demo ? '시범 발사' : '편지가 날아가고 있어요.');
    refresh();
  }

  function completed() {
    const { demo, phase, shots, stage } = state;
    const win = phase === 'delivered';
    const stars = win && !demo ? P.shotLimit + 1 - shots : 0;
    $('resultLabel').textContent = demo ? 'COMPUTER DEMO' : win ? 'DELIVERED' : 'RETURN TO SENDER';
    $('resultTitle').textContent = win
      ? demo
        ? '시범 배달 성공'
        : '편지가 도착했어요!'
      : '편지가 돌아왔어요';
    $('resultStars').textContent =
      win && !demo ? '★'.repeat(stars) + '☆'.repeat(P.shotLimit - stars) : '✉';
    $('resultText').textContent = demo
      ? R.resultLabel(state.finishedShot)
      : win
        ? shots + '번째 발사로 ' + stage.place + '에 배달했어요.'
        : R.resultLabel(state.finishedShot) + ' · 편지 ' + shots + '통 사용';
    $('advance').textContent = demo
      ? '내 배달로 복귀'
      : win && !state.challenge && stage.id < Stages.length
        ? '다음 배달'
        : '배달 지도';
    $('result').hidden = false;
  }

  function endFlight() {
    const shot = state.activeShot;
    state.activeShot = null;
    state.endAt = performance.now();
    if (shot.outcome.reason === 'success') {
      state.phase = 'delivered';
      state.finishedShot = shot;
      if (!state.demo) storeWin();
      Sound.play('success');
      status('우체통이 열렸어요. 편지가 도착했습니다!');
    } else if (state.shots >= P.shotLimit || state.demo) {
      state.phase = 'spent';
      state.finishedShot = shot;
      if (!state.demo) state.lastShot = shot;
      status('이번 배달을 마쳤어요.');
    } else {
      state.phase = 'ready';
      state.lastShot = shot;
      status('지난 궤적을 보고 각도나 세기를 바꿔 보세요.');
    }
    refresh();
  }

  function collisionEffects(event) {
    const now = performance.now();
    Sound.play('hit');
    state.shake = now + 140;
    if (event.type !== 'break') return;
    state.bits = state.bits.filter((bit) => now - bit.time < 650);
    for (let i = 0; i < 10; i++) {
      state.bits.push({ ...event, time: now, dx: (i - 4) * 22, dy: -32 - ((i * 37) % 85) });
    }
  }

  function tick() {
    const shot = R.step(state.stage, state.activeShot);
    state.removed = shot.flight.removed;
    shot.flight.events.forEach(collisionEffects);
    if (shot.outcome) endFlight();
    else if (shot.flight.tick % 10 === 0) syncReadouts();
  }

  function frame(now) {
    if (section === 'game' && state) {
      // 화면 타이밍과 물리 틱을 분리하고 백그라운드 복귀 누적량을 제한한다.
      accumulator += previousFrame ? Math.min((now - previousFrame) / 1000, 0.12) : 0;
      previousFrame = now;
      const interval = state.integration.dt;
      while (accumulator >= interval) {
        accumulator -= interval;
        if (state.phase === 'flying') tick();
      }
      D.draw(context, state, now);
      if (state.finishedShot && $('result').hidden && now - state.endAt > 850) completed();
    }
    requestAnimationFrame(frame);
  }

  function canvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) * D.W) / rect.width,
      y: ((event.clientY - rect.top) * D.H) / rect.height,
    };
  }

  function pulled(event) {
    const position = canvasPoint(event);
    const dx = drag.x - position.x;
    const dy = position.y - drag.y;
    return aimAt(
      (Math.atan2(dy, dx) * 180) / Math.PI,
      (Math.hypot(dx, dy) / D.maxPull) * P.maxSpeed,
    );
  }

  canvas.onpointerdown = (event) => {
    if (event.button !== 0 || drag || state?.phase !== 'ready') return;
    const position = canvasPoint(event);
    if (Math.hypot(position.x - D.X(P.start.x), position.y - D.Y(P.start.y)) > pickRadius) return;
    drag = { ...position, id: event.pointerId };
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    state.aim = null;
    showAim();
  };
  canvas.onpointermove = (event) => {
    if (drag?.id !== event.pointerId) return;
    state.aim = pulled(event);
    showAim();
  };
  canvas.onpointerup = (event) => {
    if (drag?.id !== event.pointerId) return;
    const input = pulled(event);
    clearAim();
    launch(input);
  };
  canvas.onpointercancel = canvas.onlostpointercapture = (event) => {
    if (drag?.id === event.pointerId) clearAim();
  };
  window.addEventListener('blur', clearAim);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearAim();
      previousFrame = 0;
      accumulator = 0;
    }
  });

  canvas.onkeydown = (event) => {
    const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Escape'];
    if (!keys.includes(event.key) || state?.phase !== 'ready') return;
    event.preventDefault();
    if (event.key === 'Escape') {
      clearAim();
      return;
    }
    if (drag) return;
    const current = state.aim || keyboardDefault;
    if (event.key === ' ') {
      if (!event.repeat) launch(current);
      return;
    }
    const angle =
      current.angle + (event.key === 'ArrowLeft' ? 1 : event.key === 'ArrowRight' ? -1 : 0);
    const speed =
      current.speed +
      (event.key === 'ArrowUp' ? aimStep : event.key === 'ArrowDown' ? -aimStep : 0);
    state.aim = aimAt(Math.min(88, Math.max(1, angle)), speed);
    showAim();
  };

  function restorePlayer(message) {
    state = savedPlayer;
    savedPlayer = null;
    $('result').hidden = true;
    refresh();
    status(message);
    canvas.focus({ preventScroll: true });
  }

  // 시범과 도전은 시간 제한으로 나누어 탐색한다. 묶음 경계는 후보 순서에 영향을 주지 않는다.
  function runBatches(iterator, pending, progress, finish) {
    let count = 0;
    function batch() {
      if (pending !== generation) return;
      const deadline = performance.now() + burstTime;
      do {
        const next = iterator.next();
        if (next.done) {
          finish(next.value);
          return;
        }
        count++;
      } while (performance.now() < deadline);
      progress(count);
      setTimeout(batch, 0);
    }
    setTimeout(batch, 0);
  }

  $('demo').onclick = () => {
    if (state.phase !== 'ready') return;
    clearAim();
    savedPlayer = state;
    state = {
      ...savedPlayer,
      demo: true,
      phase: 'search',
      removed: [...savedPlayer.removed],
      bits: [],
      aim: null,
    };
    const pending = ++generation;
    const search = P.findDelivery(state.stage, state.removed, state.integration);
    refresh();
    status('현재 장애물과 적분법으로 경로를 찾고 있어요.');
    runBatches(
      search,
      pending,
      (count) => status('성공 경로 탐색 중 · ' + count + '개 입력 확인'),
      (input) => {
        if (!input) {
          restorePlayer('이 탐색 범위에서 성공 입력을 찾지 못했어요.');
          return;
        }
        state.phase = 'ready';
        launch(input);
      },
    );
  };

  function setChallengeBusy(busy) {
    for (const id of ['challengeNew', 'challengePlay', 'challengeCode', 'challengeMethod'])
      $(id).disabled = busy;
  }

  function challengeMessage(message) {
    $('challengeStatus').hidden = false;
    $('challengeStatus').textContent = message;
  }

  function openChallenge(code) {
    const config = WindChallenge.parse(code);
    if (!config) {
      challengeMessage('코드를 확인해 주세요. 예: W1-E-0000000');
      return;
    }
    $('challengeCode').value = config.code;
    setChallengeBusy(true);
    challengeMessage('세 번 안에 배달할 수 있는 조건을 확인하고 있어요.');
    const iterator = WindChallenge.generate(config);
    runBatches(
      iterator,
      ++generation,
      (count) => challengeMessage('성공 경로 확인 중 · ' + count + '개 입력 검사'),
      (challenge) => {
        setChallengeBusy(false);
        start(challenge.stage, challenge);
      },
    );
  }

  $('challengeForm').onsubmit = (event) => {
    event.preventDefault();
    openChallenge($('challengeCode').value);
  };
  $('challengeNew').onclick = () => {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    openChallenge(WindChallenge.encode(seed, $('challengeMethod').value));
  };

  $('advance').onclick = () => {
    if (state.demo && savedPlayer) restorePlayer('내 배달로 돌아왔어요.');
    else if (!state.challenge && state.phase === 'delivered' && state.stage.id < Stages.length)
      start(Stages[state.stage.id]);
    else show('map');
  };
  $('restart').onclick = $('retryResult').onclick = () => start(state.stage, state.challenge);
  $('trail').onchange = () => {
    if (state) state.trail = $('trail').checked;
  };
  $('method').onchange = (event) => {
    if (state.phase !== 'ready' || drag || state.challenge) return;
    method = event.target.value;
    state.integration = P.settings(method);
    showAim();
    canvas.focus({ preventScroll: true });
  };
  $('homeBtn').onclick = () => show('home');
  $('startBtn').onclick = () => start(Stages[0]);
  document
    .querySelectorAll('[data-nav]')
    .forEach((button) => (button.onclick = () => show(button.dataset.nav)));
  document.addEventListener('pointerdown', Sound.unlock, { once: true, capture: true });
  document.addEventListener('keydown', Sound.unlock, { once: true, capture: true });
  $('soundBtn').onclick = () => {
    muted = !muted;
    Sound.setMuted(muted);
    $('soundBtn').textContent = muted ? '♫ 소리 끔' : '♫ 소리 켬';
    $('soundBtn').setAttribute('aria-pressed', String(!muted));
  };
  routes();
  requestAnimationFrame(frame);
})();

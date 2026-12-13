// [과제 목적] 배달 도전, 발사 기록과 강체 퍼즐의 실제 플레이를 관리한다.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const canvas = $('world');
  const ctx = canvas.getContext('2d');
  const W = ChaosWorld;
  const recordKey = 'usagi-delivery-chaos-v2-best'; // 최고 기록을 브라우저(localStorage)에 저장할 때 쓰는 이름
  // 사용자가 운영체제에서 '움직임 줄이기'를 켜 두면 화면 흔들림·카메라 이동을 끈다.
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const resultPause = 620; // 판이 끝난 뒤 결과 창을 띄우기까지 기다리는 시간 [ms]
  const maxEffects = 48; // 화면에 동시에 남겨 둘 효과(파편·글자) 최대 개수
  const maxElapsed = 100; // 한 프레임에서 따라잡을 최대 경과 시간 [ms]
  let scene = 'home'; // 현재 화면: home, map, game, lab
  let state = null; // 지금 플레이 중인 판의 상태
  let player = null; // 시범을 보는 동안 잠시 보관하는 내 판
  let lastFrame = 0;
  let accumulator = 0; // 아직 물리 계산에 쓰지 않은 실제 경과 시간 [s]
  let method = 'euler';
  let muted = false;
  let challengeGeneration = 0;
  let scores = {};
  let timelineShot = null;

  try {
    scores = JSON.parse(localStorage.getItem(recordKey)) ?? {};
  } catch {}
  if (typeof scores !== 'object' || Array.isArray(scores)) scores = {};

  // 최고 기록은 일반 단계는 'stage-번호', 바람 도전은 도전 코드별로 따로 저장한다.
  function scoreKey(session) {
    return session.challenge?.code ?? 'stage-' + session.world.stage.id;
  }

  function previousBest(session) {
    return scores[scoreKey(session)]?.score ?? 0;
  }

  // 이번 점수가 이전 최고보다 높을 때만 점수와 별(한 발 성공 3개 ~ 세 발 1개)을 저장한다.
  function saveBest(session) {
    const { world } = session;
    const key = scoreKey(session);
    if (previousBest(session) >= world.score) return;
    scores[key] = { score: world.score, stars: W.LIMIT + 1 - world.shots };
    try {
      localStorage.setItem(recordKey, JSON.stringify(scores));
    } catch {}
  }

  // 배달 지도(단계 선택 화면)를 만든다. 단계마다 얻은 별과 전체 진행도를 표시한다.
  function map() {
    const buttons = ChaosStages.map((stage, index) => {
      const button = document.createElement('button');
      button.className = 'route';
      const stars = scores['stage-' + stage.id]?.stars ?? 0;
      button.innerHTML =
        '<img src="assets/stamp-' +
        ((index % 3) + 1) +
        '.webp" alt="">' +
        '<span><small>STAGE ' +
        (index + 1) +
        '</small><strong>' +
        stage.name +
        '</strong><em>' +
        stage.place +
        (stars ? ' · ' + '★'.repeat(stars) : '') +
        '</em></span>';
      button.onclick = () => start(stage);
      return button;
    });
    $('routes').replaceChildren(...buttons);
    const stars = ChaosStages.reduce((sum, s) => sum + (scores['stage-' + s.id]?.stars ?? 0), 0);
    $('progress').textContent = '★ ' + stars + ' / ' + ChaosStages.length * W.LIMIT;
  }

  const message = (label) => {
    $('status').textContent = label;
  };

  // 화면 전환. 진행 중이던 조준·분석·도전 생성을 모두 정리하고 해당 화면만 보이게 한다.
  function show(name) {
    controls.cancel();
    dashPanel.close();
    $('dash').classList.remove('timing-window');
    challengeGeneration++;
    setChallengeBusy(false);
    $('challengeStatus').hidden = true;
    scene = name;
    accumulator = 0;
    lastFrame = 0;
    document.body.dataset.view = name;
    for (const id of ['home', 'map', 'game', 'lab'])
      $(id).hidden = !(id === name || (name === 'home' && id === 'map'));
    document
      .querySelectorAll('nav button')
      .forEach((button) =>
        button.classList.toggle('active', button.dataset.nav === (name === 'game' ? 'map' : name)),
      );
    if (name === 'map' || name === 'home') map();
    window.scrollTo(0, 0);
  }

  // 새 판 시작: 강체 세계를 만들고 화면 상태를 초기화한다.
  // challenge가 있으면 도전 코드의 조건으로, demo가 있으면 검증된 입력을 자동 재생하는 시범으로 시작한다.
  function start(stage, challenge = null, demo = null) {
    show('game');
    const integration = challenge?.integration ?? Physics.settings(method);
    state = {
      world: W.create(stage, integration),
      challenge,
      demo,
      demoIndex: 0,
      demoNext: 0,
      view: Painter.camera(stage),
      input: null,
      guide: [],
      effects: [],
      released: -1000,
      shake: 0,
      overlayAt: 0,
      processed: 0,
      practiceWindows: null,
      practiceCue: false,
    };
    $('result').hidden = true;
    $('stageNum').textContent = demo ? '새 판 시범' : challenge ? challenge.code : 'STAGE ' + stage.id;
    $('stageTitle').textContent = stage.name;
    $('method').value = integration.method;
    message(demo ? '검증한 입력으로 시범을 보여줘요.' : stage.hint);
    canvas.focus({ preventScroll: true });
    if (demo) launch(demo[0]);
    else refresh();
  }

  // 조준이 바뀔 때마다 예상선을 다시 계산한다. 첫 발을 쏘거나 조준을 시작하면 적분법은 바꿀 수 없다.
  function setAim(input) {
    if (!state || state.world.phase !== 'ready') return;
    state.input = input;
    state.guide = input?.speed ? W.guide(state.world, input) : [];
    $('method').disabled = Boolean(state.challenge || state.demo || state.world.shots || input);
    if (input && !$('analysis').open)
      message('조준 ' + FlightRecord.aimLabel(input) + ' · 놓으면 날아가요.');
    else if (!input)
      message(
        state.world.previous ? '지난 궤적을 보고 다음 발을 조준하세요.' : state.world.stage.hint,
      );
    if ($('analysis').open) analysis();
  }

  // 발사. practiceWindows는 돌진 분석에서 찾은 성공 구간으로, 그 구간에 돌진 버튼을 강조할 때 쓴다.
  function launch(input, practiceWindows = null) {
    if (!W.launch(state.world, input)) return;
    state.practiceWindows = practiceWindows;
    state.released = performance.now();
    state.input = null;
    state.guide = [];
    state.processed = 0;
    accumulator = 0;
    Sound.play('launch');
    message('비행 중 · 클릭 또는 Space로 돌진');
    refresh();
  }

  function dash() {
    if (!state || state.demo || !W.dash(state.world)) return;
    message('⚡ 우사기 돌진!');
    refresh();
  }

  // 지난 발의 사건(돌진·파괴·회수·비행 종료)을 발사 후 경과 시간 순서로 나열한다. 시간 = 틱 × dt.
  function shotTimeline(shot) {
    if (shot === timelineShot) return;
    timelineShot = shot;
    const list = $('timelineEvents');
    $('timelineHeading').textContent = shot ? shot.shot + '번째 발사 타임라인' : '발사 타임라인';
    $('timelineEmpty').hidden = Boolean(shot);
    list.hidden = !shot;
    list.replaceChildren();
    if (!shot) return;

    const labels = {
      dash: () => '우사기 돌진',
      break: ({ by, id }) => by + ' → ' + id + ' 파괴',
      collect: ({ by, id }) => by + ' → 꾸러미 ' + id + ' 회수',
    };
    const events = shot.events
      .filter((event) => Object.hasOwn(labels, event.type))
      .map((event) => ({ tick: event.tick, label: labels[event.type](event) }));
    // 비행이 끝난 뒤에도 구조물이 움직이면서 꾸러미를 회수할 수 있다.
    events.push({ tick: shot.endTick, label: '비행 종료 · ' + shot.end });
    events.sort((a, b) => a.tick - b.tick);
    for (const { tick, label } of events) {
      const seconds = (tick * shot.integration.dt).toFixed(2);
      const time = document.createElement('time');
      time.dateTime = 'PT' + seconds + 'S';
      time.textContent = seconds + '초';
      const row = document.createElement('li');
      const description = document.createElement('span');
      description.textContent = label;
      row.append(time, description);
      list.append(row);
    }
  }

  // '발사 비교 · 물리 분석' 패널: 지난 발과 현재 조준, 두 입력의 차이, 지난 발의 결과를 보여준다.
  function analysis() {
    if (!state) return;
    const { world, input, challenge } = state;
    const previous = world.previous;
    const shown = world.active ?? previous;
    $('lastShot').hidden = !previous;
    $('lastShot').textContent = previous
      ? '지난 발사 ' +
        FlightRecord.aimLabel(previous.aim) +
        ' · ' +
        Physics.methods[previous.integration.method]
      : '';
    $('currentAim').textContent = input
      ? '현재 조준 ' + FlightRecord.aimLabel(input)
      : world.active
        ? '비행 중 ' + FlightRecord.aimLabel(world.active.aim)
        : '우사기를 당기면 현재 조준이 표시돼요.';
    $('aimDifference').hidden = !(previous && input);
    $('aimDifference').textContent =
      previous && input ? FlightRecord.difference(previous.aim, input) : '';
    const counts = shown ? shown.events.filter((event) => event.type === 'break').length : 0;
    $('shotOutcome').hidden = !previous;
    $('shotOutcome').textContent = previous
      ? '이전 충돌 · 파괴 ' +
        previous.events.filter((event) => event.type === 'break').length +
        '개 / 꾸러미 ' +
        previous.recovered +
        '개 · 종료: ' +
        previous.end +
        ' · ' +
        previous.outcome
      : '';
    shotTimeline(previous);
    if (shown?.dashTick !== null && shown?.dashTick !== undefined) {
      $('currentAim').textContent += ' · 돌진 ' + shown.dashTick + '틱';
    }
    if (world.active && counts) $('currentAim').textContent += ' · 파괴 ' + counts + '개';
    $('challengePlaying').hidden = !challenge;
    $('challengePlaying').textContent = challenge
      ? challenge.code + ' · 최고 ' + previousBest(state) + '점'
      : '';
  }

  // 상단 정보(꾸러미 수·남은 발사·점수·바람)와 버튼 상태를 현재 판에 맞게 갱신한다.
  function refresh() {
    if (!state) return;
    const { world, demo } = state;
    const count = world.parcels.filter((item) => item.collected).length;
    $('goals').textContent = '꾸러미 ' + count + ' / ' + world.parcels.length;
    $('attempts').textContent = '발사 ' + (W.LIMIT - world.shots) + '회';
    $('score').textContent = world.score + '점';
    $('best').hidden = !state.challenge;
    $('best').textContent = '최고 ' + previousBest(state) + '점';
    $('wind').textContent =
      '바람 ' + (world.stage.wind > 0 ? '+' : '') + world.stage.wind + ' m/s · 120 Hz';
    const active = world.active;
    const canDash = W.canDash(world);
    dashPanel.refresh();
    updatePracticeCue();
    $('dash').disabled = !canDash || Boolean(demo);
    $('dash').textContent =
      active?.dashTick !== null && active?.dashTick !== undefined
        ? '⚡ 돌진 사용함'
        : canDash
          ? '⚡ 돌진!'
          : '⚡ 돌진 대기';
    $('demo').textContent = demo ? '내 판으로 복귀' : '시범 발사';
    $('demo').disabled = !demo && (world.phase !== 'ready' || !ChaosReplays[world.stage.id]);
    $('restart').disabled = Boolean(demo);
    $('method').disabled = Boolean(state.challenge || demo || world.shots || state.input);
    if ($('analysis').open) analysis();
  }

  // 돌진 분석 후 재도전 중일 때, 현재 틱이 성공 구간 안이면 돌진 버튼을 초록색으로 강조한다.
  function updatePracticeCue() {
    if (!state.practiceWindows) return;
    const { world, practiceWindows } = state;
    const tick = world.active?.tick;
    const inWindow =
      W.canDash(world) && practiceWindows.some(({ start, end }) => start <= tick && tick <= end);
    if (inWindow === state.practiceCue) return;
    state.practiceCue = inWindow;
    $('dash').classList.toggle('timing-window', inWindow);
    if (inWindow) message('⚡ 성공 구간 · 클릭 또는 Space로 직접 돌진!');
    else if (W.canDash(world)) message('성공 구간 밖이에요.');
  }

  // 물리 사건을 화면 효과와 소리로 바꾼다. 충돌음은 68 ms 안에 겹치면 한 번만 내고, 충돌 세기가 6을 넘으면 화면을 흔든다.
  function effect(event, shot, now) {
    if (event.type === 'damage') return;
    const angle = Math.atan2(shot.velocity?.vy ?? 0, shot.velocity?.vx ?? 0);
    state.effects.push({ ...event, at: now, angle });
    if (state.effects.length > maxEffects) state.effects.shift();
    if (event.type === 'collect') {
      Sound.play('collect');
      message(
        event.chain > 1
          ? '연쇄 회수 ×' + event.chain + '  ·  꾸러미 ' + event.id
          : '꾸러미 ' + event.id + ' 회수!',
      );
    } else if (event.type === 'dash') Sound.play('dash');
    else if (event.type === 'hit' || event.type === 'break') {
      if (state.lastImpact === undefined || now - state.lastImpact > 68) {
        Sound.play(event.material === 'wood' ? 'wood' : 'stone');
        state.lastImpact = now;
      }
      if (!reducedMotion.matches && event.strength > 6) state.shake = now + 140;
    }
  }

  // 물리 한 틱(1/120초) 진행. 시범이면 저장된 틱에 자동 돌진하고, 새로 생긴 사건만 효과로 처리한다.
  // 발이 끝나면 승리·패배·다음 발 대기를 판단한다.
  function tick(now) {
    const { world, demo } = state;
    const shot = world.active;
    if (!shot) return;
    if (demo && shot.tick === demo[state.demoIndex]?.dashTick) W.dash(world);
    const wasAirborne = !shot.end;
    W.step(world);
    for (let i = state.processed; i < shot.events.length; i++) effect(shot.events[i], shot, now);
    const changed = state.processed !== shot.events.length;
    state.processed = shot.events.length;
    updatePracticeCue();
    if (
      !state.practiceWindows &&
      wasAirborne &&
      !shot.end &&
      shot.dashTick === null &&
      world.stage.dashGuide &&
      W.xOf(shot.body) >= world.stage.dashGuide - 0.65 &&
      W.xOf(shot.body) <= world.stage.dashGuide + 0.65
    ) {
      message('⚡ 지금 클릭 또는 Space로 돌진!');
    }
    if (wasAirborne && shot.end && world.active) message('구조물과 공의 움직임을 기다리는 중…');
    if (changed || shot.tick % 6 === 0 || !world.active) refresh();
    if (world.active) return;
    if (world.phase === 'won' || world.phase === 'lost') {
      if (world.phase === 'won') {
        Sound.play('success');
        if (!demo) saveBest(state);
        refresh();
        message('꾸러미를 모두 모았어요!');
      } else message('이번 판을 마쳤어요.');
      state.overlayAt = now + resultPause;
    } else if (demo && demo[state.demoIndex + 1]) {
      state.demoIndex++;
      state.demoNext = now + 520;
      message('시범 · 구조물을 남겨 두고 두 번째 발사 준비');
    } else if (demo) {
      state.overlayAt = now + resultPause;
    } else {
      message('남은 꾸러미를 보고 다음 발사를 조준하세요.');
    }
  }

  // 결과 창: 별 개수(한 발 성공 3개, 두 발 2개, 세 발 1개), 회수 수, 점수, 최고 기록을 보여준다.
  function showResult() {
    const { world, demo, challenge } = state;
    const won = world.phase === 'won';
    const stars = won ? W.LIMIT + 1 - world.shots : 0;
    $('resultLabel').textContent = demo ? 'DEMO' : won ? 'DELIVERED' : 'TRY AGAIN';
    $('resultTitle').textContent = won ? '배달 완료!' : '꾸러미가 남았어요';
    $('resultStars').replaceChildren(
      ...Array.from({ length: W.LIMIT }, (_, i) => {
        const star = document.createElement('span');
        star.className = 'result-star';
        star.style.setProperty('--order', i);
        star.textContent = i < stars ? '★' : '☆';
        return star;
      }),
    );
    const count = world.parcels.filter((item) => item.collected).length;
    $('resultText').textContent = demo
      ? '시범 · 꾸러미 ' + count + ' / ' + world.parcels.length
      : count +
        ' / ' +
        world.parcels.length +
        '개 회수 · ' +
        world.score +
        '점 · 최고 ' +
        previousBest(state) +
        '점';
    $('advance').textContent = demo
      ? '내 판으로 복귀'
      : won && !challenge && world.stage.id < ChaosStages.length
        ? '다음 단계'
        : '배달 지도';
    $('retryResult').hidden = Boolean(demo);
    $('result').hidden = false;
  }

  // 화면 그리기 루프(모니터 주사율, 보통 60 Hz). 물리는 '고정 시간 간격' 방식으로 따로 진행한다.
  //   실제로 흐른 시간을 accumulator에 모았다가 dt(1/120초)만큼씩 꺼내 tick을 실행한다.
  //   그래서 60 Hz 모니터에서는 프레임당 약 2틱, 144 Hz에서는 약 0.8틱이 돌아도 계산 결과는 같다.
  //   탭 전환 뒤처럼 시간이 크게 비면 maxElapsed(100 ms)까지만 따라잡아 한꺼번에 계산이 몰리지 않게 한다.
  function frame(now) {
    if (scene === 'game' && state) {
      const elapsed = lastFrame ? Math.min(now - lastFrame, maxElapsed) : 0;
      lastFrame = now;
      accumulator += elapsed / 1000;
      const dt = state.world.integration.dt;
      while (accumulator >= dt) {
        accumulator -= dt;
        if (state.world.active) tick(now);
      }
      if (state.demoNext && now >= state.demoNext) {
        state.demoNext = 0;
        launch(state.demo[state.demoIndex]);
      }
      if (state.overlayAt && now >= state.overlayAt) {
        state.overlayAt = 0;
        showResult();
      }
      const active = state.world.active;
      const body = active && !active.end ? active.body : null;
      if (!reducedMotion.matches)
        state.view = Painter.updateCamera(state.view, body, controls.held(), elapsed);
      canvas.dataset.cameraZoom = state.view.zoom.toFixed(7);
      canvas.dataset.cameraCenter = state.view.center.toFixed(7);
      canvas.dataset.cameraScale = state.view.factor.toFixed(7);
      state.effects = state.effects.filter((fx) => now - fx.at < (fx.type === 'dash' ? 235 : 650));
      Painter.draw(
        ctx,
        state.world,
        { ...state, trail: $('trail').checked, previous: state.world.previous },
        now,
      );
    }
    requestAnimationFrame(frame);
  }

  // 조작 연결. 시범 중에는 입력을 받지 않는다.
  const controls = ChaosInput.bind(canvas, () => (scene === 'game' && !state?.demo ? state : null), {
    aim: setAim,
    launch,
    dash,
  });
  // 돌진 타이밍 분석은 '일반 3단계에서 첫 발을 쏜 직후'에만 열 수 있다.
  const dashPanel = DashPanel.bind(
    () => {
      if (scene !== 'game' || !state || state.demo || state.challenge) return null;
      const { world } = state;
      return world.stage.id === 3 && world.phase === 'ready' && world.shots === 1 ? world : null;
    },
    (stage, report) => {
      start(stage);
      launch(report.shot.aim, report.ranges.filter((range) => range.outcome === 'delivered'));
    },
  );
  $('homeBtn').onclick = () => show('home');
  $('startBtn').onclick = () => start(ChaosStages[0]);
  document
    .querySelectorAll('[data-nav]')
    .forEach((button) => (button.onclick = () => show(button.dataset.nav)));
  $('analysis').ontoggle = analysis;
  $('dash').onclick = () => {
    dash();
    canvas.focus({ preventScroll: true });
  };
  $('method').onchange = (event) => {
    if (!state || state.world.phase !== 'ready' || state.world.shots) return;
    method = event.target.value;
    state.world.integration = Physics.settings(method);
    refresh();
    canvas.focus({ preventScroll: true });
  };
  // 시범을 끝내고 보관해 둔 내 판(구조물·점수·남은 발사)으로 돌아간다.
  function backToPlayer() {
    state = player;
    player = null;
    $('result').hidden = true;
    $('stageNum').textContent = state.challenge?.code ?? 'STAGE ' + state.world.stage.id;
    $('method').value = state.world.integration.method;
    message('이전 판으로 돌아왔어요.');
    refresh();
    canvas.focus({ preventScroll: true });
  }
  $('demo').onclick = () => {
    if (state.demo && player) {
      backToPlayer();
      return;
    }
    if (state.world.phase !== 'ready') return;
    const sequence = state.challenge?.actions ?? ChaosReplays[state.world.stage.id][0].actions;
    player = { ...state };
    start(state.world.stage, state.challenge, sequence);
  };
  function setChallengeBusy(busy) {
    for (const id of ['challengeNew', 'challengePlay', 'challengeCode', 'challengeMethod'])
      $(id).disabled = busy;
  }

  function challengeStatus(text) {
    $('challengeStatus').hidden = false;
    $('challengeStatus').textContent = text;
  }

  // 도전 코드로 판을 만든다. 후보 검증에 시간이 걸리므로 6 ms씩 나눠 계산해 화면이 멈추지 않게 한다.
  // challengeGeneration 번호가 바뀌면(다른 화면으로 이동 등) 이전 계산은 중단된다.
  function openChallenge(code) {
    const config = ChaosChallenge.parse(code);
    if (!config) {
      challengeStatus('이 버전은 W2 도전 코드를 사용해요. 예: W2-E-0000000');
      return;
    }
    $('challengeCode').value = config.code;
    setChallengeBusy(true);
    challengeStatus('이 바람의 퍼즐을 실제 물리로 풀고 있어요…');
    const iterator = ChaosChallenge.generate(config);
    const generation = ++challengeGeneration;
    function batch() {
      if (generation !== challengeGeneration) return;
      const limit = performance.now() + 6;
      do {
        const next = iterator.next();
        if (!next.done) continue;
        setChallengeBusy(false);
        if (next.value) start(next.value.stage, next.value);
        else challengeStatus('배달 가능한 도전을 만들지 못했어요.');
        return;
      } while (performance.now() < limit);
      setTimeout(batch, 0);
    }
    setTimeout(batch, 0);
  }

  $('challengeForm').onsubmit = (event) => {
    event.preventDefault();
    openChallenge($('challengeCode').value);
  };
  // '새 도전': 브라우저의 암호학적 난수로 32비트 시드를 뽑아 새 코드를 만든다.
  $('challengeNew').onclick = () =>
    openChallenge(
      ChaosChallenge.encode(crypto.getRandomValues(new Uint32Array(1))[0], $('challengeMethod').value),
    );

  $('advance').onclick = () => {
    if (state.demo && player) {
      backToPlayer();
      return;
    }
    if (!state.challenge && state.world.phase === 'won' && state.world.stage.id < ChaosStages.length)
      start(ChaosStages[state.world.stage.id]);
    else show('map');
  };
  $('restart').onclick = $('retryResult').onclick = () => start(state.world.stage, state.challenge);
  document.addEventListener('keydown', (event) => {
    if (
      scene === 'game' &&
      state &&
      !state.demo &&
      !event.repeat &&
      event.key.toLowerCase() === 'r' &&
      !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)
    ) {
      event.preventDefault();
      start(state.world.stage, state.challenge);
    }
  });
  // 브라우저 정책상 첫 클릭·키 입력이 있어야 소리를 켤 수 있다.
  document.addEventListener('pointerdown', Sound.unlock, { once: true, capture: true });
  document.addEventListener('keydown', Sound.unlock, { once: true, capture: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      lastFrame = 0;
      accumulator = 0;
    }
  });
  $('soundBtn').onclick = () => {
    muted = !muted;
    Sound.setMuted(muted);
    $('soundBtn').textContent = muted ? '♫ 소리 끔' : '♫ 소리 켬';
    $('soundBtn').setAttribute('aria-pressed', String(!muted));
  };
  map();
  requestAnimationFrame(frame);
})();

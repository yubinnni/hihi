// [과제 목적] 실제 강체 퍼즐, 연쇄·돌진 재생과 고정 각도 실험을 재현한다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const P = require('./physics.js');
const W = require('./chaos-world.js');
const C = require('./chaos-challenge.js');
const D = require('./dash-timing.js');
const Stages = require('../data/chaos-stages.js');
const Replays = require('../data/chaos-replays.js');
const E = require('./experiments.js');
const output = path.join(__dirname, '..', 'results');
const checks = {};
const routes = [];

function collections(record) {
  return record.events.filter((event) => event.type === 'collect');
}

function verifyIntegrator(method) {
  const settings = P.settings(method);
  const stage = {
    id: 0,
    name: '무충돌 구간 확인',
    start: { x: 3.5, y: 4 },
    wind: -2,
    blocks: [],
    parcels: [{ id: 'out-of-range', x: 29, y: 0.55 }],
  };
  const input = { angle: 35, speed: 13 };
  const world = W.create(stage, settings);
  W.launch(world, input);
  const expected = { ...stage.start, ...P.input(input.angle, input.speed) };
  let maxError = 0;
  for (let i = 0; i < 100; i++) {
    P.integrate(expected, settings.dt, stage.wind, 0, P.drag, P.mass, method);
    W.step(world);
    assert.ok(world.active && !world.active.end);
    const { body } = world.active;
    maxError = Math.max(maxError, Math.hypot(W.xOf(body) - expected.x, W.yOf(body) - expected.y));
  }
  assert.ok(maxError < 1e-8, String(maxError));
  return maxError;
}

function verifyRoutes(method) {
  for (const stage of Stages) {
    for (const replay of Replays[stage.id]) {
      const settings = P.settings(method);
      const first = W.simulate(stage, replay.actions, settings);
      assert.equal(first.phase, 'won', stage.name + ' / ' + replay.name);
      const reference = W.summary(first);
      for (let i = 1; i < 16; i++)
        assert.deepEqual(W.summary(W.simulate(stage, replay.actions, settings)), reference);
      const recoveries = first.replays.flatMap(collections);
      assert.equal(recoveries.length, stage.parcels.length);
      const expectedScore =
        first.replays.reduce(
          (score, shot) => score + 100 * shot.recovered + 45 * Math.max(0, shot.recovered - 1),
          0,
        ) +
        (W.LIMIT - first.shots) * 60;
      assert.equal(first.score, expectedScore);
      routes.push({
        method,
        name: replay.name,
        runs: 16,
        input: replay.actions,
        recoveries,
        result: reference,
      });
    }
  }
}

function verifyChain() {
  const stage = Stages[0];
  const actions = [{ angle: -17, speed: 10 }, { angle: -17, speed: 10 }, ...Replays[1][0].actions];
  const world = W.simulate(stage, actions);
  assert.equal(world.shots, W.LIMIT);
  assert.equal(world.phase, 'won');
  const shot = world.replays[2];
  const events = collections(shot);
  const broken = shot.events.find((event) => event.type === 'break' && event.id === '받침');
  const board = world.objects.find((object) => object.id === '판자');
  assert.ok(broken && broken.tick < shot.endTick);
  assert.ok(Math.abs(board.body.angle) > 0.4);
  assert.deepEqual(
    events.map(({ id, by }) => [id, by]),
    [
      ['A', '돌 공'],
      ['B', '돌 공'],
    ],
  );
  assert.ok(shot.endTick < events[0].tick && events[0].tick < events[1].tick);
  assert.equal(world.score, 245);
  const empty = W.simulate(stage, Array(3).fill(actions[0]));
  assert.equal(empty.phase, 'lost');
  assert.ok(empty.replays.every((replay) => replay.settleTicks > 0));
  return {
    breakAt: broken.tick,
    projectileEndedAt: shot.endTick,
    parcels: events,
    plankAngleRadians: board.body.angle,
    lastShotPoints: world.score,
    emptyScore: empty.score,
  };
}

function verifyOtherMechanics() {
  const order = Replays[2].map((replay) =>
    W.simulate(Stages[1], replay.actions)
      .replays.flatMap(collections)
      .map((event) => event.id),
  );
  assert.deepEqual(order, [
    ['A', 'C', 'B'],
    ['B', 'A', 'C'],
  ]);
  const untouched = W.create(Stages[1]);
  const initially = untouched.objects.find((object) => object.id === '위 상자');
  const firstLow = W.simulate(Stages[1], Replays[2][0].actions.slice(0, 1));
  const fallingRecovery = collections(firstLow.previous).find((event) => event.id === 'C');
  assert.equal(fallingRecovery.by, '위 상자');
  const fallen = firstLow.objects.find((object) => object.id === '위 상자');
  assert.ok(W.yOf(initially.body) - W.yOf(fallen.body) > 1);
  assert.ok(!fallen.broken);
  assert.ok(
    W.simulate(Stages[1], Replays[2][0].actions.slice(0, 1)).objects.find((o) => o.id === '창고 받침')
      .broken,
  );
  assert.ok(!W.create(Stages[1]).objects.find((o) => o.id === '창고 받침').broken);

  const dash = W.create(Stages[2]);
  W.launch(dash, { angle: 10, speed: 20 });
  assert.equal(W.dash(dash), false);
  for (let i = 0; i < 40; i++) W.step(dash);
  assert.equal(W.dash(dash), true);
  assert.equal(W.dash(dash), false);
  while (dash.active) W.step(dash);
  assert.equal(dash.phase, 'won');
  assert.equal(dash.previous.dashTick, 40);
  assert.equal(dash.previous.events.filter((e) => e.type === 'dash').length, 1);

  const windAction = Replays[5][0].actions;
  assert.equal(W.simulate(Stages[4], windAction).phase, 'won');
  const noZone = W.simulate({ ...Stages[4], zone: undefined }, windAction);
  assert.equal(noZone.phase, 'ready');
  assert.equal(noZone.previous.recovered, 0);

  const final = Replays[6].map((replay) => W.simulate(Stages[5], replay.actions));
  assert.deepEqual(
    final.map((world) => collections(world.replays[0]).map((event) => event.by)),
    [
      ['돌 공', '돌 공'],
      ['우사기', '우사기'],
    ],
  );
  assert.deepEqual(
    final.map((world) => world.breaks),
    [1, 0],
  );
  return {
    order,
    fallingRecovery,
    upperBoxStartY: W.yOf(initially.body),
    upperBoxEndY: W.yOf(fallen.body),
    dashTick: 40,
    withoutWindZoneParcels: noZone.previous.recovered,
    finalRouteBreaks: final.map((world) => world.breaks),
  };
}

function challengeResult(code) {
  const iterator = C.generate(C.parse(code));
  let value = iterator.next();
  while (!value.done) value = iterator.next();
  return value.value;
}

function verifyChallenges() {
  const data = [];
  for (const method of Object.keys(P.methods)) {
    for (const seed of [0, 1, 13, 43561, 44902, 9195388, 0x390537f1, 0xffffffff]) {
      const code = C.encode(seed, method);
      const first = challengeResult(code);
      assert.ok(first);
      assert.deepEqual(challengeResult(code), first);
      assert.equal(W.simulate(first.stage, first.actions, first.integration).phase, 'won');
      data.push({
        code,
        stage: first.stage.id,
        wind: first.stage.wind,
        zone: first.stage.zone ?? null,
        fallback: first.fallback,
      });
    }
  }
  assert.equal(C.parse('W1-E-0000000'), null);
  return data;
}

function experiment() {
  const stage = Stages[2];
  const rows = [];
  for (const speed of [16, 17, 18, 19, 20, 21, 22, 23])
    for (const dashTick of [null, 12, 40, 70]) {
      const world = W.simulate(stage, [{ angle: 10, speed, dashTick }]);
      const shot = world.previous;
      const reason =
        world.phase === 'won'
          ? '대문 파단 뒤 두 꾸러미 회수'
          : world.breaks
            ? '대문은 파단됐지만 남은 궤적에서 꾸러미 ' + shot.recovered + '개만 회수'
            : '대문이 남고 비행은 ' + shot.end;
      rows.push({
        stage: stage.id,
        angleDeg: 10,
        speedMps: speed,
        windMps: stage.wind,
        dt: P.dt,
        method: 'euler',
        requestedDashTick: dashTick ?? 'none',
        actualDashTick: shot.dashTick ?? 'none',
        collected: shot.recovered,
        destroyed: world.breaks,
        success: world.phase === 'won',
        reason,
      });
    }
  return rows;
}

function verifyDashTiming() {
  const stage = Stages[2];
  const cases = [
    { angle: 10, speed: 20, start: 27, end: 60 },
    { angle: 11, speed: 21, start: 49, end: 57 },
  ];
  const rows = [];
  const euler = cases.map(({ angle, speed, start, end }) => {
    const integration = P.settings('euler');
    const samples = Array.from(D.sample(stage, { aim: { angle, speed }, integration }));
    const intervals = D.ranges(samples);
    assert.deepEqual(intervals, [
      { start: D.firstTick, end: start - 1, outcome: 'broken' },
      { start, end, outcome: 'delivered' },
      { start: end + 1, end: D.lastTick, outcome: 'standing' },
    ]);
    assert.equal(samples.length, 79);
    for (const row of samples) {
      assert.equal(row.appliedTick, row.tick);
      assert.equal(row.gateBroken, row.tick <= end);
      const singleParcel = row.tick >= start - 3 && row.tick < start;
      const expectedRecovery = row.outcome === 'delivered' ? 2 : Number(singleParcel);
      assert.equal(row.recovered, expectedRecovery);
      rows.push({
        stage: stage.id,
        angleDeg: angle,
        speedMps: speed,
        windMps: stage.wind,
        dt: integration.dt,
        method: integration.method,
        seconds: row.tick * integration.dt,
        ...row,
      });
    }
    return { angle, speed, intervals, successfulTicks: end - start + 1 };
  });
  const midpoint = D.ranges(D.sample(stage, {
    aim: { angle: 10, speed: 20 },
    integration: P.settings('midpoint'),
  }));
  assert.deepEqual(midpoint.filter((range) => range.outcome === 'delivered'), [
    { start: 28, end: 60, outcome: 'delivered' },
  ]);
  const low = Array.from(D.sample(stage, {
    aim: { angle: -17, speed: 10 },
    integration: P.settings(),
  }));
  assert.ok(low.every((row) => row.outcome === 'standing'));
  assert.ok(low.some((row) => row.appliedTick === null));
  return { rows, euler, midpoint, noSuccessCases: low.length };
}

checks.integratorNoContactMaxPositionErrorM = Object.fromEntries(
  Object.keys(P.methods).map((method) => [method, verifyIntegrator(method)]),
);
Object.keys(P.methods).forEach(verifyRoutes);
checks.chain = verifyChain();
checks.mechanics = verifyOtherMechanics();
checks.challenges = verifyChallenges();
const rows = experiment();
const { rows: sweep, ...sweepChecks } = verifyDashTiming();
checks.dashTiming = sweepChecks;
fs.mkdirSync(output, { recursive: true });
fs.writeFileSync(path.join(output, 'chaos_dash_experiment.csv'), E.csv(rows));
fs.writeFileSync(path.join(output, 'dash_timing_sweep.csv'), E.csv(sweep));
fs.writeFileSync(
  path.join(output, 'chaos_checks.json'),
  JSON.stringify(
    {
      runtime: process.version,
      platform: os.platform() + ' ' + os.arch(),
      processor: os.cpus()[0].model,
      engine: 'Matter.js 0.20.0',
      physicsHz: 120,
      routes,
      checks,
      experiment: { conditions: rows.length, wins: rows.filter((row) => row.success).length },
    },
    null,
    2,
  ) + '\n',
);
console.log(
  '6단계 · ' +
    routes.length +
    ' 경로/적분법 조합 · ' +
    routes.reduce((n, r) => n + r.runs, 0) +
    '회 재생 · ' +
    checks.challenges.length +
    ' W2 코드 · ' +
    rows.length +
    ' 실험 조건',
);
console.log('3단계 돌진 시점 ' + sweep.length + '개 비교 · 오일러 성공 34개 / 9개');
console.log(
  '대표 장면: 받침 ' +
    checks.chain.breakAt +
    '틱 / 우사기 정지 ' +
    checks.chain.projectileEndedAt +
    '틱 / 꾸러미 ' +
    checks.chain.parcels.map((event) => event.tick).join(', ') +
    '틱',
);

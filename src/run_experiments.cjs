// [과제 목적] 결정성, 이전 버전 회귀, 해석해와 실험 CSV·PCM을 검증한다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const P = require('./physics.js');
const E = require('./experiments.js');
const Record = require('./flight-record.js');
const Challenge = require('./challenge.js');
const Sound = require('./audio.js');
const Stages = require('../data/stages.js');
const Conditions = require('../data/conditions.js');
const Replays = require('../data/replays.js');
const baseline = require('../data/regression-baseline.json');

const dir = path.join(__dirname, '../results');
const checks = [];
function check(test, expected, actual, pass) {
  checks.push({ test, expected, actual, pass: Boolean(pass) });
  assert.ok(pass, test + ': ' + JSON.stringify(actual));
}

function verifyExact() {
  const { wx, wy } = Conditions.comparisonWind;
  const { drag: c, mass: m, x, y, vx, vy } = Conditions;
  const initial = { x, y, vx, vy };
  const atZero = E.exact(initial, 0, wx, wy, c, m);
  const equilibrium = { x, y, vx: wx, vy: wy - (P.g * m) / c };
  const advanced = E.exact(equilibrium, 2, wx, wy, c, m);
  const error = Math.max(
    ...Object.keys(initial).map((key) => Math.abs(atZero[key] - initial[key])),
  );
  check('해석해 t=0', initial, atZero, error < 1e-12);
  const drift = Math.hypot(
    advanced.x - (x + equilibrium.vx * 2),
    advanced.y - (y + equilibrium.vy * 2),
  );
  check(
    '해석해 종단 속도',
    '종단 속도에서 일정한 속도',
    advanced,
    drift < 1e-12 && advanced.vx === equilibrium.vx && advanced.vy === equilibrium.vy,
  );
}

function verifyMotionFixtures() {
  const box = { id: 'test', x: 5, y: 1, w: 0.02, h: 2, material: 'stone' };
  const empty = { id: 0, wind: 0, target: { x: 25, y: 8, w: 1, h: 1 }, blocks: [] };
  const corner = P.sweep(0, 0, 10, 10, { x: 4, y: 4, w: 1, h: 1 });
  check('모서리 최초 접촉', '(4−0.38)/10', corner, Math.abs(corner.f - 0.362) < 1e-12);
  for (const method of Object.keys(P.methods)) {
    const integration = P.settings(method);
    const withBox = { ...empty, blocks: [box] };
    const fast = P.step(withBox, P.launch({ vx: 1100, vy: 0 }, [], integration));
    check(
      method + ' 고속 선분',
      '얇은 돌 관통 방지 및 1회 반사',
      fast.events,
      fast.x < box.x &&
        fast.vx < 0 &&
        fast.events.length === 1 &&
        fast.events[0].material === 'stone',
    );
    const overlapping = P.launch({ vx: 4, vy: 0 }, [], integration);
    overlapping.x = box.x - 0.14;
    P.step(withBox, overlapping);
    check(
      method + ' 겹침 분리',
      '왼쪽 면 바깥으로 분리',
      overlapping.x,
      overlapping.x < box.x - P.radius && overlapping.vx < 0,
    );
    const slow = P.launch({ vx: 0.4, vy: 0 }, [], integration);
    slow.x = box.x - P.radius - 0.002;
    P.step(withBox, slow);
    check(method + ' 충돌 후 정지', 'stopped', slow.status, slow.status === 'stopped');
    const out = P.simulate(empty, { vx: -23, vy: 0 }, [], integration);
    check(method + ' 화면 이탈', 'out', out.status, out.status === 'out');
    const balanced = { ...empty, zone: { x: 0, y: 0, w: 30, h: 30, wx: 0, wy: P.g / P.drag } };
    const timed = P.launch({ vx: 0, vy: 0 }, [], integration);
    timed.time = 9.999;
    P.step(balanced, timed);
    check(method + ' 시간 제한', 'timeout', timed.status, timed.status === 'timeout');
  }
  const stage = Stages[2];
  const { x, y, w, h, wx, wy } = stage.zone;
  const winds = [
    [x, y],
    [x + w, y + h],
    [x - 1e-7, y],
    [x, y + h + 1e-7],
  ].map(([x, y]) => P.windAt(stage, { x, y }));
  check(
    '상공 바람 경계',
    [
      [wx, wy],
      [wx, wy],
      [stage.wind, 0],
      [stage.wind, 0],
    ],
    winds,
    winds.slice(0, 2).every((w) => w[0] === wx && w[1] === wy) &&
      winds.slice(2).every((w) => w[0] === stage.wind && w[1] === 0),
  );
}

function verifyReplays() {
  return Object.keys(P.methods).flatMap((method) =>
    Replays.map((input, index) => {
      const stage = Stages[input.stage - 1];
      const integration = P.settings(method, input.dt);
      const replay = (aim) => Record.run(stage, aim, [], integration);
      const shot = replay(input);
      const repeat = 100;
      for (let i = 1; i < repeat; i++) assert.deepEqual(replay(input), shot);
      check(
        method + ' / ' + input.name,
        '100회 배달 성공 및 전체 기록 일치',
        shot.outcome,
        shot.outcome.reason === 'success',
      );
      if (index === 2) assert.ok(shot.outcome.removed.includes('E') && !shot.outcome.inZone);
      if (index === 3) assert.ok(shot.outcome.inZone && shot.outcome.removed.length === 0);
      if (method === 'euler') {
        const previous = baseline.replays[index];
        const endpointChange = Math.hypot(previous.x - shot.outcome.x, previous.y - shot.outcome.y);
        check(
          '기준 커밋 회귀 / ' + input.name,
          '성공·파괴·바람 경로 동일, 종점 변화 < 0.01 m',
          { endpointChange },
          previous.reason === shot.outcome.reason &&
            previous.inZone === shot.outcome.inZone &&
            previous.removed.join() === shot.outcome.removed.join() &&
            endpointChange < 0.01,
        );
      }
      const failed = input.fail ? replay(input.fail) : null;
      if (failed) {
        check(
          method + ' 첫 시도 / ' + input.name,
          '착지 후 입력 수정 시 배달',
          failed.outcome,
          failed.outcome.reason === 'landed',
        );
        assert.equal(
          Record.difference(failed.input, shot.input),
          '각도 동일 · 속도 +' + (input.speed - input.fail.speed).toFixed(2) + ' m/s',
        );
      }
      return { name: input.name, repeat, integration, shot, failed };
    }),
  );
}

function challengeResult(iterator) {
  let step = iterator.next();
  let checked = 1;
  while (!step.done) {
    checked++;
    step = iterator.next();
  }
  return { ...step.value, checked };
}

function verifyChallenges() {
  const codes = [];
  for (const method of Object.keys(P.methods)) {
    for (const seed of [0, 1, 54016, 106496, 913513, 139774631, 1952332515, 0xffffffff]) {
      const config = Challenge.parse(Challenge.encode(seed, method));
      const first = challengeResult(Challenge.generate(config));
      assert.deepEqual(challengeResult(Challenge.generate(config)), first);
      const shot = Record.run(first.stage, first.solution, [], first.integration, first.code);
      for (let i = 1; i < 10; i++) {
        assert.deepEqual(
          Record.run(first.stage, first.solution, [], first.integration, first.code),
          shot,
        );
      }
      assert.equal(shot.outcome.reason, 'success');
      codes.push({
        code: first.code,
        stage: first.stage.id,
        wind: first.stage.wind,
        zone: first.stage.zone ?? null,
        settings: first.integration,
        solution: first.solution,
        checked: first.checked,
        candidates: first.candidates,
        fallback: first.fallback,
      });
    }
  }
  check('도전 재현·성공', '16코드와 해답 10회씩 일치', codes.length, codes.length === 16);
  assert.equal(Challenge.parse('W2-E-0000000'), null);
  assert.equal(Challenge.parse('W1-E-ZZZZZZZ'), null);
  // 후보를 모두 실패시키고 실제 기준 물리로 복구 발사를 검증한다.
  const source = fs.readFileSync(path.join(__dirname, 'challenge.js'), 'utf8');
  const sandbox = vm.runInNewContext(source + '\nWindChallenge;', {
    Physics: {
      ...P,
      *findDelivery() {
        yield;
        return null;
      },
    },
    Stages,
  });
  const fallback = challengeResult(sandbox.generate(Challenge.parse('W1-M-0000000')));
  check(
    '도전 복구 분기',
    '5개 후보 실패 후 검증한 무풍 스테이지',
    fallback.code,
    fallback.fallback && fallback.candidates === 5 && fallback.stage === Stages[0],
  );
  return codes;
}

function compareAimOutcomes() {
  const stage = Stages[0];
  for (let angle = 14; angle <= 50; angle++) {
    for (let speed = 11; speed <= 23; speed += 0.25) {
      const input = { angle, speed };
      const euler = P.simulate(stage, P.input(angle, speed), [], P.settings('euler'));
      const midpoint = P.simulate(stage, P.input(angle, speed), [], P.settings('midpoint'));
      if ((euler.status === 'success') !== (midpoint.status === 'success')) {
        return { stage: stage.id, input, euler, midpoint };
      }
    }
  }
  return null;
}

function verifyPcm(wav) {
  check(
    'WAV 헤더·PCM',
    'RIFF/WAVE, PCM 1, mono 44100 Hz, 16비트 14112 샘플',
    { bytes: wav.length, channels: wav.readUInt16LE(22), rate: wav.readUInt32LE(24) },
    wav.toString('ascii', 0, 4) === 'RIFF' &&
      wav.toString('ascii', 8, 12) === 'WAVE' &&
      wav.readUInt32LE(4) + 8 === wav.length &&
      wav.readUInt16LE(20) === 1 &&
      wav.readUInt16LE(22) === 1 &&
      wav.readUInt32LE(24) === 44100 &&
      wav.readUInt16LE(34) === 16 &&
      wav.readUInt32LE(40) === 14112 * 2,
  );
}

fs.mkdirSync(dir, { recursive: true });
const runtime =
  process.version + ' / ' + os.platform() + ' ' + os.arch() + ' / ' + os.cpus()[0].model;
verifyExact();
verifyMotionFixtures();
const A = E.runA();
const B = E.runB();
const wind = E.runWind();
const sameBaseline = A.summary.every(
  (row, i) => Math.abs(row.maxError - baseline.maxErrors[i].maxError) < 1e-12,
);
check(
  '무저항 기준 커밋 회귀',
  '120 Hz 0.08175 m, 기준 오차 3개 일치',
  A.summary.map((row) => row.maxError),
  sameBaseline && Math.abs(A.summary.at(-1).maxError - 0.08175) < 1e-12,
);
assert.deepEqual(wind.summary, baseline.wind);
const euler120 = B.summary.find((row) => row.hz === 120 && row.method === 'euler');
const midpoint120 = B.summary.find((row) => row.hz === 120 && row.method === 'midpoint');
check(
  '일정풍 120 Hz 방법 비교',
  '중점법 최대 오차 < 오일러 최대 오차',
  [euler120.maxError, midpoint120.maxError],
  midpoint120.maxError < euler120.maxError,
);
const replays = verifyReplays();
const challenges = verifyChallenges();
const aimComparison = compareAimOutcomes();
assert.ok(aimComparison);
const wav = Buffer.from(Sound.wave(Sound.samples('launch')));
verifyPcm(wav);
const measurements = {
  runtime,
  baseline: baseline.commit,
  A: A.summary,
  B: B.summary,
  wind: wind.summary,
  aimComparison,
};
const compactFlights = replays.map(({ name, repeat, integration, shot, failed }) => ({
  name,
  repeat,
  integration,
  shot,
  failed,
}));
for (const [name, data] of [
  ['experiment_A', A.rows],
  ['experiment_B', B.rows],
  ['wind_distances', wind.rows],
  ['timing_samples', E.timings([...A.summary, ...B.summary], runtime)],
])
  fs.writeFileSync(path.join(dir, name + '.csv'), E.csv(data));
for (const [name, value] of [
  ['measurements', measurements],
  ['checks', { checks, challenges }],
  ['replay_records', compactFlights],
])
  fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify(value, null, 2) + '\n');
fs.writeFileSync(path.join(dir, 'launch.wav'), wav);
console.table(
  [...A.summary, ...B.summary].map(({ experiment, method, hz, maxError, medianMs }) => ({
    experiment,
    method,
    hz,
    maxError,
    medianMs,
  })),
);
console.log(checks.length + '개 검증 통과 · 저장 입력 800회 · 도전 입력 160회');

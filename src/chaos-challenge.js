// [과제 목적] 버전이 있는 공유 코드가 강체 퍼즐과 풍속을 항상 같은 순서로 구성하게 한다.
const ChaosChallenge = ((P, W, stages, replays) => {
  // 현재 규칙(W2)의 바람 도전. 강체 퍼즐 스테이지에 바람 변화량을 더해 새 조건을 만든다.
  const VERSION = 'W2';
  const MAX_CANDIDATES = 5; // 시드 하나로 시험할 후보 수
  const TICKS_PER_YIELD = 16; // 검증 중 16틱마다 브라우저에 제어를 넘겨 화면이 멈추지 않게 한다
  const DELTAS = [-1.5, -0.75, 0.75, 1.5]; // 기본 바람에 더할 수 있는 변화량 [m/s]

  // 시드와 적분법을 'W2-E-0000001' 형식의 공유 코드로 만든다.
  function encode(seed, method) {
    return (
      VERSION +
      '-' +
      (method === 'midpoint' ? 'M' : 'E') +
      '-' +
      (seed >>> 0).toString(36).padStart(7, '0').toUpperCase()
    );
  }

  // 코드 형식을 검사하고 시드·적분법을 꺼낸다. 형식이 틀리면 null.
  function parse(code) {
    const fields = /^W2-([EM])-([0-9A-Z]{1,7})$/.exec(code.trim().toUpperCase());
    if (!fields) return null;
    const seed = parseInt(fields[2], 36);
    if (seed > 0xffffffff) return null;
    const method = fields[1] === 'M' ? 'midpoint' : 'euler';
    return { seed, code: encode(seed, method), version: VERSION, integration: P.settings(method) };
  }

  // [5강 랜덤] 32비트 xorshift: 렌더링 속도와 상관없이 같은 코드의 후보를 같은 순서로 확인한다.
  // 여기서는 0~2³²-1 정수를 돌려주고, 쓰는 쪽에서 % 연산으로 목록 번호를 고른다.
  function random(seed) {
    let value = seed || 0x6d2b79f5;
    return () => {
      value ^= value << 13;
      value ^= value >>> 17;
      value ^= value << 5;
      return value >>> 0;
    };
  }

  // 검증된 입력(actions)을 새 강체 세계에서 끝까지 재생해 이 조건에서도 성공하는지 확인한다.
  function* wins(stage, actions, integration) {
    const world = W.create(stage, integration);
    let ticks = 0;
    for (const input of actions) {
      if (!W.launch(world, input)) break;
      while (world.active) {
        if (world.active.tick === input.dashTick) W.dash(world);
        W.step(world);
        if (++ticks % TICKS_PER_YIELD === 0) yield;
      }
    }
    return world.phase === 'won';
  }

  // 시드로 후보(스테이지 + 바람 변화량)를 차례로 만들고, 검증된 성공 경로가 통하는 첫 후보를 채택한다.
  // 5개 후보가 모두 실패하면 1단계 기본 조건으로 대신한다(fallback).
  function* generate(config) {
    const next = random(config.seed);
    for (let i = 0; i < MAX_CANDIDATES; i++) {
      const base = stages[next() % stages.length];
      const delta = DELTAS[next() % DELTAS.length];
      const zone = base.zone ? { ...base.zone, wx: base.zone.wx + delta } : undefined;
      const stage = { ...base, wind: base.wind + delta, zone };
      const alternatives = replays[base.id];
      const offset = next() % alternatives.length;
      for (let j = 0; j < alternatives.length; j++) {
        const { actions } = alternatives[(offset + j) % alternatives.length];
        if (yield* wins(stage, actions, config.integration))
          return { ...config, stage, actions, fallback: false };
      }
    }
    const stage = stages[0],
      { actions } = replays[stage.id][0];
    if (yield* wins(stage, actions, config.integration))
      return { ...config, stage, actions, fallback: true };
    return null;
  }

  return { encode, parse, generate };
})(
  typeof module === 'undefined' ? Physics : require('./physics.js'),
  typeof module === 'undefined' ? ChaosWorld : require('./chaos-world.js'),
  typeof module === 'undefined' ? ChaosStages : require('../data/chaos-stages.js'),
  typeof module === 'undefined' ? ChaosReplays : require('../data/chaos-replays.js'),
);
if (typeof module !== 'undefined') module.exports = ChaosChallenge;

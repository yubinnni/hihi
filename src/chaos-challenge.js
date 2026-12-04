// [과제 목적] 버전이 있는 공유 코드가 강체 퍼즐과 풍속을 항상 같은 순서로 구성하게 한다.
const ChaosChallenge = ((P, W, stages, replays) => {
  const VERSION = 'W2';
  const MAX_CANDIDATES = 5;
  const TICKS_PER_YIELD = 16;
  const DELTAS = [-1.5, -0.75, 0.75, 1.5];

  function encode(seed, method) {
    return (
      VERSION +
      '-' +
      (method === 'midpoint' ? 'M' : 'E') +
      '-' +
      (seed >>> 0).toString(36).padStart(7, '0').toUpperCase()
    );
  }

  function parse(code) {
    const fields = /^W2-([EM])-([0-9A-Z]{1,7})$/.exec(code.trim().toUpperCase());
    if (!fields) return null;
    const seed = parseInt(fields[2], 36);
    if (seed > 0xffffffff) return null;
    const method = fields[1] === 'M' ? 'midpoint' : 'euler';
    return { seed, code: encode(seed, method), version: VERSION, integration: P.settings(method) };
  }

  // 32비트 xorshift: 렌더링 속도와 상관없이 같은 코드의 후보를 같은 순서로 확인한다.
  function random(seed) {
    let value = seed || 0x6d2b79f5;
    return () => {
      value ^= value << 13;
      value ^= value >>> 17;
      value ^= value << 5;
      return value >>> 0;
    };
  }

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

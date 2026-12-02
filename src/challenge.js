// [과제 목적] 공유 코드로 바람 도전을 재현하고 제한된 탐색으로 배달 가능성을 확인한다.
const WindChallenge = ((P, stages) => {
  const version = 'W1';
  const candidateLimit = 5;
  const codeMethods = { E: 'euler', M: 'midpoint' };
  const seedLimit = 0xffffffff;

  function encode(seed, method) {
    const methodCode = method === 'midpoint' ? 'M' : 'E';
    return version + '-' + methodCode + '-' + seed.toString(36).toUpperCase().padStart(7, '0');
  }

  function parse(code) {
    const match = /^W1-([EM])-([0-9A-Z]{1,7})$/.exec(code.trim().toUpperCase());
    if (!match) return null;
    const seed = parseInt(match[2], 36);
    if (seed > seedLimit) return null;
    const method = codeMethods[match[1]];
    return { code: encode(seed, method), seed, version, integration: P.settings(method) };
  }

  // 32비트 시드가 같으면 후보 순서와 양자화한 풍속이 실행 기기와 무관하게 동일하다.
  function random(seed) {
    let state = seed || 0x6d2b79f5;
    return () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 4294967296;
    };
  }

  function* generate(config) {
    const next = random(config.seed);
    const { integration } = config;
    for (let i = 0; i < candidateLimit; i++) {
      const base = stages[Math.floor(next() * stages.length)];
      const wind = (Math.floor(next() * 33) - 16) / 2;
      const zone = base.zone && {
        ...base.zone,
        wx: 5 + Math.floor(next() * 13) / 2,
        wy: 1 + Math.floor(next() * 7) / 4,
      };
      const stage = { ...base, wind, zone };
      const solution = yield* P.findDelivery(stage, [], integration);
      if (solution) return { ...config, stage, solution, candidates: i + 1, fallback: false };
    }

    // 후보 탐색이 모두 실패한 경우에도 코드는 동일 조건과 성공 입력을 복원한다.
    const stage = stages[0];
    const solution = { angle: 32, speed: 15 };
    const verified = P.simulate(stage, P.input(solution.angle, solution.speed), [], integration);
    if (verified.status !== 'success') throw new Error('도전 복구 조건을 검증할 수 없습니다.');
    return { ...config, stage, solution, candidates: candidateLimit, fallback: true };
  }

  return { encode, parse, generate };
})(
  typeof module === 'undefined' ? Physics : require('./physics.js'),
  typeof module === 'undefined' ? Stages : require('../data/stages.js'),
);
if (typeof module !== 'undefined') module.exports = WindChallenge;

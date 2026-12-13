// [과제 목적] 공유 코드로 바람 도전을 재현하고 제한된 탐색으로 배달 가능성을 확인한다.
const WindChallenge = ((P, stages) => {
  // 이전 규칙(W1)의 바람 도전. 코드 형식: W1-적분법(E/M)-시드(36진수 7자리), 예) W1-E-0000001
  const version = 'W1';
  const candidateLimit = 5; // 시드 하나로 시험해 볼 스테이지·바람 후보 수
  const codeMethods = { E: 'euler', M: 'midpoint' };
  const seedLimit = 0xffffffff;

  // 시드와 적분법을 공유 코드 문자열로 만든다.
  function encode(seed, method) {
    const methodCode = method === 'midpoint' ? 'M' : 'E';
    return version + '-' + methodCode + '-' + seed.toString(36).toUpperCase().padStart(7, '0');
  }

  // 입력한 코드의 형식을 검사하고 시드·적분법을 꺼낸다. 형식이 틀리면 null을 돌려준다.
  function parse(code) {
    const match = /^W1-([EM])-([0-9A-Z]{1,7})$/.exec(code.trim().toUpperCase());
    if (!match) return null;
    const seed = parseInt(match[2], 36);
    if (seed > seedLimit) return null;
    const method = codeMethods[match[1]];
    return { code: encode(seed, method), seed, version, integration: P.settings(method) };
  }

  // [5강 랜덤] xorshift32 의사난수 생성기. 비트 이동(<<, >>>)과 XOR만으로 다음 값을 만든다.
  // 32비트 시드가 같으면 후보 순서와 양자화한 풍속이 실행 기기와 무관하게 동일하다.
  // 반환값은 0 이상 1 미만의 실수다(2³²으로 나눔).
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
      // 풍속을 양자화한다: 전체 바람 -8~+8 m/s·바람길 가로 5~11 m/s는 0.5 단위, 바람길 세로 1~2.5 m/s는 0.25 단위
      const wind = (Math.floor(next() * 33) - 16) / 2;
      const zone = base.zone && {
        ...base.zone,
        wx: 5 + Math.floor(next() * 13) / 2,
        wy: 1 + Math.floor(next() * 7) / 4,
      };
      const stage = { ...base, wind, zone };
      // 실제로 성공하는 입력이 있는 후보만 채택한다. 없으면 다음 후보로 넘어간다.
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

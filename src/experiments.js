// [과제 목적] 게임의 적분기로 해석해 비교와 바람별 비거리를 측정한다.
const Experiments = ((P, C) => {
  const initial = () => ({ x: C.x, y: C.y, vx: C.vx, vy: C.vy });

  // 일정 풍속 선형 ODE의 해석해다. 적분기의 계산을 호출하지 않는다.
  // dv/dt = (0, -g) - k(v - w), k = c/m 의 해:
  //   v(t) = v_종단 + (v0 - v_종단)·e^(-kt),   x(t) = x0 + v_종단·t + (v0 - v_종단)·(1 - e^(-kt))/k
  //   종단속도 v_종단 = (wx, wy - g/k)   (저항이 중력·바람과 균형을 이루는 속도)
  // 저항이 없으면(c = 0) 포물선 운동 식을 그대로 쓴다.
  function exact(start, t, wx, wy, c, m) {
    if (c === 0)
      return {
        x: start.x + start.vx * t,
        y: start.y + start.vy * t - 0.5 * P.g * t * t,
        vx: start.vx,
        vy: start.vy - P.g * t,
      };
    const k = c / m;
    const verticalTerminal = wy - P.g / k;
    const decay = Math.exp(-k * t);
    // (1 - e^(-kt))/k. kt가 아주 작을 때 1 - e^(-kt)의 자릿수 손실을 막으려고 expm1을 쓴다.
    const integral = -Math.expm1(-k * t) / k;
    return {
      x: start.x + wx * t + (start.vx - wx) * integral,
      y: start.y + verticalTerminal * t + (start.vy - verticalTerminal) * integral,
      vx: wx + (start.vx - wx) * decay,
      vy: verticalTerminal + (start.vy - verticalTerminal) * decay,
    };
  }

  // 계산 시간 측정: 먼저 warmup만큼 돌려 JIT 최적화를 끝낸 뒤 trials번 재고 중앙값을 쓴다.
  // checksum은 결과를 실제로 사용하게 만들어, 엔진이 계산을 생략하는 최적화를 막는다.
  function benchmark(advance, steps) {
    function repeat(count) {
      let checksum = 0;
      for (let run = 0; run < count; run++) {
        const state = initial();
        for (let n = 0; n < steps; n++) advance(state);
        checksum += state.y;
      }
      return checksum;
    }

    repeat(C.warmup);
    const samplesMs = [];
    let checksum = 0;
    for (let i = 0; i < C.trials; i++) {
      const begin = performance.now();
      checksum += repeat(C.repetitions);
      samplesMs.push(performance.now() - begin);
    }
    const ordered = [...samplesMs].sort((a, b) => a - b);
    return {
      samplesMs,
      medianMs: ordered[Math.floor(ordered.length / 2)],
      repetitions: C.repetitions,
      warmup: C.warmup,
      trials: C.trials,
      checksum,
    };
  }

  // 해석해 비교 실험.
  //   실험 A: 저항·바람 없음, 오일러만 → 포물선 해석해와 비교
  //   실험 B: 선형 저항 + 일정풍, 오일러와 중점법 → 위 exact()와 비교
  // 계산 빈도(Hz)마다 매 시점의 위치 오차(거리)를 구하고 그중 최댓값을 기록한다.
  function* compare(experiment) {
    const isBaseline = experiment === 'A';
    const { wx, wy } = isBaseline ? { wx: 0, wy: 0 } : C.comparisonWind;
    const c = isBaseline ? 0 : C.drag;
    for (const hz of C.rates) {
      for (const method of isBaseline ? ['euler'] : Object.keys(P.methods)) {
        const dt = 1 / hz;
        const steps = C.duration * hz;
        const start = initial();
        const state = initial();
        const rows = [];
        const advance = (position) => P.integrate(position, dt, wx, wy, c, C.mass, method);
        let maxError = 0;
        for (let i = 0; i <= steps; i++) {
          const t = i / hz;
          const expected = exact(start, t, wx, wy, c, C.mass);
          const error = Math.hypot(state.x - expected.x, state.y - expected.y);
          rows.push({
            method,
            hz,
            dt,
            t,
            ...state,
            theory_x: expected.x,
            theory_y: expected.y,
            theory_vx: expected.vx,
            theory_vy: expected.vy,
            error,
            g: P.g,
            wx,
            wy,
            c,
            m: C.mass,
          });
          maxError = Math.max(maxError, error);
          if (i < steps) advance(state);
        }
        const time = benchmark(advance, steps);
        yield {
          rows,
          summary: { experiment, method, hz, dt, maxError, wx, wy, c, m: C.mass, ...time },
        };
      }
    }
  }

  function collect(experiment) {
    const rows = [];
    const summary = [];
    for (const result of compare(experiment)) {
      rows.push(...result.rows);
      summary.push(result.summary);
    }
    return { rows, summary };
  }

  // 바람 세기별 비거리 실험: 같은 발사 조건에서 바람만 바꿔 착지 거리(y = 0 통과 지점)를 구한다.
  function runWind() {
    const dt = 1 / C.rateB;
    const rows = [];
    const summary = [];
    for (const wx of C.wind) {
      const state = initial();
      let t = 0;
      const record = () => rows.push({ wx, wy: 0, dt, t, ...state, c: C.drag, m: C.mass, g: P.g });
      record();
      for (let i = 1; i < 1200; i++) {
        const old = { ...state };
        P.integrate(state, dt, wx, 0, C.drag, C.mass);
        t = i * dt;
        if (state.y <= 0) {
          // 기준 높이 y=0을 통과하는 선분에서 시간과 속력도 함께 보간한다.
          const fraction = old.y / (old.y - state.y);
          for (const key of ['x', 'vx', 'vy'])
            state[key] = old[key] + fraction * (state[key] - old[key]);
          state.y = 0;
          t = (i - 1 + fraction) * dt;
          record();
          summary.push({ wx, range: state.x, time: t });
          break;
        }
        record();
      }
    }
    return { rows, summary };
  }

  // 측정한 계산 시간을 시행(trial)마다 한 줄씩 펼쳐 CSV로 저장하기 좋게 만든다.
  function timings(summary, environment) {
    return summary.flatMap(({ samplesMs, checksum, ...condition }) =>
      samplesMs.map((ms, index) => ({ ...condition, trial: index + 1, ms, environment })),
    );
  }

  // 객체 배열을 CSV 문자열로 바꾼다. 쉼표·따옴표·줄바꿈이 든 값은 큰따옴표로 감싼다.
  function csv(rows) {
    const fields = Object.keys(rows[0]);
    const value = (x) =>
      typeof x === 'string' && /[,"\n\r]/.test(x) ? '"' + x.replaceAll('"', '""') + '"' : x;
    return (
      fields.join(',') +
      '\n' +
      rows.map((row) => fields.map((key) => value(row[key])).join(',')).join('\n') +
      '\n'
    );
  }

  return {
    exact,
    compare,
    runA: () => collect('A'),
    runB: () => collect('B'),
    runWind,
    timings,
    csv,
  };
})(
  typeof module === 'undefined' ? Physics : require('./physics.js'),
  typeof module === 'undefined' ? Conditions : require('../data/conditions.js'),
);
if (typeof module !== 'undefined') module.exports = Experiments;

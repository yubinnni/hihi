// [과제 목적] 분석용 초기 조건과 벤치마크의 반복 횟수를 고정한다.
const Conditions = {
  x: 0,
  y: 1.5,
  vx: 12,
  vy: 12,
  duration: 2,
  rates: [30, 60, 120],
  trials: 7,
  repetitions: 2500,
  warmup: 600,
  wind: [-6, 0, 6],
  mass: 1,
  drag: 0.22,
  rateB: 120,
  comparisonWind: { wx: -6, wy: 0 },
};
if (typeof module !== 'undefined') module.exports = Conditions;

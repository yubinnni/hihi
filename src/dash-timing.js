// [과제 목적] 같은 발사에서 돌진 시점만 바꿔 강체 시뮬레이션의 결과를 비교한다.
const DashTiming = ((W) => {
  const firstTick = W.DASH_ARM_TICKS;
  const lastTick = 90;

  function* sample(stage, shot) {
    for (let tick = firstTick; tick <= lastTick; tick++) {
      // 실제 판과 분리한 새 세계에서 첫 발을 다시 계산한다.
      const world = W.simulate(stage, [{ ...shot.aim, dashTick: tick }], shot.integration);
      const { events, recovered, dashTick } = world.previous;
      const gateBroken = events.some((event) => event.type === 'break' && event.id === '대문');
      yield {
        tick,
        appliedTick: dashTick,
        gateBroken,
        recovered,
        outcome: world.phase === 'won' ? 'delivered' : gateBroken ? 'broken' : 'standing',
      };
    }
  }

  function ranges(rows) {
    const result = [];
    for (const { tick, outcome } of rows) {
      const previous = result.at(-1);
      if (previous?.outcome === outcome && previous.end + 1 === tick) previous.end = tick;
      else result.push({ start: tick, end: tick, outcome });
    }
    return result;
  }

  return { firstTick, lastTick, sample, ranges };
})(typeof module === 'undefined' ? ChaosWorld : require('./chaos-world.js'));
if (typeof module !== 'undefined') module.exports = DashTiming;

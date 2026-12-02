// [과제 목적] 발사 입력과 실제 궤적·사건을 저장해 화면과 검증에 같은 데이터를 제공한다.
const FlightRecord = ((P) => {
  const reasonLabels = {
    landed: '착지',
    stopped: '충돌 후 정지',
    out: '화면 이탈',
    timeout: '시간 초과',
    success: '배달 성공',
  };

  function begin(stage, aim, removed, integration, challenge = null) {
    const flight = P.launch(P.input(aim.angle, aim.speed), removed, integration);
    return {
      flight,
      input: { angle: aim.angle, speed: aim.speed },
      stage: {
        id: stage.id,
        name: stage.name,
        wx: stage.wind,
        wy: 0,
        zone: stage.zone ? { ...stage.zone } : null,
      },
      integration: { ...integration },
      challenge,
      initialRemoved: [...removed],
      path: [{ x: flight.x, y: flight.y, t: 0 }],
      events: [],
      windChanges: [],
      outcome: null,
    };
  }

  function step(stage, shot) {
    const flight = P.step(stage, shot.flight);
    shot.path.push({ x: flight.x, y: flight.y, t: flight.time });
    shot.events.push(...flight.events);
    for (const sample of flight.windSamples) {
      const previous = shot.windChanges.at(-1);
      if (
        !previous ||
        sample.wx !== previous.wx ||
        sample.wy !== previous.wy ||
        sample.localWind !== previous.localWind
      )
        shot.windChanges.push(sample);
    }
    if (flight.status !== 'flying') {
      shot.outcome = {
        reason: flight.status,
        x: flight.x,
        y: flight.y,
        vx: flight.vx,
        vy: flight.vy,
        time: flight.time,
        ticks: flight.tick,
        peak: flight.peak,
        inZone: flight.inZone,
        removed: [...flight.removed],
      };
    }
    return shot;
  }

  function run(stage, aim, removed, integration, challenge = null) {
    const shot = begin(stage, aim, removed, integration, challenge);
    while (!shot.outcome) step(stage, shot);
    return shot;
  }

  function aimLabel(input) {
    return input.angle + '° · ' + input.speed.toFixed(2) + ' m/s';
  }

  function difference(previous, current) {
    // 입력이 -180°/180°를 지날 때도 가장 짧은 각도 차이를 표시한다.
    const angle = ((current.angle - previous.angle + 540) % 360) - 180;
    const speed = current.speed - previous.speed;
    const signed = (number, digits) => (number > 0 ? '+' : '') + number.toFixed(digits);
    return (
      (angle === 0 ? '각도 동일' : '각도 ' + signed(angle, 0) + '°') +
      ' · ' +
      (speed === 0 ? '속도 동일' : '속도 ' + signed(speed, 2) + ' m/s')
    );
  }

  function resultLabel(shot) {
    const labels = shot.events.slice(0, 3).map((event) => {
      if (event.type === 'break') return '상자 ' + event.id + ' 파괴';
      return event.material === 'wood' ? '상자 ' + event.id + ' 충돌' : '돌 ' + event.id + ' 반사';
    });
    if (shot.events.length > 3) labels.push('충돌 ' + (shot.events.length - 3) + '건 더');
    labels.push(reasonLabels[shot.outcome.reason]);
    return labels.join(' → ');
  }

  return { begin, step, run, aimLabel, difference, resultLabel, reasonLabels };
})(typeof module === 'undefined' ? Physics : require('./physics.js'));
if (typeof module !== 'undefined') module.exports = FlightRecord;

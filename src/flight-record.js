// [과제 목적] 발사 입력과 실제 궤적·사건을 저장해 화면과 검증에 같은 데이터를 제공한다.
const FlightRecord = ((P) => {
  // physics.js의 비행 종료 상태를 화면에 보여줄 한국어 이름으로 바꾼다.
  const reasonLabels = {
    landed: '착지',
    stopped: '충돌 후 정지',
    out: '화면 이탈',
    timeout: '시간 초과',
    success: '배달 성공',
  };

  // 한 발의 기록을 시작한다: 입력(각도·속도), 스테이지 바람, 적분 설정과 빈 궤적·사건 목록.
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

  // 한 틱 진행하고 위치·사건을 기록한다. 바람은 값이 바뀔 때만 저장해 기록 크기를 줄인다.
  // 비행이 끝나면 종료 이유·최종 위치·최고 높이 등을 outcome에 정리한다.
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

  // 화면 없이 한 발을 끝까지 계산해 기록을 돌려준다.
  function run(stage, aim, removed, integration, challenge = null) {
    const shot = begin(stage, aim, removed, integration, challenge);
    while (!shot.outcome) step(stage, shot);
    return shot;
  }

  function aimLabel(input) {
    return input.angle + '° · ' + input.speed.toFixed(2) + ' m/s';
  }

  // 이전 발과 이번 발의 입력 차이를 '각도 +2° · 속도 -0.50 m/s' 같은 문장으로 만든다.
  function difference(previous, current) {
    // 입력이 -180°/180°를 지날 때도 가장 짧은 각도 차이를 표시한다.
    // (차이 + 540) % 360 - 180 은 어떤 각도 차이든 -180° 이상 180° 미만으로 바꾼다.
    const angle = ((current.angle - previous.angle + 540) % 360) - 180;
    const speed = current.speed - previous.speed;
    const signed = (number, digits) => (number > 0 ? '+' : '') + number.toFixed(digits);
    return (
      (angle === 0 ? '각도 동일' : '각도 ' + signed(angle, 0) + '°') +
      ' · ' +
      (speed === 0 ? '속도 동일' : '속도 ' + signed(speed, 2) + ' m/s')
    );
  }

  // 결과 요약: 앞의 사건 3개와 종료 이유를 '상자 A 파괴 → 착지'처럼 이어 붙인다.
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

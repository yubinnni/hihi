// [과제 목적] 상대풍 적분과 연속 충돌을 모든 게임 비행에서 공유한다.
const Physics = (() => {
  const dt = 1 / 120; // 적분 시간 간격 [s]. 1초에 120번 계산한다(1틱 = 약 8.33 ms).
  const g = 9.81; // 중력가속도 [m/s²]
  const mass = 1; // 우사기 질량 [kg]
  const drag = 0.22; // 선형 공기저항 계수 c [kg/s]. 저항력 = -c × (속도 - 바람)
  const radius = 0.38; // 우사기 충돌 반지름 [m]
  const maxSpeed = 23; // 발사 속도 상한 [m/s]
  const shotLimit = 3; // 한 단계에서 쏠 수 있는 발 수
  const start = { x: 4.4, y: 2.65 }; // 새총 발사 위치 [m]
  const methods = { euler: '반암시적 오일러', midpoint: '중점법 (RK2)' };

  // 아래는 강체 엔진을 쓰지 않는 단순 충돌 모델(이전 규칙 W1과 실험)에서 쓰는 값이다.
  const bounds = { left: -0.5, right: 34, top: 12.9 }; // 이 범위를 벗어나면 '화면 이탈'
  const flightLimit = 10; // 최대 비행 시간 [s]
  const maxContacts = 5;
  const woodImpact = 4.3; // 법선 방향 충돌 속력이 이 값 이상이면 나무가 부서진다 [m/s]
  const restitution = 0.43; // 반발 계수: 튕겨 나갈 때 법선 속도가 43%만 남는다
  const damping = 0.83; // 접선 방향(마찰) 속도가 남는 비율
  const stopSpeed = 1.1; // 이보다 느려지면 정지로 본다 [m/s]
  const separation = 1e-5; // 충돌 후 벽에서 살짝 떼어 놓아 다시 겹치지 않게 하는 거리 [m]
  const parallelTolerance = 1e-12; // 이동량이 이보다 작으면 그 축과 평행하게 움직인다고 본다

  // 적분법('euler' 또는 'midpoint')과 시간 간격을 검사해 하나의 설정으로 묶는다.
  function settings(method = 'euler', interval = dt) {
    if (!Object.hasOwn(methods, method) || !Number.isFinite(interval) || interval <= 0) {
      throw new RangeError('지원되지 않는 적분법 또는 시간 간격');
    }
    return { method, dt: interval };
  }

  // 발사 각도[도]와 속력[m/s]을 속도 벡터 (vx, vy)로 바꾼다.
  function input(angle, speed) {
    const radians = (angle * Math.PI) / 180;
    return { vx: Math.cos(radians) * speed, vy: Math.sin(radians) * speed };
  }

  // 발사 직후의 비행 상태를 만든다. removed는 이전 발에서 이미 부서진 블록 목록이다.
  function launch(velocity, removed = [], integration = settings()) {
    return {
      ...start,
      vx: velocity.vx,
      vy: velocity.vy,
      integration,
      tick: 0,
      time: 0,
      removed: [...removed],
      status: 'flying',
      events: [],
      windSamples: [],
      inZone: false,
      peak: start.y,
    };
  }

  function inWindZone(zone, position) {
    return Boolean(
      zone &&
        position.x >= zone.x &&
        position.x <= zone.x + zone.w &&
        position.y >= zone.y &&
        position.y <= zone.y + zone.h,
    );
  }

  // 현재 위치의 바람 [m/s]: 국소 바람길 안이면 그 구역의 바람, 밖이면 스테이지 전체 바람(가로 방향).
  function windAt(stage, position) {
    return inWindZone(stage.zone, position) ? [stage.zone.wx, stage.zone.wy] : [stage.wind, 0];
  }

  // [3강 수치적분] 한 시간 간격 h 동안 위치와 속도를 갱신한다.
  // 운동 방정식: dv/dt = (0, -g) - (c/m)(v - w),  dx/dt = v   (w: 바람 속도)
  // 상대풍을 뺀 속도가 선형 저항의 기준이다. 구역 바람은 각 부분 구간 시작에서 샘플링한다.
  function integrate(state, h, wx = 0, wy = 0, c = drag, m = mass, method = 'euler') {
    const resistance = c / m;
    const ax = -resistance * (state.vx - wx);
    const ay = -g - resistance * (state.vy - wy);
    if (method === 'midpoint') {
      // 중점법(RK2): h/2만큼 간 중간 지점의 속도로 위치를, 그 속도에서 다시 구한 가속도로 속도를 갱신한다.
      // 전역 오차가 h²에 비례하므로 h를 절반으로 줄이면 오차가 약 1/4이 된다(실험 B에서 비율 4.01).
      // k2의 위치 미분은 중간 속도이며, 가속도도 같은 중간 속도에서 다시 계산한다.
      const vxMid = state.vx + (ax * h) / 2;
      const vyMid = state.vy + (ay * h) / 2;
      state.x += vxMid * h;
      state.y += vyMid * h;
      state.vx += -resistance * (vxMid - wx) * h;
      state.vy += (-g - resistance * (vyMid - wy)) * h;
    } else {
      // 반암시적 오일러: 속도를 먼저 갱신하고, 갱신된 속도로 위치를 옮긴다.
      // 전역 오차가 h에 비례하므로 h를 절반으로 줄이면 오차도 약 1/2이 된다(실험 B에서 비율 2.00).
      state.vx += ax * h;
      state.vy += ay * h;
      state.x += state.vx * h;
      state.y += state.vy * h;
    }
  }

  // 원을 둘러싼 사각형으로 장애물을 확장하고 중심 선분의 최초 교차를 구한다.
  // 반지름 r인 원과 사각형의 충돌 = 사각형을 사방으로 r만큼 넓힌 뒤 '원의 중심점'이 들어가는지와 같다.
  // 반환값 f(0~1)는 이번 이동량 (dx, dy) 중 몇 %를 갔을 때 처음 닿는지, (nx, ny)는 닿은 면의 법선이다.
  function sweep(x, y, dx, dy, rect, r = radius) {
    const left = rect.x - r;
    const right = rect.x + rect.w + r;
    const bottom = rect.y - r;
    const top = rect.y + rect.h + r;
    // 이미 겹쳐 있으면 가장 얕게 들어간 면을 찾아 그 방향으로 밀어낸다.
    if (r > 0 && x > left && x < right && y > bottom && y < top) {
      const faces = [
        [-1, 0, x - left],
        [1, 0, right - x],
        [0, -1, y - bottom],
        [0, 1, top - y],
      ];
      const [nx, ny, depth] = faces.reduce((nearest, face) =>
        face[2] < nearest[2] ? face : nearest,
      );
      return { f: 0, nx, ny, depth };
    }

    // 슬랩(slab) 방식: x축, y축 각각에서 선분이 사각형 범위에 들어가는 시점(near)과 나가는 시점(far)을 구하고,
    // 두 축 모두 안에 있는 구간 [가장 늦은 진입, 가장 이른 탈출]이 존재하면 충돌이다.
    let entry = -Infinity;
    let exit = Infinity;
    let nx = 0;
    let ny = 0;
    for (const [position, delta, min, max, isX] of [
      [x, dx, left, right, true],
      [y, dy, bottom, top, false],
    ]) {
      if (Math.abs(delta) < parallelTolerance) {
        if (position < min || position > max) return null;
        continue;
      }
      const near = Math.min((min - position) / delta, (max - position) / delta);
      const far = Math.max((min - position) / delta, (max - position) / delta);
      if (near > entry) {
        entry = near;
        nx = isX ? -Math.sign(delta) : 0;
        ny = isX ? 0 : -Math.sign(delta);
      }
      exit = Math.min(exit, far);
    }
    if (entry > exit || exit < 0 || entry > 1 || (entry < 0 && r > 0)) return null;
    return { f: Math.max(0, entry), nx, ny, depth: 0 };
  }

  // 이번 이동에서 목표물·블록·땅 중 가장 먼저(f가 가장 작게) 닿는 것을 고른다.
  function firstContact(stage, flight, dx, dy) {
    let contact = sweep(flight.x, flight.y, dx, dy, stage.target, 0);
    if (contact) contact.type = 'target';
    for (const block of stage.blocks) {
      if (flight.removed.includes(block.id)) continue;
      const hit = sweep(flight.x, flight.y, dx, dy, block);
      if (hit && (!contact || hit.f < contact.f)) contact = { ...hit, type: 'block', block };
    }
    if (dy < 0 && flight.y + dy <= radius) {
      const f = Math.max(0, (radius - flight.y) / dy);
      if (!contact || f < contact.f) contact = { f, type: 'ground' };
    }
    return contact;
  }

  // 블록과 닿았을 때의 반응. 세게 부딪힌 나무는 부서지고, 그 밖에는 반발한다.
  function react(flight, contact) {
    const { block, nx, ny, depth } = contact;
    const normal = flight.vx * nx + flight.vy * ny;
    const event = {
      id: block.id,
      material: block.material,
      x: flight.x,
      y: flight.y,
      time: flight.time,
    };
    if (block.material === 'wood' && -normal >= woodImpact) {
      flight.removed.push(block.id);
      flight.vx *= damping;
      flight.vy *= damping;
      flight.events.push({ ...event, type: 'break' });
      return;
    }

    // 반발: 속도를 법선 성분(normal)과 접선 성분으로 나눈다.
    // 접선 성분은 damping배로 줄이고, 법선 성분은 방향을 뒤집어 restitution배만 남긴다.
    flight.x += nx * (depth + separation);
    flight.y += ny * (depth + separation);
    if (normal >= 0) return;
    flight.vx = damping * (flight.vx - normal * nx) - restitution * normal * nx;
    flight.vy = damping * (flight.vy - normal * ny) - restitution * normal * ny;
    flight.events.push({ ...event, type: 'bounce' });
    if (Math.hypot(flight.vx, flight.vy) < stopSpeed) flight.status = 'stopped';
  }

  // 한 틱 진행: 끝점을 먼저 적분으로 예측하고, 가는 길에 닿는 것이 있으면 그 시점까지만 적분한 뒤 반응한다.
  // 한 틱 안에서 여러 번 닿을 수 있으므로 최대 maxContacts번 반복한다.
  function step(stage, flight) {
    if (flight.status !== 'flying') return flight;
    flight.events = [];
    flight.windSamples = [];
    const { method, dt: interval } = flight.integration;
    let remaining = Math.min(interval, flightLimit - flight.time);
    const expectedEnd = flight.time + remaining;

    // 적분한 예측 끝점까지 선분으로 검사하고, 접촉까지의 속도는 부분 시간으로 다시 적분한다.
    for (let i = 0; i < maxContacts && remaining > 1e-10 && flight.status === 'flying'; i++) {
      const [wx, wy] = windAt(stage, flight);
      const localWind = inWindZone(stage.zone, flight);
      flight.inZone ||= localWind;
      flight.windSamples.push({ time: flight.time, wx, wy, localWind });
      const { x, y, vx, vy } = flight;
      const prediction = { x, y, vx, vy };
      integrate(prediction, remaining, wx, wy, drag, mass, method);
      const dx = prediction.x - x;
      const dy = prediction.y - y;
      const contact = firstContact(stage, flight, dx, dy);
      if (!contact) {
        Object.assign(flight, prediction);
        flight.time += remaining;
        break;
      }

      const elapsed = remaining * contact.f;
      integrate(flight, elapsed, wx, wy, drag, mass, method);
      flight.x = x + dx * contact.f;
      flight.y = y + dy * contact.f;
      flight.time += elapsed;
      remaining -= elapsed;
      if (contact.type === 'target') flight.status = 'success';
      else if (contact.type === 'ground') flight.status = 'landed';
      else react(flight, contact);
    }
    if (flight.status === 'flying') {
      // 접촉 제한에 도달한 틱은 남은 이동을 보류해 겹침 폭주를 막는다.
      flight.time = expectedEnd;
      if (flight.x < bounds.left || flight.x > bounds.right || flight.y > bounds.top) {
        flight.status = 'out';
      } else if (flight.time >= flightLimit - 1e-9) {
        flight.status = 'timeout';
      }
    }
    flight.tick++;
    flight.peak = Math.max(flight.peak, flight.y);
    return flight;
  }

  // 비행이 끝날 때까지 step을 반복한다.
  function simulate(stage, velocity, removed = [], integration) {
    const flight = launch(velocity, removed, integration);
    while (flight.status === 'flying') step(stage, flight);
    return flight;
  }

  // 각도 14~72°(2° 간격), 속력 9~23 m/s(0.25 간격)를 모두 시험하는 탐색. 제너레이터라 화면이 멈추지 않게 나눠 실행할 수 있다.
  function* search(stage, removed, integration) {
    for (let angle = 14; angle <= 72; angle += 2) {
      for (let speed = 9; speed <= maxSpeed; speed += 0.25) {
        const flight = simulate(stage, input(angle, speed), removed, integration);
        yield { angle, speed, success: flight.status === 'success' };
      }
    }
  }

  // 탐색 중 처음으로 목표에 닿는 입력을 돌려준다. 바람 도전(W1)에서 풀 수 있는 조건인지 확인할 때 쓴다.
  function* findDelivery(stage, removed, integration) {
    for (const input of search(stage, removed, integration)) {
      if (input.success) return input;
      yield;
    }
    return null;
  }

  return {
    dt,
    g,
    mass,
    drag,
    radius,
    maxSpeed,
    shotLimit,
    start,
    methods,
    settings,
    input,
    launch,
    inWindZone,
    windAt,
    integrate,
    sweep,
    step,
    simulate,
    findDelivery,
  };
})();
if (typeof module !== 'undefined') module.exports = Physics;

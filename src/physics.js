// [과제 목적] 상대풍 적분과 연속 충돌을 모든 게임 비행에서 공유한다.
const Physics = (() => {
  const dt = 1 / 120;
  const g = 9.81;
  const mass = 1;
  const drag = 0.22;
  const radius = 0.38;
  const maxSpeed = 23;
  const shotLimit = 3;
  const start = { x: 4.4, y: 2.65 };
  const methods = { euler: '반암시적 오일러', midpoint: '중점법 (RK2)' };

  const bounds = { left: -0.5, right: 34, top: 12.9 };
  const flightLimit = 10;
  const maxContacts = 5;
  const woodImpact = 4.3;
  const restitution = 0.43;
  const damping = 0.83;
  const stopSpeed = 1.1;
  const separation = 1e-5;
  const parallelTolerance = 1e-12;

  function settings(method = 'euler', interval = dt) {
    if (!Object.hasOwn(methods, method) || !Number.isFinite(interval) || interval <= 0) {
      throw new RangeError('지원되지 않는 적분법 또는 시간 간격');
    }
    return { method, dt: interval };
  }

  function input(angle, speed) {
    const radians = (angle * Math.PI) / 180;
    return { vx: Math.cos(radians) * speed, vy: Math.sin(radians) * speed };
  }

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

  function windAt(stage, position) {
    return inWindZone(stage.zone, position) ? [stage.zone.wx, stage.zone.wy] : [stage.wind, 0];
  }

  // 상대풍을 뺀 속도가 선형 저항의 기준이다. 구역 바람은 각 부분 구간 시작에서 샘플링한다.
  function integrate(state, h, wx = 0, wy = 0, c = drag, m = mass, method = 'euler') {
    const resistance = c / m;
    const ax = -resistance * (state.vx - wx);
    const ay = -g - resistance * (state.vy - wy);
    if (method === 'midpoint') {
      // k2의 위치 미분은 중간 속도이며, 가속도도 같은 중간 속도에서 다시 계산한다.
      const vxMid = state.vx + (ax * h) / 2;
      const vyMid = state.vy + (ay * h) / 2;
      state.x += vxMid * h;
      state.y += vyMid * h;
      state.vx += -resistance * (vxMid - wx) * h;
      state.vy += (-g - resistance * (vyMid - wy)) * h;
    } else {
      state.vx += ax * h;
      state.vy += ay * h;
      state.x += state.vx * h;
      state.y += state.vy * h;
    }
  }

  // 원을 둘러싼 사각형으로 장애물을 확장하고 중심 선분의 최초 교차를 구한다.
  function sweep(x, y, dx, dy, rect, r = radius) {
    const left = rect.x - r;
    const right = rect.x + rect.w + r;
    const bottom = rect.y - r;
    const top = rect.y + rect.h + r;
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

    flight.x += nx * (depth + separation);
    flight.y += ny * (depth + separation);
    if (normal >= 0) return;
    flight.vx = damping * (flight.vx - normal * nx) - restitution * normal * nx;
    flight.vy = damping * (flight.vy - normal * ny) - restitution * normal * ny;
    flight.events.push({ ...event, type: 'bounce' });
    if (Math.hypot(flight.vx, flight.vy) < stopSpeed) flight.status = 'stopped';
  }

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

  function simulate(stage, velocity, removed = [], integration) {
    const flight = launch(velocity, removed, integration);
    while (flight.status === 'flying') step(stage, flight);
    return flight;
  }

  function* search(stage, removed, integration) {
    for (let angle = 14; angle <= 72; angle += 2) {
      for (let speed = 9; speed <= maxSpeed; speed += 0.25) {
        const flight = simulate(stage, input(angle, speed), removed, integration);
        yield { angle, speed, success: flight.status === 'success' };
      }
    }
  }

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

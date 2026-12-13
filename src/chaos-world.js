// [과제 목적] 강의 적분, 2D 강체 충돌과 연쇄 회수를 같은 고정 틱에서 처리한다.
const ChaosWorld = ((P, Matter) => {
  const { Engine, Bodies, Body, Composite, Constraint, Events } = Matter;
  // 단위 변환: 게임 계산은 m·s 단위, Matter.js는 픽셀 단위다. 1 m = 35 px로 둔다.
  const SCALE = 35;
  // Matter.js의 속도는 '60 Hz 기준 한 스텝 동안 이동한 픽셀'이라 m/s로 바꿀 때 60을 곱한다.
  const BASE_HZ = 60;
  const MAX_SPEED = 23;
  const DASH_BOOST = 9; // 돌진 때 진행 방향으로 더하는 속도 [m/s]
  const MAX_DASH_SPEED = 32; // 돌진 후 속도 상한 [m/s]
  const DASH_ARM_TICKS = 12; // 발사 후 이 틱이 지나야 돌진할 수 있다 (12틱 = 0.1초)
  const LIMIT = 3;
  const WIDTH = 30;
  const WARMUP = 110; // 발사 전에 구조물을 가라앉히는 틱 수
  const SETTLE_TICKS = 26; // 모든 물체가 이 틱 동안 거의 멈추면 연쇄 반응이 끝난 것으로 본다
  const MAX_SETTLE_TICKS = 420; // 비행 종료 후 연쇄 반응을 기다리는 최대 틱 (3.5초)
  const MAX_FLIGHT_TICKS = 520; // 한 발의 최대 비행 틱
  const MIN_SETTLE_SPEED = 0.27; // '멈춤'으로 보는 물체 속력 기준 [m/s]
  const GROUND_STOP_SPEED = 1.25; // 땅에 닿은 우사기가 이보다 느리면 비행을 끝낸다 [m/s]
  const WIN_REACTION_TICKS = 72; // 꾸러미를 모두 모은 뒤 연출을 더 보여주는 틱
  const RECOVERY_SPEED = 1.18; // 꾸러미를 회수하려면 필요한 최소 충돌 속력 [m/s]
  const GATE_SPEED_FACTOR = 0.78; // 나무 대문을 부수고 지나갈 때 남는 속도 비율
  const BASE_SCORE = 100;
  const CHAIN_SCORE = 45;
  const SAVED_SHOT_SCORE = 60;
  // 충돌 필터: 비트마다 물체 종류를 나눠 누가 누구와 부딪힐지 정한다.
  const ALL = 0xffff;
  const categories = { ground: 1, solid: 2, projectile: 4, parcel: 8 };
  // 재질별 성질. 돌은 나무보다 밀도가 약 3.5배 높고, 내구도(hp)가 무한대라 부서지지 않는다.
  const materials = {
    wood: { density: 0.0011, friction: 0.39, bounce: 0.15, hp: 9 },
    stone: { density: 0.0038, friction: 0.49, bounce: 0.21, hp: Infinity },
  };

  // 좌표 변환. Matter.js 화면 좌표는 y가 아래로 커지므로 y에 -를 붙인다.
  const X = (x) => x * SCALE;
  const Y = (y) => -y * SCALE;
  const speed = (body) => (Body.getSpeed(body) * BASE_HZ) / SCALE; // 강체 속력 [m/s]
  const yOf = (body) => -body.position.y / SCALE;
  const xOf = (body) => body.position.x / SCALE;
  const round = (value) => Number(value.toFixed(5));

  // 스테이지 정의(위치·크기·재질)로 강체를 만든다. pin이 있으면 힌지(회전축)로 고정한다.
  function addGeometry(world, definition) {
    const { id, x, y, w, h, radius, material, fixed, pin } = definition;
    const props = materials[material];
    const options = {
      isStatic: Boolean(fixed),
      density: props.density,
      friction: props.friction,
      frictionStatic: 1,
      restitution: props.bounce,
      frictionAir: radius ? 0.002 : 0.012,
      angle: -(definition.angle || 0),
      collisionFilter: { category: categories.solid, mask: ALL },
    };
    const body = radius
      ? Bodies.circle(X(x), Y(y), X(radius), options, 24)
      : Bodies.rectangle(X(x), Y(y), X(w), X(h), options);
    const object = {
      ...definition,
      body,
      hp: definition.hp ?? props.hp,
      fullHp: definition.hp ?? props.hp,
    };
    body.plugin.delivery = object;
    world.objects.push(object);
    Composite.add(world.engine.world, body);
    if (pin) {
      object.joint = Constraint.create({
        bodyB: body,
        pointA: { x: X(pin.x), y: Y(pin.y) },
        pointB: { x: X(pin.dx), y: 0 },
        length: 0.01,
        stiffness: 0.96,
        damping: 0.08,
      });
      Composite.add(world.engine.world, object.joint);
    }
  }

  // 꾸러미 회수: 우사기뿐 아니라 떨어진 상자·굴러가는 공이 충분한 속력으로 닿아도 회수한다.
  // 같은 발에서 두 번째 이후 회수에는 연쇄 보너스를 더한다.
  function collect(world, item, striker, impactSpeed) {
    if (!world.active || item.collected || impactSpeed < RECOVERY_SPEED) return;
    item.collected = true;
    const chain = ++world.active.recovered;
    world.score += BASE_SCORE + (chain > 1 ? CHAIN_SCORE : 0);
    world.active.events.push({
      type: 'collect',
      id: item.id,
      by: striker.id,
      x: item.x,
      y: item.y,
      tick: world.active.tick,
      chain,
    });
  }

  // 나무 손상: 충돌 세기만큼 hp를 깎고 0 이하가 되면 파괴한다.
  // 파괴된 물체는 충돌 처리 도중에 지우면 엔진이 꼬이므로 pending에 모았다가 틱 끝에 지운다.
  function chip(world, object, other, impulse, position) {
    if (!world.active || !object || object.broken || !Number.isFinite(object.hp) || impulse < 2.4)
      return;
    object.hp -= impulse;
    const broken = object.hp <= 0;
    if (broken) {
      object.broken = true;
      world.breaks++;
      world.pending.add(object);
    }
    world.active.events.push({
      type: broken ? 'break' : 'damage',
      id: object.id,
      by: other?.id ?? '지면',
      material: object.material,
      x: position.x / SCALE,
      y: -position.y / SCALE,
      strength: impulse,
      tick: world.active.tick,
    });
  }

  function collisions(world, pairs) {
    if (!world.active) return;
    for (const pair of pairs) {
      const a = pair.bodyA.plugin.delivery;
      const b = pair.bodyB.plugin.delivery;
      if (a?.broken || b?.broken) continue;
      const av = Body.getVelocity(pair.bodyA);
      const bv = Body.getVelocity(pair.bodyB);
      const normal = pair.collision.normal;
      // 충돌 세기 = 상대속도를 접촉 법선 방향으로 내적한 값 [m/s]. 스치는 충돌은 약하게 계산된다.
      const normalSpeed =
        (Math.abs((av.x - bv.x) * normal.x + (av.y - bv.y) * normal.y) * BASE_HZ) / SCALE;
      const v = (Math.hypot(av.x - bv.x, av.y - bv.y) * BASE_HZ) / SCALE;
      if (a?.parcel || b?.parcel) {
        const item = a?.parcel ? a : b;
        const striker = a?.parcel ? b : a;
        if (striker && !striker.parcel && !striker.body.isStatic) collect(world, item, striker, v);
        continue;
      }
      // 돌과 부딪히면 1.7배, 돌진 중인 우사기와 부딪히면 1.16배 더 큰 손상을 준다.
      const bWeight = b?.material === 'stone' ? 1.7 : 1;
      const aWeight = a?.material === 'stone' ? 1.7 : 1;
      chip(
        world,
        a,
        b,
        normalSpeed * bWeight * (b?.courier && world.active.dashTick !== null ? 1.16 : 1),
        pair.bodyA.position,
      );
      chip(
        world,
        b,
        a,
        normalSpeed * aWeight * (a?.courier && world.active.dashTick !== null ? 1.16 : 1),
        pair.bodyB.position,
      );
      if ((a?.broken && a.yieldOnBreak && b?.courier) || (b?.broken && b.yieldOnBreak && a?.courier)) {
        // 문짝이 깨지면 탄성 반발 대신 파단에 의한 운동 에너지 손실을 적용한다.
        pair.isSensor = true;
        world.active.gateLoss = true;
      }
      if (normalSpeed > 3 && (a?.courier || b?.courier || (a && b))) {
        const actor = a?.courier ? b : a;
        const midpoint = {
          x: (pair.bodyA.position.x + pair.bodyB.position.x) / 2,
          y: (pair.bodyA.position.y + pair.bodyB.position.y) / 2,
        };
        world.active.events.push({
          type: 'hit',
          id: actor?.id ?? '지면',
          material: actor?.material ?? 'stone',
          x: midpoint.x / SCALE,
          y: -midpoint.y / SCALE,
          strength: normalSpeed,
          tick: world.active.tick,
        });
      }
    }
  }

  // 스테이지 하나를 강체 세계로 만든다: 바닥, 구조물, 꾸러미(통과형 센서)를 넣고 충돌 이벤트를 연결한다.
  function create(stage, integration = P.settings()) {
    const engine = Engine.create({
      positionIterations: 8,
      velocityIterations: 6,
      constraintIterations: 4,
    });
    // 중력 단위 변환: 9.81 m/s² × 35 px/m = 343 px/s² = 343×10⁻⁶ px/ms² (Matter.js는 ms 단위)
    engine.gravity.scale = (P.g * SCALE) / 1000000;
    const world = {
      engine,
      stage,
      integration,
      objects: [],
      parcels: [],
      pending: new Set(),
      shots: 0,
      score: 0,
      breaks: 0,
      active: null,
      previous: null,
      replays: [],
      phase: 'ready',
    };
    const floor = Bodies.rectangle(X(WIDTH / 2), X(1), X(WIDTH + 18), X(2), {
      isStatic: true,
      friction: 0.73,
      frictionStatic: 1,
      collisionFilter: { category: categories.ground, mask: ALL ^ categories.parcel },
    });
    Composite.add(engine.world, floor);
    stage.blocks.forEach((block) => addGeometry(world, block));
    stage.parcels.forEach((definition) => {
      const body = Bodies.rectangle(X(definition.x), Y(definition.y), X(0.78), X(0.88), {
        isStatic: true,
        isSensor: true,
        collisionFilter: {
          category: categories.parcel,
          mask: categories.solid | categories.projectile,
        },
      });
      const item = { ...definition, body, parcel: true, collected: false };
      body.plugin.delivery = item;
      world.parcels.push(item);
      Composite.add(engine.world, body);
    });
    Events.on(engine, 'collisionStart', (event) => collisions(world, event.pairs));
    // 초기 미세 접촉은 발사 전에 안정화하며 이 구간은 점수에 들어가지 않는다.
    for (let i = 0; i < WARMUP; i++) Engine.update(engine, integration.dt * 1000);
    return world;
  }

  // 우사기를 발사 위치에 만들고, 각도·속도를 초기 속도 벡터로 바꿔 이번 발의 기록을 시작한다.
  function launch(world, input) {
    if (world.phase !== 'ready') return false;
    const initial = world.stage.start;
    const body = Bodies.circle(
      X(initial.x),
      Y(initial.y),
      X(P.radius),
      {
        density: 0.0021,
        restitution: 0.23,
        friction: 0.34,
        frictionAir: 0,
        collisionFilter: { category: categories.projectile, mask: ALL },
      },
      24,
    );
    body.plugin.delivery = { id: '우사기', body, courier: true };
    const aim = { angle: input.angle, speed: input.speed };
    const path = [{ ...initial, t: 0 }];
    world.active = {
      body,
      aim,
      velocity: P.input(aim.angle, aim.speed),
      tick: 0,
      dashTick: null,
      recovered: 0,
      events: [],
      path,
      calm: 0,
      wait: 0,
      end: null,
      allCollectedAt: null,
      shot: ++world.shots,
      integration: { ...world.integration },
      endTick: null,
      gateLoss: false,
      wind: world.stage.wind,
      zone: world.stage.zone ? { ...world.stage.zone } : null,
    };
    world.phase = 'flight';
    Composite.add(world.engine.world, body);
    return true;
  }

  // 돌진 조건: 비행 중, 발사 후 12틱 이상, 아직 돌진하지 않음, 땅에서 떠 있음.
  function canDash(world) {
    const shot = world.active;
    return Boolean(
      shot &&
        world.phase === 'flight' &&
        !shot.end &&
        shot.tick >= DASH_ARM_TICKS &&
        shot.dashTick === null &&
        yOf(shot.body) > P.radius + 0.15,
    );
  }

  function dash(world) {
    if (!canDash(world)) return false;
    const shot = world.active;
    const { vx, vy } = shot.velocity;
    const length = Math.hypot(vx, vy);
    if (length < 0.65) return false;
    // 방향은 그대로 두고 속력만 +9 m/s (최대 32 m/s) 되도록 속도 벡터에 같은 배율을 곱한다.
    const scale = Math.min(length + DASH_BOOST, MAX_DASH_SPEED) / length;
    shot.velocity.vx *= scale;
    shot.velocity.vy *= scale;
    shot.dashTick = shot.tick;
    shot.events.push({
      type: 'dash',
      id: '우사기',
      x: xOf(shot.body),
      y: yOf(shot.body),
      tick: shot.tick,
    });
    return true;
  }

  // 비행 중 한 틱(1/120초) 처리. 3강 수치적분과 강체 엔진을 합치는 핵심 부분이다.
  // ① physics.js의 적분으로 다음 위치·속도를 구한다.
  // ② 그 이동량을 강체 속도로 넣고 엔진을 한 틱 돌려 충돌을 처리한다.
  // ③ 충돌로 바뀐 속도만 골라 다음 틱 적분 속도에 반영한다.
  function flightStep(world, shot) {
    const current = { x: xOf(shot.body), y: yOf(shot.body), ...shot.velocity };
    const next = { ...current };
    const { dt, method } = world.integration;
    const [wx, wy] = P.windAt(world.stage, current);
    P.integrate(next, dt, wx, wy, P.drag, P.mass, method);
    const drift = { vx: (next.x - current.x) / dt, vy: (next.y - current.y) / dt };
    // 기존 적분이 결정한 이동량을 강체 속도로 변환한다. 투사체에만 엔진 중력을 상쇄한다.
    Body.setVelocity(shot.body, { x: X(drift.vx) / BASE_HZ, y: Y(drift.vy) / BASE_HZ });
    // 중력은 이미 적분에 들어 있으므로, 엔진이 우사기에 중력을 한 번 더 주지 않도록 상쇄한다.
    shot.body.force.y -= shot.body.mass * world.engine.gravity.scale;
    Engine.update(world.engine, dt * 1000);
    const response = Body.getVelocity(shot.body);
    // 이번 틱에서 물체와 교환한 충격량만 다음 틱의 적분 속도에 더한다.
    // 충돌이 없으면 response ≈ drift라서 그 차이가 거의 0이고, 적분 결과(next)가 그대로 남는다.
    shot.velocity.vx = next.vx + (response.x * BASE_HZ) / SCALE - drift.vx;
    shot.velocity.vy = next.vy - (response.y * BASE_HZ) / SCALE - drift.vy;
    if (shot.gateLoss) {
      shot.velocity.vx *= GATE_SPEED_FACTOR;
      shot.velocity.vy *= GATE_SPEED_FACTOR;
      shot.gateLoss = false;
    }
    // 궤적을 기록하고 비행 종료 조건(화면 이탈, 시간 초과, 착지 후 정지)을 검사한다.
    const position = { x: xOf(shot.body), y: yOf(shot.body) };
    shot.path.push({ ...position, t: shot.tick * dt });
    if (position.x < -0.7 || position.x > WIDTH + 0.7 || position.y < -1 || position.y > 19)
      endFlight(world, shot, '화면 이탈');
    else if (shot.tick >= MAX_FLIGHT_TICKS) endFlight(world, shot, '비행 시간 종료');
    else if (
      position.y <= P.radius + 0.09 &&
      Math.hypot(shot.velocity.vx, shot.velocity.vy) < GROUND_STOP_SPEED
    ) {
      endFlight(world, shot, '착지 후 정지');
    }
  }

  // 우사기를 세계에서 빼고, 남은 구조물이 움직이는 '연쇄 대기' 단계로 넘어간다.
  function endFlight(world, shot, reason) {
    shot.end = reason;
    shot.endTick = shot.tick;
    Composite.remove(world.engine.world, shot.body);
    world.phase = 'settling';
  }

  // 한 발을 마무리한다: 기록을 남기고 승리(남은 발 보너스), 패배, 다음 발 대기 중 하나로 정한다.
  function finish(world, shot, outcome) {
    if (!shot.end) endFlight(world, shot, '꾸러미 회수 완료');
    world.previous = {
      shot: shot.shot,
      aim: shot.aim,
      dashTick: shot.dashTick,
      integration: shot.integration,
      wind: shot.wind,
      zone: shot.zone,
      end: shot.end,
      endTick: shot.endTick,
      outcome,
      recovered: shot.recovered,
      events: shot.events,
      path: shot.path,
      settleTicks: shot.wait,
    };
    world.replays.push(world.previous);
    world.active = null;
    if (world.parcels.every((item) => item.collected)) {
      world.score += (LIMIT - world.shots) * SAVED_SHOT_SCORE;
      world.phase = 'won';
    } else {
      world.phase = world.shots >= LIMIT ? 'lost' : 'ready';
    }
  }

  // 게임 루프가 매 틱 호출한다. 비행 중이면 flightStep, 비행이 끝났으면 엔진만 돌려 연쇄 반응을 이어 간다.
  function step(world) {
    const shot = world.active;
    if (!shot) return;
    shot.tick++;
    if (shot.end) {
      Engine.update(world.engine, world.integration.dt * 1000);
      shot.wait++;
    } else flightStep(world, shot);

    for (const retired of world.pending) {
      Composite.remove(world.engine.world, retired.body);
      if (retired.joint) Composite.remove(world.engine.world, retired.joint);
    }
    world.pending.clear();

    if (shot.allCollectedAt === null && world.parcels.every((item) => item.collected)) {
      shot.allCollectedAt = shot.tick;
      if (!shot.end) endFlight(world, shot, '꾸러미 회수 완료');
    }
    // 비행이 끝난 뒤: 움직이는 물체가 없는 상태가 26틱 이어지거나 대기 한도에 닿으면 발을 마무리한다.
    if (shot.end) {
      const moving = world.objects.some(
        (object) =>
          !object.broken &&
          !object.body.isStatic &&
          (speed(object.body) > MIN_SETTLE_SPEED ||
            Math.abs(Body.getAngularVelocity(object.body)) > 0.012),
      );
      shot.calm = moving ? 0 : shot.calm + 1;
      const winReactionDone =
        shot.allCollectedAt !== null && shot.tick - shot.allCollectedAt >= WIN_REACTION_TICKS;
      if (shot.calm >= SETTLE_TICKS || shot.wait >= MAX_SETTLE_TICKS || winReactionDone) {
        finish(world, shot, shot.wait >= MAX_SETTLE_TICKS ? '연쇄 대기 한도' : '연쇄 반응 정리');
      }
    }
  }

  // 화면 없이 입력 목록(각도·속도·돌진 틱)을 그대로 재생한다. 검증·시범·돌진 분석에 쓴다.
  // 고정 틱으로 계산하므로 같은 입력이면 항상 같은 결과가 나온다.
  function simulate(stage, actions, integration = P.settings()) {
    const world = create(stage, integration);
    for (const action of actions) {
      if (!launch(world, action)) break;
      while (world.active) {
        if (world.active.tick === action.dashTick) dash(world);
        step(world);
      }
    }
    return world;
  }

  // 결과 비교용 요약: 점수, 회수한 꾸러미, 각 물체의 최종 위치·각도(소수 5자리 반올림).
  function summary(world) {
    return {
      stage: world.stage.id,
      phase: world.phase,
      shots: world.shots,
      score: world.score,
      breaks: world.breaks,
      recovered: world.parcels.filter((item) => item.collected).map((item) => item.id),
      objects: world.objects.map(({ id, body, hp, broken }) => ({
        id,
        broken: Boolean(broken),
        hp: Number.isFinite(hp) ? round(hp) : null,
        x: round(xOf(body)),
        y: round(yOf(body)),
        angle: round(body.angle),
      })),
      replays: world.replays.map(
        ({ aim, dashTick, integration, end, endTick, outcome, settleTicks, events }) => ({
          aim,
          dashTick,
          integration,
          end,
          endTick,
          outcome,
          settleTicks,
          events,
        }),
      ),
    };
  }

  // 조준 중 보여주는 예상선: 실제 비행과 같은 적분을 최대 57틱 돌리고 4틱마다 점을 찍는다.
  function guide(world, input) {
    const point = { ...world.stage.start, ...P.input(input.angle, input.speed) };
    const path = [{ x: point.x, y: point.y }];
    const solids = world.objects.filter((object) => !object.broken).map((object) => object.body);
    const ghost = Bodies.circle(0, 0, X(P.radius), {}, 24);
    const { dt, method } = world.integration;
    // 짧은 예상선은 같은 적분으로 표시하고 접촉 이후의 연쇄 반응은 그리지 않는다.
    for (let i = 1; i <= 57; i++) {
      const [wx, wy] = P.windAt(world.stage, point);
      P.integrate(point, dt, wx, wy, P.drag, P.mass, method);
      Body.setPosition(ghost, { x: X(point.x), y: Y(point.y) }, false);
      if (i % 4 === 0) path.push({ x: point.x, y: point.y });
      if (point.y <= P.radius || Matter.Query.collides(ghost, solids).length) break;
    }
    return path;
  }

  return {
    create,
    launch,
    dash,
    step,
    simulate,
    summary,
    guide,
    canDash,
    X,
    Y,
    xOf,
    yOf,
    SCALE,
    MAX_SPEED,
    LIMIT,
    WIDTH,
    DASH_ARM_TICKS,
    materials,
  };
})(
  typeof module === 'undefined' ? Physics : require('./physics.js'),
  typeof module === 'undefined' ? Matter : require('../vendor/matter.min.js'),
);
if (typeof module !== 'undefined') module.exports = ChaosWorld;

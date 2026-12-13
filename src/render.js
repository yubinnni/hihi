// [과제 목적] 강체의 실제 위치·회전과 조작에 사용하는 카메라 좌표를 그린다.
const Painter = (() => {
  const W = 1100; // 캔버스 너비 [px]
  const H = 398; // 캔버스 높이 [px]
  const floor = 350; // 땅(y = 0 m)이 그려지는 화면 높이 [px]
  const maxPull = 94; // 새총을 최대로 당길 수 있는 화면 거리 [px] (이때 최대 속도)
  const minimumSpan = 22; // 카메라가 처음에 최소한 보여줄 가로 길이 [m]
  const rightMargin = 3.4; // 가장 먼 물체 오른쪽에 남길 여백 [m]
  const image = (url) => Object.assign(new Image(), { src: url });
  const landscape = image('assets/meadow.webp');
  const rabbit = image('assets/usagi.png');
  const shop = image('assets/references/chiikawa-shop.png');
  const ready = (asset) => asset.complete && asset.naturalWidth > 0;
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

  // 카메라 변환. 게임 좌표[m] ↔ 화면 좌표[px]를 서로 바꾸는 함수를 묶어 돌려준다.
  //   X, Y: 게임 → 화면 (화면 y는 아래로 커지므로 floor에서 뺀다)
  //   scene: 화면 → 게임 (X, Y의 역함수). 마우스로 조준할 때 쓴다.
  function project(restCenter, baseScale, center, zoom) {
    const factor = baseScale * zoom;
    return {
      restCenter,
      baseScale,
      center,
      zoom,
      factor,
      X: (x) => W / 2 + (x - center) * factor,
      Y: (y) => floor - y * factor,
      scene: (x, y) => ({ x: center + (x - W / 2) / factor, y: (floor - y) / factor }),
    };
  }

  // 단계 시작 카메라: 가장 먼 꾸러미·블록까지 한 화면에 들어오도록 배율을 정한다.
  function camera(stage) {
    const farthest = Math.max(
      ...stage.parcels.map((item) => item.x),
      ...stage.blocks.map((object) => object.x),
    );
    const span = Math.max(minimumSpan, farthest + rightMargin);
    const center = span / 2 - 0.35;
    return project(center, W / span, center, 1);
  }

  // 비행 중 카메라: 우사기가 높이 오를수록 축소하고(최소 0.47배), 화면 밖으로 나가지 않게 따라간다.
  // 조준 중(held)에는 마우스 좌표가 흔들리지 않도록 카메라를 고정한다.
  function updateCamera(view, body, held, elapsed) {
    if (held) return view;
    const height = body ? ChaosWorld.yOf(body) : 0;
    const target = clamp((floor - 47) / (view.baseScale * Math.max(1, height + 1.25)), 0.47, 1);
    // 지수 평활: 목표값까지 남은 차이를 매 프레임 일정 비율만큼 줄인다(시간상수 125 ms).
    // 경과 시간으로 비율을 정하므로 모니터 주사율이 달라도 카메라 움직임 속도가 같다.
    const blend = 1 - Math.exp(-elapsed / 125);
    const zoom = view.zoom + (target - view.zoom) * blend;
    const halfVisible = W / (2 * view.baseScale * zoom) - 1.3;
    const x = body ? ChaosWorld.xOf(body) : view.restCenter;
    const focus = clamp(view.restCenter, x - halfVisible, x + halfVisible);
    const center = view.center + (focus - view.center) * blend;
    return project(view.restCenter, view.baseScale, center, zoom);
  }

  // 아래 rounded, line, circle, caption은 반복되는 캔버스 그리기를 줄이기 위한 도우미 함수다.
  function rounded(ctx, x, y, w, h, radius, fill, stroke, width = 2) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.lineWidth = width;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  }

  function line(ctx, points, color, width = 2, dash = []) {
    if (points.length < 2) return;
    ctx.save();
    ctx.beginPath();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(dash);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    ctx.restore();
  }

  function circle(ctx, x, y, radius, fill, stroke, width = 2) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.stroke();
    }
  }

  function caption(ctx, text, x, y, size, fill = '#383e3b', align = 'center') {
    ctx.textAlign = align;
    ctx.font = '700 ' + size + 'px "Malgun Gothic","Noto Sans CJK KR",sans-serif';
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
  }

  // 하늘 그라데이션과 들판 배경을 그린다. 확대 정도에 따라 배경을 조금 밀어 원근감을 준다.
  function background(ctx, view) {
    const sky = ctx.createLinearGradient(0, 0, 0, floor);
    sky.addColorStop(0, '#a9d9e0');
    sky.addColorStop(1, '#e9efca');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    if (ready(landscape)) {
      const drift = (1 - view.zoom) * 22;
      ctx.drawImage(landscape, -20 - drift, 5, W + 45, floor + 43);
    }
    if (ready(shop)) {
      ctx.save();
      ctx.globalAlpha = 0.19;
      ctx.beginPath();
      ctx.ellipse(1001, floor - 53, 91, 60, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(shop, 916, floor - 155, 171, 214);
      ctx.restore();
    }
  }

  // 땅과 풀, 돌진 안내 표시(⚡), 국소 바람길 영역과 풍속을 그린다.
  function field(ctx, view, stage) {
    ctx.fillStyle = '#829b61';
    ctx.fillRect(0, floor, W, 3);
    const grass = ctx.createLinearGradient(0, floor, 0, H);
    grass.addColorStop(0, '#b1c77b');
    grass.addColorStop(1, '#c4cf8e');
    ctx.fillStyle = grass;
    ctx.fillRect(0, floor + 3, W, H - floor);
    for (let i = 0; i < 32; i++) {
      const x = (i * 97 + 13) % W;
      const y = floor + 13 + (i % 5) * 7;
      line(
        ctx,
        [
          [x - 3, y - 5],
          [x, y],
          [x + 4, y - 8],
        ],
        '#82a267',
        1.4,
      );
      if (i % 5 === 0) circle(ctx, x + 4, y - 8, 2.5, '#ffe9ba');
    }
    if (stage.dashGuide) {
      const x = view.X(stage.dashGuide);
      rounded(ctx, x - 13, floor + 12, 26, 23, 5, '#f9dfa0', '#a78e5e', 1.5);
      caption(ctx, '⚡', x, floor + 29, 14, '#7e5435');
    }
    if (!stage.zone) return;
    const { x, y, w, h, wx } = stage.zone;
    const start = view.X(x),
      end = view.X(x + w);
    const top = Math.max(0, view.Y(y + h)),
      bottom = view.Y(y);
    ctx.fillStyle = '#dffdf185';
    ctx.fillRect(start, top, end - start, bottom - top);
    line(
      ctx,
      [
        [start, bottom],
        [end, bottom],
      ],
      '#518a85',
      1.6,
      [8, 8],
    );
    caption(
      ctx,
      '↗ 바람길 ' + wx + ' m/s',
      start + 12,
      Math.max(26, bottom - 9),
      15,
      '#315a57',
      'left',
    );
  }

  // 물체 아래 그림자. 높이 있을수록 옅어진다.
  function shadow(ctx, view, x, y, width) {
    ctx.fillStyle = 'rgba(49, 65, 36, ' + clamp(0.22 - y * 0.026, 0.045, 0.21) + ')';
    ctx.beginPath();
    ctx.ellipse(view.X(x), floor + 1, Math.max(3, width / 2), 4.3, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 강체 하나를 실제 위치·회전각 그대로 그린다. 돌 공은 원, 나무·돌 블록은 사각형이다.
  // 힌지가 있으면 받침 기둥과 회전축을 함께 그리고, 나무 hp가 80% 아래로 떨어지면 금을 그린다.
  function drawBody(ctx, view, object) {
    if (object.broken) return;
    const { body, material, radius, pin } = object;
    const x = view.X(ChaosWorld.xOf(body));
    const y = view.Y(ChaosWorld.yOf(body));
    const width = (radius ? radius * 2 : object.w) * view.factor;
    const height = (radius ? radius * 2 : object.h) * view.factor;
    if (!body.isStatic) shadow(ctx, view, ChaosWorld.xOf(body), ChaosWorld.yOf(body), width);
    if (pin) {
      line(
        ctx,
        [
          [view.X(pin.x), floor],
          [view.X(pin.x), view.Y(pin.y)],
        ],
        '#938a71',
        7,
      );
      line(
        ctx,
        [
          [view.X(pin.x), floor],
          [view.X(pin.x), view.Y(pin.y)],
        ],
        '#ceb997',
        4,
      );
    }
    // 물체 중심으로 원점을 옮기고 회전시킨 뒤, 원점 기준으로 모양을 그린다.
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(body.angle);
    if (radius) {
      circle(ctx, 0, 0, width / 2, '#b8bdb5', '#586b70', 2.2);
      line(
        ctx,
        [
          [-width * 0.28, -width * 0.19],
          [width * 0.07, -width * 0.3],
          [width * 0.27, -width * 0.16],
        ],
        '#e7e7d4',
        2.6,
      );
      line(
        ctx,
        [
          [-width * 0.15, width * 0.29],
          [width * 0.1, width * 0.35],
          [width * 0.31, width * 0.15],
        ],
        '#839398',
        2,
      );
    } else {
      const wood = material === 'wood';
      const palette = wood ? ['#dcb17d', '#725443', '#eecb9b'] : ['#9eb0ac', '#566c6c', '#c4d1c6'];
      rounded(
        ctx,
        -width / 2,
        -height / 2,
        width,
        height,
        Math.min(5, height / 4),
        palette[0],
        palette[1],
        2.4,
      );
      line(
        ctx,
        [
          [-width * 0.42, -height * 0.28],
          [width * 0.4, -height * 0.28],
        ],
        palette[2],
        2.7,
      );
      if (wood && width < height * 1.8) {
        line(
          ctx,
          [
            [-width * 0.37, -height * 0.38],
            [width * 0.36, height * 0.38],
          ],
          '#a3805c',
          3.5,
        );
        line(
          ctx,
          [
            [width * 0.37, -height * 0.38],
            [-width * 0.36, height * 0.38],
          ],
          '#e9c99c',
          2.2,
        );
      }
      if (Number.isFinite(object.hp) && object.hp < object.fullHp * 0.8) {
        line(
          ctx,
          [
            [-width * 0.08, -height * 0.5],
            [-width * 0.17, -height * 0.13],
            [width * 0.03, 0],
            [-width * 0.02, height * 0.2],
            [width * 0.15, height * 0.4],
          ],
          '#775746',
          2.2,
        );
      }
    }
    ctx.restore();
    if (pin) circle(ctx, view.X(pin.x), view.Y(pin.y), 4.4, '#eddfb7', '#806b55', 1.5);
  }

  // 꾸러미 상자. 회수한 꾸러미는 ✓ 표시로 바꾼다. unit은 확대 배율에 맞춘 크기 단위다.
  function drawParcel(ctx, view, item) {
    const unit = view.factor / 35;
    const x = view.X(item.x),
      y = view.Y(item.y);
    if (item.collected) {
      circle(ctx, x, y, 11 * unit, '#e3f0cb78', '#7c9f69', 1.2);
      caption(ctx, '✓', x, y + 4 * unit, 13 * unit, '#557b54');
      return;
    }
    shadow(ctx, view, item.x, item.y, unit * 30);
    rounded(
      ctx,
      x - 15 * unit,
      y - 14 * unit,
      30 * unit,
      28 * unit,
      5 * unit,
      '#ffe5a7',
      '#82634e',
      2,
    );
    rounded(
      ctx,
      x - 15 * unit,
      y - 14 * unit,
      30 * unit,
      10 * unit,
      4 * unit,
      '#f2b390',
      '#9b6b59',
      1.6,
    );
    line(
      ctx,
      [
        [x - 6 * unit, y - 13 * unit],
        [x, y - 7 * unit],
        [x + 6 * unit, y - 13 * unit],
      ],
      '#af625e',
      2,
    );
    caption(ctx, item.id, x, y + 9 * unit, 10 * unit, '#724c41');
  }

  // 우사기 스프라이트. 원본 그림의 가로세로 비율을 유지하고, 그림이 아직 안 불러와졌으면 원으로 대신한다.
  // compression은 새총을 세게 당길수록 그림을 살짝 눌러 보이게 하는 값이다.
  function drawRabbit(ctx, view, x, y, rotation, compression = 0) {
    const px = view.X(x),
      py = view.Y(y),
      unit = view.factor / 35;
    const h = 66 * unit * (1 - compression);
    const width = ready(rabbit) ? (h * rabbit.naturalWidth) / rabbit.naturalHeight : h * 0.64;
    shadow(ctx, view, x, y, width);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rotation);
    if (ready(rabbit)) ctx.drawImage(rabbit, -width / 2, -h + 12 * unit, width, h);
    else circle(ctx, 0, 0, 12 * unit, '#fff0b2', '#6a543f');
    ctx.restore();
  }

  // 새총 틀과 고무줄. 당긴 위치(input.pull)에 우사기를 그리고, 발사 직후에는 spring만큼 흔들린다.
  function sling(ctx, world, view, input, spring) {
    const { x, y } = world.stage.start;
    const px = view.X(x),
      py = view.Y(y) + spring;
    const p = input?.pull ?? { x, y };
    const hx = view.X(p.x),
      hy = view.Y(p.y);
    const ratio = view.factor / 35;
    const left = [px - 17 * ratio, py - 1 * ratio],
      right = [px + 16 * ratio, py - 7 * ratio];
    const frame = [[px, view.Y(0)], [px, py + 19 * ratio], left];
    const fork = [[px, py + 19 * ratio], right];
    line(ctx, frame, '#705241', 11 * ratio);
    line(ctx, frame, '#c28d65', 7 * ratio);
    line(ctx, fork, '#705241', 11 * ratio);
    line(ctx, fork, '#c28d65', 7 * ratio);
    line(ctx, [left, [hx, hy]], '#805650', 5 * ratio);
    if (world.phase === 'ready')
      drawRabbit(
        ctx,
        view,
        p.x,
        p.y,
        input?.angle ? -0.09 : 0,
        ((input?.speed ?? 0) / ChaosWorld.MAX_SPEED) * 0.15,
      );
    line(ctx, [[hx, hy], right], '#9e665a', 4 * ratio);
  }

  // 궤적(점 목록)을 화면 좌표로 바꿔 점선으로 그린다. 지난 발 궤적과 예상선에 쓴다.
  function trace(ctx, view, path, color, pattern) {
    line(
      ctx,
      path.map(({ x, y }) => [view.X(x), view.Y(y)]),
      color,
      2.5,
      pattern,
    );
  }

  function colorsFor(effect) {
    return effect.type === 'collect'
      ? ['#f5bf62', '#fff3bb']
      : effect.material === 'wood'
        ? ['#ae7750', '#eac093']
        : ['#839998', '#c2cfbc'];
  }

  // 사건 효과. 돌진은 속도선, 파괴·회수는 파편이 퍼지며 떨어지고 0.66초 동안 흐려진다.
  function particles(ctx, view, effects, now) {
    effects.forEach((effect) => {
      const age = (now - effect.at) / 1000;
      const x = view.X(effect.x),
        y = view.Y(effect.y);
      if (effect.type === 'dash') {
        for (let i = 0; i < 4; i++) {
          const distance = (14 + i * 10) * view.zoom;
          const dx = Math.cos(effect.angle) * distance,
            dy = -Math.sin(effect.angle) * distance;
          line(
            ctx,
            [
              [x - dx, y - dy + i * 4],
              [x - dx - 16 * view.zoom, y - dy + i * 4],
            ],
            '#fff3c8',
            3,
          );
        }
        return;
      }
      ctx.save();
      ctx.globalAlpha = clamp(1 - age / 0.66, 0, 1);
      const colors = colorsFor(effect);
      if (effect.type === 'collect')
        caption(
          ctx,
          effect.chain > 1 ? '연쇄 ×' + effect.chain : '+100',
          x,
          y - 22 - age * 40,
          18,
          '#9c592e',
        );
      // 파편 7개를 약 137°(2.39 rad)씩 돌려 고르게 퍼뜨리고, 125·t² 항으로 포물선처럼 떨어지게 한다.
      for (let i = 0; i < 7; i++) {
        const angle = i * 2.39,
          length = age * (35 + i * 11);
        ctx.save();
        ctx.translate(x + Math.cos(angle) * length, y + Math.sin(angle) * length + 125 * age * age);
        ctx.rotate(i + age * 5);
        rounded(ctx, -3, -2, 6, 4, 1, colors[i % 2]);
        ctx.restore();
      }
      ctx.restore();
    });
  }

  // 한 프레임 그리기. 순서: 배경 → 땅 → 궤적·예상선 → 구조물 → 꾸러미 → 새총 → 우사기 → 효과.
  // 강한 충돌 직후 140 ms 동안은 전체 화면을 사인파로 조금 흔든다.
  function draw(ctx, world, visuals, now) {
    const { view, input, trail, effects, released, shake, guide } = visuals;
    background(ctx, view);
    const shaking = Math.max(0, shake - now) / 140;
    ctx.save();
    ctx.translate(Math.sin(now * 0.15) * 3 * shaking, Math.cos(now * 0.09) * 2 * shaking);
    field(ctx, view, world.stage);
    if (trail && visuals.previous) trace(ctx, view, visuals.previous.path, '#425b83a8', [6, 8]);
    if (guide.length) trace(ctx, view, guide, '#3c715c', [2, 8]);
    for (const object of world.objects) drawBody(ctx, view, object);
    for (const item of world.parcels) drawParcel(ctx, view, item);
    const spring = Math.max(0, 1 - (now - released) / 260) * Math.sin((now - released) / 26) * 5;
    sling(ctx, world, view, input, spring);
    const active = world.active;
    if (active && !active.end) {
      const path = active.path;
      const body = active.body;
      // 돌진 직후 20틱 동안은 지나온 자리에 반투명 잔상을 그린다.
      if (active.dashTick !== null && active.tick - active.dashTick < 20) {
        for (let i = 5; i < 16; i += 4) {
          const point = path.at(-i);
          if (!point) continue;
          ctx.save();
          ctx.globalAlpha = 0.16;
          drawRabbit(ctx, view, point.x, point.y, body.angle);
          ctx.restore();
        }
      }
      drawRabbit(
        ctx,
        view,
        ChaosWorld.xOf(body),
        ChaosWorld.yOf(body),
        clamp(Math.atan2(-active.velocity.vy, active.velocity.vx), -0.65, 0.65),
      );
    }
    particles(ctx, view, effects, now);
    ctx.restore();
  }

  return { W, H, maxPull, camera, updateCamera, draw };
})();

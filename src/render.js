// [과제 목적] 물리 좌표를 화면에 옮겨 조준, 지난 궤적과 배달을 표시한다.
const Painter = (() => {
  const W = 1080,
    H = 468,
    scale = 32,
    ground = 398,
    maxPull = 98;
  const courierHeight = 55;
  const X = (x) => x * scale,
    Y = (y) => ground - y * scale;
  function image(src) {
    const asset = new Image();
    asset.src = src;
    return asset;
  }
  const meadow = image('assets/meadow.webp');
  const courier = image('assets/usagi.png');
  const landmarks = [
    image('assets/references/chiikawa-meadow.png'),
    image('assets/references/chiikawa-shop.png'),
    image('assets/stamp-3.webp'),
  ];
  const loaded = (asset) => asset?.complete && asset.naturalWidth > 0;
  function line(c, points, color, width, dash = []) {
    if (!points.length) return;
    c.save();
    c.beginPath();
    c.moveTo(...points[0]);
    for (const p of points.slice(1)) c.lineTo(...p);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.setLineDash(dash);
    c.stroke();
    c.restore();
  }
  function box(c, x, y, w, h, r, fill, stroke) {
    if (w <= 0 || h <= 0) return;
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fillStyle = fill;
    c.fill();
    if (stroke) {
      c.lineWidth = 2.5;
      c.strokeStyle = stroke;
      c.stroke();
    }
  }
  function text(c, s, x, y, size, color, align = 'left') {
    c.fillStyle = color;
    c.font = '700 ' + size + 'px "Malgun Gothic","Noto Sans CJK KR",sans-serif';
    c.textAlign = align;
    c.fillText(s, x, y);
  }
  function flag(c, x, y, wind) {
    const length = wind === 0 ? 13 : 28,
      side = wind < 0 ? -1 : 1;
    line(
      c,
      [
        [x, y],
        [x, y - 47],
      ],
      '#856950',
      4,
    );
    const point = x + side * length;
    c.beginPath();
    c.moveTo(x, y - 46);
    c.quadraticCurveTo(point - 8 * side, y - 50, point, y - 40);
    c.lineTo(point - 4 * side, y - (wind === 0 ? 28 : 34));
    c.lineTo(x, y - 34);
    c.closePath();
    c.fillStyle = '#df8472';
    c.fill();
  }
  function drawBlock(c, b) {
    const x = X(b.x),
      y = Y(b.y + b.h),
      w = X(b.w),
      h = X(b.h);
    if (b.material === 'wood') {
      box(c, x, y, w, h, 3, '#deb37b', '#735742');
      for (let i = 1; i <= 2; i++)
        line(
          c,
          [
            [x + (w * i) / 3, y + 2],
            [x + (w * i) / 3, y + h - 2],
          ],
          '#b68a58',
          2,
        );
      for (const diagonal of [
        [
          [x + 6, y + 6],
          [x + w - 6, y + h - 6],
        ],
        [
          [x + w - 6, y + 6],
          [x + 6, y + h - 6],
        ],
      ]) {
        line(c, diagonal, '#896947', 7);
        line(c, diagonal, '#f4ce98', 3);
      }
    } else {
      box(c, x, y, w, h, 5, '#9babac', '#516e71');
      line(
        c,
        [
          [x + 3, y + h * 0.46],
          [x + w - 3, y + h * 0.46],
        ],
        '#667d81',
        2,
      );
      line(
        c,
        [
          [x + w * 0.6, y],
          [x + w * 0.6, y + h * 0.46],
        ],
        '#667d81',
        2,
      );
      line(
        c,
        [
          [x + w * 0.29, y + h * 0.46],
          [x + w * 0.29, y + h],
        ],
        '#667d81',
        2,
      );
    }
  }
  function mailbox(c, b, delivered, age) {
    const x = X(b.x),
      y = Y(b.y + b.h),
      w = X(b.w),
      h = X(b.h),
      mid = x + w / 2;
    box(c, mid - 5, y + h, 10, X(b.y), 2, '#927256', '#6f5746');
    box(c, x - 3, y - 1, w + 6, h + 3, [15, 15, 6, 6], '#db8175', '#825346');
    box(c, x + 6, y + 9, w - 12, 7, 3, '#754b45');
    if (!delivered) {
      text(c, '✉', mid, y + h - 5, 20, '#fff9d9', 'center');
      return;
    }
    box(c, x + 4, y + h * 0.39, w - 8, h * 0.54, 4, '#805648');
    line(
      c,
      [
        [x + 3, y + h - 2],
        [x + w - 4, y + h + 6],
      ],
      '#eda88f',
      6,
    );
    const u = Math.min(1, age / 700),
      ex = mid - 70 * (1 - u),
      ey = y + 13 - 53 * Math.sin(u * Math.PI);
    if (u < 0.97) {
      box(c, ex - 13, ey - 8, 26, 16, 2, '#fff7dd', '#936d5b');
      line(
        c,
        [
          [ex - 11, ey - 6],
          [ex, ey + 1],
          [ex + 11, ey - 6],
        ],
        '#a87b66',
        2,
      );
    }
    for (let i = 0; i < 6; i++)
      text(
        c,
        '✦',
        mid + Math.cos(i * 1.1) * 45,
        y + Math.sin(i * 1.1) * 28 - 15,
        15,
        '#b77e25',
        'center',
      );
  }
  const path = (c, points, color, width, dash) =>
    line(
      c,
      points.map((p) => [X(p.x), Y(p.y)]),
      color,
      width,
      dash,
    );
  function draw(c, s, now) {
    c.save();
    c.fillStyle = '#d4ece5';
    c.fillRect(0, 0, W, H);
    if (loaded(meadow)) c.drawImage(meadow, 0, 0, W, H);
    const marker = landmarks[s.stage.id - 1];
    if (loaded(marker)) {
      c.save();
      c.globalAlpha = 0.85;
      c.beginPath();
      c.ellipse(899, 346, 80, 49, 0, 0, 2 * Math.PI);
      c.clip();
      const drawWidth = 155,
        drawHeight = (drawWidth * marker.naturalHeight) / marker.naturalWidth;
      c.drawImage(marker, 821, 346 - drawHeight / 2, drawWidth, drawHeight);
      c.restore();
    }
    if (s.shake > now) c.translate(Math.sin(now * 0.1) * 2, 0);
    const zone = s.stage.zone;
    if (zone) {
      const bottom = Y(zone.y);
      c.fillStyle = '#e8fff538';
      c.fillRect(X(zone.x), 0, X(zone.w), bottom);
      line(
        c,
        [
          [X(zone.x), bottom],
          [X(zone.x + zone.w), bottom],
        ],
        '#679b98',
        2,
        [9, 7],
      );
      flag(c, X(zone.x), bottom, zone.wx);
      flag(c, X(zone.x + zone.w), bottom, zone.wx);
      text(c, '상공 바람길   ↗   ' + zone.wx + ' m/s', X(zone.x) + 26, bottom - 11, 15, '#426c64');
    }
    box(c, 0, ground, W, 5, 1, '#82a476');
    for (const b of s.stage.blocks) if (!s.removed.includes(b.id)) drawBlock(c, b);
    const delivered = s.phase === 'delivered';
    mailbox(c, s.stage.target, delivered, now - s.endAt);
    flag(c, X(s.stage.target.x + s.stage.target.w) + 22, ground, s.stage.wind);
    const current = s.activeShot || s.finishedShot;
    if (s.trail && s.lastShot && !s.demo && s.lastShot !== current)
      path(c, s.lastShot.path, '#49688bb0', 3, [7, 7]);
    if (current) path(c, current.path, '#fffcf1ee', 3);
    const ax = X(Physics.start.x),
      ay = Y(Physics.start.y);
    const moving = s.phase === 'flying' || delivered || s.phase === 'spent';
    let px = ax,
      py = ay;
    if (moving && current) {
      px = X(current.flight.x);
      py = Y(current.flight.y);
    } else if (s.aim) {
      const velocity = Physics.input(s.aim.angle, s.aim.speed);
      px -= (velocity.vx / Physics.maxSpeed) * maxPull;
      py += (velocity.vy / Physics.maxSpeed) * maxPull;
    }
    for (const stick of [
      [
        [ax, ground],
        [ax - 2, ay + 23],
        [ax - 20, ay - 3],
      ],
      [
        [ax - 2, ay + 23],
        [ax + 18, ay - 6],
      ],
    ]) {
      line(c, stick, '#6d5442', 12);
      line(c, stick, '#be9067', 7);
    }
    const pouch = moving ? [ax, ay + 3] : [px, py];
    line(c, [[ax - 20, ay - 3], pouch], '#875c59', 5);
    if (s.aim && !moving) {
      const preview = Physics.launch(
          Physics.input(s.aim.angle, s.aim.speed),
          s.removed,
          s.integration,
        ),
        trace = [];
      for (let i = 0; i < 66 && preview.status === 'flying'; i++) {
        Physics.step(s.stage, preview);
        if (i % 5 === 0) trace.push({ x: preview.x, y: preview.y });
      }
      path(c, trace, '#506d62', 3, [2, 7]);
    }
    if (!delivered || now - s.endAt < 480) {
      c.save();
      c.translate(px, py);
      if (s.phase === 'flying')
        c.rotate(Math.max(-0.28, Math.min(0.28, -current.flight.vy * 0.026)));
      if (loaded(courier)) {
        const width = (courierHeight * courier.naturalWidth) / courier.naturalHeight;
        // 긴 귀는 히트 영역에서 제외하고 발을 물리 반지름의 아래쪽에 맞춘다.
        c.drawImage(courier, -width / 2, -courierHeight + X(Physics.radius), width, courierHeight);
      } else {
        box(c, -16, -19, 32, 38, 14, '#fffbed', '#526565');
        text(c, '✉', 0, 7, 15, '#5c7490', 'center');
      }
      c.restore();
    }
    line(c, [pouch, [ax + 18, ay - 6]], '#795452', 4);
    for (const b of s.bits) {
      const age = (now - b.time) / 1000;
      if (age >= 0.65) continue;
      c.save();
      c.globalAlpha = 1 - age / 0.65;
      c.translate(X(b.x) + b.dx * age, Y(b.y) + b.dy * age + 170 * age * age);
      c.rotate(b.dx * age * 0.07);
      box(c, -3, -2, 7, 4, 1, '#bb8553');
      c.restore();
    }

    c.restore();
  }
  return { draw, X, Y, W, H, maxPull };
})();

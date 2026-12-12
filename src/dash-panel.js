// [과제 목적] 실패한 발사의 돌진 시점 스윕을 화면에 표시하고 재도전을 연결한다.
const DashPanel = (() => {
  const { firstTick, lastTick } = DashTiming;
  const count = lastTick - firstTick + 1;
  const labels = {
    delivered: '배달 성공',
    broken: '대문 파괴 · 배달 실패',
    standing: '대문 유지 · 배달 실패',
  };
  const $ = (id) => document.getElementById(id);

  function draw(shot, rows, ranges) {
    const segment = ({ start, end, outcome }) => {
      const item = document.createElement('span');
      item.dataset.outcome = outcome;
      item.style.flexGrow = end - start + 1;
      return item;
    };
    const bar = $('dashTimingBar');
    bar.replaceChildren(...ranges.map(segment));
    const tick = shot.dashTick;
    if (tick !== null && tick >= firstTick && tick <= lastTick) {
      const marker = document.createElement('span');
      marker.className = 'dash-timing-marker';
      marker.style.left = ((tick - firstTick + 0.5) / count) * 100 + '%';
      bar.append(marker);
    }

    $('dashTimingRanges').replaceChildren(
      ...Object.entries(labels).map(([outcome, label]) => {
        const item = document.createElement('li');
        item.dataset.outcome = outcome;
        const intervals = ranges
          .filter((range) => range.outcome === outcome)
          .map(({ start, end }) => (start === end ? start : start + '–' + end) + '틱');
        item.textContent = label + ' · ' + (intervals.join(', ') || '해당 구간 없음');
        return item;
      }),
    );
    const wins = rows.filter((row) => row.outcome === 'delivered').length;
    const myDash =
      tick === null
        ? '돌진하지 않았어요'
        : tick + '틱 (' + (tick * shot.integration.dt).toFixed(3) + '초)';
    $('dashTimingStatus').textContent =
      '내 돌진 · ' + myDash + ' / 성공 ' + wins + ' / ' + count + '개 시점' +
      (wins ? '' : ' · 각도나 속도를 바꿔 보세요.');
    $('dashTimingRetry').hidden = wins === 0;
    $('dashTimingResult').hidden = false;
  }

  function bind(eligibleWorld, retry) {
    const button = $('dashTimingToggle');
    const panel = $('dashTiming');
    let request = 0;
    let report = null;
    for (const tick of [firstTick, lastTick]) {
      const end = document.createElement('span');
      end.textContent = tick + '틱';
      $('dashTimingAxis').append(end);
    }

    function close() {
      request++;
      panel.hidden = true;
      button.setAttribute('aria-expanded', 'false');
    }

    function refresh() {
      button.hidden = !eligibleWorld();
      if (button.hidden && !panel.hidden) close();
    }

    button.onclick = () => {
      const world = eligibleWorld();
      if (!world) return;
      if (!panel.hidden) {
        close();
        return;
      }
      const shot = world.previous;
      const { wind } = world.stage;
      panel.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      $('dashTimingInput').textContent =
        FlightRecord.aimLabel(shot.aim) +
        ' · 바람 ' + wind + ' m/s · ' +
        Physics.methods[shot.integration.method] +
        ' · ' + Math.round(1 / shot.integration.dt) + ' Hz';
      if (report?.shot === shot) {
        draw(shot, report.rows, report.ranges);
        return;
      }
      $('dashTimingResult').hidden = true;
      $('dashTimingStatus').textContent = count + '개 돌진 시점을 계산 중이에요…';
      const iterator = DashTiming.sample(world.stage, shot);
      const rows = [];
      const id = ++request;

      function batch() {
        if (id !== request) return;
        // 한 번에 짧게 계산하고 입력 처리와 화면 갱신 순서를 돌려준다.
        const deadline = performance.now() + 6;
        do {
          const next = iterator.next();
          if (next.done) {
            report = { shot, rows, ranges: DashTiming.ranges(rows) };
            draw(shot, report.rows, report.ranges);
            return;
          }
          rows.push(next.value);
        } while (performance.now() < deadline);
        setTimeout(batch, 0);
      }
      setTimeout(batch, 0);
    };

    $('dashTimingRetry').onclick = () => {
      const world = eligibleWorld();
      if (world && report?.shot === world.previous) retry(world.stage, report);
    };
    return { close, refresh };
  }
  return { bind };
})();

// [과제 목적] 실패한 발사의 돌진 시점 스윕을 화면에 표시하고 재도전을 연결한다.
const DashPanel = (() => {
  const { firstTick, lastTick } = DashTiming;
  const count = lastTick - firstTick + 1; // 계산하는 돌진 시점 수 (12~90틱 → 79개)
  const labels = {
    delivered: '배달 성공',
    broken: '대문 파괴 · 배달 실패',
    standing: '대문 유지 · 배달 실패',
  };
  const $ = (id) => document.getElementById(id);

  // 분석 결과를 그린다: 결과별 색 막대(구간 길이에 비례), 내 돌진 위치 표시, 구간 목록과 요약 문장.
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
      // 막대의 칸 하나가 1틱이므로 +0.5를 해서 표시를 그 칸의 가운데에 둔다.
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

  // '돌진 타이밍 분석' 버튼과 패널을 연결한다. 3단계 첫 발이 실패했을 때만 버튼이 보인다(eligibleWorld).
  function bind(eligibleWorld, retry) {
    const button = $('dashTimingToggle');
    const panel = $('dashTiming');
    let request = 0; // 계산 요청 번호. 패널을 닫거나 다시 열면 늘어나서 이전 계산을 멈춘다.
    let report = null; // 같은 발을 다시 열면 재계산하지 않도록 결과를 보관한다.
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
        // 약 6 ms씩만 계산하고 setTimeout으로 나머지를 미뤄, 79번 재생하는 동안에도 화면이 멈추지 않는다.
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

    // '새 판에서 같은 조준으로 발사': 분석한 발과 같은 조건으로 새 판을 열어 직접 돌진해 보게 한다.
    $('dashTimingRetry').onclick = () => {
      const world = eligibleWorld();
      if (world && report?.shot === world.previous) retry(world.stage, report);
    };
    return { close, refresh };
  }
  return { bind };
})();

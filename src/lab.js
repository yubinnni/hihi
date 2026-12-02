// [과제 목적] 해석해·적분법·바람의 수치 결과를 표와 그래프로 검토한다.
(() => {
  const $ = (id) => document.getElementById(id);
  const colors = ['#ae473d', '#326c6c', '#425b9a', '#4b4c46'];
  const host = $('experiments');

  function save(name, bytes, type) {
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  function chart(parent, title, xlabel, ylabel, series) {
    const canvas = document.createElement('canvas');
    canvas.width = 630;
    canvas.height = 294;
    canvas.setAttribute('aria-label', title);
    parent.append(canvas);
    const ctx = canvas.getContext('2d');
    const points = series.flatMap((item) => item.points);
    const maxX = Math.max(...points.map(([x]) => x));
    const maxY = Math.max(...points.map(([, y]) => y)) * 1.05 || 1;
    const X = (x) => 78 + (x / maxX) * 528;
    const Y = (y) => 226 - (y / maxY) * 173;

    ctx.font = 'bold 18px sans-serif';
    ctx.fillStyle = '#43594c';
    ctx.fillText(title, 16, 23);
    ctx.font = '14px sans-serif';
    series.forEach((item, i) => {
      ctx.fillStyle = colors[i];
      ctx.fillRect(16 + i * 146, 37, 15, 3);
      ctx.fillText(item.label, 37 + i * 146, 43);
    });
    for (let i = 0; i <= 4; i++) {
      const y = (maxY * i) / 4;
      const x = (maxX * i) / 4;
      ctx.beginPath();
      ctx.moveTo(78, Y(y));
      ctx.lineTo(606, Y(y));
      ctx.strokeStyle = '#cdd7c7';
      ctx.stroke();
      ctx.fillStyle = '#526256';
      ctx.textAlign = 'right';
      ctx.fillText(y.toFixed(maxY < 1 ? 3 : 1), 69, Y(y) + 4);
      ctx.textAlign = 'center';
      ctx.fillText(x.toFixed(1), X(x), 250);
    }
    ctx.fillText(xlabel, 345, 276);
    ctx.save();
    ctx.translate(17, 143);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(ylabel, 0, 0);
    ctx.restore();
    series.forEach((item, i) => {
      ctx.beginPath();
      ctx.strokeStyle = colors[i];
      ctx.lineWidth = item.exact ? 2.1 : 2.6;
      ctx.setLineDash(item.exact ? [7, 4] : []);
      item.points.forEach(([x, y], j) => (j ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
      ctx.stroke();
    });
  }

  const row = (fields, tag) =>
    '<tr>' + fields.map((s) => '<' + tag + '>' + s + '</' + tag + '>').join('') + '</tr>';
  function card(title, headers, rows, data, file) {
    const panel = document.createElement('section');
    panel.className = 'labCard';
    panel.innerHTML =
      '<h3>' +
      title +
      '</h3><table><thead>' +
      row(headers, 'th') +
      '</thead><tbody>' +
      rows.map((r) => row(r, 'td')).join('') +
      '</tbody></table>';
    const button = document.createElement('button');
    button.textContent = 'CSV 저장';
    button.onclick = () => save(file, Experiments.csv(data), 'text/csv');
    panel.append(button);
    host.append(panel);
    return panel;
  }

  function present(baseline, comparison, wind) {
    const label = (method) => (method === 'euler' ? '오일러' : '중점법');
    const digits = (value) =>
      value > 0 && value < 0.0001 ? value.toExponential(2) : value.toFixed(5);
    const select = (rows, label, x, y) => ({ label, points: rows.map((r) => [r[x], r[y]]) });
    const table = (result) =>
      result.summary.map((s) => [
        label(s.method),
        s.hz + ' Hz',
        digits(s.maxError) + ' m',
        s.medianMs.toFixed(2) + ' ms',
      ]);
    const headers = ['방법', '주기', '최대 오차', '중앙값'];
    const a = card(
      'A · 무저항 이론해',
      headers,
      table(baseline),
      baseline.rows,
      'experiment_A.csv',
    );
    chart(
      a,
      '시간 간격별 위치 오차',
      '시간 (s)',
      '위치 오차 (m)',
      Conditions.rates.map((hz) =>
        select(
          baseline.rows.filter((r) => r.hz === hz),
          hz + ' Hz',
          't',
          'error',
        ),
      ),
    );

    const b = card(
      'B · 일정한 바람과 공기저항',
      headers,
      table(comparison),
      comparison.rows,
      'experiment_B.csv',
    );
    const at120 = comparison.rows.filter((r) => r.hz === 120);
    const series = (x, y) =>
      Object.keys(Physics.methods).map((method) =>
        select(
          at120.filter((r) => r.method === method),
          label(method),
          x,
          y,
        ),
      );
    chart(b, '해석해와 수치 궤적 (120 Hz)', '수평 위치 (m)', '높이 (m)', [
      ...series('x', 'y'),
      {
        ...select(
          at120.filter((r) => r.method === 'euler'),
          '해석해',
          'theory_x',
          'theory_y',
        ),
        exact: true,
      },
    ]);
    chart(b, '시간별 위치 오차 (120 Hz)', '시간 (s)', '위치 오차 (m)', series('t', 'error'));

    const w = card(
      '참고 · 수평풍과 착지 거리',
      ['바람', '비거리', '비행 시간'],
      wind.summary.map((s) => [s.wx + ' m/s', s.range.toFixed(2) + ' m', s.time.toFixed(3) + ' s']),
      wind.rows,
      'wind_distances.csv',
    );
    chart(
      w,
      '바람별 비행 궤적',
      '수평 위치 (m)',
      '높이 (m)',
      Conditions.wind.map((wx) =>
        select(
          wind.rows.filter((r) => r.wx === wx),
          wx + ' m/s',
          'x',
          'y',
        ),
      ),
    );
  }

  $('measure').onclick = async () => {
    const button = $('measure');
    button.disabled = true;
    host.replaceChildren();
    $('timingCsv').hidden = true;
    const all = [];
    try {
      for (const tag of ['A', 'B']) {
        const sample = { rows: [], summary: [] };
        let count = 0;
        for (const result of Experiments.compare(tag)) {
          sample.rows.push(...result.rows);
          sample.summary.push(result.summary);
          $('labStatus').textContent = '실험 ' + tag + ' · ' + ++count + '개 조건 측정';
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        all.push(sample);
      }
      present(...all, Experiments.runWind());
      const summary = all.flatMap((result) => result.summary);
      $('timingCsv').hidden = false;
      $('timingCsv').onclick = () =>
        save(
          'timing_samples.csv',
          Experiments.csv(Experiments.timings(summary, navigator.userAgent)),
          'text/csv',
        );
      $('labStatus').textContent = '측정 완료 · 조건별 600회 워밍업 후 2,500회 계산을 7번 반복';
    } finally {
      button.disabled = false;
    }
  };
  $('listen').onclick = () => {
    Sound.unlock();
    Sound.play('launch');
  };
  $('exportWav').onclick = () =>
    save('launch.wav', Sound.wave(Sound.samples('launch')), 'audio/wav');
})();

// [과제 목적] 포인터의 화면 좌표를 현재 강체 좌표로 변환하고 오작동을 차단한다.
const ChaosInput = (() => {
  const SPEED_STEP = 0.25; // 속도 조절 단위 [m/s]
  const LOWEST_SPEED = 1; // 이보다 약하게 당기면 발사하지 않는다 [m/s]
  const GRAB_DISTANCE = 1.35; // 새총에서 이 거리 안을 눌러야 잡을 수 있다 [m]

  // 입력값 정리: 각도는 정수(도), 속도는 0.25 단위로 반올림하고 0~최대 속도 사이로 제한한다.
  // 같은 조작이 항상 같은 입력값이 되므로 기록 재생과 비교가 정확해진다.
  function aim(angle, speed) {
    const value = Math.min(
      ChaosWorld.MAX_SPEED,
      Math.max(0, Math.round(speed / SPEED_STEP) * SPEED_STEP),
    );
    return { angle: Math.round(angle), speed: value };
  }

  // 마우스 화면 좌표 → 캔버스 내부 픽셀 → 게임 좌표[m]로 바꾼다.
  // 캔버스가 CSS로 늘어나거나 줄어도 맞도록 비율을 곱하고, 카메라 확대·이동은 view.scene이 거꾸로 계산한다.
  function scenePoint(event, canvas, view) {
    const bounds = canvas.getBoundingClientRect();
    return view.scene(
      ((event.clientX - bounds.left) * Painter.W) / bounds.width,
      ((event.clientY - bounds.top) * Painter.H) / bounds.height,
    );
  }

  // 새총 당기기: 당긴 반대 방향이 발사 각도, 당긴 거리(최대 당김 대비 비율)가 발사 속도가 된다.
  // 화면에 그리는 당김 위치는 최대 당김 거리를 넘지 않게 자른다.
  function pull(start, point) {
    const dx = start.x - point.x,
      dy = start.y - point.y;
    const pullLimit = Painter.maxPull / ChaosWorld.SCALE;
    const distance = Math.hypot(dx, dy);
    const input = aim(
      (Math.atan2(dy, dx) * 180) / Math.PI,
      (distance / pullLimit) * ChaosWorld.MAX_SPEED,
    );
    const ratio = distance ? Math.min(distance, pullLimit) / distance : 0;
    return { ...input, pull: { x: start.x - dx * ratio, y: start.y - dy * ratio } };
  }

  // 캔버스에 마우스·키보드 조작을 연결한다.
  //   마우스: 새총 근처를 눌러 당기고 놓으면 발사, 비행 중 클릭하면 돌진
  //   키보드: ↑↓ 각도 1°, ←→ 속도 0.25 m/s, Space 발사·돌진, Esc 조준 취소
  function bind(canvas, state, actions) {
    let held = null; // 지금 새총을 잡고 있는 포인터 정보 (없으면 null)
    function cancel() {
      if (held) {
        const { id } = held;
        held = null;
        if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
      }
      actions.aim(null);
    }
    canvas.onpointerdown = (event) => {
      const current = state();
      if (!current || event.button !== 0 || held) return;
      if (current.world.phase === 'flight') {
        actions.dash();
        return;
      }
      if (current.world.phase !== 'ready') return;
      const origin = scenePoint(event, canvas, current.view),
        start = current.world.stage.start;
      if (Math.hypot(origin.x - start.x, origin.y - start.y) > GRAB_DISTANCE) return;
      held = { id: event.pointerId, origin, start };
      // 포인터 캡처: 마우스가 캔버스 밖으로 나가도 놓을 때까지 이벤트를 계속 받는다.
      canvas.setPointerCapture(event.pointerId);
      canvas.focus({ preventScroll: true });
      actions.aim(pull(start, start));
    };
    const aimed = (event) => {
      const point = scenePoint(event, canvas, state().view);
      return pull(held.start, {
        x: held.start.x + point.x - held.origin.x,
        y: held.start.y + point.y - held.origin.y,
      });
    };
    canvas.onpointermove = (event) => {
      if (held?.id === event.pointerId) actions.aim(aimed(event));
    };
    canvas.onpointerup = (event) => {
      if (held?.id !== event.pointerId) return;
      const input = aimed(event);
      cancel();
      if (input.speed >= LOWEST_SPEED) actions.launch(input);
    };
    canvas.onpointercancel = canvas.onlostpointercapture = (event) => {
      if (held?.id === event.pointerId) cancel();
    };
    // 다른 창으로 전환하거나 탭이 가려지면 잡고 있던 조준을 취소해, 놓는 이벤트를 놓쳐 생기는 오발사를 막는다.
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) cancel();
    });
    canvas.onkeydown = (event) => {
      const current = state();
      if (
        !current ||
        ![' ', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)
      )
        return;
      event.preventDefault();
      if (event.key === 'Escape') {
        cancel();
        return;
      }
      // 키를 꾹 누를 때 생기는 반복 입력은 무시한다(돌진·발사가 여러 번 들어가지 않게).
      if (held || event.repeat) return;
      if (event.key === ' ' && current.world.phase === 'flight') {
        actions.dash();
        return;
      }
      if (current.world.phase !== 'ready') return;
      const input = current.input ?? { angle: 10, speed: 17 };
      if (event.key === ' ') {
        if (input.speed >= LOWEST_SPEED) actions.launch(input);
        return;
      }
      const angle = input.angle + (event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0);
      const speed =
        input.speed +
        (event.key === 'ArrowRight' ? SPEED_STEP : event.key === 'ArrowLeft' ? -SPEED_STEP : 0);
      // 키보드 조준 각도는 -25°~85°로 제한하고, 화면의 당김 위치도 같은 각도·세기로 다시 계산한다.
      const next = aim(Math.min(85, Math.max(-25, angle)), speed);
      const r = (next.angle * Math.PI) / 180,
        length = ((Painter.maxPull / ChaosWorld.SCALE) * next.speed) / ChaosWorld.MAX_SPEED;
      const start = current.world.stage.start;
      actions.aim({
        ...next,
        pull: { x: start.x - Math.cos(r) * length, y: start.y - Math.sin(r) * length },
      });
    };
    return { cancel, held: () => Boolean(held) };
  }
  return { bind };
})();

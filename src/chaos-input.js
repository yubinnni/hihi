// [과제 목적] 포인터의 화면 좌표를 현재 강체 좌표로 변환하고 오작동을 차단한다.
const ChaosInput = (() => {
  const SPEED_STEP = 0.25;
  const LOWEST_SPEED = 1;
  const GRAB_DISTANCE = 1.35;

  function aim(angle, speed) {
    const value = Math.min(
      ChaosWorld.MAX_SPEED,
      Math.max(0, Math.round(speed / SPEED_STEP) * SPEED_STEP),
    );
    return { angle: Math.round(angle), speed: value };
  }

  function scenePoint(event, canvas, view) {
    const bounds = canvas.getBoundingClientRect();
    return view.scene(
      ((event.clientX - bounds.left) * Painter.W) / bounds.width,
      ((event.clientY - bounds.top) * Painter.H) / bounds.height,
    );
  }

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

  function bind(canvas, state, actions) {
    let held = null;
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

// [과제 목적] 다단계 배달 퍼즐의 지형, 질량 재료, 지지 구조와 목표를 정의한다.
const ChaosStages = (() => {
  const block = (id, material, x, y, w, h, options = {}) => ({ id, material, x, y, w, h, ...options });
  const ball = (id, x, y, radius) => ({ id, material: 'stone', x, y, radius });
  const parcel = (id, x, y) => ({ id, x, y });
  const hinge = (x, y, dx) => ({ x, y, dx });
  return [
    {
      id: 1, name: '흔들흔들 연습탑', place: '꽃잎 들판',
      hint: '새총을 왼쪽 아래로 당겼다 놓아 판자 오른쪽의 나무 받침을 맞혀요.',
      wind: 0, start: { x: 3.5, y: 1.52 },
      blocks: [
        block('받침', 'wood', 14.25, 1.12, 0.72, 2.24, { fixed: true, hp: 5 }),
        block('판자', 'wood', 12.35, 2.47, 5, 0.44, { pin: hinge(9.95, 2.47, -2.4), hp: 28 }),
        ball('돌 공', 13.1, 3.27, 0.58),
      ],
      parcels: [parcel('A', 16.5, .49), parcel('B', 18.35, .49)],
    },
  ];
})();
if (typeof module !== 'undefined') module.exports = ChaosStages;

// [과제 목적] 검증한 실제 발사 입력과 돌진 틱으로 각 퍼즐을 재생한다.
const ChaosReplays = {
  1: [{ name: '받침 → 판자 → 돌 공', actions: [{ angle: 10, speed: 17 }] }],
  2: [
    {
      name: '아래부터 회수',
      actions: [
        { angle: 4, speed: 18.5 },
        { angle: 14, speed: 23 },
      ],
    },
    {
      name: '위부터 회수',
      actions: [
        { angle: 14, speed: 23 },
        { angle: 4, speed: 18.5 },
      ],
    },
  ],
  3: [{ name: '가까이 다가가서 돌진', actions: [{ angle: 10, speed: 20, dashTick: 40 }] }],
  4: [{ name: '멈춤쇠로 돌 공 풀기', actions: [{ angle: 34, speed: 20.5 }] }],
  5: [{ name: '바람길을 넘어 선반 공격', actions: [{ angle: 30, speed: 18 }] }],
  6: [
    {
      name: '받침 돌파와 선반 공략',
      actions: [
        { angle: 10, speed: 17 },
        { angle: 24, speed: 19.5 },
      ],
    },
    {
      name: '판자 위로 넘겨 직접 회수',
      actions: [
        { angle: 18, speed: 18.5 },
        { angle: 24, speed: 19.5 },
      ],
    },
  ],
};
if (typeof module !== 'undefined') module.exports = ChaosReplays;

// [과제 목적] 초기 맵에서 반복 검증할 성공 입력과 실패 사례를 보관한다.
const Replays = [
  { stage: 1, name: '첫 배달', angle: 32, speed: 15, fail: { angle: 32, speed: 12 } },
  { stage: 2, name: '맞바람 보정', angle: 32, speed: 16.5, fail: { angle: 32, speed: 15 } },
  { stage: 3, name: '상자 돌파', angle: 18, speed: 22.5 },
  { stage: 3, name: '상공 바람길', angle: 46, speed: 16.25 },
].map((input) => ({ ...input, method: 'euler', dt: 1 / 120 }));
if (typeof module !== 'undefined') module.exports = Replays;

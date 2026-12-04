// [과제 목적] 다단계 배달 퍼즐의 지형, 질량 재료, 지지 구조와 목표를 정의한다.
const ChaosStages = (() => {
  const block = (id, material, x, y, w, h, options = {}) => ({ id, material, x, y, w, h, ...options });
  const ball = (id, x, y, radius) => ({ id, material: 'stone', x, y, radius });
  const parcel = (id, x, y) => ({ id, x, y });
  const hinge = (x, y, dx) => ({ x, y, dx });
  const trainingBlocks = () => [
    block('받침', 'wood', 14.25, 1.12, 0.72, 2.24, { fixed: true, hp: 5 }),
    block('판자', 'wood', 12.35, 2.47, 5, 0.44, { pin: hinge(9.95, 2.47, -2.4), hp: 28 }),
    ball('돌 공', 13.1, 3.27, 0.58),
  ];
  const start = { x: 3.5, y: 1.52 };
  return [
    {
      id: 1,
      name: '흔들흔들 연습탑',
      place: '꽃잎 들판',
      hint: '새총을 왼쪽 아래로 당겼다 놓아 판자 오른쪽의 나무 받침을 맞혀요.',
      wind: 0,
      start,
      blocks: trainingBlocks(),
      parcels: [parcel('A', 16.5, 0.49), parcel('B', 18.35, 0.49)],
    },
    {
      id: 2,
      name: '위층과 아래층',
      place: '이웃의 창고',
      hint: '입구와 높은 선반 중 어디부터 노릴까요? 떨어지는 상자도 꾸러미를 회수해요.',
      wind: 0,
      start,
      blocks: [
        block('낮은 벽', 'stone', 10.75, 0.44, 1.05, 0.88, { fixed: true }),
        block('창고 받침', 'wood', 14.45, 0.88, 0.82, 1.76, { hp: 7 }),
        block('위 상자', 'wood', 14.45, 2.18, 0.84, 0.84, { hp: 16 }),
        block('선반', 'stone', 21.3, 1.13, 3.4, 2.26, { fixed: true }),
      ],
      parcels: [parcel('A', 9.55, 0.53), parcel('B', 20.65, 2.73), parcel('C', 15.2, 1)],
    },
    {
      id: 3,
      name: '돌진하는 골목',
      place: '단단한 나무 대문',
      hint: '두꺼운 대문 앞에서 공중 돌진을 써 보세요. 너무 빠르면 속도를 잃어요.',
      wind: -1.5,
      start,
      dashGuide: 9.4,
      blocks: [
        block('대문', 'wood', 13.7, 2.09, 0.95, 4.18, { fixed: true, hp: 24, yieldOnBreak: true }),
        block('꾸러미 받침', 'stone', 17.1, 0.24, 3.1, 0.48, { fixed: true }),
      ],
      parcels: [parcel('A', 15.65, 1.28), parcel('B', 17.05, 1.08)],
    },
    {
      id: 4,
      name: '구르는 돌 공',
      place: '건너편 내리막',
      hint: '나무 멈춤쇠를 부수면 돌 공이 돌다리 밑 꾸러미까지 굴러가요.',
      wind: 0,
      start,
      blocks: [
        block('경사로', 'stone', 15.5, 2.25, 8.9, 0.4, { angle: -0.39, fixed: true }),
        block('멈춤쇠', 'wood', 13.7, 4.58, 0.46, 3.1, { fixed: true, hp: 6 }),
        ball('경사로 돌 공', 12.7, 4.25, 0.55),
        block('낮은 턱', 'stone', 17.85, 0.19, 0.83, 0.38, { fixed: true }),
        block('돌다리', 'stone', 22.04, 2.61, 1.22, 2.38, { fixed: true }),
      ],
      parcels: [parcel('A', 23.25, 0.49), parcel('B', 24.95, 0.49)],
    },
    {
      id: 5,
      name: '바람 위의 꾸러미',
      place: '들판의 돌담',
      hint: '바람길을 타고 높은 돌담 너머 선반에 내려앉아 보세요.',
      wind: -4,
      start,
      zone: { x: 6.2, y: 2.9, w: 18, h: 12, wx: 13, wy: 6 },
      blocks: [
        block('높은 돌담', 'stone', 13.55, 2.47, 1.24, 4.94, { fixed: true }),
        block('높은 선반', 'stone', 20.5, 1.08, 4.7, 2.16, { fixed: true }),
      ],
      parcels: [parcel('A', 19.3, 2.8), parcel('B', 21.07, 2.7)],
    },
    {
      id: 6,
      name: '마지막 배달 대소동',
      place: '바람 언덕 우편소',
      hint: '받침을 무너뜨리거나 위로 돌아요. 마지막 꾸러미는 돌 선반 위에 있어요.',
      wind: 0,
      start,
      zone: { x: 8, y: 4.7, w: 16, h: 11, wx: 5, wy: 1.6 },
      blocks: [
        ...trainingBlocks(),
        block('마지막 돌 선반', 'stone', 23.45, 1.08, 2.9, 2.16, { fixed: true }),
      ],
      parcels: [parcel('A', 16.5, 0.49), parcel('B', 18.35, 0.49), parcel('C', 23.15, 2.74)],
    },
  ];
})();
if (typeof module !== 'undefined') module.exports = ChaosStages;

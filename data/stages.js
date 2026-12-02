// [과제 목적] 미터 단위로 세 배달터의 지형과 바람을 정의한다.
const Stages = (() => {
  const box = (id,x,y,w,h,material) => ({id,x,y,w,h,material});
  return [
    {id:1,name:'첫 배달',place:'꽃잎 들판',hint:'낮은 상자 너머 분홍 우체통에 편지를 전해 주세요.',
     wind:0,target:{x:21.8,y:.85,w:2,h:1.65},blocks:[box('A',13.2,0,1.7,1.55,'wood')]},
    {id:2,name:'맞바람 골목',place:'작은 상점가',hint:'맞바람이 편지를 밀어내요. 지난 궤적을 보고 당김을 조절하세요.',
     wind:-6,target:{x:21.8,y:.85,w:2,h:1.65},blocks:[box('B',11.2,0,1.65,1.55,'wood'),box('C',16.3,0,2,1.35,'stone')]},
    {id:3,name:'바람길 우체국',place:'우체국 언덕',hint:'상자를 뚫는 낮은 길과 깃발 위로 부는 높은 바람길이 있어요.',
     wind:-1,zone:{x:9,y:5.2,w:16,h:14,wx:9,wy:2.2},target:{x:25.3,y:2.05,w:1.9,h:1.55},
     blocks:[box('D',13.5,0,1.45,1.6,'stone'),box('E',13.5,1.6,1.45,3.6,'wood'),box('F',24.95,0,3,1.8,'stone')]}
  ];
})();
if (typeof module !== 'undefined') module.exports = Stages;

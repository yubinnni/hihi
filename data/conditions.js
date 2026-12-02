// [과제 목적] 이론해 비교와 실험에서 사용할 초기 발사·바람 설정을 보관한다.
const Conditions = {x:0,y:1.5,vx:12,vy:12,duration:2,rates:[30,60,120],
  repetitions:5000,wind:[-6,0,6],mass:1,drag:.22,rateB:120};
if (typeof module !== 'undefined') module.exports = Conditions;

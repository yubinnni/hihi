// [과제 목적] 브라우저와 명령행에서 같은 적분으로 오차 및 비거리를 실측한다.
const Experiments=((P,C)=>{
  const initial=()=>({x:C.x,y:C.y,vx:C.vx,vy:C.vy});
  function runA() {
    const rows=[],summary=[];
    for(const hz of C.rates) {
      const dt=1/hz,p=initial(),steps=C.duration*hz;
      let maxError=0;
      for(let i=0;i<=steps;i++) {
        const t=i/hz,theory_x=C.x+C.vx*t,theory_y=C.y+C.vy*t-.5*P.g*t*t;
        const error=Math.hypot(p.x-theory_x,p.y-theory_y);
        rows.push({hz,dt,t,...p,theory_x,theory_y,error,g:P.g,wx:0,wy:0,c:0,m:C.mass});
        maxError=Math.max(maxError,error);
        if(i<steps)P.integrate(p,dt,0,0,0,C.mass);
      }
      function repeat(n) {
        let checksum=0;
        for(let j=0;j<n;j++) {
          const q=initial();
          for(let i=0;i<steps;i++)P.integrate(q,dt,0,0,0,C.mass);
          checksum+=q.y;
        }
        return checksum;
      }
      repeat(600);
      const begin=performance.now(),checksum=repeat(C.repetitions);
      summary.push({hz,maxError,ms:performance.now()-begin,repetitions:C.repetitions,checksum});
    }
    return {rows,summary};
  }
  function runB() {
    const dt=1/C.rateB,rows=[],summary=[];
    for(const wx of C.wind) {
      const p=initial();
      let t=0;
      const record=()=>rows.push({wx,wy:0,dt,t,...p,c:C.drag,m:C.mass,g:P.g});
      record();
      for(let i=1;i<1200;i++) {
        const old={...p};
        P.integrate(p,dt,wx,0,C.drag,C.mass);
        t=i*dt;
        if(p.y<=0) {
          // 높이 0을 넘는 비율로 착지 시간·위치·속도를 보간한다.
          const f=old.y/(old.y-p.y);
          for(const key of ['x','vx','vy'])p[key]=old[key]+f*(p[key]-old[key]);
          p.y=0;
          t=(i-1+f)*dt;
          record();
          summary.push({wx,range:p.x,time:t});
          break;
        }
        record();
      }
    }
    return {rows,summary};
  }
  function csv(rows) {
    const keys=Object.keys(rows[0]);
    return keys.join(',')+'\n'+rows.map(r=>keys.map(k=>r[k]).join(',')).join('\n')+'\n';
  }
  return {runA,runB,csv};
})(typeof module==='undefined'?Physics:require('./physics.js'),typeof module==='undefined'?Conditions:require('../data/conditions.js'));
if(typeof module!=='undefined')module.exports=Experiments;

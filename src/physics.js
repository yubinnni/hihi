// [과제 목적] 같은 고정 시간 적분기와 연속 충돌을 조준·실제 비행·탐색에 적용한다.
const Physics = (() => {
  const dt=1/120, g=9.81, mass=1, drag=.22, radius=.38, maxSpeed=23;
  const start={x:4.4,y:2.65}, bounds={left:-.5,right:34,top:12.9,ticks:1200};
  const restitution=.43, tangent=.83, woodImpact=4.3, separation=1e-5;
  function input(angle,speed) {
    const rad=angle*Math.PI/180;
    return {vx:Math.cos(rad)*speed,vy:Math.sin(rad)*speed};
  }
  function launch(velocity,removed=[]) {
    return {...start,...velocity,tick:0,removed:[...removed],status:'flying',events:[],inZone:false,peak:start.y};
  }
  function windAt(stage,p) {
    const z=stage.zone;
    if(z && p.x>=z.x && p.x<=z.x+z.w && p.y>=z.y && p.y<=z.y+z.h) return [z.wx,z.wy];
    return [stage.wind,0];
  }
  // 강의의 오른쪽 끝 구간합처럼 새 속도로 현재 구간의 위치를 계산한다.
  function integrate(p,h,wx=0,wy=0,c=drag,m=mass) {
    p.vx+=-c/m*(p.vx-wx)*h;
    p.vy+=(-g-c/m*(p.vy-wy))*h;
    p.x+=p.vx*h;
    p.y+=p.vy*h;
  }
  // 반지름으로 확장한 직사각형에 중심 선분이 진입하는 최초 비율을 구한다.
  function sweep(x,y,dx,dy,rect,r=radius) {
    const l=rect.x-r,u=rect.x+rect.w+r,b=rect.y-r,t=rect.y+rect.h+r;
    if(r>0 && x>l && x<u && y>b && y<t) {
      const faces=[[-1,0,x-l],[1,0,u-x],[0,-1,y-b],[0,1,t-y]];
      const [nx,ny,depth]=faces.reduce((min,f)=>f[2]<min[2]?f:min);
      return {f:0,nx,ny,depth};
    }
    let entry=-Infinity,exit=Infinity,nx=0,ny=0;
    for(const [p,d,lo,hi,axis] of [[x,dx,l,u,0],[y,dy,b,t,1]]) {
      if(Math.abs(d)<1e-12) {
        if(p<lo||p>hi) return null;
        continue;
      }
      const first=(lo-p)/d,last=(hi-p)/d,near=Math.min(first,last);
      if(near>entry) {
        entry=near;
        nx=axis===0?-Math.sign(d):0;
        ny=axis===1?-Math.sign(d):0;
      }
      exit=Math.min(exit,Math.max(first,last));
    }
    if(entry>exit||exit<0||entry>1||(entry<0&&r>0)) return null;
    return {f:Math.max(0,entry),nx,ny,depth:0};
  }
  function step(stage,p) {
    if(p.status!=='flying')return p;
    p.events=[];
    const [wx,wy]=windAt(stage,p),{x,y}=p;
    if(stage.zone && wx===stage.zone.wx)p.inZone=true;
    integrate(p,dt,wx,wy);
    p.x=x;
    p.y=y;
    let left=dt;
    // 첫 충돌을 처리하고 남은 이동 시간에 다시 검사한다.
    for(let i=0;i<5 && left>1e-9;i++) {
      const dx=p.vx*left,dy=p.vy*left;
      let hit=sweep(p.x,p.y,dx,dy,stage.target,0),type='target',object;
      for(const block of stage.blocks) {
        if(p.removed.includes(block.id))continue;
        const contact=sweep(p.x,p.y,dx,dy,block);
        if(contact && (!hit||contact.f<hit.f)) {
          hit=contact;
          type='block';
          object=block;
        }
      }
      if(dy<0 && p.y+dy<=radius) {
        const f=Math.max(0,(radius-p.y)/dy);
        if(!hit||f<hit.f){hit={f};type='ground';}
      }
      const fraction=hit?.f??1;
      p.x+=dx*fraction;
      p.y+=dy*fraction;
      if(!hit)break;
      left*=1-fraction;
      if(type==='target'){p.status='success';break;}
      if(type==='ground'){p.status='landed';break;}
      const normal=p.vx*hit.nx+p.vy*hit.ny;
      if(object.material==='wood' && -normal>=woodImpact) {
        p.removed.push(object.id);
        p.vx*=tangent;
        p.vy*=tangent;
        p.events.push({type:'break',id:object.id,x:p.x,y:p.y});
        continue;
      }
      // 이미 겹친 상태면 접촉면 밖으로 이동한다. 접근 중일 때만 반사한다.
      p.x+=hit.nx*(hit.depth+separation);
      p.y+=hit.ny*(hit.depth+separation);
      if(normal>=0)continue;
      p.vx=tangent*(p.vx-normal*hit.nx)-restitution*normal*hit.nx;
      p.vy=tangent*(p.vy-normal*hit.ny)-restitution*normal*hit.ny;
      p.events.push({type:'bounce',id:object.id,x:p.x,y:p.y});
      if(Math.hypot(p.vx,p.vy)<1.1){p.status='stopped';break;}
    }
    p.tick++;
    p.peak=Math.max(p.peak,p.y);
    if(p.status==='flying' && (p.x<bounds.left||p.x>bounds.right||p.y>bounds.top||p.tick>=bounds.ticks))p.status='out';
    return p;
  }
  function simulate(stage,velocity,removed=[]) {
    const p=launch(velocity,removed);
    while(p.status==='flying')step(stage,p);
    return p;
  }
  function* search(stage,removed) {
    for(let angle=14;angle<=72;angle+=2) {
      for(let speed=9;speed<=maxSpeed;speed+=.25) {
        yield {angle,speed,success:simulate(stage,input(angle,speed),removed).status==='success'};
      }
    }
  }
  return {dt,g,mass,drag,radius,maxSpeed,start,input,launch,windAt,integrate,sweep,step,simulate,search};
})();
if (typeof module !== 'undefined') module.exports = Physics;

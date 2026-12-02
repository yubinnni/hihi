// [과제 목적] 3회 도전과 시범 발사의 상태를 관리하고 포인터 입력으로 움직인다.
(()=>{
  'use strict';
  const $=id=>document.getElementById(id), canvas=$('world'),ctx=canvas.getContext('2d');
  const P=Physics,D=Painter,key='baramsae-post-stars-v1';
  let section='home',state,drag,player,token=0,best=[0,0,0],acc=0,last=0,muted=false;
  try {
    const saved=JSON.parse(localStorage.getItem(key));
    if(Array.isArray(saved))best=best.map((_,i)=>Math.min(3,Math.max(0,Math.floor(+saved[i]||0))));
  } catch {}
  const status=message=>{$('status').textContent=message;};
  function routes() {
    $('routes').replaceChildren();
    for(const s of Stages) {
      const button=document.createElement('button');
      button.className='route';
      button.innerHTML='<img src="assets/stamp-'+s.id+'.webp" alt=""><span><small>ROUTE 0'+s.id+'</small><strong>'+s.name+'</strong><em>'+s.place+(best[s.id-1]?' · '+'★'.repeat(best[s.id-1]):'')+'</em></span>';
      button.onclick=()=>start(s.id-1);
      $('routes').append(button);
    }
    $('progress').textContent='★  '+best.reduce((a,b)=>a+b,0)+' / 9   수집한 별';
  }
  function cancel() {
    if(drag) {
      const id=drag.id;
      drag=null;
      if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
    }
    if(state?.phase==='ready')state.aim=null;
  }
  function show(place) {
    cancel();
    token++;
    section=place;last=0;acc=0;
    document.body.dataset.view=place;
    for(const id of ['home','map','game','lab'])$(id).hidden=!(id===place||(place==='home'&&id==='map'));
    document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.nav===(place==='game'?'map':place)));
    if(place==='map'||place==='home')routes();
    window.scrollTo(0,0);
  }
  function refresh() {
    const s=state,[wx,wy]=s.phase==='flying'?P.windAt(s.stage,s.p):[s.stage.wind,0];
    $('wind').textContent=wx===0?'⚑  무풍 0 m/s':(wx<0?'←  맞바람 ':wy>0?'↗  상공풍 ':'→  뒷바람 ')+Math.abs(wx)+' m/s';
    $('attempts').textContent=s.demo?'컴퓨터 시범':'남은 편지  '+(3-s.shots)+' / 3';
    $('demo').disabled=s.phase!=='ready';
    $('trail').checked=s.trail;
  }
  function start(i) {
    show('game');player=null;
    state={stage:Stages[i],phase:'ready',shots:0,removed:[],current:[],previous:[],
      p:null,aim:null,demo:false,bits:[],shake:0,endAt:0,trail:$('trail').checked};
    $('result').hidden=true;
    $('stageNum').textContent='DELIVERY ROUTE  /  0'+state.stage.id;
    $('stageTitle').textContent=state.stage.name;
    status(state.stage.hint);
    refresh();
    canvas.focus({preventScroll:true});
  }
  function aim(angle,speed) {
    const a=Math.round(angle),v=Math.min(P.maxSpeed,Math.max(0,Math.round(speed*4)/4));
    return {...P.input(a,v),angle:a,speed:v};
  }
  function launch(input) {
    const s=state;
    if(s.phase!=='ready'||input.speed<1)return;
    if(!s.demo)s.shots++;
    s.p=P.launch(input,s.removed);
    s.phase='flying';s.current=[{...P.start}];s.aim=null;acc=0;
    Sound.play('launch');
    status((s.demo?'시범 발사':'편지 비행 중')+' · '+input.angle+'° / '+input.speed.toFixed(2)+' m/s');
    refresh();
  }
  function completed() {
    const s=state,win=s.phase==='delivered',stars=win&&!s.demo?4-s.shots:0;
    $('resultLabel').textContent=s.demo?'COMPUTER DEMO':win?'DELIVERED':'RETURN TO SENDER';
    $('resultTitle').textContent=win?(s.demo?'시범 배달 성공':'편지가 도착했어요!'):'편지가 돌아왔어요';
    $('resultStars').textContent=win&&!s.demo?'★'.repeat(stars)+'☆'.repeat(3-stars):'✉';
    $('resultText').textContent=s.demo?'현재 상자로 찾은 발사 입력을 재생했어요.':win?s.shots+'번째 발사로 '+s.stage.place+'에 배달했어요.':'다시 도전하면 상자와 편지 세 통이 돌아와요.';
    $('advance').textContent=s.demo?'내 배달로 복귀':win&&s.stage.id<3?'다음 배달':'배달 지도';
    $('result').hidden=false;
  }
  function end() {
    const s=state;
    s.endAt=performance.now();
    if(s.p.status==='success') {
      s.phase='delivered';
      if(!s.demo) {
        const i=s.stage.id-1;
        best[i]=Math.max(best[i],4-s.shots);
        try{localStorage.setItem(key,JSON.stringify(best));}catch{}
      }
      Sound.play('success');status('우체통이 열렸어요. 편지 배달 성공!');
    } else {
      s.previous=s.current;s.current=[];
      s.phase=s.shots>=3||s.demo?'spent':'ready';
      if(s.phase==='ready')s.p=null;
      status(s.phase==='ready'?'지난 궤적을 보고 각도나 세기를 바꿔 보세요.':'이번 배달을 마쳤어요.');
    }
    refresh();
  }
  function tick() {
    const s=state,p=P.step(s.stage,s.p);
    s.removed=p.removed;
    if(p.tick%3===0||p.status!=='flying')s.current.push({x:p.x,y:p.y});
    for(const collision of p.events) {
      const now=performance.now();
      Sound.play('hit');s.shake=now+140;
      if(collision.type==='break') {
        s.bits=s.bits.filter(b=>now-b.time<650);
        for(let i=0;i<10;i++) {
          s.bits.push({...collision,time:now,dx:(i-4)*22,dy:-32-(i*37)%85});
        }
      }
    }
    if(p.status!=='flying')end();
    else if(p.tick%10===0)refresh();
  }
  function frame(now) {
    if(section==='game'&&state) {
      // 브라우저 프레임과 물리 틱을 분리하고 탭 복귀 시 과도한 보정을 제한한다.
      acc+=last?Math.min((now-last)/1000,.12):0;
      last=now;
      while(acc>=P.dt){acc-=P.dt;if(state.phase==='flying')tick();}
      D.draw(ctx,state,now);
      if(['delivered','spent'].includes(state.phase)&&$('result').hidden&&now-state.endAt>850)completed();
    }
    requestAnimationFrame(frame);
  }
  function point(e) {
    const r=canvas.getBoundingClientRect();
    return {x:(e.clientX-r.left)*D.W/r.width,y:(e.clientY-r.top)*D.H/r.height};
  }
  function pulled(e) {
    const p=point(e),dx=drag.x-p.x,dy=p.y-drag.y;
    return aim(Math.atan2(dy,dx)*180/Math.PI,Math.hypot(dx,dy)/D.maxPull*P.maxSpeed);
  }
  canvas.onpointerdown=e=>{
    if(e.button!==0||drag||state?.phase!=='ready')return;
    const p=point(e);
    if(Math.hypot(p.x-D.X(P.start.x),p.y-D.Y(P.start.y))>35)return;
    drag={...p,id:e.pointerId};
    canvas.focus({preventScroll:true});
    canvas.setPointerCapture(e.pointerId);
    state.aim=null;
  };
  canvas.onpointermove=e=>{if(drag?.id===e.pointerId)state.aim=pulled(e);};
  canvas.onpointerup=e=>{
    if(drag?.id!==e.pointerId)return;
    const input=pulled(e);
    cancel();
    launch(input);
  };
  canvas.onpointercancel=canvas.onlostpointercapture=e=>{if(drag?.id===e.pointerId)cancel();};
  window.addEventListener('blur',cancel);
  document.addEventListener('visibilitychange',()=>{if(document.hidden){cancel();last=0;acc=0;}});
  canvas.onkeydown=e=>{
    const valid=['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' ','Escape'];
    if(!valid.includes(e.key)||state?.phase!=='ready')return;
    e.preventDefault();
    if(e.key==='Escape'){cancel();return;}
    if(drag)return;
    const a=state.aim||aim(32,13);
    if(e.key===' '){if(!e.repeat)launch(a);return;}
    const angle=a.angle+(e.key==='ArrowLeft'?1:e.key==='ArrowRight'?-1:0);
    const speed=a.speed+(e.key==='ArrowUp'?.25:e.key==='ArrowDown'?-.25:0);
    state.aim=aim(Math.min(88,Math.max(1,angle)),speed);
  };
  $('demo').onclick=()=>{
    if(state.phase!=='ready')return;
    cancel();
    player=state;
    state={...player,demo:true,phase:'search',removed:[...player.removed],current:[],previous:[],bits:[],aim:null};
    const pending=++token,search=P.search(state.stage,state.removed);
    refresh();status('현재 장애물로 경로를 찾고 있어요.');
    let count=0;
    function batch() {
      if(pending!==token||section!=='game')return;
      const deadline=performance.now()+7;
      do {
        const next=search.next();
        if(next.done){
          state=player;player=null;refresh();status('이 탐색 범위에서 성공 입력을 찾지 못했어요.');return;
        }
        count++;
        if(next.value.success){
          state.phase='ready';launch(aim(next.value.angle,next.value.speed));return;
        }
      } while(performance.now()<deadline);
      status('성공 경로 탐색 중 · '+count+'개 입력 확인');
      setTimeout(batch,0);
    }
    setTimeout(batch,0);
  };
  $('advance').onclick=()=>{
    if(state.demo&&player){
      state=player;player=null;$('result').hidden=true;refresh();status('내 배달로 돌아왔어요.');
    } else if(state.phase==='delivered'&&state.stage.id<3)start(state.stage.id);
    else show('map');
  };
  $('restart').onclick=$('retryResult').onclick=()=>start(state.stage.id-1);
  $('trail').onchange=()=>{if(state)state.trail=$('trail').checked;};
  $('homeBtn').onclick=()=>show('home');
  $('startBtn').onclick=()=>start(0);
  document.querySelectorAll('[data-nav]').forEach(button=>button.onclick=()=>show(button.dataset.nav));
  document.addEventListener('pointerdown',Sound.unlock,{once:true,capture:true});
  document.addEventListener('keydown',Sound.unlock,{once:true,capture:true});
  $('soundBtn').onclick=()=>{
    muted=!muted;Sound.setMuted(muted);
    $('soundBtn').textContent=muted?'♫　소리 끔':'♫　소리 켬';
    $('soundBtn').setAttribute('aria-pressed',String(!muted));
  };
  routes();
  requestAnimationFrame(frame);
})();

// [과제 목적] 실측 표·그래프를 그리고 동일 CSV와 WAV를 내보낸다.
(()=>{
  const $=id=>document.getElementById(id), colors=['#be554d','#36776d','#456ca2','#654d3e'];
  function save(name,bytes,type) {
    const url=URL.createObjectURL(new Blob([bytes],{type}));
    const a=document.createElement('a');a.href=url;a.download=name;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1200);
  }
  function chart(host,title,xlabel,ylabel,series) {
    const canvas=document.createElement('canvas');canvas.width=630;canvas.height=305;
    canvas.setAttribute('aria-label',title);host.append(canvas);
    const c=canvas.getContext('2d'),points=series.flatMap(s=>s.points);
    const xm=Math.max(...points.map(p=>p[0])),ym=Math.max(...points.map(p=>p[1]))*1.05;
    const X=x=>72+x/xm*534,Y=y=>229-y/ym*170;
    c.font='bold 17px sans-serif';c.fillStyle='#43594c';c.fillText(title,16,22);
    c.font='13px sans-serif';
    series.forEach((s,i)=>{
      c.fillStyle=colors[i];c.fillRect(15+i*143,37,16,3);c.fillText(s.label,37+i*143,42);
    });
    for(let i=0;i<=4;i++) {
      const y=ym*i/4,x=xm*i/4;
      c.beginPath();c.moveTo(72,Y(y));c.lineTo(606,Y(y));c.strokeStyle='#d5ddcf';c.stroke();
      c.fillStyle='#58675b';c.textAlign='right';c.fillText(y.toFixed(ym<1?2:1),64,Y(y)+4);
      c.textAlign='center';c.fillText(x.toFixed(1),X(x),250);
    }
    c.fillText(xlabel,335,276);
    c.save();c.translate(18,141);c.rotate(-Math.PI/2);c.fillText(ylabel,0,0);c.restore();
    series.forEach((s,i)=>{
      c.beginPath();c.strokeStyle=colors[i];c.lineWidth=2.4;c.setLineDash(i===3?[6,5]:[]);
      s.points.forEach(([x,y],j)=>j?c.lineTo(X(x),Y(y)):c.moveTo(X(x),Y(y)));
      c.stroke();
    });
  }
  const row=(fields,t)=>'<tr>'+fields.map(s=>'<'+t+'>'+s+'</'+t+'>').join('')+'</tr>';
  function card(title,headers,rows,raw,file) {
    const div=document.createElement('div');div.className='labCard';
    div.innerHTML='<h3>'+title+'</h3><table><thead>'+row(headers,'th')+'</thead><tbody>'+rows.map(r=>row(r,'td')).join('')+'</tbody></table>';
    const button=document.createElement('button');button.textContent='CSV 저장';
    button.onclick=()=>save(file,Experiments.csv(raw),'text/csv');
    div.append(button);$('experiments').append(div);
    return div;
  }
  $('measure').onclick=()=>{
    const A=Experiments.runA(),B=Experiments.runB();
    $('experiments').replaceChildren();
    const a=card('A · 시간 간격과 위치 오차',['주기','최대 오차','5,000회'],
      A.summary.map(s=>[s.hz+' Hz',s.maxError.toFixed(5)+' m',s.ms.toFixed(2)+' ms']),A.rows,'experiment_A.csv');
    const set=(x,y)=>Conditions.rates.map(hz=>({label:hz+' Hz',points:A.rows.filter(r=>r.hz===hz).map(r=>[r[x],r[y]])}));
    chart(a,'수치 궤적과 무저항 이론해','수평 위치 (m)','높이 (m)',
      [...set('x','y'),{label:'이론해',points:A.rows.filter(r=>r.hz===120).map(r=>[r.theory_x,r.theory_y])}]);
    chart(a,'시간에 따른 최대 위치 오차','시간 (s)','위치 오차 (m)',set('t','error'));
    const b=card('B · 바람과 착지 거리',['수평풍','비거리','비행 시간'],
      B.summary.map(s=>[s.wx+' m/s',s.range.toFixed(2)+' m',s.time.toFixed(3)+' s']),B.rows,'experiment_B.csv');
    chart(b,'바람별 비행 궤적','수평 위치 (m)','높이 (m)',
      Conditions.wind.map(wx=>({label:wx+' m/s',points:B.rows.filter(r=>r.wx===wx).map(r=>[r.x,r.y])})));
  };
  $('listen').onclick=()=>{Sound.unlock();Sound.play('launch');};
  $('exportWav').onclick=()=>save('launch.wav',Sound.wave(Sound.samples('launch')),'audio/wav');
})();

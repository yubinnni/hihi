// [과제 목적] 측정 CSV, 성공 입력 결과, 발사 WAV를 재생성하고 결정성을 검사한다.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const P=require('./physics.js'),E=require('./experiments.js'),Stages=require('../data/stages.js');
const Replays=require('../data/replays.js'),sound=require('./audio.js');
const dir=path.join(__dirname,'../results');
fs.mkdirSync(dir,{recursive:true});
const A=E.runA(),B=E.runB();
for(const [name,data] of [['experiment_A',A],['experiment_B',B]]) {
  fs.writeFileSync(path.join(dir,name+'.csv'),E.csv(data.rows));
}
const replays=Replays.map(r=>{
  const sim=i=>P.simulate(Stages[r.stage-1],P.input(i.angle,i.speed));
  const result=sim(r);
  assert.equal(result.status,'success');
  for(let i=1;i<100;i++)assert.deepEqual(sim(r),result);
  const failure=r.fail?sim(r.fail):null;
  if(failure)assert.equal(failure.status,'landed');
  return {...r,result,repeats:100,failure};
});
assert.ok(A.summary.at(-1).maxError<=.10);
assert.ok(replays[2].result.removed.includes('E')&&!replays[2].result.inZone);
assert.ok(!replays[3].result.removed.length&&replays[3].result.inZone);
const summary={runtime:process.version,platform:os.platform()+' '+os.arch(),cpu:os.cpus()[0].model,A:A.summary,B:B.summary,replays};
fs.writeFileSync(path.join(dir,'measurements.json'),JSON.stringify(summary,null,2)+'\n');
fs.writeFileSync(path.join(dir,'launch.wav'),Buffer.from(sound.wave(sound.samples('launch'))));
console.table(A.summary);
console.table(B.summary);

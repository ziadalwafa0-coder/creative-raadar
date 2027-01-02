import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {clipProblem,problems,type Clip,type Product} from '../src/schema.ts';import {BEAT,cutScene,timeline} from '../src/timeline.ts';import {approvedClips,place,shortlist,type Found} from '../src/shortlist.ts';
const load=():Product=>JSON.parse(readFileSync(new URL('../products/night-guard.json',import.meta.url),'utf8'));
test('a clip is unusable until someone records the permission for that clip',()=>{
 const c:Clip={id:'R1',url:'https://example.com/a.mp4'};assert.match(clipProblem(c)!,/مرجع/);
 c.rights='permitted';assert.match(clipProblem(c)!,/الإذن ناقص/);c.permission={from:'صاحب الفيديو',confirmedBy:' '};assert.ok(clipProblem(c));
 c.permission.confirmedBy='زياد';assert.equal(clipProblem(c),undefined);
 const p=load();p.footage=[{id:'R1',url:'https://example.com/a.mp4'}];p.scripts[5].scenes[0].shots=[{clip:'R1'}];assert.match(problems(p)[0],/R1.*مرجع/);p.scripts[5].scenes[0].shots=[{clip:'R9'}];assert.match(problems(p)[0],/غير موجود/);
});
test('cuts fill the scene with no gap, land on half beats and never run past the end of a clip',()=>{
 for(const frames of [54,72,90,126,162])for(const clips of [[{file:'a',seconds:8}],[{file:'a',seconds:1.3},{file:'b',seconds:5}],[{file:'a',seconds:8},{file:'b',seconds:8},{file:'c',seconds:2}]]){
  const cuts=cutScene(frames,clips,frames===54);let at=0;for(const c of cuts){assert.equal(c.at,at);at+=c.frames;assert.ok(c.startFrom+c.frames<=Math.floor(clips.find(x=>x.file===c.file)!.seconds*30),JSON.stringify(c));}
  assert.equal(at,frames);assert.equal(new Set(cuts.map(c=>c.file)).size,clips.length,`${frames} ${clips.length}`);
 }
});
test('every footage scene ends on a beat and a missing clip leaves an empty slot, not a borrowed picture',()=>{
 const p=load(),s=p.scripts.find(x=>x.style==='footage')!;const t=timeline(p,s);
 for(const x of t.scenes){assert.equal(x.frames%BEAT,0);assert.equal(x.cuts.length,0);}assert.ok(t.total/30<30);
});
const found:Found[]=[
 {review_id:'R1',url:'u1',source_url:'s1',title:'My wife can sleep now',body:'the grinding noise was loud',match_class:'exact'},
 {review_id:'R2',url:'u2',source_url:'s2',title:'Nice box',body:'arrived fast',match_class:'exact'},
 {review_id:'R3',url:'u3',source_url:'s3',title:'Good',cues:[{at:12.4,text:'it is easy to clean'}],match_class:'close'}];
test('the shortlist names why and when, skips videos that support nothing, and approves none',()=>{
 const picks=shortlist(load().scripts.find(x=>x.style==='footage')!,found);
 assert.deepEqual(picks.map(p=>p.id).sort(),['R1','R3']);assert.ok(picks.every(p=>p.approved===false&&p.why.length));assert.equal(picks.find(p=>p.id==='R3')!.moment!.at,12.4);
 assert.deepEqual(approvedClips(picks,'زياد','2027-01-01'),[]);picks[0].approved=true;const clips=approvedClips(picks,'زياد','2027-01-01');assert.equal(clips.length,1);assert.equal(clipProblem(clips[0]),undefined);
 const p=load();p.footage=clips;place(p.scripts[5],picks);assert.equal(p.scripts[5].scenes.flatMap(s=>s.shots||[]).length,1);assert.deepEqual(problems(p),[]);
});

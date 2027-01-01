import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {problems,type Product} from '../src/schema.ts';import {lines,timeline} from '../src/timeline.ts';
const load=():Product=>JSON.parse(readFileSync(new URL('../products/night-guard.json',import.meta.url),'utf8'));
test('the night guard product passes its own checks with five different drawn angles',()=>{
 const p=load();assert.deepEqual(problems(p),[]);assert.equal(new Set(p.scripts.filter(s=>s.style!=="footage").map(s=>s.angle)).size,5);
});
test('collected reference media is refused, and a licence needs proof',()=>{
 const p=load();p.image={file:'x.png',rights:'reference'};assert.equal(problems(p).length,1);
 p.image={file:'x.png',rights:'licensed'};assert.equal(problems(p).length,1);
 p.image={file:'x.png',rights:'owned'};assert.equal(problems(p).length,0);
});
test('a price, warranty or cure in the copy is refused until the owner confirms it',()=>{
 const p=load();const s=p.scripts[0].scenes[0];
 s.voice='بـ 250 جنيه بس';assert.match(problems(p)[0],/250 جنيه/);p.facts=['السعر 250 جنيه'];assert.deepEqual(problems(p),[]);
 s.voice='عليه ضمان سنة';assert.match(problems(p)[0],/ضمان/);
 s.voice='الواقي بيعالج الجز';assert.match(problems(p)[0],/علاجي/);
});
test('scenes are contiguous, words stay inside their scene, and ads stay within 15 to 30 seconds',()=>{
 const p=load();for(const s of p.scripts.filter(x=>x.style!=="footage")){const t=timeline(p,s);let at=0;
  for(const x of t.scenes){assert.equal(x.from,at);at+=x.frames;assert.ok(x.words.at(-1)!.to<=x.frames);assert.equal(lines(x.words).flat().length,x.words.length);}
  assert.equal(t.total,at);assert.ok(at/30>=15&&at/30<=30,`${s.id} ${at/30}`);}
});
test('a recorded voice sets the scene length',()=>{
 const p=load();const t=timeline(p,p.scripts[0],[{file:'a.wav',seconds:6}]);assert.equal(t.scenes[0].frames,6+180+14);assert.equal(t.scenes[0].voiceFile,'a.wav');
});
test('a script from the studio (no drawing named) still makes a timeline',()=>{
 const p=load();const t=timeline(p,{id:'x',angle:'',persona:'',title:'',hypothesis:'',confirm:[],scenes:[{shot:'سيلفي',visual:'المنتج',voice:'قبل ما تشتري، اعمل الاختبار ده',text:'الاختبار'}]});
 assert.equal(t.scenes.length,1);assert.ok(t.total>66);
});

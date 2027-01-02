/** Product name to finished ad on a phone screen, with the real renderer. Needs: npm run build with VITE_REVIEWS_API_URL=/, ffmpeg, ads/ installed. */
import {execFileSync,spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium,devices}=createRequire(import.meta.url)('playwright');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ads-e2e-')),clips=path.join(dir,'clips');fs.mkdirSync(clips);const SHOTS=process.env.SHOTS,PORT='4331',SITE='http://127.0.0.1:'+PORT;
const colours=['0x7a4b3a','0x35566b','0x4a6b3d','0x6b5a2f','0x5b3f6b','0x2f6b62','0x6b3540','0x45506b'];
colours.forEach((c,i)=>execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i',`gradients=s=${i%2?'1280x720':'720x1280'}:c0=${c}:c1=0x101018:speed=0.05:d=9:r=30`,'-vf',`drawbox=x=mod(t*220\\,iw):y=ih/3:w=160:h=160:color=white@0.5:t=fill,drawtext=text='TEST CLIP ${i+1}':fontsize=90:fontcolor=white:x=(w-tw)/2:y=h*0.3`,'-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p',...(i===1?['-hls_time','3','-hls_list_size','0',path.join(clips,'test-1.m3u8')]:[path.join(clips,`test-${i}.mp4`)])]));
const env={...process.env,PORT,CLIPS:clips,ADS_DIR:path.join(dir,'ads'),SITE_DIR:'../dist',RENDER_TOKEN:'e2e-render-secret-0123456789abcdefgh',SESSION_SECRET:'e2e'};
const server=spawn(process.execPath,['--import','tsx','test/e2e/ads-server.ts'],{env,cwd:new URL('../..',import.meta.url)});server.stderr.on('data',d=>process.stderr.write(d));
const token=await new Promise((ok,no)=>{server.on('exit',c=>no(Error('server '+c)));server.stdout.on('data',d=>{const m=String(d).match(/TOKEN (\S+)/);if(m)ok(m[1]);});});
const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});let renderer;
try{
 const c=await browser.newContext(devices['iPhone 13']);await c.addInitScript(t=>localStorage.setItem('cr_studio_token',t),token);await c.route(u=>!u.href.startsWith(SITE)&&u.protocol!=='blob:',r=>r.abort());const p=await c.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const shot=async n=>{if(SHOTS)await p.screenshot({path:`${SHOTS}/${n}.png`,fullPage:true});};
 await p.goto(SITE+'/#/new');await p.getByLabel('اسم المنتج').first().fill('واقي أسنان ليلي');await p.getByLabel('عدد الفيديوهات (1-100)').fill('8');await p.getByRole('button',{name:'ابدأ البحث'}).click();await p.waitForURL(/results/);await p.getByText('اكتملت').first().waitFor();
 await p.getByRole('link',{name:'الإعلانات',exact:true}).click();await p.getByLabel('رابط المنتج على أمازون').fill('https://www.amazon.com/dp/B000000001');
 const pasted=[['Loud','The grinding noise was so loud I could not sleep.',2],['Hurts','Very uncomfortable and it hurts on the first night.',2],['Too big','It was too big for my mouth and does not fit.',3],['Broke','I chewed through one and it broke after a month.',1],['Easy','Easy to use and easy to clean in the morning.',5]].map(([t,b,n],i)=>`TEST Buyer ${i}\n${n}.0 out of 5 stars TEST: ${t}\nReviewed in the United States on December ${i+1}, 2026\nVerified Purchase\n${b}\nHelpful\nReport`).join('\n');
 await p.getByLabel('الصق الريفيوهات').fill(pasted);await p.getByLabel('ليا حق أستخدم').check();await shot('0-reviews');await p.getByRole('button',{name:'ضيف واكتب السكريبتات'}).click();await p.getByText('عندك 5 ريفيوهات').waitFor();await p.getByText('مبني على مشكلة').first().waitFor();assert.equal(await p.getByText('السكريبت كامل').count(),5);assert.equal(await p.getByText(/عشان السكريبتات تستخدمهم/).count(),0);
 assert(await p.getByRole('button',{name:'اعمل مونتاج للخمسة'}).isDisabled());assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await shot('1-scripts');
 await p.getByRole('link',{name:'النتائج',exact:true}).click();await p.getByText('8 من 8').waitFor();await p.getByRole('link',{name:'الإعلانات',exact:true}).click();await p.getByText('مبني على مشكلة').first().waitFor();
 const boxes=p.getByLabel('معايا إذن صاحبه');assert.equal(await boxes.evaluateAll(l=>l.filter(x=>x.checked).length),0);for(let i=0;i<5;i++)await boxes.nth(i).check();
 await p.getByLabel('مين وافق؟').fill('بيانات اختبار');await p.getByLabel('إيه اللي يثبت؟').fill('مفيش إذن حقيقي، فيديوهات مولدة للاختبار');await p.getByRole('button',{name:'تأكيد الإذن لـ 5 فيديو'}).click();await p.getByText('إذن من بيانات اختبار').nth(4).waitFor();await shot('2-permission');
 await p.getByRole('button',{name:'اعمل مونتاج للخمسة'}).click();await p.getByText('في الانتظار').nth(4).waitFor();
 renderer=spawn('npm',['run','-s','worker'],{cwd:new URL('../../../ads',import.meta.url),env:{...process.env,SITE_URL:SITE,RENDER_TOKEN:env.RENDER_TOKEN},stdio:'inherit'});const ended=new Promise(r=>renderer.on('exit',r));
 await p.getByText(/المونتاج \d+%/).first().waitFor({timeout:180000});await shot('3-rendering');assert.equal(await ended,0);
 await p.getByText('جاهز للمراجعة').nth(4).waitFor({timeout:20000});const video=p.locator('video[src*="/api/render/file"]');assert.equal(await video.count(),5);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await shot('4-ready');
 const files=fs.readdirSync(env.ADS_DIR);assert.equal(files.length,5);if(process.env.KEEP)for(const [i,f]of files.entries())fs.copyFileSync(path.join(env.ADS_DIR,f),path.join(process.env.KEEP,`${i}.mp4`));
 p.on('dialog',d=>d.accept());await p.getByRole('button',{name:'سحب الإذن'}).first().click();await p.getByText('اتوقف: إذن فيديو فيه اتسحب').first().waitFor();assert.deepEqual(errors,[]);console.log('product to five finished ads on a phone; withdrawing a permission withdraws its ads');
}finally{renderer?.kill();await browser.close();server.removeAllListeners('exit');server.kill();fs.rmSync(dir,{recursive:true,force:true});}

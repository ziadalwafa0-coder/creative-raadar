/**
 * Acceptance: start a job from the page, close the browser, kill the server mid-job, start it again,
 * and open the project from a different (phone) session. Needs DATABASE_URL, a built dist/ served on SITE, and Playwright.
 */
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium,devices}=createRequire(import.meta.url)('playwright');
const SITE=process.env.SITE||'http://127.0.0.1:5173',SHOTS=process.env.SHOTS;const env={...process.env,PORT:'4320',SESSION_SECRET:'e2e-secret'};
const boot=extra=>new Promise((ok,no)=>{const p=spawn(process.execPath,['--import','tsx','test/e2e/server.ts'],{env:{...env,...extra},cwd:new URL('../..',import.meta.url)});p.stderr.on('data',d=>process.stderr.write(d));p.on('exit',c=>no(Error('server exited '+c)));p.stdout.on('data',d=>{const m=String(d).match(/TOKEN (\S+) (\S+)/);if(m)ok({p,token:m[1],other:m[2]});});});
const kill=(s,signal='SIGKILL')=>new Promise(r=>{s.p.removeAllListeners('exit');s.p.on('exit',r);s.p.kill(signal);});
const api=async(token,path)=>(await fetch('http://127.0.0.1:4320/api/studio'+path,{headers:{authorization:'Bearer '+token}})).json();
const wait=async(check,ms=60000)=>{const end=Date.now()+ms;for(;;){const v=await check();if(v)return v;if(Date.now()>end)throw Error('timeout');await new Promise(r=>setTimeout(r,200));}};
let server=await boot();const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
const open=async(token,options={})=>{const c=await browser.newContext({ignoreHTTPSErrors:true,...(process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY,bypass:'127.0.0.1'}}:{}),...options});await c.addInitScript(t=>localStorage.setItem('cr_studio_token',t),token);
 await c.route('https://m.media-amazon.com/**',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240"><rect width="320" height="240" fill="#c8d5cf"/><text x="160" y="125" text-anchor="middle" font-size="20" fill="#345">TEST IMAGE</text></svg>'}));
 const page=await c.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));return {c,page,errors};};
const shot=async(page,name)=>{if(SHOTS){await page.waitForTimeout(400);await page.screenshot({path:`${SHOTS}/${name}.png`,fullPage:true});}};
try{
 const a=await open(server.token,{viewport:{width:1280,height:900}});await a.page.goto(SITE+'/#/new');
 await a.page.getByLabel('اسم المنتج').first().fill('جزامة ٩ دور بغطاء');await a.page.getByLabel('عدد الفيديوهات (1-50)').fill('16');await a.page.getByLabel('عدد الصور (1-50)').fill('6');await shot(a.page,'1-new');
 const started=Date.now();await a.page.getByRole('button',{name:'ابدأ البحث'}).click();await a.page.waitForURL(/project\/.*results/);const returned=Date.now()-started;const project=a.page.url().match(/project\/([^/]+)/)[1];
 await a.page.getByText('المهمة تعمل على السيرفر').waitFor();assert.deepEqual(a.errors,[]);await a.c.close();console.log(`job created in ${returned} ms; browser closed`);
 const job=(await api(server.token,'/projects/'+project)).jobs[0];
 const mid=await wait(async()=>{const r=await api(server.token,'/jobs/'+job.id);return r.job.progress.videos>=4&&r.job;});assert(!mid.finished_at);await kill(server);console.log(`server killed at ${mid.progress.videos} videos, status ${mid.status}`);
 server=await boot();
 const end=await wait(async()=>{const r=await api(server.token,'/jobs/'+job.id);return r.job.finished_at&&r.job;});const {media,products}=await api(server.token,`/jobs/${job.id}/results`);
 assert.equal(end.status,'completed');assert.equal(end.crashes,1);assert.equal(new Set(media.map(m=>m.media_key)).size,media.length);assert.equal(media.filter(m=>m.kind==='video').length,16);assert.equal(media.filter(m=>m.kind==='image').length,6);assert(media.every(m=>['B0TEST0001','B0TEST0002'].includes(m.asin)));
 assert.equal(products.find(p=>p.asin==='B0TEST0003').match_class,'rejected');console.log(`resumed and completed: ${media.length} items, 0 duplicates, crashes=${end.crashes}`);
 const b=await open(server.token,devices['iPhone 13']);await b.page.goto(SITE);await b.page.getByText('جزامة ٩ دور بغطاء').first().click();await b.page.getByText('اكتملت').first().waitFor();await b.page.getByText('منتجات تحتاج تأكيدك').waitFor();
 assert.equal(await b.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'no sideways scroll on a phone');await shot(b.page,'2-results-phone');
 await b.page.getByRole('button',{name:'أضف للمراجع'}).first().click();await b.page.getByRole('button',{name:'في المراجع'}).waitFor();
 for(const [t,n]of [['تحليل المراجعات','3-insights-phone'],['Creative Factory','4-factory-phone'],['التجارب','5-experiments-phone']]){await b.page.getByRole('link',{name:t}).click();await b.page.waitForTimeout(500);if(t==='Creative Factory'){await b.page.getByRole('button',{name:'أنشئ الأفكار والسكريبتات'}).click();await b.page.getByText('خمس أفكار مختلفة').waitFor();}assert.equal(await b.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,t);await shot(b.page,n);}
 assert.deepEqual(b.errors,[]);await b.c.close();
 const w=await open(server.token,{viewport:{width:1280,height:900}});await w.page.goto(SITE);await w.page.getByText('مشاريعك').waitFor();await shot(w.page,'6-dashboard');for(const [k,n]of [['results','7-results'],['insights','8-insights'],['factory','9-factory']]){await w.page.goto(`${SITE}/#/project/${project}/${k}`);await w.page.waitForTimeout(900);await shot(w.page,n);}await w.c.close();
 const o=await open(server.other);await o.page.goto(`${SITE}/#/project/${project}/results`);await o.page.getByText('المشروع غير موجود').waitFor();await o.c.close();console.log('another user cannot open the project');
 await kill(server,'SIGTERM').catch(()=>{});server=await boot({E2E_SOURCE:'direct'});
 const d=await open(server.token,{viewport:{width:1280,height:900}});await d.page.goto(SITE+'/#/new');await d.page.getByText('الجمع التلقائي من').waitFor();await d.page.getByLabel('اسم المنتج').first().fill('Water Flosser');await d.page.getByRole('button',{name:'ابدأ البحث'}).click();await d.page.getByText('المصدر محجوب').first().waitFor();
 await d.page.getByLabel('الصق المراجعات').fill('5 - Easy to use and very quiet. Great for travel.\n\n2 - It leaks a lot and the battery died after a month.\n\n4 - سهل الاستخدام بس صوته عالي');await d.page.getByLabel('رقم المنتج ASIN').fill('B0TEST0009');await d.page.getByLabel('لدي حق استخدام').check();await shot(d.page,'10-blocked-import');await d.page.getByRole('button',{name:'استيراد وتحليل'}).click();await d.page.getByText('اكتملت').first().waitFor();
 await d.page.getByRole('link',{name:'تحليل المراجعات'}).click();await d.page.getByText('الزوايا الإعلانية').waitFor();assert.deepEqual(d.errors,[]);await shot(d.page,'11-import-insights');await d.c.close();console.log('blocked source shown; authorized import analysed');
 await kill(server,'SIGTERM').catch(()=>{});server=await boot({E2E_SOURCE:'pages'});
 const g=await open(server.token,{viewport:{width:1280,height:900}});await g.page.goto(SITE+'/#/new');await g.page.getByLabel('اسم المنتج').first().fill('واقي أسنان ليلي');await g.page.getByLabel('المتجر').selectOption('amazon.co.uk');await g.page.getByRole('checkbox',{name:'كندا'}).check();await g.page.getByLabel('درجة التطابق المقبولة').selectOption('similar');await g.page.getByLabel('المطلوب').selectOption('videos');await g.page.getByLabel('عدد الفيديوهات (1-50)').fill('30');await shot(g.page,'12-new-markets');
 await g.page.getByRole('button',{name:'ابدأ البحث'}).click();await g.page.waitForURL(/project\/.*results/);const guard=g.page.url().match(/project\/([^/]+)/)[1];await g.c.close();
 const run=(await api(server.token,'/projects/'+guard)).jobs[0];await wait(async()=>(await api(server.token,'/jobs/'+run.id)).job.progress.videos>=6);await kill(server);server=await boot({E2E_SOURCE:'pages'});
 const last=await wait(async()=>{const r=await api(server.token,'/jobs/'+run.id);return r.job.finished_at&&r.job;});const got=(await api(server.token,`/jobs/${run.id}/results`)).media;
 assert.equal(last.status,'partial');assert.equal(last.crashes,1);assert.equal(got.length,24);assert.equal(new Set(got.map(m=>m.review_id)).size,24);assert.equal(new Set(got.map(m=>m.marketplace)).size,2);assert.equal(last.progress.unclassified>=16,true);console.log('page parser across two marketplaces, killed and resumed: 24 of 30, 0 duplicates');
 const v=await open(server.token,devices['iPhone 13']);await v.page.goto(`${SITE}/#/project/${guard}/results`);await v.page.getByText('24 من 30').first().waitFor();await v.page.getByLabel('المتجر').selectOption('amazon.ca');await v.page.getByText('(8)').waitFor();
 const [file]=await Promise.all([v.page.waitForEvent('download'),v.page.getByRole('button',{name:'CSV'}).click()]);assert.equal(file.suggestedFilename(),'creative-radaar-results.csv');
 assert.equal(await v.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'phone width with filters');await v.page.evaluate(()=>scrollTo(0,0));if(SHOTS)await v.page.screenshot({path:SHOTS+'/13-guard-phone.png'});assert.deepEqual(v.errors,[]);await v.c.close();
 const z=await open(server.token,{viewport:{width:1280,height:900},deviceScaleFactor:2});await z.page.goto(`${SITE}/#/project/${guard}/results`);await z.page.getByText('24 من 30').first().waitFor();if(SHOTS){await z.page.waitForTimeout(500);await z.page.screenshot({path:SHOTS+'/14-guard.png'});}await z.c.close();
 console.log('PASS');
}finally{await browser.close();await kill(server).catch(()=>{});}

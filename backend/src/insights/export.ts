import type {Brief} from './factory.ts';
import type {Insight} from './mine.ts';
import type {Angle} from './angles.ts';
export interface Report {project:string;product:any;generatedAt:string;job:any;insights:Insight[];angles:Angle[];briefs:Brief[];media:any[];experiments:any[]}
const names:Record<string,string>={pain:'المشاكل المتكررة',benefit:'المزايا التي ذكرها المشترون',desire:'ما يريده المشترون',motivation:'أسباب الشراء',objection:'الاعتراضات',situation:'مواقف الاستخدام',hook:'عناوين وافتتاحيات',format:'صيغ الفيديو',demo:'طرق العرض',camera:'زوايا التصوير',gap:'فرص لم تُستغل'};
const basis={source:'مذكور في المراجعات',tag:'من ملاحظاتك بعد المشاهدة',inference:'استنتاج تسويقي'};
const line=(v:unknown)=>String(v??'').replace(/\s+/g,' ').trim();

export function toMarkdown(r:Report):string {
 const o:string[]=[`# ${line(r.project)}`,'',`تاريخ التقرير: ${r.generatedAt.slice(0,10)}`,`المنتج: ${line(r.product?.name)} / ${line(r.product?.searchQuery)}`,''];
 o.push('> المقتبسات مأخوذة من مراجعات المصدر. الزوايا والرسائل استنتاج تسويقي، والفرضيات تحتاج اختبارًا. وجود فيديو على أمازون لا يعني أنه إعلان ناجح.','');
 if(r.job)o.push('## حالة الجمع','',`الحالة: ${r.job.status}${r.job.reason?`، ${line(r.job.reason)}`:''}`,'');
 for(const kind of Object.keys(names)){
  const list=r.insights.filter(i=>i.kind===kind);if(!list.length)continue;o.push(`## ${names[kind]}`,'');
  for(const i of list){o.push(`- **${line(i.label)}** (${i.mentions}، ${basis[i.basis]})`);for(const e of i.evidence.slice(0,2))o.push(`  - «${line(e.quote)}»${e.rating?`، تقييم ${e.rating}`:''}، [المصدر](${e.url})`);}o.push('');
 }
 if(r.angles.length){o.push('## الزوايا الإعلانية','');for(const a of r.angles)o.push(`### ${line(a.title)}`,'',`- الشخصية: ${a.persona}`,`- مستوى الوعي: ${a.awareness}`,`- المشكلة: ${a.problem}`,`- الرسالة: ${a.message}`,`- الافتتاحية: ${a.hook}`,`- الاتجاه البصري: ${a.visual}`,`- الاستنتاج: ${a.inference}`,`- الفرضية: ${a.hypothesis}`,`- تأكد قبل النشر: ${a.check}`,...a.evidence.slice(0,3).map(e=>`- الدليل: «${line(e.quote)}» [المصدر](${e.url})`),'');}
 const of=(k:string)=>r.briefs.filter(b=>b.kind===k).map(b=>b.payload);
 if(of('hook').length)o.push('## الافتتاحيات','',...of('hook').map((h,i)=>`${i+1}. ${h.text}`),'');
 if(of('concept').length)o.push('## الأفكار','',...of('concept').flatMap(c=>[`### ${c.title}`,'',c.idea,'',`الافتتاحية: ${c.hook}`,'']));
 const cell=(v:unknown)=>line(v).replace(/\|/g,'/');
 for(const s of of('script'))o.push(`## سكريبت: ${s.title}`,'',`${s.duration}. ${s.note}`,'','| الوقت | اللقطة | المشهد | الصوت | النص |','|---|---|---|---|---|',...s.scenes.map((x:any)=>`| ${[x.time,x.shot,x.visual,x.voice,x.text].map(cell).join(' | ')} |`),'');
 for(const s of of('static'))o.push(`## ${s.title}`,'',`- العنوان: ${s.headline}`,`- السطر الثاني: ${s.sub}`,...s.ratios.map((x:string)=>`- توزيع ${x}: ${s.layout[x]}`),'');
 for(const k of ['image_prompt','video_prompt','assistant_prompt'])for(const p of of(k))o.push(`## Prompt: ${p.title}`,'','```text',p.prompt,'```','');
 if(r.experiments.length)o.push('## سجل التجارب','',...r.experiments.map(e=>`- ${line(e.name)} (${e.status}): ${line(e.hypothesis)}${e.learning?` / ما تعلمناه: ${line(e.learning)}`:''}`),'');
 if(r.media.length)o.push('## المراجع','','كل مرجع للاطلاع فقط ما لم يُذكر غير ذلك.','',...r.media.map(m=>`- ${m.kind==='video'?'فيديو':'صورة'} ${m.asin}${m.review_id?` / ${m.review_id}`:''}: ${m.source_url} (${m.rights})`),'');
 return o.join('\n');
}
/** Leading =,+,-,@ would run as a formula when the file is opened in a spreadsheet. */
const csv=(v:unknown)=>{const s=line(v);return `"${(/^[=+\-@]/.test(s)?"'"+s:s).replace(/"/g,'""')}"`;};
export function toCsv(media:any[]):string {
 const cols=['kind','marketplace','asin','product_title','product_url','product_image','review_id','title','rating','review_date','source_url','url','match_class','match_score','playback_status','http_status','content_type','rights'];
 return '\ufeff'+[cols.join(','),...media.map(m=>cols.map(c=>csv(m[c])).join(','))].join('\r\n');
}

const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const link=(url:unknown,label:string)=>/^https:\/\//.test(String(url))?`<a href="${esc(url)}" rel="noreferrer">${esc(label)}</a>`:'';
const level:Record<string,string>={exact:'تطابق تام',close:'تطابق قريب',unverified:'مشابه، لم نتأكد',related:'مشابه وليس نفسه'};
/** Links and facts only: no copied video, no reviewer name. */
export function resultsHtml(name:string,job:any,media:any[]):string {
 const videos=media.filter(m=>m.kind==='video').length;
 return `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(name)}</title><style>body{font:16px/1.7 system-ui,sans-serif;margin:24px;color:#1d2b27}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d3ddd8;padding:8px;text-align:right;vertical-align:top}th{background:#eef3f0}div{overflow-x:auto}</style>
<h1>${esc(name)}</h1><p>فيديوهات العملاء المثبتة: ${videos}${job.want_videos?` من ${job.want_videos} مطلوبة`:''}. الروابط للاطلاع، ولا يُستخدم أي فيديو في إعلان بدون ترخيص.</p>${job.reason?`<p>${esc(job.reason)}</p>`:''}
<div><table><thead><tr><th>النوع</th><th>المنتج</th><th>المتجر</th><th>ASIN</th><th>رقم المراجعة</th><th>التطابق</th><th>الروابط</th><th>فحص الملف</th></tr></thead><tbody>
${media.map(m=>`<tr><td>${m.kind==='video'?'فيديو':'صورة'}</td><td>${esc(m.product_title)}</td><td>${esc(m.marketplace)}</td><td>${esc(m.asin)}</td><td>${esc(m.review_id)}</td><td>${level[m.match_class]||''} (${m.match_score})</td><td>${link(m.source_url,'المراجعة')} ${link(m.url,'الملف')}</td><td>${m.playback_status==='playable'?'ملف ميديا صحيح':'لم يتأكد'}${m.http_status?`، HTTP ${m.http_status}`:''}</td></tr>`).join('\n')}
</tbody></table></div></html>`;
}

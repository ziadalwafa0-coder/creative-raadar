import type {ProductProfile} from '../product/profile.ts';
import type {Angle} from './angles.ts';

export type BriefKind='hook'|'concept'|'script'|'storyboard'|'static'|'image_prompt'|'video_prompt'|'assistant_prompt';
export interface Brief {kind:BriefKind;payload:Record<string,any>}
export interface FactoryOptions {hooks:number;ratios:('9:16'|'1:1')[];videoTool:string;name?:string}
interface Scene {time:string;shot:string;visual:string;voice:string;text:string}

const formats=[
 {id:'ugc',label:'UGC: تجربة أول استخدام',idea:(a:Angle,n:string)=>`شخص عادي يفتح ${n} لأول مرة ويختبر نقطة واحدة فقط: ${a.title.replace(/^[^:]+: /,'')}. رد الفعل يُصوّر من أول محاولة.`},
 {id:'problem',label:'مشكلة ثم حل',idea:(a:Angle)=>`نبدأ من الموقف نفسه: ${a.problem}. المنتج يدخل بعد ثالث ثانية ويحل الموقف في نفس المكان.`},
 {id:'demo',label:'عرض عملي بلقطة واحدة',idea:(a:Angle)=>`${a.visual}. من غير كلام في أول 5 ثوانٍ، والنتيجة هي الرسالة.`},
 {id:'objection',label:'رد على اعتراض',idea:(a:Angle)=>`تعليق مكتوب على الشاشة يعبّر عن الاعتراض، والرد عليه يكون اختبارًا قدام الكاميرا لا كلامًا: ${a.visual}.`},
 {id:'compare',label:'الطريقة القديمة مقابل الجديدة',idea:(a:Angle,n:string)=>`شاشة مقسومة: نفس المهمة بالطريقة المعتادة وبـ${n}، بنفس البداية ومن غير تسريع. التركيز على ${a.title.replace(/^[^:]+: /,'')}.`},
];
const label=(a:Angle)=>a.title.replace(/^[^:]+: /,'');

function script(kind:'ugc'|'demo'|'problem',a:Angle,name:string):{title:string;duration:string;scenes:Scene[];note:string}{
 const cta='لو ده اللي بتدور عليه، اطلبه من اللينك وابعتلنا أي سؤال قبل ما تدفع.';
 if(kind==='ugc')return {title:`UGC: ${label(a)}`,duration:'25-30 ثانية',note:'المؤدي يجرّب منتجك فعلًا ويقول رأيه. الجمل بين [ ] تُستبدل بما حدث في التصوير، ولا تُقدَّم كرأي عميل على أمازون.',scenes:[
  {time:'0-3',shot:'سيلفي قريب، إضاءة شباك',visual:'المؤدي ماسك المنتج لسه في الكرتونة',voice:a.hook,text:a.hook},
  {time:'3-8',shot:'سيلفي متوسط',visual:'المؤدي يشرح الموقف في مكانه الطبيعي',voice:`بصراحة ${a.problem.replace(/^(?:خايف|حد)/,m=>m==='خايف'?'كنت خايف':m)}. فقلت أجرب قدامكم.`,text:label(a)},
  {time:'8-18',shot:'لقطة من فوق ثم قريبة',visual:a.visual,voice:'بصوا كده.. ده من غير قطع. [صف اللي حصل بالظبط]',text:'تجربة حقيقية من غير قطع'},
  {time:'18-24',shot:'سيلفي',visual:'المؤدي يعرض النتيجة',voice:'اللي عجبني [ميزة شفتها بنفسك]، واللي لازم تعرفه قبل ما تشتري [ملاحظة صادقة].',text:'رأيي بعد التجربة'},
  {time:'24-30',shot:'المنتج في مكانه',visual:`${name} ومعاه السعر والتوصيل`,voice:cta,text:'السعر الحقيقي + التوصيل'}]};
 if(kind==='demo')return {title:`عرض المنتج: ${label(a)}`,duration:'20 ثانية',note:'يعمل من غير صوت؛ كل معلومة مكتوبة على الشاشة.',scenes:[
  {time:'0-2',shot:'لقطة قريبة جدًا',visual:'لحظة النتيجة نفسها قبل أي مقدمة',voice:'(صوت المنتج الطبيعي)',text:a.hook},
  {time:'2-6',shot:'من فوق',visual:'تجهيز المنتج، كل خطوة في لقطة',voice:'أول حاجة تجهزه كده.',text:'1. التجهيز'},
  {time:'6-14',shot:'ثابتة من الجنب، لقطة واحدة',visual:a.visual,voice:'وبعدين سيبوه يشتغل وبصوا على النتيجة.',text:'2. التجربة'},
  {time:'14-17',shot:'ماكرو',visual:'تفصيلة تثبت النقطة',voice:a.message+'.',text:label(a)},
  {time:'17-20',shot:'المنتج كامل',visual:'المنتج ومقاسه الحقيقي',voice:cta,text:'اطلب من اللينك'}]};
 return {title:`مشكلة وحل: ${label(a)}`,duration:'20-25 ثانية',note:'المشكلة تتصوّر بشكل واقعي من غير مبالغة.',scenes:[
  {time:'0-3',shot:'متوسطة، كاميرا في الإيد',visual:`الموقف نفسه: ${a.problem}`,voice:a.hooks[1]||a.hook,text:a.hooks[1]||a.hook},
  {time:'3-7',shot:'قريبة',visual:'المحاولة بالطريقة المعتادة وما يضايق فيها',voice:'كل مرة نفس الحكاية، وبنقول المرة الجاية هتبقى أحسن.',text:'نفس المشكلة كل مرة'},
  {time:'7-10',shot:'دخول المنتج في الكادر',visual:`${name} يتحط مكان الحل القديم`,voice:`فجربنا ${name}.`,text:name},
  {time:'10-19',shot:'لقطة واحدة متصلة',visual:a.visual,voice:'شوفوا الفرق بنفسكم. [اذكر النتيجة اللي ظهرت]',text:a.message},
  {time:'19-25',shot:'النتيجة ثم المنتج',visual:'المكان بعد الاستخدام',voice:cta,text:'اطلب من اللينك'}]};
}

/** Original briefs built from the selected angles. It uses the topics buyers raised, never their footage or their wording. */
export function produce(profile:ProductProfile,angles:Angle[],options:FactoryOptions):Brief[] {
 if(!angles.length)throw Error('no angles');
 const name=options.name||(profile.name&&!/^[A-Z0-9]{10}$/.test(profile.name)?profile.name:profile.searchQuery);
 const out:Brief[]=[];const at=(i:number)=>angles[i%angles.length];
 const pool=[0,1,2].flatMap(i=>angles.map(a=>({angle:a.key,title:a.title,text:a.hooks[i],check:a.check}))).filter(h=>h.text);
 const generic=[`${name}: أهم سؤال بيتسأل قبل الشراء`,`قبل ما تطلب ${name}، شوف الاختبار ده`,`${name} في بيت عادي مش في استوديو`,`3 حاجات اعرفها قبل ما تشتري ${name}`,`سألتوا عن ${name}.. فجربته قدامكم`].map(text=>({angle:angles[0].key,title:'افتتاحية عامة',text,check:'جاوب في الفيديو على السؤال اللي بدأت بيه'}));
 const hooks=[...pool,...generic].slice(0,options.hooks);
 for(const h of hooks)out.push({kind:'hook',payload:h});
 formats.forEach((f,i)=>{const a=at(i);out.push({kind:'concept',payload:{format:f.label,title:`${f.label} / ${label(a)}`,idea:f.idea(a,name),persona:a.persona,awareness:a.awareness,message:a.message,hook:a.hooks[i%a.hooks.length],visual:a.visual,check:a.check,hypothesis:a.hypothesis,angle:a.key}});});
 const scripts=[script('ugc',at(0),name),script('demo',at(1),name),script('problem',at(2),name)];
 scripts.forEach((s,i)=>{
  out.push({kind:'script',payload:{...s,angle:at(i).key,check:at(i).check}});
  out.push({kind:'storyboard',payload:{title:s.title,ratio:options.ratios[0],angle:at(i).key,shots:s.scenes.map((x,n)=>({n:n+1,time:x.time,shot:x.shot,visual:x.visual,text:x.text,props:n?'المنتج':'المنتج + الكرتونة',sound:'صوت طبيعي من غير موسيقى محمية'}))}});
 });
 const look:Record<string,string>={'9:16':'vertical 9:16, subject centred, keep the top 15% and bottom 20% free of text','1:1':'square 1:1, product fills about 60% of the frame'};
 const english=profile.searchQuery||name;
 angles.slice(0,3).forEach(a=>{
  out.push({kind:'static',payload:{title:`إعلان ثابت: ${label(a)}`,angle:a.key,headline:a.hook,sub:a.message,cta:'اطلب الآن',layout:{'9:16':'العنوان أعلى الثلث الأول، المنتج في المنتصف، السعر والزر فوق آخر 20٪ من الشاشة','1:1':'المنتج يمين، العنوان في سطرين على اليسار، شريط سعر أسفل الصورة'},visual:a.visual,ratios:options.ratios,check:a.check}});
  for(const ratio of options.ratios)out.push({kind:'image_prompt',payload:{title:`صورة ${ratio}: ${label(a)}`,angle:a.key,ratio,prompt:`Use my attached product photo as the only product reference; keep its exact shape, colour and parts. Photorealistic advertising photo of the ${english} in a real, lived-in Egyptian home, natural window light, ${look[ratio]}. Scene shows: ${a.visual}. Do not add logos, badges, star ratings, customer names, before/after claims or any text. Leave clean space for an Arabic headline that I will add later: «${a.hook}».`}});
 });
 scripts.forEach((s,i)=>out.push({kind:'video_prompt',payload:{title:`${s.title}`,angle:at(i).key,ratio:options.ratios[0],tool:options.videoTool,prompt:[`Create an original ${s.duration.replace(' ثانية','')} second ${options.ratios[0]} product video for ${options.videoTool}. Product: ${english}. Use only my attached product photos as reference; do not change its shape, colour or parts.`,...s.scenes.map(x=>`[${x.time}s] ${x.shot}: ${x.visual}. On-screen Arabic text: «${x.text}». Egyptian Arabic voice-over: «${x.voice}»`),'Natural room sound only, no copyrighted music. No fake reviews, no star ratings, no exaggerated results.'].join('\n')}}));
 out.push({kind:'assistant_prompt',payload:{title:'طلب جاهز لتطوير النصوص في Gemini أو أي مساعد',prompt:[`أنت كاتب إعلانات أداء بالعامية المصرية. المنتج: ${name}${profile.keyFeatures.length?` (${profile.keyFeatures.join('، ')})`:''}.`,'هذه ملاحظات عامة من مراجعات مشترين. استخدم الموضوع فقط، ولا تنقل كلام أي عميل ولا تدّعِ أنه عميلنا:',...angles.map(a=>`- ${a.title}: ذُكرت كمشكلة ${a.mentions.pain} مرة وكميزة ${a.mentions.benefit} مرة. الرسالة المقترحة: ${a.message}. تنبيه: ${a.check}.`),'المطلوب: 10 افتتاحيات مختلفة لا تتجاوز 10 كلمات، ثم 3 سكريبتات 25 ثانية بصيغة جدول (الوقت، اللقطة، الصوت، النص). لا تذكر أرقامًا أو ضمانات غير موجودة هنا.'].join('\n')}});
 return out;
}

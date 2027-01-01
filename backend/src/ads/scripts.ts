import type {ProductProfile} from '../product/profile.ts';
import type {Angle} from '../insights/angles.ts';
import {familyLines,lines,type Lines} from './copy.ts';
import type {Evidence} from '../insights/mine.ts';
import type {Scene,Script} from './schema.ts';

/** Five ways to open and order an ad, so two ads on the same topic are still two different tests. */
type Shape='problem'|'objection'|'demo'|'compare'|'two';
const shapes:{id:Shape;label:string}[]=[{id:'problem',label:'المشكلة الأول'},{id:'objection',label:'رد على تردد'},{id:'demo',label:'تجربة من غير مقدمات'},{id:'compare',label:'القديم مقابل الجديد'},{id:'two',label:'حاجتين قبل ما تشتري'}];
/** Too long a name slows every scene it is said in. */
const spoken=(name:string)=>name.split(/\s+/).slice(0,4).join(' ');

export function writeScripts(profile:ProductProfile,angles:(Angle&{id?:string})[],given?:string,complaints:Map<string,Evidence[]>=new Map()):Script[] {
 const family=profile.family&&familyLines[profile.family]||{};
 const label=(a:Angle)=>family[a.key]?.label||a.title.replace(/^[^:]+: /,'');
 const name=spoken(given||(profile.name&&!/^[A-Z0-9]{10}$/.test(profile.name)?profile.name:profile.searchQuery)||'المنتج');
 // What buyers complain about most comes first; praise fills in only after the complaints run out.
 const usable=[...angles].sort((x,y)=>(y.mentions?.pain||0)-(x.mentions?.pain||0)||(y.mentions?.benefit||0)-(x.mentions?.benefit||0)).map(a=>({a,l:family[a.key]||lines[a.key]})).filter((x):x is {a:Angle;l:Lines}=>Boolean(x.l));if(!usable.length)return [];
 const based=(a:Angle):Script['based']=>{const on=a.mentions?.pain?'pain':'praise';const quotes=(on==='pain'?complaints.get(a.key):undefined)||a.evidence||[];return {on,topic:label(a),buyers:a.mentions?.[on==='pain'?'pain':'benefit']||0,quotes:quotes.slice(0,3).map(({quote,rating,url})=>({quote,rating,url}))};};
 return shapes.map((shape,i)=>{
  const {a,l}=usable[i%usable.length];const other=usable.length>1?usable[(i+1)%usable.length]:undefined;const again=i>=usable.length;
  const hook=(l.hook&&!again?l.hook:a.hooks[Math.floor(i/usable.length)%a.hooks.length]||a.hook);
  const s=(visual:string,voice:string,want:string[],extra:Partial<Scene>={}):Scene=>({shot:extra.reveal?'المنتج في الإيد':'قريبة',visual,film:visual,voice,text:'',want,loud:l.loud,...extra});
  const open=s(l.film[0],hook,l.bad,{text:label(a),shot:'متوسطة'});
  const pain=s(l.film[0],l.pain,l.bad),show=s(l.film[1],l.show,l.good),proof=s(l.film[2],l.proof,l.good);
  const reveal=(voice=`ده ${name}.`)=>s(`${name} في إيدك قدام الكاميرا`,voice,l.good,{reveal:true});
  const close=s(`${name} في مكانه الطبيعي`,i===1?'لسه عندك سؤال؟ ابعتهولنا قبل ما تطلب.':'اطلبه من اللينك، واسألنا قبلها.',l.good,{text:'اطلبه من اللينك'});
  const scenes:Scene[]=shape.id==='problem'?[open,pain,reveal(),show,proof,close]
   :shape.id==='objection'?[{...open,voice:l.hook&&!again?l.hook:`«${a.doubt}»`,text:'أكتر حاجة بتوقّفك'},s(l.film[0],'كلام معقول. خلينا نشوف.',l.bad),{...reveal(),voice:`ده ${name}. ${l.show}`},proof,close]
   :shape.id==='demo'?[{...show,voice:hook,text:label(a),shot:'قريبة جدًا'},reveal(),show,proof,close]
   :shape.id==='compare'?[{...pain,text:'الطريقة القديمة'},s(l.film[0],'ونقول المرة الجاية هتبقى أحسن.',l.bad),{...reveal(`وده ${name}.`)},show,proof,close]
   :[{...open,voice:`قبل ما تشتري ${name}، بص على ${other?'حاجتين':'حاجة واحدة'}.`,text:'قبل ما تدفع'},reveal(`الأولى: ${label(a)}.`),show,...(other?[s(other.l.film[1],`والتانية: ${label(other.a)}.`,other.l.good,{loud:['والتانية:']}),s(other.l.film[2],other.l.show,other.l.good,{loud:other.l.loud})]:[proof]),close];
  return {id:`${i+1}-${shape.id}-${a.key}`,style:'footage',angle:`${shape.label}: ${label(a)}`,persona:a.persona,title:scenes[0].voice,
   hypothesis:`الافتتاحية «${scenes[0].voice}» توقف التمرير أكتر من باقي الإعلانات لنفس الجمهور. قارن نسبة مشاهدة أول 3 ثواني بعد نفس عدد المشاهدات.${again?' الزاوية مكررة بافتتاحية وترتيب مختلفين لأن المراجعات لم تعطِ زوايا أكثر.':''}`,
   based:based(a),
   confirm:[...new Set([a.check,...(shape.id==='two'&&other?[other.a.check]:[]),'المنتج في الفيديوهات هو نفس اللي هتبعته للعميل'])].filter(Boolean),scenes};
 });
}

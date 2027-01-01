/**
 * What buyers talk about, with the Egyptian copy each topic leads to. The regexes find evidence in reviews;
 * the copy is a marketing suggestion and is always labelled as an inference, never as something a buyer said.
 * {p} is replaced by the product's own name.
 */
export interface Theme {
 id:string;label:string;pos:RegExp;neg:RegExp;
 desire:string;persona:string;problem:string;promise:string;objection:string;
 hooks:string[];visual:string;check:string;
 /** Service issues matter for the offer page but make no advertising angle. */
 operational?:true;
}
export const themes:Theme[]=[
 {id:'assembly',label:'سهولة التركيب',pos:/easy to (?:assemble|put together|set ?up|install)|(?:assembl\w+|setup) (?:was|is) (?:\w+ )?(?:easy|simple|quick)|(?:سهل|سهله|بسيط)[^.]{0,20}(?:تركيب|تجميع)|(?:تركيب|تجميع)[^.]{0,15}(?:سهل|بسيط)/i,neg:/(?:hard|difficult|confusing|frustrating|pain)[^.]{0,25}(?:assembl|put together|set ?up|install)|assembl\w*[^.]{0,20}(?:nightmare|hard|difficult|hours)|(?:صعب|معقد)[^.]{0,20}(?:تركيب|تجميع)|تركيب[^.]{0,15}(?:صعب|متعب)/i,
  desire:'منتج يتركب بسرعة ومن غير فني',persona:'حد بيشتري أونلاين ومش عايز وجع دماغ التركيب',problem:'خايف المنتج يوصله ويفضل في الكرتونة عشان تركيبه صعب',promise:'تركيب {p} بنفسك والاستخدام في نفس اليوم',objection:'تركيبه هياخد وقت ومحتاج حد يساعدني',
  hooks:['استلمت {p}.. نشوف التركيب هياخد كام دقيقة؟','لو آخر حاجة اشتريتها لسه في الكرتونة، شوف دي','من الكرتونة للاستخدام.. من غير ما أكلم حد'],visual:'فتح الكرتونة وتركيب كامل بكاميرا علوية ثابتة مع عداد وقت ظاهر',check:'صوّر التركيب الحقيقي واكتب المدة اللي ظهرت في التصوير فقط'},
 {id:'stability',label:'الثبات والمتانة أثناء الاستخدام',pos:/\b(?:sturdy|stable|solid|steady|doesn'?t (?:wobble|tip))\b|(?:ثابت|متين|جامد)/i,neg:/\b(?:wobbl\w+|flimsy|unstable|tips? over|leans?|shaky|topple\w*)\b|(?:بيتهز|بيهتز|مش ثابت|ضعيف جدا)/i,
  desire:'منتج ثابت يتحمل الاستخدام اليومي',persona:'صاحب بيت بيستخدم المنتج كل يوم',problem:'اشترى حاجة شبهه قبل كده واتهزت أو مالت من أول أسبوع',promise:'اختبار ثبات {p} تحت الحمل قدام عينك',objection:'شكله خفيف وهيتهز',
  hooks:['قبل ما تشتري، اعمل الاختبار ده','حمّلته على الآخر وهزيته.. شوف حصل إيه','أكتر شكوى في المنتجات دي إنها بتتهز. جربت بنفسي'],visual:'اختبار تحميل حقيقي ثم هز خفيف، لقطة ثابتة من الجنب من غير قطع',check:'نفّذ الاختبار على منتجك واذكر الوزن اللي اختبرته فعلًا'},
 {id:'durability',label:'عمر المنتج',pos:/\b(?:durable|well[- ]made|last(?:s|ed) (?:long|for|years)|still (?:works|working|going)|holding up)\b|(?:عمره طويل|لسه شغال|خامه ممتازه|بقالي .{0,15}شغال)/i,neg:/\b(?:broke\w*|stopped working|fell apart|quit working|died|snapped|cracked|ripped|torn?)\b|(?:اتكسر|اتقطع|وقف شغل|بطل يشتغل|خرب|تلف|عطل)/i,
  desire:'حاجة تعيش وما تتغيرش كل شهر',persona:'مشتري اتلسع من منتج رخيص قبل كده',problem:'بيدفع مرتين لأن المنتج الأول ما عاش',promise:'شوف {p} بعد استخدام متكرر',objection:'هيعطل بعد أسبوعين',
  hooks:['المرة اللي فاتت اتكسر مني بعد أسبوعين. المرة دي ركزت على حاجة واحدة','بص على المكان ده قبل ما تشتري أي حاجة من النوع ده','بتشتريه مرة ولا كل شهر؟'],visual:'لقطات قريبة للمفاصل والخياطة أو نقاط الضعف المعروفة، ثم استخدام متكرر',check:'لا تذكر مدة عمر أو ضمان إلا لو موجودة عندك فعلًا'},
 {id:'size',label:'المقاس والسعة',pos:/\b(?:fits? (?:perfect\w*|great|well|nicely|a lot|all|so much)|holds? (?:a lot|so much|all|many|plenty)|perfect size|spacious|roomy|plenty of (?:room|space))\b|(?:مقاسه مناسب|بيشيل كتير|واسع|مساحه كويسه)/i,neg:/\b(?:too (?:small|big|short|tall|narrow|wide)|smaller than|(?:doesn'?t|don'?t|won'?t|didn'?t) (?:fit|hold)|not (?:big|wide|tall|large) enough|tiny)\b|(?:صغير جدا|اصغر من|مش واسع|مقاسه مش|كبير جدا)/i,
  desire:'مقاس يناسب مكانه ويشيل كل اللي محتاجه',persona:'ساكن في شقة مساحتها محدودة',problem:'مش عارف المقاس هيناسب المكان ولا لأ',promise:'شوف {p} بمقاسه الحقيقي قبل ما تطلب',objection:'هيوصل أصغر من الصورة',
  hooks:['الصورة بتخدع.. ده المقاس الحقيقي','قست المكان وقست المنتج. ده اللي طلع','هيشيل قد إيه بجد؟ نعدّ سوا'],visual:'متر قياس على المنتج، وجنبه حاجة معروفة الحجم، ثم ملؤه بالكامل مع العد',check:'اعرض المقاسات الفعلية لمنتجك بالسنتيمتر'},
 {id:'space',label:'توفير المساحة والترتيب',pos:/\b(?:sav(?:es?|ing) (?:\w+ )?space|space[- ]sav\w+|declutter\w*|organi[sz]ed?|tidy|neat(?:ly)?|out of the way)\b|(?:وفر مساحه|موفر للمساحه|مرتب|منظم|نظم)/i,neg:/\btakes? up (?:too much|a lot of|so much)\b|\bbulky\b|(?:واخد مساحه|بياخد مساحه)/i,
  desire:'بيت مرتب من غير ما يخسر مساحة',persona:'أم أو عروسة بترتب بيتها',problem:'الحاجات متكومة ومفيش مكان',promise:'الفوضى كلها في ركن واحد مع {p}',objection:'هياخد مساحة وأنا المكان عندي ضيق',
  hooks:['المكان ده كان كده الصبح.. وبقى كده','نفس الأوضة، نفس الحاجات، ركن واحد اتغير','لو الفوضى دي عندك، بص على الركن ده'],visual:'قبل وبعد لنفس المكان من نفس الزاوية ونفس الإضاءة',check:'صوّر القبل والبعد لنفس المكان فعلًا من غير ما تشيل حاجات'},
 {id:'performance',label:'قوة الأداء والنتيجة',pos:/\b(?:works? (?:great|well|perfect\w*|amazing\w*|wonders|like a charm)|does the job|powerful|effective|gets? (?:\w+ ){0,3}(?:clean|wrinkles? out))\b|(?:شغال (?:كويس|ممتاز|حلو)|نتيجه (?:ممتازه|حلوه|هايله)|قوي جدا|فعال)/i,neg:/\b(?:(?:doesn'?t|does not|didn'?t|did not|won'?t) (?:\w+ )?(?:work|clean|do|heat|remove)|not (?:\w+ )?(?:powerful|effective|strong)|weak|useless|waste of)\b|(?:مش شغال|ضعيف|ملوش لازمه|مفيش نتيجه|مش بينضف)/i,
  desire:'نتيجة تبان من أول استخدام',persona:'حد جرّب حلول تانية ومجابتش نتيجة',problem:'بيتعب ويضيع وقت والنتيجة مش واضحة',promise:'شوف نتيجة {p} قدامك من غير قطع',objection:'هيبقى ضعيف ومش هيعمل اللي في الإعلان',
  hooks:['من غير فلتر ومن غير قطع.. دي النتيجة','جربته على أصعب حاجة عندي','نص كده ونص كده. إنت احكم'],visual:'تجربة على نصف السطح فقط لتظهر المقارنة في نفس الكادر، لقطة واحدة متصلة',check:'لا تسرّع الفيديو أو تقطع أثناء التجربة إلا مع كتابة ذلك'},
 {id:'ease',label:'سهولة الاستخدام',pos:/\b(?:(?:easy|simple|super easy) to (?:use|clean|operate|fill|move|hold)|user[- ]friendly|convenient|handy)\b|(?:سهل (?:الاستخدام|في الاستخدام|الاستعمال)|عملي|مريح في الاستخدام)/i,neg:/\b(?:hard to (?:use|clean|hold|fill|operate|open)|awkward|inconvenient|complicated|cumbersome)\b|(?:صعب الاستخدام|مش عملي|معقد)/i,
  desire:'حاجة تستخدمها من غير تفكير',persona:'حد يومه زحمة وعايز الحل الأسرع',problem:'المهمة الصغيرة دي بتاكل وقته كل يوم',promise:'كل خطوات استخدام {p} قدامك',objection:'هستخدمه مرتين وأركنه',
  hooks:['الحاجة اللي كانت بتاخد مني وقت كل يوم','خطوة.. اتنين.. وخلصت','لو بتعملها بالطريقة القديمة، جرب دي'],visual:'استخدام كامل بيد واحدة من زاوية نظر المستخدم مع ترقيم الخطوات',check:'اعرض كل الخطوات الحقيقية من غير ما تخفي خطوة'},
 {id:'portable',label:'الوزن وسهولة الحمل',pos:/\b(?:light ?weight|compact|portable|(?:perfect|great|good) for travel\w*|fits in (?:my|a|the) (?:\w+ )?(?:bag|suitcase|luggage|purse|carry))\b|(?:خفيف|صغير وعملي|مناسب للسفر|بيدخل (?:في )?الشنطه)/i,neg:/\b(?:too heavy|(?:very|so|really) heavy|not portable)\b|(?:تقيل|ثقيل)/i,
  desire:'ياخد المنتج معاه في أي مكان',persona:'مسافر أو طالب مغترب',problem:'محتاج المنتج برا البيت ومش هيشيل حاجة كبيرة',promise:'شوف حجم {p} جوه الشنطة',objection:'هيبقى تقيل ومش عملي في السفر',
  hooks:['ده اللي حطيته في الشنطة بدل الكبير','الشنطة اتقفلت؟ آه، وهو جواها','مسافر؟ شوف الحجم ده في الإيد'],visual:'المنتج في كف اليد ثم داخل شنطة سفر تتقفل أمام الكاميرا',check:'اعرض الوزن الحقيقي على ميزان لو هتذكر رقم'},
 {id:'noise',label:'الصوت',pos:/\b(?:quiet|silent|not (?:too |that )?(?:loud|noisy))\b|(?:صوته واطي|هادي|مش مزعج)/i,neg:/\b(?:loud|noisy|squeak\w*|rattl\w*|noise)\b|(?:صوته عالي|مزعج|دوشه)/i,
  desire:'يستخدمه من غير ما يزعج حد',persona:'أم عندها طفل نايم أو حد ساكن مع عيلة',problem:'الأجهزة بتاعته بتصحّي البيت كله',promise:'اسمع صوت {p} بنفسك',objection:'صوته هيبقى عالي',
  hooks:['شغلته والبيبي نايم.. اسمعوا','مش هقولك صوته عامل إزاي، اسمعه','الساعة 12 بالليل وشغال جنبي'],visual:'تشغيل بصوت الكاميرا الأصلي من غير موسيقى، مع مؤشر ديسيبل لو متاح',check:'استخدم الصوت الأصلي من غير تعديل'},
 {id:'battery',label:'البطارية والشحن',pos:/\b(?:(?:battery|charge) (?:life )?(?:lasts?|is (?:great|good|amazing))|holds? (?:a |its )?charge|long battery)\b|(?:البطاريه (?:بتقعد|كويسه|ممتازه)|الشحن بيقعد)/i,neg:/\b(?:battery (?:dies|died|drains?|doesn'?t|won'?t|is (?:weak|bad|terrible))|(?:won'?t|doesn'?t|stopped) (?:hold\w* )?(?:a )?charg\w*)\b|(?:البطاريه (?:بتخلص|ضعيفه)|مش بيشحن)/i,
  desire:'شحنة تكفي من غير قلق',persona:'حد بيستخدمه برا البيت أو بعيد عن الكهربا',problem:'الجهاز بيفصل في نص الشغل',promise:'اعرف شحنة {p} بتكفي قد إيه في استخدام حقيقي',objection:'البطارية هتخلص بسرعة',
  hooks:['شحنته مرة واستخدمته لحد ما فصل. دي النتيجة','بيفصل في النص؟ اختبرتها','كام استخدام بشحنة واحدة؟ عدّيت'],visual:'تايم لابس لاستخدام متكرر مع ساعة في الكادر لحد انتهاء الشحن',check:'اكتب المدة اللي ظهرت في اختبارك فقط'},
 {id:'leak',label:'التسريب والأمان',pos:/\b(?:no leaks?|leak ?-?proof|doesn'?t leak|feels? safe)\b|(?:مش بيسرب|امان|آمن)/i,neg:/\b(?:leak\w*|spill\w*|drip\w*|unsafe|burn(?:ed|t) (?:me|my)|sparks?|shock(?:ed)?)\b|(?:بيسرب|بينقط|بيلسع|خطر)/i,
  desire:'استخدام آمن من غير مفاجآت',persona:'أهل قلقانين على الولاد والبيت',problem:'خايف يسرّب أو يأذي حد',promise:'اختبرنا {p} قدامك قبل ما تطلبه',objection:'ممكن يسرّب أو يبوظ حاجة',
  hooks:['مليته وقلبته. نزلت نقطة؟','أول حاجة خفت منها.. فجربتها','حطيت تحته منديل ناشف وسبته'],visual:'منديل أو ورقة جافة أسفل المنتج أثناء التشغيل ثم لقطة قريبة للورقة',check:'لا تستخدم كلمة «آمن 100٪»؛ اعرض الاختبار فقط'},
 {id:'heat',label:'الحرارة وسرعة التسخين',pos:/\b(?:heats? up (?:\w+ )?(?:quick\w*|fast)|gets? (?:very |really |nice and )?hot)\b|(?:بيسخن بسرعه|سخن بسرعه)/i,neg:/\b(?:(?:doesn'?t|does not|didn'?t|won'?t) (?:get )?(?:hot|heat)|takes? (?:forever|too long|a while) to heat|overheat\w*|not hot enough)\b|(?:مش بيسخن|بياخد وقت.{0,10}يسخن)/i,
  desire:'جاهز بسرعة وقت الزنقة',persona:'موظف أو طالب نازل متأخر',problem:'مستعجل والجهاز لسه ما سخنش',promise:'شوف سرعة تسخين {p} بالعداد',objection:'هيقعد يسخن كتير',
  hooks:['نازل بعد 5 دقايق والقميص كده','شغلته وبدأت العد','من بارد لجاهز.. قدام الساعة'],visual:'عداد وقت حقيقي من لحظة التشغيل لحد أول استخدام',check:'اكتب زمن التسخين اللي قسته بنفسك'},
 {id:'material',label:'الخامة والريحة',pos:/\b(?:(?:good|great|high|excellent) quality|quality (?:is|material)|soft|thick|premium)\b|(?:خامه (?:كويسه|حلوه|ممتازه)|جوده (?:عاليه|ممتازه))/i,neg:/\b(?:cheap(?:ly)?(?: made| plastic| material)?|thin|poor quality|low quality|smell\w*|odor|stinks?)\b|(?:خامه (?:وحشه|رديئه|ضعيفه)|ريحته|ريحه|جوده (?:ضعيفه|وحشه))/i,
  desire:'خامة تستاهل تمنها',persona:'مشتري بيقارن بين بدائل كتير',problem:'مش قادر يحكم على الخامة من صورة',promise:'قرّب وشوف خامة {p}',objection:'الخامة هتطلع رخيصة',
  hooks:['قرّب.. دي الخامة من غير إضاءة استوديو','مسكته في إيدي وده أول إحساس','الصورة بتقول حاجة والإيد بتقول حاجة'],visual:'ماكرو للخامة في ضوء النهار مع لمس وثني',check:'صف الخامة باسمها الحقيقي في منتجك'},
 {id:'value',label:'السعر مقابل القيمة',pos:/\b(?:worth (?:it|every|the)|great (?:value|price|deal|buy)|good (?:value|price)|for the price|affordable|bargain)\b|(?:يستاهل|سعره (?:كويس|مناسب|حلو)|قيمه مقابل سعر)/i,neg:/\b(?:overpriced|not worth|too expensive|waste of money|want my money back)\b|(?:غالي|ميستاهلش|لا يستحق|فلوس علي الارض)/i,
  desire:'يحس إنه دفع في حاجة صح',persona:'مشتري حريص على ميزانيته',problem:'مش متأكد إن السعر مناسب للي هياخده',promise:'احسب قيمة {p} قبل ما تقارن السعر',objection:'غالي، وفي أرخص منه',
  hooks:['بدل ما أدفع كل شهر.. حسبتها','الأرخص كلفني أكتر','بكام؟ وبيعمل إيه؟ في 20 ثانية'],visual:'حساب بسيط مكتوب على الشاشة ثم استخدام المنتج',check:'استخدم أسعارك الحقيقية وقت النشر'},
 {id:'looks',label:'الشكل',pos:/\b(?:looks? (?:great|good|nice|amazing|beautiful|elegant)|beautiful|stylish|cute|love the (?:color|look|design))\b|(?:شكله (?:حلو|شيك|جميل)|شيك)/i,neg:/\b(?:ugly|looks? cheap|(?:color|colour) (?:is|was) (?:off|different|not)|not (?:as|like) (?:pictured|the picture|described|shown))\b|(?:شكله وحش|مش زي الصوره|لونه مختلف)/i,
  desire:'حاجة شكلها حلو في بيته',persona:'حد مهتم بديكور بيته',problem:'خايف يطلع غير الصورة',promise:'شكل {p} الحقيقي في بيت عادي',objection:'هيطلع غير الصورة',
  hooks:['الإعلان مقابل اللي وصلني','ده شكله في بيت عادي، مش استوديو','حطيته في المكان الفاضي ده'],visual:'لقطة المنتج في غرفة حقيقية بإضاءة طبيعية بجانب صورة صفحة البيع',check:'صوّر نفس اللون والموديل المعروض للبيع'},
 {id:'comfort',label:'الراحة',pos:/\b(?:comfortable|comfy|gentle|soothing|relie(?:f|ves?))\b|(?:مريح|بيريح)/i,neg:/\b(?:uncomfortable|hurts?|painful|too (?:harsh|strong|hard)|irritat\w*)\b|(?:مش مريح|بيوجع|بيألم)/i,
  desire:'استخدام مريح من غير وجع',persona:'حد عنده حساسية أو بيستخدمه لأول مرة',problem:'جرب حاجة شبهها ووجعته',promise:'ابدأ بأخف درجة في {p} وشوف',objection:'هيوجعني أو يضايقني',
  hooks:['كنت خايف من أول استخدام','أول مرة أجربه.. رد فعلي الحقيقي','على أقل درجة الأول'],visual:'رد فعل حقيقي لأول استخدام بلقطة وجه قريبة',check:'لا تقدّم أي وعد علاجي أو طبي'},
 {id:'missing',label:'قطع ناقصة أو تالفة',pos:/\ball (?:the )?parts (?:were|are) (?:there|included)\b|كل القطع موجوده/i,neg:/\b(?:missing (?:\w+ )?(?:parts?|pieces?|screws?)|arrived (?:broken|damaged)|came (?:broken|damaged)|defective)\b|(?:ناقص|وصل مكسور|وصل تالف)/i,
  desire:'يوصل كامل وسليم',persona:'أي مشتري أونلاين',problem:'خايف يوصل ناقص',promise:'',objection:'هيوصل ناقص أو مكسور',hooks:[],visual:'',check:'',operational:true},
 {id:'instructions',label:'وضوح التعليمات',pos:/\b(?:clear|good|easy) instructions\b|(?:تعليمات واضحه|الكتالوج واضح)/i,neg:/\b(?:no|bad|poor|confusing|unclear|terrible|useless) (?:instructions|manual)|instructions (?:are|were) (?:\w+ )?(?:bad|confusing|unclear|terrible|useless|poor)\b|(?:مفيش (?:تعليمات|كتالوج))/i,
  desire:'شرح واضح',persona:'أي مشتري لأول مرة',problem:'مش فاهم يستخدمه إزاي',promise:'',objection:'مش هعرف أستخدمه',hooks:[],visual:'',check:'',operational:true},
];
/** Where the general reading misleads for one kind of product: "loud" in a night guard review is the grinding, not the guard. */
const familyThemes:Record<string,Record<string,Partial<Theme>>>={night_guard:{noise:{label:'صوت الجز أثناء النوم',
 desire:'ليلة هادية من غير صوت جز',persona:'حد بيجز على أسنانه وهو نايم، أو اللي نايم جنبه',problem:'صوت الجز بيصحّي اللي نايم جنبه',promise:'شوف {p} بيقف بين الأسنان إزاي',objection:'مش هيفرق في صوت الجز',
 hooks:['هو نايم.. وهي لأ','اللي نايم جنبك بيسمع إيه كل ليلة؟','الصوت ده مش من المنتج، ده من الجز'],visual:'لقطة شخص نايم وآخر صاحي بجانبه، ثم المنتج في اليد من قريب',check:'لا تَعِد بعلاج الجز أو إيقافه؛ اعرض المنتج وطريقة لبسه فقط'}}};
export const themesFor=(family?:string|null):Theme[]=>{const own=family?familyThemes[family]:undefined;return own?themes.map(t=>own[t.id]?{...t,...own[t.id]}:t):themes;};
/** Where and for whom it is used, as buyers describe it. */
export const situations:[string,string,RegExp][]=[
 ['small_home','شقة أو مساحة صغيرة',/\b(?:small|tiny|studio) (?:apartment|space|room|closet|home|bathroom)|\bdorm\b|(?:شقه صغيره|اوضه صغيره|مساحه صغيره)/i],
 ['travel','السفر',/\btravel\w*|\btrips?\b|\bvacation|\bhotel|(?:سفر|مصيف)/i],
 ['kids','البيت مع الأطفال',/\b(?:kids?|children|toddler|baby|son|daughter)\b|(?:الاطفال|العيال|ولادي|ابني|بنتي)/i],
 ['gift','هدية',/\b(?:gift|present|christmas|birthday)\b|(?:هديه|عيد ميلاد)/i],
 ['work','الشغل أو قبل النزول',/\b(?:for work|office|before work|job ?site)\b|(?:الشغل|المكتب)/i],
 ['bathroom','الحمام',/\b(?:bathroom|shower|tub|tile|grout)\b|(?:الحمام|السيراميك)/i],
 ['kitchen','المطبخ',/\bkitchen\b|المطبخ/i],
 ['car','العربية',/\b(?:in (?:my|the) car|truck|rv)\b|(?:العربيه|السياره)/i],
 ['pets','بيت فيه حيوانات أليفة',/\b(?:dogs?|cats?|pets?)\b|(?:قطه|كلب)/i],
 ['health','تقويم أو حساسية أو ألم',/\b(?:braces|implants?|sensitive|arthritis|back pain|surgery)\b|(?:تقويم|حساسيه)/i],
];
export const motivations:[string,string,RegExp][]=[
 ['replace','استبدال منتج قديم أو أسوأ',/\b(?:replac(?:e|ed|ing)|my old (?:one)?|previous one|upgrade)\b|(?:بدل القديم|القديم اتكسر)/i],
 ['need','حل مشكلة محددة',/\b(?:i needed|was looking for|bought (?:this|it) (?:because|for|to)|got (?:this|it) (?:because|for|to))\b|(?:كنت محتاج|اشتريته عشان|جبته عشان)/i],
 ['reviews','الاعتماد على المراجعات',/\b(?:based on (?:the )?reviews|after reading (?:the )?reviews|saw (?:it|this) on (?:tiktok|youtube|instagram))\b|(?:بسبب التقييمات|شفته علي)/i],
 ['repeat','شراء متكرر',/\b(?:second one|bought (?:another|two|2|more)|ordered (?:another|two|more)|buy again)\b|(?:تاني مره|اشتريت واحد تاني)/i],
];

/** Product families decide "is this the same kind of thing". First match wins, so specific families come first. */
const list=[
 ['sports_mouthguard','واقي أسنان رياضي',/^(?!.*(?:night|grind|bruxism|clench)).*\b(?:sports?|boxing|rugby|hockey|football|mma)\b.*mouth\s?-?guard|^(?!.*(?:صرير|طحن|ليل|النوم|نوم)).*(?:واقي|واقى|حامي).*(?:ملاكم|رياض|رجبي|هوكي|كرة|كره)/i],
 ['night_guard','واقي أسنان ليلي',/\b(?:night|mouth|dental|bite)\s?-?guards?\b|mouthguard|bruxism|teeth grinding|zahnschiene|aufbissschiene|knirsch|goutti[eè]re dentaire|bite dentale|digrignamento|bruxismo|f[eé]rula (?:dental|de descarga)|protector dental|prot[eè]ge[ -]dents|歯ぎしり|マウスピース|paradenti|\bb[iy]te\b.*(?:nottur|brux|dent)|(?:واقي|واقى|حامي|حارس|جبيرة)\s+(?:ل?ل?ل?[اأ]?ل?)?(?:[اأ]سنان|فم|ليلي)|(?:صرير|طحن|جز)\s+(?:على\s+)?(?:ال)?[اأ]سنان/i],
 ['transfer_pump','طلمبة نقل سوائل',/\b(?:transfer|siphon|syphon|fuel|liquid)\b.*\bpump\b|\bpump\b.*\b(?:siphon|syphon|transfer)\b|umfüllpumpe|handpumpe|pompe.*(?:transfert|siphon)|pompa.*(?:travaso|sifone)|bomba.*(?:trasvase|trasiego|sif[oó]n)|(?:灯油|給油|電動).*ポンプ/i],
 ['shoe_rack','جزامة',/\bshoe[s]?\b.*\b(?:rack|organizer|storage|cabinet|shelf)\b|\b(?:rack|organizer|storage) for shoes\b|schuhregal|schuhschrank|range-chaussures|étagère à chaussures|scarpiera|portascarpe|zapatero|para zapatos|シューズラック|靴箱/i],
 ['clothes_rack','ستاند ملابس',/\b(?:clothes|clothing|garment|coat)\b.*\b(?:racks?|rails?|stand)\b/i],
 ['toothbrush_holder','حامل فرش أسنان',/toothbrush.*(?:holder|saniti[sz]er)/i],
 ['water_flosser','خيط أسنان مائي',/water\s?(?:flosser|pick|dental)|oral irrigator/i],
 ['hair_dryer','مجفف شعر',/\b(?:hair|blow)\s?-?dryer\b/i],
 ['hair_styler','أداة تصفيف شعر',/\b(?:flat|curling)\s?-?iron\b|\bhair\b.*\b(?:iron|straightener|curler|brush)\b/i],
 ['clothes_dryer','مجفف ملابس',/\b(?:clothes|laundry) dryer\b|\bdrying machine\b/i],
 ['iron','مكواة',/\birons?\b(?!\s*(?:pan|skillet|man|supplement|board|rack|frame|pipe|chain))/i],
 ['steamer','مكواة بخار عمودية',/\b(?:garment|clothes|clothing|handheld|fabric)\b.*\bsteamer\b/i],
 ['washer_pads','قواعد غسالة',/anti.?vibration|wash(?:er|ing machine).*(?:pads|feet)/i],
 ['washer','غسالة',/washing machine|portable washer/i],
 ['vacuum','مكنسة',/\bvacuum\b/i],
 ['mop','ممسحة',/\bmops?\b/i],
 ['cleaning_brush','فرشة تنظيف',/\b(?:scrubber|(?:clean(?:ing)?|scrub(?:bing)?)\b.*\bbrush(?:es)?|brush(?:es)? for cleaning)\b/i],
 ['tire_inflator','كمبروسر',/inflator|air compressor/i],
 ['chainsaw','منشار جنزير',/chain\s?saw/i],
 ['drill','شنيور',/\bdrill\b/i],
 ['door_closer','غالق باب',/door closer/i],
 ['window_screen','مانع ناموس للشباك',/window.*(?:screen|mesh)|mosquito.*(?:net|mesh)/i],
 ['pillowcase','كيس مخدة',/pillow\s?case/i],
 ['charcoal_burner','شعلة فحم',/charcoal.*(?:burner|starter|lighter)/i],
 ['blender','خلاط',/\bblender\b/i],
 ['heater','دفاية',/\bheater\b/i],
] as const;
export type FamilyId=typeof list[number][0];
export interface Family {id:FamilyId;ar:string}
export function familyOf(text:string):Family|undefined{const hit=list.find(([,,re])=>re.test(text));return hit&&{id:hit[0],ar:hit[1]};}
/** Replacement parts mention the product but are not the product. */
export const isAccessory=(title:string)=>/\b(?:replacement (?:tips?|heads?|parts?|cover|pads?|blades?|nozzles?)|refill|spare parts?|compatible with|cover only|heads? only|carrying case|tips? for|heads? for|case for|(?:cleaner|cleaning tablets?) for|(?:guard|retainer|denture)s? (?:case|box|container|cleaner|cleaning tablets?))\b|^\s*(?:علبة|حافظة|أقراص|اقراص)\s/i.test(title);

type Lang='de'|'fr'|'it'|'es'|'ja';
const langOf:Record<string,Lang>={'amazon.de':'de','amazon.fr':'fr','amazon.it':'it','amazon.es':'es','amazon.co.jp':'ja'};
/** What shoppers type in each language, most common wording first. Other families use the English phrase. */
const local:Partial<Record<FamilyId,Record<Lang,string[]>>>={
 night_guard:{de:['Zahnschiene gegen Zähneknirschen','Aufbissschiene Nacht'],fr:['gouttière dentaire bruxisme','protège dents nuit'],it:['bite dentale notturno bruxismo','bite per digrignamento denti'],es:['férula dental bruxismo','protector dental nocturno'],ja:['歯ぎしり マウスピース','ナイトガード 歯ぎしり防止']},
 transfer_pump:{de:['Umfüllpumpe batteriebetrieben','Handpumpe Flüssigkeiten elektrisch'],fr:['pompe de transfert liquide à piles','pompe siphon électrique'],it:['pompa travaso liquidi a batteria','pompa sifone elettrica'],es:['bomba de trasvase a pilas','bomba sifón eléctrica'],ja:['電動 給油ポンプ 乾電池','灯油ポンプ 電動']},
 shoe_rack:{de:['Schuhregal','Schuhschrank mit Abdeckung'],fr:['étagère à chaussures','range-chaussures avec housse'],it:['scarpiera','scaffale portascarpe'],es:['zapatero','estantería para zapatos'],ja:['シューズラック','靴箱 カバー付き']},
};
/** Other English wordings for the same kind of product, tried only when the first search did not reach the target. */
const also:Partial<Record<FamilyId,string[]>>={
 night_guard:['mouth guard for grinding teeth at night','moldable dental guard bruxism'],
 transfer_pump:['battery operated liquid transfer pump','electric siphon pump for water and fuel'],
 shoe_rack:['tall shoe rack with dustproof cover','shoe storage organizer'],
};
/**
 * Search wordings for one marketplace, best first. The first is what the shopper would type there;
 * the rest widen the search to the same kind of product and are judged by the same matching rules.
 */
export function searchPhrases(english:string,family:FamilyId|undefined,market:string):string[]{
 const lang=langOf[market];const native=lang&&family&&local[family]?.[lang]||[];
 const shorter=english.replace(/\s+(?:with|for|and|by)\s.*$/i,'').trim();
 const all=[...native,english,...(shorter.split(/\s+/).length>1?[shorter]:[]),...(family&&also[family]||[])];const seen=new Set<string>();
 return all.filter(p=>{const k=p.toLowerCase();return !seen.has(k)&&Boolean(seen.add(k));}).slice(0,5);
}
export const searchPhrase=(english:string,family:FamilyId|undefined,market:string)=>searchPhrases(english,family,market)[0];

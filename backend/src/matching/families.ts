/** Product families decide "is this the same kind of thing". First match wins, so specific families come first. */
const list=[
 ['sports_mouthguard','واقي أسنان رياضي',/^(?!.*(?:night|grind|bruxism|clench)).*\b(?:sports?|boxing|rugby|hockey|football|mma)\b.*mouth\s?-?guard/i],
 ['night_guard','واقي أسنان ليلي',/\b(?:night|mouth|dental|bite)\s?-?guards?\b|mouthguard|bruxism|teeth grinding|zahnschiene|aufbissschiene|knirsch|goutti[eè]re dentaire/i],
 ['transfer_pump','طلمبة نقل سوائل',/\b(?:transfer|siphon|syphon|fuel|liquid)\b.*\bpump\b|\bpump\b.*\b(?:siphon|syphon|transfer)\b|umfüllpumpe|handpumpe|pompe.*(?:transfert|siphon)/i],
 ['shoe_rack','جزامة',/\bshoe[s]?\b.*\b(?:rack|organizer|storage|cabinet|shelf)\b|\b(?:rack|organizer|storage) for shoes\b|schuhregal|schuhschrank|range-chaussures|étagère à chaussures/i],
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
export const isAccessory=(title:string)=>/\b(?:replacement (?:tips?|heads?|parts?|cover|pads?|blades?|nozzles?)|refill|spare parts?|compatible with|cover only|heads? only|carrying case|tips? for|heads? for|case for)\b/i.test(title);

/** What shoppers type in German and French. Other families fall back to the English phrase there. */
const local:Partial<Record<FamilyId,{de:string;fr:string}>>={
 night_guard:{de:'Zahnschiene gegen Zähneknirschen',fr:'gouttière dentaire bruxisme'},
 transfer_pump:{de:'Umfüllpumpe batteriebetrieben',fr:'pompe de transfert liquide à piles'},
 shoe_rack:{de:'Schuhregal',fr:'étagère à chaussures'},
};
export const searchPhrase=(english:string,family:FamilyId|undefined,market:string)=>{const lang=market==='amazon.de'?'de':market==='amazon.fr'?'fr':undefined;return lang&&family&&local[family]?.[lang]||english;};

/** robots.txt as RFC 9309 defines it: the most specific group, the longest matching rule, Allow wins a tie. */
export interface Robots {rules:{allow:boolean;path:string}[];delayMs:number}

export function parseRobots(text:string,agent:string):Robots {
 const groups:{agents:string[];rules:Robots['rules'];delayMs:number}[]=[];let open=false;
 for(const raw of text.split(/\r?\n/)){
  const line=raw.replace(/#.*/,'').trim();const at=line.indexOf(':');if(at<1)continue;
  const key=line.slice(0,at).trim().toLowerCase(),value=line.slice(at+1).trim();
  if(key==='user-agent'){if(!open)groups.push({agents:[],rules:[],delayMs:0});groups.at(-1)!.agents.push(value.toLowerCase());open=true;continue;}
  const group=groups.at(-1);if(!group)continue;
  if(key==='allow'||key==='disallow'){open=false;if(value)group.rules.push({allow:key==='allow',path:value});}
  else if(key==='crawl-delay'){open=false;group.delayMs=Math.min(120000,(Number(value)||0)*1000);}
 }
 const token=agent.toLowerCase();let mine=groups.filter(g=>g.agents.includes(token));if(!mine.length)mine=groups.filter(g=>g.agents.includes('*'));
 return {rules:mine.flatMap(g=>g.rules),delayMs:Math.max(0,...mine.map(g=>g.delayMs))};
}
const matches=(rule:string,path:string)=>{
 const end=rule.endsWith('$');const parts=(end?rule.slice(0,-1):rule).split('*').map(p=>p.replace(/[.+?^${}()|[\]\\]/g,'\\$&'));
 return new RegExp('^'+parts.join('.*?')+(end?'$':'')).test(path);
};
export function robotsAllow(robots:Robots,path:string):boolean {
 let best:{allow:boolean;path:string}|undefined;
 for(const rule of robots.rules)if(matches(rule.path,path)&&(!best||rule.path.length>best.path.length||(rule.path.length===best.path.length&&rule.allow)))best=rule;
 return best?best.allow:true;
}

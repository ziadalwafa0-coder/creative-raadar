import {execFileSync,spawnSync} from 'node:child_process';import {statSync} from 'node:fs';
/** Checks a person should not have to do by eye: size, length, codec, silent sound, black or frozen stretches. */
export function inspect(file:string,expected:number){
 const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',file],{encoding:'utf8'}));
 const v=probe.streams.find((s:any)=>s.codec_type==='video'),a=probe.streams.find((s:any)=>s.codec_type==='audio');
 const log=spawnSync('ffmpeg',['-hide_banner','-i',file,'-vf','blackdetect=d=0.3:pix_th=0.06,freezedetect=n=0.0005:d=2','-af','ebur128=peak=true','-f','null','-'],{encoding:'utf8',maxBuffer:1<<26}).stderr;
 const seconds=Number(probe.format.duration);const loud=Number(log.match(/Integrated loudness:\s+I:\s+(-?[\d.]+)/)?.[1]??NaN);const issues:string[]=[];
 if(v?.width!==1080||v?.height!==1920)issues.push(`المقاس ${v?.width}x${v?.height}`);
 if(v?.codec_name!=='h264'||v?.pix_fmt!=='yuv420p')issues.push(`ترميز ${v?.codec_name}/${v?.pix_fmt}`);
 if(Math.abs(seconds-expected)>.3)issues.push(`المدة ${seconds} بدل ${expected.toFixed(1)}`);
 if(!a)issues.push('من غير صوت');else if(!(loud>-20&&loud<-12))issues.push(`مستوى الصوت ${loud}`);
 if(log.includes('black_start'))issues.push('جزء أسود');
 if(log.includes('freeze_start'))issues.push('صورة ثابتة أكثر من ثانيتين');
 return {seconds:+seconds.toFixed(1),megabytes:+(statSync(file).size/1e6).toFixed(1),loudness:loud,issues};
}

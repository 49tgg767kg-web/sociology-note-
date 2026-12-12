const fs=require('node:fs');
const cp=require('node:child_process');
const vm=require('node:vm');
const os=require('node:os');
const path=require('node:path');
const source=fs.readFileSync('index.html','utf8');
const a=source.indexOf('const concepts=['), b=source.indexOf('const $=id',a);
const c=source.indexOf('const jpNames='), d=source.indexOf('function statusAudio',c);
if([a,b,c,d].some(i=>i<0))throw Error('Study data not found');
const ctx=vm.createContext({});
vm.runInContext(source.slice(a,b)+source.slice(c,d)+'\nthis.data=concepts;this.normalizeSpeech=speechText;',ctx);
const audioKey=(text,lang)=>{let h=2166136261;for(const ch of lang+'|'+text){h=Math.imul(h^ch.codePointAt(0),16777619)>>>0;}return h.toString(16).padStart(8,'0');};
const out='_site';fs.mkdirSync(out+'/audio',{recursive:true});
const entries=new Map();
for(const item of ctx.data){
  for(const [value,lang] of [[item.read||item.jp,'ja-JP'],[item.sch,'ja-JP'],[item.key,'ja-JP'],[item.answer,'ja-JP'],[item.example,'ja-JP'],[item.hint,'zh-CN'],[item.meaning,'zh-CN'],[item.excn,'zh-CN'],[item.story,'zh-CN'],[item.note,'zh-CN']]){
    if(!value||!value.trim())continue;
    const text=value.trim(), key=audioKey(text,lang);
    if(entries.has(key)&&entries.get(key).text!==text)throw Error('Audio hash collision');
    entries.set(key,{text,lang});
  }
}
const files=(pkg)=>cp.execFileSync('dpkg',['-L',pkg],{encoding:'utf8'}).split('\n');
const dictFile=files('open-jtalk-mecab-naist-jdic').find(x=>x.endsWith('/sys.dic'));
const voice=files('hts-voice-nitech-jp-atr503-m001').find(x=>x.endsWith('.htsvoice'));
if(!dictFile||!voice)throw Error('Japanese dictionary or voice missing');
const dict=path.dirname(dictFile), tmp=fs.mkdtempSync(path.join(os.tmpdir(),'study-audio-'));
try{
for(const [key,{text,lang}] of entries){
  const txt=path.join(tmp,'input.txt'),wav=path.join(tmp,'out.wav');
  fs.writeFileSync(txt,ctx.normalizeSpeech(text,lang)+'\n','utf8');
  if(lang==='ja-JP')cp.execFileSync('open_jtalk',['-x',dict,'-m',voice,'-ow',wav,txt]);
  else cp.execFileSync('espeak-ng',['-v','cmn','-s','150','-w',wav,'-f',txt]);
  cp.execFileSync('ffmpeg',['-v','error','-y','-i',wav,'-ac','1','-ar','24000','-b:a','48k',out+'/audio/'+key+'.mp3']);
}
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
let html=source.replace('点击段落后的朗读按钮，日语和中文会自动使用对应语言。','MP3 音频版 · 点击段落后的朗读按钮。');
const begin=html.indexOf('// Web Speech API:'),finish=html.indexOf('function addSpeechButtons(root)',begin);
if(begin<0||finish<0)throw Error('Playback section not found');
const playerCode=[
'// Static MP3 audio; direct tap starts a native HTML audio player.',
'const speechOK=true; const synth=null; let activeSpeech=null;',
'const audioKey='+audioKey.toString()+';',
'const player=document.createElement("audio");player.controls=true;player.preload="none";player.hidden=true;player.style.cssText="width:100%;max-width:460px;";',
'$("audioStatus").after(player);',
'function statusAudio(t){$("audioStatus").textContent=t;}',
'function resetSpeechButton(b){if(b){b.classList.remove("playing");b.setAttribute("aria-pressed","false");b.querySelector(".speech-label").textContent="朗读";}}',
'function stopSpeech(message){player.pause();resetSpeechButton(activeSpeech?.button);activeSpeech=null;if(message)statusAudio(message);}',
'function speakParagraph(button){if(activeSpeech?.button===button&&!player.paused){stopSpeech("已停止。");return;}stopSpeech();activeSpeech={button};player.src="audio/"+audioKey(button.dataset.speech,button.dataset.lang)+".mp3";player.hidden=false;player.playbackRate=Number($("speechRate").value)||0.85;button.classList.add("playing");button.setAttribute("aria-pressed","true");button.querySelector(".speech-label").textContent="停止";statusAudio("正在加载音频…");const p=player.play();if(p)p.catch(()=>{resetSpeechButton(button);statusAudio("请点击音频播放器上的播放三角形。");});}',
'player.onplaying=()=>statusAudio("正在播放 MP3…");',
'player.onended=()=>{resetSpeechButton(activeSpeech?.button);activeSpeech=null;statusAudio("朗读结束。");};',
'player.onerror=()=>{resetSpeechButton(activeSpeech?.button);activeSpeech=null;statusAudio("音频加载失败，请刷新网页。");};'
].join('\n')+'\n';
html=html.slice(0,begin)+playerCode+html.slice(finish);
html=html.replace('else{synth.getVoices();}','');
html=html.replace('$("speechRate").onchange=()=>{if(activeSpeech)stopSpeech("语速已调整，请再次点击朗读。");};','$("speechRate").onchange=()=>{player.playbackRate=Number($("speechRate").value)||0.85;};');
html=html.replace("$('speechRate').onchange=()=>{if(activeSpeech)stopSpeech('语速已调整，请再次点击朗读。');};","$('speechRate').onchange=()=>{player.playbackRate=Number($('speechRate').value)||0.85;};");
fs.writeFileSync(out+'/index.html',html);
console.log('Generated '+entries.size+' audio files.');

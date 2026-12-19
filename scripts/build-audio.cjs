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
  for(const [value,lang] of [[item.read||item.jp,'ja-JP'],[item.full||item.sch,'ja-JP'],[item.keyJP||item.key,'ja-JP'],[item.answer,'ja-JP'],[item.example,'ja-JP'],[item.hint,'zh-CN'],[item.meaning,'zh-CN'],[item.excn,'zh-CN'],[item.story,'zh-CN'],[item.note,'zh-CN'],[item.topic,'ja-JP'],[item.scenario,'ja-JP'],[item.question,'ja-JP'],[item.outline,'zh-CN'],[item.essay,'ja-JP'],[item.sleepAnalysis,'zh-CN'],[item.cn,'zh-CN'],[item.schCN,'zh-CN'],[item.answerCN,'zh-CN'],[item.analysisJP,'ja-JP'],[item.hintJP,'ja-JP']]){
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
function neural(text,lang,wav,speaker){
  if(lang==='ja-JP'){
    const host='http://127.0.0.1:50021';
    const q=cp.execFileSync('curl',['-fsS','--max-time','90','-X','POST','-G','--data-urlencode','text='+text,'--data-urlencode','speaker='+speaker,host+'/audio_query']);
    cp.execFileSync('curl',['-fsS','--max-time','120','-X','POST','-H','Content-Type: application/json','--data-binary','@-','-o',wav,host+'/synthesis?speaker='+speaker],{input:q});
  }else{
    cp.execFileSync('/tmp/study-piper/bin/python',['-m','piper','-m','/tmp/study-piper-model/zh_CN-huayan-medium.onnx','-f',wav],{input:text+'\n',timeout:120000});
  }
}
const voices={ja:['male','female'],zh:['natural']};
const availability={male:0,female:0,natural:0};
function encode(wav,target){cp.execFileSync('ffmpeg',['-v','error','-y','-i',wav,'-ac','1','-ar','24000','-b:a','64k',target]);}
try{
for(const [key,{text,lang}] of entries){
  const txt=path.join(tmp,'input.txt'),wav=path.join(tmp,'out.wav');
  fs.writeFileSync(txt,ctx.normalizeSpeech(text,lang)+'\n','utf8');
  if(lang==='ja-JP')cp.execFileSync('open_jtalk',['-x',dict,'-m',voice,'-ow',wav,txt]);
  else cp.execFileSync('espeak-ng',['-v','cmn','-s','150','-w',wav,'-f',txt]);
  encode(wav,out+'/audio/'+key+'.mp3');
  const variants=lang==='ja-JP'?[['male',13],['female',2]]:[['natural',0]];
  for(const [variant,speaker] of variants){
    if(!fs.existsSync('/tmp/study-'+(lang==='ja-JP'?'voicevox':'piper')+'-ready'))continue;
    try{neural(ctx.normalizeSpeech(text,lang),lang,wav,speaker);encode(wav,out+'/audio/'+key+'-'+variant+'.mp3');availability[variant]++;}
    catch(e){console.warn('Neural generation failed for '+key+' '+variant); }
  }
}
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
let html=source.replace('点击段落后的朗读按钮，日语和中文会自动使用对应语言。','MP3 音频版 · 可选择已生成的音色。');
const begin=html.indexOf('// Web Speech API:'),finish=html.indexOf('function addSpeechButtons(root)',begin);
if(begin<0||finish<0)throw Error('Playback section not found');
const jaCount=[...entries.values()].filter(x=>x.lang==='ja-JP').length,zhCount=entries.size-jaCount;
const available={male:availability.male===jaCount,female:availability.female===jaCount,natural:availability.natural===zhCount};
console.log('Neural voices:',JSON.stringify(available));
const playerCode=[
'// Static MP3 audio; direct tap starts a native HTML audio player.',
'const speechOK=true; const synth=null; let activeSpeech=null;',
'const audioKey='+audioKey.toString()+';',
'const player=document.createElement("audio");player.controls=true;player.preload="none";player.hidden=true;player.style.cssText="width:100%;max-width:460px;";',
'$("audioStatus").after(player);',
'const voiceAvailable='+JSON.stringify(available)+';',
'const voicePrefs={ja:"male",zh:"natural"};try{Object.assign(voicePrefs,JSON.parse(localStorage.getItem("sociology-voice-prefs")||"{}"));}catch(e){}',
'for(const lang of ["ja","zh"]){const l=document.createElement("label"),v=document.createElement("select");l.textContent=lang==="ja"?"日语声音 ":"中文声音 ";const opts=lang==="ja"?[["male","自然男声"],["female","自然女声"],["classic","原始音色"]]:[["natural","自然音色"],["classic","原始音色"]];for(const [value,label] of opts){if(value!=="classic"&&!voiceAvailable[value])continue;const o=new Option(label,value);v.add(o);}v.value=voicePrefs[lang];if(!v.value)v.value=v.options[0].value;voicePrefs[lang]=v.value;v.onchange=()=>{voicePrefs[lang]=v.value;try{localStorage.setItem("sociology-voice-prefs",JSON.stringify(voicePrefs));}catch(e){}stopSpeech("音色已切换，请点击朗读。");};l.append(v);$("speechRate").parentElement.before(l);}',
'const credit=document.createElement("small");credit.textContent=(voiceAvailable.male||voiceAvailable.female?"日语自然音色：VOICEVOX（青山龍星／四国めたん）。":"")+(voiceAvailable.natural?" 中文自然音色：Piper Huayan。":"");$("audioStatus").after(credit);',
'function statusAudio(t){$("audioStatus").textContent=t;}',
'function resetSpeechButton(b){if(b){b.classList.remove("playing");b.setAttribute("aria-pressed","false");b.querySelector(".speech-label").textContent="朗读";}}',
'function stopSpeech(message){player.pause();resetSpeechButton(activeSpeech?.button);activeSpeech=null;if(message)statusAudio(message);}',
'function speakParagraph(button){if(activeSpeech?.button===button&&!player.paused){stopSpeech("已停止。");return;}stopSpeech();activeSpeech={button};const variant=voicePrefs[button.dataset.lang==="ja-JP"?"ja":"zh"];player.src="audio/"+audioKey(button.dataset.speech,button.dataset.lang)+(variant!=="classic"&&voiceAvailable[variant]?"-"+variant:"")+".mp3";player.hidden=false;player.playbackRate=Number($("speechRate").value)||1;button.classList.add("playing");button.setAttribute("aria-pressed","true");button.querySelector(".speech-label").textContent="停止";statusAudio("正在加载音频…");const p=player.play();if(p)p.catch(()=>{resetSpeechButton(button);statusAudio("请点击音频播放器上的播放三角形。");});}',
'player.onplaying=()=>statusAudio("正在播放 MP3…");',
'player.onended=()=>{resetSpeechButton(activeSpeech?.button);activeSpeech=null;statusAudio("朗读结束。");};',
'player.onerror=()=>{resetSpeechButton(activeSpeech?.button);activeSpeech=null;statusAudio("音频加载失败，请刷新网页。");};'
].join('\n')+'\n';
html=html.slice(0,begin)+playerCode+html.slice(finish);
html=html.replace('else{synth.getVoices();}','');
html=html.replace('$("speechRate").onchange=()=>{if(activeSpeech)stopSpeech("语速已调整，请再次点击朗读。");};','$("speechRate").onchange=()=>{player.playbackRate=Number($("speechRate").value)||1;};');
html=html.replace("$('speechRate').onchange=()=>{if(activeSpeech)stopSpeech('语速已调整，请再次点击朗读。');};","$('speechRate').onchange=()=>{player.playbackRate=Number($('speechRate').value)||1;};");
fs.writeFileSync(out+'/index.html',html);
console.log('Generated '+entries.size+' audio files.');

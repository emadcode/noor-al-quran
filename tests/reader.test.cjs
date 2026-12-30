const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const root=path.join(__dirname,'..');
const real=process.env.NOOR_REAL_FIXTURES;
function fixture(num, count){
  const file=real&&path.join(real,'noor-real-'+num+'.json');
  if(file&&fs.existsSync(file))return JSON.parse(fs.readFileSync(file,'utf8'));
  return {code:200,data:{number:num,edition:{identifier:'quran-uthmani'},ayahs:Array.from({length:count},(_,i)=>({numberInSurah:i+1,text:'TEST FIXTURE — not Quran text '+(i+1)}))}};
}
function make(options={}){
  const dom=new JSDOM(fs.readFileSync(path.join(root,'index.html'),'utf8'),{url:'https://example.test/noor/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window;
  w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
  w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.HTMLMediaElement.prototype.load=function(){};
  w.HTMLMediaElement.prototype.play=function(){this.dispatchEvent(new w.Event('play'));return Promise.resolve()};
  w.HTMLMediaElement.prototype.pause=function(){this.dispatchEvent(new w.Event('pause'))};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
  w.HTMLDialogElement.prototype.close=function(){this.open=false};
  const requests=[];
  const responses=options.responses||{};
  w.fetch=async(url,opts)=>{
    requests.push(url);
    if(responses[url])return responses[url](opts);
    if(url.includes('/surah/1/'))return {ok:true,json:async()=>fixture(1,7)};
    if(url.includes('/surah/2/'))return {ok:true,json:async()=>fixture(2,286)};
    if(url.includes('/ayah/1:1/')){
      const f=real&&path.join(real,'noor-real-tafsir.json');
      const j=f&&fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')):{code:200,data:{surah:{number:1},numberInSurah:1,edition:{identifier:'ar.muyassar'},text:'TEST FIXTURE — not tafsir'}};
      return {ok:true,json:async()=>j}
    }
    return {ok:false,json:async()=>({})};
  };
  if(options.storage)for(const [k,v]of Object.entries(options.storage))w.localStorage.setItem(k,JSON.stringify(v));
  w.eval(fs.readFileSync(path.join(root,'assets/data.js'),'utf8')+'\n'+fs.readFileSync(path.join(root,'assets/app.js'),'utf8')+'\nwindow.__test={state,navigate,loadSurah,playVerse,stopAudio,moveVerse,openStudy,closeStudy,toggleBookmark,setTheme,setMode,changeFont,changeReciter,openIndex,fromLocation,validateSurah,SURAH_DATA,RECITERS};');
  return {dom,w,d:w.document,api:w.__test,requests};
}
test('114 original chapters, 12 existing reciters, home, search and filters',()=>{const {dom,d,api}=make();try{assert.equal(api.SURAH_DATA.length,114);assert.equal(api.RECITERS.length,12);assert.equal(d.querySelectorAll('.surah-row').length,114);assert.ok(d.querySelector('.hero'));const input=d.getElementById('surahSearch');input.value='البقرة';input.dispatchEvent(new dom.window.Event('input'));assert.equal(d.querySelectorAll('.surah-row').length,1);assert.equal(d.querySelector('.surah-row').dataset.s,'2');input.value='١١٤';input.dispatchEvent(new dom.window.Event('input'));assert.equal(d.querySelector('.surah-row').dataset.s,'114');input.value='';input.dispatchEvent(new dom.window.Event('input'));d.querySelector('[data-filter="Medinan"]').click();assert.ok(d.querySelectorAll('.surah-row').length>0);assert.ok(d.querySelectorAll('.surah-row').length<114)}finally{dom.window.close()}});
test('source edition and count verified; exact Quran text rendered, no injected HTML',async()=>{const {dom,d,api}=make();try{assert.equal(await api.navigate('reader',1,1),true);assert.equal(d.querySelectorAll('.verse').length,7);assert.equal(d.querySelector('.verse-text').textContent,fixture(1,7).data.ayahs[0].text);assert.equal(await api.navigate('reader',2,1),true);assert.equal(d.querySelectorAll('.verse').length,286);assert.equal(d.querySelector('.verse-text').textContent,fixture(2,286).data.ayahs[0].text);assert.throws(()=>api.validateSurah({code:200,data:{number:1,edition:{identifier:'wrong'},ayahs:[]}},1));}finally{dom.window.close()}});
test('race: stale surah response never replaces current chapter',async()=>{let release;const old=new Promise(r=>release=r);const {dom,d,api}=make({responses:{'https://api.alquran.cloud/v1/surah/1/quran-uthmani':()=>old}});try{const first=api.navigate('reader',1,1);assert.equal(await api.navigate('reader',2,1),true);release({ok:true,json:async()=>fixture(1,7)});assert.equal(await first,false);assert.equal(d.querySelectorAll('.verse').length,286);assert.equal(api.state.surah,2)}finally{dom.window.close()}});
test('bookmark persistence, count, resume and removal use existing storage key',async()=>{const {dom,w,d,api}=make({storage:{noor_bookmarks:[{s:2,a:4,surahName:'البقرة',date:1},{s:115,a:1}]}});try{assert.equal(api.state.bookmarks.length,1);await api.navigate('reader',1,2);api.toggleBookmark(1,2);assert.equal(JSON.parse(w.localStorage.getItem('noor_bookmarks')).length,2);assert.equal(JSON.parse(w.localStorage.getItem('noor_resume')).a,2);await api.navigate('bookmarks');assert.equal(d.querySelectorAll('.bookmark-row').length,2);api.toggleBookmark(1,2);assert.equal(d.querySelectorAll('.bookmark-row').length,1)}finally{dom.window.close()}});
test('tafsir source and actual text, panel dismiss, mode/font/theme preferences',async()=>{const {dom,w,d,api}=make();try{await api.navigate('reader',1,1);await api.openStudy(1);assert.equal(d.getElementById('studyPanel').hidden,false);assert.ok(d.querySelector('.study-text').textContent.length);if(real&&fs.existsSync(path.join(real,'noor-real-tafsir.json')))assert.equal(d.querySelector('.study-text').textContent,JSON.parse(fs.readFileSync(path.join(real,'noor-real-tafsir.json'),'utf8')).data.text);api.closeStudy();assert.equal(d.getElementById('studyPanel').hidden,true);api.setMode('continuous');assert.ok(d.getElementById('verses').classList.contains('continuous'));api.changeFont(2);assert.equal(api.state.prefs.font,34);api.setTheme('dark');assert.equal(d.documentElement.dataset.theme,'dark');assert.equal(w.localStorage.getItem('noor_theme'),'dark')}finally{dom.window.close()}});
test('playback: exact ayah URL, errors do not advance, repeat, selected reciter, no autoplay after navigation',async()=>{const {dom,w,d,api}=make();try{await api.navigate('reader',1,1);await api.playVerse(1,1);const a=d.getElementById('mainAudio');assert.match(a.src,/Alafasy_128kbps\/001001\.mp3$/);assert.equal(api.state.audioAyah,1);a.dispatchEvent(new w.Event('error'));assert.equal(api.state.audioAyah,1);api.state.prefs.repeat=true;await api.moveVerse(1,true);assert.equal(api.state.audioAyah,1);api.state.prefs.repeat=false;await api.moveVerse(1);assert.equal(api.state.audioAyah,2);api.changeReciter('husary');assert.match(a.src,/Husary_128kbps\/001002\.mp3$/);await api.navigate('reader',2,1);assert.equal(api.state.audioSurah,null);assert.equal(api.state.playing,false)}finally{dom.window.close()}});
test('failure never fabricates Quran text and exposes retry',async()=>{const {dom,d,api}=make({responses:{'https://api.alquran.cloud/v1/surah/1/quran-uthmani':async()=>({ok:true,json:async()=>({code:200,data:{number:1,edition:{identifier:'quran-uthmani'},ayahs:[]}})})}});try{assert.equal(await api.navigate('reader',1,1),false);assert.equal(d.querySelectorAll('.verse').length,0);assert.ok(d.querySelector('[data-action="surah"][data-s="1"]'));assert.match(d.querySelector('.empty-state').textContent,/تعذّر تحميل/)}finally{dom.window.close()}});
test('API strings containing markup are rendered as text, never executable HTML',async()=>{const response=fixture(1,7);response.data.ayahs[0].text='<img src=x onerror="alert(1)"> TEST FIXTURE ONLY';const {dom,d,api}=make({responses:{'https://api.alquran.cloud/v1/surah/1/quran-uthmani':async()=>({ok:true,json:async()=>response})}});try{assert.equal(await api.navigate('reader',1,1),true);assert.equal(d.querySelector('.verse-text').textContent,response.data.ayahs[0].text);assert.equal(d.querySelector('.verse-text img'),null)}finally{dom.window.close()}});

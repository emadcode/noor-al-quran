'use strict';
/* Noor Al-Quran: UI and playback state. Quran text is never generated or edited. */
const $ = id => document.getElementById(id);
const int = n => Number.isInteger(n);
const sInfo = n => SURAH_DATA.find(s => s.n === n);
const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = name => '<svg aria-hidden="true"><use href="assets/icons/lucide.svg#'+name+'"/></svg>';
const ar = n => new Intl.NumberFormat('ar-EG',{useGrouping:false}).format(n);
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key,JSON.stringify(value)); return true; } catch { return false; } };
const rawTheme = () => { try { return localStorage.getItem('noor_theme'); } catch { return null; } };
const state = {
  view:'home', surah:null, selected:null, ayahs:[], reciter:'alafasy', playing:false, audioSurah:null, audioAyah:null,
  loading:false, currentFetch:null, fetchSequence:0, studyFetch:null, studySequence:0, studyAyah:null,
  filter:'all', bookmarks:[], resume:null, cache:new Map(), tafsirCache:new Map(), audioGeneration:0,
  reminderIdx:0, prefs:{font:32,mode:'verse',repeat:false,follow:true,volume:.85}, lastFocus:null, toastTimer:null
};
const audio = $('mainAudio');
const api = 'https://api.alquran.cloud/v1';
const media = matchMedia('(max-width: 820px)');
const studyOverlay = matchMedia('(max-width: 1160px)');
const normalise = value => String(value).normalize('NFKD').replace(/[\u064B-\u065F\u0670\u0640]/g,'').replace(/[أإآٱ]/g,'ا').replace(/[٠-٩]/g,x=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(x))).replace(/[۰-۹]/g,x=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(x))).toLowerCase().trim();
const validVerse = (s,a) => int(s)&&int(a)&&!!sInfo(s)&&a>=1&&a<=sInfo(s).v;
function safeBookmark(b){return b && validVerse(b.s,b.a) ? {s:b.s,a:b.a,date:typeof b.date==='number'?b.date:0}:null}
function initPrefs(){
  const p=read('noor_prefs',{}); if(p&&typeof p==='object'){
    if(int(p.font)&&p.font>=24&&p.font<=48)state.prefs.font=p.font;
    if(['verse','continuous'].includes(p.mode))state.prefs.mode=p.mode;
    if(typeof p.repeat==='boolean')state.prefs.repeat=p.repeat;
    if(typeof p.follow==='boolean')state.prefs.follow=p.follow;
    if(typeof p.volume==='number'&&p.volume>=0&&p.volume<=1)state.prefs.volume=p.volume;
  }
  const r=read('noor_reciter','alafasy');if(RECITERS.some(c=>c.id===r))state.reciter=r;
  const b=read('noor_bookmarks',[]);if(Array.isArray(b)){const seen=new Set();state.bookmarks=b.map(safeBookmark).filter(v=>v&&!seen.has(v.s+':'+v.a)&&seen.add(v.s+':'+v.a));}
  state.resume=safeBookmark(read('noor_resume',null));
  applyPrefs(); updateBookmarkCount(); updateReciterName();
}
function applyPrefs(){
  document.documentElement.style.setProperty('--verse-size',state.prefs.font+'px');
  $('fontValue').textContent=ar(state.prefs.font);
  $('repeatToggle').checked=state.prefs.repeat;$('followToggle').checked=state.prefs.follow;
  $('volume').value=state.prefs.volume;audio.volume=state.prefs.volume;
  document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===state.prefs.mode)));
  $('verses')?.classList.toggle('continuous',state.prefs.mode==='continuous');
  const theme=document.documentElement.dataset.theme;
  $('themeButton').innerHTML=icon(theme==='dark'?'sun':'moon');
  $('themeButton').setAttribute('aria-label',theme==='dark'?'تفعيل المظهر النهاري':'تفعيل المظهر الليلي');
  document.querySelectorAll('[data-theme-choice]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.themeChoice===theme)));
  document.querySelector('meta[name="theme-color"]').content=theme==='dark'?'#12231e':'#173b34';
}
function setTheme(theme){
  if(!['light','dark'].includes(theme))return;
  document.documentElement.dataset.theme=theme;
  try{localStorage.setItem('noor_theme',theme)}catch{}
  applyPrefs();
}
function notify(message){
  $('toast').textContent=message;$('toast').hidden=false;clearTimeout(state.toastTimer);
  state.toastTimer=setTimeout(()=>$('toast').hidden=true,3800);
}
function button(action,label,ic,cls='button-secondary',data=''){
  return '<button type="button" class="'+cls+'" data-action="'+action+'" '+data+'>'+icon(ic)+'<span>'+label+'</span></button>';
}
function empty(title, description, action='', label='', iconName='info', extra=''){
  return '<div class="empty-state">'+icon(iconName)+'<strong>'+safe(title)+'</strong><p>'+safe(description)+'</p>'+(action?button(action,safe(label),'chevron-left','button-primary',extra):'')+'</div>';
}
function setView(view){state.view=view;document.querySelectorAll('.main-nav [data-action],.bottom-nav [data-action]').forEach(b=>{
  const active=b.dataset.action===view||(view==='reader'&&b.dataset.action==='read');
  b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
});}
function routeHash(view,s,a){return view==='reader'?'#surah/'+s+(a&&a!==1?'/verse/'+a:''):view==='bookmarks'?'#bookmarks':'#home'}
function navigate(view,s=1,a=1,replace=false){
  const hash=routeHash(view,s,a);if(location.hash!==hash){if(replace)history.replaceState(null,'',hash);else history.pushState(null,'',hash);}
  return display(view,s,a);
}
function fromLocation(){
  const m=location.hash.match(/^#surah\/(\d{1,3})(?:\/verse\/(\d{1,3}))?$/);
  if(m&&validVerse(+m[1],+(m[2]||1)))return display('reader',+m[1],+(m[2]||1));
  if(location.hash==='#bookmarks')return display('bookmarks');
  if(location.hash==='#main')return;
  return display('home');
}
function cancelLoad(){state.fetchSequence++;state.currentFetch?.abort();state.currentFetch=null;state.loading=false}
function display(view,s,a){
  closeStudy(false);closeIndex(false);
  if(view==='reader')return loadSurah(s,a);
  cancelLoad();setView(view);state.selected=null;
  if(view==='bookmarks')renderBookmarks();else renderHome();
  renderIndex();window.scrollTo({top:0,behavior:'instant'});
}
function goRead(){
  const next=state.surah?{s:state.surah,a:state.selected||1}:state.resume||{s:1,a:1};
  navigate('reader',next.s,next.a);
}
function findSurahs(input,filter){
  const raw=normalise(input);
  const value=raw.replace(/^سور[ةه]\s+/,'');
  const ref=value.match(/^(.+?)\s*(?::|：|\s+(?:ال)?اي[ةه]\s+)\s*(\d+)$/);
  const query=(ref?ref[1]:value).trim();
  const verse=ref?Number(ref[2]):null;
  const matches=SURAH_DATA.filter(s=>{
    const arName=normalise(s.ar);
    if(filter!=='all'&&s.t!==filter)return false;
    if(ref)return (arName===query||arName===query.replace(/ه$/,"ة"))||normalise(s.en)===query||String(s.n)===query;
    return !query||arName.includes(query)||arName.includes(query.replace(/ه$/,"ة"))||normalise(s.en).includes(query)||String(s.n)===query;
  });
  const items=matches.filter(s=>!ref||validVerse(s.n,verse));
  return {ref,items,matches,verse};
}
function renderIndex(){
  const {ref,items,matches,verse}=findSurahs($('surahSearch').value,state.filter);
  if(ref&&!items.length&&matches.length===1){
    $('surahList').innerHTML='<p class="empty-index" role="status">رقم الآية في سورة '+safe(matches[0].ar)+' من ١ إلى '+ar(matches[0].v)+'.</p>';
    return;
  }
  $('surahList').innerHTML=items.length?items.map(s=>'<button class="surah-row '+(state.view==='reader'&&state.surah===s.n?'active':'')+'" type="button" data-action="surah" data-s="'+s.n+'" data-a="'+(verse??1)+'" '+(state.view==='reader'&&state.surah===s.n?'aria-current="page"':'')+'><span class="surah-index">'+ar(s.n)+'</span><span><strong>'+safe(s.ar)+'</strong><small lang="en" dir="ltr">'+safe(s.en)+'</small></span><span class="surah-meta">'+(ref?'الآية '+ar(verse):ar(s.v)+' آية')+'<small>'+ (s.t==='Meccan'?'مكية':'مدنية')+'</small></span></button>').join(''):'<p class="empty-index">لا توجد سورة مطابقة. جرّب اسم السورة أو رقمها أو مرجع آية مثل ٢:٢٥٥.</p>';
}
function openIndex(){
  if(!media.matches){$('surahSearch').focus();return;}
  closeStudy(false);state.lastFocus=document.activeElement;
  $('indexPanel').classList.add('open');$('indexPanel').setAttribute('role','dialog');$('indexPanel').setAttribute('aria-modal','true');
  $('openIndex').setAttribute('aria-expanded','true');$('drawerBackdrop').hidden=false;setOverlay(true,'index');$('surahSearch').focus();
}
function closeIndex(restore=true){
  if(!$('indexPanel').classList.contains('open'))return;
  $('indexPanel').classList.remove('open');$('indexPanel').removeAttribute('role');$('indexPanel').removeAttribute('aria-modal');$('openIndex').setAttribute('aria-expanded','false');
  refreshOverlay();if(restore&&state.lastFocus?.isConnected)state.lastFocus.focus();
}
function setOverlay(active,which){
  $('main').inert=active;document.querySelector('.topbar').inert=active;document.querySelector('.player').inert=active;document.querySelector('.bottom-nav').inert=active;
  $('indexPanel').inert=active&&which!=='index';$('studyPanel').inert=active&&which!=='study';
}
function refreshOverlay(){
  const idx=$('indexPanel').classList.contains('open')&&media.matches,study=!$('studyPanel').hidden&&studyOverlay.matches;
  $('drawerBackdrop').hidden=!(idx||study);setOverlay(idx||study,idx?'index':'study');
}
function renderHome(){
  const recent=state.resume,s=recent?sInfo(recent.s):sInfo(1), quick=[1,2,18,36,55,67,112,114];
  const heroArt=`<svg viewBox="0 0 460 270" preserveAspectRatio="xMinYMid slice" aria-hidden="true">
  <defs>
    <linearGradient id="dusk" x2="0" y2="1"><stop stop-color="#144545"/><stop offset=".58" stop-color="#5d9083"/><stop offset="1" stop-color="#f0c384"/></linearGradient>
    <radialGradient id="haze"><stop stop-color="#ffd98f" stop-opacity=".64"/><stop offset="1" stop-color="#ffe4b4" stop-opacity="0"/></radialGradient>
    <pattern id="noorStars" width="63" height="43" patternUnits="userSpaceOnUse"><circle cx="14" cy="12" r=".9" fill="#fff7cd"/><circle cx="46" cy="28" r=".6" fill="#fff"/></pattern>
    <g id="minaret" fill="#103833"><path d="M-6 0V-94L-10 -105H-5V-128H-8L0 -158L8 -128H5V-105H10L6 -94V0Z"/><path fill="#f4d6a1" d="M-1 -124h2v14h-2zM-8 -103h16v2H-8z"/></g>
    <pattern id="arcade" width="18" height="29" patternUnits="userSpaceOnUse"><path fill="#e5c693" d="M5 28V10Q5 6 9 3Q13 6 13 10V28Z"/></pattern>
  </defs>
  <rect width="460" height="270" fill="url(#dusk)"/><path d="M0 0H460V147H0Z" fill="url(#noorStars)"/>
  <circle cx="122" cy="92" r="106" fill="url(#haze)"/><circle cx="122" cy="92" r="34" fill="#ffedc2"/>
  <g stroke="#ffe6aa" opacity=".52" fill="none"><circle cx="122" cy="92" r="45"/><circle cx="122" cy="92" r="52" stroke-dasharray="1 5"/></g>
  <path fill="#467368" d="M0 140L82 173L148 150L252 185L357 130L460 180V270H0Z"/>
  <path fill="#29584e" d="M0 174Q72 153 170 207T460 180V270H0Z"/>
  <g stroke="#163c35" stroke-width="1.7" fill="none"><path d="M182 66q6 0 9 5q3 -6 10 -6M207 53q5 0 7 4q3 -5 7 -5M222 77q5 0 7 4q3 -5 7 -5"/></g>
  <use href="#minaret" transform="translate(57 227) scale(1.15)"/><use href="#minaret" transform="translate(281 227) scale(.89)"/>
  <g fill="#103833"><path d="M0 216H308V270H0Z M103 217V195H229V217 M107 195C93 147 158 146 166 115C174 146 239 147 225 195Z"/>
  <path d="M67 219Q62 193 87 182Q110 194 106 219M225 219Q222 193 245 182Q270 194 265 219"/>
  <path stroke="#103833" stroke-width="2" d="M166 119V104"/><path d="M165 96a6 6 0 1 0 6 9a6 6 0 0 1 -6 -9"/></g>
  <path fill="url(#arcade)" opacity=".82" d="M72 218H266V257H72Z"/><path d="M0 215Q110 276 295 231T460 214V270H0Z" fill="#092e2b"/>
  </svg>`;
  $('view').innerHTML='<h1 class="sr-only">نور القرآن</h1>'+
  '<section class="hero noor-dawn" aria-label="ابدأ القراءة"><div class="hero-content"><div class="eyebrow">'+icon('book-open')+(recent?'متابعة القراءة':'القرآن الكريم')+'</div><h2>سورة '+safe(s.ar)+'</h2><p>'+(recent?'الآية '+ar(recent.a)+' من '+ar(s.v):'مكية · ٧ آيات')+'</p><div class="hero-actions">'+button('resume',recent?'أكمل القراءة':'ابدأ القراءة','book-open','button-primary')+button('reciters','القرّاء','headphones','button-secondary')+'</div></div><div class="hero-art">'+heroArt+'</div></section>'+
  '<section class="home-section noor-library"><div class="section-head"><h2 id="quickTitle">سور مختارة</h2>'+button('index','جميع السور','list','button-text')+'</div>'+
  '<label class="search-field noor-query">'+icon('search')+'<input id="homeSearch" type="search" autocomplete="off" aria-label="ابحث عن سورة أو آية" placeholder="اسم السورة أو رقم الآية، مثل ٢:٢٥٥"></label>'+
  '<div class="quick-list" id="homeResults"></div></section>'+
  '<section class="home-section quiet-note">'+icon('bookmark')+'<div><strong>احتفظ بآياتك المحفوظة</strong><p>احفظ موضع الآية بضغطة واحدة، وارجع إليها من قسم المحفوظات في أي وقت على هذا الجهاز.</p></div></section>'+
  '<section class="home-section reminder-strip"><div><span class="eyebrow">ذكر وتذكير</span><p id="reminderText" aria-live="polite">'+safe(REMINDERS[state.reminderIdx])+'</p></div>'+button('reminder','ذكر آخر','rotate-ccw','button-text')+'</section>'+
  '<p class="source-note">مصادر النص والتفسير: <a href="https://alquran.cloud/" target="_blank" rel="noopener noreferrer" lang="en">Al Quran Cloud</a> · التلاوات: <a href="https://everyayah.com/" target="_blank" rel="noopener noreferrer" lang="en">EveryAyah</a> · تطوير <a href="https://github.com/emadcode" target="_blank" rel="noopener noreferrer" lang="en">Emad Coder</a></p>';
  const search=$('homeSearch'), results=$('homeResults');
  function refresh(){
    const q=search.value.trim();
    const {items,verse,matches,ref}=q?findSurahs(q,'all'):{items:quick.map(n=>sInfo(n))};
    $('quickTitle').textContent=q?'نتائج البحث · '+ar(items.length):'سور مختارة';
    results.innerHTML=items.map(ch=>'<button type="button" class="quick-row" data-action="surah" data-s="'+ch.n+'" data-a="'+(verse||1)+'"><span class="surah-index">'+ar(ch.n)+'</span><span class="quick-name"><strong>'+safe(ch.ar)+'</strong><small>'+(ref?'الآية '+ar(verse):ar(ch.v)+' آية · '+(ch.t==='Meccan'?'مكية':'مدنية'))+'</small></span>'+icon('chevron-left')+'</button>').join('');
    if(!items.length){
      const empty=document.createElement('p');
      empty.className='empty-index';empty.setAttribute('role','status');
      empty.textContent=ref&&matches.length===1?'اختر آية من ١ إلى '+ar(matches[0].v)+' في سورة '+matches[0].ar:'لا توجد نتائج. جرّب اسم السورة أو رقمها.';
      results.append(empty);
    }
  }
  search.addEventListener('input',refresh);
  search.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&!event.isComposing&&results.querySelectorAll('button').length===1){
      event.preventDefault();results.querySelector('button').click();
    }
  });
  refresh();
}
function jsonFetch(url, controller){
  const timeout=setTimeout(()=>controller.abort(),18000);
  return fetch(url,{signal:controller.signal,headers:{Accept:'application/json'},credentials:'omit'}).then(r=>{if(!r.ok)throw new Error('Network');return r.json()}).finally(()=>clearTimeout(timeout));
}
function validateSurah(json,num){
  const d=json?.data;
  if(json?.code!==200||d?.number!==num||d?.edition?.identifier!=='quran-uthmani'||!Array.isArray(d.ayahs)||d.ayahs.length!==sInfo(num).v||!d.ayahs.every((v,i)=>v.numberInSurah===i+1&&typeof v.text==='string'&&v.text.trim().length>0))throw new Error('Invalid Quran source response');
  return d.ayahs.map(v=>Object.freeze({numberInSurah:v.numberInSurah,text:v.text}));
}
async function loadSurah(num,ayah=1){
  if(!validVerse(num,ayah))return false;
  cancelLoad();const seq=state.fetchSequence;
  if(state.audioSurah&&state.audioSurah!==num)stopAudio();
  state.surah=num;state.selected=ayah;state.ayahs=[];state.loading=true;setView('reader');renderIndex();updatePlayer();
  $('view').innerHTML='<div class="loading-view" role="status"><span class="spinner" aria-hidden="true"></span><strong>جاري تحميل سورة '+safe(sInfo(num).ar)+'</strong><span>من مصدر القرآن الكريم</span></div><div class="loading-skeleton"></div><div class="loading-skeleton"></div>';
  try{
    let ayahs=state.cache.get(num);
    if(!ayahs){const controller=new AbortController();state.currentFetch=controller;const json=await jsonFetch(api+'/surah/'+num+'/quran-uthmani',controller);ayahs=validateSurah(json,num);state.cache.set(num,ayahs);}
    if(seq!==state.fetchSequence||state.view!=='reader'||state.surah!==num)return false;
    state.ayahs=ayahs;state.loading=false;state.currentFetch=null;renderReader();recordReading(num,ayah);
    if(ayah!==1)scrollToAyah(ayah,false);else window.scrollTo({top:0,behavior:'instant'});
    updatePlayer();return true;
  }catch(error){
    if(seq!==state.fetchSequence)return false;
    state.loading=false;state.currentFetch=null;state.ayahs=[];updatePlayer();
    $('view').innerHTML=empty('تعذّر تحميل سورة '+sInfo(num).ar,'لم يتم استلام نص صحيح من المصدر. تحقق من اتصالك بالإنترنت وحاول مرة أخرى.','surah','إعادة المحاولة','alert-circle','data-s="'+num+'" data-a="'+ayah+'"');return false;
  }
}
function recordReading(s,a){
  if(!validVerse(s,a))return;
  state.resume={s,a,date:Date.now()};write('noor_resume',state.resume);
}
function isBookmark(s,a){return state.bookmarks.some(b=>b.s===s&&b.a===a)}
function renderReader(){
  const s=sInfo(state.surah);const isMeccan=s.t==='Meccan';
  const verses=state.ayahs.map(v=>{
    const a=v.numberInSurah,saved=isBookmark(s.n,a),playing=state.audioSurah===s.n&&state.audioAyah===a&&state.playing;
    return '<article class="verse '+(saved?'is-bookmarked ':'')+(playing?'playing ':'')+(state.selected===a?'selected-verse':'')+'" id="verse-'+a+'" data-ayah="'+a+'"><button type="button" class="verse-number" data-action="select-ayah" data-a="'+a+'" aria-label="اختيار الآية '+ar(a)+'">'+ar(a)+'</button><div class="verse-main"><p class="verse-text" dir="rtl">'+safe(v.text)+'</p><div class="verse-actions" role="group" aria-label="إجراءات الآية '+ar(a)+'">'+
      '<button class="verse-action" data-action="play-ayah" data-a="'+a+'" aria-label="استمع إلى الآية '+ar(a)+'">'+icon('play')+' استمع</button>'+
      '<button class="verse-action" data-action="study" data-a="'+a+'">'+icon('book-open')+' تفسير</button>'+
      '<button class="verse-action bookmark-action" data-action="bookmark" data-a="'+a+'" aria-pressed="'+saved+'">'+icon('bookmark')+' <span>'+(saved?'محفوظ':'حفظ')+'</span></button>'+
      '<button class="verse-action" data-action="copy" data-a="'+a+'">'+icon('copy')+' نسخ</button></div></div></article>';
  }).join('');
  $('view').innerHTML='<div class="reader-toolbar"><div class="breadcrumbs"><button data-action="home">الرئيسية</button>'+icon('chevron-left')+'<button data-action="index">السور</button>'+icon('chevron-left')+'<span>'+safe(s.ar)+'</span></div><div class="reader-tools"><div class="segments" aria-label="عرض الآيات"><button data-mode="verse" aria-pressed="'+(state.prefs.mode==='verse')+'">آية بآية</button><button data-mode="continuous" aria-pressed="'+(state.prefs.mode==='continuous')+'">متصل</button></div><button class="icon-button" data-action="settings" aria-label="حجم الخط وإعدادات القراءة">'+icon('type')+'</button></div></div>'+
  '<section class="chapter-banner"><span class="eyebrow">السورة '+ar(s.n)+' من ١١٤</span><h1>سورة '+safe(s.ar)+'</h1><div class="meta-line"><span>'+ar(s.v)+' آية</span><span>'+(isMeccan?'مكية':'مدنية')+'</span><span lang="en" dir="ltr">'+safe(s.en)+'</span></div><div class="chapter-actions">'+button('play-surah','استمع للسورة','play','button-primary')+button('reciters','اختيار القارئ','headphones')+'</div></section>'+
  '<div class="reading-status"><span><strong>القراءة</strong> · النص بالرسم العثماني</span><label><span class="sr-only">انتقل إلى الآية</span><select class="jump-select" id="jumpAyah" aria-label="انتقل إلى الآية">'+state.ayahs.map(v=>'<option value="'+v.numberInSurah+'" '+(v.numberInSurah===state.selected?'selected':'')+'>الآية '+ar(v.numberInSurah)+'</option>').join('')+'</select></label></div>'+
  '<div id="verses" class="verses '+(state.prefs.mode==='continuous'?'continuous':'')+'">'+verses+'</div>'+
  '<div class="chapter-nav">'+(s.n>1?button('surah','السورة السابقة','chevron-right','button-secondary','data-s="'+(s.n-1)+'"'):'<span></span>')+(s.n<114?button('surah','السورة التالية','chevron-left','button-secondary','data-s="'+(s.n+1)+'"'):'')+'</div>'+
  '<p class="source-note">النص من إصدار <a href="https://alquran.cloud/api" target="_blank" rel="noopener noreferrer" lang="en">quran-uthmani · Al Quran Cloud</a>. يُعرض نص المصدر دون تعديل.</p>';
  $('jumpAyah').addEventListener('change',e=>selectAyah(+e.target.value,true));applyPrefs();
}
function scrollToAyah(a,smooth=true){
  const element=$('verse-'+a);if(!element)return;
  element.scrollIntoView({behavior:smooth&&!matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'auto',block:'start'});
}
function selectAyah(a,scroll=false){if(!state.surah||!validVerse(state.surah,a)||!state.ayahs.length)return false;state.selected=a;document.querySelectorAll('.verse.selected-verse').forEach(el=>el.classList.remove('selected-verse'));$('verse-'+a)?.classList.add('selected-verse');recordReading(state.surah,a);if($('jumpAyah'))$('jumpAyah').value=a;if(scroll)scrollToAyah(a);return true}
function updateBookmarkCount(){
  $('bookmarkCount').textContent=ar(state.bookmarks.length);$('bookmarkCount').hidden=!state.bookmarks.length;
}
function toggleBookmark(s,a){
  if(!validVerse(s,a))return;const index=state.bookmarks.findIndex(b=>b.s===s&&b.a===a);const added=index<0;
  if(added)state.bookmarks.unshift({s,a,date:Date.now()});else state.bookmarks.splice(index,1);
  const persisted=write('noor_bookmarks',state.bookmarks);updateBookmarkCount();
  if(state.view==='reader'&&state.surah===s){const row=$('verse-'+a);row?.classList.toggle('is-bookmarked',added);const btn=row?.querySelector('.bookmark-action');if(btn){btn.setAttribute('aria-pressed',String(added));btn.querySelector('span').textContent=added?'محفوظ':'حفظ';}}
  if(state.view==='bookmarks')renderBookmarks();
  notify(!persisted?'تم تحديث القائمة لهذه الجلسة فقط؛ التخزين المحلي غير متاح.':added?'تم حفظ الآية في المحفوظات':'تم حذف الآية من المحفوظات');
}
function renderBookmarks(){
  const rows=state.bookmarks.map(b=>'<div class="bookmark-row"><button class="bookmark-link" data-action="surah" data-s="'+b.s+'" data-a="'+b.a+'"><span class="continue-icon">'+icon('bookmark')+'</span><span><strong>سورة '+safe(sInfo(b.s).ar)+'</strong><small>الآية '+ar(b.a)+'</small></span></button><button data-action="bookmark-play" data-s="'+b.s+'" data-a="'+b.a+'" class="icon-button" aria-label="استمع إلى الآية">'+icon('play')+'</button><button data-action="remove-bookmark" data-s="'+b.s+'" data-a="'+b.a+'" class="icon-button" aria-label="حذف حفظ الآية">'+icon('trash-2')+'</button></div>').join('');
  $('view').innerHTML='<div class="bookmarks-title"><div><h1>المحفوظات</h1><p class="eyebrow">'+ar(state.bookmarks.length)+' آية محفوظة على هذا الجهاز</p></div>'+icon('bookmark')+'</div>'+(rows?'<div class="bookmark-list">'+rows+'</div>':empty('ليس لديك آيات محفوظة بعد','افتح سورة واضغط حفظ بجوار أي آية للرجوع إليها لاحقًا.','read','انتقل للقراءة','bookmark'));
}
async function copyAyah(a){
  const v=state.ayahs.find(v=>v.numberInSurah===a);if(!v)return;
  try{await navigator.clipboard.writeText(v.text+'\n'+sInfo(state.surah).ar+' - '+ar(a));notify('تم نسخ الآية')}
  catch{notify('تعذّر النسخ. يمكنك تحديد نص الآية ونسخه يدويًا.')}
}
function refreshStudy(){refreshOverlay();if(studyOverlay.matches){$('studyPanel').setAttribute('role','dialog');$('studyPanel').setAttribute('aria-modal','true')}else{$('studyPanel').removeAttribute('role');$('studyPanel').removeAttribute('aria-modal')}}
async function openStudy(a){
  const s=state.surah,v=state.ayahs.find(x=>x.numberInSurah===a);if(!v)return;
  state.lastFocus=document.activeElement;state.studyFetch?.abort();const seq=++state.studySequence;state.studyAyah=a;selectAyah(a);
  $('studyPanel').hidden=false;$('workspace').classList.add('study-open');refreshStudy();
  const prefix='<p class="study-ref">سورة '+safe(sInfo(s).ar)+' · الآية '+ar(a)+'</p><p class="study-ayah" dir="rtl">'+safe(v.text)+'</p><h3 class="study-label">التفسير الميسر</h3>';
  $('studyContent').innerHTML=prefix+'<p class="study-text" role="status">جاري تحميل التفسير…</p>';$('closeStudy').focus();
  try{
    const key=s+':'+a;let text=state.tafsirCache.get(key);
    if(!text){const controller=new AbortController();state.studyFetch=controller;const result=await jsonFetch(api+'/ayah/'+key+'/ar.muyassar',controller);
      if(result?.code!==200||result.data?.surah?.number!==s||result.data?.numberInSurah!==a||result.data?.edition?.identifier!=='ar.muyassar'||typeof result.data?.text!=='string'||!result.data.text.trim())throw new Error('Invalid tafsir response');
      text=result.data.text;state.tafsirCache.set(key,text);
    }
    if(seq!==state.studySequence||$('studyPanel').hidden)return;
    $('studyContent').innerHTML=prefix+'<p class="study-text">'+safe(text)+'</p><p class="source-note">المصدر: <a href="https://alquran.cloud/api" target="_blank" rel="noopener noreferrer">التفسير الميسر · Al Quran Cloud</a></p>';
  }catch{if(seq!==state.studySequence||$('studyPanel').hidden)return;$('studyContent').innerHTML=prefix+'<p class="study-text">تعذّر تحميل التفسير. تحقق من الاتصال ثم أعد المحاولة.</p>'+button('study','إعادة المحاولة','rotate-ccw','button-secondary','data-a="'+a+'"')}
}
function closeStudy(restore=true){if($('studyPanel').hidden)return;state.studyFetch?.abort();state.studySequence++;$('studyPanel').hidden=true;$('workspace').classList.remove('study-open');$('studyPanel').removeAttribute('role');$('studyPanel').removeAttribute('aria-modal');refreshOverlay();if(restore&&state.lastFocus?.isConnected)state.lastFocus.focus()}
function time(n){return Number.isFinite(n)&&n>=0?Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0'):'0:00'}
function updateReciterName(){const r=RECITERS.find(r=>r.id===state.reciter)||RECITERS[0];$('reciterName').textContent=r.ar;$('reciterName').parentElement.setAttribute('aria-label','اختيار القارئ، '+r.ar)}
function updatePlayer(){
  const s=state.audioSurah||((state.view==='reader'&&!state.loading&&state.ayahs.length)?state.surah:null);
  const a=state.audioAyah;
  $('playerTitle').textContent=s?'سورة '+sInfo(s).ar:'التلاوة';$('playerSubtitle').textContent=s?(a?'الآية '+ar(a)+' من '+ar(sInfo(s).v):'جاهز للاستماع · '+ar(sInfo(s).v)+' آية'):'اختر سورة للاستماع';
  for(const id of ['prevBtn','playBtn','nextBtn'])$(id).disabled=!s;
  $('playBtn').innerHTML=icon(state.playing?'pause':'play');$('playBtn').setAttribute('aria-label',state.playing?'إيقاف مؤقت':'تشغيل التلاوة');
  document.querySelectorAll('.verse.playing').forEach(el=>el.classList.remove('playing'));
  if(state.view==='reader'&&state.surah===state.audioSurah&&state.playing)$('verse-'+state.audioAyah)?.classList.add('playing');
}
function resetProgress(){$('elapsed').textContent='0:00';$('duration').textContent='0:00';$('seek').value=0;$('seek').disabled=true}
function stopAudio(){state.audioGeneration++;audio.pause();audio.removeAttribute('src');audio.load();state.playing=false;state.audioSurah=null;state.audioAyah=null;resetProgress();updatePlayer()}
function audioUrl(s,a){const r=RECITERS.find(c=>c.id===state.reciter)||RECITERS[0];return 'https://everyayah.com/data/'+r.folder+'/'+String(s).padStart(3,'0')+String(a).padStart(3,'0')+'.mp3'}
async function playVerse(s,a,start=true){
  if(!validVerse(s,a))return false;
  const generation=++state.audioGeneration;audio.pause();state.playing=false;
  state.audioSurah=s;state.audioAyah=a;resetProgress();audio.src=audioUrl(s,a);audio.load();
  if(state.view==='reader'&&state.surah===s){selectAyah(a,state.prefs.follow);}updatePlayer();
  if(!start)return true;
  try{await audio.play();if(generation!==state.audioGeneration)return false;return true}
  catch{if(generation!==state.audioGeneration)return false;state.playing=false;updatePlayer();notify('تعذّر بدء التلاوة. اضغط تشغيل لإعادة المحاولة أو اختر قارئًا آخر.');return false}
}
function togglePlay(){
  if(state.playing){audio.pause();return}
  if(state.audioSurah&&state.audioAyah){if(!audio.getAttribute('src')||audio.error){playVerse(state.audioSurah,state.audioAyah);return}
    const g=state.audioGeneration;audio.play().catch(()=>{if(g===state.audioGeneration)notify('تعذّر تشغيل التلاوة. تحقق من الاتصال.');});return;}
  if(state.view==='reader'&&state.ayahs.length)playVerse(state.surah,state.selected||1);
}
async function moveVerse(direction,ended=false){
  const s=state.audioSurah||state.surah;if(!s||(!state.audioSurah&&!state.ayahs.length))return;const current=state.audioAyah||state.selected||1;
  if(ended&&state.prefs.repeat){playVerse(s,current);return}
  let nextS=s,nextA=current+direction;
  if(nextA<1){if(s<=1){notify('أنت في بداية المصحف');return}nextS=s-1;nextA=sInfo(nextS).v}
  if(nextA>sInfo(s).v){if(s>=114){stopAudio();notify('انتهت التلاوة');return}nextS=s+1;nextA=1}
  if(state.view==='reader'&&state.surah!==nextS){const ok=await navigate('reader',nextS,nextA);if(!ok)return}
  playVerse(nextS,nextA);
}
function openReciters(){
  $('reciterList').innerHTML=RECITERS.map(r=>'<button type="button" class="reciter-row '+(r.id===state.reciter?'selected':'')+'" data-action="choose-reciter" data-id="'+r.id+'" aria-pressed="'+(r.id===state.reciter)+'"><span class="reciter-letter">'+safe(r.initial)+'</span><div><strong>'+safe(r.ar)+'</strong><small dir="ltr" lang="en">'+safe(r.en)+'</small></div>'+icon(r.id===state.reciter?'check':'headphones')+'</button>').join('');$('recitersDialog').showModal();
}
function changeReciter(id){if(!RECITERS.some(r=>r.id===id))return;const was=state.playing,s=state.audioSurah,a=state.audioAyah;state.reciter=id;write('noor_reciter',id);updateReciterName();$('recitersDialog').close();if(s&&a)playVerse(s,a,was);notify('تم اختيار '+RECITERS.find(r=>r.id===id).ar)}
function setupAudio(){
  audio.addEventListener('play',()=>{state.playing=true;updatePlayer()});
  audio.addEventListener('pause',()=>{state.playing=false;updatePlayer()});
  audio.addEventListener('ended',()=>{state.playing=false;updatePlayer();moveVerse(1,true)});
  audio.addEventListener('loadedmetadata',()=>{const valid=Number.isFinite(audio.duration)&&audio.duration>0;$('duration').textContent=time(audio.duration);$('seek').disabled=!valid});
  audio.addEventListener('timeupdate',()=>{if(Number.isFinite(audio.duration)&&audio.duration>0){$('seek').value=1000*audio.currentTime/audio.duration;$('elapsed').textContent=time(audio.currentTime)}});
  audio.addEventListener('error',()=>{if(!state.audioSurah||!audio.getAttribute('src'))return;state.playing=false;updatePlayer();notify('حدث خطأ في تحميل التلاوة. أعد التشغيل أو اختر قارئًا آخر. لم يتم تجاوز الآية.')});
  $('seek').addEventListener('input',e=>{if(Number.isFinite(audio.duration)&&audio.duration>0)audio.currentTime=Math.min(audio.duration,Number(e.target.value)/1000*audio.duration)});
  $('volume').addEventListener('input',e=>{state.prefs.volume=Number(e.target.value);audio.volume=state.prefs.volume;write('noor_prefs',state.prefs)});
}
function setMode(mode){if(!['verse','continuous'].includes(mode))return;state.prefs.mode=mode;write('noor_prefs',state.prefs);applyPrefs()}
function changeFont(delta){state.prefs.font=Math.max(24,Math.min(48,state.prefs.font+delta));write('noor_prefs',state.prefs);applyPrefs()}
function settings(){$('settingsDialog').showModal();applyPrefs()}
function setupEvents(){
  document.addEventListener('click',async e=>{
    const b=e.target.closest('button');if(!b||b.disabled)return;
    if(b.dataset.filter){state.filter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));renderIndex();return}
    if(b.dataset.mode){setMode(b.dataset.mode);return}
    if(b.dataset.themeChoice){setTheme(b.dataset.themeChoice);return}
    const a=Number(b.dataset.a||1),s=Number(b.dataset.s||state.surah||1);
    switch(b.dataset.action){
      case 'home':navigate('home');break;case 'read':goRead();break;case 'bookmarks':navigate('bookmarks');break;case 'index':openIndex();break;case 'close-index':closeIndex();break;
      case 'resume':{const r=state.resume||{s:1,a:1};navigate('reader',r.s,r.a);break}
      case 'surah':navigate('reader',s,a);break;case 'settings':settings();break;case 'reciters':openReciters();break;
      case 'play':togglePlay();break;case 'play-surah':playVerse(state.surah,1);break;case 'play-ayah':playVerse(state.surah,a);break;
      case 'previous':moveVerse(-1);break;case 'next':moveVerse(1);break;
      case 'bookmark':toggleBookmark(state.surah,a);break;case 'remove-bookmark':toggleBookmark(s,a);break;
      case 'bookmark-play':{if(await navigate('reader',s,a))playVerse(s,a);break}
      case 'select-ayah':selectAyah(a,false);break;case 'reminder':state.reminderIdx=(state.reminderIdx+1)%REMINDERS.length;if($('reminderText'))$('reminderText').textContent=REMINDERS[state.reminderIdx];break;
      case 'study':openStudy(a);break;case 'close-study':closeStudy();break;case 'copy':copyAyah(a);break;
      case 'choose-reciter':changeReciter(b.dataset.id);break;case 'font-down':changeFont(-2);break;case 'font-up':changeFont(2);break;
    }
  });
  const search=$('surahSearch');
  search.placeholder='اسم السورة أو رقمها أو ٢:٢٥٥';
  search.setAttribute('aria-label','ابحث باسم السورة أو رقمها أو مرجع الآية مثل ٢:٢٥٥');
  search.addEventListener('keydown',event=>{
    if(event.key!=='Enter'||event.isComposing)return;
    const rows=$('surahList').querySelectorAll('.surah-row');
    if(rows.length===1){event.preventDefault();rows[0].click();}
  });
  search.addEventListener('input',renderIndex);$('openIndex').addEventListener('click',openIndex);
  $('drawerBackdrop').addEventListener('click',()=>{if($('indexPanel').classList.contains('open'))closeIndex();else closeStudy()});
  $('themeButton').addEventListener('click',()=>setTheme(document.documentElement.dataset.theme==='dark'?'light':'dark'));
  $('repeatToggle').addEventListener('change',e=>{state.prefs.repeat=e.target.checked;write('noor_prefs',state.prefs)});
  $('followToggle').addEventListener('change',e=>{state.prefs.follow=e.target.checked;write('noor_prefs',state.prefs)});
  for(const id of ['settingsDialog','recitersDialog'])$(id).addEventListener('click',e=>{if(e.target===$(id))$(id).close()});
  document.addEventListener('keydown',e=>{
    if($('settingsDialog').open||$('recitersDialog').open)return;
    if(e.key==='Escape'){if($('indexPanel').classList.contains('open'))closeIndex();else if(!$('studyPanel').hidden)closeStudy();return}
    const activeOverlay=$('indexPanel').classList.contains('open')?$('indexPanel'):(!$('studyPanel').hidden&&studyOverlay.matches?$('studyPanel'):null);
    if(e.key==='Tab'&&activeOverlay){const buttons=[...activeOverlay.querySelectorAll('button:not(:disabled),input,a[href]')];if(buttons.length){if(e.shiftKey&&document.activeElement===buttons[0]){e.preventDefault();buttons.at(-1).focus()}else if(!e.shiftKey&&document.activeElement===buttons.at(-1)){e.preventDefault();buttons[0].focus()}}return}
  });
  window.addEventListener('popstate',fromLocation);window.addEventListener('hashchange',e=>{if(!e.newURL.endsWith('#main'))fromLocation()});
  media.addEventListener('change',e=>{if(!e.matches)closeIndex(false);refreshOverlay()});
  studyOverlay.addEventListener('change',()=>{if(!$('studyPanel').hidden)refreshStudy()});
}
initPrefs();setupAudio();setupEvents();renderIndex();fromLocation();

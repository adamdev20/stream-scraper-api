var B1="https://api.adamsnyder.my.id",B2="https://apiv2.adamsnyder.my.id",cur=B1,tab="all";
function $(i){return document.getElementById(i)}
var tt;function toast(m){var t=$('toast');t.textContent=m;t.classList.add('on');clearTimeout(tt);tt=setTimeout(function(){t.classList.remove('on')},1500)}
function copy(x){function fb(){try{var t=document.createElement('textarea');t.value=x;t.setAttribute('readonly','');t.style.cssText='position:fixed;top:0;opacity:0';document.body.appendChild(t);t.select();var r=document.execCommand('copy');document.body.removeChild(t);toast(r?'Tersalin ✓':'Gagal menyalin')}catch(e){toast('Gagal menyalin')}}
if(navigator.clipboard&&window.isSecureContext){navigator.clipboard.writeText(x).then(function(){toast('Tersalin ✓')},fb)}else fb()}
function runTry(b){var o=b.parentNode.querySelector('.tryout');o.hidden=false;o.textContent='Memuat...';var u=b.dataset.try.split('{BASE}').join(cur),t0=Date.now(),ctl=window.AbortController?new AbortController():null,to=setTimeout(function(){if(ctl)ctl.abort()},12000);
fetch(u,ctl?{signal:ctl.signal}:{}).then(function(r){return r.text().then(function(tx){clearTimeout(to);var j;try{j=JSON.stringify(JSON.parse(tx),null,2)}catch(e){j=tx}o.textContent='HTTP '+r.status+' · '+(Date.now()-t0)+' ms\n\n'+(j.length>4000?j.slice(0,4000)+'\n... (dipotong)':j)})}).catch(function(){clearTimeout(to);o.textContent='Tidak bisa terhubung dari halaman ini. Salin URL lalu buka di tab baru atau terminal.'})}
function setBase(b){cur=b;[].forEach.call(document.querySelectorAll('.bu'),function(s){s.textContent=b});[].forEach.call(document.querySelectorAll('#srv button'),function(x){x.classList.toggle('on',x.dataset.b===b)})}
function filter(){var v=$('q').value.trim().toLowerCase(),n=0;
[].forEach.call(document.querySelectorAll('.grp'),function(g){var ok=tab==='all'||tab===g.dataset.g,c=0;
[].forEach.call(g.querySelectorAll('details.ep'),function(d){var m=!v||d.dataset.s.indexOf(v)>-1;d.hidden=!m;if(m)c++});
g.hidden=!(ok&&c);if(ok)n+=c});$('empty').hidden=!!n}
document.addEventListener('click',function(e){
if(e.target.closest('summary'))document.body.classList.remove('nav-open');
var tr=e.target.closest('[data-try]');if(tr){e.preventDefault();runTry(tr);return}
var c=e.target.closest('[data-c]');if(c){e.preventDefault();e.stopPropagation();copy(c.dataset.c.split('{BASE}').join(cur));return}
var b=e.target.closest('[data-b]');if(b){setBase(b.dataset.b);return}
var t=e.target.closest('.tab');if(t){[].forEach.call(document.querySelectorAll('.tab'),function(x){x.classList.toggle('on',x===t)});[].forEach.call(document.querySelectorAll('.pane'),function(p){p.hidden=p.id!==t.dataset.k});return}
var s=e.target.closest('#seg button');if(s){tab=s.dataset.g;[].forEach.call(document.querySelectorAll('#seg button'),function(x){x.classList.toggle('on',x===s)});filter();return}
if(e.target.closest('#side a')||e.target.id==='shade')document.body.classList.remove('nav-open')});
$('cpcode').onclick=function(){copy(document.querySelector('.pane:not([hidden])').textContent)};
$('q').addEventListener('input',filter);
$('menu').onclick=function(){var open=document.body.classList.toggle('nav-open');$('menu').setAttribute('aria-expanded',open)};
$('searchbtn').onclick=function(){document.body.classList.remove('nav-open');$('menu').setAttribute('aria-expanded','false');document.getElementById('endpoint').scrollIntoView();setTimeout(function(){$('q').focus({preventScroll:true})},250)};
document.addEventListener('keydown',function(e){if(e.key==='Escape'){document.body.classList.remove('nav-open');$('menu').setAttribute('aria-expanded','false')}});
function curTheme(){return document.documentElement.getAttribute('data-theme')==='night'?'night':'dim'}
function syncTheme(){var n=curTheme()==='night';$('theme').setAttribute('aria-pressed',n);$('theme').title=n?'Tema malam aktif':'Tema redup aktif'}
try{document.documentElement.setAttribute('data-theme',localStorage.getItem('theme')==='night'?'night':'dim')}catch(e){}
$('theme').onclick=function(){var t=curTheme()==='dim'?'night':'dim';document.documentElement.setAttribute('data-theme',t);try{localStorage.setItem('theme',t)}catch(e){}syncTheme()};
syncTheme();
function onScroll(){var d=document.documentElement,max=d.scrollHeight-d.clientHeight;$('progress').style.transform='scaleX('+(max>0?d.scrollTop/max:0)+')';$('totop').hidden=d.scrollTop<500}
addEventListener('scroll',onScroll,{passive:true});onScroll();
$('totop').onclick=function(){scrollTo({top:0})};
document.addEventListener('keydown',function(e){if(e.key==='/'&&!/INPUT|TEXTAREA/.test(document.activeElement.tagName)){e.preventDefault();$('searchbtn').click()}});
var links=[].slice.call(document.querySelectorAll('#side a'));
if('IntersectionObserver' in window){var io=new IntersectionObserver(function(es){es.forEach(function(en){if(en.isIntersecting)links.forEach(function(a){a.classList.toggle('on',a.getAttribute('href')==='#'+en.target.id)})})},{rootMargin:'-20% 0px -70% 0px'});[].forEach.call(document.querySelectorAll('main section'),function(s){io.observe(s)})}

;(function(){if(matchMedia('(prefers-reduced-motion:reduce)').matches)return;
var h=document.querySelector('.hero');
if(h&&matchMedia('(hover:hover)').matches){h.addEventListener('pointermove',function(e){var r=h.getBoundingClientRect();h.style.setProperty('--x',((r.left+r.width/2-e.clientX)/r.width*18)+'px');h.style.setProperty('--y',((r.top+r.height/2-e.clientY)/r.height*14)+'px')});h.addEventListener('pointerleave',function(){h.style.setProperty('--x','0px');h.style.setProperty('--y','0px')})}
if('IntersectionObserver' in window){var o=new IntersectionObserver(function(l){l.forEach(function(x){if(x.isIntersecting){x.target.classList.remove('js-in');o.unobserve(x.target)}})});
document.querySelectorAll('main section').forEach(function(s){if(s.getBoundingClientRect().top>innerHeight){s.classList.add('js-in');o.observe(s)}})}})();

;(function(){
var all=function(s){return Array.prototype.slice.call(document.querySelectorAll(s))};
all('.step').forEach(function(s){var path=(s.querySelector('small').textContent.match(/\/\w+/)||[''])[0];
s.tabIndex=0;s.setAttribute('role','button');
function go(){var t=all('details.ep').filter(function(d){return d.getAttribute('data-s').indexOf(path)>-1})[0];
if(t){t.open=true}(t||document.getElementById('endpoint')).scrollIntoView({block:'center'})}
s.onclick=go;s.onkeydown=function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();go()}}});
var faq=all('#faq details');faq.forEach(function(d){d.addEventListener('toggle',function(){if(d.open)faq.forEach(function(o){if(o!==d)o.open=false})})});
var links=all('#dock a'),secs=links.map(function(a){return document.querySelector(a.getAttribute('href'))});
function spy(){var n=0;secs.forEach(function(s,i){if(s.getBoundingClientRect().top<innerHeight*.4)n=i});links.forEach(function(a,i){a.classList.toggle('on',i===n);if(i===n)a.setAttribute('aria-current','true');else a.removeAttribute('aria-current')})}
addEventListener('scroll',spy,{passive:true});spy();
all('.athena,.angel').forEach(function(img){img.onclick=function(){if(img.animate&&!matchMedia('(prefers-reduced-motion:reduce)').matches)img.animate([{scale:'1',rotate:'0deg'},{scale:'1.08',rotate:'-3deg'},{scale:'1',rotate:'0deg'}],{duration:500,easing:'ease-out'})}});
})();

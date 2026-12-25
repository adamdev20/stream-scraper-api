var FX=(function(){var v=null;try{v=localStorage.getItem('fx')}catch(e){}var on=v?v==='on':!matchMedia('(prefers-reduced-motion:reduce)').matches;document.documentElement.classList.add(on?'fx-on':'fx-off');
var b=document.getElementById('fxbtn');if(b){b.textContent=on?'Efek: nyala':'Efek: mati';b.setAttribute('aria-pressed',on);b.onclick=function(){try{localStorage.setItem('fx',on?'off':'on')}catch(e){}location.reload()}}return on})();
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

;(function(){if(!FX)return;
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
all('.athena,.angel').forEach(function(img){img.onclick=function(){if(img.animate&&FX)img.animate([{scale:'1',rotate:'0deg'},{scale:'1.08',rotate:'-3deg'},{scale:'1',rotate:'0deg'}],{duration:500,easing:'ease-out'})}});
})();

;(function(){
if(!FX)return;
var c=document.getElementById('embers'),x=c.getContext('2d'),W,H,P=[],mx=-999,my=-999;
function size(){var r=Math.min(devicePixelRatio||1,2);W=innerWidth;H=innerHeight;c.width=W*r;c.height=H*r;x.setTransform(r,0,0,r,0,0)}
function make(px,py,burst){return{x:px,y:py,r:Math.random()*2.6+1.4,vx:(Math.random()-.5)*(burst?4:.3),vy:burst?(Math.random()-.5)*4:-(Math.random()*1.1+.4),life:burst?60:1e9,c:['#ffb347','#ff7a3d','#ffd27a','#e8503a'][Math.random()*4|0]}}
size();addEventListener('resize',size);
for(var i=0,n=innerWidth<700?45:100;i<n;i++)P.push(make(Math.random()*W,Math.random()*H));
addEventListener('pointermove',function(e){mx=e.clientX;my=e.clientY},{passive:true});
addEventListener('pointerdown',function(e){for(var i=0;i<14&&P.length<220;i++)P.push(make(e.clientX,e.clientY,true))},{passive:true});
(function draw(){x.clearRect(0,0,W,H);
for(var i=P.length-1;i>=0;i--){var p=P[i],dx=p.x-mx,dy=p.y-my,q=dx*dx+dy*dy;
if(q<8100&&q>1){p.x+=dx/Math.sqrt(q)*1.2;p.y+=dy/Math.sqrt(q)*1.2}
p.x+=p.vx;p.y+=p.vy;p.life--;if(p.life<0){P.splice(i,1);continue}
if(p.y<-5){p.y=H+5;p.x=Math.random()*W}
x.globalAlpha=Math.min(.9,p.life/60)*(.7+.3*Math.sin(p.y/14));x.fillStyle=p.c;x.shadowColor=p.c;x.shadowBlur=10;x.beginPath();x.arc(p.x,p.y,p.r,0,7);x.fill()}
requestAnimationFrame(draw)})();
/* sorot dan miring mengikuti kursor */
Array.prototype.forEach.call(document.querySelectorAll('.step,details,.basebox'),function(el){el.classList.add('glow');
el.addEventListener('pointermove',function(e){var r=el.getBoundingClientRect();el.style.setProperty('--mx',(e.clientX-r.left)+'px');el.style.setProperty('--my',(e.clientY-r.top)+'px')})});
Array.prototype.forEach.call(document.querySelectorAll('.athena,.angel'),function(img){
img.addEventListener('pointermove',function(e){var r=img.getBoundingClientRect();img.style.transform='perspective(600px) rotateY('+((e.clientX-r.left)/r.width-.5)*18+'deg) rotateX('+(.5-(e.clientY-r.top)/r.height)*12+'deg)'});
img.addEventListener('pointerleave',function(){img.style.transform=''})});
})();

;(function(){if(!FX)return;
var h=document.querySelector('.hero');if(!h)return;
for(var i=0;i<9;i++){var f=document.createElement('i');f.className='feather';f.setAttribute('aria-hidden','true');f.style.cssText='left:'+(8+Math.random()*86)+'%;animation-duration:'+(7+Math.random()*7)+'s;animation-delay:-'+(Math.random()*12)+'s';h.appendChild(f)}
})();

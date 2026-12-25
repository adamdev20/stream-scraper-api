var FX=(function(){var v=null;try{v=localStorage.getItem('fx')}catch(e){}var on=v!=='off';document.documentElement.classList.add(on?'fx-on':'fx-off');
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
var c=document.getElementById('embers'),x=c.getContext('2d'),W,H,hero=document.querySelector('.hero'),E=[],F=[],mx=-999,my=-999,wind=0,last=0;
function rnd(a,b){return a+Math.random()*(b-a)}
function size(){var r=Math.min(devicePixelRatio||1,2);W=innerWidth;H=innerHeight;c.width=W*r;c.height=H*r;x.setTransform(r,0,0,r,0,0)}
size();addEventListener('resize',size);
/* bara: inti panas, mendingin dari kuning ke merah */
function glow(col){var s=document.createElement('canvas');s.width=s.height=32;var g=s.getContext('2d'),q=g.createRadialGradient(16,16,0,16,16,16);q.addColorStop(0,'#fff');q.addColorStop(.12,col);q.addColorStop(.4,col+'44');q.addColorStop(1,col+'00');g.fillStyle=q;g.fillRect(0,0,32,32);return s}
var G=[glow('#ffd27a'),glow('#ff8a2b'),glow('#d93a1a')];
function ember(px,py,burst){var deep=Math.pow(Math.random(),2);return{x:px,y:py,s:.6+deep*2.2,vx:burst?rnd(-160,160):rnd(-12,12),vy:burst?rnd(-220,60):-rnd(25,60)-deep*55,age:0,max:burst?rnd(.5,1.3):rnd(3,8),ph:rnd(0,7),burst:burst}}
/* bulu: tulang melengkung dan serat halus, digambar sekali */
function sprite(){var s=document.createElement('canvas');s.width=80;s.height=220;var g=s.getContext('2d');g.lineCap='round';
for(var i=0;i<150;i++){var t=i/150,y=16+t*172,sx=40+Math.sin(t*3)*4,w=Math.sin(Math.PI*Math.pow(t,.75))*30+2;
[-1,1].forEach(function(side){if(Math.random()<.05)return;g.strokeStyle='rgba('+(236+rnd(0,19)|0)+','+(230+rnd(0,18)|0)+',218,'+rnd(.25,.7)+')';g.lineWidth=rnd(.6,1.3);g.beginPath();g.moveTo(sx,y);var l=w*rnd(.8,1.05)*(side<0?.75:1);g.quadraticCurveTo(sx+side*l*.6,y-6,sx+side*l,y-rnd(14,22));g.stroke()})}
g.strokeStyle='#cfc3a8';g.lineWidth=1.8;g.beginPath();g.moveTo(40,14);g.quadraticCurveTo(50,110,38,214);g.stroke();return s}
var S=[sprite(),sprite(),sprite()];
function feather(first){return{x:rnd(.05,.95),y:first?rnd(0,1):-.15,len:rnd(34,70),ph:rnd(0,7),sp:rnd(.8,1.5),amp:rnd(30,70),fall:rnd(18,34),img:S[Math.random()*3|0]}}
for(var i=0,n=W<700?35:80;i<n;i++)E.push(ember(rnd(0,W),rnd(0,H)));
for(i=0,n=W<700?6:11;i<n;i++)F.push(feather(true));
addEventListener('pointermove',function(e){mx=e.clientX;my=e.clientY},{passive:true});
addEventListener('pointerdown',function(e){for(var i=0;i<18&&E.length<220;i++)E.push(ember(e.clientX,e.clientY,true))},{passive:true});
function draw(now){var dt=Math.min((now-last)/1000||0,.05),t=now/1000;last=now;wind=Math.sin(t*.31)*14+Math.sin(t*.83)*7;x.clearRect(0,0,W,H);
var r=hero.getBoundingClientRect();
if(r.bottom>0){x.save();x.beginPath();x.rect(r.left,r.top,r.width,r.height);x.clip();
F.forEach(function(f,i){var sw=Math.sin(t*f.sp+f.ph);f.y+=f.fall*(.4+Math.abs(sw))*dt/r.height;f.x+=wind*.4*dt/r.width;if(f.y>1.15)F[i]=feather();
x.save();x.translate(r.left+f.x*r.width+sw*f.amp,r.top+f.y*r.height);x.rotate(1.1*Math.cos(t*f.sp+f.ph)+.5*sw);x.scale(.35+.65*Math.abs(Math.cos(t*.7+f.ph)),1);x.globalAlpha=.85;var h=f.len,w=h*80/220;x.drawImage(f.img,-w/2,-h/2,w,h);x.restore()});x.restore()}
x.globalCompositeOperation='lighter';
for(var i=E.length-1;i>=0;i--){var p=E[i];p.age+=dt;
if(p.age>p.max||p.y<-20){if(p.burst){E.splice(i,1)}else E[i]=ember(rnd(0,W),H+rnd(0,30));continue}
var dx=p.x-mx,dy=p.y-my,q=Math.sqrt(dx*dx+dy*dy);if(q<90&&q>1){p.vx+=dx/q*260*dt;p.vy+=dy/q*260*dt}
p.vx+=(Math.sin(t*2.3+p.ph+p.y*.02)*40+wind-p.vx)*1.4*dt;if(p.burst)p.vy+=90*dt;
p.x+=p.vx*dt;p.y+=p.vy*dt;
var k=p.age/p.max,flick=.7+.3*Math.sin(t*17+p.ph*5)*Math.sin(t*7+p.ph),sz=p.s*7*(1-k*.5),len=1+Math.min(Math.hypot(p.vx,p.vy)/90,2);
x.save();x.translate(p.x,p.y);x.rotate(Math.atan2(p.vy,p.vx));x.globalAlpha=Math.min(1,p.age*4)*(1-k*k)*flick;x.drawImage(G[k<.3?0:k<.7?1:2],-sz*len/2,-sz/2,sz*len,sz);x.restore()}
x.globalCompositeOperation='source-over';x.globalAlpha=1;requestAnimationFrame(draw)}
requestAnimationFrame(draw);
/* sorot dan miring mengikuti kursor */
Array.prototype.forEach.call(document.querySelectorAll('.step,details,.basebox'),function(el){el.classList.add('glow');
el.addEventListener('pointermove',function(e){var r=el.getBoundingClientRect();el.style.setProperty('--mx',(e.clientX-r.left)+'px');el.style.setProperty('--my',(e.clientY-r.top)+'px')})});
Array.prototype.forEach.call(document.querySelectorAll('.athena,.angel'),function(img){
img.addEventListener('pointermove',function(e){var r=img.getBoundingClientRect();img.style.transform='perspective(600px) rotateY('+((e.clientX-r.left)/r.width-.5)*18+'deg) rotateX('+(.5-(e.clientY-r.top)/r.height)*12+'deg)'});
img.addEventListener('pointerleave',function(){img.style.transform=''})});
})();



/* The "how to swing" golfer: a small 3D skeleton making a full swing with a phone, drawn as flat SVG shapes.
   SwingGuide.play(svg) starts the loop and returns a function that stops it. Change the clothes and skin in PAL.
   The swing analysis (swing/film.js) uses the same golfer: draw(t, yaw, PAL, B) can be given a pose (B.k), a club direction (B.club) and which way the screen faces (B.face), so it can make your swing instead */
window.SwingGuide=(()=>{
const D=Math.PI/180,V=(a,b,k=1)=>[a[0]+b[0]*k,a[1]+b[1]*k,a[2]+b[2]*k],sub=(a,b)=>V(a,b,-1),dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],len=a=>Math.hypot(...a),nrm=a=>{const l=len(a)||1;return a.map(x=>x/l)},crs=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],mix=(a,b,u)=>V(a,sub(b,a),u);
/* x: towards the target, y: up, z: towards the ball. cm. Each row: time, pelvis xyz, hip turn, spine lean, side bend, shoulder turn, hands xyz, club direction xyz, trail heel lift, head turn */
const K=[
[0,    0,90,-13,   0,32,-5,   0,   3,70,30,   .03,-.86,.5,   0,  0],
[.8,   0,90,-13,   0,32,-5,   0,   3,70,30,   .03,-.86,.5,   0,  0],
[1.15,-1,90,-13, -14,32,-3, -34, -36,80,30,  -.97,-.2,.12,   0,  0],
[1.5, -2,90,-12, -32,32, 0, -68, -56,122,18, -.3,.93,-.2,    0, -6],
[1.9, -2,90,-11, -44,31, 3, -92, -36,164,-4,  .88,.12,-.42,  0,-12],
[2.02,-1,90,-11, -42,31, 2, -92, -37,164,-4,  .88,.1,-.42,   0,-12],
[2.2,  4,89,-11, -14,32,-5, -62, -50,124,10, -.35,.86,-.36,  0, -8],
[2.31, 7,89,-11,  16,33,-9, -26, -20,86,26,  -.96,.05,-.2,  .1, -4],
[2.38,10,91,-11,  36,32,-11,  12,  9,73,30,   .0,-.87,.49,  .25, 0],
[2.46,11,92,-10,  52,30,-10,  38, 46,88,28,   .95,-.2,.2,   .45, 8],
[2.62,13,93,-8,   72,20,-7,  78,  60,132,8,   .2,.95,-.2,   .75,40],
[2.95,15,94,-6,   90,5,-5,  112,  24,166,-12, -.78,.1,-.6,  1,  74],
[4.2, 15,94,-6,   92,4,-4,  114,  23,165,-13, -.8,.05,-.6,  1,  78]];
const T1=4.2,at=t=>{t=Math.max(0,Math.min(T1,t));let i=0;while(i<K.length-2&&t>K[i+1][0])i++;const a=K[i],b=K[i+1],h=b[0]-a[0],u=(t-a[0])/h,
 tan=(j,k)=>{if(j<=1||j>=K.length-2)return 0;const p=K[j-1],q=K[j],n=K[j+1],d1=(q[k]-p[k])/(q[0]-p[0]),d2=(n[k]-q[k])/(n[0]-q[0]);return d1*d2<=0&&k!=8&&k!=9&&k!=10?0:(d1*(n[0]-q[0])+d2*(q[0]-p[0]))/(n[0]-p[0])};
 return a.map((_,k)=>(2*u**3-3*u*u+1)*a[k]+(u**3-2*u*u+u)*h*tan(i,k)+(3*u*u-2*u**3)*b[k]+(u**3-u*u)*h*tan(i+1,k))};
// rotate v about unit axis k
const rot=(v,k,a)=>{const c=Math.cos(a),s=Math.sin(a),x=crs(k,v),d=dot(k,v)*(1-c);return[0,1,2].map(i=>v[i]*c+x[i]*s+k[i]*d)};
const ik=(a,b,l1,l2,pole)=>{const ab=sub(b,a),d=Math.min(len(ab),l1+l2-.3),n=nrm(ab),x=(l1*l1-l2*l2+d*d)/(2*d),h=Math.sqrt(Math.max(0,l1*l1-x*x)),p=nrm(V(pole,n,-dot(pole,n)));return V(V(a,n,x),p,h)};
const skel=(t,B={})=>{const k=B.k||at(t),pel=[k[1],k[2],k[3]],ht=k[4]*D,lean=k[5]*D,side=k[6]*D,st=k[7]*D;
 const up=nrm([Math.sin(side),Math.cos(side)*Math.cos(lean),Math.sin(lean)]),Y=[0,1,0],hipX=rot([1,0,0],Y,ht),hipF=rot([0,0,1],Y,ht);
 const x0=nrm(sub([1,0,0],up.map(c=>c*up[0]))),shX=rot(x0,up,st),shF=crs(shX,up),sc=V(pel,up,49);
 const SL=V(V(sc,shX,B.sw||17),up,-1),SR=V(V(sc,shX,-(B.sw||17)),up,-1);let H=[k[8],k[9],k[10]];
 for(let i=0;i<14;i++)for(const s of[SL,SR]){const d=sub(H,s),l=len(d);if(l>55.5)H=V(s,d,55.5/l)}
 const club=nrm(B.club||[k[11],k[12],k[13]]),lift=k[14],HL=V(pel,hipX,9.5),HR=V(pel,hipX,-9.5);
 const toeR=[-25+lift*3,3,15],heelR=mix([-21,4,-6],[-19,21,6],lift),toeL=[33,3,13],heelL=[23,4,-6],FL=[24,10,-3],FR=V(heelR,[0,6,3]);
 const kneeF=nrm(V(hipF,[0,0,1],.8));
 return{pel,up,sc,hipX,hipF,shX,shF,SL,SR,H,club,HL,HR,FL,FR,toeL,heelL,toeR,heelR,KL:ik(HL,FL,43,42,nrm(V(kneeF,[.25,0,0]))),KR:ik(HR,FR,43,42,nrm(V(V(kneeF,hipF,.6),[-.1*(1-lift),0,0]))),
  EL:ik(SL,H,30,27,nrm([.25,-1,.1])),ER:ik(SR,H,30,27,nrm(V([-.1,-1,0],shF,.15))),neck:V(sc,up,4),headA:nrm(V(up,Y,.7)),ht:k[15]*D}};
const f=n=>n.toFixed(1);
const hull=p=>{p=p.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const c=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]),h=q=>{const r=[];for(const x of q){while(r.length>1&&c(r[r.length-2],r[r.length-1],x)<=0)r.pop();r.push(x)}r.pop();return r};const r=[...h(p),...h(p.slice().reverse())];return'M'+r.map(q=>f(q[0])+' '+f(q[1])).join('L')+'Z'};
const draw=(t,yaw,pal,B={})=>{const s=skel(t,B),W=B.w||1,P=B.hip||1,cy=Math.cos(yaw*D),sy=Math.sin(yaw*D),pt=(B.pitch==null?7:B.pitch)*D,cp=Math.cos(pt),sp=Math.sin(pt);
 const pr=p=>{const x=p[0]*cy-p[2]*sy,z=p[0]*sy+p[2]*cy;return[150+x*1.42,286-(p[1]*cp-z*sp)*1.42,z*cp+p[1]*sp]};
 const ball=(p,r)=>{const q=pr(p),o=[];for(let i=0;i<20;i++)o.push([q[0]+r*1.42*Math.cos(i*18*D),q[1]+r*1.42*Math.sin(i*18*D)]);return o};
 const cap=(...a)=>{let d='';for(let i=0;i<a.length-1;i++)d+=hull([...ball(...a[i]),...ball(...a[i+1])]);return d},dep=(...p)=>p.reduce((m,q)=>m+pr(q)[2],0)/p.length;
 const ring=(c,x,z,rx,rz)=>{const o=[];for(let i=0;i<28;i++){const a=i*360/28*D;o.push(pr(V(V(c,x,rx*Math.cos(a)),z,rz*Math.sin(a))))}return o};
 const parts=[],add=(d,fill,z)=>parts.push({d,fill,z});
 const mx=nrm(V(s.hipX,s.shX)),mf=nrm(V(s.hipF,s.shF)),R=[ring(V(s.pel,[0,1,0],-7),s.hipX,s.hipF,15*P,11),ring(V(s.pel,s.up,6),s.hipX,s.hipF,14.4*P,10.4),ring(V(s.pel,s.up,17),mx,mf,13.4*W,9.6*W),ring(V(s.pel,s.up,34),s.shX,s.shF,16*W,11*W),ring(V(s.pel,s.up,46),s.shX,s.shF,18*W,8*W),ring(V(s.pel,s.up,53),s.shX,s.shF,6.5,5.5)];
 const zt=dep(s.pel,s.sc),leg=(h0,k,a,c)=>{const h=B.skirt?mix(h0,k,.5):h0;add(cap([h,9.4*(B.leg||1)],[k,6.6*(B.leg||1)])+cap([k,6.6*(B.leg||1)],[mix(k,a,.35),6.3*(B.leg||1)],[a,B.leg?3.6:5]),c,dep(h,k,a)-4)};
 for(const[a,b,n]of[[s.heelL,s.toeL,0],[s.heelR,s.toeR,1]])add(cap([a,3.8],[mix(a,b,.6),4.2],[b,3]),pal.shoe,dep(a,b)-30);
 const lz=dep(s.KL)>dep(s.KR);leg(s.HL,s.KL,s.FL,lz?pal.leg:pal.leg2);leg(s.HR,s.KR,s.FR,lz?pal.leg2:pal.leg);
 add(hull([...R[0],...R[1]]),pal.pel||pal.leg,zt);if(B.skirt)add(hull([...R[0],...ring(V(s.pel,[0,1,0],-31),s.hipX,s.hipF,18.5,15),...ball(mix(s.HL,s.KL,.6),8.2),...ball(mix(s.HR,s.KR,.6),8.2)]),pal.pel,Math.max(zt+.05,dep(mix(s.HL,s.KL,.5),s.KL,s.FL)-3.9,dep(mix(s.HR,s.KR,.5),s.KR,s.FR)-3.9));add(hull([...R[1],...R[2]])+hull([...R[2],...R[3]])+hull([...R[3],...R[4]])+hull([...R[4],...R[5]]),pal.shirt,zt+.2);
 const sh=dep(s.SL)>dep(s.SR);for(const[S,E,near]of[[s.SL,s.EL,sh],[s.SR,s.ER,!sh]]){const z=dep(S,E,s.H)+(dep(E)>dep(s.sc)-2?14:-6);
  add(cap([S,5.2*W],[E,4.1*W])+cap([E,4.1*W],[mix(E,s.H,.3),4.3*W],[s.H,2.8]),near?pal.skin:pal.skin2,z);add(cap([S,6.5*W],[mix(S,E,.58),5.7*W]),near?pal.sleeve:pal.sleeve2,z+.1)}
 // head: skull, cap and peak, turned with the player
 const hA=s.headA,hc=V(s.neck,hA,17),face=rot(nrm(sub([0,0,1],hA.map(c=>c*hA[2]))),hA,s.ht),hx=crs(hA,face),zh=dep(hc)+6;
 add(cap([V(s.sc,s.up,1),5.6],[V(hc,hA,-6),5.2]),pal.skin2,zt+.15);
 const el=(c,ry,rf,rx,lo,hi)=>{const o=[];for(let j=lo;j<=hi;j+=15)for(let i=0;i<360;i+=24){const r=Math.cos(j*D);o.push(pr(V(V(V(c,hA,ry*Math.sin(j*D)),face,rf*r*Math.cos(i*D)),hx,rx*r*Math.sin(i*D))))}return o};
 add(hull([...el(V(hc,face,.5),11,9,7.4,-90,30),...ball(V(V(hc,hA,-8),face,4),3.6)]),pal.skin,zh);
 if(!B.plain)add(hull(el(V(hc,face,-2.2),9,8,7.8,-45,20)),pal.hair,dot(face,[sy,0,cy])<.25?zh+.1:zh-.1);
 if(B.pony){const b=V(V(hc,face,-9),hA,1),e=V(V(b,[0,-1,0],20),face,-5);add(cap([b,2.4],[mix(b,e,.5),3.6],[e,1.4]),pal.hair,dot(face,[sy,0,cy])<.1?zh+.15:zh-.5)}
 if(!B.plain)add(hull(el(V(hc,hA,2),9.8,9.9,8.4,0,90)),pal.cap,zh+.2);
 const bm=[];for(let i=-80;i<=80;i+=10){const b=V(V(V(hc,hA,2.2),face,9*Math.cos(i*D)),hx,8*Math.sin(i*D));bm.push(pr(b),pr(V(V(b,face,8.5*Math.cos(i*D)),hA,-1.6*Math.cos(i*D))))}if(!B.plain)add(hull(bm),pal.peak,zh+(dot(face,[sy,0,cy])>-.1?.3:-.3));
 // phone, hands, club
 const c=s.club,w=nrm(crs(c,Math.abs(c[1])>.9?[1,0,0]:[0,1,0])),zH=dep(s.H)+(dep(s.H)>zt?16:-12),bx=(a,b,r)=>{const p=pr(a),q=pr(b),dx=q[0]-p[0],dy=q[1]-p[1],l=Math.hypot(dx,dy)||1,nx=-dy/l*r,ny=dx/l*r;return`M${f(p[0]+nx)} ${f(p[1]+ny)}L${f(q[0]+nx)} ${f(q[1]+ny)}L${f(q[0]-nx)} ${f(q[1]-ny)}L${f(p[0]-nx)} ${f(p[1]-ny)}Z`};
 if(B.face){const fn=nrm(V(B.face,c,-dot(B.face,c))),wd=crs(c,fn),to=n=>(n[0]*sy+n[2]*cy)*cp+n[1]*sp>0,slab=(a,b,r,h)=>[[a,-r],[b,-r],[b,r],[a,r]].map(([l,x])=>pr(V(V(V(s.H,c,l),wd,x),fn,h))),on=to(fn);
  add(bx(V(s.H,c,20),V(s.H,c,74),.9),pal.club,zH-.2);add(cap([V(s.H,c,73),1.5],[V(V(s.H,c,74.5),wd,10),2.6]),pal.club,zH-.15);
  const e0=pr(V(V(V(s.H,c,74),wd,-1),fn,2)),e1=pr(V(V(V(s.H,c,74.5),wd,12),fn,2));parts.push({d:`M${f(e0[0])} ${f(e0[1])}L${f(e1[0])} ${f(e1[1])}`,line:'#ff4250',w:on?4.4:2.6,z:zH-(on?.1:.3)});
  add(hull([...slab(-6,21,5.6,-1.2),...slab(-6,21,5.6,1.2)]),pal.edge,zH);add(hull(slab(-4.6,19.6,4.5,on?1.3:-1.3)),on?pal.screen:'#26303a',zH+.1);if(!on)add(cap([V(V(V(s.H,c,18),wd,2.6),fn,-1.4),1.1],[V(V(V(s.H,c,14.5),wd,2.6),fn,-1.4),1.1]),'#5a6976',zH+.12)}
 else{add(bx(V(s.H,c,20),V(s.H,c,74),.9),pal.club,zH-.2);add(cap([V(s.H,c,74),1.6],[V(V(s.H,c,75),nrm(V(crs(c,[0,0,1]),[0,0,.3])),-6),1.8]),pal.club,zH-.2);
 add(bx(V(s.H,c,-6),V(s.H,c,21),7.8),pal.edge,zH);add(bx(V(s.H,c,-4.8),V(s.H,c,19.6),6.2),pal.screen,zH+.1)}
 add(cap([V(s.H,c,-2.5),4.3],[V(s.H,c,-1),4.3]),pal.skin2,zH+.2);add(cap([V(s.H,c,3.5),4.3],[V(s.H,c,5),4.3]),pal.skin,zH+.3);
 parts.sort((a,b)=>a.z-b.z);
 const tip=q=>{const k=skel(q);return pr(V(k.H,k.club,15))},line=(a,b)=>{if(b-a<.02)return'M0 -900h0';let q=[];for(let i=0;i<=48;i++)q.push(tip(a+(b-a)*i/48));for(let k=0;k<6;k++)q=q.map((p,i)=>i&&i<48?[(q[i-1][0]+2*p[0]+q[i+1][0])/4,(q[i-1][1]+2*p[1]+q[i+1][1])/4]:p);return q.map((p,i)=>(i?'L':'M')+f(p[0])+' '+f(p[1])).join('')},e=Math.min(t,2.95);
 if(B.raw)return{parts,pr,s};return{parts,trail:t<2.02?line(.85,t):line(2.02,e),trailOp:f(Math.max(0,Math.min(1,t<2.02?(2.02-t)*4:(3.9-t)*2))),s}};
const PAL={"shoe": "#e9ede8", "leg": "#cbbf9f", "leg2": "#b3a786", "shirt": "#2f5d8a", "sleeve": "#376a9c", "sleeve2": "#27507a", "skin": "#8d5a3c", "skin2": "#74462d", "hair": "#16100d", "cap": "#f4f6f2", "peak": "#cfd8d0", "club": "#9fb3a6", "edge": "#0b0f14", "screen": "#ffd23f"},YAW=-28;
const NS='http://www.w3.org/2000/svg',LOOP=5.4;
function play(svg){
 svg.innerHTML=`<defs><radialGradient id="hsbg" cx="152" cy="150" r="185" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#2f6246"/><stop offset="1" stop-color="#0d2a1a"/></radialGradient></defs><rect x="-200" y="-200" width="720" height="720" fill="url(#hsbg)"/><ellipse cx="153" cy="287" rx="84" ry="8" fill="#0a2014" opacity=".75"/><g><path stroke="#ffd23f" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></g>`;
 const g=svg.querySelector('g'),trail=g.firstChild,pool=[];
 const frame=(t,op)=>{const r=draw(t,YAW,PAL);g.setAttribute('opacity',op);trail.setAttribute('d',r.trail);trail.setAttribute('opacity',r.trailOp);
  r.parts.forEach((p,i)=>{let e=pool[i];if(!e){e=pool[i]=document.createElementNS(NS,'path');g.appendChild(e)}e.setAttribute('d',p.d);e.setAttribute('fill',p.fill)})};
 if(matchMedia('(prefers-reduced-motion: reduce)').matches){frame(1.9,1);return()=>{}}
 const t0=performance.now();let raf=0;
 const go=()=>{if(!svg.isConnected)return;const T=(performance.now()-t0)/1000%LOOP;frame(Math.min(4.2,T*.85),Math.min(1,T*5,(LOOP-T)*5).toFixed(2));raf=requestAnimationFrame(go)};go();
 return()=>cancelAnimationFrame(raf)}
return{play,at,draw,skel,PAL}})();

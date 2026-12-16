/* Demo mode for test copies only (Cloudflare previews and local servers, with ?demo in the address).
   A tiny in-memory stand-in for the Supabase database: made-up players, shots and comments, so the
   leaderboard, comments and profile photos can be tried without touching the real database.
   Nothing is saved: reload and it starts again. The live site never loads this file. */
(function(){
 const day=new Date().toISOString().slice(0,10), now=Date.now();
 const DB=window.__DB={
  profiles:[{id:'u1',name:'you',mulligans:0,tester:false,avatar_v:null},{id:'u2',name:'craig',avatar_v:null},{id:'u3',name:'sam',avatar_v:null},{id:'u4',name:'jess',avatar_v:null}],
  scores:[{id:10,user_id:'u1',day,distance:5.2,club:'7 iron',carry:150,long:-2,side:4.8,water:false,retake_started:null,retake:false},
          {id:11,user_id:'u2',day,distance:2.1,club:'9 iron',carry:131,long:1,side:-1.8,water:false},
          {id:12,user_id:'u3',day,distance:22,club:'PW',carry:null,long:null,side:null,water:false},
          {id:13,user_id:'u4',day,distance:8.4,club:'7 iron',carry:158,long:6,side:-5.6,water:false}],
  comments:[{id:1,score_id:11,user_id:'u3',body:'Stiff! Nice one',created_at:new Date(now-50*60e3).toISOString()},{id:2,score_id:11,user_id:'u4',body:'How did that stay out of the water?',created_at:new Date(now-20*60e3).toISOString()},{id:3,score_id:10,user_id:'u2',body:'Unlucky, that was nearly in',created_at:new Date(now-8*60e3).toISOString()}],
  app_config:[{ads_on:false,free_practice:3}], uploads:[]};
 // a made-up photo for craig, so the demo shows faces as well as initials
 const face=(bg,skin)=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${bg}"/><circle cx="32" cy="27" r="13" fill="${skin}"/><path d="M8 64c2-14 12-20 24-20s22 6 24 20z" fill="#fff"/><circle cx="27" cy="26" r="1.8"/><circle cx="37" cy="26" r="1.8"/><path d="M26 32q6 5 12 0" stroke="#000" stroke-width="2" fill="none"/></svg>`);
 window.DEMO_AV={u2:face('#3b82c4','#f1c27d'),u4:face('#c4573b','#8d5524')};
 let nextId=100;
 const embed=(t,row,cols)=>{const r={...row};
  if(/profiles\(/.test(cols))r.profiles=DB.profiles.find(p=>p.id==row.user_id)||null;
  if(/comments\(count\)/.test(cols))r.comments=[{count:DB.comments.filter(c=>c.score_id==row.id).length}];return r};
 function q(t){let rows=null,cols='*',opts={},op='select',payload=null,single=0;const f=[];let ord=null,lim=null;
  const b={select(c,o){if(op=='select'){cols=c||'*';opts=o||{}}return b},eq(k,v){f.push(r=>r[k]==v);return b},gte(k,v){f.push(r=>r[k]>=v);return b},not(k,o,v){f.push(r=>r[k]!=null);return b},
   order(k,o){ord=[k,o&&o.ascending!==false];return b},limit(n){lim=n;return b},maybeSingle(){single=1;return b},single(){single=2;return b},
   insert(p){op='insert';payload=p;return b},update(p){op='update';payload=p;return b},delete(){op='delete';return b},upsert(p){op='insert';payload=p;return b},
   then(res,rej){try{res(run())}catch(e){rej(e)}}};
  function run(){const T=DB[t]||(DB[t]=[]);
   if(op=='insert'){const r={id:nextId++,user_id:'u1',created_at:new Date().toISOString(),...payload};T.push(r);return{data:[r],error:null}}
   let m=T.filter(r=>f.every(fn=>fn(r)));
   if(op=='update'){m.forEach(r=>Object.assign(r,payload));return{data:m,error:null}}
   if(op=='delete'){DB[t]=T.filter(r=>!m.includes(r));return{data:m,error:null}}
   if(opts.head)return{count:m.length,data:null,error:null};
   if(ord)m=[...m].sort((a,b)=>(a[ord[0]]>b[ord[0]]?1:-1)*(ord[1]?1:-1));if(lim)m=m.slice(0,lim);
   m=m.map(r=>embed(t,r,cols));
   if(single)return{data:m[0]||null,error:null};return{data:m,error:null}}
  return b}
 const user={id:'u1'};
 window.supabase={createClient:()=>({from:q,rpc:async(n,a)=>({data:null,error:null}),
  auth:{getSession:async()=>({data:{session:{user}}}),getUser:async()=>({data:{user}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>({})},
  storage:{from:()=>({upload:async(path,blob,o)=>{DB.uploads.push({path,size:blob.size,type:blob.type});window.DEMO_AV={...window.DEMO_AV,u1:URL.createObjectURL(blob)};return{data:{},error:null}},remove:async(p)=>{DB.uploads.push({removed:p});if(window.DEMO_AV)delete window.DEMO_AV.u1;return{data:{},error:null}}})}})};
})();

// a little badge so nobody mistakes the demo for the real thing
addEventListener('DOMContentLoaded',()=>{const b=document.createElement('div');b.textContent='Demo: made-up players, nothing is saved';b.setAttribute('role','status');b.style.cssText='position:fixed;z-index:20;left:50%;transform:translateX(-50%);bottom:max(6px,env(safe-area-inset-bottom));background:#ffd23f;color:#0d2a1a;font:700 12px Archivo,sans-serif;padding:4px 10px;border-radius:999px;pointer-events:none;white-space:nowrap';document.body.appendChild(b)});

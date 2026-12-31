/* Demo mode for test copies only (Cloudflare previews and local servers, with ?demo in the address).
   A tiny in-memory stand-in for the Supabase database: made-up players, shots, leagues and comments, so
   leagues, comments and profile photos can be tried without touching the real database.
   Nothing is saved: reload and it starts again. The live site never loads this file. */
(function(){
 const day=new Date().toISOString().slice(0,10), now=Date.now(), ago=m=>new Date(now-m*60e3).toISOString();
 const L1='lg-sunday';
 const DB=window.__DB={
  profiles:[{id:'u1',name:'you',mulligans:1,tester:false,avatar_v:null},{id:'u2',name:'craig',avatar_v:1},{id:'u3',name:'sam',avatar_v:null},{id:'u4',name:'jess',avatar_v:1},...'adam_putts alfie amelia bigdave birdiebeth caddiecarl callum chip_charlie connor daisy eaglejoe ella fairwayfran george grace hacker_harry jacko jessica_w lewis longballlou megan mulligan_mo parfive_pete rory_b samwise sandy_sue the_shank tommo'.split(' ').map((name,i)=>({id:'x'+i,name,avatar_v:null}))],
  // the open channel (comments and photos on, as with app_config.open_social): you've played today, so its board shows
  scores:[{id:10,user_id:'u1',day,distance:5.2,club:'7 iron',carry:150,long:-2,side:4.8,water:false,retake_started:null,retake:null,created_at:ago(90)},
          {id:11,user_id:'u2',day,distance:2.1,club:'9 iron',carry:131,long:1,side:-1.8,water:false,created_at:ago(80)},
          {id:12,user_id:'u3',day,distance:22,club:'PW',carry:null,long:null,side:null,water:false,created_at:ago(70)},
          {id:13,user_id:'u4',day,distance:8.4,club:'7 iron',carry:158,long:6,side:-5.6,water:false,created_at:ago(60)}],
  // one league you're in (craig's), where you haven't played yet
  leagues:[{id:L1,name:'Sunday Swingers',code:'BIRDIE-OTTER-42',owner:'u2',created_at:ago(5000)}],
  league_members:[{league_id:L1,user_id:'u2',joined_at:ago(5000)},{league_id:L1,user_id:'u4',joined_at:ago(4000)},{league_id:L1,user_id:'u3',joined_at:ago(3000)},{league_id:L1,user_id:'u1',joined_at:ago(2000)}],
  league_scores:[{id:201,league_id:L1,user_id:'u2',day,distance:3.4,club:'8 iron',carry:142,long:-3,side:1.6,water:false,shot:null,retake:null,retake_started:null,created_at:ago(50)},
                 {id:202,league_id:L1,user_id:'u4',day,distance:11.9,club:'7 iron',carry:161,long:9,side:-7.7,water:false,shot:null,retake:null,retake_started:null,created_at:ago(30)}],
  league_comments:[{id:1,score_id:201,league_id:L1,user_id:'u4',body:'Stiff! Nice one',created_at:ago(40)},{id:2,score_id:201,league_id:L1,user_id:'u3',body:'Beat that, everyone',created_at:ago(20)},{id:3,score_id:202,league_id:L1,user_id:'u2',body:'Wind got you there',created_at:ago(10)}],
  comments:[{id:4,score_id:11,user_id:'u4',body:'How is that only 2 yards?!',created_at:ago(70)},{id:5,score_id:13,user_id:'u3',body:'Unlucky jess',created_at:ago(50)}],
  app_config:[{ads_on:false,free_practice:3,open_social:true}], uploads:[]};
 // made-up photos for craig and jess, so the demo shows faces as well as initials
 const face=(bg,skin)=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${bg}"/><circle cx="32" cy="27" r="13" fill="${skin}"/><path d="M8 64c2-14 12-20 24-20s22 6 24 20z" fill="#fff"/><circle cx="27" cy="26" r="1.8"/><circle cx="37" cy="26" r="1.8"/><path d="M26 32q6 5 12 0" stroke="#000" stroke-width="2" fill="none"/></svg>`);
 window.DEMO_AV={u2:face('#3b82c4','#f1c27d'),u4:face('#c4573b','#8d5524')};
 let nextId=1000;
 const prof=id=>DB.profiles.find(p=>p.id==id)||null;
 const embed=(t,row,cols)=>{const r={...row};
  if(/profiles\(/.test(cols))r.profiles=prof(row.user_id);
  if(/league_comments\(count\)/.test(cols))r.league_comments=[{count:DB.league_comments.filter(c=>c.score_id==row.id).length}];
  if(/(^|[,\s])comments\(count\)/.test(cols))r.comments=[{count:DB.comments.filter(c=>c.score_id==row.id).length}];
  if(/leagues\(/.test(cols))r.leagues=DB.leagues.find(l=>l.id==row.league_id)||null;
  delete r.token;return r};
 function q(t){let cols='*',opts={},op='select',payload=null,single=0;const f=[];let ord=null,lim=null;
  const b={select(c,o){if(op=='select'){cols=c||'*';opts=o||{}}return b},eq(k,v){f.push(r=>r[k]==v);return b},gte(k,v){f.push(r=>r[k]>=v);return b},not(k,o,v){f.push(r=>r[k]!=null);return b},
   order(k,o){ord=[k,!o||o.ascending!==false];return b},limit(n){lim=n;return b},range(x,y){lim=y-x+1;return b},maybeSingle(){single=1;return b},single(){single=2;return b},
   insert(p){op='insert';payload=p;return b},update(p){op='update';payload=p;return b},delete(){op='delete';return b},upsert(p){op='insert';payload=p;return b},
   then(res,rej){try{res(run())}catch(e){rej(e)}}};
  function run(){const T=DB[t]||(DB[t]=[]);
   if(op=='insert'){const r={id:nextId++,user_id:'u1',created_at:new Date().toISOString(),...payload};
    if(t=='league_comments'){const s=DB.league_scores.find(x=>x.id==r.score_id);if(!s)return{data:null,error:{message:'That shot can\'t be commented on.'}};r.league_id=s.league_id;r.body=String(r.body).trim()}
    if((t=='comments'||t=='league_comments')&&/(https?:\/\/|www\.)/i.test(r.body))return{data:null,error:{code:'23514',message:'Links aren\'t allowed in comments.'}};
    if((t=='comments'||t=='league_comments')&&/\b(sh[i1]t|f+u+c+k|knob|twat)/i.test(r.body))return{data:null,error:{code:'23514',message:'Please keep comments friendly. That one isn\'t allowed.'}};
    if(t=='comments'){const sc=DB.scores.find(x=>x.id==r.score_id&&x.distance!=null);if(!sc)return{data:null,error:{message:'That shot can\'t be commented on.'}};r.body=String(r.body).trim()}
    T.push(r);return{data:[r],error:null}}
   let m=T.filter(r=>f.every(fn=>fn(r)));
   if(t=='league_scores'||t=='league_comments'||t=='leagues'||t=='league_members'){const mine=new Set(DB.league_members.filter(x=>x.user_id=='u1').map(x=>x.league_id));m=m.filter(r=>mine.has(t=='leagues'?r.id:r.league_id))}
   if(op=='update'){m.forEach(r=>Object.assign(r,payload));return{data:m,error:null}}
   if(op=='delete'){if(t=='comments')m=m.filter(r=>r.user_id=='u1');if(t=='league_comments'){const own=id=>DB.leagues.find(l=>l.id==id)?.owner=='u1';m=m.filter(r=>r.user_id=='u1'||own(r.league_id))}DB[t]=T.filter(r=>!m.includes(r));return{data:m,error:null}}
   if(opts.head)return{count:m.length,data:null,error:null};
   if(ord)m=[...m].sort((a,b)=>(a[ord[0]]>b[ord[0]]?1:-1)*(ord[1]?1:-1));if(lim)m=m.slice(0,lim);
   m=m.map(r=>embed(t,r,cols));
   if(single)return{data:m[0]||null,error:null};return{data:m,error:null}}
  return b}
 const err=m=>({data:null,error:{message:m}});
 const uuid=()=>'t'+Math.random().toString(36).slice(2);
 const words=['BIRDIE','EAGLE','BOGEY','CHIP','PUTT','WEDGE','DIVOT','FLAG'],beasts=['OTTER','BADGER','HERON','PUFFIN','LLAMA','WOMBAT','FOX','NEWT'];
 const pick=a=>a[Math.floor(Math.random()*a.length)];
 const todayRow=(T,lid)=>DB[T].find(r=>r.user_id=='u1'&&r.day==day&&(!lid||r.league_id==lid));
 const member=lid=>DB.league_members.some(x=>x.league_id==lid&&x.user_id=='u1');
 const handOver=lid=>{const l=DB.leagues.find(x=>x.id==lid);if(!l)return;const left=DB.league_members.filter(x=>x.league_id==lid).sort((a,b)=>a.joined_at<b.joined_at?-1:1);
  if(!left.length){DB.leagues=DB.leagues.filter(x=>x.id!=lid);return}if(!left.some(x=>x.user_id==l.owner))l.owner=left[0].user_id};
 const submit=(T,lid,a)=>{const r=todayRow(T,lid);if(!r||r.token!=a.p_token)return err('shot already used');
  Object.assign(r,{distance:Math.round(a.p_distance*100)/100,club:a.p_club,carry:a.p_carry,long:a.p_long,side:a.p_side,water:!!a.p_water,shot:a.p_shot||null,retake_started:null,token:null});
  if(r.distance<.6&&!r.water)prof('u1').mulligans++;return{data:embed(T,r,''),error:null}};
 const retake=(T,lid,via)=>{const r=todayRow(T,lid);if(!r)return err('take your shot first');if(r.retake)return err('retake already used today');
  if(via=='mulligan'){const p=prof('u1');if(!(p.mulligans>0))return err('no mulligans left');p.mulligans--}else return err('ads are off');
  r.retake=via;r.retake_started=new Date().toISOString();r.token=uuid();return{data:r.token,error:null}};
 const RPC={
  check_name:()=>({data:null,error:null}),
  // the real database hides a comment once 3 different players report it
  report_comment:a=>{if(a.p_kind=='round'){RS.forEach(r=>(r.notes||[]).concat(r.chat||[]).forEach(n=>{if(n.id==a.p_id)n.hidden=true}));return{data:null,error:null}}const T=DB[a.p_kind=='open'?'comments':'league_comments'],c=T.find(x=>x.id==a.p_id);if(!c)return err('That comment isn\'t there any more.');if(c.user_id=='u1')return err('You can delete your own comment instead.');c.reports=(c.reports||0)+1;if(c.reports>=3)c.hidden=true;return{data:null,error:null}},
  start_shot:()=>{if(todayRow('scores'))return err('already started');const tok=uuid();DB.scores.push({id:nextId++,user_id:'u1',day,distance:null,token:tok,created_at:new Date().toISOString()});return{data:tok,error:null}},
  submit_shot:a=>submit('scores',null,a),
  retake_shot:a=>retake('scores',null,a.p_via),
  create_league:a=>{const n=String(a.p_name||'').trim();if(n.length<2||n.length>30)return err('League names are 2 to 30 characters.');
   const l={id:'lg'+nextId++,name:n,code:`${pick(words)}-${pick(beasts)}-${10+Math.floor(Math.random()*90)}`,owner:'u1',created_at:new Date().toISOString()};DB.leagues.push(l);DB.league_members.push({league_id:l.id,user_id:'u1',joined_at:l.created_at});return{data:l,error:null}},
  join_league:a=>{const c=String(a.p_code||'').trim().toUpperCase().replace(/[\s_]+/g,'-');const l=DB.leagues.find(x=>x.code==c);if(!l)return{data:null,error:null};
   if(!member(l.id))DB.league_members.push({league_id:l.id,user_id:'u1',joined_at:new Date().toISOString()});return{data:l,error:null}},
  leave_league:a=>{DB.league_members=DB.league_members.filter(x=>!(x.league_id==a.p_league&&x.user_id=='u1'));handOver(a.p_league);return{data:null,error:null}},
  remove_league_member:a=>{const l=DB.leagues.find(x=>x.id==a.p_league);if(!l||l.owner!='u1')return err('Only the league\'s owner can remove players.');DB.league_members=DB.league_members.filter(x=>!(x.league_id==a.p_league&&x.user_id==a.p_user));return{data:null,error:null}},
  delete_league:a=>{const l=DB.leagues.find(x=>x.id==a.p_league);if(!l||l.owner!='u1')return err('Only the league\'s owner can delete it.');
   DB.leagues=DB.leagues.filter(x=>x.id!=l.id);DB.league_members=DB.league_members.filter(x=>x.league_id!=l.id);DB.league_scores=DB.league_scores.filter(x=>x.league_id!=l.id);DB.league_comments=DB.league_comments.filter(x=>x.league_id!=l.id);return{data:null,error:null}},
  league_start_shot:a=>{if(!member(a.p_league))return err('You\'re not in that league.');if(todayRow('league_scores',a.p_league))return err('You\'ve already started today\'s shot in this league.');
   const tok=uuid();DB.league_scores.push({id:nextId++,league_id:a.p_league,user_id:'u1',day,distance:null,token:tok,water:false,shot:null,retake:null,retake_started:null,created_at:new Date().toISOString()});return{data:tok,error:null}},
  league_retake_shot:a=>retake('league_scores',a.p_league,a.p_via),
  league_submit_shot:a=>submit('league_scores',a.p_league,a)};
 /* 1v1 matches. The made-up opponent accepts after a couple of seconds and plays whenever it's allowed to */
 const MS=DB.matches=[{id:'demo-jess',seed:'jess1',holes:3,challenger:'u4',opponent:'u1',status:'pending',winner:null,resigned:null,scores:[],t:now,updated_at:ago(12)}];
 // a month of matches with craig, one of them half way through. S: your shots and craig's, hole by hole
 const past=(id,seed,holes,mins,me,them,status='done')=>{const T=l=>l.reduce((a,b)=>a+b,0),sc=(u,l)=>l.map((n,i)=>({user_id:u,hole:i+1,shots:n,done:true,dist:0,state:{b:[0,0],l:'green',p:1+(n*7+i)%2,c:'Putter',g:4}}));
  MS.push({id,seed,holes,challenger:'u2',opponent:'u1',status,winner:status=='done'&&T(me)!=T(them)?T(me)<T(them)?'u1':'u2':null,resigned:null,scores:[...sc('u1',me),...sc('u2',them)],t:now,updated_at:ago(mins)})};
 past('demo-craig1','craig1',9,40,[4,5,3],[5,5,3],'active');past('demo-craig2','craig2',3,1500,[3,4,4],[3,6,4]);past('demo-craig3','craig3',3,4400,[5,3,6],[4,3,5]);past('demo-craig4','craig4',1,9000,[4],[4]);past('demo-craig5','craig5',3,13000,[2,5,4],[4,5,3]);
 const mdone=(m,u,to=99)=>m.scores.filter(s=>s.user_id==u&&s.done&&s.hole<=to).length,mthem=m=>m.challenger=='u1'?m.opponent:m.challenger,mr=(m,u,h)=>m.scores.find(s=>s.user_id==u&&s.hole==h);
 const mturn=m=>{if(m.status!='active'||m.holes!=1)return null;const a=mr(m,m.challenger,1),b=mr(m,m.opponent,1);return!a?m.challenger:!b?m.opponent:a.done&&b.done?null:a.done?m.opponent:b.done?m.challenger:b.dist>a.dist?m.opponent:m.challenger};
 const mj=m=>JSON.parse(JSON.stringify({...m,cname:prof(m.challenger).name,oname:prof(m.opponent).name,turn:mturn(m)}));
 const mend=m=>{if(m.scores.filter(s=>s.done).length<2*m.holes)return;const o=mthem(m),T=u=>m.scores.filter(s=>s.user_id==u).reduce((a,s)=>a+s.shots,0),a=T('u1'),b=T(o);m.status='done';m.winner=a<b?'u1':b<a?o:null};
 const mbot=m=>{const o=mthem(m),dt=Date.now()-m.t,go=()=>{m.t=Date.now();m.updated_at=new Date().toISOString()};
  if(m.status=='pending'&&m.challenger=='u1'&&dt>2500){m.status='active';go();return}if(m.status!='active'||dt<3500)return;
  if(m.holes==1){if(mturn(m)!=o)return;let r=mr(m,o,1);if(!r)m.scores.push(r={user_id:o,hole:1,shots:0,done:false,dist:0});r.shots++;const st=[[118,'fairway','Driver'],[6.4,'green','PW'],[.9,'green','Putter'],[0,'green','Putter']][r.shots-1];r.dist=st[0];r.done=!st[0];r.state={l:st[1],c:st[2]};go();mend(m);return}
  const h=mdone(m,o)+1;if(h>m.holes||mdone(m,'u1')<h-1)return;m.scores.push({user_id:o,hole:h,shots:3+Math.floor(Math.random()*3),done:true,dist:0,state:{b:[0,0],l:'green',p:1+Math.floor(Math.random()*2),c:'Putter',g:4}});go();mend(m)};
 const mfind=id=>MS.find(m=>m.id==id);
 Object.assign(RPC,{
  match_list:()=>{MS.forEach(mbot);return{data:MS.filter(m=>/pending|active|done/.test(m.status)).map(mj),error:null}},
  match_get:a=>{const m=mfind(a.p_match);if(!m)return err('That match isn\'t there any more.');mbot(m);return{data:mj(m),error:null}},
  match_challenge:a=>{const p=DB.profiles.find(x=>x.name==String(a.p_name).trim().toLowerCase());if(!p)return err('There\'s no player with that username.');if(p.id=='u1')return err('You can\'t challenge yourself.');
   if(MS.some(m=>/pending|active/.test(m.status)&&mthem(m)==p.id))return err(`You already have a match with ${p.name}. Finish that one first.`);const m={id:'demo-'+nextId++,seed:uuid(),holes:a.p_holes,challenger:'u1',opponent:p.id,status:'pending',winner:null,resigned:null,scores:[],t:Date.now(),updated_at:new Date().toISOString()};MS.push(m);return{data:mj(m),error:null}},
  match_respond:a=>{const m=mfind(a.p_match);m.status=m.challenger=='u1'?'cancelled':a.p_yes?'active':'declined';m.t=Date.now();return{data:mj(m),error:null}},
  match_shot:a=>{const m=mfind(a.p_match),r=mr(m,'u1',a.p_hole),no=x=>({data:null,error:{code:'P0001',message:x}});if(!m||m.status!='active')return no('This match is over.');if((r?r.shots:0)!=a.p_from)return no('That shot has already been taken.');
   if(!r&&mdone(m,mthem(m),a.p_hole-1)<a.p_hole-1)return no('That hole opens when you\'ve both finished the last one.');if(m.holes==1&&mturn(m)!='u1')return no('It\'s not your shot yet.');
   const n={user_id:'u1',hole:a.p_hole,shots:a.p_shots,done:a.p_done,dist:a.p_dist,state:a.p_state};if(r)Object.assign(r,n);else m.scores.push(n);m.t=Date.now();m.updated_at=new Date().toISOString();mend(m);return{data:mj(m),error:null}},
  // the demo friend has no real shots, so their replay is a copy of yours on that hole
  match_replay_save:a=>{const m=mfind(a.p_match);(m.reps=m.reps||{});(m.reps[a.p_hole]=m.reps[a.p_hole]||[]).push(JSON.parse(JSON.stringify(a.p_shot)));return{data:null,error:null}},
  match_replays:a=>{const m=mfind(a.p_match);return{data:Object.keys((m&&m.reps)||{}).map(Number).filter(h=>{const r=mr(m,mthem(m),h),i=mr(m,'u1',h);return r&&(m.holes==1||m.status=='done'||i&&i.done)}),error:null}},
  match_replay:a=>{const m=mfind(a.p_match);return{data:(m&&m.reps||{})[a.p_hole]||[],error:null}},
  match_resign:a=>{const m=mfind(a.p_match);m.status='done';m.resigned='u1';m.winner=mthem(m);return{data:mj(m),error:null}}});
 /* rounds of up to four. The made-up friends join after a couple of seconds, play their own ball a hole at a time, and in a scramble hit once you have.
    The rules are the database's (supabase/migrations/20261228160000_rounds.sql), written again here in short */
 const RS=DB.rounds=[],rside=(r,u)=>r.kind=='stroke'?u:String(r.players.find(p=>p.id==u).team),rin=(r,s)=>r.players.filter(p=>p.status=='in'&&rside(r,p.id)==s),rsc=(r,s,h)=>r.scores.find(x=>x.side==s&&x.hole==h),rdn=(r,s)=>r.scores.filter(x=>x.side==s&&x.done).length,rno=x=>({data:null,error:{code:'P0001',message:x}});
 const rpl=(id,team=1,status='invited')=>({id,name:prof(id).name,avatar_v:prof(id).avatar_v||null,team,status,idle:false});
 const mkr=(id,holes,kind,host,players,status,mins=0)=>{const r={id,seed:id,holes,kind,host,status,players,scores:[],hits:[],t:Date.now(),updated_at:ago(mins),created_at:ago(mins)};RS.push(r);return r};
 mkr('demo-r1',3,'scramble','u2',[rpl('u2',1,'in'),rpl('u1'),rpl('u3',1,'in')],'open',6);
 {const r=mkr('demo-r2',3,'stroke','u4',[rpl('u4',1,'in'),rpl('u1',1,'in'),rpl('u2',1,'in'),rpl('u3',1,'in')],'done',1600);[['u4',[4,5,4]],['u1',[3,5,4]],['u2',[4,4,6]],['u3',[5,6,5]]].forEach(([u,l])=>l.forEach((n,i)=>r.scores.push({side:u,hole:i+1,shots:n,turn:n,done:true,dist:0,state:{g:5}})))}
 const wkw=b=>{const d=new Date();return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()-d.getUTCDay()-7*b)).toISOString().slice(0,10)};
 const rcheck=r=>{if(r.week){if(rdn(r,'u1')==r.holes)r.status='done';return}if(r.status=='open'){if(r.players.some(p=>p.status=='invited'))return;const L=r.players.filter(p=>p.status=='in');if(L.length<2){r.status='cancelled';return}if(r.kind=='teams'&&L.length<4){r.kind='scramble';r.players.forEach(p=>p.team=1)}r.status='active';return}
  if(r.status!='active')return;for(const s of r.kind=='stroke'?[]:['1','2']){const x=r.scores.find(q=>q.side==s&&!q.done),L=rin(r,s);if(!x||!L.length)continue;const H=r.hits.filter(h=>h.side==s&&h.hole==x.hole&&h.turn==x.turn);if(!L.every(p=>H.some(h=>h.u==p.id)))continue;const b=[...H].sort((a,c)=>c.holed-a.holed||a.shots-c.shots||a.dist-c.dist)[0];Object.assign(x,{shots:b.shots,turn:x.turn+1,done:b.done,dist:b.done?0:b.dist,state:{...b.state,u:b.u}})}
  const S=[...new Set(r.players.filter(p=>p.status=='in').map(p=>rside(r,p.id)))];if(!r.players.some(p=>p.status=='invited')&&S.every(s=>rdn(r,s)==r.holes)||r.kind=='teams'&&S.length<2)r.status='done';if(r.kind=='stroke'&&S.length<2&&!r.players.some(p=>p.status=='invited'))r.status='cancelled'};
 const rput=(r,u,h,turn,o)=>{const s=rside(r,u);let x=rsc(r,s,h);if(!x)r.scores.push(x={side:s,hole:h,shots:0,turn:0,done:false,dist:0,state:null});r.hits.push({side:s,hole:h,turn,u,...o});if(r.kind=='stroke')Object.assign(x,{shots:o.shots,turn:turn+1,done:o.done,dist:o.done?0:o.dist,state:o.state});r.updated_at=new Date().toISOString()};
 const rbot=r=>{const dt=Date.now()-r.t;if(dt<2500)return;r.t=Date.now();const inv=r.players.find(p=>p.status=='invited'&&p.id!='u1');if(inv){inv.status='in';rcheck(r);return}if(r.status!='active')return;
  if(r.kind=='stroke'){for(const p of r.players)if(p.id!='u1'&&p.status=='in'&&rdn(r,p.id)<r.holes&&r.players.every(q=>!/^in/.test(q.status)||rdn(r,q.id)>=rdn(r,p.id))&&Math.random()<.7)rput(r,p.id,rdn(r,p.id)+1,0,{shots:3+Math.floor(Math.random()*3),done:true,holed:true,dist:0,state:{g:5}})}
  else for(const s of ['1','2']){const L=rin(r,s);if(!L.length||rdn(r,s)>=r.holes)continue;const h=rdn(r,s)+1,x=rsc(r,s,h),turn=x?x.turn:0,H=r.hits.filter(q=>q.side==s&&q.hole==h&&q.turn==turn),me=H.find(q=>q.u=='u1'),b=L.find(p=>p.id!='u1'&&!H.some(q=>q.u==p.id));if(!b)continue;
   if(s!=rside(r,'u1')){if(rdn(r,rside(r,'u1'))<h||Math.random()<.6)continue; // the other team finishes after you
    L.forEach(p=>rput(r,p.id,h,turn,{shots:3+Math.floor(Math.random()*2),done:true,holed:true,dist:0,state:{g:5}}));continue}
   if(!me)continue; // your team-mates' balls finish somewhere near yours
   const k=me.done?6:Math.max(1.5,me.dist*.18),o=[(Math.random()*2-1)*k,(Math.random()*2-1)*k],better=!me.done&&Math.random()<.5;rput(r,b.id,h,turn,{shots:me.shots,done:false,holed:false,dist:Math.max(.7,+((me.done?2:me.dist)+(better?-.5:1)*Math.hypot(...o)).toFixed(2)),state:{...me.state,b:[me.state.b[0]+o[0],me.state.b[1]+o[1]],l:me.state.l=='green'||me.done?'green':me.state.l=='tee'?'fairway':me.state.l}});
   if(me.state.l=='green'||me.done)r.hits[r.hits.length-1].state.b=me.state.b}
  rcheck(r)};
 const rj=r=>{const{hits,t,...o}=r;return JSON.parse(JSON.stringify({...o,balls:r.kind=='stroke'?[]:hits.filter(h=>{const x=rsc(r,h.side,h.hole);return x&&!x.done&&x.turn==h.turn}).map(h=>({u:h.u,side:h.side,hole:h.hole,dist:h.dist,holed:h.holed,l:h.state.l}))}))};
 const rfind=id=>RS.find(r=>r.id==id&&r.players.some(p=>p.id=='u1')),rme=r=>r.players.find(p=>p.id=='u1');
 Object.assign(RPC,{
  round_list:()=>{RS.forEach(rbot);return{data:RS.filter(r=>!r.week&&r.status!='cancelled'&&/in/.test(rme(r).status)).map(rj),error:null}},
  round_get:a=>{const r=rfind(a.p_round);if(!r)return rno('That round isn\'t there any more.');rbot(r);return{data:rj(r),error:null}},
  round_create:a=>{const L=[];for(const n of a.p_names){const p=DB.profiles.find(x=>x.name==String(n).trim().toLowerCase());if(!p)return rno(`There's no player called ${n}.`);if(p.id=='u1')return rno('You\'re already in it.');L.push(p)}
   const r=mkr('demo-r'+nextId++,a.p_holes,a.p_kind,'u1',[rpl('u1',1,'in'),...L.map((p,i)=>rpl(p.id,a.p_kind=='teams'&&i?2:1))],a.p_kind=='stroke'?'active':'open');r.seed=uuid();r.gimme=a.p_gimme??2;return{data:rj(r),error:null}},
  round_respond:a=>{const r=rfind(a.p_round);if(r.host=='u1'&&!a.p_yes)r.status='cancelled';else rme(r).status=a.p_yes?'in':'out';r.t=Date.now();rcheck(r);
   if(r.id=='demo-r1'&&r.status=='active'&&!r.hits.length)rput(r,'u2',1,0,{shots:1,done:false,holed:false,dist:236.4,state:{b:[12,238],l:'fairway',c:'Driver',g:8}}); // craig has already teed off
   return{data:rj(r),error:null}},
  round_hit:a=>{const r=rfind(a.p_round);if(!r||r.status!='active')return rno('This round is over.');const s=rside(r,'u1'),x=rsc(r,s,a.p_hole);if((x?x.turn:0)!=a.p_turn)return rno('That shot has already been taken.');if(r.kind=='teams'&&!x&&a.p_hole>1&&!r.scores.some(q=>q.side!=s&&q.hole==a.p_hole-1&&q.done))return rno('That hole opens when both teams have finished the last one.');if(r.kind=='stroke'&&!x&&a.p_hole>1&&r.players.some(q=>/^in/.test(q.status)&&q.id!='u1'&&rdn(r,q.id)<a.p_hole-1))return rno('That hole opens when everyone has finished the last one.');
   rput(r,'u1',a.p_hole,a.p_turn,{shots:a.p_shots,done:a.p_done,holed:a.p_holed,dist:a.p_dist,state:a.p_state,shot:a.p_shot});r.t=Date.now();rcheck(r);return{data:rj(r),error:null}},
  // the weekly nine: your go is a round with a week on it. Friends' cards are made up, and their replays are a copy of yours
  weekly_get:a=>{const b=a.p_back||0,W=wkw(b),R=RS.find(r=>r.week==W&&r.host=='u1'),L=DB.profiles.filter(p=>p.id!='u1').slice(0,6).map((p,i)=>({id:p.id,round:'wk-'+p.id,name:p.name,avatar_v:p.avatar_v||null,s:Array.from({length:b||i<3?9:2+i},(_,h)=>[h+1,3+(h*7+i*5+b*3)%4])}));
   const me=prof('u1');if(R&&rdn(R,'u1'))L.push({id:'u1',round:R.id,name:me.name,avatar_v:me.avatar_v||null,s:R.scores.filter(x=>x.done).map(x=>[x.hole,x.shots])});return{data:{week:W,seed:'week-'+W,holes:9,ends:new Date(Date.parse(W)+7*864e5).toISOString(),me:R?rj(R):null,board:L},error:null}},
  weekly_start:()=>{const W=wkw(0);let r=RS.find(x=>x.week==W);if(!r){r=mkr('demo-w1',9,'stroke','u1',[rpl('u1',1,'in')],'active');Object.assign(r,{week:W,seed:'week-'+W,gimme:2})}return{data:rj(r),error:null}},
  weekly_replay:a=>{const r=RS.find(x=>x.week);return{data:r?r.hits.filter(h=>h.hole==a.p_hole&&h.shot).map(h=>h.shot):[],error:null}},
  round_poke:a=>{const p=prof(a.p_user),r=rfind(a.p_round),q=r.players.find(x=>x.id==a.p_user);if(p.name=='sam')return{data:{sent:false,off:true},error:null};if(q.poked>Date.now()-18e5)return{data:{sent:false,wait:Math.ceil((q.poked+18e5-Date.now())/6e4)},error:null};q.poked=Date.now();return{data:{sent:true},error:null}},
  round_leave:a=>{const r=rfind(a.p_round);rme(r).status='left';rcheck(r);return{data:rj(r),error:null}},
  round_drop:a=>{const r=rfind(a.p_round);r.players.find(p=>p.id==a.p_user).status='left';rcheck(r);return{data:rj(r),error:null}},
  // where the balls landed, and comments. In own ball the made-up friends' shots land near yours
  round_balls:a=>{const r=rfind(a.p_round),s=rside(r,'u1'),h=a.p_hole,x=rsc(r,s,h),mine=r.hits.filter(q=>q.u=='u1'&&q.hole==h);const all=r.status=='done'||x&&x.done;
   let L=r.hits.filter(q=>q.hole==h&&q.state&&q.state.b&&1);
   if(r.kind=='stroke'&&all)r.players.forEach((p,i)=>{const w=rsc(r,p.id,h);if(p.id=='u1'||!w||!w.done)return;mine.slice(0,w.shots).forEach((m,t)=>{const k=m.done?0:Math.min(22,Math.max(.6,m.dist*.15)),z=i*2.1+t*1.7,e=t==Math.min(mine.length,w.shots)-1;L.push({...m,u:p.id,side:p.id,turn:t,done:e,holed:e,dist:e?0:+(m.dist+k*Math.cos(z)).toFixed(2),state:{...m.state,b:[m.state.b[0]+k*Math.sin(z),m.state.b[1]+k*Math.cos(z)]}})})});
   return{data:JSON.parse(JSON.stringify({balls:L.map(q=>({u:q.u,side:q.side,turn:q.turn,shots:q.shots,dist:q.dist,holed:!!q.holed,done:!!q.done,b:q.state.b,l:q.state.l,c:q.state.c})),notes:(r.notes||[]).filter(n=>n.hole==h&&!n.hidden)})),error:null}},
  round_comment:a=>{const r=rfind(a.p_round),t=String(a.p_body).trim();if(/(https?:\/\/|www\.)/i.test(t))return rno('Links aren\'t allowed in comments.');if(/\b(sh[i1]t|f+u+c+k|knob|twat)/i.test(t))return rno('Please keep comments friendly. That one isn\'t allowed.');
   const add=(by,body)=>(r.notes=r.notes||[]).push({id:nextId++,hole:a.p_hole,side:a.p_side,turn:a.p_turn,u:a.p_ball,by,name:prof(by).name,avatar_v:prof(by).avatar_v||null,body,at:new Date().toISOString(),pre:!r.hits.some(q=>q.u==a.p_ball&&q.hole==a.p_hole&&q.turn==a.p_turn)});add('u1',t);const o=r.players.find(p=>p.id!='u1'&&p.status=='in');if(o)setTimeout(()=>add(o.id,'Ha, I\'ll take that'),5000);return RPC.round_balls(a)},
  round_chat:a=>{const r=rfind(a.p_round);return{data:JSON.parse(JSON.stringify((r.chat||[]).filter(n=>!n.hidden))),error:null}},
  round_say:a=>{const r=rfind(a.p_round),t=String(a.p_body).trim();if(/(https?:\/\/|www\.)/i.test(t))return rno('Links aren\'t allowed in comments.');if(/\b(sh[i1]t|f+u+c+k|knob|twat)/i.test(t))return rno('Please keep comments friendly. That one isn\'t allowed.');
   const add=(by,body)=>(r.chat=r.chat||[]).push({id:nextId++,by,name:prof(by).name,avatar_v:prof(by).avatar_v||null,body,at:new Date().toISOString()});add('u1',t);const o=r.players.find(p=>p.id!='u1'&&p.status=='in'&&t.toLowerCase().includes('@'+p.name));if(o)setTimeout(()=>add(o.id,'@you we\'ll see about that'),5000);return RPC.round_chat(a)},
  round_comment_delete:a=>{RS.forEach(r=>{r.notes=(r.notes||[]).filter(n=>n.id!=a.p_id);r.chat=(r.chat||[]).filter(n=>n.id!=a.p_id)});return{data:null,error:null}},
  // the made-up friends have no real shots, so theirs are a copy of yours
  round_replay:a=>{const r=rfind(a.p_round);return{data:r.hits.filter(h=>h.u=='u1'&&h.hole==a.p_hole&&h.shot).map(h=>h.shot),error:null}}});
 const user={id:'u1'};
 window.supabase={createClient:()=>({from:q,rpc:async(n,a)=>RPC[n]?RPC[n](a||{}):({data:null,error:null}),
  auth:{getSession:async()=>({data:{session:{user}}}),getUser:async()=>({data:{user}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>({})},
  storage:{from:()=>({
   upload:async(path,blob)=>{DB.uploads.push({path,size:blob.size,type:blob.type});window.DEMO_AV={...window.DEMO_AV,u1:URL.createObjectURL(blob)};return{data:{},error:null}},
   remove:async(p)=>{DB.uploads.push({removed:p});if(window.DEMO_AV)delete window.DEMO_AV.u1;return{data:{},error:null}},
   createSignedUrls:async paths=>({data:paths.map(p=>{const id=p.replace(/\.jpg$/,''),u=window.DEMO_AV&&DEMO_AV[id];return u?{path:p,signedUrl:u,error:null}:{path:p,signedUrl:null,error:'not found'}}),error:null})})}})};
})();

// a little badge so nobody mistakes the demo for the real thing
addEventListener('DOMContentLoaded',()=>{const b=document.createElement('div');b.textContent='Demo: nothing is saved';b.setAttribute('role','status');b.style.cssText='position:fixed;z-index:20;left:50%;transform:translateX(-50%);top:0;background:#ffd23f;color:#0d2a1a;font:700 10px/1 Archivo,sans-serif;padding:3px 9px;border-radius:0 0 8px 8px;pointer-events:none;white-space:nowrap';document.body.appendChild(b)});

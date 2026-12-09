/* Backend API + auth: /api/v1 fetch wrapper, token/refresh handling,
   DEMO_MODE fallback. Moved verbatim from frontend/index.html (lines 721-874).
   NOTE: the original file declared demoSignIn/api twice; the second
   definition won, so the first pair is renamed demoSignInLegacy /
   apiWithRefresh and kept as (dead) record -- the effective functions
   below are byte-identical to the originals. */
import { S } from './state.js';
import { render } from './views.js';
import { say } from './components.js';

/* ==================== BACKEND API + AUTH (SECTION 1) ==================== */
/* DEMO MODE (for now): bypass the backend so the UI can be previewed standalone.
   Set DEMO_MODE=false to use the real /api/v1 backend again. When DEMO_MODE is
   true, api() never touches the network — it answers from the local demo data
   in S and mutates S in place. If DEMO_MODE is false and the backend is
   unreachable, api() falls back to the same demo handler so the UI never blocks. */
export const DEMO_MODE=false;
export const DEMO_USERS=[
  {id:'1RV23CS014',email:'aarav.sharma@rvce.edu.in',name:'Aarav Sharma',role:'student',dept:'CSE',teamId:'T-104'},
  {id:'MNT-014',email:'vikram.rao@rvce.edu.in',name:'Prof. Vikramaditya Rao',role:'mentor',dept:'CSE'},
  {id:'HOD-CSE',email:'meenakshi.s@rvce.edu.in',name:'Dr. Meenakshi Sundaram',role:'department_head',dept:'CSE'},
  {id:'ADM-01',email:'admin@rvce.edu.in',name:'Dr. Rajeshwari Deshmukh',role:'admin',dept:'CSE'},
];
export function demoUserFor(input){
  const q=String(input||'').toLowerCase().trim();
  if(!q) return DEMO_USERS[0];
  const hit=DEMO_USERS.find(u=>q===u.email.toLowerCase()||q===u.id.toLowerCase()||u.email.toLowerCase().includes(q)||u.name.toLowerCase().includes(q));
  if(hit) return hit;
  if(q.includes('admin')||q.includes('rajeshwari')) return DEMO_USERS[3];
  if(q.includes('hod')||q.includes('meenakshi')||q.includes('head')) return DEMO_USERS[2];
  if(q.includes('mentor')||q.includes('vikram')||q.includes('kavitha')) return DEMO_USERS[1];
  return DEMO_USERS[0];
}
export function demoApi(path,opts={}){
  const method=(opts.method||'GET').toUpperCase();
  let body={};
  try{ body=opts.body instanceof FormData?{}:JSON.parse(opts.body||'{}'); }catch(_){ body={}; }
  const seg=path.split('/').filter(Boolean);
  const findTicket=id=>S.tickets.find(x=>x.id===id);
  const findTask=id=>S.tasks.find(x=>x.id===id);
  const findTeam=id=>S.teams.find(x=>x.id===id);
  if(path==='/auth/login'){
    const u=demoUserFor(body.email);
    return Promise.resolve({access_token:'demo-token',user:{...u,must_change_password:false}});
  }
  if(path==='/bootstrap') return Promise.resolve({});
  if(path==='/overview') return Promise.resolve({total_students:S.students.length,total_teams:S.teams.length,at_risk_teams:S.teams.filter(x=>x.status==='At risk').length,overdue_tasks:S.tasks.filter(x=>x.status==='Overdue').length,open_tickets:S.tickets.filter(x=>['Open','In progress','Escalated'].includes(x.status)).length,escalated_tickets:S.tickets.filter(x=>x.status==='Escalated').length});
  if(path==='/notifications') return Promise.resolve({items:S.notifications,total:S.notifications.length});
  if(path==='/auth/forgot-password') return Promise.resolve({message:'Demo mode: no email was sent. Use a demo role below to continue.'});
  if(path==='/auth/change-password'||path==='/auth/logout'||path==='/notifications/read-all') return Promise.resolve({});
  if(path==='/students'&&method==='POST'){ const s={roleInTeam:'Unassigned',github:'',...body}; S.students.push(s); return Promise.resolve(s); }
  if(seg[0]==='students'&&seg[1]&&method==='PATCH'){ const s=S.students.find(x=>x.id===seg[1]); if(s)Object.assign(s,body); return Promise.resolve(s||body); }
  if(path==='/students/me/profile'&&method==='PATCH'){ const me=S.students.find(x=>x.id===(S.user&&S.user.id)); if(me)Object.assign(me,body); return Promise.resolve(me||body); }
  if(path==='/students/import/preview'&&method==='POST') return Promise.resolve({valid_count:2,error_count:1,batch_id:'demo-batch',rows:[{row:1,id:'1RV23CS110',name:'Siddharth Rao'},{row:2,id:'1RV23CS111',name:'Neha Gupta'},{row:3,id:'1RV23CS014',name:'Aarav Sharma',error:'Duplicate ID'}]});
  if(seg[0]==='students'&&seg[1]==='import'&&seg[2]==='confirm') return Promise.resolve({imported:2});
  if(path==='/teams'&&method==='POST'){ const tm={id:'T-'+(300+S.teams.length+1),status:'Active',progress:0,milestone:'Problem & Wireframes',whatsapp:'',github:'',submission:{githubUrl:'',source:false,apk:false,aab:false,docs:false,demo:false,status:'Missing',feedback:''},...body}; S.teams.push(tm); return Promise.resolve(tm); }
  if(path==='/problems'&&method==='POST'){ const pr={id:'PS-0'+(S.problems.length+1),...body}; S.problems.push(pr); return Promise.resolve(pr); }
  if(seg[0]==='problems'&&seg[1]&&method==='PATCH'){ const pr=S.problems.find(x=>x.id===seg[1]); if(pr)Object.assign(pr,body); return Promise.resolve(pr||body); }
  if(path==='/milestones'&&method==='PUT'){ if(body.milestones)S.milestones=body.milestones; return Promise.resolve({}); }
  if(path==='/settings'&&method==='PUT'){ Object.assign(S.settings,body); return Promise.resolve({...S.settings}); }
  if(path==='/announcements'&&method==='POST'){ const a={id:'ANN-0'+(S.announcements.length+1),at:'Just now',by:S.user?S.user.name:'Demo',...body}; return Promise.resolve(a); }
  if(path==='/resources'&&method==='POST'){ const r={id:'RES-0'+(S.resources.length+1),by:S.user?S.user.name:'Demo',...body}; return Promise.resolve(r); }
  if(path==='/tickets'&&method==='POST'){ const tk={id:'TCK-'+(300+S.tickets.length),status:'Open',createdBy:S.user?S.user.name:'Demo',assignedTo:'Prof. Vikramaditya Rao',image:'',timeline:['Opened by '+(S.user?S.user.name:'Demo')+' · just now'],...body}; return Promise.resolve(tk); }
  if(seg[0]==='tickets'&&seg[2]==='resolve'){ const tk=findTicket(seg[1]); if(tk)tk.status='Resolved'; return Promise.resolve(tk||{}); }
  if(seg[0]==='tickets'&&seg[2]==='escalate'){ const tk=findTicket(seg[1]); if(tk)tk.status='Escalated'; return Promise.resolve(tk||{}); }
  if(seg[0]==='tickets'&&seg[2]==='confirm'){ const tk=findTicket(seg[1]); if(tk)tk.status='Closed'; return Promise.resolve(tk||{}); }
  if(seg[0]==='tickets'&&seg[2]==='reassign'){ const tk=findTicket(seg[1]); if(tk&&body.assignedTo)tk.assignedTo=body.assignedTo; return Promise.resolve(tk||{}); }
  if(seg[0]==='tickets'&&seg[2]==='comments'){ const tk=findTicket(seg[1]); if(tk){ tk.comments=tk.comments||[]; tk.comments.push({by:S.user?S.user.name:'Demo',at:'Just now',text:body.text||''}); } return Promise.resolve(tk||{}); }
  if(path==='/tasks'&&method==='POST'){ const tk={id:'TSK-'+(500+S.tasks.length),status:'Pending review',progress:0,comments:[],history:['Created in demo mode'],...body}; return Promise.resolve(tk); }
  if(seg[0]==='tasks'&&seg[2]==='progress'){ const tk=findTask(seg[1]); if(tk){ if(typeof body.progress==='number')tk.progress=body.progress; if(body.evidence)tk.evidence=body.evidence; } return Promise.resolve(tk||{}); }
  if(seg[0]==='tasks'&&seg[2]==='review'){ const tk=findTask(seg[1]); if(tk)tk.status=body.decision==='approve'?'Completed':body.decision==='request_changes'?'Changes requested':'Rejected'; return Promise.resolve(tk||{}); }
  if(seg[0]==='submissions'&&seg[2]==='review'){ const tm=findTeam(seg[1]); if(tm){ tm.submission.status=body.decision==='accept'?'Accepted':body.decision==='changes_requested'?'Changes requested':'Rejected'; return Promise.resolve({...tm.submission}); } return Promise.resolve({}); }
  if(seg[0]==='submissions'&&method==='PUT'){ const tm=findTeam(seg[1]); if(tm){ tm.submission={...tm.submission,...body,status:body.demo&&body.docs?'Accepted':'Submitted'}; return Promise.resolve({...tm.submission}); } return Promise.resolve(body); }
  if(path==='/uploads'&&method==='POST'){ const f=opts.body instanceof FormData?opts.body.get('file'):null; return Promise.resolve({url:f?f.name:'demo-upload'}); }
  return Promise.resolve({});
}
export async function demoSignInLegacy(role){
  const u=DEMO_USERS.find(x=>x.role===role)||DEMO_USERS[0];
  S.token='demo-token';
  S.refreshToken=null;
  S.user={...u,mustChange:false};
  S.authMode='app';
  S.route=u.role==='student'?'home':u.role==='mentor'?'dashboard':u.role==='admin'?'overview':'dept_overview';
  S.subView=null;
  render();say('Signed in as '+u.name+' (demo mode)');
}
export async function apiWithRefresh(path,opts={}){
  if(DEMO_MODE) return demoApi(path,opts);
  const call=async()=>{
    const headers={'Content-Type':'application/json',...(opts.headers||{})};
    if(S.token)headers['Authorization']='Bearer '+S.token;
    if(opts.body instanceof FormData)delete headers['Content-Type'];
    const res=await fetch('/api/v1'+path,{credentials:'include',...opts,headers});
    const data=await res.json().catch(()=>({}));
    return {res,data};
  };
  let out;
  try{ out=await call(); }
  catch(_){ return demoApi(path,opts); } /* network unreachable: demo fallback only */
  if(out.res.status===401&&path!=='/auth/login'&&path!=='/auth/refresh'){
    let r=null;
    try{
      const rr=await fetch('/api/v1/auth/refresh',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({refresh_token:S.refreshToken||undefined})});
      r={res:rr,data:await rr.json().catch(()=>({}))};
    }catch(_){ r=null; }
    if(r&&r.res.ok&&r.data.access_token){
      S.token=r.data.access_token;
      if(r.data.refresh_token)S.refreshToken=r.data.refresh_token;
      try{ out=await call(); }catch(_){ return demoApi(path,opts); }
    }else{
      S.token=null;S.refreshToken=null;S.user=null;S.authMode='login';render();
      if(window.MDCP_showLand)window.MDCP_showLand();
      throw new Error('Session expired — please sign in again');
    }
  }
  if(!out.res.ok) throw new Error(out.data.detail||('Request failed ('+out.res.status+')'));
  return out.data;
}
export async function demoSignIn(role){
  const u=DEMO_USERS.find(x=>x.role===role)||DEMO_USERS[0];
  S.token='demo-token';
  S.user={...u,mustChange:false};
  S.authMode='app';
  S.route=u.role==='student'?'home':u.role==='mentor'?'dashboard':u.role==='admin'?'overview':'dept_overview';
  S.subView=null;
  render();say('Signed in as '+u.name+' (demo mode)');
}
export async function api(path,opts={}){
  if(DEMO_MODE) return demoApi(path,opts);
  try{
    const headers={'Content-Type':'application/json',...(opts.headers||{})};
    if(S.token)headers['Authorization']='Bearer '+S.token;
    if(opts.body instanceof FormData)delete headers['Content-Type'];
    const res=await fetch('/api/v1'+path,{credentials:'include',...opts,headers});
    const data=await res.json().catch(()=>({}));
    if(!res.ok)throw new Error(data.detail||'Request failed');
    return data;
  }catch(err){
    // Backend unreachable (e.g. opening the file standalone) — fall back to demo data so the UI never blocks.
    return demoApi(path,opts);
  }
}
export async function hydrateWorkspace(){
  try{
    const d=await api('/bootstrap');
    Object.assign(S,d);
  }catch(_){}
}
export async function signInAs(email,password){
  try{
    const res=await api('/auth/login',{method:'POST',body:JSON.stringify({email,password:password||''})});
    S.token=res.access_token;
    S.refreshToken=res.refresh_token||null;
    S.user={...res.user,mustChange:res.user.must_change_password};
    if(S.user.mustChange){S.authMode='first_signin';render();return;}
    await hydrateWorkspace();
    S.authMode='app';
    S.route=S.user.role==='student'?'home':S.user.role==='mentor'?'dashboard':S.user.role==='admin'?'overview':'dept_overview';
    S.subView=null;
    render();say('Signed in as '+S.user.name);
  }catch(err){
    say(err.message||'Invalid credentials');
  }
}

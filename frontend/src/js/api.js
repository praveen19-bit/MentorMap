/* Backend API + auth: /api/v1 fetch wrapper with token refresh on 401.
   Every call hits the real backend; on any failure the error propagates
   to the caller (which shows a real error state) — there is no local
   fallback data anywhere in the frontend. */
import { S } from './state.js';
import { render } from './views.js';
import { say } from './components.js';

/* ==================== BACKEND API + AUTH (SECTION 1) ==================== */
export async function api(path,opts={}){
  const call=async()=>{
    const headers={'Content-Type':'application/json',...(opts.headers||{})};
    if(S.token)headers['Authorization']='Bearer '+S.token;
    if(opts.body instanceof FormData)delete headers['Content-Type'];
    const res=await fetch('/api/v1'+path,{credentials:'include',...opts,headers});
    const data=await res.json().catch(()=>({}));
    return {res,data};
  };
  // Network errors propagate: the UI must show a real error, never
  // silently answer from local data.
  let out=await call();
  if(out.res.status===401&&path!=='/auth/login'&&path!=='/auth/refresh'){
    let r=null;
    try{
      const rr=await fetch('/api/v1/auth/refresh',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({refresh_token:S.refreshToken||undefined})});
      r={res:rr,data:await rr.json().catch(()=>({}))};
    }catch(_){ r=null; }
    if(r&&r.res.ok&&r.data.access_token){
      S.token=r.data.access_token;
      if(r.data.refresh_token)S.refreshToken=r.data.refresh_token;
      out=await call();
    }else{
      S.token=null;S.refreshToken=null;S.user=null;S.authMode='login';render();
      if(window.MDCP_showLand)window.MDCP_showLand();
      throw new Error('Session expired — please sign in again');
    }
  }
  if(!out.res.ok) throw new Error(out.data.detail||('Request failed ('+out.res.status+')'));
  return out.data;
}
export async function hydrateWorkspace(){
  // Errors propagate: callers show a real error state instead of
  // continuing with an empty/stale workspace.
  const d=await api('/bootstrap');
  Object.assign(S,d);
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

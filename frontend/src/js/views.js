/* All views: auth, student / mentor / admin / HOD renderers, shell &
   navigation, and the global event wiring. Moved verbatim from
   frontend/index.html (lines 876-1613). */
import { S, $, $$, esc, ic, av, ini, rb, stat, hdr, ring, stPill, dd, fmtDate, fmtHist, histItem } from './state.js';
import { api, signInAs, hydrateWorkspace } from './api.js';
import { say, closeAll, pop, modal, theme, exportCsv, palette, downloadFile } from './components.js';

/* Public portal counts for the sign-in page, from GET /api/v1/public/stats
   (unauthenticated, database-backed). The stats line is hidden while
   loading and if the fetch fails — never show invented numbers. */
export function loadPublicStats(){
  if(S.publicStats||S._publicStatsLoading||S._publicStatsDone) return;
  S._publicStatsLoading=true;
  api('/public/stats').then(d=>{S._publicStatsLoading=false;S._publicStatsDone=true;if(d&&typeof d.total_students==='number')S.publicStats=d;if(S.authMode!=='app')render();}).catch(()=>{S._publicStatsLoading=false;S._publicStatsDone=true;});
}
function publicStatsLine(){
  const p=S.publicStats;
  if(!p) return '';
  return `<p class="mut sm mt-4">${Number(p.total_students).toLocaleString()} students · ${Number(p.total_teams).toLocaleString()} teams · ${Number(p.total_mentors).toLocaleString()} mentors · ${Number(p.total_departments).toLocaleString()} departments</p>`;
}

/* Sign-in help, from GET /api/v1/auth/signin-help (unauthenticated).
   Tells users which identifier to use per role — in particular that the
   admin signs in with a plain login name, not an email address. The
   endpoint names no specific account; neither does this UI. */
export function loadSigninHelp(){
  if(S.signinHelp||S._signinHelpLoading) return;
  S._signinHelpLoading=true;
  api('/auth/signin-help').then(d=>{S._signinHelpLoading=false;S.signinHelp=d;if(S.authMode!=='app')render();}).catch(()=>{S._signinHelpLoading=false;});
}
function signinHelpBlock(){
  const h=S.signinHelp;
  if(!h) return `<details class="mut sm"><summary>How do I sign in?</summary><p class="mut sm">Students: roll number or registered email. Mentors and department heads: registered email, ID, or full name. Admins: your admin login name, which may be a plain name rather than an email address.</p></details>`;
  return `<details class="mut sm"><summary>How do I sign in?</summary><p class="mut sm">Students — ${esc(h.student||'')}</p><p class="mut sm">Mentors — ${esc(h.mentor||'')}</p><p class="mut sm">Department heads — ${esc(h.department_head||'')}</p><p class="mut sm">Admins — ${esc(h.admin||'')}</p>${h.note?`<p class="mut sm">${esc(h.note)}</p>`:''}</details>`;
}

export function renderAuth(){
  loadPublicStats();
  loadSigninHelp();
  if(S.authMode==='forgot'){
    return `<div class="auth-wrap"><div class="card auth-card stack">
      <div class="logo"><i>${ic('sun')}</i>mdcp</div>
      <h2 class="title-lg">Forgot password</h2>
      ${S.forgotMsg?`<div class="card stack" role="status"><b>Request recorded</b><p class="mut sm">${esc(S.forgotMsg)}</p>${S.forgotEmailSent?'':`<p class="mut sm">No reset email is sent unless email reset is set up for the portal. Your request is logged for administrators; an admin will reset your password and share the new temporary password with you. If you know an admin, contact them directly.</p>`}<button class="btn g" type="button" onclick="S.authMode='login';S.forgotMsg=null;S.forgotEmailSent=false;render()">Back to sign in</button></div>`:`<p class="mut sm">Enter your registered email or Student ID / roll number. If email reset is set up, a reset link will be emailed to you; otherwise your request is recorded in the audit log for administrators, and an admin will reset your password. If you know an admin, contact them directly.</p>
      ${S.forgotErr?`<p class="pill" role="alert">${esc(S.forgotErr)}</p>`:''}
      <form class="stack" onsubmit="event.preventDefault();S.forgotErr=null;api('/auth/forgot-password',{method:'POST',body:JSON.stringify({email:this.email.value})}).then(r=>{S.forgotMsg=r.message||'Request recorded.';S.forgotEmailSent=/reset link has been sent/i.test(S.forgotMsg);render()}).catch(e=>{S.forgotErr=e.message;render()})">
        <label class="lbl">Email or Student ID<input name="email" type="text" class="inp" required placeholder="you@college.edu or 1RV23CS014"></label>
        <button class="btn" type="submit">Request password reset</button>
        <button class="btn g" type="button" onclick="S.authMode='login';render()">Back to sign in</button>
      </form>`}
    </div></div>`;
  }
  if(S.authMode==='first_signin'){
    return `<div class="auth-wrap"><div class="card auth-card stack">
      <div class="logo"><i>${ic('sun')}</i>mdcp</div>
      <div class="row"><span class="pill">First sign-in</span></div>
      <h2 class="title-lg">Set new password</h2>
      <p class="mut sm">Welcome, ${esc(S.user?.name)}. Replace your temporary password to continue.</p>
      <form class="stack" onsubmit="event.preventDefault();if(this.p1.value.length<8){say('Min 8 characters required');return;}if(this.p1.value!==this.p2.value){say('Passwords do not match');return;}const np=this.p1.value,em=S.user&&S.user.email;api('/auth/change-password',{method:'POST',body:JSON.stringify({new_password:np})}).then(async()=>{await signInAs(em,np)}).catch(e=>say(e.message))">
        <label class="lbl">New password<input name="p1" type="password" class="inp" required minlength="8"></label>
        <label class="lbl">Confirm password<input name="p2" type="password" class="inp" required minlength="8"></label>
        <button class="btn" type="submit">Save & continue</button>
      </form>
    </div></div>`;
  }
  return `<div class="auth-wrap"><div class="card auth-card stack">
    <div class="row bt"><div class="logo"><i>${ic('sun')}</i>mdcp</div><button class="ib" onclick="theme(document.documentElement.dataset.theme==='dark'?'light':'dark')" aria-label="Toggle theme">${ic('moon')}</button></div>
    <div><h2 class="title-lg">Mobile Development Coordination Portal</h2>${publicStatsLine()}</div>
    <div class="row"><span class="mut sm">Sign in with your college account — email or Student ID / roll number.</span></div>
    ${signinHelpBlock()}
    <form class="stack" onsubmit="event.preventDefault();signInAs(this.email.value,this.password.value)">
      <label class="lbl">Email or Student ID<input name="email" type="text" class="inp" placeholder="you@college.edu or 1RV23CS014" required></label>
      <label class="lbl">Password<input name="password" type="password" class="inp" placeholder="Your password" required></label>
      <div class="row bt"><button type="button" class="sm mut" onclick="S.authMode='forgot';S.forgotMsg=null;S.forgotErr=null;render()">Forgot password?</button></div>
      <button class="btn" type="submit">Sign in</button>
    </form>
  </div></div>`;
}

/* ==================== HELPERS ==================== */
export const myTeam=()=>{const id=S.user&&S.user.teamId;if(!id)return null;return S.teams.find(t=>t.id===id)||null;};
export const myMentor=t=>t?S.mentors.find(m=>m.id===t.mentorId)||null:null;
export const myProblem=t=>t?S.problems.find(p=>p.id===t.problemId)||null:null;
/* At-risk is computed server-side and rendered as-is — never derived
   client-side. The status fallback only covers teams from the old
   backend, which had no atRisk field at all. */
export const isAtRisk=t=>!!t&&(t.atRisk===true||(t.atRisk==null&&t.status==='At risk'));
export const atRiskReasons=t=>Array.isArray(t?.atRiskReasons)?t.atRiskReasons:[];
export const atRiskPill=t=>isAtRisk(t)?stPill('At risk'):'';
export const atRiskReasonsHtml=t=>{const r=atRiskReasons(t);return r.length?`<div class="mut sm">${esc(r.join(' · '))}</div>`:'';};
/* Linked milestone name for a task (tasks carry an optional milestoneId). */
export const milestoneNameFor=t=>{if(!t||!t.milestoneId)return null;const m=S.milestones.find(x=>x.id===t.milestoneId);return m?m.name:t.milestoneId;};
/* Per-team milestone review state. The review endpoint returns the team,
   so the stored shape may be a map or a list — read both. */
export function milestoneReviewFor(team,mid){
  if(!team) return null;
  const mr=team.milestoneReviews||team.milestone_reviews||team.milestones;
  if(!mr) return null;
  let e=null;
  if(Array.isArray(mr)) e=mr.find(x=>x.id===mid||x.milestoneId===mid||x.milestone_id===mid);
  else e=mr[mid];
  if(!e) return null;
  if(typeof e==='string') return {status:e,comment:''};
  return {status:e.status||e.reviewStatus||e.state||'',comment:e.comment||e.feedback||''};
}
export function normReviewStatus(s){
  const v=String(s||'').toLowerCase().replace(/_/g,' ');
  if(v==='approve'||v==='approved') return 'Approved';
  if(v==='reject'||v==='rejected') return 'Rejected';
  if(v==='request changes'||v==='changes requested') return 'Changes requested';
  if(v==='pending') return 'Pending';
  return s||'Pending';
}
/* Milestone review panel for one team: weight, review status, comment
   input and Approve / Request changes / Reject. `prefix` keeps the
   comment input ids unique when the panel appears twice on a page. */
export function milestoneReviewBlock(team,prefix){
  if(!team) return '<div class="empty sm">No team selected.</div>';
  return S.milestones.map(m=>{
    const rs=milestoneReviewFor(team,m.id);
    const st=normReviewStatus(rs?.status);
    return `<div class="stack"><div class="row bt row-sep"><div><b>${esc(m.name)}</b><div class="mut sm">${esc(m.id)} · ${m.weight}% weight</div>${rs?.comment?`<div class="mut sm">“${esc(rs.comment)}”</div>`:''}</div>${stPill(st)}</div>
    <div class="row"><input id="${prefix}-c-${m.id}" class="inp grow" placeholder="Review comment (optional)"><button class="btn s" onclick="reviewMilestone('${m.id}','${team.id}','approve','${prefix}-c-${m.id}')">Approve</button><button class="btn s g" onclick="reviewMilestone('${m.id}','${team.id}','request_changes','${prefix}-c-${m.id}')">Request changes</button><button class="btn s d" onclick="reviewMilestone('${m.id}','${team.id}','reject','${prefix}-c-${m.id}')">Reject</button></div></div>`;
  }).join('');
}
export function reviewMilestone(mid,teamId,decision,inputId){
  const comment=inputId?(document.getElementById(inputId)?.value||'').trim():'';
  api(`/milestones/${mid}/review`,{method:'POST',body:JSON.stringify({teamId,decision,comment})}).then(u=>{
    const i=S.teams.findIndex(t=>t.id===teamId);
    if(i>=0&&u&&typeof u==='object')S.teams[i]=u;
    say(decision==='approve'?'Milestone approved':decision==='reject'?'Milestone rejected':'Changes requested');
    render();
  }).catch(e=>say(e.message));
}
/* Copy a shown-once temporary password to the clipboard. */
export function copyTempPassword(txt){
  const done=()=>say('Copied to clipboard');
  const fallback=()=>{const ta=document.createElement('textarea');ta.value=txt;document.body.append(ta);ta.select();try{document.execCommand('copy');done();}catch(_){say('Copy failed — select the password manually');}ta.remove();};
  if(navigator.clipboard?.writeText)navigator.clipboard.writeText(txt).then(done).catch(fallback);
  else fallback();
}
export function showTempPassword(title,temp,extra){
  modal(title,'Temporary password — shown only once.',`<div class="stack"><p class="mut sm">Share this password with the user through a secure channel. It will not be shown again.</p>${extra?`<p class="sm">${esc(extra)}</p>`:''}<div class="row"><input id="temp-pw" class="inp grow" readonly value="${esc(temp)}"><button class="btn s" type="button" onclick="copyTempPassword(document.getElementById('temp-pw').value)">Copy</button></div><div class="fa"><button class="btn" type="button" onclick="closeAll()">Done</button></div></div>`);
}
/* "Include phone numbers" export option — admins only, logged server-side. */
export function phoneExportOpt(){
  if(!S.user||S.user.role!=='admin') return '';
  return `<label class="row sm"><input type="checkbox" ${S.exportIncludePhone?'checked':''} onchange="S.exportIncludePhone=this.checked"> Include phone numbers <span class="mut sm">(admin only, logged)</span></label>`;
}
/* Submission review card (mentor + department head): feedback textarea
   next to the Accept / Request changes / Reject decision. */
export function submissionReviewCard(t){
  const sub=t.submission||{};
  return `<article class="card stack"><div class="row bt"><b>${esc(t.id)} · ${esc(t.name)}</b>${stPill(sub.status||'Missing')}</div>
  <div class="mut sm">${esc(sub.githubUrl||'No repository URL')}${sub.demoVideo?` · <a href="${esc(sub.demoVideo)}" target="_blank" rel="noopener">Demo video</a>`:''}${sub.submitted_at?` · Submitted ${esc(fmtDate(sub.submitted_at))}`:''}${sub.version?` · v${esc(sub.version)}`:''}</div>
  <label class="lbl">Feedback<textarea class="inp" id="fb-${t.id}" placeholder="Feedback for the team…">${esc(sub.feedback||'')}</textarea></label>
  <div class="row"><button class="btn s" onclick="reviewSubmission('${t.id}','accept')">Accept</button><button class="btn s g" onclick="reviewSubmission('${t.id}','changes_requested')">Request changes</button><button class="btn s d" onclick="reviewSubmission('${t.id}','reject')">Reject</button></div></article>`;
}
export function reviewSubmission(teamId,decision){
  const fb=document.getElementById('fb-'+teamId)?.value||'';
  api(`/submissions/${teamId}/review`,{method:'POST',body:JSON.stringify({decision,feedback:fb})}).then(u=>{
    const t=S.teams.find(x=>x.id===teamId);
    if(t&&u&&typeof u==='object')t.submission=u;
    say(decision==='accept'?'Submission accepted':decision==='reject'?'Submission rejected':'Changes requested');
    render();
  }).catch(e=>say(e.message));
}

/* ==================== STUDENT (SECTIONS 2 & 3) ==================== */
export function renderStudentHome(){
  const tm=myTeam();
  if(!tm) return hdr('Welcome, <br>'+esc(S.user.name.split(' ')[0]),'')+`<section class="card empty"><b>You are not assigned to a team yet</b><p class="mut sm">Ask your mentor or an admin to assign you to a team. Your tasks, tickets and submissions will appear here once you are assigned.</p></section>`;
  const mn=myMentor(tm);
  const tks=S.tasks.filter(t=>t.teamId===tm.id);
  const due=tks.filter(t=>t.status!=='Completed').length;
  const overdue=tks.filter(t=>t.status==='Overdue').length;
  const openTck=S.tickets.filter(t=>t.teamId===tm.id&&['Open','In progress','Escalated'].includes(t.status)).length;
  return hdr(`Welcome, <br>${esc(S.user.name.split(' ')[0])}`,
    stat('users',tm.id,tm.name)+stat('task',due,'Tasks due',overdue?`<span class="pill">${overdue} overdue</span>`:'')+stat('bolt',openTck,'Open tickets'))+`
  <div class="g-ov">
    <div class="stack">
      <section class="card qcard">
        <div class="ch"><h2>Milestone progress</h2>${stPill(tm.status)} ${atRiskPill(tm)}</div>
        <div class="row gap-20">
          ${ring(tm.progress,138,'#A8D83A',`<div><b class="ring-num">${tm.progress}%</b><br><span class="mut sm">complete</span></div>`,16,'var(--qb)')}
          <div class="grow">
            <div class="mut sm">Current milestone</div>
            <div class="lead">${esc(tm.milestone)}</div>
            <div class="mut sm">Mentor: <b>${esc(mn?mn.name:'No mentor assigned')}</b></div>
            <div class="mut sm">Progress is weighted by approved milestones.</div>
            ${atRiskReasonsHtml(tm)}
            <div class="row mt-12"><button class="btn s" onclick="go('team')">My team</button><button class="btn s g" onclick="go('brief')">Project brief</button></div>
          </div>
        </div>
      </section>
      <section class="card">
        <div class="ch"><h2>Announcements</h2><button class="ib" onclick="go('notifications')" aria-label="Notifications">${ic('arr')}</button></div>
        ${S.announcements.length?S.announcements.map(a=>`<div class="act">${av('AN')}<div><b>${esc(a.title)}</b> <span class="tag">${esc(a.audience)}</span><span class="mut sm mt-4">${esc(a.body)}</span></div></div>`).join(''):'<div class="empty empty-sm">No announcements yet.</div>'}
      </section>
    </div>
    <section class="card">
      <div class="ch"><h2>Upcoming tasks</h2><button class="btn s" onclick="go('tasks')">View all</button></div>
      ${tks.length?`<div class="hot">${tks.map(t=>`<div class="dcard clickable" onclick="S.subView={type:'task',id:'${t.id}'};go('tasks')"><div class="t"><span>Due ${esc(t.due)}</span>${stPill(t.status)}</div><h3>${esc(t.title)}</h3><div class="bt"><div><b>${t.progress}%</b><span>Progress</span></div>${av(ini(S.user.name))}</div></div>`).join('')}</div>`:'<div class="empty empty-sm">No upcoming tasks yet. Tasks assigned by your mentor will appear here.</div>'}
    </section>
  </div>`;
}

export function renderStudentTeam(){
  const tm=myTeam();
  if(!tm) return hdr('My <br>Team','')+`<section class="card empty"><b>You are not assigned to a team yet</b><p class="mut sm">Ask your mentor or an admin to assign you to a team.</p></section>`;
  const mn=myMentor(tm),members=S.students.filter(s=>s.teamId===tm.id);
  return hdr(`${esc(tm.id)} <br>${esc(tm.name)}`,stat('users',`${members.length}/4`,'Team members')+stat('user',mn?mn.name:'No mentor assigned','Assigned mentor'))+`
  <div class="grid2">
    <section class="card stack">
      <div class="ch"><h2>Team links</h2>${stPill(tm.status)} ${atRiskPill(tm)}</div>
      <p class="mut sm">Mentor: <b>${esc(mn?mn.name:'No mentor assigned')}</b>${mn?` (${esc(mn.email)})`:''}</p>
      ${atRiskReasonsHtml(tm)}
      ${tm.whatsapp||tm.github?`<div class="row">${tm.whatsapp?`<a class="btn" href="${esc(tm.whatsapp)}" target="_blank" rel="noopener">Join WhatsApp group</a>`:''}${tm.github?`<a class="btn g" href="${esc(tm.github)}" target="_blank" rel="noopener">GitHub repository</a>`:''}</div>`:`<p class="mut sm">No approved group or repository link has been recorded for this team yet — your mentor or an admin will add it.</p>`}
      <p class="mut sm">Links shown here are the ones recorded by your mentor or an admin.</p>
    </section>
    <section class="card stack">
      <div class="ch"><h2>4 Team members</h2></div>
      ${members.map(m=>`<div class="lb ${m.roleInTeam==='Leader'?'t1':''}"><span>${m.roleInTeam==='Leader'?'★':'•'}</span>${av(ini(m.name),m.name)}<div><div class="row2"><span>${esc(m.name)}</span><span class="tag">${esc(m.roleInTeam)}</span></div><span class="mut sm">${esc(m.id)} · ${esc(m.dept)} Year ${m.year} Sec ${esc(m.section)}</span></div></div>`).join('')}
    </section>
  </div>`;
}

export function renderStudentBrief(){
  const tm=myTeam();
  if(!tm) return hdr('Project <br>Brief','')+`<section class="card empty"><b>You are not assigned to a team yet</b><p class="mut sm">Your project brief will appear here once you are assigned to a team.</p></section>`;
  const ps=myProblem(tm);
  if(!ps) return hdr('Project <br>Brief','')+`<section class="card empty"><b>No project brief assigned yet</b><p class="mut sm">Your team has no problem statement linked yet.</p></section>`;
  return hdr('Project <br>Brief',stat('doc',ps.id,'Assigned problem')+stat('folder',tm.id,tm.name))+`
  <section class="card stack">
    <h2 class="title-md">${esc(ps.title)}</h2>
    <div class="grid2">
      <div><div class="mut sm">Context</div><p class="mt-4">${esc(ps.context)}</p></div>
      <div><div class="mut sm">Problem</div><p class="mt-4">${esc(ps.problem)}</p></div>
      <div><div class="mut sm">Target users</div><p class="mt-4">${esc(ps.target)}</p></div>
      <div><div class="mut sm">Proposed solution</div><p class="mt-4">${esc(ps.solution)}</p></div>
    </div>
    <div><div class="mut sm">Expected outcome</div><p class="mt-4">${esc(ps.outcome)}</p></div>
    <div><div class="mut sm">Required features</div><div class="row mt-8">${ps.features.split(',').map(f=>`<span class="tag">${esc(f.trim())}</span>`).join('')}</div></div>
  </section>`;
}

/* Change password — shown on the profile page for every role. Uses the
   existing POST /auth/change-password endpoint (old password verified,
   except on a forced first sign-in where the user just authenticated
   with their temporary password). The endpoint revokes every session
   on success, so the user is signed out and must log in again. */
export function renderChangePasswordCard(){
  return `<section class="card narrow stack"><div class="ch"><h2>Change password</h2></div>
    <p class="mut sm">Use a strong password only you know. After changing it you will need to sign in again with the new password.</p>
    <form class="stack" onsubmit="event.preventDefault();changeOwnPassword(this)">
      <span class="pill" id="cp-err" style="display:none"></span>
      <label class="lbl">Current password<input name="cur" type="password" class="inp" required autocomplete="current-password"></label>
      <label class="lbl">New password<input name="p1" type="password" class="inp" required autocomplete="new-password"></label>
      <label class="lbl">Confirm new password<input name="p2" type="password" class="inp" required autocomplete="new-password"></label>
      <div class="fa"><button class="btn" type="submit">Change password</button></div>
    </form></section>`;
}
export function changeOwnPassword(form){
  const err=form.querySelector('#cp-err');
  const showErr=m=>{err.textContent=m;err.style.display='inline-block';};
  if(form.p1.value.length<8){showErr('New password must be at least 8 characters');return;}
  if(form.p1.value!==form.p2.value){showErr('New passwords do not match');return;}
  err.style.display='none';
  api('/auth/change-password',{method:'POST',body:JSON.stringify({old_password:form.cur.value,new_password:form.p1.value})}).then(d=>{
    say(d.message||'Password updated — please sign in again');
    S.token=null;S.refreshToken=null;S.user=null;S.authMode='login';render();if(window.MDCP_showLand)window.MDCP_showLand();
  }).catch(e=>{showErr(e.message||'Could not change password');});
}

export function renderStudentProfile(){
  const isStudent=S.user.role==='student';
  const me=S.students.find(s=>s.id===S.user.id)||{id:S.user.id,name:S.user.name,email:S.user.email||'',phone:'',dept:S.user.dept||'',year:'',section:'',github:''};
  const sub=isStudent?`${me.dept} · Year ${me.year} Sec ${me.section}`:`${S.user.role.replace('_',' ')} · ${me.dept||'—'}`;
  return hdr('My <br>Profile',stat('user',me.id,sub))+`
  ${isStudent?`<section class="card narrow">
    <form class="stack" onsubmit="event.preventDefault();const p={phone:this.phone.value,email:this.email.value,github:this.github.value};api('/students/me/profile',{method:'PATCH',body:JSON.stringify(p)}).then(u=>{Object.assign(S.students.find(x=>x.id==='${me.id}'),u);say('Profile updated')}).catch(e=>say(e.message))">
      <label class="lbl">Phone number<input name="phone" class="inp" value="${esc(me.phone)}"></label>
      <label class="lbl">Email<input name="email" type="email" class="inp" value="${esc(me.email)}"></label>
      <label class="lbl">GitHub username<input name="github" class="inp" value="${esc(me.github)}"></label>
      <div class="fa"><button class="btn" type="submit">Save contact details</button></div>
    </form>
  </section>
  <section class="card narrow stack">
    <div class="ch"><h2>Quick actions</h2><span class="mut sm">Moved here from the bottom bar</span></div>
    <div class="qa-grid">
      <button class="qa" onclick="palette()">${rb('search')}<div><b>Search</b><span>Find teams, students and tickets</span></div>${ic('arr')}</button>
      <button class="qa" onclick="go('tickets');openCreateTicketModal()">${rb('bolt')}<div><b>New ticket</b><span>Raise an issue with your mentor</span></div>${ic('arr')}</button>
      <button class="qa" onclick="go('team')">${rb('users')}<div><b>My team</b><span>Members, progress and links</span></div>${ic('arr')}</button>
      <button class="qa" onclick="go('home')">${rb('cal')}<div><b>Milestones</b><span>See where your team stands</span></div>${ic('arr')}</button>
      <button class="qa" onclick="theme(document.documentElement.dataset.theme==='dark'?'light':'dark')">${rb('moon')}<div><b>Toggle theme</b><span>Switch light / dark</span></div>${ic('arr')}</button>
    </div>
  </section>`:`<section class="card narrow stack"><div class="ch"><h2>Account</h2></div>
    <div class="row bt"><span>Name</span><b>${esc(S.user.name)}</b></div>
    <div class="row bt"><span>Sign-in name</span><b>${esc(S.user.email||S.user.id)}</b></div>
    <div class="row bt"><span>Role</span><b>${esc(S.user.role.replace('_',' '))}</b></div>
    <div class="row bt"><span>Department</span><b>${esc(S.user.dept||'—')}</b></div>
  </section>`}
  ${renderChangePasswordCard()}`;
}

export function renderStudentTasks(){
  const tm=myTeam();
  if(!tm&&!S.subView) return hdr('Team <br>Tasks','')+`<section class="card empty"><b>You are not assigned to a team yet</b><p class="mut sm">Your tasks will appear here once you are assigned to a team.</p></section>`;
  if(S.subView?.type==='task'){
    const tk=S.tasks.find(t=>t.id===S.subView.id);
    if(!tk){S.subView=null;return renderStudentTasks();}
    return `<div class="stack">
      <button class="btn s g self-start" onclick="S.subView=null;render()">← Back to tasks</button>
      <div class="grid2">
        <section class="card stack">
          <div class="ch"><h2>${esc(tk.title)}</h2>${stPill(tk.status)}</div>
          <div class="mut sm">${esc(tk.id)} · Due ${esc(tk.due)}${milestoneNameFor(tk)?` · Milestone: ${esc(milestoneNameFor(tk))}`:''}</div>
          <div class="progress"><i style="width:${tk.progress}%"></i></div>
          <div class="mut sm">Task progress: <b>${tk.progress}%</b> — progress is set by milestone reviews, not by typing a number.</div>
          <form class="stack" onsubmit="event.preventDefault();api('/tasks/${tk.id}/progress',{method:'POST',body:JSON.stringify({status:this.st.value,note:this.note.value,evidence:this.ev.value})}).then(u=>{Object.assign(S.tasks.find(i=>i.id==='${tk.id}'),u);say('Progress updated');render()}).catch(e=>say(e.message))">
            <label class="lbl">Status update<select name="st" class="inp"><option ${tk.status==='Pending review'?'selected':''}>Pending review</option><option ${tk.status!=='Pending review'?'selected':''}>In progress</option></select></label>
            <label class="lbl">Progress note<textarea name="note" class="inp" placeholder="What did you complete?"></textarea></label>
            <label class="lbl">Evidence upload<input name="ev" class="inp" value="${esc(tk.evidence)}" placeholder="screenshot.png or build.apk"></label>
            <div class="dropzone" data-drop="task"><input type="file" hidden>${ic('up')}<div class="sm mt-6 fw500">Drag & drop evidence file here, or click to browse</div></div>
            <button class="btn" type="submit">Submit progress update</button>
          </form>
        </section>
        <div class="stack">
          <section class="card stack"><div class="ch"><h2>Mentor comments</h2></div>${tk.comments.length?tk.comments.map(c=>`<div><b>${esc(c.by)}</b>${c.at?` <span class="mut sm">· ${esc(fmtDate(c.at))}</span>`:''}<p class="mt-4">${esc(c.text)}</p></div>`).join(''):'<div class="mut sm">No comments yet.</div>'}</section>
          <section class="card stack"><div class="ch"><h2>History</h2></div><div class="timeline">${tk.history.map(histItem).join('')}</div></section>
        </div>
      </div>
    </div>`;
  }
  const list=S.tasks.filter(t=>t.teamId===(tm&&tm.id));
  return hdr('Team <br>Tasks',stat('task',list.length,'Total tasks')+stat('bolt',list.filter(t=>t.status==='Overdue').length,'Overdue'))+
  `<div class="grid2">${list.map(t=>`<article class="card stack clickable" onclick="S.subView={type:'task',id:'${t.id}'};render()"><div class="row bt"><span class="mut sm">${esc(t.id)} · Due ${esc(t.due)}</span>${stPill(t.status)}</div><h3 class="title-sm">${esc(t.title)}</h3>${milestoneNameFor(t)?`<span class="tag">${esc(milestoneNameFor(t))}</span>`:''}<div class="progress"><i style="width:${t.progress}%"></i></div><div class="row bt sm mut"><span>${t.progress}% complete</span><span>Open detail →</span></div></article>`).join('')||'<div class="card empty"><b>No tasks yet</b><p class="mut sm">Tasks assigned by your mentor will appear here.</p></div>'}</div>`;
}

export function renderStudentTickets(){
  const tm=myTeam();
  if(!tm&&!S.subView) return hdr('Support <br>Tickets','')+`<section class="card empty"><b>You are not assigned to a team yet</b><p class="mut sm">You can raise tickets once you are assigned to a team.</p></section>`;
  if(S.subView?.type==='ticket'){
    const t=S.tickets.find(x=>x.id===S.subView.id);
    if(!t){S.subView=null;return renderStudentTickets();}
    return `<div class="stack">
      <button class="btn s g self-start" onclick="S.subView=null;render()">← Back to tickets</button>
      <div class="grid2">
        <section class="card stack">
          <div class="ch"><h2>${esc(t.title)}</h2>${stPill(t.status)}</div>
          <div class="mut sm">${esc(t.id)} · ${esc(t.category)} · Priority: ${esc(t.priority)}${t.createdAt?` · Created ${esc(fmtDate(t.createdAt))}`:''}</div>
          <p>${esc(t.desc)}</p>
          ${t.image?`<span class="tag">Attachment: ${esc(t.image)}</span>`:''}
          ${t.status==='Resolved'?`<button class="btn" onclick="api('/tickets/${t.id}/confirm',{method:'POST'}).then(u=>{Object.assign(S.tickets.find(i=>i.id==='${t.id}'),u);say('Ticket closed');render()}).catch(e=>say(e.message))">Confirm resolved</button>`:''}
        </section>
        <section class="card stack"><div class="ch"><h2>Timeline</h2></div><div class="timeline">${t.timeline.map(histItem).join('')}</div></section>
      </div>
    </div>`;
  }
  const sts=['All','Open','In progress','Escalated','Resolved','Closed'];
  const list=S.tickets.filter(t=>t.teamId===(tm&&tm.id)&&(S.studentTicketFilter==='All'||t.status===S.studentTicketFilter));
  return hdr('Support <br>Tickets',stat('bolt',list.length,'Matching tickets'),`<button class="btn" onclick="openCreateTicketModal()">${ic('plus')}Create ticket</button>`)+
  `<div class="tb"><div class="seg w">${sts.map(s=>`<button class="${S.studentTicketFilter===s?'on':''}" onclick="S.studentTicketFilter='${s}';render()">${s}</button>`).join('')}</div></div>`+
  `<div class="grid2">${list.map(t=>`<article class="card stack clickable" onclick="S.subView={type:'ticket',id:'${t.id}'};render()"><div class="row bt"><span class="mut sm">${esc(t.id)} · ${esc(t.category)}</span>${stPill(t.status)}</div><h3 class="title-sm">${esc(t.title)}</h3><div class="mut sm">Priority: ${esc(t.priority)}</div></article>`).join('')||'<div class="card empty">No tickets in this status.</div>'}</div>`;
}
export function openCreateTicketModal(){
  if(!myTeam()){say('You are not assigned to a team yet — ask your mentor or admin to assign you.');return;}
  modal('Create support ticket','Raised directly to your mentor.',`<form class="stack" onsubmit="event.preventDefault();api('/tickets',{method:'POST',body:JSON.stringify({teamId:myTeam().id,title:this.title.value,category:this.cat.value,priority:this.prio.value,desc:this.desc.value,image:this.img.value})}).then(t=>{S.tickets.unshift(t);closeAll();say('Ticket '+t.id+' created');render()}).catch(e=>say(e.message))">
    <label class="lbl">Title<input name="title" class="inp" required placeholder="Brief summary"></label>
    <div class="fl"><label class="lbl">Category<select name="cat" class="inp"><option>Mobile SDK</option><option>API / Backend</option><option>Hardware / Lab</option><option>Deployment</option></select></label>
    <label class="lbl">Priority<select name="prio" class="inp"><option>Low</option><option>Medium</option><option>High</option></select></label></div>
    <label class="lbl">Description<textarea name="desc" class="inp" required></textarea></label>
    <label class="lbl">Image attachment<input name="img" class="inp" placeholder="screenshot.png"></label>
    <div class="dropzone" data-drop="ticket"><input type="file" hidden accept="image/*">${ic('up')}<div class="sm mt-6 fw500">Drag & drop screenshot here, or click to browse</div></div>
    <div class="fa"><button type="button" class="btn g" onclick="closeAll()">Cancel</button><button class="btn" type="submit">Submit ticket</button></div>
  </form>`);
}

export function openAddResourceModal(){
  modal('Add resource','Publish to students.',`<form class="stack" onsubmit="event.preventDefault();api('/resources',{method:'POST',body:JSON.stringify({title:this.t.value,category:this.c.value,stage:this.s.value,url:this.u.value})}).then(r=>{S.resources.unshift(r);closeAll();say('Resource published');render()}).catch(e=>say(e.message))"><label class="lbl">Title<input name="t" class="inp" required></label><label class="lbl">Category<select name="c" class="inp"><option>Mobile SDK</option><option>API / Backend</option><option>Architecture</option><option>Deployment</option></select></label><label class="lbl">Stage<select name="s" class="inp"><option>Foundation</option><option>UI & State</option><option>Backend & API</option><option>Testing & Release</option></select></label><label class="lbl">URL<input name="u" class="inp" value="https://"></label><div class="fa"><button class="btn" type="submit">Publish</button></div></form>`);
}
export function setResCat(v){S.resourceCat=v;render();}
export function setResStage(v){S.resourceStage=v;render();}
export function renderResources(canManage=false){
  const cats=['All','Mobile SDK','API / Backend','Architecture','Deployment'];
  const stages=['All','Foundation','UI & State','Backend & API','Testing & Release'];
  const list=S.resources.filter(r=>(S.resourceCat==='All'||r.category===S.resourceCat)&&(S.resourceStage==='All'||r.stage===S.resourceStage));
  return hdr('Learning <br>Resources',stat('folder',list.length,'Resources available'),canManage?`<button class="btn" onclick="openAddResourceModal()">${ic('plus')}Add resource</button>`:'')+
  `<div class="tb">${dd('Category',S.resourceCat,cats,'setResCat')}${dd('Stage',S.resourceStage,stages,'setResStage')}</div>`+
  `<div class="grid2">${list.map(r=>`<article class="card stack"><div class="row bt"><span class="tag">${esc(r.category)}</span><span class="tag">${esc(r.stage)}</span>${r.status?`<span class="tag">${esc(r.status)}</span>`:''}</div><h3 class="title-sm">${esc(r.title)}</h3><div class="row bt sm mut push-down"><span>By ${esc(r.by)}</span><a class="btn-open" href="${esc(r.url)}" target="_blank" rel="noopener">Open <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg></a></div>${canManage?`<div class="row"><button class="btn s g" onclick="openEditResourceModal('${r.id}')">Edit</button><button class="btn s d" onclick="confirmDeleteResource('${r.id}','${esc(r.title)}')">Delete</button></div>`:''}</article>`).join('')||'<div class="card empty"><b>No resources available</b><p class="mut sm">Resources published by mentors or administrators will appear here.</p></div>'}</div>`;
}
export function openEditResourceModal(rid){
  const r=S.resources.find(x=>x.id===rid);
  if(!r){say('Resource not found');return;}
  modal('Edit resource','Update the resource details, status, or linked document.',`<form class="stack" onsubmit="event.preventDefault();const p={title:this.t.value,category:this.c.value,stage:this.s.value,url:this.u.value,status:this.st.value,uploadId:this.upid.value||undefined};api('/resources/${rid}',{method:'PATCH',body:JSON.stringify(p)}).then(async()=>{await hydrateWorkspace();closeAll();say('Resource updated');render()}).catch(e=>say(e.message))">
    <label class="lbl">Title<input name="t" class="inp" value="${esc(r.title)}" required></label>
    <div class="fl"><label class="lbl">Category<select name="c" class="inp">${['Mobile SDK','API / Backend','Architecture','Deployment'].map(c=>`<option ${r.category===c?'selected':''}>${c}</option>`).join('')}</select></label>
    <label class="lbl">Stage<select name="s" class="inp">${['Foundation','UI & State','Backend & API','Testing & Release'].map(s=>`<option ${r.stage===s?'selected':''}>${s}</option>`).join('')}</select></label></div>
    <label class="lbl">URL<input name="u" class="inp" value="${esc(r.url||'')}"></label>
    <label class="lbl">Status<select name="st" class="inp"><option value="published" ${r.status!=='draft'?'selected':''}>Published</option><option value="draft" ${r.status==='draft'?'selected':''}>Draft</option></select></label>
    <div><span class="lbl">Document upload (optional)</span><div class="dropzone" data-drop="resource"><input type="file" hidden><div class="sm mt-6 fw500">Drag &amp; drop a document here, or click to browse</div></div><input type="hidden" name="upid" value="${esc(r.uploadId||'')}"></div>
    <div class="fa"><button class="btn" type="submit">Save</button></div>
  </form>`);
}
export function confirmDeleteResource(rid,title){
  modal('Delete resource','“'+title+'” will be permanently removed.',`<div class="fa"><button class="btn g" onclick="closeAll()">Cancel</button><button class="btn d" onclick="api('/resources/${rid}',{method:'DELETE'}).then(async()=>{await hydrateWorkspace();closeAll();say('Resource deleted');render()}).catch(e=>say(e.message))">Delete resource</button></div>`);
}

export function renderStudentSubmissions(){
  const tm=myTeam();
  if(!tm) return hdr('Project <br>Submissions','')+`<section class="card empty"><b>You are not assigned to a team yet</b><p class="mut sm">Your submission checklist will appear here once you are assigned to a team.</p></section>`;
  const sub=tm.submission;
  return hdr('Project <br>Submissions',stat('up',sub.status,'Current status'))+`
  <div class="grid2">
    <section class="card stack">
      <div class="ch"><h2>Deliverables checklist</h2>${stPill(sub.status)}</div>
      <form class="stack" onsubmit="event.preventDefault();const p={githubUrl:this.gh.value,source:this.c1.checked,apk:this.c2.checked,aab:this.c3.checked,docs:this.c4.checked,demoVideo:this.dv.value,apkFileId:this.apkFileId.value||undefined,aabFileId:this.aabFileId.value||undefined,docsFileId:this.docsFileId.value||undefined};api('/submissions/${tm.id}',{method:'PUT',body:JSON.stringify(p)}).then(u=>{myTeam().submission=u;say('Submission updated');render()}).catch(e=>say(e.message))">
        <label class="lbl">GitHub repository URL<input name="gh" class="inp" value="${esc(sub.githubUrl)}" placeholder="https://github.com/…"></label>
        <label class="row"><input type="checkbox" name="c1" ${sub.source?'checked':''}> Source link verified</label>
        <label class="row"><input type="checkbox" name="c2" ${sub.apk?'checked':''}> Release APK uploaded</label>
        <label class="row"><input type="checkbox" name="c3" ${sub.aab?'checked':''}> Signed AAB uploaded</label>
        <label class="row"><input type="checkbox" name="c4" ${sub.docs?'checked':''}> Technical documentation (PDF)</label>
        <label class="lbl">Demo video URL (2-min demo)<input name="dv" class="inp" value="${esc(sub.demoVideo||'')}" placeholder="https://…"></label>
        <div><span class="lbl">Release APK file</span><div class="dropzone" data-drop="sub-apk"><input type="file" hidden accept=".apk"><div class="sm mt-6 fw500">${sub.apkFileId?`APK attached (upload ${esc(sub.apkFileId)}) — drop a new file to replace`:'Drag & drop the release APK here, or click to browse'}</div></div><input type="hidden" name="apkFileId" value="${esc(sub.apkFileId||'')}"></div>
        <div><span class="lbl">Signed AAB file</span><div class="dropzone" data-drop="sub-aab"><input type="file" hidden accept=".aab"><div class="sm mt-6 fw500">${sub.aabFileId?`AAB attached (upload ${esc(sub.aabFileId)}) — drop a new file to replace`:'Drag & drop the signed AAB here, or click to browse'}</div></div><input type="hidden" name="aabFileId" value="${esc(sub.aabFileId||'')}"></div>
        <div><span class="lbl">Documentation file</span><div class="dropzone" data-drop="sub-docs"><input type="file" hidden accept=".pdf,.doc,.docx"><div class="sm mt-6 fw500">${sub.docsFileId?`Docs attached (upload ${esc(sub.docsFileId)}) — drop a new file to replace`:'Drag & drop the documentation here, or click to browse'}</div></div><input type="hidden" name="docsFileId" value="${esc(sub.docsFileId||'')}"></div>
        <button class="btn" type="submit">Update submission</button>
      </form>
    </section>
    <section class="card stack"><div class="ch"><h2>Review feedback</h2></div><p>${esc(sub.feedback||'No feedback recorded yet.')}</p></section>
    ${(sub.submitted_at||sub.submitted_by||sub.version)?`<section class="card stack"><div class="ch"><h2>Submission record</h2></div>${sub.submitted_at?`<div class="row bt"><span>Submitted</span><b>${esc(fmtDate(sub.submitted_at))}</b></div>`:''}${sub.submitted_by?`<div class="row bt"><span>Submitted by</span><b>${esc(sub.submitted_by)}</b></div>`:''}${sub.version?`<div class="row bt"><span>Version</span><b>${esc(sub.version)}</b></div>`:''}</section>`:''}
    <section class="card stack"><div class="ch"><h2>Uploaded files</h2></div>
      ${(()=>{const members=S.students.filter(s=>s.teamId===tm.id).map(s=>s.id);const files=(S.uploads||[]).filter(u=>members.includes(u.uploaded_by));return files.length?files.map(u=>`<div class="row bt"><div><b>${esc(u.filename||'Untitled')}</b><div class="mut sm">${u.size_bytes?Math.round(u.size_bytes/1024)+' KB · ':''}Uploaded by ${esc(u.uploaded_by)}</div></div><a class="btn s g" href="${esc(u.url||('/api/v1/uploads/'+u.id))}" target="_blank" rel="noopener">Download</a></div>`).join(''):'<div class="empty sm">No uploaded files linked to this team yet.</div>';})()}
      <p class="mut sm">${S.user&&S.user.role==='student'?'Files uploaded by your team members on Tasks or Tickets.':'Files uploaded by a member of this team. See the Uploads page for the full list.'}</p>
    </section>
  </div>`;
}

export function loadNotifications(){
  if(S.notifLoaded||S._notifLoading||S.notifError) return; S._notifLoading=true;
  api('/notifications').then(d=>{S._notifLoading=false;if(d&&Array.isArray(d.items)){S.notifications=d.items;S.notifLoaded=true;if(S.route==='notifications')render();}}).catch(e=>{S._notifLoading=false;S.notifError=true;say(e.message||'Could not load notifications');if(S.route==='notifications')render();});
}
export function renderNotifications(){
  loadNotifications();
  const unreadCount=S.notifications.filter(n=>n.unread).length;
  return hdr('Notifications <br>& Settings',stat('bell',unreadCount,'Unread'))+`
  ${liveSyncLine()}
  <div class="grid2">
    <section class="card stack"><div class="ch"><h2>Notifications</h2><button class="btn s g" ${unreadCount===0?'disabled':''} onclick="api('/notifications/read-all',{method:'POST'}).then(()=>{S.notifications.forEach(n=>n.unread=false);say('All marked read');render()}).catch(e=>say(e.message))">Mark all read</button></div>
      ${S.notifError?`<div class="card empty"><b class="err-text">Could not load notifications</b><p class="mut sm">Check your connection and try again.</p><button class="btn s" onclick="S.notifError=false;loadNotifications();render()">Retry</button></div>`:''}
      ${S.notifications.length?S.notifications.map(n=>`<div class="act">${av('NT')}<div><b>${esc(n.text)}</b><span class="mut sm">${esc(fmtDate(n.time))} · ${n.unread?'Unread':'Read'}</span></div></div>`).join(''):(!S.notifError?'<div class="empty empty-sm">No notifications yet.</div>':'')}
    </section>
    <section class="card stack"><div class="ch"><h2>Settings</h2></div>
      <div class="row bt"><span>Upload limits</span><span class="tag">${esc(S.settings.allowedTypes)} · ${S.settings.maxUploadMb} MB</span></div>
      <div class="row bt"><span>Theme</span><button class="btn s g" onclick="theme(document.documentElement.dataset.theme==='dark'?'light':'dark')">Toggle Light/Dark</button></div>
    </section>
  </div>`;
}

export function renderStudentMore(){
  const items=[['team','My team'],['brief','Project brief'],['submissions','Submissions & checklist'],['profile','My profile'],['notifications','Notifications & settings']];
  return hdr('More <br>Options',stat('folder',String(items.length),'Quick sections'))+`
  <div class="grid2">
    ${items.map(([id,lbl])=>`<button class="card row bt text-left" onclick="go('${id}')"><span class="title-sm">${lbl}</span>${ic('arr')}</button>`).join('')}
  </div>`;
}

/* ==================== MENTOR (SECTION 4) ==================== */
export const mentorTeams=()=>S.teams.filter(t=>t.mentorId===S.user.id);
export function renderMentorDashboard(){
  const teams=mentorTeams(),ids=new Set(teams.map(t=>t.id));
  const studs=S.students.filter(s=>ids.has(s.teamId)).length;
  const overdue=S.tasks.filter(t=>ids.has(t.teamId)&&t.status==='Overdue').length;
  const q=S.tickets.filter(t=>ids.has(t.teamId)&&t.status!=='Closed').length;
  return hdr('Mentor <br>Dashboard',stat('users',teams.length,'Assigned teams')+stat('user',studs,'Students')+stat('bolt',overdue,'Overdue tasks','<span class="pill">Action</span>')+stat('inbox',q,'Ticket queue'),`<button class="btn" onclick="openMentorTaskModal()">${ic('plus')}Create task</button>`)+`
  <section class="card"><div class="ch"><h2>Assigned teams</h2></div>
    <div class="wrap"><table class="tt"><tr><th>Team</th><th>Problem</th><th>Milestone</th><th>Progress</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr>
    ${teams.map(t=>`<tr class="h"><td data-label="Team"><b>${esc(t.id)} · ${esc(t.name)}</b></td><td data-label="Problem">${esc(myProblem(t)?myProblem(t).title:'—')}</td><td data-label="Milestone">${esc(t.milestone)}</td><td data-label="Progress">${t.progress}% <span class="mut sm">weighted</span></td><td data-label="Status">${stPill(t.status)} ${atRiskPill(t)}${atRiskReasonsHtml(t)}</td><td data-label="Actions" class="r"><button class="btn s g" onclick="S.subView={type:'mteam',id:'${t.id}',tab:'members'};go('mentor_teams')">Open</button></td></tr>`).join('')}
    </table></div>
  </section>`;
}
export function openMentorTaskModal(){
  const teams=mentorTeams(),studs=S.students.filter(s=>teams.some(t=>t.id===s.teamId));
  modal('Create task (multiple assignees)','Assign work to one or more students.',`<form class="stack" onsubmit="event.preventDefault();const sel=[...this.querySelectorAll('input[name=asg]:checked')].map(x=>x.value);api('/tasks',{method:'POST',body:JSON.stringify({teamId:this.tm.value,title:this.title.value,due:this.due.value,assignees:sel,milestoneId:this.ms.value||undefined})}).then(tk=>{S.tasks.unshift(tk);closeAll();say('Task assigned to '+sel.length+' student(s)');render()}).catch(e=>say(e.message))">
    <label class="lbl">Team<select name="tm" class="inp">${teams.map(t=>`<option value="${t.id}">${esc(t.id)} · ${esc(t.name)}</option>`).join('')}</select></label>
    <label class="lbl">Task title<input name="title" class="inp" required></label>
    <label class="lbl">Due date<input name="due" type="date" class="inp" value="2026-12-12"></label>
    <label class="lbl">Milestone (optional)<select name="ms" class="inp"><option value="">— No milestone —</option>${S.milestones.map(m=>`<option value="${m.id}">${esc(m.name)} · ${m.weight}%</option>`).join('')}</select></label>
    <div><span class="lbl">Assignees</span><div class="grid2 mt-6">${studs.map(s=>`<label class="row sm"><input type="checkbox" name="asg" value="${s.id}"> ${esc(s.name)} (${esc(s.teamId)})</label>`).join('')}</div></div>
    <div class="fa"><button class="btn" type="submit">Create task</button></div>
  </form>`);
}
export function renderMentorTeams(){
  const teams=mentorTeams();
  if(S.subView?.type==='student'){
    const st=S.students.find(s=>s.id===S.subView.id);
    return `<div class="stack"><button class="btn s g self-start" onclick="S.subView={type:'mteam',id:'${st.teamId}',tab:'members'};render()">← Back to team</button>
    <section class="card stack"><h2 class="title-md">${esc(st.name)}</h2><div class="mut">${esc(st.id)} · ${esc(st.dept)} Year ${st.year} Sec ${esc(st.section)}</div><div>Email: ${esc(st.email)} · Phone: ${esc(st.phone)} · GitHub: @${esc(st.github)}</div></section></div>`;
  }
  if(S.subView?.type==='mteam'){
    const tm=S.teams.find(t=>t.id===S.subView.id)||teams[0],tab=S.subView.tab||'members';
    if(!tm) return `<div class="stack"><button class="btn s g self-start" onclick="S.subView=null;render()">← All assigned teams</button><section class="card empty"><b>No team assigned yet</b><p class="mut sm">No teams are assigned to you.</p></section></div>`;
    const members=S.students.filter(s=>s.teamId===tm.id),tks=S.tasks.filter(t=>t.teamId===tm.id),tcks=S.tickets.filter(t=>t.teamId===tm.id);
    const tabs=['members','brief','tasks','progress','milestones','tickets','repository'];
    return `<div class="stack"><button class="btn s g self-start" onclick="S.subView=null;render()">← All assigned teams</button>
    <section class="card stack">
      <div class="ch"><h2>${esc(tm.id)} · ${esc(tm.name)}</h2>${stPill(tm.status)} ${atRiskPill(tm)}</div>
      <div class="mut sm">${tm.progress}% complete — weighted by approved milestones.</div>
      ${atRiskReasonsHtml(tm)}
      <div class="seg w">${tabs.map(x=>`<button class="${tab===x?'on':''}" onclick="S.subView.tab='${x}';render()">${x[0].toUpperCase()+x.slice(1)}</button>`).join('')}</div>
      ${tab==='members'?members.map(m=>`<div class="row bt row-sep"><div><b>${esc(m.name)}</b> <span class="mut sm">${esc(m.id)}</span></div><div class="row"><span class="tag">${esc(m.roleInTeam)}</span><button class="btn s g" onclick="S.subView={type:'student',id:'${m.id}'};render()">Student detail</button></div></div>`).join(''):''}
      ${tab==='brief'?`<div><b>${esc(myProblem(tm).title)}</b><p class="mt-6">${esc(myProblem(tm).problem)}</p><p class="mut sm mt-6">${esc(myProblem(tm).solution)}</p></div>`:''}
      ${tab==='tasks'?`<div class="row bt"><b>Tasks</b><button class="btn s" onclick="openMentorTaskModal()">${ic('plus')}Add</button></div>`+tks.map(t=>`<div class="row bt row-sep"><div><b>${esc(t.title)}</b><div class="mut sm">Due ${esc(t.due)} · ${t.progress}%${milestoneNameFor(t)?` · ${esc(milestoneNameFor(t))}`:''}</div></div>${stPill(t.status)}</div>`).join(''):''}
      ${tab==='progress'?tks.map(t=>`<div class="row bt row-sep"><div><b>${esc(t.title)} (${t.progress}%)</b><div>${stPill(t.status)}</div></div><div class="row"><button class="btn s" onclick="api('/tasks/${t.id}/review',{method:'POST',body:JSON.stringify({decision:'approve'})}).then(u=>{Object.assign(S.tasks.find(i=>i.id==='${t.id}'),u);say('Approved');render()}).catch(e=>say(e.message))">Approve</button><button class="btn s g" onclick="api('/tasks/${t.id}/review',{method:'POST',body:JSON.stringify({decision:'request_changes'})}).then(u=>{Object.assign(S.tasks.find(i=>i.id==='${t.id}'),u);say('Requested changes');render()}).catch(e=>say(e.message))">Request changes</button><button class="btn s d" onclick="api('/tasks/${t.id}/review',{method:'POST',body:JSON.stringify({decision:'reject'})}).then(u=>{Object.assign(S.tasks.find(i=>i.id==='${t.id}'),u);say('Rejected');render()}).catch(e=>say(e.message))">Reject</button></div></div>`).join(''):''}
      ${tab==='milestones'?`<div class="stack"><div class="row bt"><b>Milestone reviews</b><span class="mut sm">${tm.progress}% — weighted by approved milestones</span></div>${milestoneReviewBlock(tm,'mt')}</div>`:''}
      ${tab==='tickets'?tcks.map(t=>`<div class="row bt row-sep"><div><b>${esc(t.title)}</b><div class="mut sm">${esc(t.id)}</div></div>${stPill(t.status)}</div>`).join(''):''}
      ${tab==='repository'?`<div>${tm.github?`GitHub: <a href="${esc(tm.github)}" target="_blank">${esc(tm.github)}</a>`:'No repository link recorded yet.'}</div><div>Submission: ${stPill(tm.submission.status)}</div>`:''}
    </section></div>`;
  }
  return hdr('My <br>Teams',stat('users',teams.length,'Assigned teams'))+
  `<section class="card wrap"><table class="tt"><tr><th>Team</th><th>Dept</th><th>Milestone</th><th>Progress</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr>${teams.map(t=>`<tr class="h"><td data-label="Team"><b>${esc(t.id)} · ${esc(t.name)}</b></td><td data-label="Dept">${esc(t.dept)}</td><td data-label="Milestone">${esc(t.milestone)}</td><td data-label="Progress">${t.progress}%</td><td data-label="Status">${stPill(t.status)} ${atRiskPill(t)}${atRiskReasonsHtml(t)}</td><td data-label="Actions" class="r"><button class="btn s g" onclick="S.subView={type:'mteam',id:'${t.id}',tab:'members'};render()">Open</button></td></tr>`).join('')}</table></section>`;
}
export function openTicketCommentModal(tid){
  modal('Comment on '+tid,'',`<form class="stack" onsubmit="event.preventDefault();api('/tickets/${esc(tid)}/comments',{method:'POST',body:JSON.stringify({text:this.c.value})}).then(u=>{Object.assign(S.tickets.find(i=>i.id==='${esc(tid)}'),u);closeAll();say('Comment posted');render()}).catch(e=>say(e.message))"><textarea name="c" class="inp" required placeholder="Write a comment for the team..."></textarea><div class="fa"><button class="btn" type="submit">Post</button></div></form>`);
}
export function renderMentorTickets(){
  const ids=new Set(mentorTeams().map(t=>t.id)),list=S.tickets.filter(t=>ids.has(t.teamId));
  return hdr('Ticket <br>Queue',stat('inbox',list.length,'Tickets'))+`<div class="grid2">${list.map(t=>`<article class="card stack"><div class="row bt"><span class="mut sm">${esc(t.id)} · ${esc(t.teamId)}</span>${stPill(t.status)}</div><h3 class="title-sm">${esc(t.title)}</h3><p class="mut sm">${esc(t.desc)}</p><div class="row"><button class="btn s" onclick="api('/tickets/${t.id}/resolve',{method:'POST'}).then(u=>{Object.assign(S.tickets.find(i=>i.id==='${t.id}'),u);say('Resolved');render()}).catch(e=>say(e.message))">Resolve</button><button class="btn s d" onclick="api('/tickets/${t.id}/escalate',{method:'POST'}).then(u=>{Object.assign(S.tickets.find(i=>i.id==='${t.id}'),u);say('Escalated');render()}).catch(e=>say(e.message))">Escalate</button><button class="btn s g" onclick="openTicketCommentModal('${t.id}')">Comment</button></div></article>`).join('')||'<div class="card empty">No tickets in queue.</div>'}</div>`;
}
export function renderMentorSubmissions(){
  const teams=mentorTeams();
  return hdr('Submission <br>Reviews',stat('up',teams.length,'Teams'))+`<div class="grid2">${teams.map(submissionReviewCard).join('')||'<div class="card empty">No teams assigned yet.</div>'}</div>`;
}

/* ==================== ADMIN OPS (ff-features) ==================== */
/* Helpers shared by the panels below. */
function _parseTs(v){ if(v==null||v==='') return null; const d=new Date(v); return isNaN(d)?null:d.getTime(); }
function _median(a){ if(!a.length) return null; const s=[...a].sort((x,y)=>x-y); const m=Math.floor(s.length/2); return s.length%2?s[m]:(s[m-1]+s[m])/2; }
function _fmtHours(h){ if(h==null||!isFinite(h)||h<0) return '—'; if(h<1) return Math.round(h*60)+' min'; if(h<48) return (Math.round(h*10)/10)+' h'; return Math.floor(h/24)+' d '+Math.round(h%24)+' h'; }

/* ---------- Password reset requests (Part A bug 1) ----------
   Contract (parallel backend worker): GET /api/v1/admin/password-reset-requests
   returns {items:[{identifier, requestedAt, status?, userId?}]} (or a bare
   array). That endpoint does NOT exist in this worktree yet, so the loader
   falls back to the audit log: POST /auth/forgot-password writes action
   "password_reset_requested" (see backend/app/routers/auth.py), readable via
   GET /api/v1/audit-logs, or from the bootstrap audit snapshot. A request
   counts as pending until a later `reset_password` audit entry exists for
   the same account (matched by email/ID where the identifier matches a
   known user; unknown identifiers stay pending). */
export function loadPasswordResetRequests(){
  if(S._resetReqLoading||S.resetRequests||S.resetRequestsError) return;
  S._resetReqLoading=true;
  const rerender=()=>{
    if(S.remindersSource==='local') S.reminders=null; // re-derive pending-request count
    if(['overview','adm_users','adm_monitoring'].includes(S.route)) render();
  };
  const fromAudit=entries=>{
    const reqs=(entries||[]).filter(e=>e.action==='password_reset_requested');
    const resets=(entries||[]).filter(e=>e.action==='reset_password');
    const userIdFor=idf=>{
      const q=String(idf||'').trim().toLowerCase();
      if(!q) return null;
      const hit=(S.adminUsers||[]).find(u=>String(u.id||'').toLowerCase()===q||String(u.email||'').toLowerCase()===q)
        ||S.students.find(s=>String(s.id||'').toLowerCase()===q||String(s.email||'').toLowerCase()===q)
        ||S.mentors.find(m=>String(m.id||'').toLowerCase()===q||String(m.email||'').toLowerCase()===q);
      return hit?hit.id:null;
    };
    return reqs.map(e=>{
      const uid=userIdFor(e.actor);
      const handled=uid?resets.some(r=>r.entity===uid&&String(r.at||'')>=String(e.at||'')):false;
      return {identifier:e.actor,requestedAt:e.at,handled,userId:uid};
    }).filter(r=>!r.handled);
  };
  api('/admin/password-reset-requests').then(d=>{
    S._resetReqLoading=false;
    const items=Array.isArray(d)?d:(Array.isArray(d&&d.items)?d.items:[]);
    S.resetRequests=items.map(e=>({
      identifier:e.identifier||e.email||e.userId||e.user_id||e.actor||'Unknown',
      requestedAt:e.requestedAt||e.requested_at||e.createdAt||e.created_at||e.at||e.time||'',
      handled:e.status==='handled'||e.status==='resolved'||e.handled===true,
      userId:e.userId||e.user_id||null,
    })).filter(r=>!r.handled);
    S.resetRequestsSource='endpoint';
    rerender();
  }).catch(()=>{
    api('/audit-logs?page=1&page_size=100').then(d=>{
      S._resetReqLoading=false;
      S.resetRequests=fromAudit(d.items||[]);
      S.resetRequestsSource='audit-log';
      rerender();
    }).catch(()=>{
      S._resetReqLoading=false;
      if(Array.isArray(S.auditLogs)&&S.auditLogs.length){
        S.resetRequests=fromAudit(S.auditLogs);
        S.resetRequestsSource='audit-log';
      }else S.resetRequestsError=true;
      rerender();
    });
  });
}
export function renderResetRequestsSection(){
  if(!S.user||S.user.role!=='admin') return '';
  if(S.resetRequests===null&&!S.resetRequestsError) loadPasswordResetRequests();
  const list=S.resetRequests||[];
  const srcNote=S.resetRequestsSource==='endpoint'
    ?'Live list from the password-reset endpoint.'
    :S.resetRequestsSource==='audit-log'
    ?'From the audit log (action “password_reset_requested”) — the dedicated endpoint is not live yet, so a request is shown until a matching admin reset is logged for that account.'
    :'';
  return `<section class="card stack"><div class="ch"><h2>Password reset requests</h2><span class="pill">${S.resetRequests===null?'…':list.length}</span></div>
    ${S.resetRequestsError?`<div class="empty sm"><b class="err-text">Could not load reset requests</b><p class="mut sm">Check your connection and try again.</p><button class="btn s" onclick="S.resetRequests=null;S.resetRequestsError=false;loadPasswordResetRequests();render()">Retry</button></div>`
    :S.resetRequests===null?'<div class="skel skel-75"></div><div class="skel skel-60"></div>'
    :list.length?list.map((r,i)=>`<div class="row bt row-sep"><div><b>${esc(r.identifier)}</b><div class="mut sm">Requested ${r.requestedAt?esc(fmtDate(r.requestedAt)):'at an unknown time'}</div></div><button class="btn s" onclick="goToUserForReset(${i})">Reset password</button></div>`).join('')
    :'<div class="empty sm">No pending password reset requests.</div>'}
    ${srcNote?`<p class="mut sm">${esc(srcNote)}</p>`:''}
  </section>`;
}
/* Jump to the Users page pre-filtered to the requester, so the admin lands
   on that person's per-row "Reset password" button. */
export function goToUserForReset(i){
  const r=(S.resetRequests||[])[i];
  if(!r) return;
  S.adminUsersSearch=r.identifier;
  S.adminUsersPage=1;
  S.adminUsers=null;
  go('adm_users');
  say('Users filtered to '+r.identifier+' — use Reset password on the matching row');
}
/* Dashboard shortcut (Part A bug 1): the Users page existed in the top
   nav, but the Admin dashboard itself offered no way to reach password
   reset — this card makes it one click from the admin landing page. */
function renderResetPasswordCard(){
  return `<section class="card stack"><div class="ch"><h2>Reset a user's password</h2></div>
    <p class="mut sm">Find any user account and issue a new temporary password — shown once, share it securely. Password-reset requests from the sign-in page are listed below.</p>
    <div class="row"><button class="btn" onclick="go('adm_users')">Open Users &amp; passwords</button></div></section>`;
}

/* ---------- Reminders (admin dashboard / monitoring) ----------
   Contract (parallel backend worker): GET /api/v1/admin/reminders returns
   {items:[{severity, title, detail, route?}]} (or a bare array). That
   endpoint does NOT exist in this worktree yet, so the loader derives the
   same reminders from live workspace data already held client-side
   (overdue tasks, server-computed at-risk teams, escalated/stale tickets,
   pending reset requests, milestone weights, teams without a mentor) and
   labels the source. Thresholds are stated in the UI. */
function deriveReminders(){
  const out=[];
  const push=(sev,title,detail,route)=>out.push({severity:sev,title,detail,route});
  const overdue=S.tasks.filter(t=>t.status==='Overdue');
  if(overdue.length) push('high',overdue.length+' overdue task'+(overdue.length>1?'s':''),overdue.slice(0,3).map(t=>t.id+' · '+t.title).join(' · ')+(overdue.length>3?' …':''),'adm_monitoring');
  const atRisk=S.teams.filter(isAtRisk);
  if(atRisk.length) push('high',atRisk.length+' team'+(atRisk.length>1?'s':'')+' flagged at risk',atRisk.slice(0,3).map(t=>t.id+' · '+t.name).join(' · ')+(atRisk.length>3?' …':''),'adm_monitoring');
  const escT=S.tickets.filter(t=>t.status==='Escalated');
  if(escT.length) push('high',escT.length+' escalated ticket'+(escT.length>1?'s':''),'Needs reassignment or resolution','adm_tickets');
  const stale=S.tickets.filter(t=>['Open','In progress'].includes(t.status)&&_parseTs(t.createdAt)&&Date.now()-_parseTs(t.createdAt)>72*3600*1000);
  if(stale.length) push('medium',stale.length+' ticket'+(stale.length>1?'s':'')+' open for over 3 days',stale.slice(0,3).map(t=>t.id).join(', '),'adm_tickets');
  const pending=(S.resetRequests||[]).length;
  if(pending) push('medium',pending+' pending password reset request'+(pending>1?'s':''),'Requested from the sign-in page — reset from Users','adm_users');
  const w=S.milestones.reduce((a,b)=>a+(+b.weight||0),0);
  if(w!==100) push('medium','Milestone weights add up to '+w+'%, not 100%','Team progress is weighted by these — fix them in Monitoring','adm_monitoring');
  const noMentor=S.teams.filter(t=>!t.mentorId);
  if(noMentor.length) push('low',noMentor.length+' team'+(noMentor.length>1?'s':'')+' without a mentor',noMentor.slice(0,3).map(t=>t.id).join(', '),'adm_teams');
  return out;
}
export function loadReminders(){
  if(S._remindersLoading||S.reminders||S.remindersError) return;
  S._remindersLoading=true;
  loadPasswordResetRequests();
  const rerender=()=>{ if(S.route==='overview'||S.route==='adm_monitoring') render(); };
  api('/admin/reminders').then(d=>{
    S._remindersLoading=false;
    const items=Array.isArray(d)?d:(Array.isArray(d&&d.items)?d.items:[]);
    S.reminders=items.map(e=>({severity:e.severity||e.level||'medium',title:e.title||e.text||e.message||'',detail:e.detail||e.summary||'',route:e.route||e.action||null}));
    S.remindersSource='endpoint';
    rerender();
  }).catch(()=>{
    S._remindersLoading=false;
    S.reminders=deriveReminders();
    S.remindersSource='local';
    rerender();
  });
}
export function renderRemindersSection(){
  if(!S.user||S.user.role!=='admin') return '';
  if(S.reminders===null&&!S.remindersError) loadReminders();
  const list=S.reminders||[];
  const srcNote=S.remindersSource==='endpoint'
    ?'Live reminders from the server.'
    :'Computed from live portal data until GET /api/v1/admin/reminders lands.';
  return `<section class="card stack"><div class="ch"><h2>Reminders</h2><span class="pill">${S.reminders===null?'…':list.length}</span></div>
    ${S.reminders===null?'<div class="skel skel-75"></div><div class="skel skel-60"></div>'
    :list.length?list.map(r=>`<div class="row bt row-sep"><div><b>${esc(r.title)}</b>${r.detail?`<div class="mut sm">${esc(r.detail)}</div>`:''}</div><div class="row"><span class="tag">${esc(r.severity)}</span>${r.route?`<button class="btn s g" onclick="go('${r.route}')">Open</button>`:''}</div></div>`).join('')
    :'<div class="empty sm">All clear — nothing needs attention.</div>'}
    <p class="mut sm">Thresholds: overdue = past its due date and not completed · at-risk = server-computed (no update in 7 days, or submission deadline within 7 days) · stale ticket = open for over 3 days · escalated = needs reassignment. ${esc(srcNote)}</p></section>`;
}

/* ---------- SLA + mentor workload (admin analytics) ----------
   Contracts (parallel backend worker): GET /api/v1/admin/analytics/sla and
   GET /api/v1/admin/analytics/mentor-workload. Neither exists in this
   worktree yet, so both panels compute from live workspace data and label
   the source. SLA times come from ticket timelines, which are timestamped:
   first response = first timeline entry after "Opened by …" (comment, work
   started, escalation, reassignment); resolution = the "Marked Resolved by
   …" entry. Targets are NOT invented — the target column stays empty until
   the backend endpoint supplies them. */
function deriveSla(){
  const tickets=S.tickets||[];
  const byStatus={};
  tickets.forEach(t=>{byStatus[t.status]=(byStatus[t.status]||0)+1;});
  const open=tickets.filter(t=>['Open','In progress','Escalated'].includes(t.status));
  const ages=open.map(t=>{const c=_parseTs(t.createdAt);return c?Date.now()-c:null;}).filter(v=>v!=null);
  const firstResp=[],resolution=[];
  tickets.forEach(t=>{
    const created=_parseTs(t.createdAt);
    if(!created) return;
    const tl=(t.timeline||[]).map(fmtHist).filter(e=>e.at&&_parseTs(e.at));
    const first=tl.find(e=>!/^opened by/i.test(e.text||''));
    if(first) firstResp.push((_parseTs(first.at)-created)/3600000);
    const res=tl.find(e=>/^marked resolved/i.test(e.text||''));
    if(res) resolution.push((_parseTs(res.at)-created)/3600000);
  });
  const fr=firstResp.filter(h=>h>=0),rs=resolution.filter(h=>h>=0);
  return {
    openTickets:open.length,
    escalatedTickets:byStatus['Escalated']||0,
    resolvedTickets:(byStatus['Resolved']||0)+(byStatus['Closed']||0),
    totalTickets:tickets.length,
    oldestOpenHours:ages.length?Math.max(...ages)/3600000:null,
    medianFirstResponseHours:_median(fr),
    firstResponseSamples:fr.length,
    medianResolutionHours:_median(rs),
    resolutionSamples:rs.length,
    byStatus,
    firstResponseTargetHours:null,
    resolutionTargetHours:null,
  };
}
export function loadSla(){
  if(S._slaLoading||S.slaData||S.slaError) return;
  S._slaLoading=true;
  api('/admin/analytics/sla').then(d=>{
    S._slaLoading=false;
    const base=deriveSla();
    const pick=(...keys)=>{for(const k of keys){if(d&&d[k]!=null) return d[k];}return undefined;};
    S.slaData={
      ...base,
      openTickets:pick('open_tickets','openTickets')??base.openTickets,
      escalatedTickets:pick('escalated_tickets','escalatedTickets')??base.escalatedTickets,
      resolvedTickets:pick('resolved_tickets','resolvedTickets')??base.resolvedTickets,
      totalTickets:pick('total_tickets','totalTickets')??base.totalTickets,
      oldestOpenHours:pick('oldest_open_hours','oldestOpenHours')??base.oldestOpenHours,
      medianFirstResponseHours:pick('median_first_response_hours','medianFirstResponseHours')??base.medianFirstResponseHours,
      firstResponseSamples:pick('first_response_samples','firstResponseSamples')??base.firstResponseSamples,
      medianResolutionHours:pick('median_resolution_hours','medianResolutionHours')??base.medianResolutionHours,
      resolutionSamples:pick('resolution_samples','resolutionSamples')??base.resolutionSamples,
      firstResponseTargetHours:pick('first_response_target_hours','firstResponseTargetHours')??null,
      resolutionTargetHours:pick('resolution_target_hours','resolutionTargetHours')??null,
    };
    S.slaSource='endpoint';
    if(S.route==='adm_monitoring') render();
  }).catch(()=>{
    S._slaLoading=false;
    S.slaData=deriveSla();
    S.slaSource='local';
    if(S.route==='adm_monitoring') render();
  });
}
export function renderSlaSection(){
  if(!S.user||S.user.role!=='admin') return '';
  if(S.slaData===null&&!S.slaError) loadSla();
  const d=S.slaData;
  const targetCell=(target,val)=>{
    if(target==null) return '<span class="mut sm">No target yet — set by GET /api/v1/admin/analytics/sla</span>';
    if(val==null) return '<span class="mut sm">Target '+esc(_fmtHours(target))+' · no timed tickets yet</span>';
    return (val>target?'<span class="tag">Over target</span>':'<span class="tag">Within target</span>')+' <span class="mut sm">Target '+esc(_fmtHours(target))+'</span>';
  };
  const row=(label,val,target)=>`<div class="row bt row-sep"><div><b>${label}</b></div><div class="row"><b>${val}</b>${target||''}</div></div>`;
  return `<section class="card stack"><div class="ch"><h2>Ticket SLA</h2><span class="mut sm">${d?esc(S.slaSource==='endpoint'?'Live analytics':'Computed from ticket timelines'):'Loading…'}</span></div>
    ${!d?'<div class="skel skel-75"></div><div class="skel skel-60"></div>':`
    ${row('Median first response',_fmtHours(d.medianFirstResponseHours)+(d.firstResponseSamples?` <span class="mut sm">(n=${d.firstResponseSamples})</span>`:''),targetCell(d.firstResponseTargetHours,d.medianFirstResponseHours))}
    ${row('Median resolution',_fmtHours(d.medianResolutionHours)+(d.resolutionSamples?` <span class="mut sm">(n=${d.resolutionSamples})</span>`:''),targetCell(d.resolutionTargetHours,d.medianResolutionHours))}
    ${row('Open tickets',String(d.openTickets))}
    ${row('Escalated tickets',String(d.escalatedTickets))}
    ${row('Oldest open ticket',_fmtHours(d.oldestOpenHours))}
    ${row('Resolved / closed',String(d.resolvedTickets)+' of '+d.totalTickets)}
    <p class="mut sm">First response = first timeline entry after a ticket is opened (comment, work started, escalation, reassignment). Resolution = the “Marked Resolved” entry. Medians cover only tickets with those timeline entries; tickets without them are not counted.</p>`}
  </section>`;
}
function deriveWorkload(){
  return (S.mentors||[]).map(m=>({
    id:m.id,name:m.name,dept:m.dept||'—',
    assignedTeams:m.assignedTeams??S.teams.filter(t=>t.mentorId===m.id).length,
    maxTeams:m.maxTeams||5,
    openTickets:m.openTickets??S.tickets.filter(t=>t.assignedTo===m.name&&['Open','In progress','Escalated'].includes(t.status)).length,
  }));
}
export function loadWorkload(){
  if(S._workloadLoading||S.workloadData||S.workloadError) return;
  S._workloadLoading=true;
  api('/admin/analytics/mentor-workload').then(d=>{
    S._workloadLoading=false;
    const items=Array.isArray(d)?d:(Array.isArray(d&&d.items)?d.items:[]);
    S.workloadData=items.map(e=>({id:e.mentorId||e.mentor_id||e.id,name:e.name,dept:e.dept||'—',assignedTeams:e.assignedTeams??e.assigned_teams??0,maxTeams:e.maxTeams??e.max_teams??5,openTickets:e.openTickets??e.open_tickets??0}));
    S.workloadSource='endpoint';
    if(S.route==='adm_monitoring') render();
  }).catch(()=>{
    S._workloadLoading=false;
    S.workloadData=deriveWorkload();
    S.workloadSource='local';
    if(S.route==='adm_monitoring') render();
  });
}
export function renderWorkloadSection(){
  if(!S.user||S.user.role!=='admin') return '';
  if(S.workloadData===null&&!S.workloadError) loadWorkload();
  const list=S.workloadData||[];
  const loadPill=(a,m)=>{
    if(a>m) return '<span class="tag">Over capacity</span>';
    if(m&&a/m>=0.8) return '<span class="tag">Near capacity</span>';
    return '<span class="tag">OK</span>';
  };
  return `<section class="card stack"><div class="ch"><h2>Mentor workload</h2><span class="mut sm">${S.workloadData?esc(S.workloadSource==='endpoint'?'Live analytics':'From mentor records'):'Loading…'}</span></div>
    ${S.workloadData===null?'<div class="skel skel-75"></div><div class="skel skel-60"></div>'
    :list.length?`<div class="wrap"><table class="tt"><tr><th>Mentor</th><th>Dept</th><th>Teams</th><th>Open tickets</th><th>Load</th></tr>${list.map(m=>{const pct=m.maxTeams?Math.min(100,Math.round(m.assignedTeams/m.maxTeams*100)):0;return `<tr><td data-label="Mentor"><b>${esc(m.name)}</b></td><td data-label="Dept">${esc(m.dept)}</td><td data-label="Teams"><div class="progress" style="min-width:90px"><i style="width:${pct}%"></i></div><span class="mut sm">${m.assignedTeams}/${m.maxTeams} teams</span></td><td data-label="Open tickets">${m.openTickets}</td><td data-label="Load">${loadPill(m.assignedTeams,m.maxTeams)}</td></tr>`;}).join('')}</table></div>`
    :'<div class="empty sm">No mentors yet.</div>'}
    <p class="mut sm">Load: near capacity at 80% of the mentor's team limit, over capacity above it. Open tickets are the mentor's unresolved queue.</p></section>`;
}

/* ---------- Live refresh (notifications + tickets) ----------
   Cheap polling only — GET /api/v1/notifications/stream (SSE) does not
   exist in this worktree, and EventSource cannot send the Bearer token
   this API uses, so polling is the correct transport here. Every 60s,
   skipped while the tab is hidden, while signed out, or while a modal is
   open (never re-render under a dialog). A refresh only re-renders when
   something actually changed. It swaps data, never animations — and the
   app's existing prefers-reduced-motion CSS already disables motion. */
export function startLiveRefresh(){
  if(S._liveStarted) return; S._liveStarted=true;
  const tick=async()=>{
    if(document.hidden) return;
    if(S.authMode!=='app'||!S.user||!S.token) return;
    if(document.querySelector('.scrim')) return;
    try{
      const d=await api('/notifications');
      if(!d||!Array.isArray(d.items)) return;
      const before=(S.notifications||[]).filter(n=>n.unread).length;
      const beforeSig=JSON.stringify((S.notifications||[]).map(n=>[n.text,n.time,n.unread]));
      S.notifications=d.items; S.notifLoaded=true; S.liveLastSync=new Date().toISOString();
      const after=S.notifications.filter(n=>n.unread).length;
      const changed=after!==before||JSON.stringify(S.notifications.map(n=>[n.text,n.time,n.unread]))!==beforeSig;
      if(changed&&['notifications','overview','adm_monitoring','dashboard','home'].includes(S.route)) render();
      if(['tickets','mentor_tickets','adm_tickets'].includes(S.route)){
        const td=await api('/tickets?page=1&page_size=100');
        if(td&&Array.isArray(td.items)&&(td.total==null||td.total<=100)){
          const sig=JSON.stringify(td.items.map(t=>[t.id,t.status]));
          if(sig!==S._ticketsSig){S._ticketsSig=sig;S.tickets=td.items;render();}
        }
      }
    }catch(_){/* keep last-known data; next tick retries silently */}
  };
  setInterval(tick,60000);
  document.addEventListener('visibilitychange',()=>{ if(!document.hidden) tick(); });
  window.addEventListener('focus',()=>{ if(!document.hidden) tick(); });
}
function liveSyncLine(){
  return `<p class="mut sm">Last synced ${S.liveLastSync?esc(fmtDate(S.liveLastSync)):'not yet'} · auto-refreshes every minute; pauses when this tab is hidden.</p>`;
}

/* ==================== ADMIN (SECTIONS 5 & 6) ==================== */
export function loadOverview(){
  if(S._overviewLoading||S.overview||S.overviewError) return; S._overviewLoading=true;
  api('/overview').then(d=>{S.overview=d;S._overviewLoading=false;if(S.route==='overview')render();}).catch(e=>{S._overviewLoading=false;S.overviewError=true;say(e.message||'Could not load overview');if(S.route==='overview')render();});
}
export function renderAdminOverview(){
  if(!S.overview){
    loadOverview();
    if(S.overviewError) return hdr('Portal<br>Overview','')+`<section class="card empty"><b class="err-text">Could not load overview</b><p class="mut sm">Check your connection and try again.</p><button class="btn s" onclick="S.overview=null;S.overviewError=false;loadOverview();render()">Retry</button></section>`;
    return hdr('Portal<br>Overview','')+`<div class="card stack loading-state"><div class="loader-spin"></div><div class="skel skel-45"></div><div class="skel skel-75"></div><div class="skel skel-60"></div></div>`;
  }
  const ov=S.overview;
  const submitted=S.teams.filter(x=>x.submission&&['Submitted','Accepted'].includes(x.submission.status)).length;
  const subRate=S.teams.length?Math.round(submitted/S.teams.length*100):0;
  const dist=S.milestones.map(m=>{const n=S.teams.filter(x=>x.milestone===m.name).length;return {name:m.name,weight:m.weight,n,pct:S.teams.length?Math.round(n/S.teams.length*100):0};});
  const atRiskCount=ov.at_risk_count??(Array.isArray(ov.at_risk_teams)?ov.at_risk_teams.length:Number(ov.at_risk_teams||0));
  const atRiskTeams=S.teams.filter(isAtRisk);
  return hdr('Portal <br>Overview',stat('users',Number(ov.total_students).toLocaleString(),'Total students')+stat('folder',ov.total_teams,'Teams of 4')+stat('bolt',ov.open_tickets,'Open tickets','<span class="pill">'+ov.escalated_tickets+' escalated</span>')+stat('trophy',subRate+'%','Submission rate'),`<button class="btn" onclick="exportCsv('teams')">${ic('dl')}Export CSV</button>`)+`
  <div class="g-ov">
    <section class="card stack"><div class="ch"><h2>Teams by milestone</h2><span class="mut sm">${atRiskCount} at risk · ${ov.overdue_tasks} overdue tasks</span></div>
      <div class="seglist">${dist.map((m,i)=>`<i style="flex:${Math.max(m.pct,2)};background:${['#5BA8F0','#A8D83A','#F47F5E','#13171A'][i%4]}"></i>`).join('')}</div>
      ${dist.map(m=>`<div class="row bt"><span>${esc(m.name)} (${m.weight}%)</span><b>${m.n} teams · ${m.pct}%</b></div>`).join('')}
    </section>
    <section class="card stack"><div class="ch"><h2>Departments</h2></div>
      ${S.departments.map(d=>`<div class="lb lb-dept">${av(d.id.slice(0,4).toUpperCase(),d.name)}<div><div class="row2"><span>${esc(d.name)}</span><span>${d.teams} teams</span></div><span class="mut sm">Head: ${esc(d.head)}</span></div></div>`).join('')}
    </section>
  </div>
  <section class="card stack"><div class="ch"><h2>At-risk teams</h2><span class="pill">${atRiskTeams.length}</span></div>
    ${atRiskTeams.map(t=>`<div class="row bt row-sep"><div><b>${esc(t.id)} · ${esc(t.name)}</b>${atRiskReasonsHtml(t)||`<div class="mut sm">${esc(t.milestone)} · ${t.progress}%</div>`}</div>${stPill('At risk')}</div>`).join('')||'<div class="empty sm">No teams flagged at risk.</div>'}
  </section>${renderResetPasswordCard()}${renderResetRequestsSection()}${renderRemindersSection()}${renderDemoPurgeCard()}`;
}
/* One-click clean-up of the demo seed rows left in the production
   database (POST /api/v1/admin/purge-demo-data, admin-only). The card is
   admin-only; the endpoint itself enforces the role server-side. */
function renderDemoPurgeCard(){
  if(!S.user||S.user.role!=='admin') return '';
  const r=S._purgeResult,err=S._purgeError,running=S._purgeRunning;
  const rows=r?Object.entries(r.deleted||{}).filter(([,v])=>v.count>0).map(([k,v])=>`<div class="row bt"><span>${esc(k)}</span><b>${v.count} removed</b></div>`).join(''):'';
  return `<section class="card stack"><div class="ch"><h2>Clean up demo data</h2></div>
    <p class="mut sm">Removes demo announcements, resources, notifications and audit entries left over from the old seed data. Real college data is never touched.</p>
    ${r?`<div class="row bt"><span>Demo items removed</span><b>${r.total_deleted}</b></div>${rows||'<p class="mut sm">Nothing left to remove — the database is already clean.</p>'}`:''}
    ${err?`<p class="err-text">${esc(err)}</p>`:''}
    ${S._purgeStale?`<p class="mut sm">Cleaned up on the server, but this tab could not reload the fresh data — the list above may still show old rows. <button class="btn s g" onclick="location.reload()">Refresh the page</button></p>`:''}
    <div class="row"><button class="btn d" ${running?'disabled':''} onclick="${err?'runDemoPurge()':'confirmDemoPurge()'}">${running?'Cleaning up…':err?'Retry clean-up':'Clean up demo data'}</button></div></section>`;
}
export function confirmDemoPurge(){
  modal('Clean up demo data','This permanently deletes demo announcements, resources, notifications and audit entries left over from the old seed data. Real college data is never touched.',`<div class="fa"><button class="btn g" onclick="closeAll()">Cancel</button><button class="btn d" onclick="closeAll();runDemoPurge()">Delete demo data</button></div>`);
}
export function runDemoPurge(){
  if(S._purgeRunning) return;
  S._purgeRunning=true; S._purgeError=null; S._purgeStale=false; render();
  // A request that hangs (e.g. clicked while a deploy was switching
  // instances) used to wedge the button forever: the promise never
  // settled, _purgeRunning stayed true, and every later click did
  // nothing. Abort after 30s so the button always comes back.
  const ctrl=new AbortController();
  const timer=setTimeout(()=>ctrl.abort(),30000);
  api('/admin/purge-demo-data',{method:'POST',signal:ctrl.signal}).then(async d=>{
    clearTimeout(timer);
    // The purge itself succeeded on the server (and is saved there).
    // A failed reload after it must never be reported as a failed
    // clean-up: the rows are gone server-side, this tab is just stale.
    S._purgeRunning=false; S._purgeResult=d;
    try{ await hydrateWorkspace(); }
    catch(_){ S._purgeStale=true; }
    render();
    say('Demo data cleaned up — '+d.total_deleted+' item(s) removed');
  }).catch(e=>{
    clearTimeout(timer);
    S._purgeRunning=false;
    S._purgeError=(e&&e.name==='AbortError')?'The clean-up timed out — the server may have been restarting. Please try again.':(e.message||'Could not clean up demo data');
    render(); say(S._purgeError);
  });
}
/* Reload the workspace from the server into this tab. Use it after a
   redeploy or a server-side clean-up: the pages otherwise keep showing
   the data loaded when you signed in. */
export async function reloadWorkspace(){
  try{ await hydrateWorkspace(); render(); say('Data reloaded from the server'); }
  catch(e){ say(e.message||'Could not reload data'); }
}
export function setAdmDept(v){S.adminStudentDept=v;S.adminStudentPage=1;S.adminStudents=null;render();}
export function setAdmYear(v){S.adminStudentYear=v;S.adminStudentPage=1;S.adminStudents=null;render();}
export function onAdminStudentSearch(v){
  clearTimeout(S._stuSearchT);
  S._stuSearchT=setTimeout(()=>{S.search=v;S.adminStudentPage=1;loadAdminStudents();},300);
}
export function loadAdminStudents(){
  const q=(S.search||'').trim(),dept=S.adminStudentDept,year=S.adminStudentYear,page=S.adminStudentPage,page_size=10;
  const paint=()=>{const el=$('#adm-student-list');if(el)el.innerHTML=renderAdminStudentList();const st=$('#adm-students-stat');if(st)st.textContent=Number(S.adminStudentsTotal||0).toLocaleString();};
  const params=new URLSearchParams({q,dept,year,page:String(page),page_size:String(page_size)});
  api('/students?'+params.toString()).then(d=>{S.adminStudents=d.items||[];S.adminStudentsTotal=d.total||0;S.adminStudentPage=d.page||page;paint();}).catch(e=>say(e.message||'Could not load students'));
}
export function renderAdminStudentList(){
  const per=10,total=S.adminStudentsTotal||0,pages=Math.max(1,Math.ceil(total/per)),pg=Math.min(S.adminStudentPage,pages),sl=S.adminStudents||[];
  return `<section class="card wrap"><table class="tt"><tr><th>ID</th><th>Student</th><th>Dept / Year</th><th>Team</th><th><span class="sr-only">Actions</span></th></tr>${sl.map(s=>`<tr class="h"><td data-label="ID">${esc(s.id)}</td><td data-label="Student"><b>${esc(s.name)}</b><div class="mut sm">${esc(s.email)}</div></td><td data-label="Dept / Year">${esc(s.dept)} · Y${s.year} ${esc(s.section)}</td><td data-label="Team">${s.teamId?`<span class="tag">${esc(s.teamId)}</span>`:stPill('Missing')}</td><td data-label="Actions" class="r"><button class="btn s g" onclick="openAddStudentModal('${s.id}')">Edit</button></td></tr>`).join('')||'<tr><td data-label="Result" colspan="5"><div class="empty sm">No students match.</div></td></tr>'}</table><div class="row bt mt-12"><span class="mut sm">Page ${pg} of ${pages} · ${total} students</span><div class="row"><button class="btn s g" ${pg<=1?'disabled':''} onclick="S.adminStudentPage--;loadAdminStudents()">Prev</button><button class="btn s g" ${pg>=pages?'disabled':''} onclick="S.adminStudentPage++;loadAdminStudents()">Next</button></div></div></section>`;
}
export function renderAdminStudents(){
  const depts=['All',...S.departments.map(d=>d.id)];
  const years=[{v:'All',t:'All years'},{v:'1',t:'Year 1'},{v:'2',t:'Year 2'},{v:'3',t:'Year 3'},{v:'4',t:'Year 4'}];
  const yrLabel=S.adminStudentYear==='All'?'All years':'Year '+S.adminStudentYear;
  if(S.adminStudents===null) loadAdminStudents();
  return hdr('Student <br>Directory',stat('users',`<span id="adm-students-stat">${Number(S.adminStudentsTotal||0).toLocaleString()}</span>`,'Students'),`<button class="btn g" onclick="openImportModal()">${ic('up')}Import CSV</button><button class="btn g" onclick="exportCsv('students')">${ic('dl')}Export</button><button class="btn" onclick="openAddStudentModal()">${ic('plus')}Add student</button>`)+
  `<div class="tb"><label class="srch">${ic('search')}<input id="adm-search" type="search" placeholder="Search name or ID…" value="${esc(S.search)}" oninput="onAdminStudentSearch(this.value)"></label>${dd('Dept',S.adminStudentDept,depts,'setAdmDept')}${dd('Year',yrLabel,years,'setAdmYear')}${phoneExportOpt()}</div>`+
  `<div id="adm-student-list">${renderAdminStudentList()}</div>`;
}
/* ==================== ADMIN USERS (FR-AUTH-05, FR-MEN-01, FR-DEP-01) ==================== */
export function onAdminUserSearch(v){
  clearTimeout(S._usrSearchT);
  S._usrSearchT=setTimeout(()=>{S.adminUsersSearch=v;S.adminUsersPage=1;loadAdminUsers();},300);
}
export function loadAdminUsers(){
  const q=(S.adminUsersSearch||'').trim(),page=S.adminUsersPage,page_size=10;
  const paint=()=>{const el=$('#adm-user-list');if(el)el.innerHTML=renderAdminUserList();const st=$('#adm-users-stat');if(st)st.textContent=Number(S.adminUsersTotal||0).toLocaleString();};
  api('/admin/users?'+new URLSearchParams({q,page:String(page),page_size:String(page_size)}).toString()).then(d=>{S.adminUsers=d.items||[];S.adminUsersTotal=d.total||0;S.adminUsersPage=d.page||page;paint();}).catch(e=>say(e.message||'Could not load users'));
}
export function renderAdminUserList(){
  const per=10,total=S.adminUsersTotal||0,pages=Math.max(1,Math.ceil(total/per)),pg=Math.min(S.adminUsersPage,pages),sl=S.adminUsers||[];
  return `<section class="card wrap"><table class="tt"><tr><th>ID</th><th>User</th><th>Role</th><th>Dept</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr>${sl.map(u=>`<tr class="h"><td data-label="ID">${esc(u.id)}</td><td data-label="User"><b>${esc(u.name)}</b><div class="mut sm">${esc(u.email)}</div></td><td data-label="Role">${dd('',u.role,['student','mentor','department_head','admin'],`((v)=>changeUserRole('${u.id}',v))`)}</td><td data-label="Dept">${esc(u.dept||'—')}</td><td data-label="Status">${u.is_active?stPill('Active'):'<span class="st"><i style="background:#F47F5E"></i>Inactive</span>'}${u.must_change_password?' <span class="tag">Must change password</span>':''}</td><td data-label="Actions" class="r"><div class="row"><button class="btn s g" onclick="openEditUserModal('${u.id}')">Edit</button>${u.is_active?`<button class="btn s g" onclick="setUserActive('${u.id}',false)">Deactivate</button>`:`<button class="btn s" onclick="setUserActive('${u.id}',true)">Activate</button>`}<button class="btn s g" onclick="resetUserPassword('${u.id}','${esc(u.name)}')">Reset password</button><button class="btn s d" onclick="confirmDeleteUser('${u.id}','${esc(u.name)}')">Delete</button></div></td></tr>`).join('')||'<tr><td data-label="Result" colspan="6"><div class="empty sm">No users match.</div></td></tr>'}</table><div class="row bt mt-12"><span class="mut sm">Page ${pg} of ${pages} · ${total} users</span><div class="row"><button class="btn s g" ${pg<=1?'disabled':''} onclick="S.adminUsersPage--;loadAdminUsers()">Prev</button><button class="btn s g" ${pg>=pages?'disabled':''} onclick="S.adminUsersPage++;loadAdminUsers()">Next</button></div></div></section>`;
}
export function renderAdminUsers(){
  if(S.adminUsers===null) loadAdminUsers();
  return hdr('User <br>Accounts',stat('users',`<span id="adm-users-stat">${Number(S.adminUsersTotal||0).toLocaleString()}</span>`,'Users'),`<button class="btn" onclick="openCreateUserModal()">${ic('plus')}Create user</button>`)+
  `<p class="mut sm">Login names are shown in the Email column. An admin account's login name may be a plain name rather than an email address — sign in with the login name shown here, not a guessed email address.</p>
  ${renderResetRequestsSection()}
  <div class="tb"><label class="srch">${ic('search')}<input type="search" placeholder="Search name, email, ID or role…" value="${esc(S.adminUsersSearch)}" oninput="onAdminUserSearch(this.value)"></label></div>`+
  `${renderBulkResetCard()}
  <div id="adm-user-list">${renderAdminUserList()}</div>`;
}
/* ==================== BULK PASSWORD RESET (FR-AUTH-05) ==================== */
/* Reset temporary passwords for many users at once (e.g. all 1,132
   students). The backend resets at most 100 per call — hashing is
   ~50ms per password — so this pages through with limit/offset and
   accumulates the results in memory only. Nothing is written to a
   server file or localStorage; the CSV is generated client-side from
   the accumulated rows, and the admin is warned to delete it after
   distributing the passwords. */
function bulkState(){
  return S._bulk||(S._bulk={role:'All',dept:'All',year:'All',preview:null,running:false,done:0,total:0,rows:[],error:null,finished:false,runDesc:''});
}
function bulkFilters(){
  const b=bulkState(),f={};
  if(b.role&&b.role!=='All')f.role=b.role;
  if(b.dept&&b.dept!=='All')f.dept=b.dept;
  if(b.year&&b.year!=='All')f.year=+b.year;
  return f;
}
function descFilters(f){
  return [(f.role||'all roles'),(f.dept?'dept '+f.dept:'all departments'),(f.year?('year '+f.year):'all years')].join(', ');
}
function renderBulkResetCard(){
  const b=bulkState(),p=b.preview,running=b.running;
  const skipped=p?((p.skipped?.admin||0)+(p.skipped?.inactive||0)):0;
  const pct=b.total?Math.round(100*b.done/b.total):0;
  return `<section class="card stack"><div class="ch"><h2>Bulk reset passwords</h2>${b.total?`<span class="pill">${b.done} of ${b.total}</span>`:''}</div>
    <p class="mut sm">Set each matching user's temporary password to their roll number (students) or full name (mentors and department heads) — shown once, for download. Admins are never reset, and inactive accounts are skipped. Everyone must change the temporary password on first sign-in.</p>
    <div class="tb">${dd('Role',b.role,['All','student','mentor','department_head'],'setBulkRole')}${dd('Dept',b.dept,['All',...S.departments.map(d=>d.id)],'setBulkDept')}${dd('Year',b.year==='All'?'All years':'Year '+b.year,[{v:'All',t:'All years'},{v:'1',t:'Year 1'},{v:'2',t:'Year 2'},{v:'3',t:'Year 3'},{v:'4',t:'Year 4'}],'setBulkYear')}</div>
    ${b.error?`<p class="err-text">${esc(b.error)}</p>${b.rows.length?`<p class="mut sm">Passwords already reset are still available to download below — download them before leaving this page.</p>`:''}`:''}
    ${p?`<div class="row bt"><span>Users matching these filters</span><b>${p.matched}</b></div>${skipped?`<div class="row bt"><span>Skipped (admins / inactive)</span><b>${skipped}</b></div>`:''}`:''}
    ${running?`<div class="progress"><i style="width:${pct}%"></i></div><p class="mut sm">Resetting… ${b.done} of ${b.total} done. Do not leave this page until it finishes.</p>`:''}
    ${b.finished?`<div class="row bt"><span>Temporary passwords ready</span><b>${b.rows.length}</b></div><p class="mut sm">For ${esc(b.runDesc||'the selected filters')}. Download the CSV, share each password only with its owner, then delete the file — these passwords will not be shown again.</p>`:''}
    <div class="row"><button class="btn g" ${running?'disabled':''} onclick="previewBulkReset()">Preview count</button>${p&&p.matched>0?`<button class="btn d" ${running?'disabled':''} onclick="confirmBulkReset()">Reset ${p.matched} password${p.matched===1?'':'s'}</button>`:''}${b.rows.length?`<button class="btn" onclick="downloadBulkResetCsv()">Download passwords (CSV)</button><button class="btn g" onclick="clearBulkReset()">Clear results</button>`:''}</div></section>`;
}
export function setBulkRole(v){const b=bulkState();b.role=v;b.preview=null;render();}
export function setBulkDept(v){const b=bulkState();b.dept=v;b.preview=null;render();}
export function setBulkYear(v){const b=bulkState();b.year=v;b.preview=null;render();}
export function previewBulkReset(){
  const b=bulkState();b.error=null;b.preview=null;render();
  api('/admin/users/bulk-reset-password',{method:'POST',body:JSON.stringify({dry_run:true,...bulkFilters()})}).then(d=>{bulkState().preview=d;render();}).catch(e=>{bulkState().error=e.message||'Could not preview';render();say(bulkState().error);});
}
export function confirmBulkReset(){
  const b=bulkState(),p=b.preview;
  if(!p||!p.matched) return;
  const skipped=(p.skipped?.admin||0)+(p.skipped?.inactive||0);
  modal('Reset '+p.matched+' passwords?','Each matching user gets their roll number (students) or full name (mentors and department heads) as a temporary password. '+(b.rows.length?'Passwords from the previous run that you have not downloaded will be discarded. ':''),`<div class="stack"><p class="mut sm">${p.matched} user(s) will be reset in batches of 100. ${skipped?skipped+' account(s) skipped (admins / inactive). ':''}The temporary passwords are shown once, for download — share each one only with its owner and delete the file after distributing.</p><div class="fa"><button class="btn g" onclick="closeAll()">Cancel</button><button class="btn d" onclick="closeAll();runBulkReset()">Reset ${p.matched} password${p.matched===1?'':'s'}</button></div></div>`);
}
export async function runBulkReset(){
  const b=bulkState(),p=b.preview;
  if(!p||b.running) return;
  const f=bulkFilters(),total=p.matched;
  b.running=true;b.error=null;b.finished=false;b.rows=[];b.done=0;b.total=total;b.runDesc=descFilters(f);render();
  let offset=0;
  try{
    while(offset<total){
      const d=await api('/admin/users/bulk-reset-password',{method:'POST',body:JSON.stringify({...f,limit:100,offset})});
      const rows=d.reset||[];
      if(!rows.length) break;
      b.rows.push(...rows);b.done+=rows.length;offset+=rows.length;render();
    }
    b.finished=true;
    say('Bulk reset complete — '+b.rows.length+' temporary password(s) ready to download');
  }catch(e){
    b.error=e.message||'Bulk reset failed';
    say(b.error);
  }finally{
    b.running=false;render();
  }
}
export function downloadBulkResetCsv(){
  const b=bulkState();
  if(!b.rows.length){say('Nothing to download yet');return;}
  const q=v=>{v=String(v??'');return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v;};
  const lines=[['id','name','email','role','department','temporary_password'].join(',')];
  for(const r of b.rows)lines.push([r.id,r.name,r.email,r.role,r.dept||'',r.temporary_password].map(q).join(','));
  const blob=new Blob([lines.join('\n')],{type:'text/csv'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download='bulk-passwords-'+new Date().toISOString().slice(0,10)+'.csv';
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  say('Downloaded '+b.rows.length+' temporary password(s) — delete the file after distributing');
}
export function clearBulkReset(){
  S._bulk={role:'All',dept:'All',year:'All',preview:null,running:false,done:0,total:0,rows:[],error:null,finished:false,runDesc:''};
  render();
}
export function openCreateUserModal(){
  modal('Create user','New login account. A temporary password is shown once — share it securely.',`<form class="stack" onsubmit="event.preventDefault();const err=$('#cu-err');const role=this.role.value;if(role==='student'&&!this.uid.value.trim()){err.textContent='Student accounts require an ID (registration number).';err.style.display='inline-block';return;}api('/admin/users',{method:'POST',body:JSON.stringify({name:this.name.value,email:this.email.value,role,dept:this.dept.value,id:this.uid.value.trim()||undefined})}).then(u=>{closeAll();loadAdminUsers();showTempPassword('Account created for '+u.name,u.temporary_password||u.temporaryPassword,'User ID: '+u.id);}).catch(e=>{err.textContent=e.message;err.style.display='inline-block'})">
    <span id="cu-err" class="pill" style="display:none"></span>
    <label class="lbl">Full name<input name="name" class="inp" required></label>
    <label class="lbl">Email<input name="email" type="email" class="inp" required></label>
    <div class="fl"><label class="lbl">Role<select name="role" class="inp"><option value="student">Student</option><option value="mentor">Mentor</option><option value="department_head">Department head</option><option value="admin">Admin</option></select></label>
    <label class="lbl">Department<select name="dept" class="inp">${S.departments.map(d=>`<option>${esc(d.id)}</option>`).join('')}</select></label></div>
    <label class="lbl">User ID <span class="mut sm">(required for students — registration number; auto-generated otherwise)</span><input name="uid" class="inp" placeholder="e.g. 1RV23CS014"></label>
    <div class="fa"><button class="btn" type="submit">Create user</button></div>
  </form>`);
}
export function openEditUserModal(id){
  const u=(S.adminUsers||[]).find(x=>x.id===id)||S.mentors.find(m=>m.id===id);
  if(!u){say('User not found');return;}
  modal('Edit user','Update name, email and department.',`<form class="stack" onsubmit="event.preventDefault();const p={name:this.name.value,email:this.email.value,dept:this.dept.value};api('/admin/users/${id}',{method:'PATCH',body:JSON.stringify(p)}).then(async()=>{await hydrateWorkspace();closeAll();loadAdminUsers();say('User updated');render()}).catch(e=>say(e.message))">
    <label class="lbl">Full name<input name="name" class="inp" value="${esc(u.name)}" required></label>
    <label class="lbl">Email<input name="email" type="email" class="inp" value="${esc(u.email||'')}" required></label>
    <label class="lbl">Department<select name="dept" class="inp">${S.departments.map(d=>`<option ${u.dept===d.id?'selected':''}>${esc(d.id)}</option>`).join('')}</select></label>
    <div class="fa"><button class="btn" type="submit">Save</button></div>
  </form>`);
}
export function setUserActive(id,active){
  api(`/admin/users/${id}/${active?'activate':'deactivate'}`,{method:'PATCH'}).then(()=>{const u=(S.adminUsers||[]).find(x=>x.id===id);if(u)u.is_active=active;say(active?'Account activated':'Account deactivated');render();}).catch(e=>say(e.message));
}
export function resetUserPassword(id,name){
  api(`/admin/users/${id}/reset-password`,{method:'POST'}).then(d=>{loadAdminUsers();showTempPassword('Password reset for '+name,d.temporaryPassword||d.temporary_password,'User ID: '+id);}).catch(e=>say(e.message));
}
export function changeUserRole(id,role){
  api(`/admin/users/${id}/role`,{method:'PATCH',body:JSON.stringify({role})}).then(()=>{const u=(S.adminUsers||[]).find(x=>x.id===id);if(u)u.role=role;say('Role updated to '+role);render();}).catch(e=>say(e.message));
}
export function confirmDeleteUser(id,name){
  modal('Delete user '+name,'This permanently deletes the account. This cannot be undone.',`<div class="stack"><span id="del-user-err" class="pill" style="display:none"></span><div class="fa"><button class="btn g" onclick="closeAll()">Cancel</button><button class="btn d" onclick="deleteUser('${id}')">Delete user</button></div></div>`);
}
export function deleteUser(id){
  api(`/admin/users/${id}`,{method:'DELETE'}).then(()=>{closeAll();S.adminUsers=(S.adminUsers||[]).filter(u=>u.id!==id);say('User deleted');render();}).catch(e=>{const el=$('#del-user-err');if(el){el.textContent=e.message;el.style.display='inline-block';}else say(e.message);});
}
export function openCreateDeptModal(){
  const open=()=>{
    const heads=(S.adminUsers||[]).filter(u=>u.role==='department_head');
    S._deptHeads=heads;
    modal('New department','Create a department and assign its head.',`<form class="stack" onsubmit="event.preventDefault();const err=$('#cd-err');const headName=this.head.value;if(headName&&!(S._deptHeads||[]).some(h=>h.name===headName)){err.textContent='Head must be a department_head user.';err.style.display='inline-block';return;}api('/departments',{method:'POST',body:JSON.stringify({id:this.did.value.trim(),name:this.name.value.trim(),head:headName||undefined})}).then(async()=>{await hydrateWorkspace();closeAll();say('Department created');render()}).catch(e=>{err.textContent=e.message;err.style.display='inline-block'})">
      <span id="cd-err" class="pill" style="display:none"></span>
      <label class="lbl">Department ID<input name="did" class="inp" required placeholder="e.g. CSE"></label>
      <label class="lbl">Department name<input name="name" class="inp" required placeholder="e.g. Computer Science & Engineering"></label>
      <label class="lbl">Head <span class="mut sm">(department_head users only)</span><select name="head" class="inp"><option value="">— No head yet —</option>${heads.map(h=>`<option value="${esc(h.name)}">${esc(h.name)} (${esc(h.id)})</option>`).join('')}</select></label>
      <div class="fa"><button class="btn" type="submit">Create department</button></div>
    </form>`);
  };
  if(!S.adminUsers) api('/admin/users?page=1&page_size=100').then(d=>{S.adminUsers=d.items||[];open();}).catch(e=>say(e.message));
  else open();
}
export function openAddStudentModal(editId){
  const s=editId?S.students.find(x=>x.id===editId):{id:'',name:'',email:'',phone:'',dept:(S.departments[0]?.id||'IT'),year:1,section:'A'};
  modal(editId?'Edit student':'Add student','Student profile & department assignment.',`<form class="stack" onsubmit="event.preventDefault();const p={id:this.id.value,name:this.name.value,email:this.email.value,phone:this.phone.value,dept:this.dept.value,year:+this.year.value,section:this.sec.value};('${editId||''}'?api('/students/${editId||''}',{method:'PATCH',body:JSON.stringify(p)}):api('/students',{method:'POST',body:JSON.stringify(p)})).then(async()=>{await hydrateWorkspace();closeAll();say('Student saved');render()}).catch(e=>say(e.message))">
    <div class="fl"><label class="lbl">USN / ID<input name="id" class="inp" value="${esc(s.id)}" ${editId?'readonly':''} required></label><label class="lbl">Full name<input name="name" class="inp" value="${esc(s.name)}" required></label><label class="lbl">Email<input name="email" type="email" class="inp" value="${esc(s.email)}" required></label><label class="lbl">Phone<input name="phone" class="inp" value="${esc(s.phone)}"></label><label class="lbl">Dept<select name="dept" class="inp">${S.departments.map(d=>`<option ${s.dept===d.id?'selected':''}>${esc(d.id)}</option>`).join('')}</select></label><label class="lbl">Year<input name="year" type="number" min="1" max="4" class="inp" value="${s.year}"></label></div>
    <label class="lbl">Section<input name="sec" class="inp" value="${esc(s.section)}"></label>
    <div class="fa"><button class="btn" type="submit">Save</button></div>
  </form>`);
}
export function openImportModal(){
  modal('Import Students (Step 1 of 3: Upload)','Upload Excel or CSV roster.',`<div class="stack"><div class="dropzone" data-drop="import"><input type="file" hidden accept=".csv,.xlsx,.xls">${ic('up')}<div class="mt-8 fw500">Drag & drop Excel/CSV file here, or click to browse</div><div class="mut sm mt-4">Supports .csv, .xlsx up to ${S.settings.maxUploadMb} MB</div></div><button class="btn" onclick="openImportStep2()">Validate sample CSV →</button></div>`);
}
export function openImportStep2(preview){
  window.motionStepDir?.('next'); // motion hook (#09: wizard step slides in from the right)
  const p=preview||S.importPreview;
  if(!p){
    modal('Import Students (Step 2 of 3: Row-level errors)','No preview yet.',`<div class="stack"><p class="mut">Upload a CSV first — Step 2 shows the real validation result returned by POST /students/import/preview.</p><div class="fa"><button class="btn" onclick="motionStepDir('back');openImportModal()">← Back to upload</button></div></div>`);
    return;
  }
  const rows=p.rows||[];
  modal('Import Students (Step 2 of 3: Row-level errors)','Review validation results before confirming.',`<div class="stack"><span class="pill">${p.valid_count} valid · ${p.error_count} row error(s)</span><div class="wrap"><table class="tt"><tr><th>Row</th><th>ID</th><th>Name</th><th>Result</th></tr>${rows.map(r=>`<tr><td data-label="Row">${r.row}</td><td data-label="ID">${esc(r.id)}</td><td data-label="Name">${esc(r.name)}</td><td data-label="Result">${r.error?stPill('Rejected'):stPill('Active')}${r.error?` <span class="mut sm">${esc(r.error)}</span>`:''}</td></tr>`).join('')}</table></div><div class="fa"><button class="btn g" onclick="motionStepDir('back');openImportModal()">← Back</button><button class="btn" onclick="api('/students/import/confirm/${p.batch_id}',{method:'POST'}).then(async d=>{S.importPreview=null;await hydrateWorkspace();closeAll();say('Imported '+d.imported+' student(s)');render()}).catch(e=>say(e.message))">Confirm ${p.valid_count} valid rows →</button></div></div>`);
}
export function setDeptHead(did,name){api(`/departments/${did}/head`,{method:'PATCH',body:JSON.stringify({head:name})}).then(()=>{S.departments.find(x=>x.id===did).head=name;say('Head updated');render()}).catch(e=>say(e.message));}
export function renderAdminMentorsDepts(){
  const heads=[...new Set(S.departments.map(d=>d.head).filter(Boolean))];
  return hdr('Mentors & <br>Departments',stat('shield',S.mentors.length,'Mentors')+stat('folder',S.departments.length,'Departments'),`<button class="btn g" onclick="exportCsv('mentors')">${ic('dl')}Export mentors</button><button class="btn" onclick="openCreateDeptModal()">${ic('plus')}New department</button>`)+`
  <div class="grid2">
    <section class="card stack"><div class="ch"><h2>Mentors & workload</h2></div><div class="wrap"><table class="tt"><tr><th>Mentor</th><th>Dept</th><th>Workload</th><th>Tickets</th><th><span class="sr-only">Actions</span></th></tr>${S.mentors.map(m=>`<tr><td data-label="Mentor"><b>${esc(m.name)}</b></td><td data-label="Dept">${esc(m.dept)}</td><td data-label="Workload">${m.assignedTeams}/${m.maxTeams}</td><td data-label="Tickets">${m.openTickets}</td><td data-label="Actions" class="r"><button class="btn s g" onclick="openEditUserModal('${m.id}')">Edit</button></td></tr>`).join('')}</table></div></section>
    <section class="card stack"><div class="ch"><h2>Departments & head assignment</h2></div>${S.departments.map(d=>`<div class="row bt row-sep"><div><b>${esc(d.id)} · ${esc(d.name)}</b><div class="mut sm">${d.teams} teams</div></div>${dd('Head',d.head,heads,`((v)=>setDeptHead('${d.id}',v))`)}</div>`).join('')}</section>
  </div>`;
}
export function renderAdminTeams(){
  return hdr('Teams <br>Management',stat('folder',S.teams.length,'Teams'),`<button class="btn" onclick="openCreateTeamModal()">${ic('plus')}Create team</button>`)+
  `<section class="card wrap"><table class="tt"><tr><th>Team</th><th>Dept</th><th>Mentor</th><th>Milestone</th><th>Progress</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr>${S.teams.map(t=>`<tr class="h"><td data-label="Team"><b>${esc(t.id)} · ${esc(t.name)}</b></td><td data-label="Dept">${esc(t.dept)}</td><td data-label="Mentor">${esc(myMentor(t)?myMentor(t).name:'—')}</td><td data-label="Milestone">${esc(t.milestone)}</td><td data-label="Progress">${t.progress}%</td><td data-label="Status">${stPill(t.status)} ${atRiskPill(t)}${atRiskReasonsHtml(t)}</td><td data-label="Actions" class="r"><button class="btn s g" onclick="openEditTeamModal('${t.id}')">Edit</button></td></tr>`).join('')}</table></section>`;
}
export function openEditTeamModal(tid){
  const t=S.teams.find(x=>x.id===tid);
  if(!t){say('Team not found');return;}
  const members=S.students.filter(s=>s.teamId===tid);
  const free=S.students.filter(s=>!s.teamId);
  modal('Edit team '+tid,'Change members, leader, mentor, problem statement and approved links.',`<form class="stack" onsubmit="event.preventDefault();saveTeamEdit('${tid}',this)">
    <span id="tm-edit-err" class="pill" style="display:none"></span>
    <div><span class="lbl">Members — uncheck to remove</span><div class="grid2 mt-6">${members.map(m=>`<label class="row sm"><input type="checkbox" name="keep" value="${m.id}" checked> ${esc(m.name)} (${esc(m.id)})${m.roleInTeam==='Leader'?' ★ Leader':''}</label>`).join('')||'<div class="mut sm">No members yet.</div>'}</div></div>
    <div><span class="lbl">Add members (unassigned students)</span><div class="grid2 mt-6">${free.map(s=>`<label class="row sm"><input type="checkbox" name="add" value="${s.id}"> ${esc(s.name)} (${esc(s.id)})</label>`).join('')||'<div class="mut sm">No unassigned students.</div>'}</div></div>
    <div class="fl"><label class="lbl">Leader<select name="leader" class="inp">${members.map(m=>`<option value="${m.id}" ${m.roleInTeam==='Leader'?'selected':''}>${esc(m.name)}</option>`).join('')}</select></label>
    <label class="lbl">Mentor<select name="mentor" class="inp">${S.mentors.map(m=>`<option value="${m.id}" ${t.mentorId===m.id?'selected':''}>${esc(m.name)}</option>`).join('')}</select></label>
    <label class="lbl">Problem statement<select name="ps" class="inp">${S.problems.map(p=>`<option value="${p.id}" ${t.problemId===p.id?'selected':''}>${esc(p.title)}</option>`).join('')}</select></label></div>
    <label class="lbl">Approved WhatsApp group link<input name="whatsapp" class="inp" value="${esc(t.whatsapp||'')}" placeholder="https://chat.whatsapp.com/…"></label>
    <p class="mut sm">Only a link approved by the mentor or an admin. Never paste a generated or guessed link.</p>
    <label class="lbl">GitHub repository URL<input name="github" class="inp" value="${esc(t.github||'')}" placeholder="https://github.com/…"></label>
    <label class="row"><input type="checkbox" name="oversize"> Allow over-size team (authorized exception — recorded in the audit log)</label>
    <div class="fa"><button class="btn" type="submit">Save changes</button></div>
  </form>`);
}
export function saveTeamEdit(tid,form){
  const err=$('#tm-edit-err');
  const fail=m=>{err.textContent=m;err.style.display='inline-block';};
  const kept=[...form.querySelectorAll('input[name=keep]:checked')].map(x=>x.value);
  const members=S.students.filter(s=>s.teamId===tid);
  const removed=members.filter(m=>!kept.includes(m.id)).map(m=>m.id);
  const added=[...form.querySelectorAll('input[name=add]:checked')].map(x=>x.value);
  const leader=form.leader.value;
  if(kept.length+added.length===0){fail('A team needs at least one student.');return;}
  if(leader&&!kept.includes(leader)){fail('The leader must be a member of the team.');return;}
  const over=form.oversize.checked;
  if(!over&&kept.length+added.length>4){fail('A team can have at most 4 students. Tick “Allow over-size team” only for an authorized exception.');return;}
  const wa=form.whatsapp.value.trim(),gh=form.github.value.trim();
  const isHttpsUrl=v=>{if(!v)return true;try{return new URL(v).protocol==='https:';}catch(_){return false;}};
  if(!isHttpsUrl(wa)){fail('WhatsApp link must be a valid https:// URL.');return;}
  if(!isHttpsUrl(gh)){fail('GitHub URL must be a valid https:// URL.');return;}
  if(wa&&!/chat\.whatsapp\.com\//.test(wa)){fail('WhatsApp link must be a chat.whatsapp.com group link.');return;}
  if(gh&&!/github\.com\//.test(gh)){fail('GitHub URL must be a github.com repository link.');return;}
  const p={addStudentIds:added,removeStudentIds:removed,leaderId:leader||undefined,mentorId:form.mentor.value,problemId:form.ps.value,whatsapp:wa,github:gh,allowOverSize:over};
  api(`/teams/${tid}`,{method:'PATCH',body:JSON.stringify(p)}).then(async()=>{await hydrateWorkspace();closeAll();say('Team '+tid+' updated');render();}).catch(e=>fail(e.message));
}
export function openCreateTeamModal(){
  const free=S.students.filter(s=>!s.teamId);
  const m=modal('Create team','Up to 4 students; duplicate team membership is blocked.',`<form class="stack" onsubmit="event.preventDefault();const sel=[...this.querySelectorAll('input[name=st]:checked')].map(x=>x.value);const err=$('#tm-err');if(!sel.length||sel.length>4){err.textContent='Select 1 to 4 students.';err.style.display='inline-block';return;}api('/teams',{method:'POST',body:JSON.stringify({name:this.name.value,dept:this.dept.value,mentorId:this.mnt.value,problemId:this.ps.value,student_ids:sel})}).then(async tm=>{await hydrateWorkspace();closeAll();say('Team '+tm.id+' created');render()}).catch(e=>{err.textContent=e.message;err.style.display='inline-block'})">
    <span id="tm-err" class="pill" style="display:none"></span>
    <div class="fl"><label class="lbl">Team name<input name="name" class="inp" required></label><label class="lbl">Department<select name="dept" class="inp">${S.departments.map(d=>`<option>${esc(d.id)}</option>`).join('')}</select></label><label class="lbl">Mentor<select name="mnt" class="inp">${S.mentors.map(m=>`<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select></label><label class="lbl">Problem<select name="ps" class="inp">${S.problems.map(p=>`<option value="${p.id}">${esc(p.title)}</option>`).join('')}</select></label></div>
    <div>
      <div class="row bt"><span class="lbl">Select up to 4 unassigned students (first = Leader)</span><span class="mut sm">${free.length} available</span></div>
      ${free.length?`<input id="tm-stu-search" type="search" class="inp mt-6" placeholder="Filter by name, ID, or dept…" autocomplete="off"><div id="tm-stu-list" class="grid2 mt-8 stu-pick-list"></div>`:'<div class="empty empty-sm mt-6">All students are currently assigned to teams.</div>'}
    </div>
    <div class="fa"><button class="btn" type="submit" ${free.length?'':'disabled'}>Create team</button></div>
  </form>`);
  const listEl=m?.querySelector('#tm-stu-list'),qEl=m?.querySelector('#tm-stu-search');
  if(!listEl) return;
  const selected=new Set();
  const draw=()=>{
    const q=(qEl?.value||'').trim().toLowerCase();
    const matches=(q?free.filter(s=>(s.name+' '+s.id+' '+s.dept).toLowerCase().includes(q)):free).slice(0,40);
    listEl.innerHTML=matches.length?matches.map(s=>`<label class="row sm"><input type="checkbox" name="st" value="${esc(s.id)}" ${selected.has(s.id)?'checked':''}> <span>${esc(s.name)} <span class="mut">(${esc(s.id)} · ${esc(s.dept)})</span></span></label>`).join(''):'<div class="mut sm">No matching unassigned students.</div>';
  };
  listEl.addEventListener('change',e=>{if(e.target.name==='st'){if(e.target.checked)selected.add(e.target.value);else selected.delete(e.target.value);}});
  qEl?.addEventListener('input',draw);
  draw();
}
export function renderAdminProblems(){
  const sorted=[...S.problems].sort((a,b)=>{const na=parseInt(String(a.id).replace(/\D/g,''),10)||999999,nb=parseInt(String(b.id).replace(/\D/g,''),10)||999999;return na!==nb?na-nb:String(a.id).localeCompare(String(b.id));});
  return hdr('Problem <br>Statements',stat('doc',sorted.length,'Statements'),`<button class="btn" onclick="openProblemModal()">${ic('plus')}New problem</button>`)+
  `<div class="grid2">${sorted.map(p=>`<article class="card stack"><div class="row bt"><b>${esc(p.id)} · ${esc(p.title)}</b><button class="btn s g" onclick="openProblemModal('${p.id}')">Edit</button></div><p class="mut sm">${esc(p.problem)}</p><div class="sm">Target: ${esc(p.target)}</div></article>`).join('')||'<div class="card empty"><b>No problem statements yet</b><p class="mut sm">Create a problem statement for student teams.</p></div>'}</div>`;
}
export function openProblemModal(pid){
  const p=pid?S.problems.find(x=>x.id===pid):{id:'PS-0'+(S.problems.length+1),title:'',context:'',problem:'',target:'',solution:'',outcome:'',features:''};
  modal(pid?'Edit problem statement':'New problem statement','Define project scope for teams.',`<form class="stack" onsubmit="event.preventDefault();const obj={title:this.t.value,context:this.c.value,problem:this.p.value,target:this.tg.value,solution:this.s.value,outcome:this.o.value,features:this.f.value};('${pid||''}'?api('/problems/${pid||''}',{method:'PATCH',body:JSON.stringify(obj)}):api('/problems',{method:'POST',body:JSON.stringify(obj)})).then(async()=>{await hydrateWorkspace();closeAll();say('Saved');render()}).catch(e=>say(e.message))">
    <label class="lbl">Title<input name="t" class="inp" value="${esc(p.title)}" required></label>
    <label class="lbl">Context<textarea name="c" class="inp">${esc(p.context)}</textarea></label>
    <label class="lbl">Problem<textarea name="p" class="inp" required>${esc(p.problem)}</textarea></label>
    <label class="lbl">Target users<input name="tg" class="inp" value="${esc(p.target)}"></label>
    <label class="lbl">Proposed solution<textarea name="s" class="inp">${esc(p.solution)}</textarea></label>
    <label class="lbl">Expected outcome<input name="o" class="inp" value="${esc(p.outcome)}"></label>
    <label class="lbl">Features<input name="f" class="inp" value="${esc(p.features)}"></label>
    <div class="fa"><button class="btn" type="submit">Save</button></div>
  </form>`);
}
export function renderAdminMonitoring(){
  const w=S.milestones.reduce((a,b)=>a+b.weight,0);
  const selTeam=S.teams.find(t=>t.id===S.monitorTeamId)||S.teams.find(isAtRisk)||S.teams[0];
  return hdr('Progress <br>Monitoring',stat('bolt',S.teams.filter(isAtRisk).length,'At-risk teams','<span class="pill">Flagged</span>')+stat('pie',w+'%','Milestone weight sum'))+`
  <div class="stack">
    <section class="card stack"><div class="ch"><h2>Milestone weight settings</h2><span class="pill ${w===100?'g':''}">Total: ${w}%</span></div>
      <div class="grid2">${S.milestones.map((m,i)=>`<label class="lbl">${esc(m.name)}<input type="number" class="inp" value="${m.weight}" onchange="S.milestones[${i}].weight=+this.value;render()"></label>`).join('')}</div>
      <div><button class="btn s" onclick="api('/milestones',{method:'PUT',body:JSON.stringify({milestones:S.milestones})}).then(()=>say('Weights saved')).catch(e=>say(e.message))">Save weights</button></div>
    </section>
    <section class="card stack"><div class="ch"><h2>Milestone reviews</h2><span class="mut sm">Team progress is weighted by approved milestones</span></div>
      <label class="lbl">Team<select class="inp" onchange="S.monitorTeamId=this.value;render()">${S.teams.map(t=>`<option value="${t.id}" ${selTeam&&t.id===selTeam.id?'selected':''}>${esc(t.id)} · ${esc(t.name)}</option>`).join('')}</select></label>
      ${selTeam?`<div class="row bt"><b>${esc(selTeam.id)} · ${esc(selTeam.name)}</b><span class="mut sm">${selTeam.progress}% complete — weighted by approved milestones</span></div>${milestoneReviewBlock(selTeam,'adm')}`:'<div class="empty sm">No teams yet.</div>'}
    </section>
    <section class="card stack"><div class="ch"><h2>Overdue & At-Risk Flags</h2></div>
      ${S.teams.filter(isAtRisk).map(t=>`<div class="row bt row-sep"><div><b>${esc(t.id)} · ${esc(t.name)}</b>${atRiskReasonsHtml(t)||`<div class="mut sm">${esc(t.milestone)} · ${t.progress}%</div>`}</div>${stPill('At risk')}</div>`).join('')}
      ${S.tasks.filter(t=>t.status==='Overdue').map(t=>`<div class="row bt row-sep"><div><b>${esc(t.id)} · ${esc(t.title)}</b><div class="mut sm">Team ${esc(t.teamId)} · Due ${esc(t.due)}</div></div>${stPill('Overdue')}</div>`).join('')}
    </section>
    ${renderSlaSection()}
    ${renderWorkloadSection()}
    ${renderRemindersSection()}
  </div>`;
}
export function setTckAssignee(tid,name){api(`/tickets/${tid}/reassign`,{method:'POST',body:JSON.stringify({assignedTo:name})}).then(u=>{Object.assign(S.tickets.find(x=>x.id===tid),u);say('Reassigned');render()}).catch(e=>say(e.message));}
export function renderAdminTickets(){
  const assignees=[...new Set([...S.mentors.map(m=>m.name),...S.departments.map(d=>d.head).filter(Boolean)])];
  return hdr('Ticket <br>Administration',stat('inbox',S.tickets.length,'All tickets'),`<button class="btn" onclick="exportCsv('tickets')">${ic('dl')}Export tickets</button>`)+`
  <div class="grid2">${S.tickets.map(t=>`<article class="card stack"><div class="row bt"><b>${esc(t.id)} · ${esc(t.title)}</b>${stPill(t.status)}</div><div class="mut sm">Team ${esc(t.teamId)} · Assigned: ${esc(t.assignedTo)}</div><div class="row">${dd('Assignee',t.assignedTo,assignees,`((v)=>setTckAssignee('${t.id}',v))`)}<button class="btn s d" onclick="api('/tickets/${t.id}/escalate',{method:'POST'}).then(u=>{Object.assign(S.tickets.find(x=>x.id==='${t.id}'),u);say('Escalated');render()}).catch(e=>say(e.message))">Escalate</button></div></article>`).join('')||'<div class="card empty"><b>No support tickets yet</b><p class="mut sm">Tickets raised by student teams will appear here.</p></div>'}</div>`;
}
export function openNewAnnouncementModal(){
  modal('New announcement','Target by role or department.',`<form class="stack" onsubmit="event.preventDefault();api('/announcements',{method:'POST',body:JSON.stringify({title:this.t.value,body:this.b.value,audience:this.a.value})}).then(a=>{S.announcements.unshift(a);closeAll();say('Published');render()}).catch(e=>say(e.message))"><label class="lbl">Title<input name="t" class="inp" required></label><label class="lbl">Audience<select name="a" class="inp"><option>All</option><option>Role: Student</option><option>Role: Mentor</option>${S.departments.map(d=>`<option>Department: ${esc(d.id)}</option>`).join('')}</select></label><label class="lbl">Message<textarea name="b" class="inp" required></textarea></label><div class="fa"><button class="btn" type="submit">Publish</button></div></form>`);
}
export function loadUploads(){
  if(S._uploadsLoading||S.uploadsLoaded) return;
  S.uploadsNote='';
  S._uploadsLoading=true;
  api('/uploads').then(d=>{S._uploadsLoading=false;S.uploadsLoaded=true;if(d&&Array.isArray(d.items)){S.uploads=d.items;S.uploadsNote='';}if(S.route==='uploads')render();}).catch(e=>{S._uploadsLoading=false;S.uploadsLoaded=true;S.uploadsNote=e.message||'Could not load uploaded files.';say(S.uploadsNote);if(S.route==='uploads')render();});
}
export function renderUploads(){
  loadUploads();
  const list=S.uploads||[];
  return hdr('File <br>Uploads',stat('folder',list.length,'Files in this session'))+`
  <div class="stack">
    <section class="card stack"><div class="ch"><h2>Upload a file</h2><span class="mut sm">Allowed: ${esc(S.settings.allowedTypes)} · max ${S.settings.maxUploadMb} MB</span></div>
      <div class="dropzone" data-drop="upload"><input type="file" hidden>${ic('up')}<div class="sm mt-6 fw500">Drag &amp; drop a file here, or click to browse</div></div>
      <p class="mut sm">Uploads go to POST /uploads. Admins and the uploader can delete a file from the list below.</p>
    </section>
    <section class="card stack"><div class="ch"><h2>Uploaded files</h2></div>
      ${S.uploadsNote?`<p class="mut sm">${esc(S.uploadsNote)}</p><button class="btn s g" onclick="S.uploadsLoaded=false;S.uploadsNote='';render()">Retry</button>`:''}
      ${list.length?list.map(u=>`<div class="row bt row-sep"><div><b>${esc(u.filename||'Untitled')}</b><div class="mut sm">${u.size_bytes?Math.round(u.size_bytes/1024)+' KB · ':''}Uploaded by ${esc(u.uploaded_by||'—')}</div></div><div class="row"><a class="btn s g" href="${esc(u.url||('/api/v1/uploads/'+u.id))}" target="_blank" rel="noopener">Download</a><button class="btn s d" onclick="deleteUploadWithUndo('${u.id}')">Delete</button></div></div>`).join(''):'<div class="empty sm">No uploaded files yet.</div>'}
    </section>
  </div>`;
}
export function renderAdminContent(){
  // This page renders the workspace loaded when you signed in, so after
  // a server-side clean-up (or a redeploy) it can still show rows that
  // are already gone. Only warn when demo ids are actually present, and
  // offer a reload straight from the server.
  const demoHere=(S.announcements||[]).some(a=>a.id==='ANN-01'||a.id==='ANN-02')||(S.resources||[]).some(r=>['RES-01','RES-02','RES-03','RES-04'].includes(r.id));
  return hdr('Resources & <br>Announcements',stat('bell',S.announcements.length,'Announcements'),`<button class="btn" onclick="openNewAnnouncementModal()">${ic('plus')}New announcement</button>`)+
  `<div class="stack">
  ${demoHere?`<section class="card stack"><div class="ch"><h2>Seeing old demo rows?</h2></div>
    <p class="mut sm">This page shows the data loaded when you signed in. If old demo rows are still listed, reload it from the server — or run “Clean up demo data” from the Overview page, which deletes only the known demo rows and never touches real college data.</p>
    <div class="row"><button class="btn s g" onclick="reloadWorkspace()">Reload data from server</button><button class="btn s g" onclick="go('overview')">Go to Overview → Clean up demo data</button></div></section>`:''}
  <section class="card stack"><div class="ch"><h2>Announcements</h2></div>${S.announcements.length?S.announcements.map(a=>`<div class="act">${av('AN')}<div><b>${esc(a.title)}</b> <span class="tag">${esc(a.audience)}</span><span class="mut sm">${esc(a.body)}</span></div></div>`).join(''):'<div class="empty empty-sm">No announcements yet. Click "+ New announcement" to publish one.</div>'}</section><section class="card stack"><div class="ch"><h2>Uploads</h2><button class="btn s g" onclick="go('uploads')">Open uploads</button></div><p class="mut sm">File uploads with download links. Open the Uploads page to list, download, and delete files.</p></section>${renderResources(true)}</div>`;
}
export function renderAdminSubmissions(){
  return hdr('Submission <br>Tracking',stat('up',S.teams.length,'Teams'),`<button class="btn" onclick="exportCsv('submissions')">${ic('dl')}Export submissions</button>`)+`<section class="card wrap"><table class="tt"><tr><th>Team</th><th>GitHub</th><th>APK</th><th>AAB</th><th>Docs</th><th>Status</th></tr>${S.teams.map(t=>`<tr><td data-label="Team"><b>${esc(t.id)} · ${esc(t.name)}</b></td><td data-label="GitHub">${t.submission.source?'Yes':'No'}</td><td data-label="APK">${t.submission.apk?'Yes':'No'}</td><td data-label="AAB">${t.submission.aab?'Yes':'No'}</td><td data-label="Docs">${t.submission.docs?'Yes':'No'}</td><td data-label="Status">${stPill(t.submission.status)}</td></tr>`).join('')}</table></section>`;
}
export function renderReportsAndAudit(dept=null){
  return hdr(`${dept?dept+' ':''}Reports <br>& Audit Log`,stat('bars',S.auditLogs.length,'Audit entries'),`<button class="btn g" onclick="exportCsv('teams')">${ic('dl')}Teams CSV</button><button class="btn" onclick="exportCsv('students')">${ic('dl')}Students CSV</button>`)+
  `<div class="tb">${phoneExportOpt()}<button class="btn s g" onclick="exportCsv('mentors')">${ic('dl')}Mentors CSV</button><button class="btn s g" onclick="exportCsv('tickets')">${ic('dl')}Tickets CSV</button><button class="btn s g" onclick="exportCsv('submissions')">${ic('dl')}Submissions CSV</button></div>`+
  `<section class="card wrap"><table class="tt"><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Entity</th><th>Summary</th></tr>${S.auditLogs.map(l=>`<tr><td data-label="Timestamp">${esc(fmtDate(l.at))}</td><td data-label="Actor"><b>${esc(l.actor)}</b></td><td data-label="Action"><span class="tag">${esc(l.action)}</span></td><td data-label="Entity">${esc(l.entity)}</td><td data-label="Summary" class="mut sm">${esc(l.summary)}</td></tr>`).join('')}</table></section>`;
}
export function renderAdminSettings(){
  return hdr('Portal <br>Settings',stat('gear','4 roles','Student, Mentor, HOD, Admin'))+`
  <section class="card narrow"><form class="stack" onsubmit="event.preventDefault();const p={allowedTypes:this.ft.value,maxUploadMb:+this.mb.value,teamSize:+this.ts.value};api('/settings',{method:'PUT',body:JSON.stringify(p)}).then(s=>{S.settings=s;say('Settings saved')}).catch(e=>say(e.message))">
    <label class="lbl">Allowed file types<input name="ft" class="inp" value="${esc(S.settings.allowedTypes)}"></label>
    <div class="fl"><label class="lbl">Max upload (MB)<input name="mb" type="number" class="inp" value="${S.settings.maxUploadMb}"></label><label class="lbl">Team size<input name="ts" type="number" class="inp" value="${S.settings.teamSize}"></label></div>
    <div class="fa"><button class="btn" type="submit">Save settings</button></div>
  </form></section>
  <section class="card narrow stack"><div class="ch"><h2>Backup &amp; restore</h2></div>
    <p class="mut sm">Download a full JSON backup of the portal data, or restore from a backup file. Restoring replaces the current portal data — use with care.</p>
    <div class="row"><button class="btn" onclick="downloadBackup()">Download backup</button></div>
    <label class="lbl">Restore from backup file<input class="inp" type="file" accept=".json,application/json" onchange="onRestoreFilePicked(this)"></label>
    ${S._restoreFileName?`<div class="row bt"><span>${esc(S._restoreFileName)}</span><button class="btn d" onclick="confirmRestore()">Restore this backup</button></div>`:''}
    ${S._restoreResult?restoreSummaryHtml(S._restoreResult):''}
    ${S._restoreError?`<p class="err-text">${esc(S._restoreError)}</p>`:''}
  </section>`;
}
export function restoreSummaryHtml(d){
  if(!d||typeof d!=='object') return '<p class="mut sm">Restore complete.</p>';
  const nums=Object.entries(d).filter(([,v])=>typeof v==='number');
  if(!nums.length) return '<p class="mut sm">Restore complete.</p>';
  return nums.map(([k,v])=>`<div class="row bt"><span>${esc(k)}</span><b>${v}</b></div>`).join('');
}
export async function downloadBackup(){
  try{const n=await downloadFile('/admin/backup','mdcp-backup.json');say('Downloaded '+n);}
  catch(e){say(e.message||'Backup download failed');}
}
export function onRestoreFilePicked(input){
  const f=input.files?.[0];
  if(!f) return;
  const rd=new FileReader();
  rd.onload=()=>{
    try{S._restoreSnapshot=JSON.parse(rd.result);S._restoreFileName=f.name;S._restoreError=null;S._restoreResult=null;render();}
    catch(_){S._restoreError='That file is not valid backup JSON.';S._restoreSnapshot=null;S._restoreFileName=null;render();}
  };
  rd.readAsText(f);
}
export function confirmRestore(){
  if(!S._restoreSnapshot){say('Choose a backup file first');return;}
  modal('Restore backup','This replaces the current portal data with the contents of '+S._restoreFileName+'. This cannot be undone.',`<div class="fa"><button class="btn g" onclick="closeAll()">Cancel</button><button class="btn d" onclick="closeAll();runRestore()">Restore backup</button></div>`);
}
export function runRestore(){
  if(!S._restoreSnapshot) return;
  api('/admin/restore',{method:'POST',body:JSON.stringify({snapshot:S._restoreSnapshot,confirm:true})}).then(async d=>{
    S._restoreResult=d;S._restoreError=null;
    await hydrateWorkspace();render();say('Backup restored');
  }).catch(e=>{S._restoreError=e.message;render();});
}

/* ==================== DEPARTMENT HEAD (SECTION 7) ==================== */
export function reassignEscalatedTicket(tid){
  const dept=S.user.dept||S.departments[0]?.id;
  const to=(S.mentors.find(m=>m.dept===dept)||S.mentors[0])?.name;
  if(!to){say('No mentor available to reassign to');return;}
  api(`/tickets/${tid}/reassign`,{method:'POST',body:JSON.stringify({assignedTo:to})}).then(u=>{Object.assign(S.tickets.find(x=>x.id===tid),u);say('Reassigned to '+to);render();}).catch(e=>say(e.message));
}
export function renderDeptHeadOverview(){
  const dept=S.user.dept||S.departments[0]?.id||'IT',teams=S.teams.filter(t=>t.dept===dept),mentors=S.mentors.filter(m=>m.dept===dept),escT=S.tickets.filter(t=>t.status==='Escalated');
  return hdr(`${esc(dept)} <br>Department`,stat('folder',teams.length,`${dept} Teams`)+stat('users',mentors.length,`${dept} Mentors`)+stat('bolt',escT.length,'Escalated tickets','<span class="pill">Action</span>'),`<button class="btn" onclick="exportCsv('teams')">${ic('dl')}Export ${esc(dept)} CSV</button>`)+`
  <div class="grid2">
    <section class="card wrap"><div class="ch"><h2>${esc(dept)} Teams & Progress</h2></div><table class="tt"><tr><th>Team</th><th>Mentor</th><th>Milestone</th><th>Progress</th><th>Status</th></tr>${teams.map(t=>`<tr><td data-label="Team"><b>${esc(t.id)} · ${esc(t.name)}</b></td><td data-label="Mentor">${esc(myMentor(t)?myMentor(t).name:'—')}</td><td data-label="Milestone">${esc(t.milestone)}</td><td data-label="Progress">${t.progress}%</td><td data-label="Status">${stPill(t.status)} ${atRiskPill(t)}${atRiskReasonsHtml(t)}</td></tr>`).join('')}</table></section>
    <section class="card stack"><div class="ch"><h2>Escalated Tickets</h2></div>${escT.map(t=>`<div class="row bt row-sep"><div><b>${esc(t.id)} · ${esc(t.title)}</b><div class="mut sm">${esc(t.desc)}</div></div><div class="row"><button class="btn s g" onclick="reassignEscalatedTicket('${t.id}')">Reassign</button><button class="btn s" onclick="api('/tickets/${t.id}/resolve',{method:'POST'}).then(u=>{Object.assign(S.tickets.find(x=>x.id==='${t.id}'),u);say('Resolved');render()}).catch(e=>say(e.message))">Resolve</button></div></div>`).join('')||'<div class="empty sm">No escalated tickets.</div>'}</section>
  </div>
  <section class="card stack"><div class="ch"><h2>${esc(dept)} Submission Reviews</h2></div>
    <div class="grid2">${teams.map(submissionReviewCard).join('')||'<div class="empty sm">No teams in this department yet.</div>'}</div>
  </section>`;
}

/* ==================== SHELL & NAVIGATION ==================== */
export function navItemsForRole(role){
  if(role==='student') return [['home','Home','home'],['tasks','Tasks','task'],['tickets','Tickets','bolt'],['resources','Resources','folder'],['more','More','dots']];
  if(role==='mentor') return [['dashboard','Dashboard','bars'],['mentor_teams','My Teams','users'],['mentor_tickets','Tickets','bolt'],['resources','Resources','folder'],['mentor_submissions','Submissions','up'],['uploads','Uploads','up']];
  if(role==='department_head') return [['dept_overview','Overview','bars'],['dept_teams','Teams','users'],['dept_reports','Reports','dl']];
  return [['overview','Overview','bars'],['adm_students','Students','users'],['adm_users','Users','user'],['adm_mentors','Mentors','shield'],['adm_teams','Teams','folder'],['adm_problems','Problems','doc'],['adm_monitoring','Monitoring','trend'],['adm_tickets','Tickets','bolt'],['adm_content','Content','bell'],['uploads','Uploads','up'],['adm_submissions','Submissions','up'],['adm_reports','Reports','dl'],['adm_settings','Settings','gear']];
}
/* Client-side route guard (FR-AUTH-03): admin-only views redirect
   non-admin users to their own home route. The backend still enforces
   every endpoint server-side; this only keeps the shell honest. */
const ADMIN_ROUTES=['overview','adm_users','adm_students','adm_mentors','adm_teams','adm_problems','adm_monitoring','adm_tickets','adm_content','adm_submissions','adm_reports','adm_settings'];
const HOME_ROUTE={student:'home',mentor:'dashboard',department_head:'dept_overview',admin:'overview'};
export function go(r){
  if(S.user&&ADMIN_ROUTES.includes(r)&&S.user.role!=='admin'){
    say('You do not have access to that page');
    S.route=HOME_ROUTE[S.user.role]||'home';S.subView=null;closeAll();render();scrollTo(0,0);return;
  }
  S.route=r;S.subView=null;closeAll();render();scrollTo(0,0);
}
export function renderRoute(){
  const r=S.route;
  if(S.user&&ADMIN_ROUTES.includes(r)&&S.user.role!=='admin'){S.route=HOME_ROUTE[S.user.role]||'home';return renderRoute();}
  if(r==='home') return renderStudentHome();
  if(r==='team') return renderStudentTeam();
  if(r==='brief') return renderStudentBrief();
  if(r==='profile') return renderStudentProfile();
  if(r==='tasks') return renderStudentTasks();
  if(r==='tickets') return renderStudentTickets();
  if(r==='resources') return renderResources(S.user.role==='mentor'||S.user.role==='department_head');
  if(r==='submissions') return renderStudentSubmissions();
  if(r==='notifications') return renderNotifications();
  if(r==='more') return renderStudentMore();
  if(r==='dashboard') return renderMentorDashboard();
  if(r==='mentor_teams') return renderMentorTeams();
  if(r==='mentor_tickets') return renderMentorTickets();
  if(r==='mentor_submissions') return renderMentorSubmissions();
  if(r==='overview') return renderAdminOverview();
  if(r==='uploads') return renderUploads();
  if(r==='adm_students') return renderAdminStudents();
  if(r==='adm_users') return renderAdminUsers();
  if(r==='adm_mentors') return renderAdminMentorsDepts();
  if(r==='adm_teams') return renderAdminTeams();
  if(r==='adm_problems') return renderAdminProblems();
  if(r==='adm_monitoring') return renderAdminMonitoring();
  if(r==='adm_tickets') return renderAdminTickets();
  if(r==='adm_content') return renderAdminContent();
  if(r==='adm_submissions') return renderAdminSubmissions();
  if(r==='adm_reports') return renderReportsAndAudit();
  if(r==='adm_settings') return renderAdminSettings();
  if(r==='dept_overview'||r==='dept_teams') return renderDeptHeadOverview();
  if(r==='dept_reports') return renderReportsAndAudit(S.user.dept||S.departments[0]?.id||'IT');
  return renderStudentHome();
}

export function render(){
  const root=$('#shell');
  const isAuth=S.authMode!=='app'||!S.user;
  document.body.classList.toggle('is-auth',isAuth);
  if(isAuth){ root.innerHTML=renderAuth(); return; }
  const items=navItemsForRole(S.user.role);
  const initials=ini(S.user.name);
  const unread=S.notifications.some(n=>n.unread);
  const isStudent=S.user.role==='student';
  const moreSubRoutes=['more','team','brief','submissions','profile','notifications'];
  root.innerHTML=`
  <header class="hd">
    <a class="logo" href="#" onclick="event.preventDefault();go('${items[0][0]}')"><i>${ic('sun')}</i>mdcp</a>
    <nav class="nav" aria-label="Main">
      ${items.map(([id,lbl])=>`<button class="${(S.route===id||(isStudent&&id==='more'&&moreSubRoutes.includes(S.route)))?'on':''}" onclick="go('${id}')">${esc(lbl)}</button>`).join('')}
    </nav>
    <div class="acts">
      <div class="hd-search${S._hdSearchOpen?' open':''}">
        <button class="rb" id="bSearch" type="button" aria-label="Search" aria-expanded="${S._hdSearchOpen?'true':'false'}">${ic('search')}</button>
        <input id="hdSearchInp" type="search" placeholder="Search MDCP…" value="${esc(S._hdSearchQuery||'')}" aria-label="Search MDCP" autocomplete="off">
        <button class="rb hd-search-x" id="bSearchX" type="button" aria-label="Close search">${ic('x')}</button>
      </div>
      <button class="rb" id="bInbox" aria-label="Activity">${ic('inbox')}</button>
      <button class="rb" id="bBell" aria-label="Notifications">${ic('bell')}${unread?'<span class="dot" id="bdot"></span>':''}</button>
      <button class="rb me" id="bMe" aria-label="${esc(initials)} — Account">${esc(initials)}</button>
    </div>
  </header>
  <aside class="rail" aria-label="Quick actions">
    <button data-r="search" data-tip="Search ⌘K" data-label="Search" aria-label="Search">${ic('search')}</button>
    <button data-r="plus" data-tip="Quick create" data-label="Create" aria-label="Create">${ic('plus')}</button>
    <button data-r="star" data-tip="Team / Quick links" data-label="Team" aria-label="Quick links">${ic('star')}</button>
    <button data-r="cal" data-tip="Milestones" data-label="Dates" aria-label="Milestones">${ic('cal')}</button>
    ${S.user.role!=='student'?`<button data-r="dl" data-tip="Export CSV" data-label="Export" aria-label="Export CSV">${ic('dl')}</button>`:''}
    <hr>
    <button data-r="moon" data-tip="Toggle theme" data-label="Theme" aria-label="Toggle theme">${ic(document.documentElement.dataset.theme==='dark'?'sun':'moon')}</button>
  </aside>
  <main id="app">${renderRoute()}</main>`;
  $('.nav button.on')?.scrollIntoView({inline:'center',block:'nearest'});
}


/* Global shell event wiring: dropdowns, header buttons, rail, keyboard
   shortcuts, and file dropzones. Registered by main.js before render(). */
export function bindShellEvents() {
document.addEventListener('click',e=>{
  const t=e.target,c=s=>t.closest(s);let x;
  if(x=c('.dd-btn')){
    const d=x.parentElement,was=d.classList.contains('open');
    $$('.dd.open').forEach(o=>{o.classList.remove('open');o.querySelector('.dd-btn')?.setAttribute('aria-expanded','false');});
    if(!was){d.classList.add('open');x.setAttribute('aria-expanded','true');}
    return;
  }
  if(!c('.dd'))$$('.dd.open').forEach(o=>{o.classList.remove('open');o.querySelector('.dd-btn')?.setAttribute('aria-expanded','false');});
  if(c('#bInbox')){
    closeAll();
    const d=document.createElement('div');d.className='drawer';
    d.innerHTML=`<button class="ib drawer-x" onclick="$('.drawer')?.remove()" aria-label="Close">${ic('x')}</button><h2 class="title-lg">Activity</h2><p class="mut drawer-sub">Recent portal actions, newest first.</p>${S.auditLogs.length?S.auditLogs.map(l=>`<div class="act">${av(ini(l.actor))}<div><b>${esc(l.actor)}</b> ${esc(l.action)} · ${esc(l.entity)}<span class="mut sm">${esc(l.summary)} · ${esc(fmtDate(l.at))}</span></div></div>`).join(''):'<div class="empty empty-sm">No recent activity yet.</div>'}`;
    document.body.append(d);window.__motionOnDrawer?.(d);return; // motion hook (#09 drawer slide, #07 X morph)
  }
  if(c('#bBell')){
    const unreadCnt=S.notifications.filter(n=>n.unread).length;
    const p=pop(`<div class="ch"><b>Notifications</b><button class="btn s g" id="mar" ${unreadCnt===0?'disabled':''}>Mark all read</button></div>${S.notifications.length?S.notifications.map(n=>`<button class="nt" onclick="go('notifications')">${ic('bell')}<span>${esc(n.text)}<small>${esc(fmtDate(n.time))}</small></span>${n.unread?'<i class="dot"></i>':''}</button>`).join(''):'<div class="empty empty-sm">No notifications yet.</div>'}`,c('#bBell'));
    if(innerWidth>=760){p.style.width='380px';p.style.left=Math.max(12,innerWidth-400)+'px'}
    const mar=$('#mar');if(mar)mar.onclick=()=>{api('/notifications/read-all',{method:'POST'}).catch(()=>{});S.notifications.forEach(n=>n.unread=false);render();say('All notifications marked read')};return;
  }
  if(c('#bMe')){
    const th=S.theme;
    pop(`<div class="pop-head"><b>${esc(S.user.name)}</b><div class="mut sm">${esc(S.user.role.replace('_',' '))}</div></div><hr>
      <div class="pop-head"><b>Quick actions</b></div>
      <button class="mi" onclick="closeAll();palette()">${ic('search')}Search</button>
      <button class="mi" onclick="closeAll();go(S.user.role==='student'?'tickets':'mentor_tickets');if(S.user.role==='student')openCreateTicketModal()">${ic('bolt')}New ticket</button>
      <button class="mi" onclick="closeAll();go(S.user.role==='student'?'team':S.user.role==='mentor'?'mentor_teams':'overview')">${ic('users')}My team / Overview</button>
      ${S.user.role==='admin'?`<button class="mi" onclick="closeAll();go('adm_users')">${ic('user')}Users & passwords</button>`:''}
      <button class="mi" onclick="closeAll();go('profile')">${ic('user')}Change password</button>
      ${S.user.role!=='student'?`<button class="mi" onclick="closeAll();exportCsv('teams')">${ic('dl')}Export CSV</button>`:''}
      <button class="mi" onclick="theme(document.documentElement.dataset.theme==='dark'?'light':'dark');closeAll()">${ic('moon')}Toggle theme</button><hr>
      <button class="mi" onclick="modal('Keyboard shortcuts','Move faster without the mouse.','<div class=row style=justify-content:space-between><span>Search</span><kbd>⌘ / Ctrl + K</kbd></div><div class=row style=justify-content:space-between;margin-top:8px><span>Close dialogs</span><kbd>Esc</kbd></div>')">${ic('cmd')}Keyboard shortcuts</button><hr>
      ${['light','dark','system'].map(k=>`<button class="mi" onclick="theme('${k}');closeAll()">${ic(k==='dark'?'moon':'sun')}${k==='system'?'Match system':k[0].toUpperCase()+k.slice(1)}<span class="ml-auto">${th===k?'✓':''}</span></button>`).join('')}<hr>
      <button class="mi danger-text" onclick="api('/auth/logout',{method:'POST'}).catch(()=>{});S.token=null;S.refreshToken=null;S.user=null;S.authMode='login';closeAll();render();window.MDCP_showLand&&window.MDCP_showLand()">${ic('redo')}Sign out / Switch role</button>`,c('#bMe'));
    return;
  }
  if(x=c('.rail button')){
    const r=x.dataset.r;
    if(r==='search')palette();
    else if(r==='moon')theme(document.documentElement.dataset.theme==='dark'?'light':'dark');
    else if(r==='dl')exportCsv('teams');
    else if(r==='cal')pop(`<div class="ch"><b>Milestone weights</b></div>${S.milestones.map(m=>`<div class="row bt sm py-6"><span>${esc(m.name)}</span><b>${m.weight}%</b></div>`).join('')}`,x,'r');
    else if(r==='plus')pop(`${S.user.role!=='admin'?`<button class="mi" onclick="go('tickets');openCreateTicketModal()">${ic('bolt')}New ticket</button>`:''}${S.user.role==='admin'?`<button class="mi" onclick="go('adm_teams');openCreateTeamModal()">${ic('folder')}New team</button>`:''}`,x,'r');
    else if(r==='star')go(S.user.role==='student'?'team':S.user.role==='mentor'?'mentor_teams':'overview');
    return;
  }
  if(!c('.pop')&&!c('.rail'))$$('.pop').forEach(p=>p.remove());
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){closeAll();$('.drawer')?.remove();$$('.dd.open').forEach(o=>o.classList.remove('open'));}
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();if(S.authMode==='app')palette();}
});
async function handleDropFile(dz,file){
  if(!file)return;
  const kind=dz.dataset.drop;
  const kb=Math.max(1,Math.round(file.size/1024));
  if(kind==='import'){
    if(S.token){
      const up=window.motionUploadStart?.(dz);
      try{
        const fd=new FormData();fd.append('file',file);
        const res=await api('/students/import/preview',{method:'POST',body:fd});
        S.importPreview=res;
        window.motionUploadDone?.(dz,true,up,null);
        openImportStep2(res);
        return;
      }catch(err){window.motionUploadDone?.(dz,false,up,null);say(err.message);return;}
    }
    say(`Loaded ${file.name} (${kb} KB)`); openImportStep2(); return;
  }
  if(kind==='upload'){
    if(!S.token){say('Sign in to upload files.');return;}
    const up=window.motionUploadStart?.(dz);
    try{
      const fd=new FormData();fd.append('file',file);
      const rec=await api('/uploads',{method:'POST',body:fd});
      const realUrl=rec&&rec.url&&String(rec.url).startsWith('/api/v1/uploads/')?rec.url:null;
      if(realUrl&&rec.id){S.uploads=[rec,...(S.uploads||[])];say(`Uploaded ${file.name} (${kb} KB)`);}
      else say(`Selected ${file.name} (${kb} KB) — backend did not return a download URL`);
      window.motionUploadDone?.(dz,true,up,null);
      if(S.route==='uploads')render();
    }catch(err){window.motionUploadDone?.(dz,false,up,null);say(err.message);}
    return;
  }
  if(kind==='resource'||kind==='sub-apk'||kind==='sub-aab'||kind==='sub-docs'){
    /* Upload the file and store the returned upload id in the form's
       hidden field (resource uploadId / submission apkFileId, aabFileId,
       docsFileId) — the id, not a fabricated URL, is what is saved. */
    if(!S.token){say('Sign in to upload files.');return;}
    const fieldMap={resource:'upid','sub-apk':'apkFileId','sub-aab':'aabFileId','sub-docs':'docsFileId'};
    const up=window.motionUploadStart?.(dz);
    try{
      const fd=new FormData();fd.append('file',file);
      const rec=await api('/uploads',{method:'POST',body:fd});
      const form=dz.closest('form');
      const inp=form?.querySelector(`input[name=${fieldMap[kind]}]`);
      if(inp&&rec.id)inp.value=rec.id;
      window.motionUploadDone?.(dz,true,up,`Attached: ${esc(file.name)} (${kb} KB)${rec.id?' — upload saved':''}`);
      say(`Uploaded ${file.name} (${kb} KB)`);
    }catch(err){window.motionUploadDone?.(dz,false,up,null);say(err.message);}
    return;
  }
  if(!S.token){
    const form=dz.closest('form');
    const inp=form?.querySelector(kind==='task'?'input[name=ev]':'input[name=img]');
    if(inp)inp.value=file.name;
    const lbl=dz.querySelector('div');
    if(lbl)lbl.textContent=`Selected: ${file.name} (${kb} KB) — not uploaded (no session)`;
    say(`Selected ${file.name} — sign in to upload it`);
    return;
  }
  let uploaded=null;
  const up=window.motionUploadStart?.(dz);
  try{
    const fd=new FormData();fd.append('file',file);
    uploaded=await api('/uploads',{method:'POST',body:fd});
  }catch(err){window.motionUploadDone?.(dz,false,up,null);say(err.message);return;}
  const realUrl=uploaded&&uploaded.url&&String(uploaded.url).startsWith('/api/v1/uploads/')?uploaded.url:null;
  if(kind==='task'||kind==='ticket'){
    const form=dz.closest('form');
    const inp=form?.querySelector(kind==='task'?'input[name=ev]':'input[name=img]');
    if(inp)inp.value=realUrl||file.name;
  }
  window.motionUploadDone?.(dz,true,up,realUrl?`Attached: <a href="${esc(realUrl)}" target="_blank" rel="noopener">${esc(file.name)}</a> (${kb} KB)`:`Attached: ${esc(file.name)} (${kb} KB)`);
  if(realUrl)say(`Uploaded ${file.name} (${kb} KB)`);
  else say(`Selected ${file.name} (${kb} KB) — backend did not return a download URL`);
}
document.addEventListener('click',e=>{
  const dz=e.target.closest?.('.dropzone[data-drop]');
  if(dz&&e.target.tagName!=='INPUT')dz.querySelector('input[type=file]')?.click();
});
document.addEventListener('change',e=>{
  if(e.target.matches?.('.dropzone[data-drop] input[type=file]')&&e.target.files?.[0]){
    handleDropFile(e.target.closest('.dropzone'),e.target.files[0]);
  }
});
document.addEventListener('dragover',e=>{
  const dz=e.target.closest?.('.dropzone[data-drop]');
  if(dz){e.preventDefault();dz.classList.add('over');}
});
document.addEventListener('dragleave',e=>{
  const dz=e.target.closest?.('.dropzone[data-drop]');
  if(dz&&!dz.contains(e.relatedTarget))dz.classList.remove('over');
});
document.addEventListener('drop',e=>{
  const dz=e.target.closest?.('.dropzone[data-drop]');
  if(!dz)return;
  e.preventDefault();dz.classList.remove('over');
  if(e.dataTransfer?.files?.[0])handleDropFile(dz,e.dataTransfer.files[0]);
});
matchMedia('(prefers-color-scheme:dark)').addEventListener?.('change',()=>S.theme==='system'&&window.theme('system'));
}

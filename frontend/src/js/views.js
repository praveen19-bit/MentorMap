/* All views: auth, student / mentor / admin / HOD renderers, shell &
   navigation, and the global event wiring. Moved verbatim from
   frontend/index.html (lines 876-1613). */
import { S, $, $$, esc, ic, av, ini, rb, stat, hdr, ring, stPill, dd } from './state.js';
import { api, signInAs, hydrateWorkspace } from './api.js';
import { say, closeAll, pop, modal, theme, exportCsv, palette } from './components.js';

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

export function renderAuth(){
  loadPublicStats();
  if(S.authMode==='forgot'){
    return `<div class="auth-wrap"><div class="card auth-card stack">
      <div class="logo"><i>${ic('sun')}</i>mdcp</div>
      <h2 class="title-lg">Forgot password</h2>
      <p class="mut sm">Enter your username (Roll No, Name, or Department) to request a reset.</p>
      <form class="stack" onsubmit="event.preventDefault();api('/auth/forgot-password',{method:'POST',body:JSON.stringify({email:this.email.value})}).then(r=>{say(r.message);S.authMode='login';render()}).catch(e=>say(e.message))">
        <label class="lbl">Username<input name="email" type="text" class="inp" required placeholder="Roll No / Name / Department"></label>
        <button class="btn" type="submit">Send reset link</button>
        <button class="btn g" type="button" onclick="S.authMode='login';render()">Back to sign in</button>
      </form>
    </div></div>`;
  }
  if(S.authMode==='first_signin'){
    return `<div class="auth-wrap"><div class="card auth-card stack">
      <div class="logo"><i>${ic('sun')}</i>mdcp</div>
      <div class="row"><span class="pill">First sign-in</span></div>
      <h2 class="title-lg">Set new password</h2>
      <p class="mut sm">Welcome, ${esc(S.user?.name)}. Replace your temporary password to continue.</p>
      <form class="stack" onsubmit="event.preventDefault();if(this.p1.value.length<8){say('Min 8 characters required');return;}if(this.p1.value!==this.p2.value){say('Passwords do not match');return;}api('/auth/change-password',{method:'POST',body:JSON.stringify({new_password:this.p1.value})}).then(async()=>{S.user.mustChange=false;await hydrateWorkspace();S.authMode='app';S.route='home';render();say('Password updated!')}).catch(e=>say(e.message))">
        <label class="lbl">New password<input name="p1" type="password" class="inp" required minlength="8"></label>
        <label class="lbl">Confirm password<input name="p2" type="password" class="inp" required minlength="8"></label>
        <button class="btn" type="submit">Save & continue</button>
      </form>
    </div></div>`;
  }
  return `<div class="auth-wrap"><div class="card auth-card stack">
    <div class="row bt"><div class="logo"><i>${ic('sun')}</i>mdcp</div><button class="ib" onclick="theme(document.documentElement.dataset.theme==='dark'?'light':'dark')" aria-label="Toggle theme">${ic('moon')}</button></div>
    <div><h2 class="title-lg">Mobile Development Coordination Portal</h2>${publicStatsLine()}</div>
    <div class="row"><span class="mut sm">Sign in with your college account.</span></div>
    <form class="stack" onsubmit="event.preventDefault();signInAs(this.email.value,this.password.value)">
      <label class="lbl">Username<input name="email" type="text" class="inp" placeholder="Roll No / Mentor Name / Dept / admin" required></label>
      <label class="lbl">Password<input name="password" type="password" class="inp" placeholder="Your password" required></label>
      <div class="row bt"><button type="button" class="sm mut" onclick="S.authMode='forgot';render()">Forgot password?</button></div>
      <button class="btn" type="submit">Sign in</button>
    </form>
  </div></div>`;
}

/* ==================== HELPERS ==================== */
export const myTeam=()=>{const id=S.user&&S.user.teamId;if(!id)return null;return S.teams.find(t=>t.id===id)||null;};
export const myMentor=t=>t?S.mentors.find(m=>m.id===t.mentorId)||null:null;
export const myProblem=t=>t?S.problems.find(p=>p.id===t.problemId)||null:null;

/* ==================== STUDENT (SECTIONS 2 & 3) ==================== */
export function renderStudentHome(){
  const tm=myTeam();
  if(!tm) return hdr('Welcome,<br>'+esc(S.user.name.split(' ')[0]),'')+`<section class="card empty"><b>You are not assigned to a team yet</b><p class="mut sm">Ask your mentor or an admin to assign you to a team. Your tasks, tickets and submissions will appear here once you are assigned.</p></section>`;
  const mn=myMentor(tm);
  const tks=S.tasks.filter(t=>t.teamId===tm.id);
  const due=tks.filter(t=>t.status!=='Completed').length;
  const overdue=tks.filter(t=>t.status==='Overdue').length;
  const openTck=S.tickets.filter(t=>t.teamId===tm.id&&['Open','In progress','Escalated'].includes(t.status)).length;
  return hdr(`Welcome,<br>${esc(S.user.name.split(' ')[0])}`,
    stat('users',tm.id,tm.name)+stat('task',due,'Tasks due',overdue?`<span class="pill">${overdue} overdue</span>`:'')+stat('bolt',openTck,'Open tickets'))+`
  <div class="g-ov">
    <div class="stack">
      <section class="card qcard">
        <div class="ch"><h2>Milestone progress</h2>${stPill(tm.status)}</div>
        <div class="row gap-20">
          ${ring(tm.progress,138,'#A8D83A',`<div><b class="ring-num">${tm.progress}%</b><br><span class="mut sm">complete</span></div>`,16,'var(--qb)')}
          <div class="grow">
            <div class="mut sm">Current milestone</div>
            <div class="lead">${esc(tm.milestone)}</div>
            <div class="mut sm">Mentor: <b>${esc(mn?mn.name:'No mentor assigned')}</b></div>
            <div class="row mt-12"><button class="btn s" onclick="go('team')">My team</button><button class="btn s g" onclick="go('brief')">Project brief</button></div>
          </div>
        </div>
      </section>
      <section class="card">
        <div class="ch"><h2>Announcements</h2><button class="ib" onclick="go('notifications')" aria-label="Notifications">${ic('arr')}</button></div>
        ${S.announcements.map(a=>`<div class="act">${av('AN')}<div><b>${esc(a.title)}</b> <span class="tag">${esc(a.audience)}</span><span class="mut sm mt-4">${esc(a.body)}</span></div></div>`).join('')}
      </section>
    </div>
    <section class="card">
      <div class="ch"><h2>Upcoming tasks</h2><button class="btn s" onclick="go('tasks')">View all</button></div>
      <div class="hot">${tks.map(t=>`<div class="dcard clickable" onclick="S.subView={type:'task',id:'${t.id}'};go('tasks')"><div class="t"><span>Due ${esc(t.due)}</span>${stPill(t.status)}</div><h3>${esc(t.title)}</h3><div class="bt"><div><b>${t.progress}%</b><span>Progress</span></div>${av(ini(S.user.name))}</div></div>`).join('')}</div>
    </section>
  </div>`;
}

export function renderStudentTeam(){
  const tm=myTeam();
  if(!tm) return hdr('My<br>Team','')+`<section class="card empty"><b>You are not assigned to a team yet</b><p class="mut sm">Ask your mentor or an admin to assign you to a team.</p></section>`;
  const mn=myMentor(tm),members=S.students.filter(s=>s.teamId===tm.id);
  return hdr(`${esc(tm.id)}<br>${esc(tm.name)}`,stat('users',`${members.length}/4`,'Team members')+stat('user',mn?mn.name:'No mentor assigned','Assigned mentor'))+`
  <div class="grid2">
    <section class="card stack">
      <div class="ch"><h2>Team links</h2>${stPill(tm.status)}</div>
      <p class="mut sm">Mentor: <b>${esc(mn?mn.name:'No mentor assigned')}</b>${mn?` (${esc(mn.email)})`:''}</p>
      <div class="row"><a class="btn" href="${esc(tm.whatsapp)}" target="_blank" rel="noopener">Join WhatsApp group</a><a class="btn g" href="${esc(tm.github)}" target="_blank" rel="noopener">GitHub repository</a></div>
    </section>
    <section class="card stack">
      <div class="ch"><h2>4 Team members</h2></div>
      ${members.map(m=>`<div class="lb ${m.roleInTeam==='Leader'?'t1':''}"><span>${m.roleInTeam==='Leader'?'★':'•'}</span>${av(ini(m.name),m.name)}<div><div class="row2"><span>${esc(m.name)}</span><span class="tag">${esc(m.roleInTeam)}</span></div><span class="mut sm">${esc(m.id)} · ${esc(m.dept)} Year ${m.year} Sec ${esc(m.section)}</span></div></div>`).join('')}
    </section>
  </div>`;
}

export function renderStudentBrief(){
  const tm=myTeam();
  if(!tm) return hdr('Project<br>Brief','')+`<section class="card empty"><b>You are not assigned to a team yet</b><p class="mut sm">Your project brief will appear here once you are assigned to a team.</p></section>`;
  const ps=myProblem(tm);
  if(!ps) return hdr('Project<br>Brief','')+`<section class="card empty"><b>No project brief assigned yet</b><p class="mut sm">Your team has no problem statement linked yet.</p></section>`;
  return hdr('Project<br>Brief',stat('doc',ps.id,'Assigned problem')+stat('folder',tm.id,tm.name))+`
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

export function renderStudentProfile(){
  const me=S.students.find(s=>s.id===S.user.id)||{id:S.user.id,name:S.user.name,email:S.user.email||'',phone:'',dept:S.user.dept||'',year:'',section:'',github:''};
  return hdr('My<br>Profile',stat('user',me.id,`${me.dept} · Year ${me.year} Sec ${me.section}`))+`
  <section class="card narrow">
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
      <button class="qa" onclick="exportCsv('teams')">${rb('dl')}<div><b>Export CSV</b><span>Download the teams list</span></div>${ic('arr')}</button>
      <button class="qa" onclick="theme(document.documentElement.dataset.theme==='dark'?'light':'dark')">${rb('moon')}<div><b>Toggle theme</b><span>Switch light / dark</span></div>${ic('arr')}</button>
    </div>
  </section>`;
}

export function renderStudentTasks(){
  const tm=myTeam();
  if(!tm&&!S.subView) return hdr('Team<br>Tasks','')+`<section class="card empty"><b>You are not assigned to a team yet</b><p class="mut sm">Your tasks will appear here once you are assigned to a team.</p></section>`;
  if(S.subView?.type==='task'){
    const tk=S.tasks.find(t=>t.id===S.subView.id);
    if(!tk){S.subView=null;return renderStudentTasks();}
    return `<div class="stack">
      <button class="btn s g self-start" onclick="S.subView=null;render()">← Back to tasks</button>
      <div class="grid2">
        <section class="card stack">
          <div class="ch"><h2>${esc(tk.title)}</h2>${stPill(tk.status)}</div>
          <div class="mut sm">${esc(tk.id)} · Due ${esc(tk.due)}</div>
          <div class="progress"><i style="width:${tk.progress}%"></i></div>
          <form class="stack" onsubmit="event.preventDefault();const p=Math.min(100,Math.max(0,+this.prog.value));api('/tasks/${tk.id}/progress',{method:'POST',body:JSON.stringify({progress:p,note:this.note.value,evidence:this.ev.value})}).then(u=>{Object.assign(S.tasks.find(i=>i.id==='${tk.id}'),u);say('Progress updated');render()}).catch(e=>say(e.message))">
            <label class="lbl">Progress (%)<input name="prog" type="number" min="0" max="100" class="inp" value="${tk.progress}"></label>
            <label class="lbl">Progress note<textarea name="note" class="inp" placeholder="What did you complete?"></textarea></label>
            <label class="lbl">Evidence upload<input name="ev" class="inp" value="${esc(tk.evidence)}" placeholder="screenshot.png or build.apk"></label>
            <div class="dropzone" data-drop="task"><input type="file" hidden>${ic('up')}<div class="sm mt-6 fw500">Drag & drop evidence file here, or click to browse</div></div>
            <button class="btn" type="submit">Submit progress update</button>
          </form>
        </section>
        <div class="stack">
          <section class="card stack"><div class="ch"><h2>Mentor comments</h2></div>${tk.comments.length?tk.comments.map(c=>`<div><b>${esc(c.by)}</b> <span class="mut sm">· ${esc(c.at)}</span><p class="mt-4">${esc(c.text)}</p></div>`).join(''):'<div class="mut sm">No comments yet.</div>'}</section>
          <section class="card stack"><div class="ch"><h2>History</h2></div><div class="timeline">${tk.history.map(h=>`<div class="tl-item sm">${esc(h)}</div>`).join('')}</div></section>
        </div>
      </div>
    </div>`;
  }
  const list=S.tasks.filter(t=>t.teamId===(tm&&tm.id));
  return hdr('Team<br>Tasks',stat('task',list.length,'Total tasks')+stat('bolt',list.filter(t=>t.status==='Overdue').length,'Overdue'))+
  `<div class="grid2">${list.map(t=>`<article class="card stack clickable" onclick="S.subView={type:'task',id:'${t.id}'};render()"><div class="row bt"><span class="mut sm">${esc(t.id)} · Due ${esc(t.due)}</span>${stPill(t.status)}</div><h3 class="title-sm">${esc(t.title)}</h3><div class="progress"><i style="width:${t.progress}%"></i></div><div class="row bt sm mut"><span>${t.progress}% complete</span><span>Open detail →</span></div></article>`).join('')}</div>`;
}

export function renderStudentTickets(){
  const tm=myTeam();
  if(!tm&&!S.subView) return hdr('Support<br>Tickets','')+`<section class="card empty"><b>You are not assigned to a team yet</b><p class="mut sm">You can raise tickets once you are assigned to a team.</p></section>`;
  if(S.subView?.type==='ticket'){
    const t=S.tickets.find(x=>x.id===S.subView.id);
    if(!t){S.subView=null;return renderStudentTickets();}
    return `<div class="stack">
      <button class="btn s g self-start" onclick="S.subView=null;render()">← Back to tickets</button>
      <div class="grid2">
        <section class="card stack">
          <div class="ch"><h2>${esc(t.title)}</h2>${stPill(t.status)}</div>
          <div class="mut sm">${esc(t.id)} · ${esc(t.category)} · Priority: ${esc(t.priority)}</div>
          <p>${esc(t.desc)}</p>
          ${t.image?`<span class="tag">Attachment: ${esc(t.image)}</span>`:''}
          ${t.status==='Resolved'?`<button class="btn" onclick="api('/tickets/${t.id}/confirm',{method:'POST'}).then(u=>{Object.assign(S.tickets.find(i=>i.id==='${t.id}'),u);say('Ticket closed');render()}).catch(e=>say(e.message))">Confirm resolved</button>`:''}
        </section>
        <section class="card stack"><div class="ch"><h2>Timeline</h2></div><div class="timeline">${t.timeline.map(x=>`<div class="tl-item sm">${esc(x)}</div>`).join('')}</div></section>
      </div>
    </div>`;
  }
  const sts=['All','Open','In progress','Escalated','Resolved','Closed'];
  const list=S.tickets.filter(t=>t.teamId===(tm&&tm.id)&&(S.studentTicketFilter==='All'||t.status===S.studentTicketFilter));
  return hdr('Support<br>Tickets',stat('bolt',list.length,'Matching tickets'),`<button class="btn" onclick="openCreateTicketModal()">${ic('plus')}Create ticket</button>`)+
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
  return hdr('Learning<br>Resources',stat('folder',list.length,'Resources available'),canManage?`<button class="btn" onclick="openAddResourceModal()">${ic('plus')}Add resource</button>`:'')+
  `<div class="tb">${dd('Category',S.resourceCat,cats,'setResCat')}${dd('Stage',S.resourceStage,stages,'setResStage')}</div>`+
  `<div class="grid2">${list.map(r=>`<article class="card stack"><div class="row bt"><span class="tag">${esc(r.category)}</span><span class="tag">${esc(r.stage)}</span></div><h3 class="title-sm">${esc(r.title)}</h3><div class="row bt sm mut push-down"><span>By ${esc(r.by)}</span><a class="btn-open" href="${esc(r.url)}" target="_blank" rel="noopener">Open <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg></a></div></article>`).join('')}</div>`;
}

export function renderStudentSubmissions(){
  const tm=myTeam();
  if(!tm) return hdr('Project<br>Submissions','')+`<section class="card empty"><b>You are not assigned to a team yet</b><p class="mut sm">Your submission checklist will appear here once you are assigned to a team.</p></section>`;
  const sub=tm.submission;
  return hdr('Project<br>Submissions',stat('up',sub.status,'Current status'))+`
  <div class="grid2">
    <section class="card stack">
      <div class="ch"><h2>Deliverables checklist</h2>${stPill(sub.status)}</div>
      <form class="stack" onsubmit="event.preventDefault();const p={githubUrl:this.gh.value,source:this.c1.checked,apk:this.c2.checked,aab:this.c3.checked,docs:this.c4.checked,demo:this.c5.checked};api('/submissions/${tm.id}',{method:'PUT',body:JSON.stringify(p)}).then(u=>{myTeam().submission=u;say('Submission updated');render()}).catch(e=>say(e.message))">
        <label class="lbl">GitHub repository URL<input name="gh" class="inp" value="${esc(sub.githubUrl)}"></label>
        <label class="row"><input type="checkbox" name="c1" ${sub.source?'checked':''}> Source link verified</label>
        <label class="row"><input type="checkbox" name="c2" ${sub.apk?'checked':''}> Release APK uploaded</label>
        <label class="row"><input type="checkbox" name="c3" ${sub.aab?'checked':''}> Signed AAB uploaded</label>
        <label class="row"><input type="checkbox" name="c4" ${sub.docs?'checked':''}> Technical documentation (PDF)</label>
        <label class="row"><input type="checkbox" name="c5" ${sub.demo?'checked':''}> 2-min demo video link</label>
        <button class="btn" type="submit">Update submission</button>
      </form>
    </section>
    <section class="card stack"><div class="ch"><h2>Review feedback</h2></div><p>${esc(sub.feedback||'No feedback recorded yet.')}</p></section>
    <section class="card stack"><div class="ch"><h2>Uploaded files</h2></div>
      ${(()=>{const members=S.students.filter(s=>s.teamId===tm.id).map(s=>s.id);const files=(S.uploads||[]).filter(u=>members.includes(u.uploaded_by));return files.length?files.map(u=>`<div class="row bt"><div><b>${esc(u.filename||'Untitled')}</b><div class="mut sm">${u.size_bytes?Math.round(u.size_bytes/1024)+' KB · ':''}Uploaded by ${esc(u.uploaded_by)}</div></div><a class="btn s g" href="${esc(u.url||('/api/v1/uploads/'+u.id))}" target="_blank" rel="noopener">Download</a></div>`).join(''):'<div class="empty sm">No uploaded files linked to this team yet.</div>';})()}
      <p class="mut sm">Files uploaded by a member of this team. See the Uploads page for the full list.</p>
    </section>
  </div>`;
}

export function loadNotifications(){
  if(S.notifLoaded||S._notifLoading||S.notifError) return; S._notifLoading=true;
  api('/notifications').then(d=>{S._notifLoading=false;if(d&&Array.isArray(d.items)){S.notifications=d.items;S.notifLoaded=true;if(S.route==='notifications')render();}}).catch(e=>{S._notifLoading=false;S.notifError=true;say(e.message||'Could not load notifications');if(S.route==='notifications')render();});
}
export function renderNotifications(){
  loadNotifications();
  return hdr('Notifications<br>& Settings',stat('bell',S.notifications.filter(n=>n.unread).length,'Unread'))+`
  <div class="grid2">
    <section class="card stack"><div class="ch"><h2>Notifications</h2><button class="btn s g" onclick="api('/notifications/read-all',{method:'POST'}).then(()=>{S.notifications.forEach(n=>n.unread=false);say('All marked read');render()}).catch(e=>say(e.message))">Mark all read</button></div>
      ${S.notifError?`<div class="card empty"><b class="err-text">Could not load notifications</b><p class="mut sm">Check your connection and try again.</p><button class="btn s" onclick="S.notifError=false;loadNotifications();render()">Retry</button></div>`:''}
      ${S.notifications.map(n=>`<div class="act">${av('NT')}<div><b>${esc(n.text)}</b><span class="mut sm">${esc(n.time)} · ${n.unread?'Unread':'Read'}</span></div></div>`).join('')}
    </section>
    <section class="card stack"><div class="ch"><h2>Settings</h2></div>
      <div class="row bt"><span>Upload limits</span><span class="tag">${esc(S.settings.allowedTypes)} · ${S.settings.maxUploadMb} MB</span></div>
      <div class="row bt"><span>Theme</span><button class="btn s g" onclick="theme(document.documentElement.dataset.theme==='dark'?'light':'dark')">Toggle Light/Dark</button></div>
    </section>
  </div>`;
}

export function renderStudentMore(){
  const items=[['team','My team'],['brief','Project brief'],['submissions','Submissions & checklist'],['profile','My profile'],['notifications','Notifications & settings']];
  return hdr('More<br>Options',stat('folder',String(items.length),'Quick sections'))+`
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
  return hdr('Mentor<br>Dashboard',stat('users',teams.length,'Assigned teams')+stat('user',studs,'Students')+stat('bolt',overdue,'Overdue tasks','<span class="pill">Action</span>')+stat('inbox',q,'Ticket queue'),`<button class="btn" onclick="openMentorTaskModal()">${ic('plus')}Create task</button>`)+`
  <section class="card"><div class="ch"><h2>Assigned teams</h2></div>
    <div class="wrap"><table class="tt"><tr><th>Team</th><th>Problem</th><th>Milestone</th><th>Progress</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr>
    ${teams.map(t=>`<tr class="h"><td data-label="Team"><b>${esc(t.id)} · ${esc(t.name)}</b></td><td data-label="Problem">${esc(myProblem(t)?myProblem(t).title:'—')}</td><td data-label="Milestone">${esc(t.milestone)}</td><td data-label="Progress">${t.progress}%</td><td data-label="Status">${stPill(t.status)}</td><td data-label="Actions" class="r"><button class="btn s g" onclick="S.subView={type:'mteam',id:'${t.id}',tab:'members'};go('mentor_teams')">Open</button></td></tr>`).join('')}
    </table></div>
  </section>`;
}
export function openMentorTaskModal(){
  const teams=mentorTeams(),studs=S.students.filter(s=>teams.some(t=>t.id===s.teamId));
  modal('Create task (multiple assignees)','Assign work to one or more students.',`<form class="stack" onsubmit="event.preventDefault();const sel=[...this.querySelectorAll('input[name=asg]:checked')].map(x=>x.value);api('/tasks',{method:'POST',body:JSON.stringify({teamId:this.tm.value,title:this.title.value,due:this.due.value,assignees:sel})}).then(tk=>{S.tasks.unshift(tk);closeAll();say('Task assigned to '+sel.length+' student(s)');render()}).catch(e=>say(e.message))">
    <label class="lbl">Team<select name="tm" class="inp">${teams.map(t=>`<option value="${t.id}">${esc(t.id)} · ${esc(t.name)}</option>`).join('')}</select></label>
    <label class="lbl">Task title<input name="title" class="inp" required></label>
    <label class="lbl">Due date<input name="due" type="date" class="inp" value="2026-12-12"></label>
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
    const tabs=['members','brief','tasks','progress','tickets','repository'];
    return `<div class="stack"><button class="btn s g self-start" onclick="S.subView=null;render()">← All assigned teams</button>
    <section class="card stack">
      <div class="ch"><h2>${esc(tm.id)} · ${esc(tm.name)}</h2>${stPill(tm.status)}</div>
      <div class="seg w">${tabs.map(x=>`<button class="${tab===x?'on':''}" onclick="S.subView.tab='${x}';render()">${x[0].toUpperCase()+x.slice(1)}</button>`).join('')}</div>
      ${tab==='members'?members.map(m=>`<div class="row bt row-sep"><div><b>${esc(m.name)}</b> <span class="mut sm">${esc(m.id)}</span></div><div class="row"><span class="tag">${esc(m.roleInTeam)}</span><button class="btn s g" onclick="S.subView={type:'student',id:'${m.id}'};render()">Student detail</button></div></div>`).join(''):''}
      ${tab==='brief'?`<div><b>${esc(myProblem(tm).title)}</b><p class="mt-6">${esc(myProblem(tm).problem)}</p><p class="mut sm mt-6">${esc(myProblem(tm).solution)}</p></div>`:''}
      ${tab==='tasks'?`<div class="row bt"><b>Tasks</b><button class="btn s" onclick="openMentorTaskModal()">${ic('plus')}Add</button></div>`+tks.map(t=>`<div class="row bt row-sep"><div><b>${esc(t.title)}</b><div class="mut sm">Due ${esc(t.due)} · ${t.progress}%</div></div>${stPill(t.status)}</div>`).join(''):''}
      ${tab==='progress'?tks.map(t=>`<div class="row bt row-sep"><div><b>${esc(t.title)} (${t.progress}%)</b><div>${stPill(t.status)}</div></div><div class="row"><button class="btn s" onclick="api('/tasks/${t.id}/review',{method:'POST',body:JSON.stringify({decision:'approve'})}).then(u=>{Object.assign(S.tasks.find(i=>i.id==='${t.id}'),u);say('Approved');render()}).catch(e=>say(e.message))">Approve</button><button class="btn s g" onclick="api('/tasks/${t.id}/review',{method:'POST',body:JSON.stringify({decision:'request_changes'})}).then(u=>{Object.assign(S.tasks.find(i=>i.id==='${t.id}'),u);say('Requested changes');render()}).catch(e=>say(e.message))">Request changes</button><button class="btn s d" onclick="api('/tasks/${t.id}/review',{method:'POST',body:JSON.stringify({decision:'reject'})}).then(u=>{Object.assign(S.tasks.find(i=>i.id==='${t.id}'),u);say('Rejected');render()}).catch(e=>say(e.message))">Reject</button></div></div>`).join(''):''}
      ${tab==='tickets'?tcks.map(t=>`<div class="row bt row-sep"><div><b>${esc(t.title)}</b><div class="mut sm">${esc(t.id)}</div></div>${stPill(t.status)}</div>`).join(''):''}
      ${tab==='repository'?`<div>GitHub: <a href="${esc(tm.github)}" target="_blank">${esc(tm.github)}</a></div><div>Submission: ${stPill(tm.submission.status)}</div>`:''}
    </section></div>`;
  }
  return hdr('My<br>Teams',stat('users',teams.length,'Assigned teams'))+
  `<section class="card wrap"><table class="tt"><tr><th>Team</th><th>Dept</th><th>Milestone</th><th>Progress</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr>${teams.map(t=>`<tr class="h"><td data-label="Team"><b>${esc(t.id)} · ${esc(t.name)}</b></td><td data-label="Dept">${esc(t.dept)}</td><td data-label="Milestone">${esc(t.milestone)}</td><td data-label="Progress">${t.progress}%</td><td data-label="Status">${stPill(t.status)}</td><td data-label="Actions" class="r"><button class="btn s g" onclick="S.subView={type:'mteam',id:'${t.id}',tab:'members'};render()">Open</button></td></tr>`).join('')}</table></section>`;
}
export function openTicketCommentModal(tid){
  modal('Comment on '+tid,'',`<form class="stack" onsubmit="event.preventDefault();api('/tickets/${esc(tid)}/comments',{method:'POST',body:JSON.stringify({text:this.c.value})}).then(u=>{Object.assign(S.tickets.find(i=>i.id==='${esc(tid)}'),u);closeAll();say('Comment posted');render()}).catch(e=>say(e.message))"><textarea name="c" class="inp" required placeholder="Write a comment for the team..."></textarea><div class="fa"><button class="btn" type="submit">Post</button></div></form>`);
}
export function renderMentorTickets(){
  const ids=new Set(mentorTeams().map(t=>t.id)),list=S.tickets.filter(t=>ids.has(t.teamId));
  return hdr('Ticket<br>Queue',stat('inbox',list.length,'Tickets'))+`<div class="grid2">${list.map(t=>`<article class="card stack"><div class="row bt"><span class="mut sm">${esc(t.id)} · ${esc(t.teamId)}</span>${stPill(t.status)}</div><h3 class="title-sm">${esc(t.title)}</h3><p class="mut sm">${esc(t.desc)}</p><div class="row"><button class="btn s" onclick="api('/tickets/${t.id}/resolve',{method:'POST'}).then(u=>{Object.assign(S.tickets.find(i=>i.id==='${t.id}'),u);say('Resolved');render()}).catch(e=>say(e.message))">Resolve</button><button class="btn s d" onclick="api('/tickets/${t.id}/escalate',{method:'POST'}).then(u=>{Object.assign(S.tickets.find(i=>i.id==='${t.id}'),u);say('Escalated');render()}).catch(e=>say(e.message))">Escalate</button><button class="btn s g" onclick="openTicketCommentModal('${t.id}')">Comment</button></div></article>`).join('')}</div>`;
}
export function renderMentorSubmissions(){
  const teams=mentorTeams();
  return hdr('Submission<br>Reviews',stat('up',teams.length,'Teams'))+`<div class="grid2">${teams.map(t=>`<article class="card stack"><div class="row bt"><b>${esc(t.id)} · ${esc(t.name)}</b>${stPill(t.submission.status)}</div><div class="mut sm">${esc(t.submission.githubUrl||'No repository URL')}</div><div class="row"><button class="btn s" onclick="api('/submissions/${t.id}/review',{method:'POST',body:JSON.stringify({decision:'accept'})}).then(u=>{S.teams.find(x=>x.id==='${t.id}').submission=u;say('Accepted');render()}).catch(e=>say(e.message))">Accept</button><button class="btn s g" onclick="api('/submissions/${t.id}/review',{method:'POST',body:JSON.stringify({decision:'changes_requested'})}).then(u=>{S.teams.find(x=>x.id==='${t.id}').submission=u;say('Requested changes');render()}).catch(e=>say(e.message))">Request changes</button><button class="btn s d" onclick="api('/submissions/${t.id}/review',{method:'POST',body:JSON.stringify({decision:'reject'})}).then(u=>{S.teams.find(x=>x.id==='${t.id}').submission=u;say('Rejected');render()}).catch(e=>say(e.message))">Reject</button></div></article>`).join('')}</div>`;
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
  return hdr('Portal<br>Overview',stat('users',Number(ov.total_students).toLocaleString(),'Total students')+stat('folder',ov.total_teams,'Teams of 4')+stat('bolt',ov.open_tickets,'Open tickets','<span class="pill">'+ov.escalated_tickets+' escalated</span>')+stat('trophy',subRate+'%','Submission rate'),`<button class="btn" onclick="exportCsv('teams')">${ic('dl')}Export CSV</button>`)+`
  <div class="g-ov">
    <section class="card stack"><div class="ch"><h2>Teams by milestone</h2><span class="mut sm">${ov.at_risk_teams} at risk · ${ov.overdue_tasks} overdue tasks</span></div>
      <div class="seglist">${dist.map((m,i)=>`<i style="flex:${Math.max(m.pct,2)};background:${['#5BA8F0','#A8D83A','#F47F5E','#13171A'][i%4]}"></i>`).join('')}</div>
      ${dist.map(m=>`<div class="row bt"><span>${esc(m.name)} (${m.weight}%)</span><b>${m.n} teams · ${m.pct}%</b></div>`).join('')}
    </section>
    <section class="card stack"><div class="ch"><h2>Departments</h2></div>
      ${S.departments.map(d=>`<div class="lb"><span>•</span>${av(d.id,d.name)}<div><div class="row2"><span>${esc(d.name)}</span><span>${d.teams} teams</span></div><span class="mut sm">Head: ${esc(d.head)}</span></div></div>`).join('')}
    </section>
  </div>${renderDemoPurgeCard()}`;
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
    <div class="row"><button class="btn d" ${running?'disabled':''} onclick="${err?'runDemoPurge()':'confirmDemoPurge()'}">${running?'Cleaning up…':err?'Retry clean-up':'Clean up demo data'}</button></div></section>`;
}
export function confirmDemoPurge(){
  modal('Clean up demo data','This permanently deletes demo announcements, resources, notifications and audit entries left over from the old seed data. Real college data is never touched.',`<div class="fa"><button class="btn g" onclick="closeAll()">Cancel</button><button class="btn d" onclick="closeAll();runDemoPurge()">Delete demo data</button></div>`);
}
export function runDemoPurge(){
  if(S._purgeRunning) return;
  S._purgeRunning=true; S._purgeError=null; render();
  api('/admin/purge-demo-data',{method:'POST'}).then(async d=>{
    S._purgeRunning=false; S._purgeResult=d;
    await hydrateWorkspace(); render();
    say('Demo data cleaned up — '+d.total_deleted+' item(s) removed');
  }).catch(e=>{S._purgeRunning=false; S._purgeError=e.message||'Could not clean up demo data'; render(); say(S._purgeError);});
}
export function setAdmDept(v){S.adminStudentDept=v;S.adminStudentPage=1;S.adminStudents=null;render();}
export function setAdmYear(v){S.adminStudentYear=v;S.adminStudentPage=1;S.adminStudents=null;render();}
export function onAdminStudentSearch(v){
  clearTimeout(S._stuSearchT);
  S._stuSearchT=setTimeout(()=>{S.search=v;S.adminStudentPage=1;loadAdminStudents();},300);
}
export function loadAdminStudents(){
  const q=(S.search||'').trim(),dept=S.adminStudentDept,year=S.adminStudentYear,page=S.adminStudentPage,page_size=10;
  const paint=()=>{const el=$('#adm-student-list');if(el)el.innerHTML=renderAdminStudentList();};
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
  return hdr('Student<br>Directory',stat('users',S.adminStudentsTotal,'Students'),`<button class="btn g" onclick="openImportModal()">${ic('up')}Import CSV</button><button class="btn g" onclick="exportCsv('students')">${ic('dl')}Export</button><button class="btn" onclick="openAddStudentModal()">${ic('plus')}Add student</button>`)+
  `<div class="tb"><label class="srch">${ic('search')}<input id="adm-search" type="search" placeholder="Search name or ID…" value="${esc(S.search)}" oninput="onAdminStudentSearch(this.value)"></label>${dd('Dept',S.adminStudentDept,depts,'setAdmDept')}${dd('Year',yrLabel,years,'setAdmYear')}</div>`+
  `<div id="adm-student-list">${renderAdminStudentList()}</div>`;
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
  return hdr('Mentors &<br>Departments',stat('shield',S.mentors.length,'Mentors')+stat('folder',S.departments.length,'Departments'))+`
  <div class="grid2">
    <section class="card stack"><div class="ch"><h2>Mentors & workload</h2></div><div class="wrap"><table class="tt"><tr><th>Mentor</th><th>Dept</th><th>Workload</th><th>Tickets</th></tr>${S.mentors.map(m=>`<tr><td data-label="Mentor"><b>${esc(m.name)}</b></td><td data-label="Dept">${esc(m.dept)}</td><td data-label="Workload">${m.assignedTeams}/${m.maxTeams}</td><td data-label="Tickets">${m.openTickets}</td></tr>`).join('')}</table></div></section>
    <section class="card stack"><div class="ch"><h2>Departments & head assignment</h2></div>${S.departments.map(d=>`<div class="row bt row-sep"><div><b>${esc(d.id)} · ${esc(d.name)}</b><div class="mut sm">${d.teams} teams</div></div>${dd('Head',d.head,heads,`((v)=>setDeptHead('${d.id}',v))`)}</div>`).join('')}</section>
  </div>`;
}
export function renderAdminTeams(){
  return hdr('Teams<br>Management',stat('folder',S.teams.length,'Teams'),`<button class="btn" onclick="openCreateTeamModal()">${ic('plus')}Create team</button>`)+
  `<section class="card wrap"><table class="tt"><tr><th>Team</th><th>Dept</th><th>Mentor</th><th>Milestone</th><th>Progress</th><th>Status</th></tr>${S.teams.map(t=>`<tr class="h"><td data-label="Team"><b>${esc(t.id)} · ${esc(t.name)}</b></td><td data-label="Dept">${esc(t.dept)}</td><td data-label="Mentor">${esc(myMentor(t)?myMentor(t).name:'—')}</td><td data-label="Milestone">${esc(t.milestone)}</td><td data-label="Progress">${t.progress}%</td><td data-label="Status">${stPill(t.status)}</td></tr>`).join('')}</table></section>`;
}
export function openCreateTeamModal(){
  modal('Create team','Up to 4 students; duplicate team membership is blocked.',`<form class="stack" onsubmit="event.preventDefault();const sel=[...this.querySelectorAll('input[name=st]:checked')].map(x=>x.value);const err=$('#tm-err');if(!sel.length||sel.length>4){err.textContent='Select 1 to 4 students.';err.style.display='inline-block';return;}api('/teams',{method:'POST',body:JSON.stringify({name:this.name.value,dept:this.dept.value,mentorId:this.mnt.value,problemId:this.ps.value,student_ids:sel})}).then(async tm=>{await hydrateWorkspace();closeAll();say('Team '+tm.id+' created');render()}).catch(e=>{err.textContent=e.message;err.style.display='inline-block'})">
    <span id="tm-err" class="pill" style="display:none"></span>
    <div class="fl"><label class="lbl">Team name<input name="name" class="inp" required></label><label class="lbl">Department<select name="dept" class="inp">${S.departments.map(d=>`<option>${esc(d.id)}</option>`).join('')}</select></label><label class="lbl">Mentor<select name="mnt" class="inp">${S.mentors.map(m=>`<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select></label><label class="lbl">Problem<select name="ps" class="inp">${S.problems.map(p=>`<option value="${p.id}">${esc(p.title)}</option>`).join('')}</select></label></div>
    <div><span class="lbl">Select up to 4 students (first = Leader)</span><div class="grid2 mt-6">${S.students.map(s=>`<label class="row sm"><input type="checkbox" name="st" value="${s.id}"> ${esc(s.name)} ${s.teamId?'('+esc(s.teamId)+')':'(Free)'}</label>`).join('')}</div></div>
    <div class="fa"><button class="btn" type="submit">Create team</button></div>
  </form>`);
}
export function renderAdminProblems(){
  return hdr('Problem<br>Statements',stat('doc',S.problems.length,'Statements'),`<button class="btn" onclick="openProblemModal()">${ic('plus')}New problem</button>`)+
  `<div class="grid2">${S.problems.map(p=>`<article class="card stack"><div class="row bt"><b>${esc(p.id)} · ${esc(p.title)}</b><button class="btn s g" onclick="openProblemModal('${p.id}')">Edit</button></div><p class="mut sm">${esc(p.problem)}</p><div class="sm">Target: ${esc(p.target)}</div></article>`).join('')}</div>`;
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
  return hdr('Progress<br>Monitoring',stat('bolt',S.teams.filter(t=>t.status==='At risk').length,'At-risk teams','<span class="pill">Flagged</span>')+stat('pie',w+'%','Milestone weight sum'))+`
  <div class="stack">
    <section class="card stack"><div class="ch"><h2>Milestone weight settings</h2><span class="pill ${w===100?'g':''}">Total: ${w}%</span></div>
      <div class="grid2">${S.milestones.map((m,i)=>`<label class="lbl">${esc(m.name)}<input type="number" class="inp" value="${m.weight}" onchange="S.milestones[${i}].weight=+this.value;render()"></label>`).join('')}</div>
      <div><button class="btn s" onclick="api('/milestones',{method:'PUT',body:JSON.stringify({milestones:S.milestones})}).then(()=>say('Weights saved')).catch(e=>say(e.message))">Save weights</button></div>
    </section>
    <section class="card stack"><div class="ch"><h2>Overdue & At-Risk Flags</h2></div>
      ${S.teams.filter(t=>t.status==='At risk').map(t=>`<div class="row bt row-sep"><div><b>${esc(t.id)} · ${esc(t.name)}</b><div class="mut sm">${esc(t.milestone)} · ${t.progress}%</div></div>${stPill('At risk')}</div>`).join('')}
      ${S.tasks.filter(t=>t.status==='Overdue').map(t=>`<div class="row bt row-sep"><div><b>${esc(t.id)} · ${esc(t.title)}</b><div class="mut sm">Team ${esc(t.teamId)} · Due ${esc(t.due)}</div></div>${stPill('Overdue')}</div>`).join('')}
    </section>
  </div>`;
}
export function setTckAssignee(tid,name){api(`/tickets/${tid}/reassign`,{method:'POST',body:JSON.stringify({assignedTo:name})}).then(u=>{Object.assign(S.tickets.find(x=>x.id===tid),u);say('Reassigned');render()}).catch(e=>say(e.message));}
export function renderAdminTickets(){
  const assignees=[...new Set([...S.mentors.map(m=>m.name),...S.departments.map(d=>d.head).filter(Boolean)])];
  return hdr('Ticket<br>Administration',stat('inbox',S.tickets.length,'All tickets'))+`
  <div class="grid2">${S.tickets.map(t=>`<article class="card stack"><div class="row bt"><b>${esc(t.id)} · ${esc(t.title)}</b>${stPill(t.status)}</div><div class="mut sm">Team ${esc(t.teamId)} · Assigned: ${esc(t.assignedTo)}</div><div class="row">${dd('Assignee',t.assignedTo,assignees,`((v)=>setTckAssignee('${t.id}',v))`)}<button class="btn s d" onclick="api('/tickets/${t.id}/escalate',{method:'POST'}).then(u=>{Object.assign(S.tickets.find(x=>x.id==='${t.id}'),u);say('Escalated');render()}).catch(e=>say(e.message))">Escalate</button></div></article>`).join('')}</div>`;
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
  return hdr('File<br>Uploads',stat('folder',list.length,'Files in this session'))+`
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
  return hdr('Resources &<br>Announcements',stat('bell',S.announcements.length,'Announcements'),`<button class="btn" onclick="openNewAnnouncementModal()">${ic('plus')}New announcement</button>`)+
  `<div class="stack"><section class="card stack">${S.announcements.map(a=>`<div class="act">${av('AN')}<div><b>${esc(a.title)}</b> <span class="tag">${esc(a.audience)}</span><span class="mut sm">${esc(a.body)}</span></div></div>`).join('')}</section><section class="card stack"><div class="ch"><h2>Uploads</h2><button class="btn s g" onclick="go('uploads')">Open uploads</button></div><p class="mut sm">File uploads with download links. Open the Uploads page to list, download, and delete files.</p></section>${renderResources(true)}</div>`;
}
export function renderAdminSubmissions(){
  return hdr('Submission<br>Tracking',stat('up',S.teams.length,'Teams'))+`<section class="card wrap"><table class="tt"><tr><th>Team</th><th>GitHub</th><th>APK</th><th>AAB</th><th>Docs</th><th>Status</th></tr>${S.teams.map(t=>`<tr><td data-label="Team"><b>${esc(t.id)} · ${esc(t.name)}</b></td><td data-label="GitHub">${t.submission.source?'Yes':'No'}</td><td data-label="APK">${t.submission.apk?'Yes':'No'}</td><td data-label="AAB">${t.submission.aab?'Yes':'No'}</td><td data-label="Docs">${t.submission.docs?'Yes':'No'}</td><td data-label="Status">${stPill(t.submission.status)}</td></tr>`).join('')}</table></section>`;
}
export function renderReportsAndAudit(dept=null){
  return hdr(`${dept?dept+' ':''}Reports<br>& Audit Log`,stat('bars',S.auditLogs.length,'Audit entries'),`<button class="btn g" onclick="exportCsv('teams')">${ic('dl')}Teams CSV</button><button class="btn" onclick="exportCsv('students')">${ic('dl')}Students CSV</button>`)+
  `<section class="card wrap"><table class="tt"><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Entity</th><th>Summary</th></tr>${S.auditLogs.map(l=>`<tr><td data-label="Timestamp">${esc(l.at)}</td><td data-label="Actor"><b>${esc(l.actor)}</b></td><td data-label="Action"><span class="tag">${esc(l.action)}</span></td><td data-label="Entity">${esc(l.entity)}</td><td data-label="Summary" class="mut sm">${esc(l.summary)}</td></tr>`).join('')}</table></section>`;
}
export function renderAdminSettings(){
  return hdr('Portal<br>Settings',stat('gear','4 roles','Student, Mentor, HOD, Admin'))+`
  <section class="card narrow"><form class="stack" onsubmit="event.preventDefault();const p={allowedTypes:this.ft.value,maxUploadMb:+this.mb.value,teamSize:+this.ts.value};api('/settings',{method:'PUT',body:JSON.stringify(p)}).then(s=>{S.settings=s;say('Settings saved')}).catch(e=>say(e.message))">
    <label class="lbl">Allowed file types<input name="ft" class="inp" value="${esc(S.settings.allowedTypes)}"></label>
    <div class="fl"><label class="lbl">Max upload (MB)<input name="mb" type="number" class="inp" value="${S.settings.maxUploadMb}"></label><label class="lbl">Team size<input name="ts" type="number" class="inp" value="${S.settings.teamSize}"></label></div>
    <div class="fa"><button class="btn" type="submit">Save settings</button></div>
  </form></section>`;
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
  return hdr(`${esc(dept)}<br>Department`,stat('folder',teams.length,`${dept} Teams`)+stat('users',mentors.length,`${dept} Mentors`)+stat('bolt',escT.length,'Escalated tickets','<span class="pill">Action</span>'),`<button class="btn" onclick="exportCsv('teams')">${ic('dl')}Export ${esc(dept)} CSV</button>`)+`
  <div class="grid2">
    <section class="card wrap"><div class="ch"><h2>${esc(dept)} Teams & Progress</h2></div><table class="tt"><tr><th>Team</th><th>Mentor</th><th>Milestone</th><th>Progress</th><th>Status</th></tr>${teams.map(t=>`<tr><td data-label="Team"><b>${esc(t.id)} · ${esc(t.name)}</b></td><td data-label="Mentor">${esc(myMentor(t)?myMentor(t).name:'—')}</td><td data-label="Milestone">${esc(t.milestone)}</td><td data-label="Progress">${t.progress}%</td><td data-label="Status">${stPill(t.status)}</td></tr>`).join('')}</table></section>
    <section class="card stack"><div class="ch"><h2>Escalated Tickets</h2></div>${escT.map(t=>`<div class="row bt row-sep"><div><b>${esc(t.id)} · ${esc(t.title)}</b><div class="mut sm">${esc(t.desc)}</div></div><div class="row"><button class="btn s g" onclick="reassignEscalatedTicket('${t.id}')">Reassign</button><button class="btn s" onclick="api('/tickets/${t.id}/resolve',{method:'POST'}).then(u=>{Object.assign(S.tickets.find(x=>x.id==='${t.id}'),u);say('Resolved');render()}).catch(e=>say(e.message))">Resolve</button></div></div>`).join('')||'<div class="empty sm">No escalated tickets.</div>'}</section>
  </div>`;
}

/* ==================== SHELL & NAVIGATION ==================== */
export function navItemsForRole(role){
  if(role==='student') return [['home','Home','home'],['tasks','Tasks','task'],['tickets','Tickets','bolt'],['resources','Resources','folder'],['more','More','dots']];
  if(role==='mentor') return [['dashboard','Dashboard','bars'],['mentor_teams','My Teams','users'],['mentor_tickets','Tickets','bolt'],['resources','Resources','folder'],['mentor_submissions','Submissions','up'],['uploads','Uploads','up']];
  if(role==='department_head') return [['dept_overview','Overview','bars'],['dept_teams','Teams','users'],['dept_reports','Reports','dl']];
  return [['overview','Overview','bars'],['adm_students','Students','users'],['adm_mentors','Mentors','shield'],['adm_teams','Teams','folder'],['adm_problems','Problems','doc'],['adm_monitoring','Monitoring','trend'],['adm_tickets','Tickets','bolt'],['adm_content','Content','bell'],['uploads','Uploads','up'],['adm_submissions','Submissions','up'],['adm_reports','Reports','dl'],['adm_settings','Settings','gear']];
}
export function go(r){S.route=r;S.subView=null;closeAll();render();scrollTo(0,0);}
export function renderRoute(){
  const r=S.route;
  if(r==='home') return renderStudentHome();
  if(r==='team') return renderStudentTeam();
  if(r==='brief') return renderStudentBrief();
  if(r==='profile') return renderStudentProfile();
  if(r==='tasks') return renderStudentTasks();
  if(r==='tickets') return renderStudentTickets();
  if(r==='resources') return renderResources(S.user.role==='mentor');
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
  root.innerHTML=`
  <header class="hd">
    <a class="logo" href="#" onclick="event.preventDefault();go('${items[0][0]}')"><i>${ic('sun')}</i>mdcp</a>
    <nav class="nav" aria-label="Main">
      ${items.map(([id,lbl])=>`<button class="${S.route===id?'on':''}" onclick="go('${id}')">${esc(lbl)}</button>`).join('')}
    </nav>
    <div class="acts">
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
    <button data-r="dl" data-tip="Export CSV" data-label="Export" aria-label="Export CSV">${ic('dl')}</button>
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
    d.innerHTML=`<button class="ib" onclick="$('.drawer')?.remove()" class="drawer-x" aria-label="Close">${ic('x')}</button><h2 class="title-lg">Activity</h2><p class="mut drawer-sub">Recent portal actions, newest first.</p>${S.auditLogs.map(l=>`<div class="act">${av(ini(l.actor))}<div><b>${esc(l.actor)}</b> ${esc(l.action)} · ${esc(l.entity)}<span class="mut sm">${esc(l.summary)} · ${esc(l.at)}</span></div></div>`).join('')}`;
    document.body.append(d);window.__motionOnDrawer?.(d);return; // motion hook (#09 drawer slide, #07 X morph)
  }
  if(c('#bBell')){
    const p=pop(`<div class="ch"><b>Notifications</b><button class="btn s g" id="mar">Mark all read</button></div>${S.notifications.map(n=>`<button class="nt" onclick="go('notifications')">${ic('bell')}<span>${esc(n.text)}<small>${esc(n.time)}</small></span>${n.unread?'<i class="dot"></i>':''}</button>`).join('')}`,c('#bBell'));
    if(innerWidth>=760){p.style.width='380px';p.style.left=Math.max(12,innerWidth-400)+'px'}
    $('#mar').onclick=()=>{api('/notifications/read-all',{method:'POST'}).catch(()=>{});S.notifications.forEach(n=>n.unread=false);render();say('All notifications marked read')};return;
  }
  if(c('#bMe')){
    const th=S.theme;
    pop(`<div class="pop-head"><b>${esc(S.user.name)}</b><div class="mut sm">${esc(S.user.role.replace('_',' '))}</div></div><hr>
      <div class="pop-head"><b>Quick actions</b></div>
      <button class="mi" onclick="closeAll();palette()">${ic('search')}Search</button>
      <button class="mi" onclick="closeAll();go(S.user.role==='student'?'tickets':'mentor_tickets');if(S.user.role==='student')openCreateTicketModal()">${ic('bolt')}New ticket</button>
      <button class="mi" onclick="closeAll();go(S.user.role==='student'?'team':S.user.role==='mentor'?'mentor_teams':'overview')">${ic('users')}My team / Overview</button>
      <button class="mi" onclick="closeAll();exportCsv('teams')">${ic('dl')}Export CSV</button>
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
    else if(r==='plus')pop(`<button class="mi" onclick="go('tickets');openCreateTicketModal()">${ic('bolt')}New ticket</button><button class="mi" onclick="go('adm_teams');openCreateTeamModal()">${ic('folder')}New team</button>`,x,'r');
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
      try{
        const fd=new FormData();fd.append('file',file);
        const res=await api('/students/import/preview',{method:'POST',body:fd});
        S.importPreview=res;
        openImportStep2(res);
        return;
      }catch(err){say(err.message);return;}
    }
    say(`Loaded ${file.name} (${kb} KB)`); openImportStep2(); return;
  }
  if(kind==='upload'){
    if(!S.token){say('Sign in to upload files.');return;}
    try{
      const fd=new FormData();fd.append('file',file);
      const rec=await api('/uploads',{method:'POST',body:fd});
      const realUrl=rec&&rec.url&&String(rec.url).startsWith('/api/v1/uploads/')?rec.url:null;
      if(realUrl&&rec.id){S.uploads=[rec,...(S.uploads||[])];say(`Uploaded ${file.name} (${kb} KB)`);}
      else say(`Selected ${file.name} (${kb} KB) — backend did not return a download URL`);
      if(S.route==='uploads')render();
    }catch(err){say(err.message);}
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
  try{
    const fd=new FormData();fd.append('file',file);
    uploaded=await api('/uploads',{method:'POST',body:fd});
  }catch(err){say(err.message);return;}
  const realUrl=uploaded&&uploaded.url&&String(uploaded.url).startsWith('/api/v1/uploads/')?uploaded.url:null;
  if(kind==='task'||kind==='ticket'){
    const form=dz.closest('form');
    const inp=form?.querySelector(kind==='task'?'input[name=ev]':'input[name=img]');
    if(inp)inp.value=realUrl||file.name;
  }
  const lbl=dz.querySelector('div');
  if(lbl)lbl.innerHTML=realUrl?`Attached: <a href="${esc(realUrl)}" target="_blank" rel="noopener">${esc(file.name)}</a> (${kb} KB)`:`Attached: ${esc(file.name)} (${kb} KB)`;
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

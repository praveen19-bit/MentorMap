/* Legacy UX-enhancement script (was <script id="ux-js"> in the single
   file). Runs after the first render, exactly as before: landing page,
   milestone stepper, table sorting, password toggles, footer. */
import { S, $, $$, esc, ic, stPill } from './state.js';
import { myTeam } from './views.js';


const _t=window.theme;
window.theme=function(t){_t(t);try{localStorage.setItem('mdcp-theme',t)}catch(e){}};
let sv='system';try{sv=localStorage.getItem('mdcp-theme')||'system'}catch(e){}
window.theme(sv);
window.MDCP_showLand=land;
function land(){
 if($('#land'))return;
 const d=document.createElement('div');d.id='land';
 d.innerHTML=`<header class="l-top"><div class="logo"><i>${ic('sun')}</i>mdcp</div><button class="btn s" data-go>Sign in</button></header>
<main><section class="l-hero"><div><h1>From first wireframe to a working app, in one portal.</h1><p>MDCP keeps student teams, mentors and department heads on the same page: tasks, support tickets, submissions and milestone reviews.</p><button class="btn" data-go>Sign in</button></div>
<div class="card stack"><h2 class="title-md">Milestones</h2>${S.milestones.length?`<ol class="stp">${S.milestones.map(m=>`<li>${esc(m.name)}<small>${m.weight}% weight</small></li>`).join('')}</ol>`:'<p class="mut sm">Sign in to see the current milestones.</p>'}</div></section>
<section class="l-roles" aria-label="Portal roles">${[['Students','Track tasks, raise tickets and submit your APK.'],['Mentors','Review progress and unblock your teams.'],['Department heads','See every team in your department.'],['Admins','Manage teams, content and reports.']].map(r=>`<div class="card stack"><h3>${r[0]}</h3><p class="mut">${r[1]}</p></div>`).join('')}</section></main>
<footer class="ft l-foot"><span>MDCP · Mobile Development Coordination Portal</span></footer>`;
 document.body.append(d);
 d.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>{d.remove();$('input[name=email]')?.focus()});
}
function fix(){
 const app=$('#app'),au=document.body.classList.contains('is-auth'),u=S.user,r=S.route;
 $$('.rail button').forEach(b=>{const L={search:'Search',plus:'Create',star:'Team',cal:'Dates',dl:'Export',moon:'Theme'};if(L[b.dataset.r])b.dataset.label=L[b.dataset.r]});
 const aw=$('.auth-wrap');
 if(aw){if(!$('#land'))aw.setAttribute('role','main');else aw.removeAttribute('role');if(!aw.querySelector('h1'))aw.insertAdjacentHTML('afterbegin','<h1 class="sr-only">Sign in to MDCP</h1>');if(!aw.querySelector('.brand'))aw.insertAdjacentHTML('afterbegin',`<div class="brand"><div class="logo"><i>${ic('sun')}</i>mdcp</div><h2>Ship your college mobile app, milestone by milestone.</h2><p>Tasks, tickets and submissions for students, mentors and department heads.</p>${S.milestones.length?`<ol class="stp">${S.milestones.map(m=>`<li>${esc(m.name)}</li>`).join('')}</ol>`:''}</div>`);}
 $$('input[type=password]').forEach(i=>{if(i.parentElement.classList.contains('pw'))return;const w=document.createElement('span');w.className='pw';i.before(w);w.append(i);const b=document.createElement('button');b.type='button';b.textContent='Show';b.setAttribute('aria-label','Show password');b.onclick=()=>{const s=i.type==='password';i.type=s?'text':'password';b.textContent=s?'Hide':'Show'};w.append(b)});
 $$('.st:not([data-g])').forEach(p=>{p.dataset.g=1;const i=p.querySelector('i');if(!i)return;const t=p.textContent.toLowerCase(),e=document.createElement('em');e.className='gl';e.textContent=/complet|approv|accept|resolv|closed|active/.test(t)?'✓':/overdue|escalat|reject|missing|high/.test(t)?'!':'•';e.dataset.tone=/complet|approv|accept|resolv|closed|active/.test(t)?'ok':/overdue|escalat|reject|missing|high/.test(t)?'bad':/at risk|pending|changes|in progress|submitted|review/.test(t)?'warn':'info';i.replaceWith(e)});
 $$('.wrap').forEach(w=>{if(!w.hasAttribute('tabindex'))w.setAttribute('tabindex','0');if(!w.hasAttribute('aria-label'))w.setAttribute('aria-label','Scrollable table')});
 $$('table.tt:not([data-s])').forEach(t=>{t.dataset.s=1;const hs=[...t.querySelectorAll('th')].map(h=>h.textContent.trim());
  t.querySelectorAll('tr').forEach(r=>[...r.children].forEach((c,i)=>{if(c.tagName==='TD')c.dataset.label=hs[i]||''}));
  t.querySelectorAll('th').forEach((h,i)=>{if(!h.textContent.trim())return;h.title='Sort';h.onclick=()=>{const rows=[...t.querySelectorAll('tr')].filter(r=>!r.querySelector('th')),d=h.dataset.d==='1'?-1:1;h.dataset.d=d===1?'1':'-1';const v=r=>r.children[i]?.textContent.trim()||'';rows.sort((a,b)=>d*v(a).localeCompare(v(b),undefined,{numeric:true}));rows.forEach(r=>r.parentElement.append(r))}})});
 const m=$('.mod');if(m&&!m.dataset.f){m.dataset.f=1;(m.querySelector('input,select,textarea')||m.querySelector('button'))?.focus()}
 if(au||!u||!app)return;
 const ins=(k,h)=>{if(app.querySelector('[data-ux='+k+']'))return;const e=document.createElement('div');e.dataset.ux=k;e.innerHTML=h;const t=app.querySelector('.top');t?t.after(e):app.prepend(e)};
 if(r==='home'&&u.role==='student'){const t=myTeam();if(!t)return;const ix=S.milestones.findIndex(x=>x.name===t.milestone);
  ins('stp',`<section class="card stack"><div class="ch"><h2>Your milestones</h2><span class="pill g">${t.progress}% overall</span></div><div class="progress"><i style="width:${t.progress}%"></i></div><ol class="stp">${S.milestones.map((x,i)=>`<li class="${i<ix?'done':i===ix?'now':''}">${esc(x.name)}<small>${x.weight}%${i===ix?' · current':''}</small></li>`).join('')}</ol></section>`)}
 if(r==='dashboard'&&u.role==='mentor'){const ids=S.teams.filter(t=>t.mentorId===u.id).map(t=>t.id),od=S.tasks.filter(t=>ids.includes(t.teamId)&&t.status==='Overdue'),tk=S.tickets.filter(t=>ids.includes(t.teamId)&&/open|escalated/i.test(t.status));
  ins('att',`<section class="card stack"><div class="ch"><h2>Needs attention</h2></div>${od.length+tk.length?od.map(t=>`<div class="row bt"><span>${esc(t.title)}</span>${stPill('Overdue')}</div>`).join('')+tk.map(t=>`<div class="row bt"><span>${esc(t.title)}</span>${stPill(t.status)}</div>`).join(''):'<p class="mut">All clear. No overdue tasks or open tickets.</p>'}</section>`)}
 if(r==='overview'||r==='dept_overview'){const tm=r==='overview'?S.teams:S.teams.filter(t=>t.dept===u.dept),ids=tm.map(t=>t.id),tk=S.tickets.filter(t=>r==='overview'||ids.includes(t.teamId)),sts=[...new Set(tk.map(t=>t.status))],b=(l,v,mx,s='')=>`<div class="chart-row"><span title="${esc(l)}">${esc(l)}</span><i><b style="width:${mx?v/mx*100:0}%"></b></i><b>${v}${s}</b></div>`;
  const limit=12,shown=tm.slice(0,limit),extra=tm.length-shown.length;
  ins('ch',`<div class="charts"><section class="card"><div class="ch"><h2>Progress by team</h2>${extra>0?`<span class="mut sm">Showing ${shown.length} of ${tm.length}</span>`:''}</div>${shown.map(t=>b(t.name,t.progress,100,'%')).join('')}${extra>0?`<div class="row bt mt-12"><span class="mut sm">+${extra} more teams</span><button class="btn s g" onclick="go('${r==='overview'?'adm_teams':'dept_teams'}')">View all teams</button></div>`:''}</section><section class="card"><div class="ch"><h2>Tickets by status</h2></div>${sts.map(s=>b(s,tk.filter(t=>t.status===s).length,tk.length)).join('')||'<p class="mut">No tickets.</p>'}</section></div>`)}
 const sh=$('#shell');if(sh&&!sh.querySelector('.ft'))sh.insertAdjacentHTML('beforeend',`<footer class="ft"><span class="ft-brand"><span class="tag">MDCP v1.0</span><span>Mobile Development Coordination Portal</span></span><button class="ft-help" onclick="say('Help: contact your mentor or portal admin')"><span class="ft-help-q">?</span>Need help?</button></footer>`);
}
document.addEventListener('keydown',e=>{if(e.key!=='Tab')return;const m=$('.mod');if(!m)return;const f=$$('button,input,select,textarea,a[href]',m).filter(x=>!x.disabled&&x.offsetParent);if(!f.length)return;const a=f[0],z=f[f.length-1];if(e.shiftKey&&document.activeElement===a){e.preventDefault();z.focus()}else if(!e.shiftKey&&document.activeElement===z){e.preventDefault();a.focus()}});
let q;new MutationObserver(()=>{cancelAnimationFrame(q);q=requestAnimationFrame(fix)}).observe(document.body,{childList:true,subtree:true});
fix();if(S.authMode!=='app')land();


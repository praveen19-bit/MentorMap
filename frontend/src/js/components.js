/* Overlays & helpers: toasts, popovers, modals, theme, CSV export, palette.
   Moved verbatim from frontend/index.html (lines 667-719). */
import { S, $, $$, esc, ic } from './state.js';

/* ==================== OVERLAYS & HELPERS ==================== */
export function say(t,undo,kind){
  $('.toast')?.remove();
  const e=document.createElement('div');
  const isErr=kind==='error'||(!undo&&/\b(not authorized|do not have access|failed|error|invalid|unable|missing|blocked|required|not found|cannot)\b/i.test(String(t||'')));
  e.className='toast'+(isErr?' err':'');e.setAttribute('role',isErr?'alert':'status');
  e.innerHTML=`${ic(isErr?'bolt':'check')}<span>${esc(t)}</span>${undo?'<button>Undo</button>':''}`;
  document.body.append(e);
  if(undo)e.querySelector('button').onclick=()=>{undo();e.remove()};
  setTimeout(()=>e.remove(),4200);
}
export function closeAll(){$('#ov').innerHTML='';$$('.pop').forEach(p=>p.remove());$$('.rail button.on').forEach(b=>b.classList.remove('on'))}
export function pop(html,anchor,side){
  closeAll();
  const e=document.createElement('div');e.className='pop';e.innerHTML=html;document.body.append(e);
  const r=anchor.getBoundingClientRect();e.style.position='fixed';
  if(innerWidth<760){e.style.left='12px';e.style.right='12px';e.style.minWidth='0';if(side==='r')e.style.bottom='88px';else{const hd=$('.hd');const anchorBottom=hd?Math.max(r.bottom,hd.getBoundingClientRect().bottom):r.bottom;e.style.top=(anchorBottom+8)+'px';}anchor.classList.add('on');return e}
  if(side==='r'){e.style.left=(r.right+12)+'px';e.style.top=Math.min(r.top,innerHeight-e.offsetHeight-12)+'px'}
  else{e.style.top=(r.bottom+10)+'px';e.style.left=Math.max(12,r.right-e.offsetWidth)+'px'}
  anchor.classList.add('on');return e;
}
export function modal(title,sub,html){
  closeAll();
  $('#ov').innerHTML=`<div class="scrim" role="dialog" aria-modal="true" onclick="if(event.target===this)closeAll()"><div class="mod"><button class="ib x" onclick="closeAll()" aria-label="Close">${ic('x')}</button><h2>${esc(title)}</h2>${sub?`<p>${esc(sub)}</p>`:''}${html}</div></div>`;
  window.__motionOnModal?.(document.querySelector('.mod')); // motion hook (#09 slide direction, #07 X morph)
  return $('.mod');
}
export function theme(t){
  S.theme=t;
  document.documentElement.dataset.theme=t==='system'?(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'):t;
  const mb=$('[data-r=moon]');
  if(mb)mb.innerHTML=ic(document.documentElement.dataset.theme==='dark'?'sun':'moon');
}
/* Download a file from the backend (CSV export, backup JSON, …) with the
   caller's auth token, using the filename the server suggests. */
export async function downloadFile(path,fallbackName){
  const headers={};
  if(S.token)headers['Authorization']='Bearer '+S.token;
  const res=await fetch('/api/v1'+path,{credentials:'include',headers});
  if(!res.ok){
    let msg='Download failed ('+res.status+')';
    try{const d=await res.json();if(d.detail)msg=d.detail;}catch(_){}
    throw new Error(msg);
  }
  const blob=await res.blob();
  const cd=res.headers.get('Content-Disposition')||'';
  const m=/filename="?([^";]+)"?/.exec(cd);
  const name=m?m[1]:fallbackName;
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  return name;
}
/* Every export is a server-side CSV of the currently filtered view —
   never built client-side from in-memory state. include_phone is
   admin-only and logged server-side; it defaults off. */
export async function exportCsv(kind){
  const params=new URLSearchParams();
  if(S.exportIncludePhone)params.set('include_phone','true');
  let path;
  if(kind==='students'){
    if((S.search||'').trim())params.set('q',S.search.trim());
    if(S.adminStudentDept&&S.adminStudentDept!=='All')params.set('dept',S.adminStudentDept);
    if(S.adminStudentYear&&S.adminStudentYear!=='All')params.set('year',S.adminStudentYear);
    path='/students/export';
  }
  else if(kind==='teams') path='/reports/teams/export';
  else if(kind==='mentors') path='/admin/export/mentors';
  else if(kind==='tickets') path='/admin/export/tickets';
  else if(kind==='submissions') path='/admin/export/submissions';
  else {say('Unknown export: '+kind);return;}
  const qs=params.toString();
  try{
    const name=await downloadFile(path+(qs?'?'+qs:''),`mdcp-${kind}.csv`);
    say('Exported '+name);
  }catch(e){say(e.message||'Export failed');}
}
export function palette(){
  const m=modal('Search','Students, teams, tasks, and tickets. Press Esc to close.',`<label class="srch">${ic('search')}<input id="ps" placeholder="Search MDCP…" aria-label="Search MDCP"></label><div id="pr" class="mt-12"></div>`);
  const inp=$('#ps');inp.focus();
  const go=()=>{
    const q=inp.value.toLowerCase().trim();
    const res=!q?[]:[
      ...S.teams.filter(t=>(t.id+t.name).toLowerCase().includes(q)).map(t=>['Team',`${t.id} · ${t.name}`,S.user.role==='student'?'team':S.user.role==='mentor'?'mentor_teams':'adm_teams']),
      ...S.students.filter(s=>(s.name+s.id).toLowerCase().includes(q)).map(s=>['Student',`${s.name} · ${s.id}`,S.user.role==='admin'?'adm_students':'home']),
      ...S.tickets.filter(t=>(t.id+t.title).toLowerCase().includes(q)).map(t=>['Ticket',`${t.id} · ${t.title}`,S.user.role==='student'?'tickets':S.user.role==='mentor'?'mentor_tickets':'adm_tickets']),
    ].slice(0,8);
    $('#pr').innerHTML=q?(res.map(x=>`<button class="mi" onclick="closeAll();go('${x[2]}')"><span class="tag">${x[0]}</span><span>${esc(x[1])}</span></button>`).join('')||'<div class="empty">No results found.</div>'):'<div class="empty sm">Start typing to search…</div>';
  };
  inp.oninput=go;go();
}

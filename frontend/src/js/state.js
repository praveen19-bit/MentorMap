/* Shared state and pure template helpers.
   Collections start EMPTY and are hydrated from the real backend
   (/api/v1/bootstrap) after sign-in — no seed or fallback data lives here.
   Moved verbatim from the single-file frontend/index.html (lines 505-665).
   No imports: every other module depends on this one. */

export const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const I={
  search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  star:'<path d="m12 3 2.7 6 6.3.6-4.8 4.2 1.5 6.2-5.7-3.3L6.3 20l1.5-6.2L3 9.6 9.3 9z"/>',
  cal:'<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5"/>',
  moon:'<path d="M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10z"/>',
  inbox:'<path d="M4 13l2-8h12l2 8v6H4zM4 13h5l1 2h4l1-2h5"/>',
  bell:'<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
  trophy:'<path d="M8 4h8v6a4 4 0 0 1-8 0zM8 6H4v2a3 3 0 0 0 4 3M16 6h4v2a3 3 0 0 1-4 3M12 14v4M8 20h8"/>',
  bars:'<path d="M6 20v-6M12 20V6M18 20v-9"/>',
  pie:'<circle cx="12" cy="12" r="8"/><path d="M12 4v8h8"/>',
  users:'<circle cx="9" cy="9" r="3"/><path d="M3 20a6 6 0 0 1 12 0M16 6a3 3 0 0 1 0 6M17 14a5 5 0 0 1 4 5"/>',
  clock:'<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  check:'<path d="m5 12 5 5 9-10"/>',
  folder:'<path d="M3 7h6l2 2h10v10H3z"/>',
  arr:'<path d="M7 17 17 7M8 7h9v9"/>',
  dots:'<circle cx="6" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18" cy="12" r="1.2"/>',
  dl:'<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
  up:'<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  x:'<path d="M6 6l12 12M18 6 6 18"/>',
  bolt:'<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>',
  trend:'<path d="m4 16 5-5 4 4 7-8"/>',
  task:'<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 15l2 2 4-4"/>',
  user:'<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  gear:'<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2 2M16.4 16.4l2 2M5.6 18.4l2-2M16.4 7.6l2-2"/>',
  cmd:'<path d="M9 9V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z"/>',
  redo:'<path d="M20 12a8 8 0 1 1-3-6.2M20 4v5h-5"/>',
  doc:'<path d="M7 3h8l4 4v14H7zM10 11h6M10 15h6"/>',
  shield:'<path d="M12 3 4 6v6c0 5 3.5 8.5 8 9 4.5-.5 8-4 8-9V6z"/>',
};
export const ic=n=>`<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${I[n]||''}</svg>`;
export const AC=['#CDE4F6','#E9E2CF','#F7D3C6','#E2EFBD','#F9CDBE'];
export const av=(k,title='')=>`<span class="av" style="background:${AC[(k.charCodeAt(0)+(k.charCodeAt(1)||0))%5]};color:#13171A" title="${esc(title||k)}">${esc(k)}</span>`;
export const ini=n=>n.split(/\s+/).map(w=>w[0]).slice(0,2).join('').toUpperCase();
export const rb=(i,c='')=>`<span class="rb ${c}">${ic(i)}</span>`;
export const stat=(i,v,l,pill='')=>`<div class="stat">${rb(i)}<div><b>${v}${pill}</b><span>${l}</span></div></div>`;
export const hdr=(t,stats,extra='')=>`<div class="top"><h1>${t}</h1>${stats}<span class="sp"></span>${extra}</div>`;
export const ring=(p,s,c,txt,w=18,rbv)=>`<div class="ring" style="--p:${p};--s:${s}px;--c:${c};--w:${w}px;${rbv?'--rb:'+rbv:''}"><div>${txt}</div></div>`;
export function stPill(st){
  const s=String(st).toLowerCase();
  const c=['completed','approved','accepted','resolved','closed','active'].includes(s)?'#2E8B33':['in progress','pending review','submitted','reviewed','changes requested','at risk'].includes(s)?'#6E4700':['overdue','escalated','rejected','missing','high'].includes(s)?'#F47F5E':'#5BA8F0';
  return `<span class="st"><i style="background:${c}"></i>${esc(st)}</span>`;
}
export function dd(label,value,opts,onSelect){
  return `<div class="dd"><button type="button" class="dd-btn" aria-haspopup="listbox" aria-expanded="false">${label?`<span class="mut">${esc(label)}:</span> `:''}<b>${esc(value)}</b><svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></button><div class="dd-menu" role="listbox">${opts.map(o=>{const v=typeof o==='object'?o.v:o,t=typeof o==='object'?o.t:o;return `<button type="button" class="dd-opt ${v===value||t===value?'on':''}" onclick="${onSelect}('${esc(v)}')"><span>${esc(t)}</span>${v===value||t===value?'<span>✓</span>':''}</button>`;}).join('')}</div></div>`;
}
export function stateControls(key){
  const cur=S.uiState[key]||'data';
  return `<div class="seg" data-ui="${key}">${['data','empty','loading','error'].map(v=>`<button class="${cur===v?'on':''}" onclick="S.uiState['${key}']='${v}';render()">${v[0].toUpperCase()+v.slice(1)}</button>`).join('')}</div>`;
}
export function renderStateWrap(key,fn){
  const st=S.uiState[key]||'data';
  if(st==='loading') return `<div class="card stack loading-state"><div class="loader-spin"></div><div class="skel skel-45"></div><div class="skel skel-75"></div><div class="skel skel-60"></div></div>`;
  if(st==='empty') return `<div class="card empty"><b>No records found</b><p class="mut sm">Try clearing filters or adding a new item.</p><button class="btn s" onclick="S.uiState['${key}']='data';render()">Reset view</button></div>`;
  if(st==='error') return `<div class="card empty"><b class="err-text">Unable to load data</b><p class="mut sm">A temporary error occurred while syncing.</p><button class="btn s" onclick="S.uiState['${key}']='data';render()">Retry</button></div>`;
  return fn();
}

/* ==================== STATE & INDIAN COLLEGE DATA ==================== */
export const S={
  theme:'light',
  token:null,
  refreshToken:null,
  authMode:'login',
  user:null,
  route:'home',
  subView:null,
  search:'',
  uiState:{},
  studentTicketFilter:'All',
  resourceCat:'All',
  resourceStage:'All',
  adminStudentPage:1,
  adminStudentDept:'All',
  adminStudentYear:'All',
  overview:null,
  overviewError:false,
  publicStats:null,
  notifError:false,
  adminStudents:null,
  adminStudentsTotal:0,
  importPreview:null,
  uploads:[],
  uploadsNote:'',
  notifLoaded:false,
  settings:{allowedTypes:'jpg,jpeg,png,pdf,xlsx,csv,apk,aab',maxUploadMb:10,teamSize:4},
  milestones:[],
  departments:[],
  mentors:[],
  problems:[],
  students:[],
  teams:[],
  tasks:[],
  tickets:[],
  resources:[],
  announcements:[],
  notifications:[],
  auditLogs:[],
};

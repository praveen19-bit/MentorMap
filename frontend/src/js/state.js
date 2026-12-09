/* Shared state, demo seed data, and pure template helpers.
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
  adminStudents:null,
  adminStudentsTotal:0,
  importPreview:null,
  uploads:[],
  uploadsNote:'',
  notifLoaded:false,
  settings:{allowedTypes:'jpg,jpeg,png,pdf,xlsx,csv,apk,aab',maxUploadMb:10,teamSize:4},
  milestones:[
    {id:'M1',name:'Problem & Wireframes',weight:15},
    {id:'M2',name:'Core UI & Navigation',weight:25},
    {id:'M3',name:'Backend & APIs',weight:30},
    {id:'M4',name:'Testing, APK & Demo',weight:30},
  ],
  departments:[
    {id:'CSE',name:'Computer Science & Engg',head:'Dr. Meenakshi Sundaram',teams:96,students:384},
    {id:'IT',name:'Information Technology',head:'Dr. Arvind Kulkarni',teams:64,students:256},
    {id:'ECE',name:'Electronics & Comm',head:'Prof. S. Balasubramanian',teams:56,students:224},
    {id:'AIDS',name:'AI & Data Science',head:'Dr. Nandini Deshpande',teams:40,students:160},
  ],
  mentors:[
    {id:'MNT-014',name:'Prof. Vikramaditya Rao',email:'vikram.rao@rvce.edu.in',dept:'CSE',assignedTeams:4,maxTeams:5,openTickets:3},
    {id:'MNT-019',name:'Dr. Kavitha Subramanian',email:'kavitha.s@rvce.edu.in',dept:'CSE',assignedTeams:5,maxTeams:5,openTickets:2},
    {id:'MNT-022',name:'Prof. Siddharth Joshi',email:'siddharth.j@rvce.edu.in',dept:'IT',assignedTeams:3,maxTeams:5,openTickets:1},
    {id:'MNT-031',name:'Dr. Priya Nair',email:'priya.nair@rvce.edu.in',dept:'ECE',assignedTeams:4,maxTeams:5,openTickets:4},
  ],
  problems:[
    {id:'PS-01',title:'CampusBus Live GPS Tracker',context:'1,200 day-scholars rely on 18 college buses across Bengaluru routes with no live ETA.',problem:'Students miss buses or wait 30+ mins without route delay visibility.',target:'Day-scholar students & transport office',solution:'Driver location ping app + student live map with geofenced stop alerts.',outcome:'Reduce missed-bus incidents by 60% and support offline stop schedules.',features:'Live map, Route alerts, Driver check-in, SOS button'},
    {id:'PS-02',title:'Smart Attendance via BLE Beacon',context:'Manual roll calls waste 8-10 minutes per 50-minute lecture.',problem:'Proxy attendance and slow paper/ERP entry.',target:'Faculty & 1,000+ UG students',solution:'Classroom BLE beacon + mobile verification within 15m radius.',outcome:'Sub-30-second attendance capture with automated CSV export.',features:'BLE scan, Anti-proxy device bind, Faculty override, Timetable sync'},
    {id:'PS-03',title:'Hostel Mess Feedback & Waste Tracker',context:'4 hostels serve 900+ students daily with recurring menu mismatches.',problem:'High plate waste and delayed grievance resolution.',target:'Hostel residents & mess committee',solution:'Daily meal rating, opt-out meal toggle, and kitchen waste dashboard.',outcome:'25% reduction in food waste within one semester.',features:'QR meal opt-out, Photo feedback, Weekly analytics, Push reminders'},
    {id:'PS-04',title:'Lab Equipment & Component Booking',context:'ECE/CSE hardware labs lend Raspberry Pi, oscilloscopes, and sensors.',problem:'Lost inventory and overlapping bookings before mini-project reviews.',target:'Lab instructors & project teams',solution:'Barcode checkout app with due-date reminders and damage logs.',outcome:'Zero unreturned kits at semester end.',features:'QR checkout, Inventory search, Penalty alerts, Admin approval'},
  ],
  students:[
    {id:'1RV23CS014',name:'Aarav Sharma',email:'aarav.sharma@rvce.edu.in',phone:'+91 98450 11223',dept:'CSE',year:3,section:'A',teamId:'T-104',roleInTeam:'Leader',github:'aarav-sharma-dev'},
    {id:'1RV23CS029',name:'Diya Nair',email:'diya.nair@rvce.edu.in',phone:'+91 98450 22334',dept:'CSE',year:3,section:'A',teamId:'T-104',roleInTeam:'Member',github:'diya-nair'},
    {id:'1RV23CS041',name:'Rohan Kulkarni',email:'rohan.k@rvce.edu.in',phone:'+91 98450 33445',dept:'CSE',year:3,section:'A',teamId:'T-104',roleInTeam:'Member',github:'rohank-mobile'},
    {id:'1RV23CS058',name:'Ananya Iyer',email:'ananya.iyer@rvce.edu.in',phone:'+91 98450 44556',dept:'CSE',year:3,section:'A',teamId:'T-104',roleInTeam:'Member',github:'ananyaiyer'},
    {id:'1RV23CS072',name:'Karthik Reddy',email:'karthik.r@rvce.edu.in',phone:'+91 98450 55667',dept:'CSE',year:3,section:'B',teamId:'T-108',roleInTeam:'Leader',github:'karthik-r'},
    {id:'1RV23CS084',name:'Sneha Deshmukh',email:'sneha.d@rvce.edu.in',phone:'+91 98450 66778',dept:'CSE',year:3,section:'B',teamId:'T-108',roleInTeam:'Member',github:'sneha-d'},
    {id:'1RV23IT019',name:'Vivaan Mehta',email:'vivaan.m@rvce.edu.in',phone:'+91 98450 77889',dept:'IT',year:2,section:'A',teamId:'T-202',roleInTeam:'Leader',github:'vivaanm'},
    {id:'1RV23EC033',name:'Ishita Verma',email:'ishita.v@rvce.edu.in',phone:'+91 98450 88990',dept:'ECE',year:3,section:'C',teamId:'T-305',roleInTeam:'Leader',github:'ishita-v'},
    {id:'1RV23AD011',name:'Pranav Bhat',email:'pranav.b@rvce.edu.in',phone:'+91 98450 99001',dept:'AIDS',year:2,section:'A',teamId:'',roleInTeam:'Unassigned',github:'pranavbhat'},
    {id:'1RV23CS091',name:'Meera Krishnan',email:'meera.k@rvce.edu.in',phone:'+91 98450 10102',dept:'CSE',year:3,section:'B',teamId:'',roleInTeam:'Unassigned',github:'meerak'},
  ],
  teams:[
    {id:'T-104',name:'NammaTransit',dept:'CSE',mentorId:'MNT-014',problemId:'PS-01',milestone:'Backend & APIs',progress:68,status:'Active',whatsapp:'https://chat.whatsapp.com/DemoNammaTransit',github:'https://github.com/rvce-mdcp/T-104-NammaTransit',submission:{githubUrl:'https://github.com/rvce-mdcp/T-104-NammaTransit',source:true,apk:true,aab:false,docs:true,demo:false,status:'Submitted',feedback:'APK builds cleanly on Android 14. Please upload signed AAB and 2-min demo video before Friday.'}},
    {id:'T-108',name:'BeaconMark',dept:'CSE',mentorId:'MNT-014',problemId:'PS-02',milestone:'Core UI & Navigation',progress:42,status:'At risk',whatsapp:'https://chat.whatsapp.com/DemoBeaconMark',github:'https://github.com/rvce-mdcp/T-108-BeaconMark',submission:{githubUrl:'https://github.com/rvce-mdcp/T-108-BeaconMark',source:true,apk:false,aab:false,docs:false,demo:false,status:'Missing',feedback:'Awaiting initial APK build.'}},
    {id:'T-202',name:'AnnapoornaZero',dept:'IT',mentorId:'MNT-022',problemId:'PS-03',milestone:'Testing, APK & Demo',progress:92,status:'Active',whatsapp:'https://chat.whatsapp.com/DemoAnnapoorna',github:'https://github.com/rvce-mdcp/T-202-Annapoorna',submission:{githubUrl:'https://github.com/rvce-mdcp/T-202-Annapoorna',source:true,apk:true,aab:true,docs:true,demo:true,status:'Accepted',feedback:'All deliverables verified. Ready for final jury.'}},
    {id:'T-305',name:'LabVault',dept:'ECE',mentorId:'MNT-031',problemId:'PS-04',milestone:'Problem & Wireframes',progress:25,status:'At risk',whatsapp:'https://chat.whatsapp.com/DemoLabVault',github:'https://github.com/rvce-mdcp/T-305-LabVault',submission:{githubUrl:'',source:false,apk:false,aab:false,docs:false,demo:false,status:'Missing',feedback:''}},
  ],
  tasks:[
    {id:'TSK-401',teamId:'T-104',title:'Implement live WebSocket bus location stream',due:'Dec 9',status:'In progress',progress:75,assignees:['1RV23CS014','1RV23CS029'],evidence:'ws_stream_test.png',comments:[{by:'Prof. Vikramaditya Rao',at:'Yesterday, 4:15 PM',text:'Good latency under 300ms. Add reconnect backoff.'}],history:['Created by Prof. Vikramaditya Rao','Progress updated to 75% by Aarav Sharma']},
    {id:'TSK-402',teamId:'T-104',title:'Offline GTFS stop cache with SQLite',due:'Dec 4',status:'Overdue',progress:40,assignees:['1RV23CS041'],evidence:'',comments:[{by:'Prof. Vikramaditya Rao',at:'Dec 5, 10:00 AM',text:'Please prioritize this before M3 review.'}],history:['Created by Prof. Vikramaditya Rao','Marked Overdue automatically']},
    {id:'TSK-403',teamId:'T-104',title:'Design commuter route alert UI cards',due:'Dec 2',status:'Pending review',progress:100,assignees:['1RV23CS058'],evidence:'route_alerts_figma.pdf',comments:[],history:['Submitted for mentor review by Ananya Iyer']},
    {id:'TSK-404',teamId:'T-108',title:'BLE permission flow for Android 13/14',due:'Dec 3',status:'Overdue',progress:30,assignees:['1RV23CS072','1RV23CS084'],evidence:'',comments:[],history:['Created by Prof. Vikramaditya Rao']},
  ],
  tickets:[
    {id:'TCK-211',teamId:'T-104',title:'Google Maps API key quota exceeded on staging APK',category:'API / Backend',priority:'High',status:'Open',createdBy:'Aarav Sharma',assignedTo:'Prof. Vikramaditya Rao',image:'quota_error.png',desc:'Staging APK returns 429 on Directions API during route simulation.',timeline:['Opened by Aarav Sharma · 2h ago','Assigned to Prof. Vikramaditya Rao']},
    {id:'TCK-209',teamId:'T-104',title:'Firebase push notification token refresh failing',category:'Mobile SDK',priority:'Medium',status:'Resolved',createdBy:'Diya Nair',assignedTo:'Prof. Vikramaditya Rao',image:'',desc:'FCM token returns null on cold start on Redmi Note 12.',timeline:['Opened by Diya Nair · 2d ago','Mentor commented: Update google-services.json','Marked Resolved by Prof. Vikramaditya Rao']},
    {id:'TCK-204',teamId:'T-108',title:'Need department BLE hardware beacons for testing',category:'Hardware / Lab',priority:'High',status:'Escalated',createdBy:'Karthik Reddy',assignedTo:'Dr. Meenakshi Sundaram',image:'',desc:'Lab has 0 iBeacon kits available for CSE Block B.',timeline:['Opened by Karthik Reddy · 4d ago','Escalated to HOD CSE by Prof. Vikramaditya Rao']},
    {id:'TCK-198',teamId:'T-202',title:'Release keystore signing guidance',category:'Deployment',priority:'Low',status:'Closed',createdBy:'Vivaan Mehta',assignedTo:'Prof. Siddharth Joshi',image:'',desc:'Confirmed Play Console upload key steps.',timeline:['Opened · 6d ago','Resolved · 5d ago','Confirmed Closed by Vivaan Mehta']},
  ],
  resources:[
    {id:'RES-01',title:'Android 14 Permissions & Background Location Guide',category:'Mobile SDK',stage:'Backend & API',url:'https://developer.android.com/training/location',by:'Prof. Vikramaditya Rao'},
    {id:'RES-02',title:'Clean Architecture for Mobile Apps (PDF)',category:'Architecture',stage:'Foundation',url:'#',by:'Dr. Rajeshwari Deshmukh'},
    {id:'RES-03',title:'Play Store AAB Signing & Release Checklist',category:'Deployment',stage:'Testing & Release',url:'#',by:'Prof. Siddharth Joshi'},
    {id:'RES-04',title:'REST + JWT Auth Integration Starter',category:'API / Backend',stage:'UI & State',url:'#',by:'Dr. Kavitha Subramanian'},
  ],
  announcements:[
    {id:'ANN-01',title:'Milestone 3 Review Schedule (CSE & IT)',body:'M3 live demos will run Dec 12–14 in Seminar Hall 2. Ensure APK and GitHub repo are updated 24h prior.',audience:'All',at:'Today, 9:30 AM',by:'Dr. Rajeshwari Deshmukh'},
    {id:'ANN-02',title:'New BLE Beacons Issued to CSE Lab 3',body:'Teams working on proximity/attendance apps can collect 2 beacons from Lab 3.',audience:'Department: CSE',at:'Yesterday, 3:00 PM',by:'Dr. Meenakshi Sundaram'},
  ],
  notifications:[
    {id:'N1',text:'Prof. Vikramaditya Rao commented on TSK-401',time:'18 min ago',unread:true},
    {id:'N2',text:'Ticket TCK-209 marked Resolved — please confirm',time:'2 h ago',unread:true},
    {id:'N3',text:'Announcement: Milestone 3 Review Schedule posted',time:'Today, 9:30 AM',unread:false},
  ],
  auditLogs:[
    {at:'Dec 7, 11:15',actor:'Dr. Rajeshwari Deshmukh',action:'update_weights',entity:'Milestones',summary:'Updated M1:15%, M2:25%, M3:30%, M4:30%'},
    {at:'Dec 7, 10:40',actor:'Prof. Vikramaditya Rao',action:'escalate_ticket',entity:'TCK-204',summary:'Escalated hardware request to HOD CSE'},
    {at:'Dec 6, 16:20',actor:'Aarav Sharma',action:'submit_deliverable',entity:'T-104',summary:'Uploaded staging APK & docs link'},
  ],
};

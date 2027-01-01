/* ---- Terminology: rename these to reuse the dashboard for a non-academic organisation (clients, services, consultants...) ---- */
const L={org:'AH Consult Admin',person:'Applicant',people:'Applications',course:'Course',courses:'Courses',lecturer:'Tutor',lecturers:'Tutors',intake:'Start date',intakes:'Start dates'};
/* ---- Roles: who can see and do what. The database enforces the same rules; this only decides what to show. ---- */
const ROLES={administrator:'Administrator',registrar:'Registrar / Admissions',finance:'Finance / Accounts',academic:'Academic Coordinator',exam_officer:'Exam Officer',operations:'Operations',tutor:'Tutor / Lecturer',hr:'Human Resources',viewer:'Viewer'};
const ROLE_INFO={administrator:'Full access. Approves staff, changes roles, deletes records and sees everything.',registrar:'Reviews applications and decides admissions. Manages intakes.',finance:'Verifies payments, approves them or sends payment queries.',academic:'Manages courses, lecturers and intakes. Approves and publishes results.',exam_officer:'Checks, approves and publishes course results.',operations:'Supports authorised operational and website activities.',tutor:'Uses the Tutor Portal for classes, assignments and grading.',hr:'Manages careers and people activities within the permissions assigned.',viewer:'Read-only overview and applications.'};
const READ=['administrator','registrar','finance','academic','operations','viewer'];
const PERM={pay:['administrator','finance'],adm:['administrator','registrar'],intake:['administrator','registrar','academic'],lect:['administrator','academic'],del:['administrator']};
const NAV=[['overview','Overview',READ],['apps',L.people,READ],['deferments','Deferments',READ],['payments','Payments',['administrator','finance']],['intakes',L.intakes,READ],['lecturers',L.lecturers,READ],['team','Team & Access',['administrator']],['danger','Data & Deletion',['administrator']]];
const $=s=>document.querySelector(s),C=window.APPLY_CONFIG,esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])),naira=n=>'\u20A6'+Number(n||0).toLocaleString();
const gate=t=>{if(window.AHLoader)window.AHLoader.fail();$('#gate').hidden=false;$('#gate').innerHTML=t};
if(!window.supabase||!C||!C.SUPABASE_URL){gate('Setup problem: js/config.js did not load.')}
else start().catch(e=>{window.AHOfflineCache?.prefer?.(false);gate('Error: '+esc(e.message)+' <br><a href="/staff-login">Back to sign in</a>')});
async function start(){
 const sb=supabase.createClient(C.SUPABASE_URL,C.SUPABASE_ANON_KEY),{data:{session}}=await sb.auth.getSession();
 if(!session){if(/^#[A-Za-z]{2,30}$/.test(location.hash))try{sessionStorage.setItem('ah-after-login',location.hash)}catch(_){/* private window */}return location.replace('/staff-login')}
 window.AHLoader?.stage(1,'Loading your records…');
 const assurance=await sb.auth.mfa.getAuthenticatorAssuranceLevel();
 if(assurance.error||(assurance.data?.nextLevel==='aal2'&&assurance.data?.currentLevel!=='aal2'))return location.replace('/staff-login');
 // What every role asks for goes out together with the approval check, not after it. The database decides what each
 // answer may hold, and nothing is shown unless the check passes. The first load() uses these answers; later loads ask again.
 // A dashboard opened before in this tab shows its saved copy first and brings itself up to date (js/offline-cache.js).
 window.AHOfflineCache?.prefer?.(true);
 const ASK={applications:()=>sb.from('applications').select('*, intakes(label), application_courses(course_code,fee_ngn)').order('created_at',{ascending:false}).range(0,999),intakes:()=>sb.from('intakes').select('*').order('opens_at',{ascending:false}),payment_providers:()=>sb.from('payment_providers').select('id,kind,label,mode,enabled,is_default,config,secret_hints,updated_at'),course_additions:()=>sb.from('course_additions').select('*, courses(name,category)').order('created_at',{ascending:false}).limit(60),identity:()=>sb.rpc('admin_staff_identity_ids'),payment_totals:()=>sb.rpc('payment_totals'),grading:()=>window.AHGrading?window.AHGrading.load(sb):null};
 // Any student list needs names, so they are asked for together with the applications.
 ASK.profiles=()=>sb.from('profiles').select('id,full_name,phone,email').range(0,999);
 const adminAsk={staff:()=>sb.from('staff').select('*'),site_settings:()=>sb.from('site_settings').select('*'),access_codes:()=>sb.from('access_codes').select('id,label,hint,allowed_roles,max_uses,uses,expires_at,active,created_at').order('created_at',{ascending:false}),audit:()=>sb.from('audit_log').select('*').order('id',{ascending:false}).limit(60),center:()=>sb.rpc('admin_action_center'),alerts:()=>sb.rpc('system_alerts_list'),lecturer_stats:()=>sb.rpc('admin_lecturer_stats'),tutor_accounts:()=>sb.rpc('admin_tutor_accounts'),deferments:()=>sb.from('deferments').select('*, intakes(label)').order('created_at',{ascending:false}).limit(100),profile_changes:()=>sb.rpc('profile_changes_waiting')};
 // The role this account had last time decides only what is asked early; the database still decides every answer.
 let lastRole='';try{const h=JSON.parse(localStorage.getItem('ah-last-role')||'null');if(h&&h.id===session.user.id)lastRole=h.role}catch(_){/* storage blocked */}
 ['courses','lecturers','lecturer_courses','lectures','assignments','student_feedback','role_permissions','staff_roles'].forEach(n=>ASK[n]=()=>sb.from(n).select('*'));
 const begun={},ask=n=>{const p=begun[n]||Promise.resolve(ASK[n]()).then(r=>r,error=>({data:null,error}));delete begun[n];return p};Object.keys(ASK).forEach(n=>{begun[n]=ask(n)});Object.assign(ASK,adminAsk);if(lastRole==='administrator')Object.keys(adminAsk).forEach(n=>{begun[n]=ask(n)});
 const {data:me}=await sb.from('staff').select('*').eq('id',session.user.id).maybeSingle();
 if(!me||me.status!=='approved'){await sb.auth.signOut();return location.replace('/staff-login')}
 if(me.role==='tutor')return location.replace('/tutor');
 try{localStorage.setItem('ah-last-role',JSON.stringify({id:session.user.id,role:me.role}))}catch(_){/* storage blocked */}
 const isAdmin=me.role==='administrator',lvl=m=>isAdmin?'write':(((D.perms||[]).find(p=>p.role===me.role&&p.module===m)||{}).level||((FALLBACK[me.role]||{})[m])||'none'),can=k=>({pay:lvl('payments')==='write',adm:lvl('applications')==='write',intake:lvl('intakes')==='write',lect:lvl('lecturers')==='write',course:lvl('courses')==='write',media:lvl('media')==='write',del:isAdmin})[k];
 $('#gate').hidden=true;$('#app').hidden=false;$('#me').innerHTML=esc(me.full_name)+' <span class="role">'+esc(ROLES[me.role]||me.role)+'</span>';$('#orgName').textContent=L.org;$('#yr').textContent=new Date().getFullYear();
 let ovxHtml='';
 const D={apps:[],courses:[],intakes:[],lects:[],lc:[],lectures:[],assigns:[],fb:[],staff:[],audit:[],alerts:[],errs:[],perms:[],roles:[],prov:[],site:{},codes:[],adds:[],deferments:[],lectStats:[],tutorAccounts:[],hiddenTabs:[],tabSettingsReady:false};let view='overview';
 const signOut=exp=>{try{const pending=sb.auth.signOut({scope:'local'});if(pending&&typeof pending.catch==='function')pending.catch(()=>{})}catch(_){}try{const ref=new URL(C.SUPABASE_URL).hostname.split('.')[0],key='sb-'+ref+'-auth-token';[localStorage,sessionStorage].forEach(store=>{store.removeItem(key);store.removeItem(key+'-code-verifier')})}catch(_){}location.replace('/staff-login'+(exp?'?expired=1':''))};$('#so').onclick=()=>signOut();
 let idle;const bump=()=>{clearTimeout(idle);idle=setTimeout(()=>signOut(true),30*60*1000)};['click','keydown','touchstart','mousemove'].forEach(e=>addEventListener(e,bump,{passive:true}));bump();
 const toast=(m,e)=>{const t=document.createElement('div');t.className='toast'+(e?' e':'');t.textContent=m;document.body.appendChild(t);setTimeout(()=>t.remove(),e?7000:3500)};
 const modal=h=>{const m=document.createElement('div');m.className='mdl';m.innerHTML='<div class="mbox">'+h+'</div>';m.addEventListener('click',e=>{if(e.target===m)m.remove()});document.body.appendChild(m);return m};
 const askNote=(title,ph,btn)=>new Promise(res=>{const m=modal(`<h3>${title}</h3><textarea id="nt" rows="4" placeholder="${ph}"></textarea><div class="row"><button class="btn" id="ok">${btn}</button><button class="btn g" id="no">Cancel</button></div>`);m.querySelector('#no').onclick=()=>{m.remove();res(null)};m.querySelector('#ok').onclick=()=>{const v=m.querySelector('#nt').value.trim();m.remove();res(v)}});
 const fnUrl=n=>C.SUPABASE_URL+'/functions/v1/'+n+(['student-document','document-branding'].includes(n)?'?forceFunctionRegion='+encodeURIComponent(C.DATABASE_REGION||'eu-central-1'):''); // beside the database, for speed
 async function api(fn,body){const {data:{session}}=await sb.auth.getSession();if(!session)throw new Error('Session expired. Please sign in again.');
  const r=await fetch(fnUrl(fn),{method:'POST',headers:{'Content-Type':'application/json',apikey:C.SUPABASE_ANON_KEY,Authorization:'Bearer '+session.access_token},body:JSON.stringify(body)}).catch(()=>{throw new Error('Could not reach the server. Check your connection and try again.')});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||'Request failed ('+r.status+')');return j}
 /* ---- data: each table loads on its own, so one missing permission never breaks the whole dashboard ---- */
 // Pages that fetch their own figures show the last figures at once on a later visit and
 // update quietly when the new ones arrive (kept in memory for this tab only).
 const SWR={},swr=(key,fetch,draw,fail)=>{const hit=SWR[key];if(hit){try{draw(hit)}catch(_){}}
  Promise.resolve().then(fetch).then(r=>{const bad=(Array.isArray(r)?r:[r]).find(x=>x&&x.error);if(bad)throw bad.error;const f=JSON.stringify(r);if(hit&&hit.__f===f)return;SWR[key]=Object.assign(Array.isArray(r)?r.slice():Object.assign({},r),{__f:f});draw(r)}).catch(e=>{if(!hit&&fail)fail(e)})};
 async function load(){const errs=[],g=async(p,l)=>{try{const r=await p;if(r.error){errs.push(l+': '+r.error.message);return[]}return r.data||[]}catch(e){errs.push(l+': '+e.message);return[]}};
  // Do not rely on PostgREST's nested applications->profiles embedding here. Some existing
  // Supabase projects are missing that FK from their live schema cache; load profiles by id
  // and join them in memory so the whole admin screen still renders while migration 020 repairs it.
  // Every request that does not depend on another starts at once (one wait instead of six in a row):
  // this load runs after each action, so it decides how quickly the dashboard responds.
  ask('grading');
  const restP=Promise.all([g(ask('role_permissions'),'permissions'),g(ask('payment_providers'),'payment methods'),(isAdmin||me.role==='operations')?g(ask('site_settings'),'site settings'):Promise.resolve([]),isAdmin?g(ask('access_codes'),'access codes'):Promise.resolve([]),g(ask('course_additions'),'course additions'),can('lect')?g(ask('lecturer_stats'),'lecturer stats'):Promise.resolve([]),can('lect')?g(ask('tutor_accounts'),'registered tutor accounts'):Promise.resolve([]),can('adm')?g(ask('deferments'),'deferments'):Promise.resolve([]),g(ask('staff_roles'),'role catalog')]);
  const namesP=ask('profiles'),idP=ask('identity'),payP=ask('payment_totals');
  const adminP=isAdmin?Promise.all([g(ask('staff'),'staff'),g(ask('audit'),'audit log'),ask('center'),ask('alerts')]):null;
  const waitP=['academic','exam_officer'].includes(me.role)?sb.rpc('results_waiting'):null;
  const profileP=can('adm')?ask('profile_changes'):null;
  const hiddenP=isAdmin?null:sb.from('role_dashboard_hidden_tabs').select('tab').eq('role',me.role);
  const [a,c,i,l,lc,lec,as,fb]=await Promise.all([g(ask('applications'),'applications'),g(ask('courses'),'courses'),g(ask('intakes'),'intakes'),g(ask('lecturers'),'lecturers'),g(ask('lecturer_courses'),'lecturer_courses'),g(ask('lectures'),'lectures'),g(ask('assignments'),'assignments'),g(ask('student_feedback'),'feedback')]);
  // Above 1,000 profiles (the most one answer holds), or after a failure, the missing ones are asked for by id.
  const names=await namesP,known=!names.error&&names.data||[],have=new Set(known.map(p=>p.id)),all=!names.error&&known.length<1000;
  const profileIds=all?[]:[...new Set(a.map(x=>x.user_id).filter(id=>id&&!have.has(id)))];
  // Batch the IN clause to keep request URLs well below browser/proxy limits on larger cohorts.
  const profileBatches=[];
  for(let i=0;i<profileIds.length;i+=150)profileBatches.push(profileIds.slice(i,i+150));
  const profileResults=await Promise.all(profileBatches.map((ids,i)=>g(sb.from('profiles').select('id,full_name,phone,email').in('id',ids),'application profiles batch '+(i+1))));
  const profRows=known.concat(profileResults.flat());
  const profMap=Object.fromEntries(profRows.map(p=>[p.id,p]));
  // Staff account profiles must never appear in applicant/student records.
  const {data:staffIdentityRows,error:staffIdentityError}=await idP;
  if(staffIdentityError) errs.push('staff identity filter: '+staffIdentityError.message);
  const staffIdentitySet=new Set(staffIdentityRows||[]);
  const apps=a.filter(x=>!staffIdentitySet.has(x.user_id)).map(x=>({...x,profiles:profMap[x.user_id]||null}));
  // Archived intakes stay out of every list and choice; Start dates still shows them, and old lectures still find their name.
  Object.assign(D,{apps,courses:c,intakes:i.filter(x=>!x.archived_at),allIntakes:i,lects:l,lc,lectures:lec,assigns:as,fb});
  if(isAdmin){const [st,au,ac,al]=await adminP;Object.assign(D,{staff:st,audit:au});
   D.alerts=al&&!al.error&&al.data&&al.data.open||[];D.backupDue=!!(al&&!al.error&&al.data&&al.data.backup_due);D.action=ac.error?null:ac.data; if(ac.error)errs.push('action center: '+ac.error.message)}
  const [rp,pv,ss,ac,ca,ls,ta,df,roles]=await restP;
  const appMap=Object.fromEntries(apps.map(x=>[x.id,x]));
  const additions=ca.map(x=>({...x,applications:appMap[x.application_id]||null}));
  const defermentRows=df.map(x=>({...x,applications:appMap[x.application_id]||null}));
  Object.assign(D,{perms:rp,roles,prov:pv,site:Object.fromEntries(ss.map(r=>[r.key,r.value])),codes:ac,adds:additions,lectStats:ls,tutorAccounts:ta,deferments:defermentRows});
  {const p=profileP&&await profileP;D.profileWaiting=p&&!p.error?p.data:null}
  {const w=waitP&&await waitP;D.waiting=w&&!w.error&&w.data||{}}
  D.hiddenTabs=[];D.tabSettingsReady=isAdmin;
  const pt=await payP;D.payTotals=pt&&!pt.error&&pt.data?.real?pt.data:null;
  if(!isAdmin){try{const result=await hiddenP;if(result.error)throw result.error;D.hiddenTabs=(result.data||[]).map(row=>row.tab);D.tabSettingsReady=true}catch(_){errs.push('Dashboard tab settings could not be loaded. Contact your administrator.')}}
  roles.forEach(r=>{ROLES[r.code]=r.name});$('#me').innerHTML=esc(me.full_name)+' <span class="role">'+esc(ROLES[me.role]||me.role)+'</span>';D.errs=errs}
 const name=a=>a.form_data?.surname?`${a.form_data.firstName} ${a.form_data.surname}`:(a.profiles?.full_name||'-');
 const stat=a=>{if(a.status==='expired')return['none','Expired'];if(a.status==='pending_payment')return a.payment_review==='rejected'?['bad','Payment queried']:a.payment_claimed_at?['wait','Verify payment']:['none','Awaiting payment'];
  if(a.status==='paid')return['info','Paid, form pending'];return a.admission_decision==='approved'?['ok','Admitted']:a.admission_decision==='rejected'?['bad','Not admitted']:a.admission_decision==='under_review'?['wait','Under review']:['info','Submitted']};
 const pill=a=>{const s=stat(a);return`<span class="pill ${s[0]}">${s[1]}</span>`+(a.form_data?.source==='internal_registration'?' <span class="pill info" title="Added by staff, without the online form">Added by the office</span>':'')};
 const live=()=>D.apps.filter(a=>a.status!=='expired'&&!a.admin_archived_at),submitted=a=>['submitted','under_review','approved'].includes(a.status),verify=()=>D.apps.filter(a=>!a.admin_archived_at&&a.status==='pending_payment'&&a.payment_claimed_at&&a.payment_review==='pending');
 const tbl=(h,rows,cls='')=>`<div class="tw"><table class="rt ${cls}"><thead><tr>${h.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.join(''):`<tr><td colspan="${h.length}" style="text-align:center;color:#9ca3af;padding:24px">Nothing to show yet.</td></tr>`}</tbody></table></div>`;
 const trow=(h,cells,attr='')=>`<tr ${attr}>${cells.map((c,i)=>`<td data-l="${h[i]}">${c}</td>`).join('')}</tr>`;
 const intakeState=i=>{const n=Date.now();if(!i.is_active||(i.closes_at&&n>+new Date(i.closes_at)))return['bad','Closed'];if(i.opens_at&&n<+new Date(i.opens_at))return['wait','Scheduled'];return['ok','Open']};
 const day=x=>x?new Date(x).toLocaleDateString('en-CA'):'';
 const roleOpts=sel=>D.roles.map(r=>`<option value="${esc(r.code)}" ${r.code===sel?'selected':''}>${esc(r.name)}</option>`).join('');
 const V={};
 // Every figure on Home opens the page, already filtered, that it was counted from. A page this person may not open leaves a plain card.
 const mayOpen=v=>navf().some(x=>x[0]===v),toAttr=(v,to)=>`data-go="${v}"${to?` data-to="${esc(JSON.stringify(to))}"`:''}`;
 const homeCard=(v,label,n,o={})=>{const body=`<small>${label}</small><b${o.small?' style="font-size:1.15rem"':''}>${n}</b>${o.note?`<span class="xm-note">${o.note}</span>`:''}`;return mayOpen(v)?`<button type="button" class="card task-tile ${o.cls||''}" ${toAttr(v,o.to)}>${body}<span class="task-open" aria-hidden="true">Open ›</span></button>`:`<div class="card ${o.cls||''}">${body}</div>`};
 const goTo=b=>{const v=b.dataset.go,to=b.dataset.to?JSON.parse(b.dataset.to):null;if(to&&(v==='apps'||v==='students'))applicationsPage?.filterBy(to.st||'',to.course||'',v);if(to&&v==='examPortal')AHLater('exams').then(()=>window.AHExamManager.aim({userId:me.id,mode:'coordinator',isAdmin:me.role==='administrator'},to)).catch(()=>{});go(v)};
 V.overview=()=>{const A=live(),IN=A.filter(a=>a.admission_decision==='approved'),by={};A.forEach(a=>{const s=stat(a)[1];by[s]=(by[s]||0)+1});const cc={};IN.forEach(a=>a.application_courses.forEach(x=>{cc[x.course_code]=(cc[x.course_code]||0)+1}));
  const bars=(o,to)=>{const e=Object.entries(o).sort((a,b)=>b[1]-a[1]),m=Math.max(1,...e.map(x=>x[1]));return e.length?e.map(([k,v])=>{const row=`<span>${esc(k)}</span><i><s style="width:${v/m*100}%"></s></i><b>${v}</b>`;return mayOpen('apps')?`<button type="button" class="bar bar-link" ${toAttr(...to(k))}>${row}</button>`:`<div class="bar">${row}</div>`}).join(''):'<p class="sub">No data yet.</p>'};
  return`<h1>Home</h1><div class="who"><span class="role">${esc(ROLES[me.role])}</span><span>${esc(ROLE_INFO[me.role]||'')}</span></div>${window.AHRoleDuties?.highlight(D.roles.find(r=>r.code===me.role),esc)||''}${me.role==='operations'&&lvl('website_settings')==='write'&&!navf().some(item=>item[0]==='site')?'<div class="warnbox">Website Settings is assigned to your role but is not available on your dashboard. Ask your administrator to review its dashboard visibility in Roles &amp; Permissions.</div>':''}<div class="home-first">${attention()}<div class="panel"><h3>Coming up</h3><div data-cal-note><p class="sub">Loading the calendar…</p></div>${hasCalendar()?'<button type="button" class="btn s g" data-go="calendar">Open calendar</button>':''}</div></div>${mayOpen('apps')||mayOpen('payments')?`<div class="cards">
  ${homeCard('apps','Applicants',A.length-IN.length,{cls:'o',to:{}})}${homeCard('payments','Payments needing review',verify().length)}
  ${homeCard('students','Students',IN.length,{to:{}})}${homeCard('payments','Real payments received',D.payTotals?naira(D.payTotals.real.ngn):'-',{small:1,note:D.payTotals?.test.count?D.payTotals.test.count+' test payment'+(D.payTotals.test.count===1?'':'s')+' not counted':''})}</div>
  <div class="two"><div class="panel"><h3>Everyone by status</h3>${bars(by,k=>k==='Admitted'?['students',{}]:['apps',{st:k}])}</div><div class="panel"><h3>Students by ${L.course.toLowerCase()}</h3>${bars(cc,k=>['students',{course:k}])}</div></div>`:''}
  ${isAdmin||me.role==='academic'?'<section class="panel" id="ovExams" aria-live="polite"><h3>Exam Portal</h3><p class="sub" style="margin:0">Loading exam analytics…</p></section>':''}
  ${isAdmin?`<div class="panel al-home"><div class="al-home-head"><h3>Recent activity</h3><button type="button" class="btn g s" data-go="audit">Open activity log</button></div>${window.AHActivityLog?window.AHActivityLog.cards(D.audit,6):''}</div>`:''}`};
 /* ======== Applications (list, details window, bulk actions, export): js/admin/applications.js ======== */
 const studentList=window.AHAdminStudentList?.make({sb,D,me,esc,stat,toast,modal});
 const applicationsPage=window.AHAdminApplications?window.AHAdminApplications.make({studentList,sb,D,me,isAdmin,can,L,ROLES,esc,name,stat,pill,naira,day,live,submitted,tbl,trow,toast,modal,askNote:(...a)=>askNote(...a),api:(...a)=>api(...a),delDialog:(...a)=>delDialog(...a),go:v=>go(v),mayOpen:v=>mayOpen(v),addCourse:a=>addStudentPage?.addCourse(a),record:id=>student360Detail(id,null),settle:(x,k)=>addStudentPage?.settle(x,k),load:()=>load(),render:k=>render(k)}):null;
 V.apps=()=>applicationsPage?applicationsPage.view('apps'):'<h1>Applicants</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 V.students=()=>applicationsPage?applicationsPage.view('students'):V.apps();
 /* ======== Deferral requests: js/admin/deferments.js ======== */
 const defermentsPage=window.AHAdminDeferments?window.AHAdminDeferments.make({sb,D,esc,can,askNote:(...a)=>askNote(...a),toast,load:()=>load(),render:k=>render(k)}):null;
 V.deferments=()=>defermentsPage?defermentsPage.view():'<h1>Deferral requests</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 /* ======== Payments: js/admin/payments.js (the application drawer has its own payment decision, in applications.js) ======== */
 const paymentsPage=window.AHAdminPaymentReview?window.AHAdminPaymentReview.make({sb,C,D,me,isAdmin,can,verify,esc,name,pill,naira,tbl,trow,toast,modal,askNote:(...a)=>askNote(...a),api:(...a)=>api(...a),settle:(x,k)=>addStudentPage?.settle(x,k),load:()=>load(),render:k=>render(k)}):null;
 V.payments=()=>paymentsPage?paymentsPage.view():'<h1>Payments</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 /* ======== Add a student, add a course, fees owed: js/admin/add-student.js ======== */
 const addStudentPage=window.AHAdminAddStudent?window.AHAdminAddStudent.make({sb,D,L,me,esc,naira,toast,modal,can,name,submitted,api:(...a)=>api(...a),open:q=>{const v=D.apps.some(a=>a.admission_decision==='approved'&&String(a.profiles?.email||'').toLowerCase()===String(q).toLowerCase())?'students':'apps';applicationsPage?.filterBy('','',v);applicationsPage?.find(q,v);go(v)},load:()=>load(),render:k=>render(k)}):null;
 V.addStudent=()=>addStudentPage?addStudentPage.view():'<h1>Add a student</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 V.bulkImport=()=>window.AHCTBulkRegistration?.page(D.courses,D.intakes)||'<p class="sub">Bulk importer is unavailable. Refresh the page.</p>';
 /* ======== Start dates (intakes): js/admin/intakes.js ======== */
 const intakesPage=window.AHAdminIntakes?window.AHAdminIntakes.make({sb,D,L,esc,day,live,intakeState,dateIso:(d,end)=>dateIso(d,end),toast,can,modal,isAdmin,load:()=>load(),render:k=>render(k)}):null;
 V.intakes=()=>intakesPage?intakesPage.view():'<h1>Start dates (intakes)</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 /* ======== Application questions: js/admin/application-questions.js ======== */
 const questionsPage=window.AHAdminQuestions?window.AHAdminQuestions.make({sb,D,esc,toast,modal}):null;
 V.appQuestions=()=>questionsPage?questionsPage.view():'<h1>Application questions</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 /* ======== Tutors (lecturers): js/admin/tutors.js ======== */
 const tutorsPage=window.AHAdminTutors?window.AHAdminTutors.make({sb,D,L,esc,trow,tbl,submitted,toast,modal,can,load:()=>load(),render:k=>render(k)}):null;
 V.lecturers=()=>tutorsPage?tutorsPage.view():'<h1>'+L.lecturers+'</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 /* ======== Users & accounts: js/admin/users.js ======== */
 const usersPage=window.AHAdminUsers?window.AHAdminUsers.make({sb,D,me,isAdmin,ROLES,ROLE_INFO,roleOpts,esc,day,tbl,trow,toast,modal,api,delDialog:(...a)=>delDialog(...a),load:()=>load(),render:k=>render(k)}):null;
 V.team=()=>usersPage?usersPage.view():'<h1>Users &amp; accounts</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 /* ======== Restricted deletion: js/admin/restricted-deletion.js ======== */
 const deletionPage=window.AHAdminDeletion?window.AHAdminDeletion.make({sb,D,esc,name,pill,tbl,trow,toast,delDialog:(...a)=>delDialog(...a),load:()=>load(),render:k=>render(k)}):null;
 V.danger=()=>deletionPage?deletionPage.view():'<h1>Restricted deletion</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 /* ---- delete dialog (shared) ---- */
 function delDialog(kind,id){const isApp=kind==='application',rec=isApp?D.apps.find(x=>x.id===id):D.staff.find(x=>x.id===id);if(!rec)return;
  const code=isApp?(rec.student_id||rec.pay_reference||String(rec.id).slice(0,8).toUpperCase()):rec.email,nm=isApp?name(rec):rec.full_name;
  const items=isApp?['The application, its answers and course choices','The passport photo']:['Their sign-in account','Their role and permissions'];
  const m=modal(`<h3 class="del-h">Delete ${esc(nm)}?</h3><div class="dng"><b>This cannot be undone.</b> The following will be erased:<ul>${items.map(i=>`<li>${i}</li>`).join('')}</ul>${isApp?`<p style="margin:8px 0 0;font-size:13px">${rec.payment_claimed_at||rec.paid_at?'<b>This person paid or says they paid.</b> ':''}Payments and the activity log are kept.${rec.student_id?' Their student portal access ends.':''}</p>`:'<p style="margin:8px 0 0;font-size:13px">Past actions they performed stay in the audit log.</p>'}</div>
   <label class="chk" style="display:flex;gap:8px;align-items:center;font-size:13px;margin-bottom:8px"><input type="checkbox" id="dx" ${isApp?'':'checked'}> Download a copy of this record first</label>
   
   <label style="display:block;font-weight:700;font-size:12px;margin-top:6px">Reason${isApp?' (optional)':''}, saved in the activity log</label><textarea id="dr" rows="2" placeholder="e.g. Duplicate application / requested by the applicant"></textarea>
   ${isApp?'':`<label style="display:block;font-weight:700;font-size:12px;margin-top:10px">To confirm, type <span class="code">${esc(code)}</span></label><input class="in" id="dc" autocomplete="off" spellcheck="false">`}
   <div class="row"><button class="btn d" id="dgo" ${isApp?'':'disabled'}>${isApp?'Delete':'Delete staff account'}</button><button class="btn g" id="dno">Cancel</button></div>`);
  if(isApp&&rec.admission_decision==='approved'){m.querySelector('#dgo').disabled=true;const info=document.createElement('p');info.className='notice e';info.textContent='Admitted students cannot be deleted. This restriction is enforced by the database.';m.querySelector('#dgo').before(info);return;}
  const chk=()=>{if(!isApp)m.querySelector('#dgo').disabled=!(m.querySelector('#dc').value.trim().toLowerCase()===String(code).toLowerCase()&&m.querySelector('#dr').value.trim().length>=5)};
  if(!isApp)m.querySelector('#dc').oninput=chk;m.querySelector('#dr').oninput=chk;m.querySelector('#dno').onclick=()=>m.remove();
  m.querySelector('#dgo').onclick=async e=>{const b=e.target;b.disabled=true;b.textContent='Deleting...';
   try{if(m.querySelector('#dx').checked){const blob=new Blob([JSON.stringify(rec,null,2)],{type:'application/json'}),u=document.createElement('a');u.href=URL.createObjectURL(blob);u.download=(isApp?'application-':'staff-')+String(code).replace(/[^\w.-]/g,'_')+'.json';u.click()}
    await api('admin-delete',{kind,id,confirm:isApp?code:m.querySelector('#dc').value.trim(),reason:isApp?'Not admitted: '+(m.querySelector('#dr').value.trim()||'deleted by the office'):m.querySelector('#dr').value.trim(),deleteAccount:!!(m.querySelector('#da')&&m.querySelector('#da').checked)});
    m.remove();toast(isApp?'Deleted.':'Staff account deleted.');await load();render()}catch(err){b.disabled=false;b.textContent=isApp?'Delete':'Delete staff account';toast(err.message,1)}}}
 const dateIso=(d,end)=>d?new Date(d+(end?'T23:59:59':'T00:00:00')).toISOString():null;
 /* ======== permissions-aware helpers, attention list, landing ======== */
 const FALLBACK={registrar:{applications:'write',payments:'read',intakes:'write',courses:'read',lecturers:'read',results:'read'},finance:{applications:'read',payments:'write',intakes:'read',courses:'read',lecturers:'read'},academic:{applications:'read',intakes:'write',courses:'write',lecturers:'write',results:'write'},exam_officer:{results:'write',courses:'read',intakes:'read'},operations:{applications:'read',intakes:'read',courses:'read',lecturers:'read'},viewer:{applications:'read',intakes:'read',courses:'read',lecturers:'read'}};
 // The calendar is for the people who work by it, not for finance, HR or viewers.
 const hasCalendar=()=>['administrator','academic','registrar','exam_officer'].includes(me.role);
 const NAV2=[['overview','Home',()=>true],['calendar','Academic calendar',()=>hasCalendar()],['apps','Applicants',()=>lvl('applications')!=='none'],['students','Admitted students',()=>lvl('applications')!=='none'],['addStudent','Add one student',()=>can('adm')&&['administrator','registrar'].includes(me.role)],['bulkImport','Register many students',()=>can('adm') && ['administrator','registrar'].includes(me.role)],['payments','Payments',()=>lvl('payments')!=='none'],['enrolment','Extra course requests',()=>can('pay')||['administrator','registrar','academic'].includes(me.role)],['intakes','Start dates (intakes)',()=>lvl('intakes')!=='none'],['appQuestions','Application questions',()=>isAdmin||(me.role==='registrar'&&can('adm'))],['courses','Courses',()=>lvl('courses')!=='none'],['media','Homepage gallery',()=>lvl('media')==='write'],['lecturers','Tutors',()=>lvl('lecturers')!=='none'],['examPortal','Exam Portal',()=>isAdmin||me.role==='academic'],['results','Course results',()=>lvl('results')!=='none'],['attendance','Attendance',()=>isAdmin||['academic','registrar','operations','viewer'].includes(me.role)],['materials','Course materials',()=>isAdmin||me.role==='academic'],['documents','Student documents',()=>lvl('applications')!=='none'],['docTemplates','Documents',()=>isAdmin],['integrations','Communications & AI settings',()=>isAdmin],['intelligence','Reports & analytics',()=>true],['deferments','Deferral requests',()=>lvl('applications')!=='none'],['profileChanges','Changes to student details',()=>D.profileWaiting!=null],['payset','Payment methods',()=>isAdmin],['grading','Grading & scores',()=>isAdmin],['signatures','Signatures & rules',()=>isAdmin],['backups','Backups',()=>isAdmin],['team','Users & accounts',()=>isAdmin],['perms','Role permissions',()=>isAdmin],['site','Website settings',()=>isAdmin||(me.role==='operations'&&lvl('website_settings')==='write')],['audit','Activity log',()=>lvl('governance_audit')!=='none'],['health','System health',()=>lvl('governance_health')!=='none'],['release','Release checks',()=>isAdmin||me.role==='academic'],['recruitmentDeletion','Careers data deletion requests',()=>isAdmin],['records','Record keeping',()=>isAdmin],['danger','Restricted deletion',()=>isAdmin]];
 const NAV_GROUPS=[
  {key:'overview',label:'Home',ids:['overview']},
  {key:'students',label:'Students',ids:['apps','addStudent','bulkImport','students','enrolment','deferments','profileChanges','documents','intakes','appQuestions'],
   sections:[['Applying',['apps','addStudent','bulkImport']],['Admitted',['students','enrolment','deferments','profileChanges','documents']],['Setting up applications',['intakes','appQuestions']]]},
  {key:'academic',label:'Teaching',ids:['courses','lecturers','attendance','materials','examPortal','results','calendar']},
  {key:'finance',label:'Finance',ids:['payments','payset']},
  {key:'reports',label:'Reports',ids:['intelligence','audit']},
  {key:'settings',label:'Settings',ids:['team','perms','signatures','grading','docTemplates','integrations','site','media','health','backups','release','records','recruitmentDeletion','danger'],
   // Everyday work first, permanent deletion last. Each group fills its row.
   sections:[['People & access',['team','perms','signatures']],['Results & documents',['grading','docTemplates']],['Public website',['site','media']],['Messages & system care',['integrations','health','backups','release']],['Old records & deletion',['records','recruitmentDeletion','danger']]]}
 ];
 // Plain-language purpose shown under each page heading (where the page has none of its own).
 const PURPOSE={students:'Everyone with a place, with their courses, package progress and fees.',signatures:'Who has added a signature, and the rules for signing and for the calendar.',grading:'How many marks attendance, CA and exams carry, and the grades.',backups:'Download a locked copy of everything, and set the weekly reminder.',results:'Enter or upload marks. The Academic Coordinator or an Exam Officer approves and publishes them.',records:'Choose how long old records are kept before they are cleared.',appQuestions:'What applicants are asked when they apply. Reword the standard questions, or add your own.',calendar:'Term dates, holidays and exam periods for the whole academy.',attendance:'Attendance for each course from the registers tutors take. Late counts as attended; excused lectures are left out. Export a course to open it in Excel.',materials:'Notes, slides and files for each course. Only students admitted to the course (and intake, if one is chosen) can open them.',overview:'Your tasks for today, and a summary of your work areas.',apps:'People who applied and are not admitted yet. Check each form, decide, or remove the record.',addStudent:'Register one person and their courses, and admit them at once if you wish.',bulkImport:'Register several students at once from a spreadsheet.',payments:'Check and confirm payments made by applicants and students.',enrolment:'Students asking for another course, and the payments for them.',intakes:'Start dates for each group of students (also called intakes). Open, close or add a start date.',courses:'The courses offered, their fees and whether they appear on the website.',media:'Photos shown in the gallery on the homepage.',lecturers:'Tutors, the courses they teach and how their classes are going.',examPortal:'Create exams, add candidates, open and close exams, and mark submissions.',documents:'Open a student’s issued documents, and approve results, transcripts and certificates for issue.',docTemplates:'The design, letterhead and wording of every document. One save changes them all, old and new.',integrations:'Email, WhatsApp and AI assistant settings.',intelligence:'Figures and charts about applications, students, payments and exams.',deferments:'Students asking to move their course to a later start date.',profileChanges:'Check a new name, birth date, gender or photo before it goes into the record.',payset:'How applicants can pay: bank transfer and online payment providers.',team:'Staff accounts: approve new staff, change roles and remove access.',perms:'Choose what each staff role can see and change.',site:'Your website name, logo, colours, contact details and homepage text.',audit:'Who changed what, and when. The 10 most recent actions are shown; filter by type or date, or search.',health:'Checks that the system and its connections are working.',release:'Checks to run before a new version goes live.',recruitmentDeletion:'Requests from job applicants to delete their data.',danger:'Permanent deletion of records. For administrators only; it cannot be undone.'};
 const navLabel=v=>(NAV2.find(x=>x[0]===v)||[])[1]||'';
 /* ---- Areas and hub pages (V20.3): the sidebar lists 7 areas; an area with two or more pages for this
    person opens a hub of cards (js/hub-cards.js), one card per page. Page addresses (#id) are unchanged. ---- */
 const AREA_INTRO={students:'From first application to final documents.',academic:'Courses, tutors, attendance, learning materials, exams, results and the academic calendar.',finance:'Payments waiting to be checked and the ways applicants pay.',reports:'Figures that help decisions, and a record of who did what.',settings:'Staff access, grading, documents and messages, the public website, backups and record keeping.'};
 const AREA_ICON={overview:'home',students:'users',academic:'book',finance:'card',reports:'chart',settings:'gear'};
 const PAGE_ICON={students:'users',signatures:'pen',grading:'star',backups:'folder',results:'chart',apps:'inbox',records:'archive',appQuestions:'list',addStudent:'userPlus',bulkImport:'layers',intakes:'calendar',deferments:'clock',profileChanges:'pen',documents:'doc',enrolment:'layers',courses:'book',lecturers:'teacher',attendance:'check',materials:'folder',examPortal:'exam',calendar:'calendar',payments:'card',payset:'bank',intelligence:'chart',audit:'list',team:'users',perms:'key',site:'globe',media:'image',docTemplates:'doc',integrations:'chat',health:'pulse',release:'shield',recruitmentDeletion:'trash',danger:'alert'};
 // Two pages that belong together share one card and one heading, with a switch between them. Each keeps its own address and permission.
 const JOIN=[{title:'Add students',text:'Register one person with their courses, or many at once from a spreadsheet.',ids:{addStudent:'One student',bulkImport:'Many at once'}},{title:'Requests',text:'Students asking for another course, a later start, or a change to their name or photo.',ids:{enrolment:'Extra courses',deferments:'Deferrals',profileChanges:'Details'}}];
 const joined=id=>{const j=JOIN.find(x=>id in x.ids),ids=j?Object.keys(j.ids).filter(x=>navf().some(n=>n[0]===x)):[];return ids.length>1?{...j,open:ids}:null};
 // Addresses of pages that have moved still open the right place.
 const MOVED={letterhead:()=>{docTab='design';return'docTemplates'},certificate:()=>{docTab='certificate';return'docTemplates'},archives:()=>{if(!isAdmin)return'apps';applicationsPage?.filterBy('Archived');return'apps'},'area-admissions':()=>'area-students'},moved=v=>Object.hasOwn(MOVED,v)?MOVED[v]():v;let docTab='';
 const areaId=k=>'area-'+k;
 const areaPages=g=>{const ok=new Set(navf().map(n=>n[0]));return g.ids.filter(id=>ok.has(id))},cardPages=g=>areaPages(g).filter(id=>{const j=joined(id);return!j||j.open[0]===id});
 const hubAreas=()=>NAV_GROUPS.filter(g=>g.key!=='overview'&&cardPages(g).length>1);
 const isView=v=>navf().some(n=>n[0]===v)||hubAreas().some(g=>areaId(g.key)===v);
 const areaOf=v=>NAV_GROUPS.find(g=>g.ids.includes(v)||areaId(g.key)===v);
 // A menu that holds one page for this person carries the name of that page, so it never promises more than it opens.
 const areaLabel=g=>{const c=cardPages(g);return g.key!=='overview'&&c.length===1?joined(c[0])?.title||navLabel(c[0]):g.label};
 const BADGE_WORDS={payments:'payments waiting for verification',apps:'forms waiting for a decision',deferments:'deferral requests to review',profileChanges:'detail changes to check',enrolment:'extra-course items waiting',team:'staff waiting for approval'};
 const pageBadge=id=>{
  if(id==='payments')return can('pay')?verify().length:0;
  if(id==='apps')return lvl('applications')!=='none'?live().filter(a=>submitted(a)&&a.admission_decision==='pending').length:0;
  if(id==='deferments')return lvl('applications')!=='none'?(D.deferments||[]).filter(d=>d.status==='pending').length:0;
  if(id==='profileChanges')return D.profileWaiting||0;
  if(id==='enrolment')return (can('pay')?D.adds.filter(x=>x.status==='payment_claimed').length:0)+((isAdmin||['registrar','academic'].includes(me.role))?D.adds.filter(x=>x.status==='approval_pending').length:0);
  if(id==='team')return isAdmin?D.staff.filter(s=>s.status==='pending').length:0;
  return 0};
 const hubView=g=>{const pages=cardPages(g),card=id=>{const j=joined(id),n=(j?j.open:[id]).reduce((t,x)=>t+pageBadge(x),0);return{id,title:j?j.title:navLabel(id),text:j?j.text:PURPOSE[id]||'',icon:PAGE_ICON[id],tone:id==='danger'?'danger':'',badge:n||'',badgeLabel:n+' '+(!j&&BADGE_WORDS[id]||'waiting')}};
  const sections=g.sections?g.sections.map(([heading,ids])=>({heading,cards:ids.filter(id=>pages.includes(id)).map(card)})):[{cards:pages.map(card)}];
  return window.AHHub?window.AHHub.html({title:g.label,intro:AREA_INTRO[g.key],sections}):'<h1>'+esc(g.label)+'</h1><div class="row">'+pages.map(id=>'<button type="button" class="btn g" data-go="'+id+'">'+esc(navLabel(id))+'</button>').join('')+'</div>'};
 NAV_GROUPS.forEach(g=>{if(g.key!=='overview')V[areaId(g.key)]=()=>hubView(g)});

 const moduleForNav={results:'results',apps:'applications',students:'applications',appQuestions:'applications',addStudent:'applications',bulkImport:'applications',payments:'payments',enrolment:'payments',intakes:'intakes',courses:'courses',media:'media',lecturers:'lecturers',examPortal:'courses',attendance:'lecturers',materials:'courses',documents:'applications',deferments:'applications',profileChanges:'applications',site:'website_settings',audit:'governance_audit',health:'governance_health'};
 const navf=()=>{const role=D.roles.find(r=>r.code===me.role),selected=role?.dashboard_modules||[],restrict=!isAdmin&&role&&(!role.is_system||selected.length>0);return NAV2.filter(n=>n[2]()&&(!restrict||n[0]==='overview'||n[0]==='calendar'||(moduleForNav[n[0]]&&selected.includes(moduleForNav[n[0]])))&&(isAdmin||n[0]==='overview'||(D.tabSettingsReady&&!D.hiddenTabs.includes('admin.'+(n[0]==='students'?'apps':n[0])))))};
 V.attendance=()=>'<h1>Attendance</h1><div id="attRoot" aria-live="polite"></div>';
V.materials=()=>'<h1>Course materials</h1><div id="matRoot" aria-live="polite"></div>';
V.calendar=()=>'<h1>Academic calendar</h1><p class="sub">'+((isAdmin||me.role==='academic')?'Set up a calendar for each intake and publish it. Students and tutors see it on their own pages, never on the public website.':'The published academic calendar. Plan your work around its periods.')+'</p><div id="calRoot" aria-live="polite"></div>';
 V.examPortal=()=>'<div id="examPortalRoot" aria-live="polite"><p class="sub">Loading the Exam Portal…</p></div>';
 V.integrations=()=>'<h1>Communications &amp; AI settings</h1><div id="emailSenderRoot" aria-live="polite"></div><div id="integrationsRoot" aria-live="polite">Loading settings…</div><div id="aiAssistRoot" aria-live="polite"></div><details class="panel" id="whatsappSettings"><summary>WhatsApp communications, provider &amp; campaigns</summary><p class="sub">Manage the approved provider, templates, campaigns and responses.</p><div id="whatsappPanel" aria-live="polite">Open this section to load WhatsApp settings.</div></details>';
 const landing=()=>{const r=me.role;if(r==='operations'&&navf().some(item=>item[0]==='site'))return'site';if(r==='registrar'&&lvl('applications')!=='none'){applicationsPage?.filterBy('Submitted');return'apps'}if(r==='finance'&&lvl('payments')!=='none')return'payments';if(r==='academic'&&lvl('lecturers')!=='none')return'lecturers';if(r==='exam_officer'&&lvl('results')!=='none')return'results';return'overview'};
 const attention=()=>{const t=[],n1=verify().length,n2=live().filter(a=>submitted(a)&&a.admission_decision==='pending').length,n3=D.adds.filter(x=>x.status==='payment_claimed').length,n4=D.adds.filter(x=>x.status==='approval_pending').length,n5=D.staff.filter(s=>s.status==='pending').length;
  if(lvl('payments')!=='none'&&n1)t.push(['payments',n1+' payment'+(n1>1?'s':'')+' waiting for verification']);if(n3&&can('pay'))t.push(['enrolment',n3+' extra-course payment'+(n3>1?'s':'')+' to confirm']);if(n4&&(isAdmin||['registrar','academic'].includes(me.role)))t.push(['enrolment',n4+' extra-course approval'+(n4>1?'s':'')+' waiting']);
  if(lvl('applications')!=='none'&&n2)t.push(['apps',n2+' submitted form'+(n2>1?'s':'')+' waiting for an admissions decision',{st:'Submitted'}]);
  const n6=(D.deferments||[]).filter(d=>d.status==='pending').length;if(lvl('applications')!=='none'&&n6)t.push(['deferments',n6+' deferral request'+(n6>1?'s':'')+' to review']);
  if(D.profileWaiting)t.push(['profileChanges',D.profileWaiting+' change'+(D.profileWaiting>1?'s':'')+' to student details to check']);
  {const al=D.alerts||[],u=al.filter(x=>x.severity==='urgent').length;if(isAdmin&&al.length)(u?t.unshift.bind(t):t.push.bind(t))(['health',(u?u+' urgent system alert'+(u>1?'s':''):al.length+' system warning'+(al.length>1?'s':''))+' to look at'])}
  if(isAdmin&&D.backupDue)t.push(['backups','Download this week\'s backup']);
  {const w=D.waiting||{};if(mayOpen('results')){if(w.approve)t.push(['results',w.approve+' result'+(w.approve>1?'s':'')+' waiting for your approval']);if(w.publish)t.push(['results',w.publish+' approved result'+(w.publish>1?'s':'')+' to publish'])}}
  if(isAdmin&&n5)t.push(['team',n5+' staff registration'+(n5>1?'s':'')+' waiting for approval']);
  return `<section class="panel tasks" aria-labelledby="tasksTitle"><h2 id="tasksTitle">Your tasks today</h2>${t.length?`<ul class="task-list">${t.map(x=>`<li><button type="button" class="task-item" ${toAttr(x[0],x[2])}><span>${esc(x[1])}</span><span class="task-go" aria-hidden="true">Open ›</span></button></li>`).join('')}</ul>`:'<p class="sub" style="margin:0">Nothing is waiting for you. Well done.</p>'}${D.action?`<h3 class="tasks-sub">At a glance</h3><div class="cards">${homeCard('apps','Applications to review',D.action.applications_review,{to:{st:'To review'}})}${homeCard('payments','Payments to check',D.action.payments_review)}${homeCard('deferments','Deferral requests',D.action.deferments_review)}${homeCard('students','Students',D.action.students,{to:{}})}</div>`:''}</section>`};
 /* ======== Payment methods: js/admin/payment-methods.js ======== */
 const payMethods=window.AHAdminPayments?window.AHAdminPayments.make({D,isAdmin,esc,fnUrl,modal,toast,api,load:()=>load(),render:k=>render(k)}):null;
 V.payset=()=>payMethods?payMethods.view():'<h1>Payment methods</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 /* ======== Course enrolment (extra courses): js/admin/enrolment.js ======== */
 const enrolmentPage=window.AHAdminEnrolment?window.AHAdminEnrolment.make({sb,D,me,isAdmin,can,esc,naira,tbl,trow,toast,askNote:(...a)=>askNote(...a),load:()=>load(),render:k=>render(k)}):null;
 V.profileChanges=()=>'<h1>Changes to student details</h1><div id="pcRoot" aria-live="polite"></div>';
 V.enrolment=()=>enrolmentPage?enrolmentPage.view():'<h1>Course enrolment</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 /* ======== Role permissions: js/admin/roles.js ======== */
 const rolesPage=window.AHAdminRoles?window.AHAdminRoles.make({sb,D,esc,toast,modal,load:()=>load(),render:k=>render(k)}):null;
 V.perms=()=>rolesPage?rolesPage.view():'<h1>Role permissions</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 /* ======== Courses (governed course catalogue): js/admin/courses.js ======== */
 const coursesPage=window.AHAdminCourses?window.AHAdminCourses.make({sb,D,me,isAdmin,esc,naira,tbl,trow,toast,modal,askNote,can,load:()=>load(),render:k=>render(k)}):null;
 V.courses=()=>coursesPage?coursesPage.view():'<h1>Courses</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 /* ======== Homepage gallery and Website settings: js/admin/gallery.js, website.js (both upload through site-assets.js) ======== */
 const uploadAsset=window.AHAdminAssets?window.AHAdminAssets.make({sb}).uploadAsset:async()=>{throw new Error('Photo upload did not load. Refresh the page to try again.')};
 const galleryPage=window.AHAdminGallery?window.AHAdminGallery.make({sb,C,esc,toast,uploadAsset}):null;
 V.media=()=>galleryPage?galleryPage.view():'<h1>Homepage gallery</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 const websitePage=window.AHAdminWebsite?window.AHAdminWebsite.make({sb,C,fnUrl,D,me,esc,toast,uploadAsset,render:k=>render(k)}):null;
 V.site=()=>websitePage?websitePage.view():'<h1>Website settings</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 /* ================= PHASE 8: INTELLIGENCE + STUDENT 360 ================= */
 const fmtDate=x=>x?new Date(x).toLocaleString():'';
 const docTitle={admission_letter:'Admission Letter',deferment_letter:'Deferment Letter',payment_receipt:'Payment Receipt',academic_transcript:'Academic Transcript',result_statement:'Academic Result Statement',certificate:'Certificate of Completion'};
 const printDocument=async(d,key)=>{
   const app=d.application||{};if(!app.id)return toast('Select a valid student application.',1);
   try{
     const {data:{session}}=await sb.auth.getSession();if(!session)throw Error('Please sign in again');
     const r=await fetch(fnUrl('student-document'),{method:'POST',headers:{Authorization:'Bearer '+session.access_token,apikey:C.SUPABASE_ANON_KEY,'Content-Type':'application/json'},body:JSON.stringify({preview:true,application_id:app.id,document_key:key})});
     if(!r.ok){const x=await r.json().catch(()=>({}));throw Error(x.error||'Preview could not be rendered');}
     const url=URL.createObjectURL(await r.blob());const m=modal(`<h3>${esc(docTitle[key]||'Official document')} · Preview only</h3><p class="sub">This PDF is marked NOT ISSUED. Formal issuance requires an archived document.</p><iframe title="Student document PDF preview" style="width:100%;height:65vh;border:1px solid #ddd"></iframe><div class="row"><button class="btn g" id="close">Close</button></div>`);m.querySelector('.mbox').style.maxWidth='830px';m.querySelector('iframe').src=url;m.querySelector('#close').onclick=()=>{URL.revokeObjectURL(url);m.remove()};
   }catch(e){toast(e.message||'Document preview failed.',1)}
 };
 async function openStudent360(query){
   const r=await sb.rpc('admin_student_360',{p_query:query});
   if(r.error)return toast(r.error.message,1);
   const hits=r.data||[];
   const m=modal(`<h3>Student 360°</h3><p class="sub">Search across student ID, name, email and phone. Select a record to open the complete operational profile.</p><div class="tools"><input id="s360q" value="${esc(query||'')}" placeholder="Search student…"><button class="btn" id="s360go">Search</button></div><div id="s360list">${hits.length?hits.map(x=>`<button class="btn g" data-s360="${x.id}" style="display:block;width:100%;text-align:left;margin:6px 0"><b>${esc(x.name||'-')}</b><br><small>${esc(x.student_id||'No ID')} · ${esc(x.email||'')} · ${esc(x.intake_label||'')} · ${x.course_count||0} courses</small></button>`).join(''):'<div class="notice i">No matching students found.</div>'}</div><div class="row"><button class="btn g" id="sx">Close</button></div>`);
   const bind=()=>m.querySelectorAll('[data-s360]').forEach(b=>b.onclick=()=>student360Detail(b.dataset.s360,m));
   bind();m.querySelector('#sx').onclick=()=>m.remove();m.querySelector('#s360go').onclick=async()=>{const q=m.querySelector('#s360q').value.trim();const z=await sb.rpc('admin_student_360',{p_query:q});if(z.error)return toast(z.error.message,1);m.querySelector('#s360list').innerHTML=(z.data||[]).map(x=>`<button class="btn g" data-s360="${x.id}" style="display:block;width:100%;text-align:left;margin:6px 0"><b>${esc(x.name||'-')}</b><br><small>${esc(x.student_id||'No ID')} · ${esc(x.email||'')} · ${esc(x.intake_label||'')} · ${x.course_count||0} courses</small></button>`).join('')||'<div class="notice i">No matching students found.</div>';bind();};
 }
 // An issued document opens as the finished file. A sample is drawn only for a type that has not been issued.
 const isCert=x=>x.document_type==='certificate',canOpenDoc=x=>x.status==='available'&&!!window.AHOfficialDocuments&&(isCert(x)?me.role==='academic':isAdmin||(me.role==='finance'&&x.document_type==='payment_receipt'));
 const samples=d=>Object.keys(docTitle).filter(k=>k!=='certificate'&&!(d.documents||[]).some(x=>x.status==='available'&&window.AHOfficialDocuments?.normalKey(x)===k));
 async function student360Detail(id,parent){
   const r=await sb.rpc('admin_student_360_detail',{p_application:id});if(r.error)return toast(r.error.message,1);const d=r.data||{},a=d.application||{},f=a.form_data||{};
   const m=modal(`<div class="row" style="margin:0;align-items:center"><div><h3 style="margin:0">${esc(a.name||'-')}</h3><small>${esc(a.student_id||'No Student ID')} · ${esc(a.email||'')}</small></div><span class="sp"></span><button class="btn g s" id="back">Back</button><button class="btn g s" id="close">Close</button></div>
   <div class="cards" style="margin-top:14px"><div class="card"><small>Application</small><b style="font-size:1rem">${esc(a.status||'')}</b></div><div class="card"><small>Admission</small><b style="font-size:1rem">${esc(a.admission_decision||'pending')}</b></div><div class="card"><small>Courses</small><b>${(d.courses||[]).length}</b></div><div class="card"><small>Results</small><b>${(d.results||[]).length}</b></div></div>
   <div class="two"><div class="panel"><h3>Profile &amp; admission</h3><div class="kv"><div><span>Phone</span><b>${esc(a.phone||f.phone||'')}</b></div><div><span>Intake</span><b>${esc(a.intake||'')}</b></div><div><span>Total</span><b>₦${Number(a.total_ngn||0).toLocaleString()}</b></div><div><span>Payment ref</span><b>${esc(a.pay_reference||'')}</b></div><div><span>Admission note</span><b>${esc(a.admission_note||'')}</b></div></div></div><div class="panel"><h3>Issued documents</h3>${(d.documents||[]).map((x,i)=>`<div class="s360-doc"><span>${esc(x.title)}<small>${x.status==='available'?(x.issued_at?'Issued '+esc(new Date(x.issued_at).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})):'Issued'):x.status==='replaced'?'Replaced by a newer one':'Being prepared'}</small></span>${canOpenDoc(x)?`<button type="button" class="btn s" data-issued="${i}" aria-label="${isCert(x)?'Download':'Open'} ${esc(x.title)}">${isCert(x)?'Download':'Open'}</button>`:''}</div>`).join('')||'<p class="sub">No issued documents yet.</p>'}${isAdmin&&samples(d).length?`<h4 class="s360-more">Preview, not issued</h4><div class="row">${samples(d).map(k=>`<button type="button" class="btn s g" data-doc="${k}">${docTitle[k]}</button>`).join('')}</div>`:''}</div></div>
   <div class="panel"><h3>Courses &amp; results</h3>${(d.courses||[]).map(c=>`<div style="padding:8px 0;border-bottom:1px solid #f3f4f6"><b>${esc(c.name)} (${esc(c.category)})</b><small> · ${esc(c.code)}${c.taking==='later'?' · Later in the package':c.deferred?' · Deferred':''}</small></div>`).join('')||'<p class="sub">No courses.</p>'}<div style="margin-top:10px">${(d.results||[]).map(x=>`<div class="row" style="align-items:center;justify-content:space-between"><span class="pill ${x.published?'ok':'wait'}" style="margin:2px">${esc(x.code)}: ${x.total??'-'} ${esc(x.band||'')} · ${x.grading_model==='legacy_ca_exam_obj_prac'?'Legacy':x.grading_model==='needs_review'?'Review required':'Current rules'}</span>${(['administrator','academic'].includes(me.role)&&(x.published||x.locked)?`<button class="btn s g" data-reopen-result="${x.result_id}">Reopen for correction</button>`:'')}</div>${x.grading_model==='legacy_ca_exam_obj_prac'?`<small>Historical CA ${x.ca??0}, Objective ${x.legacy_exam_obj??0}, Practical ${x.legacy_exam_prac??0}</small>`:''}`).join('')}</div></div>
   <div class="panel"><h3>Operational timeline</h3><ul class="act">${(d.timeline||[]).map(x=>`<li><b>${esc(x.to_state||'')}</b><br><small>${esc(fmtDate(x.created_at))}</small>${x.note?'<br>'+esc(x.note):''}</li>`).join('')||'<li>No lifecycle events recorded.</li>'}</ul></div>`);
   m.querySelector('#close').onclick=()=>m.remove();m.querySelector('#back').onclick=()=>{m.remove();openStudent360(queryFromParent(parent)||'')};m.querySelectorAll('[data-doc]').forEach(b=>b.onclick=async()=>{const was=b.textContent;b.disabled=true;b.textContent='Preparing…';try{await printDocument(d,b.dataset.doc)}finally{b.disabled=false;b.textContent=was}});m.querySelectorAll('[data-issued]').forEach(b=>b.onclick=async()=>{try{await window.AHOfficialDocuments.action(sb,C,d.documents[b.dataset.issued],isCert(d.documents[b.dataset.issued])?'download':'preview',b)}catch(e){toast(e.message||'The document could not be opened.',1)}});if(m.querySelector('[data-issued]'))window.AHOfficialDocuments.prepare(sb,C,d.documents.filter(x=>canOpenDoc(x)&&!isCert(x)));m.querySelectorAll('[data-reopen-result]').forEach(b=>b.onclick=async()=>{const reason=await askNote('Reopen result for correction','Explain the correction reason (at least 10 characters).','Reopen result');if(!reason)return;const rr=await sb.rpc('reopen_result_for_correction',{p_result:b.dataset.reopenResult,p_reason:reason});if(rr.error)return toast(rr.error.message,1);toast('Result reopened. The corrected result must be saved and published again.');m.remove();await student360Detail(id,parent);});
 }
 const queryFromParent=p=>p?.querySelector?.('#s360q')?.value?.trim()||'';
 /* ======== Student documents: js/admin/documents.js ======== */
 const documentsPage=window.AHAdminDocuments?window.AHAdminDocuments.make({sb,C,D,me,esc,name,tbl,trow,toast,student360Detail:(id,q)=>student360Detail(id,q),openStudent360:q=>openStudent360(q)}):null;
 V.documents=()=>documentsPage?documentsPage.view():'<h1>Student documents</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 /* ======== Documents (design, letterhead, wording, certificate): js/admin/documents-page.js, fetched with the page ======== */
 V.docTemplates=()=>'<h1>Documents</h1><div id="docRoot"><p class="sub">Loading…</p></div>';
 V.intelligence=()=>reportsPage?reportsPage.view():'<h1>Reports &amp; analytics</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 /* ======== Reports & analytics: js/admin/reports.js ======== */
 const reportsPage=window.AHAdminReports?window.AHAdminReports.make({sb,esc,toast,swr:(...a)=>swr(...a),openStudent360:q=>openStudent360(q)}):null;
 V.release=()=>releasePage?releasePage.view():'<h1>Release checks</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 /* ======== Release checks: js/admin/release-checks.js ======== */
 const releasePage=window.AHAdminRelease?window.AHAdminRelease.make({sb,esc,canSee:()=>isAdmin||me.role==='academic'}):null;
 /* ======== Activity log: js/admin/activity.js ======== */
 const activityPage=window.AHAdminActivity?window.AHAdminActivity.make({sb,canSee:()=>lvl('governance_audit')!=='none'}):null;
 V.audit=()=>activityPage?activityPage.view():'<h1>Activity log</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 /* ======== System health: js/admin/health.js ======== */
 const healthPage=window.AHAdminHealth?window.AHAdminHealth.make({sb,esc,toast,isAdmin,swr:(...a)=>swr(...a),canSee:()=>lvl('governance_health')!=='none',go:v=>go(v),pages:()=>navf().map(x=>x[0])}):null;
 const missing=t=>'<h1>'+t+'</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 V.grading=()=>window.AHAdminGrading?'<h1>Grading &amp; scores</h1>'+window.AHAdminGrading.view():missing('Grading &amp; scores');
 V.signatures=()=>'<h1>Signatures &amp; rules</h1><div id="certRoot"><p class="sub">Loading…</p></div>';
 V.backups=()=>'<h1>Backups</h1><div id="backupRoot" aria-live="polite"><p class="sub">Loading…</p></div>';
 V.health=()=>healthPage?healthPage.view():'<h1>System health</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 /* ======== Careers data deletion requests: js/admin/careers-deletion.js ======== */
 const careersDeletionPage=window.AHAdminCareersDeletion?window.AHAdminCareersDeletion.make({sb,isAdmin,esc,toast,askNote,fmtDate:x=>fmtDate(x)}):null;
 /* ======== Record keeping: js/admin/record-keeping.js ======== */
 const recordsPage=window.AHAdminRecordKeeping?window.AHAdminRecordKeeping.make({sb,isAdmin,esc,toast,api}):null;
 const resultsPage=window.AHAdminResults?window.AHAdminResults.make({sb,D,me,esc,toast,modal,mayOpen,open:v=>go(v)}):null;
 V.results=()=>resultsPage?resultsPage.view():'<h1>Course results</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 V.records=()=>recordsPage?recordsPage.view():'<h1>Record keeping</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';
 V.recruitmentDeletion=()=>careersDeletionPage?careersDeletionPage.view():'<h1>Careers data deletion requests</h1><div class="warnbox">This page did not load. Refresh the page to try again.</div>';

 function wireNew(M){
  if(view==='addStudent'&&addStudentPage)addStudentPage.wire(M);
  if(view==='bulkImport')window.AHCTBulkRegistration?.mount({root:M,api,toast,load,render});
  if(view==='records'&&recordsPage)recordsPage.wire(M);
  if(view==='results'&&resultsPage)resultsPage.wire(M);
  if(view==='recruitmentDeletion'&&careersDeletionPage)careersDeletionPage.wire(M);
  if(view==='release'&&releasePage)releasePage.wire(M);
  if(view==='health'&&healthPage)healthPage.wire(M);
  if(view==='grading'&&isAdmin)window.AHAdminGrading?.mount({root:M,sb,esc,toast});
  if(view==='signatures'&&isAdmin){const room=M.querySelector('#certRoot');AHLater('certificate').then(()=>{if(room.isConnected)window.AHAdminCertificate.rulesMount({root:room,sb,C,esc,toast,modal,askNote,fnUrl})}).catch(e=>{room.innerHTML='<div class="warnbox">'+esc(e.message)+'</div>'})}
  if(view==='docTemplates'&&isAdmin){const room=M.querySelector('#docRoot'),open=docTab,ahead=sb.rpc('document_design_settings').then(r=>r);docTab='';ahead.catch(()=>{});AHLater('documents').then(()=>{if(room.isConnected)window.AHAdminDocumentsPage.mount({root:room,open,ahead,sb,C,esc,toast,modal,askNote,api,fnUrl})}).catch(e=>{room.innerHTML='<div class="warnbox">'+esc(e.message)+'</div>'})}
  // The backup scripts arrive with the page (V20.29).
  if(view==='area-settings'&&isAdmin&&AHLater.spare())setTimeout(()=>AHLater('documents').catch(()=>{}),800);
  if(view==='backups'&&isAdmin){const room=M.querySelector('#backupRoot');AHLater('backup').then(()=>{if(room.isConnected)window.AHBackup.mount(room,{sb,esc,toast,config:C,email:me.email||session.user.email,changed:()=>{sb.rpc('system_alerts_list').then(r=>{if(!r.error&&r.data){D.alerts=r.data.open||[];D.backupDue=!!r.data.backup_due}})}})}).catch(()=>{room.innerHTML='<div class="warnbox">The backup page could not load. Refresh the page.</div>'})}
  if(view==='intelligence'&&reportsPage)reportsPage.wire(M);
  if(view==='audit'&&activityPage)activityPage.wire(M);
  M.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>goTo(b));
  if(view==='payset'&&payMethods)payMethods.wire(M);
  if(view==='deferments'&&defermentsPage)defermentsPage.wire(M);
  if(view==='profileChanges'){const room=M.querySelector('#pcRoot');AHLater('profilechanges').then(()=>{if(room.isConnected)window.AHAdminProfileChanges.mount({root:room,sb,esc,toast,isAdmin,count:n=>{D.profileWaiting=n},changed:async()=>{await load();if(view==='profileChanges')render(true)}})}).catch(e=>{room.innerHTML='<div class="warnbox">'+esc(e.message)+'</div>'})}
  if(view==='payments'&&paymentsPage)paymentsPage.wire(M);
  if(view==='enrolment'&&enrolmentPage)enrolmentPage.wire(M);
  if(view==='perms'&&rolesPage)rolesPage.wire(M);
  if(view==='site'&&(isAdmin||(me.role==='operations'&&lvl('website_settings')==='write')))websitePage?.wire(M);
  if(view==='media'&&can('media')&&galleryPage)galleryPage.wire(M);
  if(view==='courses'&&coursesPage)coursesPage.wire(M)}
 async function renderWhatsAppPanel(){
  const root=$('#whatsappPanel');if(!root)return;
  try{
   const data=await api('admin-communications',{action:'overview'}),p=data.provider||{},recipients=data.recipients||{students:[],staff:[]};
   root.innerHTML=[
    '<div class="notice i"><b>Policy-aware delivery.</b> Business-initiated messages use an approved WhatsApp template. Free-form chatbot and support replies are limited to the customer-initiated 24-hour service window. Provider secrets are write-only and encrypted on the server.</div>',
    '<section class="panel"><h3>Provider connection</h3><div class="grid">',
    '<label>Provider<input class="in" id="waProvider" value="Meta WhatsApp Cloud API" readonly></label>',
    '<label>Graph API version<input class="in" id="waGraph" maxlength="20" placeholder="v22.0"></label>',
    '<label>Phone-number ID<input class="in" id="waPhoneId" maxlength="160"></label>',
    '<label>Business account ID <small>(optional)</small><input class="in" id="waBusinessId" maxlength="160"></label>',
    '<label>Approved default template<input class="in" id="waTemplate" maxlength="512" placeholder="admission_update"></label>',
    '<label>Template language<input class="in" id="waLanguage" maxlength="10" placeholder="en_US"></label>',
    '<label>Access token <small id="waTokenHint"></small><input class="in" id="waToken" type="password" autocomplete="new-password" placeholder="Leave empty to retain the saved value"></label>',
    '<label>App secret <small id="waSecretHint"></small><input class="in" id="waSecret" type="password" autocomplete="new-password" placeholder="Leave empty to retain the saved value"></label>',
    '<label>Webhook verify token <small id="waVerifyHint"></small><input class="in" id="waVerify" type="password" autocomplete="new-password" placeholder="Leave empty to retain the saved value"></label>',
    '</div><label class="f"><input id="waEnabled" type="checkbox"> Enable WhatsApp delivery after the connection has been verified.</label><label class="f"><input id="waBotEnabled" type="checkbox"> Enable the guidance chatbot for inbound text messages.</label><label class="f">Human handoff response<textarea id="waHandoffText" rows="2" maxlength="500"></textarea></label><label class="f">Meta webhook callback URL<input class="in" id="waWebhookUrl" readonly></label><div class="row"><button class="btn" id="waSave">Save secure settings</button></div><p class="sub" id="waProviderFeedback" style="margin:10px 0 0"></p></section>',
    '<section class="panel"><h3>Template campaign</h3><p class="sub">Choose only recipients with an explicit WhatsApp opt-in. The system resolves their stored WhatsApp number; no number is typed or exposed here.</p><div class="grid"><label>Subject / internal label<input class="in" id="waSubject" maxlength="140"></label><label>Approved template name<input class="in" id="waCampaignTemplate" maxlength="512"></label><label>Template language<input class="in" id="waCampaignLanguage" maxlength="10"></label></div><label class="f">Internal message preview <small>(not a free-form WhatsApp body)</small><textarea id="waPreview" rows="2" maxlength="700"></textarea></label><label class="f">Recipients<select id="waRecipients" multiple size="9" aria-label="Opted-in WhatsApp recipients"></select></label><div class="row"><button class="btn" id="waQueue">Queue approved template</button></div><p class="sub" id="waCampaignFeedback" style="margin:10px 0 0"></p></section>',
    '<section class="panel"><h3>Customer support handoffs</h3><p class="sub">Requests for a person pause the chatbot. Replies below are only sent while the 24-hour customer-service window is active.</p><div id="waHandoffs"></div></section>',
    '<section class="panel"><h3>Recent campaigns</h3><div id="waCampaigns"></div></section>'
   ].join('');
   const set=(id,value)=>{const el=root.querySelector('#'+id);if(el)el.value=value||'';};
   set('waGraph',p.graph_version||'v22.0');set('waPhoneId',p.phone_number_id);set('waBusinessId',p.business_account_id);set('waTemplate',p.default_template_name);set('waLanguage',p.default_template_language||'en_US');set('waHandoffText',p.chatbot_handoff_text);set('waWebhookUrl',fnUrl('whatsapp-webhook'));set('waCampaignTemplate',p.default_template_name);set('waCampaignLanguage',p.default_template_language||'en_US');
   root.querySelector('#waEnabled').checked=p.enabled===true;root.querySelector('#waBotEnabled').checked=p.chatbot_enabled!==false;
   root.querySelector('#waTokenHint').textContent=p.secret_hints?.access_token?'Saved '+p.secret_hints.access_token:'Required before enabling.';
   root.querySelector('#waSecretHint').textContent=p.secret_hints?.app_secret?'Saved '+p.secret_hints.app_secret:'Required before enabling.';
   root.querySelector('#waVerifyHint').textContent=p.secret_hints?.verify_token?'Saved '+p.secret_hints.verify_token:'Required before enabling.';
   const recipientSelect=root.querySelector('#waRecipients');
   for(const r of [...(recipients.students||[]),...(recipients.staff||[])]){
    const option=document.createElement('option');option.value=r.kind+':'+r.id;option.disabled=!r.whatsapp_available;
    option.textContent=(r.kind==='staff'?'Staff · ':'Student · ')+r.label+' · '+r.phone_hint+(r.whatsapp_available?'':' · no active opt-in');recipientSelect.append(option);
   }
   root.querySelector('#waSave').onclick=async e=>{const b=e.currentTarget,feedback=root.querySelector('#waProviderFeedback');b.disabled=true;feedback.textContent='Saving encrypted provider settings…';
    try{const out=await api('admin-communications',{action:'save_provider',provider_kind:'meta_cloud',enabled:root.querySelector('#waEnabled').checked,graph_version:root.querySelector('#waGraph').value.trim(),phone_number_id:root.querySelector('#waPhoneId').value.trim(),business_account_id:root.querySelector('#waBusinessId').value.trim(),default_template_name:root.querySelector('#waTemplate').value.trim(),default_template_language:root.querySelector('#waLanguage').value.trim(),chatbot_enabled:root.querySelector('#waBotEnabled').checked,chatbot_handoff_text:root.querySelector('#waHandoffText').value.trim(),secrets:{access_token:root.querySelector('#waToken').value.trim(),app_secret:root.querySelector('#waSecret').value.trim(),verify_token:root.querySelector('#waVerify').value.trim()}});feedback.textContent=out.provider?.enabled?'Saved and enabled. Complete Meta webhook verification with the callback URL above.':'Saved as a disabled draft.';root.querySelector('#waToken').value='';root.querySelector('#waSecret').value='';root.querySelector('#waVerify').value='';toast('WhatsApp settings saved.');}
    catch(err){feedback.textContent=err.message||'Settings could not be saved.';toast(feedback.textContent,1)}finally{b.disabled=false}};
   root.querySelector('#waQueue').onclick=async e=>{const b=e.currentTarget,feedback=root.querySelector('#waCampaignFeedback'),targets=[...recipientSelect.selectedOptions].map(o=>{const [kind,id]=o.value.split(':');return{kind,id}});if(!targets.length)return toast('Choose at least one opted-in recipient.',1);b.disabled=true;feedback.textContent='Creating the audited template campaign…';
    try{const out=await api('admin-communications',{action:'queue_campaign',subject:root.querySelector('#waSubject').value.trim(),template_name:root.querySelector('#waCampaignTemplate').value.trim(),template_language:root.querySelector('#waCampaignLanguage').value.trim(),message_preview:root.querySelector('#waPreview').value.trim(),targets});feedback.textContent=out.queued+' opted-in recipient(s) queued for template '+out.template_name+'.';toast('WhatsApp campaign queued.');await renderWhatsAppPanel();}
    catch(err){feedback.textContent=err.message||'Campaign could not be queued.';toast(feedback.textContent,1)}finally{b.disabled=false}};
   const campaignBox=root.querySelector('#waCampaigns');if(!(data.campaigns||[]).length)campaignBox.textContent='No WhatsApp campaigns yet.';else for(const c of data.campaigns||[]){const row=document.createElement('div');row.className='item';const title=document.createElement('b');title.textContent=(c.subject||'Untitled campaign')+' · '+c.template_name+' ('+c.template_language+')';const detail=document.createElement('p');detail.textContent=c.status+' · '+c.recipient_count+' recipient(s) · '+new Date(c.created_at).toLocaleString();row.append(title,detail);if(c.status==='queued'||c.status==='preparing'){const cancel=document.createElement('button');cancel.className='btn s r';cancel.textContent='Cancel queued delivery';cancel.onclick=async()=>{if(!confirm('Cancel unsent messages in this campaign?'))return;try{await api('admin-communications',{action:'cancel_campaign',campaign_id:c.id});toast('Queued delivery cancelled.');await renderWhatsAppPanel()}catch(err){toast(err.message,1)}};row.append(cancel)}campaignBox.append(row);}
   const handoffBox=root.querySelector('#waHandoffs');if(!(data.handoffs||[]).length)handoffBox.textContent='No conversations are awaiting a person.';else for(const h of data.handoffs||[]){const row=document.createElement('div');row.className='item';const title=document.createElement('b');title.textContent=h.name+' · '+h.phone_hint;const detail=document.createElement('p');detail.textContent=(h.last_message||'No readable text message')+' · requested '+new Date(h.handoff_requested_at||h.last_inbound_at).toLocaleString();const reply=document.createElement('textarea');reply.rows=2;reply.maxLength=1000;reply.placeholder='Write a support reply for the active 24-hour service window';const send=document.createElement('button');send.className='btn s';send.textContent='Send support reply';send.onclick=async()=>{const message=reply.value.trim();if(message.length<2)return toast('Enter a concise support reply.',1);send.disabled=true;try{await api('admin-communications',{action:'send_handoff_reply',conversation_id:h.id,message});toast('Support reply queued.');reply.value=''}catch(err){toast(err.message,1)}finally{send.disabled=false}};const close=document.createElement('button');close.className='btn s g';close.textContent='Close handoff';close.onclick=async()=>{try{await api('admin-communications',{action:'close_handoff',conversation_id:h.id});toast('Handoff closed.');await renderWhatsAppPanel()}catch(err){toast(err.message,1)}};const actions=document.createElement('div');actions.className='row';actions.append(send,close);row.append(title,detail,reply,actions);handoffBox.append(row);}
  }catch(err){root.textContent='WhatsApp administration could not be loaded: '+(err.message||'Unknown error');}
 }
 function wire(){const M=$('#main');
  if((view==='apps'||view==='students')&&applicationsPage)applicationsPage.wire(M);
  if(view==='intakes'&&intakesPage)intakesPage.wire(M);
  if(view==='appQuestions'&&questionsPage)questionsPage.wire(M);
  if(view==='overview'&&window.AHCalendar)window.AHCalendar.notice({sb,role:me.role,into:$('[data-cal-note]'),empty:'No calendar date concerns you right now.',onOpen:hasCalendar()?()=>go('calendar'):null});
  if(view==='overview'&&$('#ovExams')){(async()=>{const box=$('#ovExams');const ovxBind=()=>box.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>goTo(b));if(ovxHtml){box.innerHTML=ovxHtml;ovxBind()}const r=await sb.rpc('portal_exam_analytics');if(!box.isConnected)return;if(r.error||!r.data){if(!ovxHtml)box.innerHTML='<h3>Exam Portal</h3><p class="sub" style="margin:0">Exam analytics are not available yet.</p>';return}
    // Exam totals by course and category, from the database (portal_exam_analytics).
    const E=r.data.exams||[],T=E.reduce((t,e)=>{t.n++;if(e.status==='published')t.live++;t.cand+=e.candidates;t.enr=(t.enr||0)+(e.enrolled_candidates||0);t.ext=(t.ext||0)+(e.not_enrolled_candidates||0)+(e.other_course_candidates||0);t.sub+=e.submitted;t.mark+=e.to_mark;t.marked+=e.marked;t.flag+=e.flagged;t.auto+=e.auto_submitted;t.p+=e.passed;t.pd+=e.pass_den;if(e.results_published)t.pub++;if(e.avg_pct!=null&&e.marked){t.w+=e.avg_pct*e.marked;t.wn+=e.marked}return t},{n:0,live:0,cand:0,sub:0,mark:0,marked:0,flag:0,auto:0,p:0,pd:0,pub:0,w:0,wn:0});
    const pc=v=>v==null?'–':(Math.round(v*10)/10)+'%',card=(l,v,n,cls,to)=>homeCard('examPortal',l,v,{note:n,cls,to:to||{stats:true}}),open=mayOpen('examPortal');
    const cat={};E.forEach(e=>{const k=e.category||'No category';const c=cat[k]=cat[k]||{n:0,cand:0,sub:0,mark:0,w:0,wn:0,p:0,pd:0};c.n++;c.cand+=e.candidates;c.sub+=e.submitted;c.mark+=e.to_mark;c.p+=e.passed;c.pd+=e.pass_den;if(e.avg_pct!=null&&e.marked){c.w+=e.avg_pct*e.marked;c.wn+=e.marked}});
    const ovxNew=`<h3>Exam Portal</h3><div class="cards">${card('Exams',T.n,T.live+' published','o',{})}${card('Candidates linked',T.cand,(T.enr||0)+' enrolled students · '+(T.ext||0)+' not enrolled · '+T.sub+' submitted')}${card('Awaiting marking',T.mark,T.marked+' marked',T.mark?'warn':'',{status:'mark'})}${card('Average score',pc(T.wn?T.w/T.wn:null),T.wn?T.wn+' marked scripts':'No marked scripts yet')}${card('Pass rate',pc(T.pd?T.p*100/T.pd:null),T.pd?T.p+' of '+T.pd+' passed':'No pass marks set')}${card('Results published',T.pub,'of '+T.n+' exams')}${card('Supervision flags',T.flag,T.auto+' submitted automatically',T.auto?'warn':'',{status:'flagged'})}</div>${E.length?`<div class="tw"><table class="rt"><thead><tr><th>Category</th><th>Exams</th><th>Candidates</th><th>Submitted</th><th>To mark</th><th>Average</th><th>Pass rate</th></tr></thead><tbody>${Object.keys(cat).sort().map(k=>{const c=cat[k];return `<tr><td data-l="Category">${open&&k!=='No category'?`<button type="button" class="card-link" ${toAttr('examPortal',{cat:k})}>${esc(k)}</button>`:`<b>${esc(k)}</b>`}</td><td data-l="Exams">${c.n}</td><td data-l="Candidates">${c.cand}</td><td data-l="Submitted">${c.sub}</td><td data-l="To mark">${c.mark}</td><td data-l="Average">${pc(c.wn?c.w/c.wn:null)}</td><td data-l="Pass rate">${pc(c.pd?c.p*100/c.pd:null)}</td></tr>`}).join('')}</tbody></table></div>`:''}${open?`<button class="btn s g" ${toAttr('examPortal',{})}>Open Exam Portal</button>`:''}`;
    // Shown from cache at once on later visits; repainted only when the figures change.
    if(ovxNew!==ovxHtml){ovxHtml=ovxNew;box.innerHTML=ovxNew;ovxBind()}})()}
  if(view==='lecturers'&&tutorsPage)tutorsPage.wire(M);
  if(view==='team'&&usersPage)usersPage.wire(M);
  if(view==='danger'&&deletionPage)deletionPage.wire(M);
  if(view==='documents'&&documentsPage)documentsPage.wire(M);
  if(view==='attendance'){const r=M.querySelector('#attRoot');if(window.AHLearning)window.AHLearning[isAdmin||me.role==='academic'?'tutorAttendance':'report']({root:r,bare:true,sb,toast,esc,day,lectures:D.lectures||[],none:'No lectures have taken place yet. Plan one under Teaching, Tutors; its register opens here from the lecture date.',courses:(D.courses||[]).map(c=>({code:c.code,name:c.name,category:c.category})),intakes:D.allIntakes||[]});else r.textContent='Attendance could not load. Refresh the page.'}
if(view==='materials'){const r=M.querySelector('#matRoot');if(window.AHLearning)window.AHLearning.tutorMaterials({root:r,sb,toast,esc,bare:true,userId:me.id,canRemoveAll:true,courses:(D.courses||[]).map(c=>({code:c.code,name:c.name,category:c.category})),intakes:D.allIntakes||[]});else r.textContent='Course materials could not load. Refresh the page.'}
if(view==='calendar'){if(window.AHCalendar)window.AHCalendar.view({root:M.querySelector('#calRoot'),sb,toast,role:me.role,canEdit:isAdmin||me.role==='academic'});else M.querySelector('#calRoot').innerHTML='<div class="notice e">The calendar module did not load. Refresh the page.</div>'}
  if(view==='examPortal'){const r=M.querySelector('#examPortalRoot');AHLater('exams').then(()=>{if(r.isConnected)window.AHExamManager.mount({root:r,sb,toast,esc,mode:'coordinator',addStudent:mayOpen('addStudent')?p=>{window.AHAddStudentPrefill=p;go('addStudent')}:null,addCourse:['administrator','registrar','academic'].includes(me.role)?email=>{const a=live().find(x=>x.admission_decision==='approved'&&String(x.profiles?.email||'').toLowerCase()===String(email).toLowerCase());a?addStudentPage?.addCourse(a):toast('Open this student under Students to add a course.',1)}:null,canCreate:true,isAdmin:me.role==='administrator',userId:me.id,courses:(D.courses||[]).map(c=>({code:c.code,name:c.name,category:c.category}))})}).catch(()=>{r.textContent='The Exam Portal could not load. Check your connection and refresh the page.'});}
  if(view==='integrations'&&isAdmin){const ai=M.querySelector('#aiAssistRoot'),ig=M.querySelector('#integrationsRoot');AHLater('integrations').then(()=>{if(!ig.isConnected)return;window.AHEmailSender.mount({root:M.querySelector('#emailSenderRoot'),sb,api,toast,esc,done:()=>window.AHAdminIntegrations.mount({root:ig,sb,toast,esc})});window.AHAiAssistantSettings.mount({root:ai,sb,toast});window.AHAdminIntegrations.mount({root:ig,sb,toast,esc})}).catch(()=>{ig.textContent='Integration settings are unavailable. Refresh and try again.'});let whatsappLoaded=false;const section=M.querySelector('#whatsappSettings');section.addEventListener('toggle',()=>{if(section.open&&!whatsappLoaded){whatsappLoaded=true;renderWhatsAppPanel()}});}
  wireNew(M)}
 
 // Navigation keeps the browser address in step (#view), so Back and Forward move between pages.
 function go(v,opts={}){v=moved(v);if(!isView(v))return;view=v;if(!opts.noPush&&location.hash!=='#'+v)history.pushState({v},'','#'+v);render()}
 window.addEventListener('popstate',()=>{const at=decodeURIComponent((location.hash||'').slice(1)),v=moved(at);if(v&&(v!==view||v!==at)&&isView(v)){view=v;render()}});
 // "You are here" trail and a plain-language purpose line on every page.
 function decoratePage(){const main=$('#main');if(!main)return;const g=areaOf(view),isHub=view.startsWith('area-'),hasHub=g&&hubAreas().includes(g),pair=isHub?null:joined(view),label=isHub?g.label:pair?pair.title:navLabel(view);
  const trail='<nav class="crumbs" aria-label="You are here"><ol><li>'+(view==='overview'?'<span aria-current="page">Home</span>':'<a href="#overview" data-crumb="overview">Home</a>')+'</li>'+(g&&g.key!=='overview'&&!isHub?(hasHub?'<li><a href="#'+areaId(g.key)+'" data-crumb="'+areaId(g.key)+'">'+esc(g.label)+'</a></li>':''):'')+(view!=='overview'?'<li><span aria-current="page">'+esc(label)+'</span></li>':'')+'</ol></nav>';
  main.insertAdjacentHTML('afterbegin',trail);
  const h1=main.querySelector('h1');if(h1&&!h1.children.length&&label&&h1.textContent.trim()!==label)h1.textContent=label;
  const after=h1&&h1.nextElementSibling;if(h1&&PURPOSE[view]&&!(after&&after.matches('p.sub')))h1.insertAdjacentHTML('afterend','<p class="page-purpose">'+esc(PURPOSE[view])+'</p>');
  if(!h1&&PURPOSE[view])main.querySelector('.crumbs').insertAdjacentHTML('afterend','<p class="page-purpose">'+esc(PURPOSE[view])+'</p>')
  if(pair&&h1){h1.insertAdjacentHTML('afterend','<nav class="doc-tabs" aria-label="'+esc(pair.title)+'">'+pair.open.map(id=>{const n=pageBadge(id);return '<a href="#'+id+'" data-crumb="'+id+'"'+(id===view?' aria-current="page"':'')+'>'+esc(pair.ids[id])+(n?' <span class="hub-badge" aria-label="'+n+' waiting">'+n+'</span>':'')+'</a>'}).join('')+'</nav>')}
  main.querySelectorAll('[data-crumb]').forEach(a=>a.addEventListener('click',e=>{if(e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey)return;e.preventDefault();go(a.dataset.crumb)}));}
 // "Find a page": filters the menu as you type; Enter opens the first match.
 function wireNavFind(){const box=$('#navFind');if(!box)return;const none=$('#navFindNone'),out=$('#navFindResults'),areas=$('#nav .nav-areas');
  // Searches every page this person may open (not only the 7 areas), by name or purpose line.
  const apply=()=>{const q=box.value.trim().toLowerCase();if(!q){out.hidden=true;out.innerHTML='';if(areas)areas.hidden=false;if(none)none.hidden=true;return null}
   const hits=navf().filter(n=>n[1].toLowerCase().includes(q)||(PURPOSE[n[0]]||'').toLowerCase().includes(q)).slice(0,12);
   out.innerHTML=hits.map(n=>{const g=areaOf(n[0]);return '<button type="button" data-find="'+n[0]+'">'+esc(n[1])+(g&&g.key!=='overview'?'<small>'+esc(g.label)+'</small>':'')+'</button>'}).join('');
   out.hidden=!hits.length;if(areas)areas.hidden=true;if(none)none.hidden=!!hits.length;
   out.querySelectorAll('[data-find]').forEach(b=>b.onclick=()=>{box.value='';apply();$('#nav').classList.remove('open');go(b.dataset.find)});
   return out.querySelector('[data-find]')};
  box.addEventListener('input',apply);box.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();const b=apply();if(b)b.click()}if(e.key==='Escape'){box.value='';apply()}})}
 function render(keep){const NAVF=navf();if(!isView(view))view=NAVF[0][0];const n=verify().length;
  const allowedTabs=new Set(NAVF.map(item=>item[0]));
  const hasWebsiteWorkspace=allowedTabs.has('site');
  const activeArea=areaOf(view)?.key;
  const grouped='<div class="nav-areas">'+NAV_GROUPS.map(g=>{const pages=areaPages(g);if(!pages.length)return'';
   const cards=cardPages(g),target=g.key==='overview'?'overview':cards.length===1?cards[0]:areaId(g.key),total=pages.reduce((sum,id)=>sum+pageBadge(id),0),on=activeArea===g.key;
   return '<button type="button" class="nav-area'+(on?' act':'')+'" data-v="'+target+'" data-area="'+g.key+'"'+(on?' aria-current="'+(view===target?'page':'true')+'"':'')+'>'+(window.AHHub?window.AHHub.icon(AREA_ICON[g.key]):'')+'<span>'+esc(areaLabel(g))+'</span>'+(total?'<span class="b" aria-label="'+total+' waiting">'+total+'</span>':'')+'</button>'}).join('')+'</div>';
  const activeRole=D.roles.find(r=>r.code===me.role),activeModules=activeRole?.dashboard_modules||[];
  const hrAccess=isAdmin||(['recruitment','hr_activities'].some(module=>lvl(module)!=='none'&&(!activeRole||(!activeRole.is_system||activeModules.length>0?activeModules.includes(module):true))));
  $('#nav').innerHTML=(isAdmin?'<div class="cap">Admin workspace</div>':'')+'<div class="nav-find" role="search"><label class="nav-find-label" for="navFind">Find a page</label><input id="navFind" type="search" placeholder="Type to find a page…" autocomplete="off" aria-describedby="navFindNone"><div class="nav-find-results" id="navFindResults" hidden></div><p class="nav-find-none" id="navFindNone" aria-live="polite" hidden>No page matches. Try another word.</p></div>'+grouped+'<a class="btn g" style="margin:10px 0" href="/hr-dashboard">'+(hrAccess?'HR workspace':'Company activities &amp; learning')+'</a><p class="nav-guide">Only approved staff can enter this workspace. Changes are subject to your assigned role.</p>';
  $('#nav').querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>{if(!isView(b.dataset.v))return toast('You do not have permission to access this area. Contact your administrator.',1);$('#nav').classList.remove('open');go(b.dataset.v)});
  wireNavFind();
  const warn=D.errs.length?`<div class="warnbox"><b>Some information could not be loaded.</b>${isAdmin?' Verify that Supabase migrations <code>001–022</code> have been applied in numerical order in the SQL Editor.':' Your role may not include every area.'}<br><small>${D.errs.map(esc).join(' | ')}</small></div>`:'';
  const content=V[view]();
  $('#main').innerHTML=warn+content;wire();if(view.startsWith('area-')&&window.AHHub)window.AHHub.wire($('#main'),go);
  
  decoratePage();
  if(view==='site'&&window.AHWebsiteSettingsScroll)window.AHWebsiteSettingsScroll.mount($('#main'));
  if(!keep)scrollTo(0,0)}
 $('#burger').onclick=()=>$('#nav').classList.toggle('open');
 const globalSearch=document.getElementById('globalSearch');
 globalSearch?.addEventListener('keydown',e=>{if(e.key!=='Enter')return;const q=globalSearch.value.trim();if(!q)return;openStudent360(q);globalSearch.value='';});
 await load();window.AHLoader?.stage(2,'Arranging your dashboard items…');{const h=moved(decodeURIComponent((location.hash||'').slice(1)));view=h&&isView(h)?h:landing();history.replaceState({v:view},'','#'+view)}render();window.AHLoader?.done();const usedSaved=!!(window.AHRefresh&&window.AHOfflineCache?.prefer?.(false));window.AHSignature?.start({sb,modal,toast,esc,role:me.role});window.AHAccount?.start({sb,modal,toast,esc,saved:d=>{me.full_name=d.full_name;}});
  // The Exam Portal tab gets its tools and exam list quietly once the dashboard is drawn,
  // so opening it (or an exam in it) is instant.
  if(navf().some(n=>n[0]==='examPortal')&&AHLater.spare())setTimeout(()=>AHLater('exams').then(()=>window.AHExamManager.prefetch({sb,mode:'coordinator',canCreate:true,isAdmin:me.role==='administrator',userId:me.id,courses:(D.courses||[]).map(c=>({code:c.code,name:c.name,category:c.category}))})).catch(()=>{}),2500);
  // Quiet background refresh (js/ah-refresh.js): list views repaint in place only when their
  // data changed and the person is not typing, editing or in a dialog. Other views keep their
  // own live data and pick up the new records the next time they are opened.
  const QUIET_VIEWS=new Set(['overview','apps','payments','deferments','enrolment','courses','intakes','lecturers','team','documents','students']);
  if(window.AHRefresh)window.AHRefresh.watch({name:'admin',every:120000,minGap:30000,root:()=>$('#main'),run:async()=>{
   const fp=()=>window.AHRefresh.fingerprint([D.apps,D.courses,D.allIntakes,D.payTotals,D.lects,D.lc,D.lectures,D.assigns,D.fb,D.staff,D.deferments,D.adds,D.codes,D.prov,D.site,D.lectStats,D.errs]);
   const before=fp();await load();if(fp()===before||!QUIET_VIEWS.has(view)||!window.AHRefresh.idle($('#main')))return;
   window.AHRefresh.preserve($('#main'),()=>render(true))}});if(window.AHCalendar)window.AHCalendar.guard({sb,role:me.role,toast});// Synchronization is a separate operational task; dashboard loading never runs the worker.
 // Many changes at once (an import, a bulk decision) are one refresh.
 let changed=0;sb.channel('adm').on('postgres_changes',{event:'*',schema:'public',table:'applications'},()=>{clearTimeout(changed);changed=setTimeout(async()=>{await load();if(!document.querySelector('.mdl')&&!(document.activeElement||{}).matches?.('input,textarea,select'))render(true)},1500)}).subscribe();
 // The first screen came from the saved copy: show the real answers, and check the account with the server.
 if(usedSaved){const all=()=>window.AHRefresh.fingerprint(D);window.AHOfflineCache.renew(async()=>{const before=all();await load();if(all()!==before&&window.AHRefresh.idle($('#main')))window.AHRefresh.preserve($('#main'),()=>render(true))}).catch(()=>{});
  sb.from('staff').select('status,role').eq('id',me.id).maybeSingle().then(r=>{if(r.error||(r.data&&r.data.status===me.status&&r.data.role===me.role))return;window.AHOfflineCache.clear();location.reload()},()=>{})}
}

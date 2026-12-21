/* ---- Terminology: rename these to reuse the dashboard for a non-academic organisation (clients, services, consultants...) ---- */
const L={org:'AH Consult Admin',person:'Applicant',people:'Applications',course:'Course',courses:'Courses',lecturer:'Tutor',lecturers:'Tutors',intake:'Start date',intakes:'Start dates'};
/* ---- Roles: who can see and do what. The database enforces the same rules; this only decides what to show. ---- */
const ROLES={administrator:'Administrator',registrar:'Registrar / Admissions',finance:'Finance / Accounts',academic:'Academic Coordinator',operations:'Operations',tutor:'Tutor / Lecturer',hr:'Human Resources',viewer:'Viewer'};
const ROLE_INFO={administrator:'Full access. Approves staff, changes roles, deletes records and sees everything.',registrar:'Reviews applications and decides admissions. Manages intakes.',finance:'Verifies payments, approves them or sends payment queries.',academic:'Manages courses, lecturers and intakes.',operations:'Supports authorised operational and website activities.',tutor:'Uses the Tutor Portal for classes, assignments and grading.',hr:'Manages careers and people activities within the permissions assigned.',viewer:'Read-only overview and applications.'};
const READ=['administrator','registrar','finance','academic','operations','viewer'];
const PERM={pay:['administrator','finance'],adm:['administrator','registrar'],intake:['administrator','registrar','academic'],lect:['administrator','academic'],del:['administrator']};
const NAV=[['overview','Overview',READ],['apps',L.people,READ],['deferments','Deferments',READ],['payments','Payments',['administrator','finance']],['intakes',L.intakes,READ],['lecturers',L.lecturers,READ],['team','Team & Access',['administrator']],['danger','Data & Deletion',['administrator']]];
const DOC_TEMPLATE_TYPES=Object.freeze([['admission_letter','Admission letter'],['deferment_letter','Deferment letter'],['payment_receipt','Payment receipt'],['academic_transcript','Transcript'],['result_statement','Result statement'],['certificate','Certificate']]);
const $=s=>document.querySelector(s),C=window.APPLY_CONFIG,esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])),naira=n=>'\u20A6'+Number(n||0).toLocaleString();
const gate=t=>{if(window.AHLoader)window.AHLoader.fail();$('#gate').hidden=false;$('#gate').innerHTML=t};
if(!window.supabase||!C||!C.SUPABASE_URL){gate('Setup problem: js/config.js did not load.')}
else start().catch(e=>gate('Error: '+esc(e.message)+' <br><a href="/staff-login">Back to sign in</a>'));
async function start(){
 const sb=supabase.createClient(C.SUPABASE_URL,C.SUPABASE_ANON_KEY),{data:{session}}=await sb.auth.getSession();
 if(!session)return location.replace('/staff-login');
 window.AHLoader?.stage(1,'Loading your records…');
 const assurance=await sb.auth.mfa.getAuthenticatorAssuranceLevel();
 if(assurance.error||(assurance.data?.nextLevel==='aal2'&&assurance.data?.currentLevel!=='aal2'))return location.replace('/staff-login');
 const {data:me}=await sb.from('staff').select('*').eq('id',session.user.id).maybeSingle();
 if(!me||me.status!=='approved'){await sb.auth.signOut();return location.replace('/staff-login')}
 if(me.role==='tutor')return location.replace('/tutor');
 const isAdmin=me.role==='administrator',lvl=m=>isAdmin?'write':(((D.perms||[]).find(p=>p.role===me.role&&p.module===m)||{}).level||((FALLBACK[me.role]||{})[m])||'none'),can=k=>({pay:lvl('payments')==='write',adm:lvl('applications')==='write',intake:lvl('intakes')==='write',lect:lvl('lecturers')==='write',course:lvl('courses')==='write',media:lvl('media')==='write',del:isAdmin})[k];
 $('#gate').hidden=true;$('#app').hidden=false;$('#me').innerHTML=esc(me.full_name)+' <span class="role">'+esc(ROLES[me.role]||me.role)+'</span>';$('#orgName').textContent=L.org;$('#yr').textContent=new Date().getFullYear();
 let ovxHtml='';
 const D={apps:[],courses:[],intakes:[],lects:[],lc:[],lectures:[],assigns:[],fb:[],staff:[],audit:[],sync:null,errs:[],perms:[],roles:[],prov:[],site:{},codes:[],adds:[],deferments:[],lectStats:[],tutorAccounts:[],hiddenTabs:[],tabSettingsReady:false};let view='overview',F={q:'',st:'',intake:'',course:''},DQ='';const selectedApps=new Set();let designerSelectedKind='admission_letter';
 const navGroupStorageKey='ahct-admin-nav-groups:'+me.id;
 const readNavGroupState=()=>{try{const value=JSON.parse(sessionStorage.getItem(navGroupStorageKey)||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{}}catch(_){return{}}};
 let navGroupState=readNavGroupState();
 const saveNavGroupState=()=>{try{sessionStorage.setItem(navGroupStorageKey,JSON.stringify(navGroupState))}catch(_){}};
 const signOut=exp=>{try{const pending=sb.auth.signOut({scope:'local'});if(pending&&typeof pending.catch==='function')pending.catch(()=>{})}catch(_){}try{const ref=new URL(C.SUPABASE_URL).hostname.split('.')[0],key='sb-'+ref+'-auth-token';[localStorage,sessionStorage].forEach(store=>{store.removeItem(key);store.removeItem(key+'-code-verifier')})}catch(_){}location.replace('/staff-login'+(exp?'?expired=1':''))};$('#so').onclick=()=>signOut();
 let idle;const bump=()=>{clearTimeout(idle);idle=setTimeout(()=>signOut(true),30*60*1000)};['click','keydown','touchstart','mousemove'].forEach(e=>addEventListener(e,bump,{passive:true}));bump();
 const toast=(m,e)=>{const t=document.createElement('div');t.className='toast'+(e?' e':'');t.textContent=m;document.body.appendChild(t);setTimeout(()=>t.remove(),e?7000:3500)};
 const modal=h=>{const m=document.createElement('div');m.className='mdl';m.innerHTML='<div class="mbox">'+h+'</div>';m.addEventListener('click',e=>{if(e.target===m)m.remove()});document.body.appendChild(m);return m};
 const askNote=(title,ph,btn)=>new Promise(res=>{const m=modal(`<h3>${title}</h3><textarea id="nt" rows="4" placeholder="${ph}"></textarea><div class="row"><button class="btn" id="ok">${btn}</button><button class="btn g" id="no">Cancel</button></div>`);m.querySelector('#no').onclick=()=>{m.remove();res(null)};m.querySelector('#ok').onclick=()=>{const v=m.querySelector('#nt').value.trim();m.remove();res(v)}});
 const fnUrl=n=>C.SUPABASE_URL+'/functions/v1/'+n;
 async function api(fn,body){const {data:{session}}=await sb.auth.getSession();if(!session)throw new Error('Session expired. Please sign in again.');
  const r=await fetch(fnUrl(fn),{method:'POST',headers:{'Content-Type':'application/json',apikey:C.SUPABASE_ANON_KEY,Authorization:'Bearer '+session.access_token},body:JSON.stringify(body)}).catch(()=>{throw new Error('Could not reach the server. Check your connection and try again.')});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||'Request failed ('+r.status+')');return j}
 /* ---- data: each table loads on its own, so one missing permission never breaks the whole dashboard ---- */
 // Pages that fetch their own figures show the last figures at once on a later visit and
 // update quietly when the new ones arrive (kept in memory for this tab only).
 const SWR={},swr=(key,fetch,draw,fail)=>{const hit=SWR[key];if(hit){try{draw(hit)}catch(_){}}
  Promise.resolve().then(fetch).then(r=>{const bad=(Array.isArray(r)?r:[r]).find(x=>x&&x.error);if(bad)throw bad.error;const f=JSON.stringify(r);if(hit&&hit.__f===f)return;SWR[key]=Object.assign(Array.isArray(r)?r.slice():Object.assign({},r),{__f:f});draw(r)}).catch(e=>{if(!hit&&fail)fail(e)})};
 async function load(){const errs=[],g=async(p,l)=>{try{const r=await p;if(r.error){errs.push(l+': '+r.error.message);return[]}return r.data||[]}catch(e){errs.push(l+': '+e.message);return[]}},t=n=>sb.from(n).select('*');
  // Do not rely on PostgREST's nested applications->profiles embedding here. Some existing
  // Supabase projects are missing that FK from their live schema cache; load profiles by id
  // and join them in memory so the whole admin screen still renders while migration 020 repairs it.
  // Every request that does not depend on another starts at once (one wait instead of six in a row):
  // this load runs after each action, so it decides how quickly the dashboard responds.
  const restP=Promise.all([g(t('role_permissions'),'permissions'),g(sb.from('payment_providers').select('id,kind,label,mode,enabled,is_default,config,secret_hints,updated_at'),'payment methods'),(isAdmin||me.role==='operations')?g(t('site_settings'),'site settings'):Promise.resolve([]),isAdmin?g(sb.from('access_codes').select('id,label,hint,allowed_roles,max_uses,uses,expires_at,active,created_at').order('created_at',{ascending:false}),'access codes'):Promise.resolve([]),g(sb.from('course_additions').select('*, courses(name,category)').order('created_at',{ascending:false}).limit(60),'course additions'),can('lect')?g(sb.rpc('admin_lecturer_stats'),'lecturer stats'):Promise.resolve([]),can('lect')?g(sb.rpc('admin_tutor_accounts'),'registered tutor accounts'):Promise.resolve([]),can('adm')?g(sb.from('deferments').select('*, intakes(label)').order('created_at',{ascending:false}).limit(100),'deferments'):Promise.resolve([]),g(t('staff_roles'),'role catalog')]);
  const idP=sb.rpc('admin_staff_identity_ids');
  const adminP=isAdmin?Promise.all([g(t('staff'),'staff'),g(sb.from('audit_log').select('*').order('id',{ascending:false}).limit(60),'audit log'),sb.rpc('admin_sync_status'),sb.rpc('admin_action_center')]):null;
  const hiddenP=isAdmin?null:sb.from('role_dashboard_hidden_tabs').select('tab').eq('role',me.role);
  const [a,c,i,l,lc,lec,as,fb]=await Promise.all([g(sb.from('applications').select('*, intakes(label), application_courses(course_code,fee_ngn)').order('created_at',{ascending:false}).range(0,999),'applications'),g(t('courses'),'courses'),g(sb.from('intakes').select('*').order('opens_at',{ascending:false}),'intakes'),g(t('lecturers'),'lecturers'),g(t('lecturer_courses'),'lecturer_courses'),g(t('lectures'),'lectures'),g(t('assignments'),'assignments'),g(t('student_feedback'),'feedback')]);
  const profileIds=[...new Set(a.map(x=>x.user_id).filter(Boolean))];
  // Batch the IN clause to keep request URLs well below browser/proxy limits on larger cohorts.
  const profileBatches=[];
  for(let i=0;i<profileIds.length;i+=150)profileBatches.push(profileIds.slice(i,i+150));
  const profileResults=await Promise.all(profileBatches.map((ids,i)=>g(sb.from('profiles').select('id,full_name,phone,email').in('id',ids),'application profiles batch '+(i+1))));
  const profRows=profileResults.flat();
  const profMap=Object.fromEntries(profRows.map(p=>[p.id,p]));
  // Staff account profiles must never appear in applicant/student records.
  const {data:staffIdentityRows,error:staffIdentityError}=await idP;
  if(staffIdentityError) errs.push('staff identity filter: '+staffIdentityError.message);
  const staffIdentitySet=new Set(staffIdentityRows||[]);
  const apps=a.filter(x=>!staffIdentitySet.has(x.user_id)).map(x=>({...x,profiles:profMap[x.user_id]||null}));
  Object.assign(D,{apps,courses:c,intakes:i,lects:l,lc,lectures:lec,assigns:as,fb});
  if(isAdmin){const [st,au,r,ac]=await adminP;Object.assign(D,{staff:st,audit:au});
   D.sync=r.error?null:r.data;if(r.error)errs.push('sync status: '+r.error.message); D.action=ac.error?null:ac.data; if(ac.error)errs.push('action center: '+ac.error.message)}
  const [rp,pv,ss,ac,ca,ls,ta,df,roles]=await restP;
  const appMap=Object.fromEntries(apps.map(x=>[x.id,x]));
  const additions=ca.map(x=>({...x,applications:appMap[x.application_id]||null}));
  const defermentRows=df.map(x=>({...x,applications:appMap[x.application_id]||null}));
  Object.assign(D,{perms:rp,roles,prov:pv,site:Object.fromEntries(ss.map(r=>[r.key,r.value])),codes:ac,adds:additions,lectStats:ls,tutorAccounts:ta,deferments:defermentRows});
  D.hiddenTabs=[];D.tabSettingsReady=isAdmin;
  if(!isAdmin){try{const result=await hiddenP;if(result.error)throw result.error;D.hiddenTabs=(result.data||[]).map(row=>row.tab);D.tabSettingsReady=true}catch(_){errs.push('Dashboard tab settings could not be loaded. Contact your administrator.')}}
  roles.forEach(r=>{ROLES[r.code]=r.name});$('#me').innerHTML=esc(me.full_name)+' <span class="role">'+esc(ROLES[me.role]||me.role)+'</span>';D.errs=errs}
 const name=a=>a.form_data?.surname?`${a.form_data.firstName} ${a.form_data.surname}`:(a.profiles?.full_name||'-');
 const stat=a=>{if(a.status==='expired')return['none','Expired'];if(a.status==='pending_payment')return a.payment_review==='rejected'?['bad','Payment queried']:a.payment_claimed_at?['wait','Verify payment']:['none','Awaiting payment'];
  if(a.status==='paid')return['info','Paid, form pending'];return a.admission_decision==='approved'?['ok','Admitted']:a.admission_decision==='rejected'?['bad','Not admitted']:a.admission_decision==='under_review'?['wait','Under review']:['info','Submitted']};
 const pill=a=>{const s=stat(a);return`<span class="pill ${s[0]}">${s[1]}</span>`+(a.form_data?.source==='internal_registration'?' <span class="pill info" title="Registered by staff from the exam manager; approve to issue the student ID and admission letter">Internally registered</span>':'')};
 // After an admission approval: office-registered students get the temporary password 12345678, changed at first sign-in (migration 090).
 const activateStudents=()=>sb.functions.invoke('exam-portal',{body:{action:'activate_students'}}).catch(()=>null);
 const live=()=>D.apps.filter(a=>a.status!=='expired'&&!a.admin_archived_at),submitted=a=>['submitted','under_review','approved'].includes(a.status),verify=()=>D.apps.filter(a=>!a.admin_archived_at&&a.status==='pending_payment'&&a.payment_claimed_at&&a.payment_review==='pending');
 const tbl=(h,rows,cls='')=>`<div class="tw"><table class="rt ${cls}"><thead><tr>${h.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.join(''):`<tr><td colspan="${h.length}" style="text-align:center;color:#9ca3af;padding:24px">Nothing to show yet.</td></tr>`}</tbody></table></div>`;
 const trow=(h,cells,attr='')=>`<tr ${attr}>${cells.map((c,i)=>`<td data-l="${h[i]}">${c}</td>`).join('')}</tr>`;
 const intakeState=i=>{const n=Date.now();if(!i.is_active||(i.closes_at&&n>+new Date(i.closes_at)))return['bad','Closed'];if(i.opens_at&&n<+new Date(i.opens_at))return['wait','Scheduled'];return['ok','Open']};
 const day=x=>x?new Date(x).toLocaleDateString('en-CA'):'';
 const roleOpts=sel=>D.roles.map(r=>`<option value="${esc(r.code)}" ${r.code===sel?'selected':''}>${esc(r.name)}</option>`).join('');
 const V={};
 V.overview=()=>{const A=live(),paid=A.filter(a=>a.status!=='pending_payment'),by={};A.forEach(a=>{const s=stat(a)[1];by[s]=(by[s]||0)+1});const cc={};A.filter(a=>a.status!=='pending_payment').forEach(a=>a.application_courses.forEach(x=>{cc[x.course_code]=(cc[x.course_code]||0)+1}));
  const bars=(o)=>{const e=Object.entries(o).sort((a,b)=>b[1]-a[1]),m=Math.max(1,...e.map(x=>x[1]));return e.length?e.map(([k,v])=>`<div class="bar"><span>${esc(k)}</span><i><s style="width:${v/m*100}%"></s></i><b>${v}</b></div>`).join(''):'<p class="sub">No data yet.</p>'};
  return`<h1>Home</h1><div class="who"><span class="role">${esc(ROLES[me.role])}</span><span>${esc(ROLE_INFO[me.role]||'')}</span></div>${window.AHRoleDuties?.highlight(D.roles.find(r=>r.code===me.role),esc)||''}${me.role==='operations'&&lvl('website_settings')==='write'&&!navf().some(item=>item[0]==='site')?'<div class="warnbox">Website Settings is assigned to your role but is not available on your dashboard. Ask your administrator to review its dashboard visibility in Roles &amp; Permissions.</div>':''}${attention()}<div class="cards">
  <div class="card o"><small>Applications</small><b>${A.length}</b></div><div class="card"><small>Payments needing review</small><b>${verify().length}</b></div>
  <div class="card"><small>Admission approved</small><b>${A.filter(a=>a.admission_decision==='approved').length}</b></div><div class="card"><small>Recorded payment value</small><b style="font-size:1.15rem">${naira(paid.reduce((s,a)=>s+a.total_ngn,0))}</b></div></div>
  <div class="two"><div class="panel"><h3>${L.people} by status</h3>${bars(by)}</div><div class="panel"><h3>Enrolments by ${L.course.toLowerCase()}</h3>${bars(cc)}</div></div>
  ${isAdmin||me.role==='academic'?'<section class="panel" id="ovExams" aria-live="polite"><h3>Exam Portal</h3><p class="sub" style="margin:0">Loading exam analytics…</p></section>':''}
  ${isAdmin?`<div class="panel al-home"><div class="al-home-head"><h3>Recent activity</h3><button type="button" class="btn g s" data-go="audit">Open activity log</button></div>${window.AHActivityLog?window.AHActivityLog.cards(D.audit,6):''}</div>`:''}`};
 const filtered=()=>live().filter(a=>{const q=F.q.toLowerCase(),hay=(name(a)+' '+(a.student_id||'')+' '+(a.profiles?.email||'')+' '+(a.profiles?.phone||'')+' '+a.pay_reference).toLowerCase();
  return(!q||hay.includes(q))&&(!F.st||stat(a)[1]===F.st)&&(!F.intake||a.intake_id===F.intake)&&(!F.course||a.application_courses.some(x=>x.course_code===F.course))});
 const STS=['Awaiting payment','Verify payment','Payment queried','Paid, form pending','Submitted','Under review','Admitted','Not admitted'];
 V.apps=()=>{const H=['Select','Name','Student ID','Courses','Intake','Total','Status','Date',...(isAdmin?['Actions']:[])];const rows=filtered().map(a=>trow(H,[`<input type="checkbox" class="app-check" data-app-select="${a.id}" aria-label="Select ${esc(name(a))}" ${selectedApps.has(a.id)?'checked':''}>`,`<b>${esc(name(a))}</b><br><small>${esc(a.profiles?.email||'')}</small>`,esc(a.student_id||'-'),`<span class="chips">${a.application_courses.map(x=>`<span>${esc(x.course_code)}</span>`).join('')}</span>`,esc(a.intakes?.label||''),naira(a.total_ngn),pill(a),day(a.created_at),...(isAdmin?[(a.admission_decision!=='approved' ?`<button type="button" class="btn s r" data-perm-del="${a.id}" aria-label="Permanently delete non-admitted application for ${esc(name(a))}">Permanently delete…</button>`:`<span class="retention-hint">Admitted — protected</span>` )]:[])],`class="cl" data-id="${a.id}"`));
  return`<h1>${L.people}</h1><p class="sub">Search, filter and open any ${L.person.toLowerCase()} to review.</p><div class="tools"><input id="fq" placeholder="Search name, ID, email, phone or reference" value="${esc(F.q)}">
  <select id="fs" aria-label="Filter by status"><option value="">All statuses</option>${STS.map(s=>`<option ${F.st===s?'selected':''}>${s}</option>`).join('')}</select><select id="fi" aria-label="Filter by start date"><option value="">All ${L.intakes.toLowerCase()}</option>${D.intakes.map(i=>`<option value="${i.id}" ${F.intake===i.id?'selected':''}>${esc(i.label)}</option>`).join('')}</select>
  <select id="fc" aria-label="Filter by course"><option value="">All ${L.courses.toLowerCase()}</option>${D.courses.map(c=>`<option value="${c.code}" ${F.course===c.code?'selected':''}>${esc(c.name)} (${esc(c.category)})</option>`).join('')}</select><button class="btn g" id="csv">Export CSV</button></div>
  <div class="panel bulk-panel" aria-label="Bulk application actions"><div class="row" style="align-items:center;margin:0">
  <label><input type="checkbox" id="allApps" aria-label="Select all visible applications"> Select all visible</label><b id="selectedCount">${selectedApps.size} selected</b>
  <select class="sel" id="bulkAction" aria-label="Bulk action"><option value="">Choose action…</option>${can('adm')?'<option value="approved">Admit</option><option value="rejected">Reject</option><option value="letter">Issue admission letters</option>':''}${me.role==='registrar'?'<option value="results">Issue registrar-approved results</option><option value="transcript">Issue registrar-approved final transcripts</option>':''}${isAdmin?'<option value="delete">Permanently delete non-admitted</option>':''}</select>
  <button type="button" class="btn" id="runBulk" ${selectedApps.size?'':'disabled'}>Apply to selected</button></div>
  <p class="sub" style="margin:8px 0 0">Up to 25 records per action. Admission and grades are checked by the database. Deletions keep financial transactions and are blocked for admitted/issued records.</p></div>
  <p class="sub" id="cnt">${filtered().length} shown</p>${tbl(H,rows)}`};
 V.deferments=()=>{const rows=D.deferments||[];return `<h1>Deferral requests</h1><p class="sub">Review student requests. Approving a request marks the selected courses as deferred; rejecting requires an explanation.</p>${rows.length?rows.map(d=>{const nm=d.applications?.form_data?.firstName?`${d.applications.form_data.firstName} ${d.applications.form_data.surname||''}`.trim():(d.applications?.profiles?.full_name||'-');return `<div class="item"><div class="hd"><div><b>${esc(nm)}</b><p>${esc(d.applications?.student_id||'')} · ${esc(d.intakes?.label||'')}</p><p>${esc((d.course_codes||[]).join(', '))}</p></div><span class="pill ${d.status==='approved'?'ok':d.status==='rejected'?'bad':d.status==='cancelled'?'none':'wait'}">${esc(d.status)}</span></div><p><b>Reason:</b> ${esc(d.reason)}</p>${d.admin_note?`<p><b>Office note:</b> ${esc(d.admin_note)}</p>`:''}${d.status==='pending'&&can('adm')?`<div class="row"><button class="btn s" data-def="approved" data-id="${d.id}">Approve</button><button class="btn s r" data-def="rejected" data-id="${d.id}">Reject</button></div>`:''}</div>`}).join(''):'<div class="notice i">No deferment requests.</div>'}`;};
 V.payments=()=>{const H=['Name','Reference','Amount','Claimed','Action'];const q=verify().map(a=>trow(H,[`<b>${esc(name(a))}</b><br><small>${esc(a.profiles?.phone||'')}</small>`,esc(a.pay_reference),naira(a.total_ngn),new Date(a.payment_claimed_at).toLocaleString(),`<button class="btn s" data-pay="approved" data-id="${a.id}">Approve</button> <button class="btn s r" data-pay="query" data-id="${a.id}">Query</button>`]));
  const H2=['Name','Reference','Amount','Confirmed','Status'];const ok=D.apps.filter(a=>a.paid_at).slice(0,25).map(a=>trow(H2,[esc(name(a)),esc(a.pay_reference),naira(a.total_ngn),new Date(a.paid_at).toLocaleString(),pill(a)]));
  const qd=D.apps.filter(a=>a.status==='pending_payment'&&a.payment_review==='rejected').map(a=>trow(['Name','Reference','Amount','Your query'],[esc(name(a)),esc(a.pay_reference),naira(a.total_ngn),esc(a.payment_note||'')]));
  return`<h1>Payments</h1><p class="sub">Approve a payment once you have seen it in the bank, or send the applicant a query. They are notified on their dashboard.</p><h3>Waiting for verification (${q.length})</h3>${tbl(H,q)}<h3 style="margin-top:20px">Queried (${qd.length})</h3>${tbl(['Name','Reference','Amount','Your query'],qd)}<h3 style="margin-top:20px">Recently confirmed</h3>${tbl(H2,ok)}<section class="panel"><h3>Official payment receipts</h3><p class="sub">Verified transactions are listed below, including archived PDF status. Preview, download or print the archived original. Reissue logs a certified-copy request and never changes the original PDF.</p><div class="row"><button type="button" class="btn g" id="refreshAdminReceipts">Refresh receipts</button></div><div id="adminReceiptRegister" role="region" aria-live="polite">Loading verified receipt register…</div></section>`};
 V.bulkImport=()=>window.AHCTBulkRegistration?.page(D.courses,D.intakes)||'<p class="sub">Bulk importer is unavailable. Refresh the page.</p>';
 V.intakes=()=>{const w=can('intake'),rows=D.intakes.map(i=>{const s=intakeState(i);return`<div class="panel" data-i="${i.id}"><div class="row" style="margin:0;align-items:center"><b>${esc(i.label)}</b><span class="pill ${s[0]}">${s[1]}</span><span class="sp"></span><small>${live().filter(a=>a.intake_id===i.id).length} ${L.people.toLowerCase()}</small></div>
  <div class="grid" style="margin-top:10px"><label>Opens<input class="in" type="date" data-f="o" value="${day(i.opens_at)}" ${w?'':'disabled'}></label><label>Closes<input class="in" type="date" data-f="c" value="${day(i.closes_at)}" ${w?'':'disabled'}></label></div>
  ${w?`<div class="row"><button class="btn s" data-ia="save">Save dates</button>${s[1]==='Closed'?'<button class="btn s g" data-ia="open">Reopen</button>':'<button class="btn s r" data-ia="close">Close now</button>'}</div>`:''}</div>`}).join('');
  return`<h1>Start dates (intakes)</h1><p class="sub">A ${L.intake.toLowerCase()} accepts new applications only between its opening and closing dates.${w?'':' You have read-only access.'}</p>${w?`<div class="panel"><h3>Create ${L.intake.toLowerCase()}</h3><div class="grid"><input class="in" id="nl" placeholder="e.g. January 2027 Intake"><label>Opens<input class="in" type="date" id="no"></label><label>Closes<input class="in" type="date" id="nc"></label></div><div class="row"><button class="btn" id="addI">Create ${L.intake.toLowerCase()}</button></div></div>`:''}${rows||'<p class="sub">No intakes yet.</p>'}`};
 const lstats=l=>{const cs=D.lc.filter(x=>x.lecturer_id===l.id).map(x=>x.course_code),ids=new Set();D.apps.filter(submitted).forEach(a=>{if(a.application_courses.some(x=>cs.includes(x.course_code)))ids.add(a.id)});
  const f=D.fb.filter(x=>x.lecturer_id===l.id),r=f.filter(x=>x.rating),st=D.lectStats.find(x=>x.id===l.id)||{};return{cs,students:Number(st.students??ids.size),lectures:Number(st.lectures??D.lectures.filter(x=>x.lecturer_id===l.id).length),assigns:Number(st.assignments??D.assigns.filter(x=>x.lecturer_id===l.id).length),fb:f,avg:r.length?(r.reduce((s,x)=>s+x.rating,0)/r.length).toFixed(1):'-'}};
 V.lecturers=()=>{const w=can('lect'),H=[L.lecturer,L.courses,'Students','Lectures','Assignments','Rating','Action'];const rows=D.lects.map(l=>{const s=lstats(l);return trow(H,[`<b>${esc(l.full_name)}</b>${l.is_active?'':' <span class="pill none">Inactive</span>'}<br><small>${esc(l.email||'')} ${esc(l.phone||'')}</small>`,`<span class="chips">${s.cs.map(c=>{const cc=D.courses.find(x=>x.code===c);return `<span>${esc(cc?cc.name+' ('+cc.category+')':c)}</span>`}).join('')||'<small>None assigned</small>'}</span>`,s.students,s.lectures,s.assigns,s.avg,`${w?`<button class="btn s" data-la="assign" data-id="${l.id}">Assign ${L.courses.toLowerCase()}</button> <button class="btn s g" data-la="plan" data-id="${l.id}">Plan lecture</button> `:''}<button class="btn s g" data-la="view" data-id="${l.id}">Performance</button>${w?` <button class="btn s g" data-la="toggle" data-id="${l.id}">${l.is_active?'Deactivate':'Activate'}</button> <button class="btn s r" data-la="delete" data-id="${l.id}">Delete</button>`:''}`])});
  return`<h1>${L.lecturers}</h1><p class="sub">${w?`Add ${L.lecturers.toLowerCase()}, assign ${L.courses.toLowerCase()} and track their students and performance.`:'Read-only view.'}</p>${w?`<div class="panel"><h3>Add ${L.lecturer.toLowerCase()}</h3><p class="sub">Prefer an existing registered Tutor account so login and lecturer identity stay linked.</p><div class="grid"><input id="tutorSearch" list="tutorList" placeholder="Search registered tutor by name or email"><datalist id="tutorList">${D.tutorAccounts.filter(x=>!x.lecturer_id).map(x=>`<option value="${esc(x.name)} — ${esc(x.email)}" data-id="${x.id}"></option>`).join('')}</datalist><input class="in" id="ln" placeholder="Full name (for a new lecturer)"><input class="in" id="le" type="email" placeholder="Email"><input class="in" id="lp" placeholder="Phone"></div><div class="row"><button class="btn" id="addL">Add / link lecturer</button></div></div>`:''}${tbl(H,rows)}
  <p class="sub" style="margin-top:10px">Lectures, assignments and ratings fill in as ${L.lecturers.toLowerCase()} use the Tutor Portal.</p>`};
 /* ---- Team & access (Administrator) ---- */
 V.team=()=>{const sy=D.sync,pend=D.staff.filter(s=>s.status==='pending'),rest=D.staff.filter(s=>s.status!=='pending');
  const sync=`<div class="panel"><h3>Google Sheet sync</h3><div class="row" style="margin:0;align-items:center">${!sy?'<span class="pill none">Status unavailable</span>':sy.pending?`<span class="pill wait">${sy.pending} waiting${sy.processing?`, ${sy.processing} processing`:''}${sy.stuck?`, ${sy.stuck} stuck`:''}</span>`:'<span class="pill ok">Queue clear</span>'}<span class="sp"></span><button class="btn s g" data-sync="now">Sync now</button><button class="btn s g" data-sync="all">Reconcile</button></div>
   ${sy?`<div class="sub" style="display:flex;gap:16px;flex-wrap:wrap;margin-top:10px"><span>Synced: <b>${Number(sy.synced||0).toLocaleString()}</b></span><span>Processing: <b>${Number(sy.processing||0).toLocaleString()}</b></span><span>Stuck: <b>${Number(sy.stuck||0).toLocaleString()}</b></span>${sy.last_completed_at?`<span>Last completed: <b>${esc(new Date(sy.last_completed_at).toLocaleString())}</b></span>`:''}</div>`:''}
   ${sy&&sy.errors&&sy.errors.length?`<ul class="act" style="margin-top:8px">${sy.errors.map(e=>`<li><small>${esc(e.kind)}:</small> ${esc(e.error)}</li>`).join('')}</ul><p class="sub" style="margin:6px 0 0">The queue retries temporary failures automatically. Stuck jobs require investigation before manual reconciliation.</p>`:''}</div>`;
  const pc=pend.map(s=>`<div class="panel" data-s="${s.id}"><div class="row" style="margin:0;align-items:center"><div><b>${esc(s.full_name)}</b><br><small>${esc(s.email)} &middot; ${esc(s.phone||'')} &middot; applied as ${esc(s.position||'-')} &middot; ${day(s.created_at)}</small></div><span class="sp"></span><label style="font-size:12px;font-weight:700">Role <select class="sel" data-r>${roleOpts(s.role)}</select></label><button class="btn s" data-st="approved">Approve</button><button class="btn s r" data-st="rejected">Reject</button></div></div>`).join('');
  const H=['Name','Email','Role','Status','Joined','Actions'];
  const rows=rest.map(s=>{const self=s.id===me.id;return trow(H,[`<b>${esc(s.full_name)}</b>${self?' <small>(you)</small>':''}<br><small>${esc(s.position||'')}</small>`,esc(s.email),self?`<span class="role">${esc(ROLES[s.role])}</span>`:`<select class="sel" data-role="${s.id}" aria-label="Role for ${esc(s.full_name||s.email||'staff member')}">${roleOpts(s.role)}</select>`,`<span class="pill ${s.status==='approved'?'ok':s.status==='suspended'?'wait':'bad'}">${s.status}</span>`,day(s.created_at),self?'<small>-</small>':`${s.status==='approved'?`<button class="btn s g" data-st2="suspended" data-id="${s.id}">Suspend</button>`:`<button class="btn s g" data-st2="approved" data-id="${s.id}">${s.status==='suspended'?'Reactivate':'Approve'}</button>`} <button class="btn s r" data-del-staff="${s.id}">Delete</button>`])});
  const guide=D.roles.map(r=>`<li><span class="role">${esc(r.name)}</span> ${esc(r.description||ROLE_INFO[r.code]||'Permissions are defined by the administrator.')}</li>`).join('');
  return`<h1>Users &amp; accounts</h1><p class="sub">Create accounts, approve new staff, choose what each person can do, and suspend or remove accounts. Changes take effect the next time they open the dashboard.</p>${isAdmin?'<div id="accRoot"></div>':''}${sync}
  <h3>Waiting for approval (${pend.length})</h3>${pc||'<p class="sub">No pending registrations.</p>'}<h3 style="margin-top:18px">Team members</h3>${tbl(H,rows)}${codesPanel()}<div id="twoFactorRoot"></div><div class="panel" style="margin-top:16px"><h3>What each role can do</h3><ul class="act">${guide}</ul></div>`};
 /* ---- Administrative Archive — reversible and audit logged ---- */
 V.archives=()=>{const a=D.apps.filter(x=>x.admin_archived_at).sort((x,y)=>String(y.admin_archived_at).localeCompare(String(x.admin_archived_at)));const H=['Applicant','Reference','Date archived','Reason','Action'];return `<h1>Application archives</h1><p class="sub">Archived records are hidden from the active admissions queue, but payment, admissions, student and audit history remain intact. You can restore them at any time.</p><div class="panel">${tbl(H,a.map(x=>trow(H,[`<b>${esc(name(x))}</b>`,esc(x.student_id||x.pay_reference||String(x.id).slice(0,8)),day(x.admin_archived_at),esc(x.admin_archive_reason||'—'),`<button type="button" class="btn s g" data-restore="${x.id}">Restore</button>`])))}</div>`};
 /* ---- Data & deletion (Administrator) ---- */
 V.danger=()=>{const q=DQ.toLowerCase(),res=D.apps.filter(a=>a.admission_decision!=='approved'&&!a.admin_archived_at).filter(a=>!q||(name(a)+' '+(a.student_id||'')+' '+(a.profiles?.email||'')+' '+a.pay_reference).toLowerCase().includes(q)).slice(0,15);
  const H=['Name','Reference / ID','Status','Action'],rows=res.map(a=>trow(H,[`<b>${esc(name(a))}</b><br><small>${esc(a.profiles?.email||'')}</small>`,`<span class="code">${esc(a.student_id||a.pay_reference)}</span>`,pill(a),`<button class="btn s r" data-del-app="${a.id}">Permanently delete&hellip;</button>`]));
  const log=D.audit.filter(x=>/deleted/.test(x.action)).slice(0,15).map(x=>`<li><b>${esc(x.actor_name||'')}</b> deleted ${x.action.includes('staff')?'staff member':'application'} <i>${esc(x.target||'')}</i><br><small>${esc(x.note||'')} &middot; ${new Date(x.created_at).toLocaleString()}</small></li>`).join('');
  return`<h1>Restricted deletion</h1><div class="dng"><h3>Restricted deletion</h3><ul><li>Deletion is available only when admission is not approved. Verified payments remain recorded in the finance ledger, and applications with issued institutional documents are protected.</li><li>Use <b>Reject</b> for applications or <b>Suspend</b> for staff where you need to preserve an auditable history. They hide the record without destroying it.</li><li>Every deletion needs a written reason and is saved in the audit log.</li><li>Every deletion runs in a transaction, retains payments, and is audited by the database.</li></ul></div>
  <div class="panel"><h3>Non-admitted applications — permanently delete</h3><div class="tools"><input id="dq" placeholder="Search by name, email, Student ID or reference" value="${esc(DQ)}"></div>${tbl(H,rows)}</div>
  <div class="panel"><h3>Delete a team member</h3><p class="sub" style="margin:0">Use the <b>Delete</b> button on the Team &amp; Access page.</p></div><div class="panel"><h3>Safe records housekeeping</h3><p class="sub">These controls do not erase payment evidence, issued documents, legal audit history or previously assigned student IDs. Recycling a paid student ID risks two people having the same official reference.</p><label>Written maintenance reason (at least 12 characters)<textarea id="maintenanceReason" rows="2" maxlength="500" placeholder="Why is this maintenance necessary?"></textarea></label><label>Unused intake for counter reset<select class="in" id="maintenanceIntake"><option value="">Select intake</option>${D.intakes.map(i=>`<option value="${i.id}">${esc(i.label)}</option>`).join('')}</select></label><div class="row"><button type="button" class="btn g" data-maint="state">Clear orphan application state history</button><button type="button" class="btn g" data-maint="erasure">Prune non-financial erasure register</button><button type="button" class="btn r" data-maint="counter">Reset unused intake counter</button></div><p class="sub" id="maintenanceResult" role="status">History related to verified payments and issued numbers is retained by design.</p></div>
  <div class="panel"><h3>Deletion log</h3><ul class="act">${log||'<li><small>Nothing has been deleted.</small></li>'}</ul></div>`};
 /* ---- delete dialog (shared) ---- */
 function delDialog(kind,id){const isApp=kind==='application',rec=isApp?D.apps.find(x=>x.id===id):D.staff.find(x=>x.id===id);if(!rec)return;
  const code=isApp?(rec.student_id||rec.pay_reference||String(rec.id).slice(0,8).toUpperCase()):rec.email,nm=isApp?name(rec):rec.full_name;
  const items=isApp?['The non-admitted application and its course choices','The linked passport file (after database deletion)','The Google Sheet mirror row; recorded payment transactions are retained']:['Their sign-in account','Their role and permissions','Their row in the Admin Registrations sheet'];
  const m=modal(`<h3 style="color:#991b1b">Remove ${esc(nm)}?</h3><div class="dng"><b>This cannot be undone.</b> The following will be erased:<ul>${items.map(i=>`<li>${i}</li>`).join('')}</ul>${isApp?'':'<p style="margin:8px 0 0;font-size:13px">Past actions they performed stay in the audit log.</p>'}</div>
   <label class="chk" style="display:flex;gap:8px;align-items:center;font-size:13px;margin-bottom:8px"><input type="checkbox" id="dx" checked> Download a copy of this record first</label>
   
   <label style="display:block;font-weight:700;font-size:12px;margin-top:6px">Reason (saved in the audit log)</label><textarea id="dr" rows="2" placeholder="e.g. Duplicate application / requested by the applicant"></textarea>
   <label style="display:block;font-weight:700;font-size:12px;margin-top:10px">To confirm, type <span class="code">${esc(code)}</span></label><input class="in" id="dc" autocomplete="off" spellcheck="false">
   <div class="row"><button class="btn d" id="dgo" disabled>${isApp?'Permanently delete application':'Delete staff account'}</button><button class="btn g" id="dno">Cancel</button></div>`);
  if(isApp&&rec.admission_decision==='approved'){m.querySelector('#dgo').disabled=true;const info=document.createElement('p');info.className='notice e';info.textContent='Admitted students cannot be deleted. This restriction is enforced by the database.';m.querySelector('#dgo').before(info);return;}
  const chk=()=>{m.querySelector('#dgo').disabled=!(m.querySelector('#dc').value.trim().toLowerCase()===String(code).toLowerCase()&&m.querySelector('#dr').value.trim().length>=(isApp?10:5))};
  m.querySelector('#dc').oninput=chk;m.querySelector('#dr').oninput=chk;m.querySelector('#dno').onclick=()=>m.remove();
  m.querySelector('#dgo').onclick=async e=>{const b=e.target;b.disabled=true;b.textContent='Deleting...';
   try{if(m.querySelector('#dx').checked){const blob=new Blob([JSON.stringify(rec,null,2)],{type:'application/json'}),u=document.createElement('a');u.href=URL.createObjectURL(blob);u.download=(isApp?'application-':'staff-')+String(code).replace(/[^\w.-]/g,'_')+'.json';u.click()}
    await api('admin-delete',{kind,id,confirm:m.querySelector('#dc').value.trim(),reason:m.querySelector('#dr').value.trim(),deleteAccount:!!(m.querySelector('#da')&&m.querySelector('#da').checked)});
    m.remove();toast(isApp?'Application permanently deleted.':'Staff account deleted.');await load();render()}catch(err){b.disabled=false;b.textContent=isApp?'Permanently delete application':'Delete staff account';toast(err.message,1)}}}
 /* ---- application drawer ---- */
 async function openApp(id){const a=D.apps.find(x=>x.id===id),f=a.form_data||{};let photo='';
  if(a.passport_path){const r=await sb.storage.from('passports').createSignedUrl(a.passport_path,600);if(r.data?.signedUrl)photo=`<img class="photo" src="${esc(r.data.signedUrl)}" alt="Passport">`}
  const nm=Object.fromEntries(D.courses.map(c=>[c.code,c.name+' ('+c.category+')'])),kv=(k,v)=>v?`<div><span>${k}</span><b>${esc(v)}</b></div>`:'';
  const pays=can('pay')&&a.status==='pending_payment'&&a.payment_claimed_at?`<div class="row"><button class="btn" data-x="pay" data-d="approved">Approve payment</button><button class="btn r" data-x="pay" data-d="query">Send payment query</button></div>`:'';
  const adm=can('adm')&&submitted(a)?`<div class="row"><button class="btn g" data-x="adm" data-d="under_review">Mark under review</button><button class="btn" data-x="adm" data-d="approved">Approve admission</button><button class="btn r" data-x="adm" data-d="rejected">Reject</button></div>`:'';
  const m=modal(`<div class="row" style="margin:0;align-items:center">${photo}<div><h3 style="margin:0">${esc(name(a))}</h3>${pill(a)} <small>${esc(a.student_id||'No Student ID yet')}</small></div><span class="sp"></span><button class="btn g s" id="cl">Close</button></div>
  <div class="kv" style="margin-top:12px">${kv('Email',a.profiles?.email)}${kv('Phone',f.phone||a.profiles?.phone)}${kv('Gender',f.gender)}${kv('Date of birth',f.dob)}${kv('State',f.state)}${kv('Address',f.address)}${kv('Education',f.education)}${kv('Occupation',f.occupation)}${kv('Skills',f.skills)}${kv('Laptop',f.laptop)}${kv('Laptop battery',f.battery)}
  ${kv(L.intake,a.intakes?.label)}${kv('Programme',a.package_code?'Full Package':'Per course')}${kv(L.courses,a.application_courses.map(x=>nm[x.course_code]||x.course_code).join(', '))}${kv('Total',naira(a.total_ngn))}${kv('Payment reference',a.pay_reference)}${kv('Payment note',a.payment_note)}${kv('Admission note',a.admission_note)}${kv('Started',new Date(a.created_at).toLocaleString())}${kv('Submitted',a.submitted_at&&new Date(a.submitted_at).toLocaleString())}</div>
  ${pays||adm?`<label style="display:block;margin-top:12px;font-weight:700;font-size:12px">Note to the ${L.person.toLowerCase()} (shown on their dashboard)</label><textarea id="nt" rows="3" placeholder="Optional for approvals. Required for rejections and queries."></textarea>`:''}${pays}${adm}
  ${!pays&&!adm&&!can('pay')&&!can('adm')?'<p class="sub" style="margin-top:12px">Your role (<b>'+esc(ROLES[me.role])+'</b>) can view this record but not change it.</p>':''}
  ${can('del')?`<div class="row" style="margin-top:18px;padding-top:12px;border-top:1px dashed #e5e7eb"><button class="btn s g" id="archiveApp">Archive from active queue</button>${a.admission_decision!=='approved'?'<button class="btn s r" id="dx">Permanently delete&hellip;</button>':''}</div>`:''}`);
  m.querySelector('#cl').onclick=()=>m.remove();if(m.querySelector('#archiveApp'))m.querySelector('#archiveApp').onclick=async()=>{const why=prompt('Archive reason (at least 5 characters). The application will disappear from the active queue, but records will be preserved.');if(why===null)return;if(why.trim().length<5)return toast('Enter a reason of at least 5 characters.',1);const b=m.querySelector('#archiveApp');b.disabled=true;const rr=await sb.rpc('admin_archive_application',{p_application:id,p_reason:why.trim()});if(rr.error){b.disabled=false;return toast(rr.error.message,1)}m.remove();toast('Application archived. You can restore it under Administration & tools → Archives.');await load();render()};if(m.querySelector('#dx'))m.querySelector('#dx').onclick=()=>{m.remove();delDialog('application',id)};
  m.querySelectorAll('[data-x]').forEach(b=>b.onclick=async()=>{const note=(m.querySelector('#nt')?.value||'').trim(),d=b.dataset.d;
   if((d==='rejected'||d==='query')&&!note)return toast('Please write a note explaining the decision.',1);b.disabled=true;
   const r=b.dataset.x==='pay'?await sb.rpc('admin_review_payment',{p_app:id,p_decision:d,p_note:note||null}):await sb.rpc('admin_set_admission',{p_app:id,p_decision:d,p_note:note||null});
   if(r.error){b.disabled=false;return toast(r.error.message,1)}if(b.dataset.x!=='pay'&&d==='approved')await activateStudents();toast('Saved.');m.remove();await load();render()})}
 function csv(){const rows=[['Student ID','Name','Phone','Email','Courses','Intake','Total','Status','Occupation','Education','Laptop','Battery','Skills','Started']].concat(filtered().map(a=>{const f=a.form_data||{};return[a.student_id||'',name(a),f.phone||a.profiles?.phone||'',a.profiles?.email||'',a.application_courses.map(x=>x.course_code).join(' '),a.intakes?.label||'',a.total_ngn,stat(a)[1],f.occupation||'',f.education||'',f.laptop||'',f.battery||'',f.skills||'',a.created_at]}));
  const b=new Blob([rows.map(r=>r.map(c=>'"'+String(c).replace(/"/g,'""')+'"').join(',')).join('\n')],{type:'text/csv'}),u=document.createElement('a');u.href=URL.createObjectURL(b);u.download='applications.csv';u.click()}
 const dateIso=(d,end)=>d?new Date(d+(end?'T23:59:59':'T00:00:00')).toISOString():null;
 const setStaff=async(id,status,role)=>{const r=await sb.rpc('admin_set_staff',{p_id:id,p_status:status,p_role:role||null});if(r.error)return toast(r.error.message,1);toast('Saved.');await load();render()};
 /* ======== permissions-aware helpers, attention list, landing ======== */
 const FALLBACK={registrar:{applications:'write',payments:'read',intakes:'write',courses:'read',lecturers:'read'},finance:{applications:'read',payments:'write',intakes:'read',courses:'read',lecturers:'read'},academic:{applications:'read',intakes:'write',courses:'write',lecturers:'write'},operations:{applications:'read',intakes:'read',courses:'read',lecturers:'read'},viewer:{applications:'read',intakes:'read',courses:'read',lecturers:'read'}};
 const KINDS={manual:'Manual bank transfer',monnify:'Monnify',upperlink:'Upperlink'};
 const NAV2=[['overview','Home',()=>true],['calendar','Academic calendar',()=>true],['apps','Applications',()=>lvl('applications')!=='none'],['bulkImport','Register many students',()=>can('adm') && ['administrator','registrar'].includes(me.role)],['payments','Payments',()=>lvl('payments')!=='none'],['enrolment','Course enrolment',()=>can('pay')||['administrator','registrar','academic'].includes(me.role)],['intakes','Start dates (intakes)',()=>lvl('intakes')!=='none'],['courses','Courses',()=>lvl('courses')!=='none'],['media','Homepage gallery',()=>lvl('media')==='write'],['lecturers','Tutors',()=>lvl('lecturers')!=='none'],['examPortal','Exam Portal',()=>isAdmin||me.role==='academic'],['attendance','Attendance',()=>isAdmin||['academic','registrar','operations','viewer'].includes(me.role)],['materials','Course materials',()=>isAdmin||me.role==='academic'],['documents','Student documents',()=>lvl('applications')!=='none'],['docTemplates','Document designer',()=>isAdmin],['integrations','Communications & AI settings',()=>isAdmin],['intelligence','Reports & analytics',()=>true],['sync','Google Sheet copy',()=>isAdmin],['deferments','Deferral requests',()=>lvl('applications')!=='none'],['payset','Payment methods',()=>isAdmin],['team','Users & accounts',()=>isAdmin],['perms','Role permissions',()=>isAdmin],['site','Website settings',()=>isAdmin||(me.role==='operations'&&lvl('website_settings')==='write')],['audit','Activity log',()=>lvl('governance_audit')!=='none'],['health','System health',()=>lvl('governance_health')!=='none'],['release','Release checks',()=>isAdmin||me.role==='academic'],['archives','Application archives',()=>isAdmin],['recruitmentDeletion','Careers data deletion requests',()=>isAdmin],['danger','Restricted deletion',()=>isAdmin]];
 const NAV_GROUPS=[
  {key:'overview',label:'Home',ids:['overview']},
  {key:'admissions',label:'Admissions',ids:['apps','bulkImport','intakes','deferments']},
  {key:'students',label:'Students',ids:['documents','enrolment']},
  {key:'academic',label:'Teaching',ids:['courses','lecturers','attendance','materials','examPortal','calendar']},
  {key:'finance',label:'Finance',ids:['payments','payset']},
  {key:'website',label:'Website',ids:['site','media']},
  {key:'reports',label:'Reports',ids:['intelligence','audit']},
  {key:'settings',label:'Settings',ids:['team','perms','integrations','docTemplates','sync','health','release','archives','recruitmentDeletion','danger']}
 ];
 // Plain-language purpose shown under each page heading (where the page has none of its own).
 const PURPOSE={attendance:'Attendance for each course from the registers tutors take. Late counts as attended; excused lectures are left out. Export a course to open it in Excel.',materials:'Notes, slides and files for each course. Only students admitted to the course (and intake, if one is chosen) can open them.',overview:'Your tasks for today and a summary of admissions, payments and exams.',apps:'People who applied. Review each form, decide on admission and issue admission letters. Once admitted and paid, an applicant becomes a student.',bulkImport:'Register several students at once from a spreadsheet.',payments:'Check and confirm payments made by applicants and students.',enrolment:'Requests from students to add more courses, and the payments for them.',intakes:'Start dates for each group of students (also called intakes). Open, close or add a start date.',courses:'The courses offered, their fees and whether they appear on the website.',media:'Photos shown in the gallery on the homepage.',lecturers:'Tutors, the courses they teach and how their classes are going.',examPortal:'Create exams, add candidates, open and close exams, and mark submissions.',documents:'Admission letters, results and other documents issued to students.',docTemplates:'The design and wording of official documents such as admission letters.',integrations:'Email, WhatsApp and AI assistant settings.',intelligence:'Figures and charts about applications, students, payments and exams.',sync:'A read-only copy of key records kept in Google Sheets. Check that it is up to date.',deferments:'Students asking to move their course to a later start date.',payset:'How applicants can pay: bank transfer and online payment providers.',team:'Staff accounts: approve new staff, change roles and remove access.',perms:'Choose what each staff role can see and change.',site:'Your website name, logo, colours, contact details and homepage text.',audit:'Who changed what, and when. The 10 most recent actions are shown; filter by type or date, or search.',health:'Checks that the system and its connections are working.',release:'Checks to run before a new version goes live.',archives:'Applications that have been closed and archived.',recruitmentDeletion:'Requests from job applicants to delete their data.',danger:'Permanent deletion of records. For administrators only; it cannot be undone.'};
 const navLabel=v=>(NAV2.find(x=>x[0]===v)||[])[1]||'';

 const moduleForNav={apps:'applications',bulkImport:'applications',payments:'payments',enrolment:'payments',intakes:'intakes',courses:'courses',media:'media',lecturers:'lecturers',examPortal:'courses',attendance:'lecturers',materials:'courses',documents:'applications',deferments:'applications',site:'website_settings',audit:'governance_audit',health:'governance_health'};
 const navf=()=>{const role=D.roles.find(r=>r.code===me.role),selected=role?.dashboard_modules||[],restrict=!isAdmin&&role&&(!role.is_system||selected.length>0);return NAV2.filter(n=>n[2]()&&(!restrict||n[0]==='overview'||n[0]==='calendar'||(moduleForNav[n[0]]&&selected.includes(moduleForNav[n[0]])))&&(isAdmin||n[0]==='overview'||(D.tabSettingsReady&&!D.hiddenTabs.includes('admin.'+n[0]))))};
 const siteSections=[
  {label:'Documents & engagement',ids:['media','documents','docTemplates']},
  {label:'Communications & AI',ids:['integrations']},
  {label:'Reports & administration',ids:['intelligence','sync','payset']},
  {label:'System & governance',ids:['health','release','archives','recruitmentDeletion','danger']}
 ];
 const siteSectionIds=siteSections.flatMap(section=>section.ids);
 V.attendance=()=>'<h1>Attendance</h1><div id="attRoot" aria-live="polite"></div>';
V.materials=()=>'<h1>Course materials</h1><div id="matRoot" aria-live="polite"></div>';
V.calendar=()=>'<h1>Academic calendar</h1><p class="sub">'+((isAdmin||me.role==='academic')?'Set up, publish and enforce the academic calendar. Every dashboard and the Student Hub follow the published calendar.':'The published academic calendar. Plan your work around its periods.')+'</p><div id="calRoot" aria-live="polite"></div>';
 V.examPortal=()=>'<div id="examPortalRoot" aria-live="polite"><p class="sub">Loading the Exam Portal…</p></div>';
 V.integrations=()=>'<h1>Communications &amp; AI settings</h1><div id="integrationsRoot" aria-live="polite">Loading settings…</div><div id="aiAssistRoot" aria-live="polite"></div><details class="panel" id="whatsappSettings"><summary>WhatsApp communications, provider &amp; campaigns</summary><p class="sub">Manage the approved provider, templates, campaigns and responses.</p><div id="whatsappPanel" aria-live="polite">Open this section to load WhatsApp settings.</div></details>';
 const siteSectionsMarkup=()=>{const allowed=new Set(navf().map(item=>item[0]));return '<div class="settings-related-intro"><h2>Related workspaces</h2><p class="sub">Each area requires its own permission. Website Settings access does not grant access to these areas.</p></div>'+siteSections.map(section=>'<section class="panel" data-settings-section="'+esc(section.label)+'"><h3>'+esc(section.label)+'</h3><div class="row">'+section.ids.map(id=>{const item=NAV2.find(entry=>entry[0]===id);if(!item)return '';const permitted=allowed.has(id);return '<button type="button" class="btn g" data-site-view="'+esc(id)+'"'+(permitted?'':' aria-disabled="true"')+'>'+esc(item[1])+(permitted?'':' 🔒')+'</button>';}).join('')+'</div></section>').join('')};
 const landing=()=>{const r=me.role;if(r==='operations'&&navf().some(item=>item[0]==='site'))return'site';if(r==='registrar'&&lvl('applications')!=='none'){F.st='Submitted';return'apps'}if(r==='finance'&&lvl('payments')!=='none')return'payments';if(r==='academic'&&lvl('lecturers')!=='none')return'lecturers';return'overview'};
 const attention=()=>{const t=[],n1=verify().length,n2=live().filter(a=>submitted(a)&&a.admission_decision==='pending').length,n3=D.adds.filter(x=>x.status==='payment_claimed').length,n4=D.adds.filter(x=>x.status==='approval_pending').length,n5=D.staff.filter(s=>s.status==='pending').length;
  if(lvl('payments')!=='none'&&n1)t.push(['payments',n1+' payment'+(n1>1?'s':'')+' waiting for verification']);if(n3&&can('pay'))t.push(['enrolment',n3+' extra-course payment'+(n3>1?'s':'')+' to confirm']);if(n4&&(isAdmin||['registrar','academic'].includes(me.role)))t.push(['enrolment',n4+' extra-course approval'+(n4>1?'s':'')+' waiting']);
  if(lvl('applications')!=='none'&&n2)t.push(['apps',n2+' submitted form'+(n2>1?'s':'')+' waiting for an admissions decision']);
  const n6=(D.deferments||[]).filter(d=>d.status==='pending').length;if(lvl('applications')!=='none'&&n6)t.push(['deferments',n6+' deferral request'+(n6>1?'s':'')+' to review']);
  if(isAdmin&&n5)t.push(['team',n5+' staff registration'+(n5>1?'s':'')+' waiting for approval']);if(isAdmin&&D.sync&&D.sync.stuck)t.push(['team','Google Sheet sync has stuck items']);
  const tile=(v,label,n)=>navf().some(x=>x[0]===v)?`<button type="button" class="card task-tile" data-go="${v}"><small>${label}</small><b>${n}</b><span class="task-open">Open</span></button>`:`<div class="card"><small>${label}</small><b>${n}</b></div>`;
  return `<section class="panel tasks" aria-labelledby="tasksTitle"><h2 id="tasksTitle">Your tasks today</h2>${t.length?`<ul class="task-list">${t.map(x=>`<li><button type="button" class="task-item" data-go="${x[0]}"><span>${esc(x[1])}</span><span class="task-go" aria-hidden="true">Open ›</span></button></li>`).join('')}</ul>`:'<p class="sub" style="margin:0">Nothing is waiting for you. Well done.</p>'}${D.action?`<h3 class="tasks-sub">At a glance</h3><div class="cards">${tile('apps','Applications to review',D.action.applications_review)}${tile('payments','Payments to check',D.action.payments_review)}${tile('deferments','Deferral requests',D.action.deferments_review)}<div class="card"><small>Students</small><b>${D.action.students}</b></div></div>`:''}</section>`};
 /* ======== Payment methods ======== */
 const cfgSummary=p=>{const c=p.config||{},h=p.secret_hints||{},row=(k,v)=>v?`<div><span>${k}</span><b>${esc(v)}</b></div>`:'';
  if(p.kind==='manual')return row('Bank',c.bank_name)+row('Account name',c.account_name)+row('Account number',c.account_number);
  if(p.kind==='monnify')return row('Contract code',c.contract_code)+row('API key',h.api_key)+row('Secret key',h.secret_key);
  return row('Merchant ID',c.merchant_id)+row('Initialise URL',c.init_url)+row('Verify URL',c.verify_url)+row('Authentication',c.auth_style||'bearer')+row('Secret key',h.secret_key)};
 V.payset=()=>{const cards=D.prov.map(p=>`<div class="panel" data-p="${p.id}"><div class="row" style="margin:0;align-items:center"><b>${esc(p.label)}</b><span class="pill ${p.mode==='live'?'bad':'info'}">${p.mode.toUpperCase()}</span><span class="role">${esc(KINDS[p.kind])}</span>${p.is_default?'<span class="pill ok">ACTIVE</span>':''}${p.enabled?'':'<span class="pill none">Disabled</span>'}<span class="sp"></span>
  ${isAdmin?`<button class="btn s g" data-pa="test">Test</button><button class="btn s g" data-pa="edit">Edit</button>${p.is_default?'':`<button class="btn s" data-pa="default">Make active</button><button class="btn s g" data-pa="toggle">${p.enabled?'Disable':'Enable'}</button><button class="btn s r" data-pa="del">Delete</button>`}`:''}</div><div class="kv" style="margin-top:8px">${cfgSummary(p)}</div></div>`).join('');
  return`<h1>Payment methods</h1><p class="sub">Choose how applicants pay. <b>Exactly one method is active</b> for new applications. Keep a Test and a Live record for each provider and switch the active one when you go live.${isAdmin?'':' You have view-only access.'}</p>
  ${D.errs.some(e=>/payment methods/.test(e))?'<div class="warnbox">Payment methods could not be loaded. Run <code>010_settings.sql</code> in the Supabase SQL Editor.</div>':''}
  ${isAdmin?'<div class="row" style="margin:0 0 12px"><button class="btn" id="addP">Add payment method</button></div>':''}${cards||'<div class="panel"><p class="sub" style="margin:0">No payment method added yet. Until you add one, the old environment-variable setup is used.</p></div>'}
  <div class="panel"><h3>Webhook addresses (paste these into the provider's dashboard)</h3><div class="kv"><div><span>Monnify</span><b class="code">${fnUrl('payment-webhook')}</b></div><div><span>Upperlink</span><b class="code">${fnUrl('upperlink-webhook')}</b></div></div>
  <p class="sub" style="margin:8px 0 0">Secret keys are encrypted on the server, shown only as the last 4 characters, and can never be read back. To change a key, type the new one while editing.</p></div>`};
 function provForm(p){const k=p?.kind||'upperlink',c=p?.config||{},h=p?.secret_hints||{},i=(id,l,v,ph,t='text')=>`<label style="display:block;font-weight:700;font-size:12px;margin-top:10px">${l}</label><input class="in" id="f_${id}" type="${t}" value="${esc(v??'')}" placeholder="${esc(ph||'')}" autocomplete="off">`;
  const sec=(id,l)=>`<label style="display:block;font-weight:700;font-size:12px;margin-top:10px">${l} <small style="font-weight:400;color:#6b7280">(write-only)</small></label><input class="in" id="s_${id}" type="password" autocomplete="new-password" placeholder="${h[id]?'Saved '+h[id]+'. Leave blank to keep it.':'Paste the key'}">`;
  const sel=(id,l,opts,v)=>`<label style="display:block;font-weight:700;font-size:12px;margin-top:10px">${l}</label><select class="in" id="f_${id}">${opts.map(o=>`<option ${o===v?'selected':''}>${o}</option>`).join('')}</select>`;
  return k==='manual'?i('bank_name','Bank name',c.bank_name)+i('account_name','Account name',c.account_name)+i('account_number','Account number',c.account_number)
  :k==='monnify'?i('contract_code','Contract code',c.contract_code)+i('base_url','API address (optional)',c.base_url,'Leave blank to use the standard test/live address')+sec('api_key','API key')+sec('secret_key','Secret key')
  :i('merchant_id','Merchant ID',c.merchant_id)+i('init_url','Initialise-payment URL',c.init_url,'https://... copy from the Upperlink documentation')+i('verify_url','Verify-payment URL',c.verify_url,'https://.../verify/{reference}')+sel('verify_method','Verify request method',['GET','POST'],c.verify_method||'GET')
   +sel('auth_style','How the secret key is sent',['bearer','x-api-key','basic','custom'],c.auth_style||'bearer')+i('auth_header','Header name (only for "custom")',c.auth_header,'e.g. X-Secret')+i('redirect_url','Return address after payment (optional)',c.redirect_url,'Blank = payment-success on this site')+sec('secret_key','Secret key')}
 function editProvider(p){const m=modal(`<h3>${p?'Edit':'Add'} payment method</h3>
  <div class="grid"><label style="font-weight:700;font-size:12px">Type<select class="in" id="p_kind" ${p?'disabled':''}>${Object.keys(KINDS).map(k=>`<option value="${k}" ${k===(p?.kind||'upperlink')?'selected':''}>${KINDS[k]}</option>`).join('')}</select></label>
  <label style="font-weight:700;font-size:12px">Mode<select class="in" id="p_mode"><option value="test" ${p?.mode!=='live'?'selected':''}>Test (no real money)</option><option value="live" ${p?.mode==='live'?'selected':''}>Live (real money)</option></select></label></div>
  <label style="display:block;font-weight:700;font-size:12px;margin-top:10px">Name shown to staff</label><input class="in" id="p_label" value="${esc(p?.label||'')}" placeholder="e.g. Upperlink (test)">
  <div id="p_fields">${provForm(p)}</div><label class="chk" style="display:flex;gap:8px;align-items:center;font-size:13px;margin-top:12px"><input type="checkbox" id="p_def" ${p?.is_default?'checked disabled':''}> Make this the active method for new applications</label>
  <div class="row"><button class="btn" id="p_save">Save</button><button class="btn g" id="p_no">Cancel</button></div>`);
  if(!p)m.querySelector('#p_kind').onchange=e=>{m.querySelector('#p_fields').innerHTML=provForm({kind:e.target.value})};
  m.querySelector('#p_no').onclick=()=>m.remove();
  m.querySelector('#p_save').onclick=async e=>{const b=e.target,kind=p?.kind||m.querySelector('#p_kind').value,config={},secrets={};m.querySelectorAll('[id^=f_]').forEach(x=>config[x.id.slice(2)]=x.value.trim());m.querySelectorAll('[id^=s_]').forEach(x=>secrets[x.id.slice(2)]=x.value.trim());
   if(!m.querySelector('#p_label').value.trim())return toast('Give this method a name.',1);if(m.querySelector('#p_mode').value==='live'&&!confirm('LIVE mode uses real money. Continue?'))return;b.disabled=true;b.textContent='Saving...';
   try{await api('admin-settings',{action:'provider_save',id:p?.id,kind,label:m.querySelector('#p_label').value.trim(),mode:m.querySelector('#p_mode').value,config,secrets,makeDefault:m.querySelector('#p_def').checked&&!m.querySelector('#p_def').disabled});m.remove();toast('Saved.');await load();render(true)}catch(err){b.disabled=false;b.textContent='Save';toast(err.message,1)}}}
 /* ======== Course additions (Payments) ======== */
 const additionPerson=x=>x.applications?.profiles?.full_name||x.applications?.form_data?.firstName||'Student';
 const additionIdentifier=x=>x.applications?.student_id||x.applications?.pay_reference||'';
 const additionRow=(H,x,status,action)=>trow(H,[`<b>${esc(additionPerson(x))}</b><br><small>${esc(additionIdentifier(x))}</small>`,esc(x.courses?.name||x.course_code),naira(x.fee_ngn),`<span class="pill ${status[0]}">${status[1]}</span>`,action]);
 const addsPanel=()=>{
  const H=['Student','Course','Fee','Status','Action'];
  const claimed=D.adds.filter(x=>x.status==='payment_claimed').map(x=>additionRow(H,x,['wait','Payment claimed'],can('pay')?`<button class="btn s" data-add-fin="confirmed" data-id="${x.id}">Confirm payment</button> <button class="btn s g" data-add-fin="query" data-id="${x.id}">Query</button> <button class="btn s r" data-add-fin="rejected" data-id="${x.id}">Decline</button>`:'<small>Finance review required</small>'));
  const academic=isAdmin||['registrar','academic'].includes(me.role);
  const awaiting=D.adds.filter(x=>x.status==='approval_pending').map(x=>additionRow(H,x,['wait','Academic approval'],academic?`<button class="btn s" data-add-approval="approved" data-id="${x.id}">Activate course</button> <button class="btn s r" data-add-approval="rejected" data-id="${x.id}">Decline</button>`:'<small>Academic authorisation required</small>'));
  const waiting=D.adds.filter(x=>x.status==='pending_payment').map(x=>additionRow(H,x,['none','Awaiting student payment'],'<small>No action yet</small>'));
  return`<h1>Course enrolment</h1><p class="sub">Finance confirms payment first. A separate authorised academic or registrar review then activates the course, updates the admission record and preserves the receipt trail.</p><h3>Finance review (${claimed.length})</h3>${tbl(H,claimed)}<h3 style="margin-top:20px">Academic approval (${awaiting.length})</h3>${tbl(H,awaiting)}<h3 style="margin-top:20px">Awaiting payment (${waiting.length})</h3>${tbl(H,waiting)}`};
 V.enrolment=()=>addsPanel();
 /* ======== Roles & permissions ======== */
 const MODS=[['applications','Applications','Admissions and student applications'],['payments','Payments','Payment review'],['intakes','Intakes','Intake management'],['courses','Courses','Course catalogue'],['media','Homepage gallery','Published media'],['website_settings','Website settings','Manage website appearance, contact information and images (Operations only)'],['lecturers','Lecturers','Teaching staff'],['recruitment','Careers','Vacancies and career applications'],['hr_activities','HR activities','Staff activities and learning'],['governance_team','Team & access','View or manage staff within delegated scope'],['governance_roles','Role management','View or manage custom roles within delegated scope'],['governance_user_invite','Invite users','Invite staff to permitted non-administrator roles'],['governance_audit','Audit centre','Read-only operational audit history'],['governance_health','System health','Read-only operational status']];
 V.perms=()=>`<h1>Role permissions</h1><p class="sub">Create roles, select their dashboard areas, and assign access. Sensitive operations may also require a designated institutional role.</p><div class="row"><button class="btn" id="roleCreate">Create role</button><button class="btn g" id="editAdminProfile">Edit administrator duties</button></div><div class="panel">${D.roles.filter(r=>r.code!=='administrator').map(r=>`<div class="item"><div class="hd"><div><b>${esc(r.name)}</b> <small>${esc(r.code)}</small><p>${esc(r.description||'No description provided.')}</p></div><div class="row"><button class="btn s g" data-edit-role="${esc(r.code)}">Edit</button>${r.is_system?'':`<button class="btn s r" data-delete-role="${esc(r.code)}">Delete</button>`}</div></div></div>`).join('')||'<p class="sub">Role catalogue unavailable. Apply migration 051.</p>'}</div><p class="sub">Administrator access is protected. Reassign staff before deleting a custom role.</p>`;
 function roleDialog(role){
  const r=role||{code:'',name:'',description:'',dashboard_modules:[]};
  const m=modal(`<h3>${role?'Edit role':'Create role'}</h3><label class="f">Role code<input class="in" id="roleCode" maxlength="40" value="${esc(r.code)}" ${role?'readonly':''} placeholder="e.g. training_support"></label><label class="f">Role name<input class="in" id="roleName" maxlength="80" value="${esc(r.name)}"></label><label class="f">Description<textarea id="roleDescription" maxlength="500">${esc(r.description||'')}</textarea></label>${window.AHRoleDuties.fields(r,esc)}<div id="rolePermissions"></div><div id="roleActionRestrictions"></div><div id="roleDashboardTabs"></div><div class="row"><button class="btn" id="roleSave">Save role</button><button class="btn g" id="roleClose">Cancel</button></div>`);
  m.querySelector('.mbox').style.maxWidth='900px';
  if(!window.AHRolePermissionEditor){m.querySelector('#rolePermissions').textContent='Permission editor is unavailable. Refresh and try again.';m.querySelector('#roleSave').disabled=true;m.querySelector('#roleClose').onclick=()=>m.remove();return;}
  const editor=window.AHRolePermissionEditor.mount(m.querySelector('#rolePermissions'),MODS.filter(([id])=>id!=='website_settings'||r.code==='operations'),D.perms,r);
  const actionRoot=m.querySelector('#roleActionRestrictions'),tabRoot=m.querySelector('#roleDashboardTabs'),saveButton=m.querySelector('#roleSave');let actions=null,tabs=null;
  saveButton.disabled=true;actionRoot.textContent='Loading task restrictions and dashboard tabs…';
  Promise.all([sb.from('role_action_restrictions').select('action').eq('role',r.code),sb.from('role_dashboard_hidden_tabs').select('tab').eq('role',r.code)]).then(([result,tabResult])=>{
   if(!m.isConnected)return;
   if(result.error||tabResult.error||!window.AHRolePermissionEditor.mountTabs){actionRoot.textContent='Task restrictions or dashboard tabs could not be loaded. Check the database setup and refresh before editing this role.';return;}
   actions=window.AHRolePermissionEditor.mountActions(actionRoot,(result.data||[]).map(row=>row.action));tabs=window.AHRolePermissionEditor.mountTabs(tabRoot,(tabResult.data||[]).map(row=>row.tab));
   const hiddenTabs=new Set(tabs.value());
   const conflicts=MODS.filter(([id])=>{
    const level=(D.perms.find(p=>p.role===r.code&&p.module===id)||{}).level||'none';
    const related=window.AHRolePermissionEditor.tabsForModule(id,level,r.code);
    return related.length&&(!(r.dashboard_modules||[]).includes(id)||related.some(tab=>hiddenTabs.has(tab)));
   });
   if(conflicts.length){
    const notice=document.createElement('div');notice.className='notice w';notice.innerHTML='<p>Some granted areas or their tabs are hidden from this role. Reveal an area only if you intend staff to see it, then save the role.</p><div data-visibility-conflicts></div>';tabRoot.prepend(notice);
    const list=notice.querySelector('[data-visibility-conflicts]');
    conflicts.forEach(([id,label])=>{const button=document.createElement('button');button.type='button';button.className='btn s g';button.textContent='Enable '+label+' on dashboard';button.dataset.revealArea=id;button.onclick=()=>{const level=(D.perms.find(p=>p.role===r.code&&p.module===id)||{}).level;editor.show(id);window.AHRolePermissionEditor.tabsForModule(id,level,r.code).forEach(tab=>tabs.reveal(tab));button.remove();if(!list.children.length)notice.remove();toast(label+' selected. Save the role to apply.');};list.append(button);});
   }
   saveButton.disabled=false;
  }).catch(()=>{if(m.isConnected)actionRoot.textContent='Task restrictions could not be loaded. Please refresh and try again.';});
  m.querySelector('#roleClose').onclick=()=>m.remove();
  m.querySelector('#roleSave').onclick=async e=>{
   const {permissions,modules}=editor.value();if(modules.some(x=>permissions[x]==='none'))return toast('Give each visible dashboard area at least view access.',1);
   e.currentTarget.disabled=true;
   if(!actions||!tabs){e.currentTarget.disabled=false;return toast('Task restrictions or dashboard tabs are still loading.',1)}
   // Reveal newly eligible tabs for newly shown areas or upgraded access,
   // while respecting an explicit tab choice made in this editing session.
   modules.forEach(id=>{const previous=(D.perms.find(p=>p.role===r.code&&p.module===id)||{}).level||'none';const oldTabs=(r.dashboard_modules||[]).includes(id)?window.AHRolePermissionEditor.tabsForModule(id,previous,r.code):[];window.AHRolePermissionEditor.tabsForModule(id,permissions[id],r.code).filter(tab=>!oldTabs.includes(tab)).forEach(tab=>tabs.revealIfUntouched(tab));});
   const profile=window.AHRoleDuties.values(m);const out=await sb.rpc('admin_save_role_with_profile',{p_code:m.querySelector('#roleCode').value.trim(),p_name:m.querySelector('#roleName').value.trim(),p_description:m.querySelector('#roleDescription').value.trim(),p_dashboard_modules:modules,p_permissions:permissions,p_denied_actions:actions.value(),p_hidden_tabs:tabs.value(),p_duties:profile.duties,p_highlight:profile.highlight});
   if(out.error){e.currentTarget.disabled=false;return toast(out.error.message,1)}
   m.remove();toast('Role saved.');await load();render(true);
  };
 }
 function editAdministratorProfile(){
  const role=D.roles.find(item=>item.code==='administrator');if(!role||!window.AHRoleDuties)return toast('Role guidance is temporarily unavailable.',1);
  const m=modal(`<h3>Administrator duties</h3><p class="sub">Edit role guidance without changing protected administrator access.</p>${window.AHRoleDuties.fields(role,esc)}<div class="row"><button class="btn" id="profileSave">Save duties</button><button class="btn g" id="profileClose">Cancel</button></div>`);
  m.querySelector('#profileClose').onclick=()=>m.remove();m.querySelector('#profileSave').onclick=async event=>{const button=event.currentTarget,profile=window.AHRoleDuties.values(m);button.disabled=true;const result=await sb.rpc('admin_set_role_profile',{p_code:'administrator',p_duties:profile.duties,p_highlight:profile.highlight});if(result.error){button.disabled=false;return toast(result.error.message,1)}m.remove();toast('Administrator duties saved.');await load();render(true)};
 }
 /* ======== Staff access codes (inside Team & Access) ======== */
 const codesPanel=()=>{const H=['Label','Code','Allowed roles','Used','Expires','Status','Actions'],rows=D.codes.map(c=>trow(H,[`<b>${esc(c.label)}</b>`,`<span class="code">${esc(c.hint||'')}</span>`,c.allowed_roles?c.allowed_roles.map(r=>esc(ROLES[r]||r)).join(', '):'Any role',`${c.uses}${c.max_uses?' / '+c.max_uses:''}`,c.expires_at?day(c.expires_at):'Never',`<span class="pill ${c.active&&(!c.expires_at||new Date(c.expires_at)>new Date())&&(!c.max_uses||c.uses<c.max_uses)?'ok':'none'}">${c.active?((c.expires_at&&new Date(c.expires_at)<new Date())?'Expired':(c.max_uses&&c.uses>=c.max_uses)?'Used up':'Active'):'Off'}</span>`,`<button class="btn s g" data-ac="toggle" data-id="${c.id}" data-on="${c.active}">${c.active?'Turn off':'Turn on'}</button> <button class="btn s r" data-ac="del" data-id="${c.id}">Delete</button>`]));
  return`<div class="panel" style="margin-top:16px"><div class="row" style="margin:0 0 8px;align-items:center"><h3 style="margin:0">Staff access codes</h3><span class="sp"></span><button class="btn s" id="newCode">Create code</button></div><p class="sub" style="margin:0 0 8px">People need a valid code to register as staff. Codes can be limited to certain roles, a number of uses, and an expiry date. Only a fingerprint is stored, so a code can be shown only once when created.</p>${tbl(H,rows)}</div>`};
 function newCodeDialog(){const m=modal(`<h3>Create staff access code</h3><label style="display:block;font-weight:700;font-size:12px">Label (only you see this)</label><input class="in" id="c_l" placeholder="e.g. October tutors">
  <label style="display:block;font-weight:700;font-size:12px;margin-top:10px">Who can use it? (none ticked = any role)</label><div class="grid">${Object.keys(ROLES).map(r=>`<label style="font-size:13px"><input type="checkbox" value="${r}"> ${esc(ROLES[r])}</label>`).join('')}</div>
  <div class="grid" style="margin-top:10px"><label style="font-size:12px;font-weight:700">Maximum uses<input class="in" id="c_m" type="number" min="1" placeholder="Unlimited"></label><label style="font-size:12px;font-weight:700">Expires after (days)<input class="in" id="c_d" type="number" min="1" placeholder="Never"></label></div>
  <label style="display:block;font-weight:700;font-size:12px;margin-top:10px">Your own code (optional)</label><input class="in" id="c_c" placeholder="Leave blank to generate a strong one" autocomplete="off">
  <div class="row"><button class="btn" id="c_go">Create</button><button class="btn g" id="c_no">Cancel</button></div>`);
  m.querySelector('#c_no').onclick=()=>m.remove();
  m.querySelector('#c_go').onclick=async e=>{e.target.disabled=true;try{const r=await api('admin-settings',{action:'code_create',label:m.querySelector('#c_l').value.trim()||'Staff code',allowedRoles:[...m.querySelectorAll('input[type=checkbox]:checked')].map(x=>x.value),maxUses:m.querySelector('#c_m').value,expiresDays:m.querySelector('#c_d').value,custom:m.querySelector('#c_c').value});m.remove();
   const s=modal(`<h3>Your new code</h3><p class="sub">Copy it now. For security it cannot be shown again.</p><div class="code" style="font-size:20px;padding:12px;text-align:center">${esc(r.code)}</div><div class="row"><button class="btn" id="cp">Copy</button><button class="btn g" id="dn">Done</button></div>`);
   s.querySelector('#cp').onclick=()=>{navigator.clipboard?.writeText(r.code);toast('Copied.')};s.querySelector('#dn').onclick=async()=>{s.remove();await load();render(true)}}catch(err){e.target.disabled=false;toast(err.message,1)}}}
 /* ======== Governed course catalogue (migration 042) ======== */
 const CATEGORY_LEVELS=[['Beginner','1'],['Intermediate','2'],['Professional','3']];
 V.courses=()=>{
  const allowed=can('course');
  const rows=D.courses.slice().sort((a,b)=>String(a.name).localeCompare(String(b.name))||String(a.category).localeCompare(String(b.category))).map(c=>{
    const st=c.workflow_status|| (c.is_active?'published':'retired'),approved=st==='approved',draft=st==='draft',published=st==='published'&&c.is_active;
    return trow(['Code','Course','Level / fee','Status','Full Package','Actions'],[
      `<strong>${esc(c.code)}</strong>`,`<b>${esc(c.name)}</b>`,`<span>${esc(c.category)}</span><br><small>${naira(c.fee_ngn)}</small>`,
      `<span class="pill ${published?'ok':draft?'wait':approved?'info':'none'}">${esc(st)}</span>`,
      published?`<label class="chk" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-pkg="${esc(c.code)}" ${c.in_full_package?'checked':''} ${!isAdmin?'disabled':''}> Included</label>${c.package_requested&&!c.in_full_package?'<small>Requested — awaiting admin confirmation</small>':''}`:(c.package_requested?'Requested — admin must confirm after publishing':'Not requested'),
      `${allowed&&['draft','rejected'].includes(st)&&c.created_by===me.id?`<button class="btn s g" data-course-action="edit" data-code="${esc(c.code)}">Edit draft</button>`:''}${isAdmin?`${draft&&c.created_by!==me.id?`<button class="btn s" data-course-action="approve" data-code="${esc(c.code)}">Approve</button> <button class="btn s r" data-course-action="reject" data-code="${esc(c.code)}">Reject</button>`:''}${approved?`<button class="btn s" data-course-action="publish" data-code="${esc(c.code)}">Publish</button>`:''}${published?`<button class="btn s g" data-course-action="retire" data-code="${esc(c.code)}">Retire</button>`:''}`:''}`
    ]);
  });
  return `<h1>Courses</h1><p class="sub">Only authorized officers register courses. new codes have one to four letters followed by <b>1</b> Beginner, <b>2</b> Intermediate or <b>3</b> Professional (example: ACAD1, ACAD2, ACAD3). A separate administrator approves and publishes courses. Historic course codes remain unchanged.</p>
  ${allowed?`<div class="panel"><h3>Register new course (draft)</h3><div class="grid">
  <label>Course name<input id="courseName" class="in" maxlength="120" placeholder="e.g. Architectural Design"></label>
  <label>Code letters (max 4)<input id="courseLetters" class="in" maxlength="4" pattern="[A-Za-z]{1,4}" autocomplete="off" placeholder="e.g. ARCD"></label>
  <label>Category<select id="courseLevel" class="in">${CATEGORY_LEVELS.map(([c])=>`<option value="${c}">${c}</option>`).join('')}</select></label>
  <label class="chk" style="align-self:center"><input type="checkbox" id="courseAll"> Apply to all three categories</label></div>
  <div class="grid" id="courseFees">${CATEGORY_LEVELS.map(([c,n])=>`<label data-fee-level="${c}">${c} fee (NGN)<input class="in" type="number" id="fee${n}" min="1" max="99999999" step="1" placeholder="Enter fee"></label>`).join('')}</div>
  <label class="chk"><input type="checkbox" id="coursePackage"> Request Full Package inclusion (administrator must confirm separately after publication)</label>
  <p id="coursePreview" class="sub" role="status">Code preview: ACAD1</p>
  <button class="btn" id="courseCreate">Save course draft</button></div>`:''}
  <div class="panel"><h3>Registered courses</h3>${tbl(['Code','Course','Level / fee','Status','Full Package','Actions'],rows)}</div>${allowed?'<div id="courseDetailsHost"></div>':''}`;
 };
 function wireCourses(M){
  const cdHost=M.querySelector('#courseDetailsHost');if(cdHost&&window.AHCourseEditor)sb.from('packages').select('*').then(r=>window.AHCourseEditor.mount(cdHost,{sb,toast,courses:D.courses,packages:r.data||[]}));
  const name=M.querySelector('#courseName'),letters=M.querySelector('#courseLetters'),level=M.querySelector('#courseLevel'),all=M.querySelector('#courseAll');
  if(name){
    const preview=()=>{letters.value=letters.value.toUpperCase().replace(/[^A-Z]/g,'').slice(0,4);const val=letters.value||'XXXX';
      M.querySelector('#coursePreview').textContent='Code preview: '+(all.checked?CATEGORY_LEVELS.map(([c,n])=>val+n).join(' · '):val+CATEGORY_LEVELS.find(([c])=>c===level.value)[1]);
      M.querySelectorAll('[data-fee-level]').forEach(x=>x.hidden=!all.checked&&x.dataset.feeLevel!==level.value);
    };
    [letters,level,all].forEach(x=>x.addEventListener('input',preview));preview();
    M.querySelector('#courseCreate').onclick=async e=>{
      const fees={};CATEGORY_LEVELS.forEach(([c,n])=>{const input=M.querySelector('#fee'+n);if(all.checked||c===level.value)fees[c]=String(input.value).trim()});
      if(name.value.trim().length<3||name.value.trim().length>120||!/^[A-Z]{1,4}$/.test(letters.value))return toast('Enter a course name and up to 4 letters.',1);
      if(Object.values(fees).some(x=>!/^\d{1,8}$/.test(x)||+x<1))return toast('Enter a valid positive fee for each selected category.',1);
      e.target.disabled=true;
      const r=await sb.rpc('ahct_course_create',{p_name:name.value.trim(),p_letters:letters.value,p_category:level.value,p_all_categories:all.checked,p_fees:fees,p_full_package:M.querySelector('#coursePackage').checked});
      e.target.disabled=false;if(r.error)return toast(r.error.message,1);toast('Draft saved: '+(r.data||[]).join(', ')+'. An independent administrator must approve and publish it; package inclusion needs separate confirmation.');await load();render(true);
    };
  }
  M.querySelectorAll('[data-pkg]').forEach(x=>x.onchange=async()=>{
    const value=x.checked;x.disabled=true;const r=await sb.rpc('ahct_course_package',{p_code:x.dataset.pkg,p_include:value});
    if(r.error){x.checked=!value;toast(r.error.message,1)}else{toast('Full Package eligibility updated.');await load();render(true)}x.disabled=false;
  });
  M.querySelectorAll('[data-course-action]').forEach(b=>b.onclick=async()=>{
    const action=b.dataset.courseAction,code=b.dataset.code;
    if(action==='edit'){
      const item=D.courses.find(c=>c.code===code);if(!item)return;
      const m=modal(`<h3>Edit draft — ${esc(item.code)}</h3><p class="sub">The allocated code and category cannot change. Rejected courses return to Draft for a fresh independent review.</p><label>Course name<input id="cdName" class="in" value="${esc(item.name)}" maxlength="120"></label><label>Fee (NGN)<input id="cdFee" class="in" type="number" min="1" max="99999999" value="${Number(item.fee_ngn)||0}"></label><label><input type="checkbox" id="cdPackage" ${item.package_requested?'checked':''}> Request Full Package inclusion</label><div class="row"><button class="btn" id="cdSave">Save draft</button><button class="btn g" id="cdCancel">Cancel</button></div>`);
      m.querySelector('#cdCancel').onclick=()=>m.remove();
      m.querySelector('#cdSave').onclick=async e=>{
        const n=m.querySelector('#cdName').value.trim(),fee=Number(m.querySelector('#cdFee').value);
        if(n.length<3||n.length>120||!Number.isInteger(fee)||fee<1||fee>99999999)return toast('Enter a valid course name and fee.',1);
        e.target.disabled=true;const r=await sb.rpc('ahct_course_update_draft',{p_code:code,p_name:n,p_fee:fee,p_full_package:m.querySelector('#cdPackage').checked});
        if(r.error){e.target.disabled=false;return toast(r.error.message,1)}m.remove();toast('Draft updated for independent review.');await load();render(true);
      };return;
    }
    const question={approve:'Approve course '+code+'?',publish:'Publish '+code+' for new student applications?',retire:'Retire '+code+'? Existing student records remain unchanged.',reject:'Reject course '+code+'?'}[action];
    if(!confirm(question))return;
    let note=null;if(action==='reject'){note=await askNote('Reject '+code,'Give the officer an explanation (minimum 8 characters)','Reject course');if(note===null)return;}
    b.disabled=true;const r=action==='approve'||action==='reject'?await sb.rpc('ahct_course_review',{p_codes:[code],p_approve:action==='approve',p_note:note}):action==='publish'?await sb.rpc('ahct_course_publish',{p_codes:[code]}):await sb.rpc('ahct_course_retire',{p_code:code});
    b.disabled=false;if(r.error)return toast(r.error.message,1);toast('Course '+action+' successful.');await load();render(true);
  });
 }
 V.media=()=>`<h1>Homepage gallery</h1><p class="sub">Upload photos, choose the pages they appear on, and make them live. A photo is shown to visitors only when it is <b>Live</b> and at least one page is ticked.</p><div class="panel"><div id="galMgr"><p class="sub">Loading gallery…</p></div></div>`;
 /* ======== Website & branding ======== */
 const SLOTS=[['hero','AH Consult corporate hero','Featured corporate photograph'],['auth','Apply / login side photo','Photo beside the sign-in forms'],['training','Student Hub landing-page hero','Student training photograph'],['materials','Materials hub card',''],['printing3d','3D printing & modelling card',''],['svc_real_estate','Service: Real estate',''],['svc_design','Service: Architectural design',''],['svc_construction','Service: Building construction',''],['svc_interior','Service: Interior design',''],['svc_consultancy','Service: Consultancy',''],['svc_general','Service: General services','']];
 const FONTS=['Montserrat','Roboto','Open Sans','Poppins','Lato','Inter','Nunito','Raleway','Playfair Display','Merriweather','Source Sans 3'];
 const THEME0={primary:'#ea580c',primaryDark:'#c2410c',dark:'#111827',fontHeading:'Montserrat',fontBody:'Roboto',baseSize:'14',headingScale:'1'};
 async function shrink(file,max=1600){if(/svg|icon|gif/.test(file.type))return file;const bmp=await createImageBitmap(file),sc=Math.min(1,max/Math.max(bmp.width,bmp.height)),c=document.createElement('canvas');c.width=Math.round(bmp.width*sc);c.height=Math.round(bmp.height*sc);c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
  const type=file.type==='image/png'?'image/png':'image/jpeg';return new Promise(r=>c.toBlob(b=>r(b),type,.86))}
 async function uploadAsset(folder,file){if(folder==='gallery'&&!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Upload JPEG, PNG or WebP photos only.');if(file.size>8*1024*1024)throw new Error('That image is over 8 MB. Choose a smaller one.');const blob=await shrink(file),ext=/svg/.test(file.type)?'svg':/icon/.test(file.type)?'ico':blob.type==='image/png'?'png':/gif/.test(file.type)?'gif':'jpg',path=`${folder}/${Date.now()}-${Math.random().toString(36).slice(2,7)}.${ext}`;
  const r=await sb.storage.from('site-assets').upload(path,blob,{contentType:blob.type||file.type,upsert:true});if(r.error)throw new Error(r.error.message);return sb.storage.from('site-assets').getPublicUrl(path).data.publicUrl}
 const saveSite=async(key,value)=>{const r=await sb.from('site_settings').upsert({key,value,updated_by:me.id});if(r.error)throw new Error(r.error.message);D.site[key]=value;try{localStorage.removeItem('ahct_site')}catch(e){}};
 const loadFont=f=>{if(!f||document.getElementById('gf_'+f.replace(/\W/g,'')))return;const l=document.createElement('link');l.id='gf_'+f.replace(/\W/g,'');l.rel='stylesheet';l.href='https://fonts.googleapis.com/css2?family='+encodeURIComponent(f).replace(/%20/g,'+')+':wght@400;700;900&display=swap';document.head.appendChild(l)};
 V.site=()=>{const b=D.site.branding||{},t={...THEME0,...(D.site.theme||{})},im=D.site.images||{},g=D.site.gallery||[];
  const thumb=u=>u?`<img src="${esc(u)}" alt="" style="width:100%;height:100%;object-fit:cover">`:'<span style="color:#4b5563;font-size:12px">No image</span>';
  const slot=(k,l,h)=>`<div class="panel" style="margin:0"><div style="height:90px;background:#f3f4f6;border-radius:8px;display:grid;place-items:center;overflow:hidden" id="th_${k}">${thumb(im[k])}</div><div style="font-weight:700;font-size:13px;margin-top:6px">${l}</div><small style="color:#6b7280">${h}</small><div class="row" style="margin-top:6px"><label class="btn s g" style="cursor:pointer">Upload<input type="file" accept="image/*" data-slot="${k}" hidden></label>${im[k]?`<button class="btn s r" data-slotdel="${k}">Remove</button>`:''}</div></div>`;
  return`<h1>Website settings</h1><p class="sub">Change the logo, images, colours and fonts for the whole website. Changes reach every page within about a minute (visitors' browsers keep a short-lived copy).</p>
  ${D.errs.some(e=>/site settings/.test(e))?'<div class="warnbox">Website settings could not be loaded. Run <code>010_settings.sql</code>.</div>':''}
  <div class="panel" data-settings-section="Identity"><h3>Identity</h3><div class="grid"><label style="font-size:12px;font-weight:700">Organisation name<input class="in" id="b_org" value="${esc(b.org||'')}" placeholder="AH Consult Ltd"></label><label style="font-size:12px;font-weight:700">Tagline<input class="in" id="b_tag" value="${esc(b.tagline||'')}" placeholder="Turning dreams into reality"></label></div>
   <div class="grid" style="margin-top:12px"><div><div style="font-weight:700;font-size:12px">Logo</div><div style="height:70px;background:#e5e7eb;border-radius:8px;display:grid;place-items:center;padding:6px" id="th_logo">${b.logo?`<img src="${esc(b.logo)}" style="max-height:100%;max-width:100%" alt="">`:'<small>Using the default logo</small>'}</div><label class="btn s g" style="cursor:pointer;margin-top:6px;display:inline-block">Upload logo<input type="file" accept="image/*" data-brand="logo" hidden></label></div>
   <div><div style="font-weight:700;font-size:12px">Browser icon (favicon)</div><div style="height:70px;background:#e5e7eb;border-radius:8px;display:grid;place-items:center" id="th_favicon">${b.favicon?`<img src="${esc(b.favicon)}" style="max-height:48px" alt="">`:'<small>Default</small>'}</div><label class="btn s g" style="cursor:pointer;margin-top:6px;display:inline-block">Upload icon<input type="file" accept="image/*" data-brand="favicon" hidden></label></div></div>
   <div class="row"><button class="btn" id="saveBrand">Save identity</button></div></div>
  <div id="contactsManager" data-settings-section="Contact details"></div><div class="panel" data-settings-section="Office address &amp; map"><h3>Published office address and map</h3><p class="sub">Enter address information manually or use your current device GPS. GPS is optional and requires browser permission. Check the pin before publishing.</p>
   <div class="grid"><label>Street address<textarea class="in" id="locAddress" rows="2" placeholder="Building, street, landmark">${esc((D.site.location||{}).address||'')}</textarea></label>
   <label>State<input class="in" id="locState" value="${esc((D.site.location||{}).state||'')}"></label>
   <label>LGA<input class="in" id="locLga" value="${esc((D.site.location||{}).lga||'')}"></label>
   <label>City / town<input class="in" id="locCity" value="${esc((D.site.location||{}).city||'')}"></label>
   <label>Latitude (optional)<input type="number" step="any" class="in" id="locLat" value="${esc((D.site.location||{}).lat??'')}"></label>
   <label>Longitude (optional)<input type="number" step="any" class="in" id="locLon" value="${esc((D.site.location||{}).lon??'')}"></label></div>
   <div class="row"><button type="button" class="btn g" id="locGps">Use my GPS location</button><button type="button" class="btn g" id="locMap">Preview map pin</button><button type="button" class="btn" id="locPublish">Publish address</button><button type="button" class="btn g" id="locUnpublish">Remove published address</button></div>
   <p class="sub" id="locFeedback" role="status">Only the published address and coordinates are shown on the public homepage.</p><div id="locPreview" hidden style="min-height:230px"></div></div>
  <div class="panel" data-settings-section="Colours &amp; typography"><h3>Colours &amp; typography</h3><div class="grid">
   <label style="font-size:12px;font-weight:700">Main colour<input type="color" class="in" id="t_primary" value="${esc(t.primary)}" style="height:40px;padding:2px"></label><label style="font-size:12px;font-weight:700">Main colour (hover)<input type="color" class="in" id="t_primaryDark" value="${esc(t.primaryDark)}" style="height:40px;padding:2px"></label><label style="font-size:12px;font-weight:700">Dark colour (headers)<input type="color" class="in" id="t_dark" value="${esc(t.dark)}" style="height:40px;padding:2px"></label>
   <label style="font-size:12px;font-weight:700">Heading font<select class="in" id="t_fontHeading">${FONTS.map(f=>`<option ${f===t.fontHeading?'selected':''}>${f}</option>`).join('')}</select></label><label style="font-size:12px;font-weight:700">Body font<select class="in" id="t_fontBody">${FONTS.map(f=>`<option ${f===t.fontBody?'selected':''}>${f}</option>`).join('')}</select></label>
   <label style="font-size:12px;font-weight:700">Text size<select class="in" id="t_baseSize">${[['13','Small'],['14','Standard'],['15','Comfortable'],['16','Large'],['18','Extra large']].map(([v,l])=>`<option value="${v}" ${v===String(t.baseSize)?'selected':''}>${l} (${v}px)</option>`).join('')}</select></label>
   <label style="font-size:12px;font-weight:700">Heading size<select class="in" id="t_headingScale">${[['0.9','Smaller'],['1','Standard'],['1.15','Larger'],['1.3','Largest']].map(([v,l])=>`<option value="${v}" ${v===String(t.headingScale)?'selected':''}>${l}</option>`).join('')}</select></label></div>
   <div id="tprev" style="margin-top:12px;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden"><div id="tp_h" style="padding:10px 14px;color:#fff;font-weight:700">Header bar</div><div style="padding:14px"><div id="tp_t" style="font-weight:900;text-transform:uppercase">Heading preview</div><p id="tp_b" style="margin:6px 0 10px">Body text looks like this across the website.</p><span id="tp_btn" style="display:inline-block;color:#fff;border-radius:8px;padding:8px 16px;font-weight:700">Button</span></div></div>
   <div class="row"><button class="btn" id="saveTheme">Save colours &amp; fonts</button><button class="btn g" id="resetTheme">Reset to defaults</button></div></div>
  <div class="panel" data-settings-section="Images"><h3>Images</h3><div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(190px,1fr))">${SLOTS.map(s=>slot(...s)).join('')}</div></div>
  `};
 function wireSite(M){if(window.AHWebsiteContacts)window.AHWebsiteContacts.mount({root:M.querySelector('#contactsManager'),contacts:D.site.contacts,save:saveSite,toast});const prev=()=>{const g=id=>M.querySelector('#t_'+id).value;['fontHeading','fontBody'].forEach(k=>loadFont(g(k)));const p=M.querySelector('#tprev');M.querySelector('#tp_h').style.background=g('dark');M.querySelector('#tp_btn').style.background=(window.AHReadableOnWhite||(x=>x))(g('primary'));M.querySelector('#tp_t').style.cssText=`font-weight:900;text-transform:uppercase;color:${g('primary')};font-family:'${g('fontHeading')}',sans-serif;font-size:${1.2*g('headingScale')}rem`;M.querySelector('#tp_b').style.cssText=`margin:6px 0 10px;font-family:'${g('fontBody')}',sans-serif;font-size:${g('baseSize')}px`};
  M.querySelectorAll('[id^=t_]').forEach(x=>x.oninput=prev);prev();
  const theme=()=>({primary:M.querySelector('#t_primary').value,primaryDark:M.querySelector('#t_primaryDark').value,dark:M.querySelector('#t_dark').value,fontHeading:M.querySelector('#t_fontHeading').value,fontBody:M.querySelector('#t_fontBody').value,baseSize:M.querySelector('#t_baseSize').value,headingScale:M.querySelector('#t_headingScale').value});
  const guard=fn=>async e=>{const b=e.target;b.disabled=true;try{await fn(e);toast('Saved. Visitors see it within about a minute.')}catch(err){toast(err.message,1)}b.disabled=false};
  M.querySelector('#saveTheme').onclick=guard(()=>saveSite('theme',theme()));M.querySelector('#resetTheme').onclick=guard(async()=>{await sb.from('site_settings').delete().eq('key','theme');delete D.site.theme;try{localStorage.removeItem('ahct_site')}catch(e){}render(true)});
  const coords=()=>{const lat=Number(M.querySelector('#locLat').value),lon=Number(M.querySelector('#locLon').value);return Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180&&M.querySelector('#locLat').value!==''&&M.querySelector('#locLon').value!==''?{lat,lon}:null};
  M.querySelector('#locGps').onclick=()=>{if(!navigator.geolocation)return toast('GPS is not available in this browser.',1);M.querySelector('#locFeedback').textContent='Requesting location permission…';navigator.geolocation.getCurrentPosition(pos=>{M.querySelector('#locLat').value=pos.coords.latitude.toFixed(6);M.querySelector('#locLon').value=pos.coords.longitude.toFixed(6);M.querySelector('#locFeedback').textContent='GPS coordinates captured; check the map and enter your full address before publishing.';M.querySelector('#locMap').click()},()=>M.querySelector('#locFeedback').textContent='GPS was denied or unavailable. Enter coordinates manually.',{enableHighAccuracy:false,timeout:12000});};
  M.querySelector('#locMap').onclick=()=>{const c=coords();if(!c)return toast('Enter valid latitude and longitude coordinates.',1);const d=.01,p=M.querySelector('#locPreview');p.hidden=false;p.innerHTML=`<iframe title="Office location map" loading="lazy" referrerpolicy="no-referrer" style="width:100%;height:230px;border:1px solid #ddd;border-radius:12px" src="https://www.openstreetmap.org/export/embed.html?bbox=${c.lon-d}%2C${c.lat-d}%2C${c.lon+d}%2C${c.lat+d}&marker=${c.lat}%2C${c.lon}"></iframe>`;};
  M.querySelector('#locPublish').onclick=guard(()=>{const c=coords(),a=M.querySelector('#locAddress').value.trim(),state=M.querySelector('#locState').value.trim(),city=M.querySelector('#locCity').value.trim(),lga=M.querySelector('#locLga').value.trim();if(!a||!state||!city)throw new Error('Street address, state and city/town are required.');if([a,state,lga,city].some(x=>x.length>240))throw new Error('An address field is too long.');if((M.querySelector('#locLat').value||M.querySelector('#locLon').value)&&!c)throw new Error('Enter both valid GPS coordinates, or leave both empty.');return saveSite('location',{address:a,state,lga,city,...(c||{}),published_at:new Date().toISOString()})});
  M.querySelector('#locUnpublish').onclick=async e=>{if(!confirm('Remove the published office address and map from the website?'))return;const b=e.currentTarget;b.disabled=true;try{await saveSite('location',{});toast('Published office address removed.');render(true)}catch(err){toast(err.message,1);b.disabled=false}};
  M.querySelector('#saveBrand').onclick=guard(()=>saveSite('branding',{...(D.site.branding||{}),org:M.querySelector('#b_org').value.trim(),tagline:M.querySelector('#b_tag').value.trim()}));
  M.querySelectorAll('[data-brand]').forEach(i=>i.onchange=async()=>{const f=i.files[0];if(!f)return;try{toast('Uploading...');const u=await uploadAsset('branding',f);await saveSite('branding',{...(D.site.branding||{}),[i.dataset.brand]:u});render(true);toast('Saved.')}catch(err){toast(err.message,1)}});
  M.querySelectorAll('[data-slot]').forEach(i=>i.onchange=async()=>{const f=i.files[0];if(!f)return;try{toast('Uploading...');const u=await uploadAsset('images',f);await saveSite('images',{...(D.site.images||{}),[i.dataset.slot]:u});render(true);toast('Saved.')}catch(err){toast(err.message,1)}});
  M.querySelectorAll('[data-slotdel]').forEach(b=>b.onclick=async()=>{const im={...(D.site.images||{})};delete im[b.dataset.slotdel];await saveSite('images',im);render(true)});
  }
 /* ===== Home page gallery manager (table: gallery_items). Row-level security allows administrators only. ===== */
 async function galleryManager(M){
  const box=M.querySelector('#galMgr');if(!box)return;
  const LOCATIONS=[['homepage','Homepage'],['student_hub','Student Hub'],['recruitment','Careers page'],['services','Service pages']];
  const CATS=[['training','Training'],['projects','Projects'],['graduation','Graduation'],['events','Events'],['other','Other']],STAT=[['draft','Draft (hidden)'],['published','Live (published)'],['archived','Archived']];
  let items=[],flt='all',upLoc=['student_hub','homepage'],upCat='other',upPub=false;
  const th=u=>u?`<img src="${esc(u)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover" onerror="this.style.display='none'">`:'';
  const opts=(list,v)=>list.map(([k,l])=>`<option value="${k}" ${k===v?'selected':''}>${l}</option>`).join('');
  const shown=()=>items.filter(x=>flt==='all'||x.status===flt);
  const nextOrder=()=>items.reduce((m,x)=>Math.max(m,x.sort_order||0),0)+10;
  const load=async()=>{
   const r=await sb.from('gallery_items').select('*').order('sort_order',{ascending:true}).order('created_at',{ascending:true});
   if(r.error){box.innerHTML=`<p class="sub">Could not load the gallery: ${esc(r.error.message)} <button class="btn s" id="galRetry">Retry</button></p>`;box.querySelector('#galRetry').onclick=load;return}
   items=r.data||[];
   const seen=new Set();if(items.some(x=>seen.size===seen.add(x.sort_order).size)){for(let i=0;i<items.length;i++){items[i].sort_order=(i+1)*10;await sb.from('gallery_items').update({sort_order:items[i].sort_order}).eq('id',items[i].id)}}   // make order unambiguous once
   draw();
  };
  const where=x=>x.status!=='published'?'':(x.display_locations||[]).length?'Published on selected pages':'Published, but no pages selected';
  const badge=x=>x.status==='published'?((x.display_locations||[]).length?'<span class="pill ok">Live</span>':'<span class="pill warn">Live, but on no page</span>'):x.status==='draft'?'<span class="pill info">Draft</span>':'<span class="pill">Archived</span>';
  const card=(x,i,list)=>`<article class="gal-card${x.status==='published'&&!(x.display_locations||[]).length?' is-nowhere':''}" data-id="${x.id}">
    <div class="gal-thumb">${th(x.image_url)}${badge(x)}</div>
    <div class="gal-body">
     <input class="in" data-f="caption" value="${esc(x.caption||'')}" maxlength="240" placeholder="Caption shown to visitors" aria-label="Caption">
     <label class="gal-status">Status <select class="in" data-f="status" aria-label="Status">${opts(STAT,x.status)}</select></label>
     <fieldset class="gal-where"><legend>Show on</legend>${LOCATIONS.map(([value,label])=>`<label class="gal-chip"><input type="checkbox" data-location="${value}" ${(x.display_locations||[]).includes(value)?'checked':''}> ${label}</label>`).join('')}</fieldset>
     <small class="gal-note">${x.status==='published'?where(x):x.status==='draft'?'Hidden: not published yet':'Hidden: archived'}</small>
     <details class="gal-more"><summary>More options</summary>
      <input class="in" data-f="alt_text" value="${esc(x.alt_text||'')}" maxlength="240" placeholder="Describe the photo for screen readers (optional)" aria-label="Photo description">
      <div class="gal-row"><select class="in" data-f="category" aria-label="Category">${opts(CATS,x.category)}</select>
      <label class="gal-chip"><input type="checkbox" data-f="featured" ${x.featured?'checked':''}> Featured</label></div>
      <div class="gal-row"><button class="btn s g" data-act="up" ${i===0?'disabled':''} aria-label="Move earlier">↑ Earlier</button><button class="btn s g" data-act="down" ${i===list.length-1?'disabled':''} aria-label="Move later">↓ Later</button><button class="btn s r" data-act="del">Delete</button></div>
     </details>
    </div></article>`;
  const draw=()=>{
   const list=shown(),pub=items.filter(x=>x.status==='published').length,nowhere=items.filter(x=>x.status==='published'&&!(x.display_locations||[]).length);
   const liveOn=k=>items.filter(x=>x.status==='published'&&(x.display_locations||[]).includes(k)).length;
   box.innerHTML=`<div class="gal-upload" id="galDrop"><div><h3>Add photos</h3><p class="sub">Drag photos here or choose files. JPEG or PNG, one or many.</p>
     <label class="btn" style="cursor:pointer">Choose photos<input type="file" id="galAdd" accept="image/*" multiple hidden></label></div>
     <div class="gal-upload-opts"><fieldset class="gal-where"><legend>Show new photos on</legend>${LOCATIONS.map(([value,label])=>`<label class="gal-chip"><input type="checkbox" data-up-location="${value}" ${upLoc.includes(value)?'checked':''}> ${label}</label>`).join('')}</fieldset>
     <div class="gal-row"><select class="in" id="galUpCat" aria-label="Category for new photos">${opts(CATS,upCat)}</select>
     <label class="gal-chip"><input type="checkbox" id="galPubNow" ${upPub?'checked':''}> Publish immediately</label></div></div></div>
    <div class="cards gal-stats">${LOCATIONS.map(([k,l])=>`<div class="card"><small>Live on ${l}</small><b>${liveOn(k)}</b>${k==='homepage'?'<span class="xm-note">The homepage shows the first 3</span>':''}</div>`).join('')}</div>
    ${nowhere.length?`<div class="notice w gal-fix"><b>${nowhere.length} live photo${nowhere.length>1?'s are':' is'} not shown on any page.</b> Tick at least one page on each, or <button class="btn s" type="button" data-fix="nowhere">Show ${nowhere.length>1?'them':'it'} on the Student Hub and homepage</button></div>`:''}
    <div class="gal-toolbar"><select class="in" id="galFilter" aria-label="Show"><option value="all">All photos</option>${opts(STAT,flt)}</select><span class="sub">${pub} published · ${items.length} total</span></div>
    <div id="galList" class="gal-grid">${list.map((x,i)=>card(x,i,list)).join('')||'<p class="sub">No photos here yet. Use “Choose photos”.</p>'}</div>`;
   box.querySelector('#galFilter').value=flt;
  };
  const patch=async(id,change)=>{const r=await sb.from('gallery_items').update(change).eq('id',id).select().single();if(r.error)throw new Error(r.error.message);const i=items.findIndex(x=>x.id===id);if(i>=0)items[i]=r.data;return r.data};
  const upFiles=async files=>{
   if(!files||!files.length)return;
   try{toast('Uploading…');const pub=box.querySelector('#galPubNow').checked;let n=nextOrder();
    for(const f of files){const url=await uploadAsset('gallery',f);const r=await sb.from('gallery_items').insert({image_url:url,caption:'',category:upCat,status:pub?'published':'draft',sort_order:n,display_locations:upLoc}).select().single();if(r.error)throw new Error(r.error.message);items.push(r.data);n+=10}
    draw();toast(pub?(upLoc.length?'Uploaded and live.':'Uploaded and published, but no pages are ticked, so visitors cannot see them yet.'):'Uploaded as drafts. Add captions, then set them Live.')}catch(err){toast(err.message,1);load()}
  };
  box.addEventListener('dragover',e=>{if(e.target.closest('#galDrop')){e.preventDefault();box.querySelector('#galDrop').classList.add('is-over')}});
  box.addEventListener('dragleave',e=>{const z=box.querySelector('#galDrop');if(z&&!z.contains(e.relatedTarget))z.classList.remove('is-over')});
  box.addEventListener('drop',e=>{const z=e.target.closest('#galDrop');if(!z)return;e.preventDefault();z.classList.remove('is-over');upFiles([...e.dataTransfer.files].filter(f=>/^image\//.test(f.type)))});
  box.addEventListener('change',async e=>{
   const t=e.target;
   if(t.id==='galFilter'){flt=t.value;draw();return}
   if(t.dataset.upLocation){upLoc=[...box.querySelectorAll('[data-up-location]:checked')].map(el=>el.dataset.upLocation);return}
   if(t.id==='galUpCat'){upCat=t.value;return}
   if(t.id==='galPubNow'){upPub=t.checked;return}
   if(t.id==='galAdd'){await upFiles(t.files);return}
   const row=t.closest('[data-id]');if(!row)return;
   if(t.dataset.location){try{const locations=[...row.querySelectorAll('[data-location]:checked')].map(el=>el.dataset.location);await patch(row.dataset.id,{display_locations:locations});toast('Photo placement saved.');draw()}catch(err){toast(err.message,1);load()}return}
   const f=t.dataset.f;if(!f)return;
   try{const v=t.type==='checkbox'?t.checked:t.value.trim();await patch(row.dataset.id,{[f]:v});toast('Saved.');if(f==='status')draw()}catch(err){toast(err.message,1);load()}
  });
  box.addEventListener('click',async e=>{
   const fix=e.target.closest('[data-fix]');
   if(fix){fix.disabled=true;try{for(const x of items.filter(x=>x.status==='published'&&!(x.display_locations||[]).length))await patch(x.id,{display_locations:['student_hub','homepage']});toast('Those photos now show on the Student Hub and homepage.');draw()}catch(err){toast(err.message,1);load()}return}
   const b=e.target.closest('[data-act]');if(!b)return;const row=b.closest('[data-id]'),id=row.dataset.id,act=b.dataset.act;
   try{
    if(act==='del'){
      if(!confirm('Remove this photo from all pages? This cannot be undone. Archive it instead if you may need it later.'))return;
      const image=items.find(x=>x.id===id);const r=await sb.from('gallery_items').delete().eq('id',id);
      if(r.error)throw new Error(r.error.message);items=items.filter(x=>x.id!==id);
      let cleanupFailed=false;
      if(image?.image_url){try{
        const u=new URL(image.image_url),host=new URL(C.SUPABASE_URL).host,marker='/storage/v1/object/public/site-assets/gallery/';
        if(u.host===host&&u.pathname.startsWith(marker)){
          const path='gallery/'+decodeURIComponent(u.pathname.slice(marker.length));
          if(!path.includes('..')&&!path.includes('\\')){
            const clean=await sb.storage.from('site-assets').remove([path]);if(clean.error)cleanupFailed=true;
          }
        }
      }catch(_){cleanupFailed=true}}
      draw();toast(cleanupFailed?'Photo unpublished, but storage cleanup needs an admin review.':'Photo removed.');return}

    const list=shown(),i=list.findIndex(x=>x.id===id),o=list[act==='up'?i-1:i+1];if(!o)return;
    const me2=items.find(x=>x.id===id),a=me2.sort_order,c=o.sort_order;await patch(id,{sort_order:c});await patch(o.id,{sort_order:a});
    items.sort((x,y)=>x.sort_order-y.sort_order);draw();
   }catch(err){toast(err.message,1);load()}
  });
  await load();
 }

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
 async function student360Detail(id,parent){
   const r=await sb.rpc('admin_student_360_detail',{p_application:id});if(r.error)return toast(r.error.message,1);const d=r.data||{},a=d.application||{},f=a.form_data||{};
   const m=modal(`<div class="row" style="margin:0;align-items:center"><div><h3 style="margin:0">${esc(a.name||'-')}</h3><small>${esc(a.student_id||'No Student ID')} · ${esc(a.email||'')}</small></div><span class="sp"></span><button class="btn g s" id="back">Back</button><button class="btn g s" id="close">Close</button></div>
   <div class="cards" style="margin-top:14px"><div class="card"><small>Application</small><b style="font-size:1rem">${esc(a.status||'')}</b></div><div class="card"><small>Admission</small><b style="font-size:1rem">${esc(a.admission_decision||'pending')}</b></div><div class="card"><small>Courses</small><b>${(d.courses||[]).length}</b></div><div class="card"><small>Results</small><b>${(d.results||[]).length}</b></div></div>
   <div class="two"><div class="panel"><h3>Profile &amp; admission</h3><div class="kv"><div><span>Phone</span><b>${esc(a.phone||f.phone||'')}</b></div><div><span>Intake</span><b>${esc(a.intake||'')}</b></div><div><span>Total</span><b>₦${Number(a.total_ngn||0).toLocaleString()}</b></div><div><span>Payment ref</span><b>${esc(a.pay_reference||'')}</b></div><div><span>Admission note</span><b>${esc(a.admission_note||'')}</b></div></div></div><div class="panel"><h3>Documents</h3><div class="row">${Object.entries(docTitle).map(([k,v])=>`<button class="btn s" data-doc="${k}">${v}</button>`).join('')}</div>${(d.documents||[]).map(x=>`<p class="sub" style="margin:8px 0">${esc(x.title)} · ${esc(x.status)} ${x.issued_at?'· '+esc(fmtDate(x.issued_at)):''}</p>`).join('')||'<p class="sub">No issued documents yet.</p>'}</div></div>
   <div class="panel"><h3>Courses &amp; results</h3>${(d.courses||[]).map(c=>`<div style="padding:8px 0;border-bottom:1px solid #f3f4f6"><b>${esc(c.name)} (${esc(c.category)})</b><small> · ${esc(c.code)}${c.deferred?' · Deferred':''}</small></div>`).join('')||'<p class="sub">No courses.</p>'}<div style="margin-top:10px">${(d.results||[]).map(x=>`<div class="row" style="align-items:center;justify-content:space-between"><span class="pill ${x.published?'ok':'wait'}" style="margin:2px">${esc(x.code)}: ${x.total??'-'} ${esc(x.band||'')} · ${x.grading_model==='legacy_ca_exam_obj_prac'?'Legacy':x.grading_model==='needs_review'?'Review required':'40/30/30'}</span>${(['administrator','academic'].includes(me.role)&&(x.published||x.locked)?`<button class="btn s g" data-reopen-result="${x.result_id}">Reopen for correction</button>`:'')}</div>${x.grading_model==='legacy_ca_exam_obj_prac'?`<small>Historical CA ${x.ca??0}, Objective ${x.legacy_exam_obj??0}, Practical ${x.legacy_exam_prac??0}</small>`:''}`).join('')}</div></div>
   <div class="panel"><h3>Operational timeline</h3><ul class="act">${(d.timeline||[]).map(x=>`<li><b>${esc(x.to_state||'')}</b><br><small>${esc(fmtDate(x.created_at))}</small>${x.note?'<br>'+esc(x.note):''}</li>`).join('')||'<li>No lifecycle events recorded.</li>'}</ul></div>`);
   m.querySelector('#close').onclick=()=>m.remove();m.querySelector('#back').onclick=()=>{m.remove();openStudent360(queryFromParent(parent)||'')};m.querySelectorAll('[data-doc]').forEach(b=>b.onclick=()=>printDocument(d,b.dataset.doc));m.querySelectorAll('[data-reopen-result]').forEach(b=>b.onclick=async()=>{const reason=await askNote('Reopen result for correction','Explain the correction reason (at least 10 characters).','Reopen result');if(!reason)return;const rr=await sb.rpc('reopen_result_for_correction',{p_result:b.dataset.reopenResult,p_reason:reason});if(rr.error)return toast(rr.error.message,1);toast('Result reopened. The corrected result must be saved and published again.');m.remove();await student360Detail(id,parent);});
 }
 const queryFromParent=p=>p?.querySelector?.('#s360q')?.value?.trim()||'';
 V.documents=()=>{const rows=D.apps.filter(a=>a.admission_decision==='approved'&&!a.admin_archived_at).slice(0,250);
   const H=['Student','Student ID','Programme / intake','Current admission','Documents'];
   return `<h1>Student documents</h1><p class="sub">Admitted students appear below automatically. Select a student to inspect issued documents and eligibility; use the search to find other applicants.</p>
   <div class="panel"><div class="tools"><input id="documentSearch" aria-label="Search student records" placeholder="Search by name, student ID or email" autocomplete="off"><button class="btn" id="documentFind">Find student</button></div>
   <p class="sub">${rows.length} admitted student(s) listed${D.apps.length>=1000?' (first 1000 applications fetched; refine the search for older records)':''}.</p>
   ${tbl(H,rows.map(a=>trow(H,[`<b>${esc(name(a))}</b><br><small>${esc(a.profiles?.email||'')}</small>`,esc(a.student_id||'Pending'),esc(a.intakes?.label||''),'<span class="pill ok">Admitted</span>',`<button type="button" class="btn s g" data-doc-student="${a.id}">Open documents</button>`])))}</div>
   <div class="panel"><h3>Academic issuance authorization</h3><p class="sub">An academic officer reviews published results first. A different registrar must approve before a final transcript or statement may be issued. Administrators cannot approve academic awards by default.</p>
   <div class="grid"><label>Student / application<select id="docApprovalApplication" class="in"><option value="">Select student</option>${rows.map(a=>`<option value="${a.id}">${esc(name(a))} · ${esc(a.student_id||String(a.id).slice(0,8))}</option>`).join('')}</select></label><label>Document<select class="in" id="docApprovalType"><option value="result_statement">Statement of results (published results only)</option><option value="academic_transcript">Final academic transcript (all courses)</option></select></label></div>
   <label>Evidence and decision note<textarea id="docApprovalNote" class="in" maxlength="600" rows="2" placeholder="Record source records reviewed (minimum 10 characters)"></textarea></label>
   <div class="row"><button type="button" id="docCheckEligibility" class="btn g">Check eligibility</button><button type="button" id="docApproveIssuance" class="btn" ${['academic','registrar'].includes(me.role)?'':'disabled'}>${me.role==='academic'?'Record academic review':me.role==='registrar'?'Approve as registrar':'Requires academic / registrar account'}</button></div><p class="sub" id="docEligibilityFeedback" role="status">Certificates remain on hold pending a formally approved completion and award policy.</p></div>
   <div class="panel"><h3>Official document safeguards</h3><p class="sub">Print or download only issued PDF copies. Academic records require authorization, a verified grade scope and student portal enrolment. Every generated official copy is archived with an integrity fingerprint.</p></div>`};
 let ddStep='look';
 V.docTemplates=()=>`<h1>Document designer</h1><p class="sub">Design how official PDFs look, then set the wording and who signs them. Changes apply to newly issued documents only.</p>
  <div class="dd-steps" role="group" aria-label="Document designer steps"><button type="button" data-dd-step="look" aria-pressed="true"><b>1</b> Look &amp; branding<small>Design, colour, logo and contact details</small></button><button type="button" data-dd-step="words" aria-pressed="false"><b>2</b> Wording &amp; signatories<small>Text for each document and who signs it</small></button></div>
  <div class="panel" id="nativeIdentityPanel" data-dd-panel="look"><h3>Look &amp; branding</h3>
  <p class="sub">Choose a design and colour, check the live preview, then <b>Save draft</b> and <b>Publish</b>. The published style is used for every new PDF in all portals; archived originals never change.</p>
  <div id="docDesignGallery" aria-live="polite"></div>
  <h4 class="dd-sub">Institution details on the letterhead</h4><div class="grid"><label>Institution name<input class="in" id="nativeName" maxlength="130" required></label><label>Tagline<input class="in" id="nativeTagline" maxlength="150"></label></div>
  <label>Official postal address<textarea class="in" id="nativeAddress" rows="2" maxlength="300" placeholder="Enter the official address"></textarea></label>
  <div class="grid"><label>Telephone<input class="in" id="nativePhone" maxlength="80"></label><label>Contact email<input class="in" id="nativeEmail" type="email" maxlength="150"></label></div>
  <div class="grid"><label>Official website (HTTPS)<input class="in" id="nativeWebsite" type="url" maxlength="250" placeholder="https://"></label><label>Masthead alignment<select class="in" id="nativeAlign"><option value="left">Left aligned</option><option value="center">Centered</option></select></label><label class="dd-field-hidden" hidden>Document design<select class="in" id="nativeStationery"><option value="ah_consult_diagonal">AH Consult diagonal</option><option value="classic_frame">Classic frame</option><option value="modern_band">Modern band</option><option value="executive_sidebar">Executive sidebar</option><option value="minimal_corner">Minimal corner</option><option value="native">Clean (no decoration)</option></select></label></div>
  <div class="grid"><label class="dd-field-hidden" hidden>Accent colour<select class="in" id="nativeAccent"><option value="brand_orange">AH brand orange</option><option value="navy">Navy</option><option value="royal_blue">Royal blue</option><option value="emerald">Emerald</option><option value="burgundy">Burgundy</option><option value="charcoal">Charcoal</option></select></label><label>Watermark<select class="in" id="nativeWatermark"><option value="true">Show a faint logo watermark</option><option value="false">No watermark</option></select></label></div>
  <h4 class="dd-sub">Logo</h4><div class="row" style="margin-top:4px"><label>Compact logo (PNG/JPEG, max 1 MB)<input class="in" id="nativeLogoUpload" type="file" accept="image/png,image/jpeg"></label><button type="button" class="btn g" id="uploadNativeLogo">Save logo to draft</button><button type="button" class="btn r" id="removeNativeLogo">Delete selected logo</button></div>
  <div id="nativeLogoPreview" class="sub" role="status" aria-live="polite"></div>
  <div class="dd-actions"><div class="row"><button type="button" class="btn g" id="newNativeIdentity">New identity</button><button type="button" class="btn" id="saveNativeIdentity">Save draft</button><button type="button" class="btn" id="publishNativeIdentity">Publish as default</button><button type="button" class="btn r" id="deleteNativeIdentity">Delete style</button></div></div>
  <details class="dd-adv"><summary>Saved styles</summary><p class="sub">Keep several styles and publish one as the default. The AH Consult diagonal stationery is drawn as scalable PDF vectors, not an uploaded A4 image. Archived originals are never replaced; authorised certified copies are issued separately.</p>  <div class="grid"><label>Saved identities<select class="in" id="nativeProfilePicker" aria-label="Saved institutional identities"><option value="">Loading…</option></select></label>
  <label>Style name<input class="in" id="nativeProfileLabel" maxlength="100" placeholder="e.g. Official institutional style"></label></div>
  
  <p class="sub" id="nativeIdentityRevision" role="status" aria-live="polite">Loading profiles…</p>
</details>
  <p class="sub" id="nativeIdentityFeedback" role="status">Changing branding does not change the contents or integrity hashes of previously archived PDFs.</p>
  </div>
  <div class="panel" id="documentDesignerTemplates" data-dd-panel="words" hidden><h3>Wording &amp; signatories</h3><p class="sub">Pick a document, edit its wording and signatory, preview it, then publish. Each document keeps a private draft and its revision history.</p>
  <div id="docTemplateTabs" class="doc-template-tabs" role="tablist" aria-label="Document template types">${DOC_TEMPLATE_TYPES.map(([key,label])=>`<button type="button" role="tab" class="doc-template-tab" id="doc-tab-${key}" data-template-tab="${key}" aria-controls="docTemplateEditor" aria-selected="${designerSelectedKind===key?'true':'false'}" tabindex="${designerSelectedKind===key?'0':'-1'}">${label}</button>`).join('')}</div>
  <p class="doc-template-swipe-hint">Swipe the tabs sideways to see all document types.</p>
  <input type="hidden" id="docKind" value="${designerSelectedKind}">
  <div id="docTemplateEditor" role="tabpanel" aria-labelledby="doc-tab-${designerSelectedKind}" tabindex="0"><div class="doc-template-heading"><h3 id="docTemplateHeading">${esc(DOC_TEMPLATE_TYPES.find(([key])=>key===designerSelectedKind)?.[1]||'Document template')}</h3><span class="pill info" id="docTemplateCurrentLabel">Loading…</span></div>
  <p id="templateStatus" class="sub" role="status" aria-live="polite">Loading published revision…</p><div class="grid"><label>Authorized person<input class="in" id="docSign" maxlength="150"></label><label>Position / title<input class="in" id="docTitle" maxlength="150"></label></div><label>Body text<textarea id="docBody" rows="7" maxlength="6000" placeholder="Write the wording or insert an approved data field."></textarea></label><div class="row"><select id="docField" class="in" aria-label="Insert data field"><option value="student_name">Student name</option><option value="student_id">Student ID</option><option value="intake">Training intake</option><option value="programme">Programme / courses</option><option value="payment_reference">Payment reference</option><option value="payment_amount">Verified amount</option><option value="issue_date">Issue date</option><option value="document_reference">Document reference</option></select><button type="button" class="btn g" id="insertDocField">Insert field in body</button></div><label>Footer / contact<textarea id="docFooter" rows="2" maxlength="500"></textarea></label><div class="row"><button class="btn" id="saveDocTemplate">Save draft</button><button class="btn g" id="previewDocTemplate">Preview actual PDF</button><button class="btn g" id="publishDocTemplate">Publish approved revision</button><button type="button" class="btn r" id="deleteDocDraft" disabled>Delete saved draft</button></div><h4>Saved template revisions</h4><p class="sub">Only the current published revision is used for new PDFs. Delete removes a superseded revision from the designer, but retains its audit snapshot and any already issued documents. To replace the current revision, save and publish a new draft first.</p><div id="docVersionHistory" role="region" aria-label="Published template versions"><p class="sub">Loading revision history…</p></div>
  <details class="dd-adv"><summary>Advanced: receipt queue and technical notes</summary>  <div class="row" style="margin-top:14px;align-items:center"><button type="button" class="btn g" id="retryOfficialReceipts">Process pending verified receipts</button><span id="receiptWorkerFeedback" class="sub" role="status">Secure queue recovery for previously verified transactions.</span></div>
  <p class="sub">PDF preview uses the same renderer as official issuance, with sample data and a visible NOT ISSUED stamp. The preview is never archived or issued.</p><p class="sub">PDF distribution is private and archived with SHA-256 fingerprints. A trusted digital signing service is still required for independently verifiable tamper-evident signatures.</p></details></div></div>`;
 V.intelligence=()=>`<h1>Reports &amp; analytics</h1><p class="sub">Management KPIs, admissions conversion, academic publication and operational health — refreshed from Supabase.</p><div id="aiKpi" class="cards"><div class="card"><small>Loading</small><b>…</b></div></div><div class="two"><div class="panel"><h3>Application status</h3><div id="aiStatus"><p class="sub">Loading analytics…</p></div></div><div class="panel"><h3>Course demand</h3><div id="aiCourses"><p class="sub">Loading analytics…</p></div></div></div><div class="panel"><h3>Student 360°</h3><p class="sub">Open a complete operational student profile without navigating through multiple modules.</p><button class="btn" id="open360">Open Student 360°</button></div>`;
 V.release=()=>`<h1>Release checks</h1><p class="sub">Administrator and Academic Coordinator checks for schema integrity, RLS coverage, security-definer search paths, academic score privacy, result constraints, course catalog alignment and processing queues. Run this on staging before production; it does not replace user-journey testing.</p><div class="row" style="margin:0 0 12px"><button class="btn" id="runReleaseChecks">Run checks</button><button class="btn g" id="loadLegacyArchive">Review legacy score archive</button><span id="releaseRunMeta" class="sub" style="margin:0;align-self:center"></span></div><div id="releaseSummary" class="cards" role="status" aria-live="polite"><div class="card"><small>Status</small><b>Not run</b></div></div><div id="releaseChecks" class="panel" aria-live="polite"><p class="sub">Run the release checks to inspect your staging database.</p></div><div id="legacyArchivePanel" class="panel" hidden><h3>Archived legacy results</h3><p class="sub">Read-only historical components retained before grading model reconciliation.</p><div id="legacyArchiveRows"></div></div>`;
 V.audit=()=>`<h1>Activity log</h1><div id="auditBox" class="panel al-panel"><p class="sub">Loading activity…</p></div>`;
 V.health=()=>`<h1>System Health</h1><p class="sub">Operational heartbeat for the database, notification pipeline, outbound communications, documents, audit trail and Google Sheets mirror.</p><div id="healthKpi" class="cards"><div class="card"><small>Loading</small><b>…</b></div></div><div class="panel"><h3>What this means</h3><p class="sub" style="margin:0">Green/zero queues indicate a healthy operating state. Failed communication or Sheet jobs should be investigated before manual reconciliation. Provider credentials are never displayed here.</p></div>`;
 V.recruitmentDeletion=()=>`<h1>Careers data deletion requests</h1><p class="sub">Only a super administrator can approve permanent deletion. Review each request carefully; approved deletion removes the application and its uploaded documents.</p><div id="recruitmentDeletionQueue" class="panel" aria-live="polite"><p class="sub">Loading requests…</p></div>`;
 V.sync=()=>`<h1>Google Sheet copy</h1><p class="sub">Supabase remains the source of truth. This screen monitors the mirror queue; it does not silently overwrite database data.</p><div id="syncKpi" class="cards"><div class="card"><small>Loading</small><b>…</b></div></div><div class="panel"><h3>Reconciliation</h3><p id="syncDetail" class="sub">Loading…</p><div class="row"><button class="btn" id="syncRetry">Process pending jobs</button><button class="btn g" id="syncResync">Queue a full mirror refresh</button><button class="btn g" id="syncDiagnose">Check connection</button></div></div>`;

 function wireNew(M){
  if(view==='bulkImport')window.AHCTBulkRegistration?.mount({root:M,api,toast,load,render});
  if(view==='recruitmentDeletion'&&isAdmin){
   const box=M.querySelector('#recruitmentDeletionQueue');
   const draw=async()=>{box.innerHTML='<p class="sub">Loading requests…</p>';try{
    const result=await sb.from('recruitment_deletion_requests').select('id,application_id,application_ref,requested_by_name,reason,status,requested_at').in('status',['pending','approved']).order('requested_at',{ascending:true});if(result.error)throw result.error;
    const requests=result.data||[],ids=[...new Set(requests.map(r=>r.application_id).filter(Boolean))];
    let apps=[];if(ids.length){const r=await sb.from('recruitment_applications').select('id,full_name,vacancy_id').in('id',ids);if(r.error)throw r.error;apps=r.data||[];}
    const vacancyIds=[...new Set(apps.map(a=>a.vacancy_id).filter(Boolean))];let vacancies=[];if(vacancyIds.length){const r=await sb.from('recruitment_vacancies').select('id,title').in('id',vacancyIds);if(r.error)throw r.error;vacancies=r.data||[];}
    if(!box.isConnected)return;
    box.innerHTML=requests.map(r=>{const app=apps.find(a=>a.id===r.application_id),vacancy=vacancies.find(v=>v.id===app?.vacancy_id),pending=r.status==='pending';return `<div class="item"><b>${esc(app?.full_name||'Application unavailable')}</b> · ${esc(vacancy?.title||'Career application')}<p>Requested by ${esc(r.requested_by_name||'Staff')} · ${esc(fmtDate(r.requested_at))}</p><p><strong>Reason:</strong> ${esc(r.reason)}</p><p class="notice ${pending?'w':'i'}">${pending?'Awaiting super administrator decision.':'Approved; deletion or document cleanup needs to be retried.'}</p><div class="row"><button type="button" class="btn s r" data-confirm-recruitment-deletion="${esc(r.id)}">${pending?'Approve permanent deletion':'Retry permanent deletion'}</button>${pending?`<button type="button" class="btn s g" data-reject-recruitment-deletion="${esc(r.id)}">Reject request</button>`:''}</div></div>`}).join('')||'<p class="sub">No career application deletion requests are awaiting action.</p>';
    box.querySelectorAll('[data-confirm-recruitment-deletion]').forEach(b=>b.onclick=async()=>{if(!confirm('Permanently delete this career application and its uploaded documents? This cannot be undone.'))return;b.disabled=true;try{const result=await sb.functions.invoke('recruitment-delete',{body:{request_id:b.dataset.confirmRecruitmentDeletion}});if(result.error){let detail;try{detail=await result.error.context?.json()}catch(_){}throw new Error(detail?.error||'Deletion could not be confirmed. Check the request before retrying.')}if(result.data?.status!=='completed')throw new Error(result.data?.error||'Deletion has not completed. Check the request before retrying.');toast('Application and documents permanently deleted.')}catch(e){toast(e.message||'Deletion could not be confirmed.',1)}finally{await draw()}});
    box.querySelectorAll('[data-reject-recruitment-deletion]').forEach(b=>b.onclick=async()=>{const reason=await askNote('Reject deletion request','Explain why the application should be retained (10–500 characters).','Reject request');if(reason===null)return;if(reason.length<10||reason.length>500)return toast('Enter a reason between 10 and 500 characters.',1);b.disabled=true;try{const r=await sb.rpc('recruitment_reject_deletion',{p_request:b.dataset.rejectRecruitmentDeletion,p_reason:reason});if(r.error)throw r.error;toast('Request rejected; application retained.')}catch(e){toast(e.message||'Could not reject the request.',1)}finally{await draw()}});
   }catch(e){if(box.isConnected)box.innerHTML=`<div class="warnbox">${esc(e.message||'Requests could not be loaded. Please try again.')}</div>`;}};draw();
  }
  if(view==='release'&&(isAdmin||me.role==='academic')){
   const box=$('#releaseChecks'),summary=$('#releaseSummary'),meta=$('#releaseRunMeta'),button=$('#runReleaseChecks');
   const run=async()=>{button.disabled=true;button.textContent='Checking…';box.setAttribute('aria-busy','true');box.innerHTML='<p class="sub">Running database and security checks…</p>';try{const [r,audit]=await Promise.all([sb.rpc('release_readiness_snapshot'),sb.rpc('system_audit_snapshot')]);if(r.error)throw r.error;if(audit.error)throw audit.error;const x=r.data||{},y=audit.data||{},checks=[...(x.checks||[]),...(y.checks||[])],metrics={...Object.fromEntries(Object.entries(x.metrics||{}).map(([k,v])=>['operations_'+k,v])),...Object.fromEntries(Object.entries(y.metrics||{}).map(([k,v])=>['audit_'+k,v]))};const statuses=[x.overall_status,y.overall_status],status=statuses.includes('fail')?'fail':statuses.includes('warning')?'warning':'ready',badge=status==='ready'?'ok':status==='warning'?'wait':'bad';summary.innerHTML=`<div class="card ${status==='ready'?'o':''}"><small>Overall status</small><b><span class="pill ${badge}">${esc(status.toUpperCase())}</span></b></div>`+Object.entries(metrics).map(([k,v])=>`<div class="card"><small>${esc(k.replace(/_/g,' '))}</small><b>${esc(String(v??'-'))}</b></div>`).join('');box.innerHTML=checks.map(c=>`<div style="display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-bottom:1px solid #f3f4f6"><span class="pill ${c.status==='pass'?'ok':c.status==='warning'?'wait':'bad'}">${esc(c.status)}</span><div><b>${esc(c.label)}</b><p class="sub" style="margin:3px 0 0">${esc(c.detail||'')}</p></div></div>`).join('')||'<p class="sub">No check details were returned.</p>';meta.textContent='Last checked '+new Date(y.generated_at||x.generated_at||Date.now()).toLocaleString();}catch(e){box.innerHTML=`<div class="warnbox">${esc(e.message||'Release checks failed. Apply the corrected migrations through 022 and try again.')}</div>`;summary.innerHTML='<div class="card"><small>Overall status</small><b>Unavailable</b></div>';}finally{box.setAttribute('aria-busy','false');button.disabled=false;button.textContent='Run checks';}};
   button.onclick=run;run();
   const archiveBtn=$('#loadLegacyArchive'),archivePanel=$('#legacyArchivePanel'),archiveRows=$('#legacyArchiveRows');
   archiveBtn?.addEventListener('click',async()=>{archiveBtn.disabled=true;archiveRows.innerHTML='<p class="sub">Loading archived records…</p>';archivePanel.hidden=false;try{const a=await sb.rpc('admin_legacy_result_archive',{p_limit:200});if(a.error)throw a.error;const rows=a.data||[];archiveRows.innerHTML=rows.map(x=>`<div style="padding:10px 0;border-bottom:1px solid #f3f4f6"><b>${esc(x.student_name||'Unknown student')} · ${esc(x.student_id||'No Student ID')} · ${esc(x.course_code)}</b><p class="sub" style="margin:3px 0">Historical snapshot: CA ${x.legacy_ca} + Objective ${x.legacy_exam_obj} + Practical ${x.legacy_exam_prac} = ${x.reconstructed_total} (${esc(x.reconstructed_band)}). Verify against the original grade book before relying on this total.</p><small>${x.was_published?'Previously published':'Not published'} · ${x.was_locked?'Previously locked':'Not locked'} · Confidence: ${esc(x.source_confidence||'requires_source_verification')} · Archived ${esc(new Date(x.archived_at).toLocaleString())}</small></div>`).join('')||'<p class="sub">No archived legacy components found.</p>';}catch(err){archiveRows.innerHTML=`<div class="warnbox">${esc(err.message||'Unable to load the legacy result archive. Apply corrected migrations 021 and 022 first.')}</div>`;}finally{archiveBtn.disabled=false;}});
  }
  if(view==='health'&&lvl('governance_health')!=='none'){const k=$('#healthKpi');swr('health',()=>sb.rpc('system_health_snapshot'),r=>{if(r.error)throw r.error;const x=r.data||{};k.innerHTML=[['Database',x.database],['Applications',x.applications],['Notifications 24h',x.notifications_24h],['Communications queued',x.communications_queued],['Communications failed',x.communications_failed],['Sheet pending',x.sheet_pending],['Sheet failed',x.sheet_failed],['Documents issued (30d)',x.documents_issued],['Audit events 24h',x.audit_24h]].map(q=>`<div class="card"><small>${q[0]}</small><b>${q[1]}</b></div>`).join('');},e=>k.innerHTML=`<div class="warnbox">${esc(e.message||'Unable to load system health.')}</div>`);}
  if(view==='intelligence'){
   const k=$('#aiKpi'),st=$('#aiStatus'),co=$('#aiCourses');
   swr('intelligence',()=>Promise.all([sb.rpc('management_analytics'),sb.rpc('management_analytics_breakdown')]),([a,b])=>{if(a.error)throw a.error;if(b.error)throw b.error;const x=a.data||{},z=b.data||{};k.innerHTML=[['Applications',x.applications_total],['Approved',x.approved],['Payment value','₦'+Number(x.payment_value_ngn||0).toLocaleString()],['Students',x.approved_students],['Published results',x.published_results],['Sheet pending',x.sheet_pending]].map(q=>`<div class=\"card\"><small>${q[0]}</small><b>${q[1]}</b></div>`).join('');const ss=z.by_status||[];st.innerHTML=ss.map(q=>`<div class=\"bar\"><span>${esc(q.status)}</span><i><s style=\"width:${Math.min(100,(q.total/Math.max(1,x.applications_total))*100)}%\"></s></i><b>${q.total}</b></div>`).join('')||'<p class=\"sub\">No data yet.</p>';const cc=z.by_course||[];co.innerHTML=cc.slice(0,10).map(q=>`<div class=\"bar\"><span>${esc(q.code)}</span><i><s style=\"width:${Math.min(100,(q.total/Math.max(1,cc[0]?.total||1))*100)}%\"></s></i><b>${q.total}</b></div>`).join('')||'<p class=\"sub\">No course data yet.</p>';},e=>toast(e.message||'Analytics failed',1));
   $('#open360')?.addEventListener('click',()=>openStudent360(''));
  }
  if(view==='audit'&&lvl('governance_audit')!=='none'&&window.AHActivityLog)window.AHActivityLog.mount($('#auditBox'),sb);
  if(view==='sync'&&isAdmin){const k=$('#syncKpi'),d=$('#syncDetail');$('#syncDiagnose').onclick=async()=>{const b=$('#syncDiagnose');b.disabled=true;try{const r=await api('admin-sync',{action:'diagnose'});const lines=(r.steps||[]).map(x=>(x.ok?'PASS: ':'FAIL: ')+x.step+(x.detail?' — '+x.detail:''));const m=modal('<h3>Google Sheets connection check</h3><p class="sub">Backend diagnosis (no credentials are displayed)</p><pre style="white-space:pre-wrap;word-break:break-word">'+esc(lines.join('\n')||'No diagnostic steps returned')+'</pre><button class="btn g" id="closeCheck">Close</button>');m.querySelector('#closeCheck').onclick=()=>m.remove()}catch(e){toast(e.message||'Worker check failed; review function logs.',1)}finally{b.disabled=false}};swr('sync',()=>sb.rpc('sheet_reconciliation'),r=>{if(r.error)throw r.error;const x=r.data||{};k.innerHTML=[['Database applications',x.database_applications],['Pending app jobs',x.queued_application_jobs],['Pending staff jobs',x.queued_staff_jobs],['Failed jobs',x.failed_jobs],['Completed jobs',x.completed_jobs]].map(q=>`<div class=\"card\"><small>${q[0]}</small><b>${q[1]}</b></div>`).join('');d.textContent='Last completed: '+(x.last_completed_at?fmtDate(x.last_completed_at):'Never')+' · Last error: '+(x.last_error_at?fmtDate(x.last_error_at):'None');},e=>d.textContent=e.message||'Unable to load reconciliation status.');$('#syncRetry')?.addEventListener('click',async()=>{const b=$('#syncRetry');b.disabled=true;try{const r=await api('admin-sync',{});toast(r.message||'Synchronization requested.');setTimeout(()=>{load().then(()=>render(true)).catch(e=>toast(e.message,1))},3200)}catch(e){toast(e.message||'Unable to start the worker. See sync logs.',1)}finally{b.disabled=false}});$('#syncResync')?.addEventListener('click',async()=>{if(!confirm('Queue all known staff and application records for a full mirror refresh?'))return;const r=await sb.rpc('admin_resync_sheet');if(r.error)return toast(r.error.message,1);toast(r.data+' records queued. Use Process pending jobs to run them.');render(true)});}
  M.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>go(b.dataset.go));
  if(view==='payset'&&isAdmin){const A=$('#addP');if(A)A.onclick=()=>editProvider(null);
   M.querySelectorAll('[data-pa]').forEach(b=>b.onclick=async()=>{const id=b.closest('[data-p]').dataset.p,p=D.prov.find(x=>x.id===id),k=b.dataset.pa;
    try{if(k==='edit')return editProvider(p);
     if(k==='test'){b.disabled=true;b.textContent='Testing...';const r=await api('admin-settings',{action:'provider_test',id});b.disabled=false;b.textContent='Test';const m=modal(`<h3>${r.ok?'&#10003; Connection works':'&#10007; Connection problem'}</h3><p>${esc(r.message)}</p>${r.detail?`<p class="sub">What the provider answered:</p><pre class="code" style="white-space:pre-wrap;display:block;max-height:220px;overflow:auto">${esc(r.detail)}</pre>`:''}<div class="row"><button class="btn g" id="x">Close</button></div>`);m.querySelector('#x').onclick=()=>m.remove();return}
     if(k==='default'){if(p.mode==='live'&&!confirm('Make this LIVE method active? New applicants will pay real money.'))return;await api('admin-settings',{action:'provider_default',id})}
     if(k==='toggle')await api('admin-settings',{action:'provider_toggle',id,enabled:!p.enabled});
     if(k==='del'){if(!confirm('Delete this payment method?'))return;await api('admin-settings',{action:'provider_delete',id})}
     toast('Saved.');await load();render(true)}catch(err){b.disabled=false;toast(err.message,1)}})}
  if(view==='deferments'){M.querySelectorAll('[data-def]').forEach(b=>b.onclick=async()=>{let note=null;if(b.dataset.def==='rejected'){note=await askNote('Reject deferment','Explain why this deferment cannot be approved.','Reject');if(!note)return}const r=await sb.rpc('admin_review_deferment',{p_id:b.dataset.id,p_decision:b.dataset.def,p_note:note});if(r.error)return toast(r.error.message,1);toast(b.dataset.def==='approved'?'Deferment approved.':'Deferment rejected.');await load();render(true)});}
  if(view==='payments'){
    const root=$('#adminReceiptRegister');
    const drawReceipts=async()=>{
      if(!root)return;root.textContent='Loading verified receipt records…';
      const r=await sb.rpc('admin_verified_receipt_register',{p_limit:150});
      if(r.error){root.textContent='Receipt register unavailable: '+r.error.message;return;}
      root.replaceChildren();const rows=r.data||[];
      if(!rows.length){root.textContent='No verified receipt records found. Verify payments or process the pending receipt queue.';return;}
      for(const doc of rows){
        const line=document.createElement('div');line.className='item';line.style.margin='8px 0';
        const title=document.createElement('strong');title.textContent=(doc.applicant||'Applicant')+' · '+(doc.student_id||'Application '+String(doc.application_id||'').slice(0,8));
        const details=document.createElement('p');details.className='sub';details.textContent=(doc.payment_reference||'No reference')+' · '+naira(doc.amount_ngn||0)+' · '+(doc.archived?'Archived PDF':'Verified · preparing PDF');
        const buttons=document.createElement('div');buttons.className='row';
        const record={id:doc.id,document_type:'payment_receipt',document_key:doc.document_key,status:doc.status};
        for(const mode of ['preview','download','print']){
          const b=document.createElement('button');b.type='button';b.className='btn s g';b.textContent=mode==='preview'?'Preview':mode==='print'?'Print':'Download';
          b.onclick=async()=>{try{await AHOfficialDocuments.action(sb,C,record,mode,b);await drawReceipts();}catch(err){toast(err.message||'Could not retrieve receipt.',1)}};
          buttons.append(b);
        }
        const reissue=document.createElement('button');reissue.type='button';reissue.className='btn s';reissue.textContent='Reissue certified copy';
        reissue.onclick=async()=>{const reason=await askNote('Reissue payment receipt','Provide a reason for releasing another copy of the original PDF','Reissue');if(reason===null)return;if(reason.length<8)return toast('Use at least 8 characters for the audit reason.',1);reissue.disabled=true;
          try{if(!doc.archived)await api('document-issue',{document_id:doc.id});
            const rr=await sb.rpc('admin_record_receipt_redelivery',{p_document:doc.id,p_reason:reason});if(rr.error)throw rr.error;
            toast('Certified-copy reissue recorded. Downloading the same archived receipt.');await AHOfficialDocuments.action(sb,C,record,'download',reissue);await drawReceipts();
          }catch(err){toast(err.message||'Reissue failed',1)}finally{reissue.disabled=false}};
        buttons.append(reissue);line.append(title,details,buttons);root.append(line);
      }
    };
    $('#refreshAdminReceipts')?.addEventListener('click',drawReceipts);drawReceipts();
  }
  if(view==='payments'||view==='enrolment'){
   M.querySelectorAll('[data-add-fin]').forEach(b=>b.onclick=async()=>{const d=b.dataset.addFin;let note=null;
    if(d!=='confirmed'){note=await askNote(d==='query'?'Send a payment query':'Decline this payment claim',d==='query'?'Explain what the student should check or fix.':'Give the reason for declining this payment claim.','Continue');if(!note)return}
    b.disabled=true;const r=await sb.rpc('admin_confirm_addition_payment',{p_id:b.dataset.id,p_decision:d,p_note:note});if(r.error){b.disabled=false;return toast(r.error.message,1)}toast(d==='confirmed'?'Payment confirmed and sent for academic approval.':d==='query'?'Payment query sent.':'Payment claim declined.');await load();render(true)});
   M.querySelectorAll('[data-add-approval]').forEach(b=>b.onclick=async()=>{const d=b.dataset.addApproval;let note=null;
    if(d==='rejected'){note=await askNote('Decline course activation','Give the academic or registrar reason for declining this course.','Decline course');if(!note)return}
    b.disabled=true;const r=await sb.rpc('admin_review_addition',{p_id:b.dataset.id,p_decision:d,p_note:note});if(r.error){b.disabled=false;return toast(r.error.message,1)}toast(d==='approved'?'Course activated. The revised admission record is now available to the student.':'Course activation declined.');await load();render(true)});
  }
  if(view==='perms'){M.querySelector('#roleCreate')?.addEventListener('click',()=>roleDialog(null));M.querySelector('#editAdminProfile')?.addEventListener('click',()=>editAdministratorProfile());M.querySelectorAll('[data-edit-role]').forEach(b=>b.onclick=()=>roleDialog(D.roles.find(r=>r.code===b.dataset.editRole)));M.querySelectorAll('[data-delete-role]').forEach(b=>b.onclick=async()=>{if(!confirm('Delete this custom role? Staff must be reassigned first.'))return;b.disabled=true;const r=await sb.rpc('admin_delete_role',{p_code:b.dataset.deleteRole});if(r.error){b.disabled=false;return toast(r.error.message,1)}toast('Role deleted.');await load();render(true)});}
  if(view==='team'){const n=$('#newCode');if(n)n.onclick=newCodeDialog;const tf=$('#twoFactorRoot');if(tf&&window.AHStaffTwoFactor)window.AHStaffTwoFactor.mount({root:tf,sb,api,toast,esc,me});
   M.querySelectorAll('[data-ac]').forEach(b=>b.onclick=async()=>{try{if(b.dataset.ac==='toggle')await api('admin-settings',{action:'code_toggle',id:b.dataset.id,active:b.dataset.on!=='true'});else{if(!confirm('Delete this code? People who have not registered yet will no longer be able to use it.'))return;await api('admin-settings',{action:'code_delete',id:b.dataset.id})}await load();render(true)}catch(err){toast(err.message,1)}})}
  if(isAdmin&&view==='docTemplates'){const showStep=k=>{ddStep=k;M.querySelectorAll('[data-dd-step]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.ddStep===k)));M.querySelectorAll('[data-dd-panel]').forEach(p=>p.hidden=p.dataset.ddPanel!==k);if(k==='look'&&window.AHDocumentDesigns)window.AHDocumentDesigns.refresh()};M.querySelectorAll('[data-dd-step]').forEach(b=>b.onclick=()=>showStep(b.dataset.ddStep));if(ddStep!=='look')showStep(ddStep);}
  if(view==='docTemplates'&&isAdmin){const k=$('#docKind'),fields={body_text:$('#docBody'),signatory_name:$('#docSign'),signatory_title:$('#docTitle'),footer_text:$('#docFooter')};
    let loadSequence=0,editGeneration=0,dirty=false,busy=false,hasSavedDraft=false;
    const tabs=[...document.querySelectorAll('[data-template-tab]')];
    const markDirty=()=>{dirty=true;editGeneration++;const status=$('#templateStatus');if(status)status.textContent='Unsaved edits · Save draft before switching document tabs or publishing.';};
    Object.values(fields).forEach(el=>el.addEventListener('input',markDirty));
    const selectTab=key=>{
      if(key===k.value||!DOC_TEMPLATE_TYPES.some(([id])=>id===key))return;
      if(busy)return toast('Complete the current template action before changing tabs.',1);
      if(dirty&&!confirm('Discard unsaved text changes and switch document templates?'))return;
      k.value=key;designerSelectedKind=key;dirty=false;hasSavedDraft=false;editGeneration++;
      tabs.forEach(t=>{const selected=t.dataset.templateTab===key;t.setAttribute('aria-selected',String(selected));t.tabIndex=selected?0:-1;});
      $('#docTemplateEditor').setAttribute('aria-labelledby','doc-tab-'+key);
      $('#docTemplateHeading').textContent=DOC_TEMPLATE_TYPES.find(([id])=>id===key)[1];
      $('#docTemplateCurrentLabel').textContent='Loading…';$('#deleteDocDraft').disabled=true;
      $('#templateStatus').textContent='Loading published template…';$('#docVersionHistory').textContent='Loading revision history…';
      Object.values(fields).forEach(el=>el.value='');
      void get();
    };
    tabs.forEach(tab=>{
      tab.addEventListener('click',()=>selectTab(tab.dataset.templateTab));
      tab.addEventListener('keydown',event=>{
        const offset=event.key==='ArrowRight'?1:event.key==='ArrowLeft'?-1:0;
        if(!offset&&event.key!=='Home'&&event.key!=='End')return;
        event.preventDefault();const index=tabs.indexOf(tab),next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+offset+tabs.length)%tabs.length;
        const target=tabs[next];selectTab(target.dataset.templateTab);
        if(target.getAttribute('aria-selected')==='true')target.focus();
      });
    });
    const get=async()=>{
      const selectedKey=k.value,sequence=++loadSequence,generation=editGeneration;
      try{
        const r=await sb.rpc('admin_read_document_draft',{p_key:selectedKey});
        if(!document.contains(k)||selectedKey!==k.value||sequence!==loadSequence||generation!==editGeneration)return;
        if(r.error)throw r.error;
        Object.entries(fields).forEach(([field,el])=>el.value=r.data?.[field]||'');
        dirty=false;hasSavedDraft=Boolean(r.data?.has_draft);
        const currentVersion=Number(r.data?.published_version)||0;
        $('#templateStatus').textContent=`Published v${currentVersion||'?'} · ${hasSavedDraft?'Saved unpublished draft':'No saved draft'}`;
        $('#docTemplateCurrentLabel').textContent=`Current version ${currentVersion||'—'}`;
        $('#deleteDocDraft').disabled=!hasSavedDraft;
        const h=await sb.rpc('admin_list_document_template_versions',{p_key:selectedKey});
        if(!document.contains(k)||selectedKey!==k.value||sequence!==loadSequence)return;
        const history=$('#docVersionHistory');
        if(h.error){history.textContent='Revision history unavailable: '+h.error.message;return;}
        history.replaceChildren();
        for(const rev of h.data||[]){
          const isCurrent=Number(rev.version)===currentVersion;
          const row=document.createElement('div');row.className='doc-template-revision';
          const info=document.createElement('span');info.className='doc-revision-info';
          info.textContent=`Revision ${rev.version} · ${rev.date?new Date(rev.date).toLocaleString('en-GB'):'Date unavailable'}${isCurrent?' · CURRENT (protected)':''}${rev.restorable?'':' · Legacy snapshot incomplete'}`;
          row.append(info);
          if(rev.restorable){const restore=document.createElement('button');restore.type='button';restore.className='btn g s';restore.textContent='Copy to draft';restore.onclick=async()=>{
            if(busy)return;if(dirty&&!confirm('Discard unsaved changes?'))return;
            if(!confirm(`Copy ${selectedKey.replaceAll('_',' ')} revision ${rev.version} into the draft? It will not become live until published.`))return;
            busy=true;restore.disabled=true;
            try{const x=await sb.rpc('admin_restore_document_version_as_draft',{p_key:selectedKey,p_version:rev.version});if(x.error)throw x.error;toast('Revision copied into an unpublished draft.');await get();}
            catch(err){toast(err.message||'Could not restore revision',1)}finally{busy=false;restore.disabled=false;}
          };row.append(restore);}
          if(!isCurrent){const remove=document.createElement('button');remove.type='button';remove.className='btn r s';remove.textContent='Delete revision';remove.setAttribute('aria-label',`Delete superseded revision ${rev.version} of ${selectedKey.replaceAll('_',' ')}`);
            remove.onclick=async()=>{
              if(busy)return;
              const reason=await askNote(`Delete revision ${rev.version}?`,'Reason for removal (at least 10 characters). Issued PDFs and the audit record are preserved.','Delete revision');
              if(reason===null)return;
              if(reason.length<10)return toast('Please provide a reason of at least 10 characters.',1);
              if(!confirm(`Remove revision ${rev.version} from ${selectedKey.replaceAll('_',' ')} history? The published revision and previously issued PDFs are unaffected.`))return;
              busy=true;remove.disabled=true;
              try{const x=await sb.rpc('admin_retire_document_template_revision',{p_key:selectedKey,p_version:rev.version,p_reason:reason});if(x.error)throw x.error;toast('Old revision removed from active designer history.');await get();}
              catch(err){toast(err.message||'Could not delete revision',1)}finally{busy=false;remove.disabled=false;}
            };row.append(remove);
          }else{const active=document.createElement('span');active.className='pill ok';active.textContent='Active · cannot delete';row.append(active);}
          history.append(row);
        }
        if(!h.data?.length)history.textContent='No saved template revisions for this document.';
      }catch(err){if(document.contains(k)&&selectedKey===k.value&&sequence===loadSequence){$('#templateStatus').textContent='Unable to load template: '+(err.message||'Unknown error');toast(err.message||'Could not load document template',1);}}
    };
    void get();
    $('#insertDocField').onclick=()=>{const textarea=fields.body_text,field='{{'+$('#docField').value+'}}',start=textarea.selectionStart??textarea.value.length,end=textarea.selectionEnd??start;textarea.setRangeText(field,start,end,'end');markDirty();textarea.focus();};
    $('#deleteDocDraft').onclick=async e=>{
      if(busy||!hasSavedDraft)return;
      if(!confirm('Delete the saved unpublished draft for this document? The current approved template will be reloaded and all issued PDFs remain unchanged.'))return;
      const key=k.value;busy=true;e.currentTarget.disabled=true;
      try{const rr=await sb.rpc('admin_delete_document_template_draft',{p_key:key});if(rr.error)throw rr.error;dirty=false;editGeneration++;toast('Unpublished template draft deleted.');await get();}
      catch(err){toast(err.message||'Could not delete draft',1)}finally{busy=false;const deleteButton=$('#deleteDocDraft');if(deleteButton)deleteButton.disabled=!hasSavedDraft;}
    };
    $('#retryOfficialReceipts').onclick=async e=>{
      const button=e.currentTarget,feedback=$('#receiptWorkerFeedback');button.disabled=true;button.textContent='Issuing receipts…';
      try{const result=await api('document-issue',{limit:20});feedback.textContent=`Archived ${result.issued||0} official receipt(s); ${result.failed||0} pending attempt(s) need attention.`;if(result.failed)toast('Some receipts require investigation. Check Edge Function logs and institutional identity settings.',1);else toast('Pending verified receipts processed.');}
      catch(err){feedback.textContent=err.message||'Receipt issuance unavailable';toast(feedback.textContent,1)}
      finally{button.disabled=false;button.textContent='Process pending verified receipts';}
    };
    $('#saveDocTemplate').onclick=async e=>{
      if(busy)return;const key=k.value,b=e.currentTarget;busy=true;b.disabled=true;
      try{const rr=await sb.rpc('admin_save_document_template_draft',{p_key:key,p_body:fields.body_text.value,p_signatory:fields.signatory_name.value,p_title:fields.signatory_title.value,p_footer:fields.footer_text.value});if(rr.error)throw rr.error;dirty=false;editGeneration++;toast('Unpublished draft saved.');await get();}
      catch(err){toast(err.message||'Could not save draft',1)}finally{busy=false;b.disabled=false;}
    };
    $('#publishDocTemplate').onclick=async e=>{
      if(busy)return;if(dirty)return toast('Save the latest changes as a draft before publishing.',1);
      if(!hasSavedDraft)return toast('Save a draft before publishing.',1);
      if(!confirm("Publish this document type's approved template to all future official PDFs? Previously archived PDFs will not change."))return;
      const key=k.value,b=e.currentTarget;busy=true;b.disabled=true;
      try{const x=await sb.rpc('admin_publish_document_template_draft',{p_key:key});if(x.error)throw x.error;toast('Approved revision '+x.data+' published for all new documents.');await get();}
      catch(err){toast(err.message||'Could not publish template',1)}finally{busy=false;b.disabled=false;}
    };
    $('#previewDocTemplate').onclick=async e=>{
      e.target.disabled=true;try{
        const {data:{session}}=await sb.auth.getSession();if(!session)throw Error('Sign in required');
        const r=await fetch(fnUrl('student-document'),{method:'POST',headers:{'Content-Type':'application/json',apikey:C.SUPABASE_ANON_KEY,Authorization:'Bearer '+session.access_token},body:JSON.stringify({preview:true,document_key:k.value,template:Object.fromEntries(Object.entries(fields).map(([key,input])=>[key,input.value]))})});
        if(!r.ok){const x=await r.json().catch(()=>({}));throw Error(x.error||'Preview could not be rendered');}
        const url=URL.createObjectURL(await r.blob());const m=modal('<h3>Actual PDF preview · Not issued</h3><p class="sub">Sample student information; current native institutional identity and your unsaved wording.</p><iframe title="Document PDF preview" style="width:100%;height:65vh;border:1px solid #ddd" allow="fullscreen"></iframe><div class="row"><button class="btn g" id="close">Close</button></div>');m.querySelector('.mbox').style.maxWidth='830px';m.querySelector('iframe').src=url;m.querySelector('#close').onclick=()=>{URL.revokeObjectURL(url);m.remove()};
      }catch(err){toast(err.message,1)}finally{e.target.disabled=false}
    };
    // Institutional identity profiles. All writes require an administrator JWT.
    const brandingUrl=fnUrl('document-branding'),idFeedback=$('#nativeIdentityFeedback');
    const picker=$('#nativeProfilePicker'),label=$('#nativeProfileLabel');
    const identityFields={organisation_name:$('#nativeName'),organisation_tagline:$('#nativeTagline'),postal_address:$('#nativeAddress'),phone:$('#nativePhone'),email:$('#nativeEmail'),website:$('#nativeWebsite'),header_alignment:$('#nativeAlign'),stationery_style:$('#nativeStationery'),accent_color:$('#nativeAccent'),show_watermark:$('#nativeWatermark')};
    let profiles=[],currentId=null,logoPreviewUrl=null;
    if(window.AHDocumentDesigns)window.AHDocumentDesigns.mount({root:$('#docDesignGallery'),fields:identityFields,logo:()=>{const i=$('#nativeLogoPreview img');return i?i.src:''}});
    const withAuth=async(options={})=>{
      const {data:{session},error}=await sb.auth.getSession();
      if(error||!session)throw Error('Your admin session has expired. Please sign in again.');
      // Headers must be applied LAST: the old ...options spread discarded Authorization
      // when Save passed Content-Type, resulting in a 401 and misleading CORS failure.
      return {...options,method:options.method||'GET',headers:{apikey:C.SUPABASE_ANON_KEY,Authorization:'Bearer '+session.access_token,...(options.headers||{})}};
    };
    const brandFetch=async(url,options={})=>{
      let r;try{r=await fetch(url,await withAuth(options));}
      catch(err){throw Error('Cannot reach document-branding. Check deployment, CORS allowlist and network. '+(err.message||''));}
      if(!r.ok){const x=await r.json().catch(()=>({}));throw Error(x.error||('Identity service returned HTTP '+r.status+'. Check migration 041 and Edge Function JWT settings.'));}
      return r;
    };
    const brandAction=async(action,extras={})=>(await brandFetch(brandingUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,profile_id:currentId,...extras})})).json();
    const selectedProfile=()=>profiles.find(p=>p.id===currentId);
    const applyProfile=async(id)=>{
      currentId=id||null;const p=selectedProfile();
      if(p){for(const [key,field] of Object.entries(identityFields))field.value=key==='stationery_style'?(p[key]||'ah_consult_diagonal'):key==='accent_color'?(p[key]||'brand_orange'):key==='show_watermark'?String(p[key]!==false):(p[key]||'');label.value=p.label||'';}
      else {const approvedDefaults={organisation_name:'AH Consult Ltd',organisation_tagline:'RC 7056527 · Training and Consultancy',postal_address:'Office No. 1, Maiyadi Plaza, Dass Park Adjacent FRSC Bauchi, Bauchi State, Nigeria',phone:'08037155105',email:'ahconsultltd02@gmail.com',website:'',header_alignment:'left',stationery_style:'ah_consult_diagonal',accent_color:'brand_orange',show_watermark:'true'};for(const [key,field] of Object.entries(identityFields))field.value=approvedDefaults[key]||'';label.value='AH Consult official stationery';}
      if(window.AHDocumentDesigns)window.AHDocumentDesigns.refresh();
      $('#nativeIdentityRevision').textContent=p?`${p.is_default?'DEFAULT / PUBLISHED':p.status.toUpperCase()} · Revision ${p.revision}`:'Unsaved new identity';
      $('#deleteNativeIdentity').disabled=!p||p.is_default;
      $('#publishNativeIdentity').disabled=!p||p.is_default;
      $('#uploadNativeLogo').disabled=!p||p.is_default;
      $('#removeNativeLogo').disabled=!p?.has_logo;
      picker.value=p?.id||'';
      const area=$('#nativeLogoPreview');area.replaceChildren();
      if(logoPreviewUrl){URL.revokeObjectURL(logoPreviewUrl);logoPreviewUrl=null;}
      if(p?.has_logo){try{
        const logo=await brandFetch(brandingUrl+'?logo=1&profile_id='+encodeURIComponent(p.id));
        logoPreviewUrl=URL.createObjectURL(await logo.blob());const img=document.createElement('img');
        img.alt='Institutional logo for selected identity';img.src=logoPreviewUrl;
        img.style.cssText='max-width:180px;max-height:90px;object-fit:contain;display:block';area.append(img);
      }catch(err){area.textContent='Logo preview unavailable: '+err.message;}}
      else area.textContent='AH monogram is used if no logo is published.';
    };
    const refreshIdentity=async(selectId)=>{
      try{
        const x=await(await brandFetch(brandingUrl+'?settings=1')).json();profiles=x.profiles||[];
        const previous=selectId===undefined?currentId:selectId;
        picker.innerHTML='<option value="">+ New identity</option>'+profiles.map(p=>`<option value="${esc(p.id)}">${esc(p.label)}${p.is_default?' (Default)':''}${p.status==='draft'?' (Draft)':''}</option>`).join('');
        await applyProfile(profiles.some(p=>p.id===previous)?previous:(profiles.find(p=>p.is_default)?.id||null));
        idFeedback.textContent='Identity profiles ready. Save a draft and publish it to activate the approved vector-native style.';
      }catch(err){idFeedback.textContent=err.message;$('#nativeIdentityRevision').textContent='Settings unavailable';}
    };
    picker.onchange=()=>applyProfile(picker.value);
    $('#newNativeIdentity').onclick=()=>applyProfile(null);
    $('#saveNativeIdentity').onclick=async(e)=>{const btn=e.currentTarget;btn.disabled=true;try{
      const data=Object.fromEntries(Object.entries(identityFields).map(([key,input])=>[key,input.value.trim()]));data.show_watermark=data.show_watermark!=='false';
      const result=await brandAction('save',{...data,label:label.value.trim()});
      await refreshIdentity(result.profile_id);toast('Identity draft saved. Publish to make it live.');
    }catch(err){idFeedback.textContent=err.message;toast(err.message,1);}finally{btn.disabled=false;}};
    $('#publishNativeIdentity').onclick=async(e)=>{if(!currentId)return toast('Save a draft first.',1);
      if(!confirm('Publish this identity as the default for NEW official PDFs on all portals? Existing archived original PDFs remain intact.'))return;
      const btn=e.currentTarget;btn.disabled=true;try{await brandAction('publish');await refreshIdentity(currentId);toast('Institutional identity published across all portals.');}
      catch(err){idFeedback.textContent=err.message;toast(err.message,1);}finally{btn.disabled=false;}};
    $('#deleteNativeIdentity').onclick=async(e)=>{const p=selectedProfile();if(!p||p.is_default)return toast('Publish a different default before deleting this identity.',1);
      if(!confirm('Delete this non-default institutional identity? This will not affect issued documents.'))return;
      const btn=e.currentTarget;btn.disabled=true;try{await brandAction('delete');await refreshIdentity(null);toast('Identity deleted.');}
      catch(err){toast(err.message,1);}finally{btn.disabled=false;}};
    $('#uploadNativeLogo').onclick=async(e)=>{const file=$('#nativeLogoUpload').files[0],p=selectedProfile();
      if(!p||p.is_default)return toast('Save a draft identity before uploading a logo.',1);
      if(!file)return toast('Choose a compact PNG/JPEG logo.',1);
      if(!['image/png','image/jpeg'].includes(file.type)||file.size>1048576)return toast('PNG/JPEG up to 1 MB only.',1);
      const btn=e.currentTarget;btn.disabled=true;try{const data=new FormData();data.append('profile_id',currentId);data.append('logo',file);
        await brandFetch(brandingUrl,{method:'POST',body:data});$('#nativeLogoUpload').value='';await refreshIdentity(currentId);toast('Draft logo saved. Publish the identity to make it visible.');}
      catch(err){toast(err.message,1);}finally{btn.disabled=false;}};
    $('#removeNativeLogo').onclick=async(e)=>{if(!selectedProfile()?.has_logo)return;
      if(!confirm(selectedProfile().is_default?'Delete the PUBLISHED logo from future PDFs? Archived PDFs remain unchanged.':'Remove logo from selected draft?'))return;
      const btn=e.currentTarget;btn.disabled=true;try{await brandAction('remove_logo');await refreshIdentity(currentId);toast('Logo removed.');}
      catch(err){toast(err.message,1);}finally{btn.disabled=false;}};
    refreshIdentity();
   }
  if(view==='site'&&(isAdmin||(me.role==='operations'&&lvl('website_settings')==='write')))wireSite(M);
  if(view==='media'&&can('media'))galleryManager(M);
  if(view==='courses')wireCourses(M)}
 async function runBulkApplications(){
  const ids=[...selectedApps];if(!ids.length)return toast('Select at least one application.',1);
  if(ids.length>25)return toast('For safety, select no more than 25 applications per batch.',1);
  const action=$('#bulkAction').value;if(!action)return toast('Choose an action.',1);
  const batch=ids.map(id=>D.apps.find(a=>a.id===id)).filter(Boolean);
  if(action==='delete'&&batch.some(a=>a.admission_decision==='approved'))return toast('Remove admitted students from selection. They are protected.',1);
  const verb={approved:'admit',rejected:'reject',letter:'generate admission document for',results:'issue published result statement for',transcript:'issue published transcript for',delete:'permanently delete'}[action];
  if(!confirm(`You are about to ${verb} ${batch.length} application(s). Confirm your selection.`))return;
  let note=null;
  if(action==='rejected'||action==='delete'){
   note=await askNote('Reason for '+verb,'Give a reason to record in the audit history','Continue');
   if(!note||(action==='delete'&&note.length<10))return toast('A written reason of at least 10 characters is required for deletion.',1);
  }
  if(action==='delete'&&prompt('To confirm irreversible bulk deletion, type DELETE '+batch.length) !== 'DELETE '+batch.length)return toast('Confirmation cancelled.',1);
  const button=$('#runBulk');button.disabled=true;button.textContent='Processing…';let ok=0;const failures=[];
  if(action==='transcript'||action==='results'){
   const rr=await sb.rpc(action==='results'?'admin_issue_result_statements':'admin_issue_academic_records',{p_applications:ids});
   if(rr.error)failures.push(rr.error.message);else{ok=(rr.data?.issued||[]).length;(rr.data?.skipped||[]).forEach(x=>failures.push(String(x.id).slice(0,8)+': '+x.reason))}
  }else for(const a of batch){try{
    if(action==='delete')await api('admin-delete',{kind:'application',id:a.id,confirm:a.student_id||a.pay_reference||String(a.id).slice(0,8).toUpperCase(),reason:note});
    else if(action==='letter'){
      if(a.admission_decision!=='approved')throw new Error('Admission must be approved first');
      const rr=await sb.rpc('admin_ensure_admission_document',{p_application:a.id});if(rr.error)throw rr.error;
    }else{const rr=await sb.rpc('admin_set_admission',{p_app:a.id,p_decision:action,p_note:note||null});if(rr.error)throw rr.error;}
    ok++;
   }catch(err){failures.push((a.student_id||a.pay_reference||String(a.id).slice(0,8))+': '+(err.message||'Failed'))}
  }
  if(ok&&action==='approved')await activateStudents();
  if(ok)selectedApps.clear();await load();render(true);
  toast(ok+' completed, '+failures.length+' unsuccessful'+(failures.length?'. Open details for reasons.':''),!!failures.length);
  if(failures.length){const m=modal('<h3>Batch action report</h3><p>'+ok+' succeeded; '+failures.length+' failed.</p><ul class="act">'+failures.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul><button class="btn g" id="closeReport">Close</button>');m.querySelector('#closeReport').onclick=()=>m.remove();}
 }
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
  M.querySelectorAll('tr.cl').forEach(r=>r.onclick=()=>openApp(r.dataset.id));
  if(view==='apps'){M.querySelectorAll('[data-app-select]').forEach(c=>c.addEventListener('click',e=>{e.stopPropagation();c.checked?selectedApps.add(c.dataset.appSelect):selectedApps.delete(c.dataset.appSelect);$('#selectedCount').textContent=selectedApps.size+' selected';$('#runBulk').disabled=!selectedApps.size}));$('#allApps').onchange=e=>{filtered().forEach(a=>e.target.checked?selectedApps.add(a.id):selectedApps.delete(a.id));M.querySelectorAll('[data-app-select]').forEach(c=>c.checked=selectedApps.has(c.dataset.appSelect));$('#selectedCount').textContent=selectedApps.size+' selected';$('#runBulk').disabled=!selectedApps.size};$('#runBulk').onclick=runBulkApplications;M.querySelectorAll('[data-perm-del]').forEach(b=>b.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();delDialog('application',b.dataset.permDel)}));$('#fq').oninput=e=>{F.q=e.target.value;clearTimeout(wire.t);wire.t=setTimeout(()=>{render(true);const i=$('#fq');i.focus();i.setSelectionRange(99,99)},200)};
   $('#fs').onchange=e=>{F.st=e.target.value;render()};$('#fi').onchange=e=>{F.intake=e.target.value;render()};$('#fc').onchange=e=>{F.course=e.target.value;render()};$('#csv').onclick=csv}
  M.querySelectorAll('[data-pay]').forEach(b=>b.onclick=async e=>{e.stopPropagation();const id=b.dataset.id,d=b.dataset.pay;let note=null;if(d==='query'){note=await askNote('Send a payment query','Explain what the applicant should check or fix (amount, reference, proof of payment...)','Send query');if(note===null)return;if(!note)return toast('Please write a message.',1)}
   b.disabled=true;const r=await sb.rpc('admin_review_payment',{p_app:id,p_decision:d,p_note:note});if(r.error){b.disabled=false;return toast(r.error.message,1)}toast(d==='approved'?'Payment approved. Their form is now open.':'Query sent.');await load();render()});
  if(view==='intakes'&&can('intake')){$('#addI').onclick=async()=>{const l=$('#nl').value.trim(),o=$('#no').value,c=$('#nc').value;if(!l||!o||!c)return toast('Enter a name, opening date and closing date.',1);if(c<o)return toast('The closing date must be after the opening date.',1);
    const d=new Date(o),r=await sb.from('intakes').insert({label:l,year:d.getFullYear(),month:d.getMonth()+1,opens_at:dateIso(o),closes_at:dateIso(c,1),is_active:true});if(r.error)return toast(r.error.message,1);toast('Created.');await load();render()};
   M.querySelectorAll('[data-ia]').forEach(b=>b.onclick=async()=>{const box=b.closest('[data-i]'),id=box.dataset.i,o=box.querySelector('[data-f=o]').value,c=box.querySelector('[data-f=c]').value,k=b.dataset.ia;let patch;
    if(k==='close'){if(!confirm('Close this intake now? New applications will be blocked immediately.'))return;patch={is_active:false,closes_at:new Date().toISOString()}}
    else if(k==='open'){if(!c||new Date(dateIso(c,1))<new Date())return toast('Set a closing date in the future first, then reopen.',1);patch={is_active:true,closes_at:dateIso(c,1),opens_at:dateIso(o)}}
    else patch={opens_at:dateIso(o),closes_at:dateIso(c,1)};const r=await sb.from('intakes').update(patch).eq('id',id);if(r.error)return toast(r.error.message,1);toast('Saved.');await load();render()})}
  if(view==='overview'&&$('#ovExams')){(async()=>{const box=$('#ovExams');const ovxBind=()=>{const b=box.querySelector('[data-ovx]');if(b)b.onclick=()=>{view='examPortal';render()}};if(ovxHtml){box.innerHTML=ovxHtml;ovxBind()}const r=await sb.rpc('portal_exam_analytics');if(!box.isConnected)return;if(r.error||!r.data){if(!ovxHtml)box.innerHTML='<h3>Exam Portal</h3><p class="sub" style="margin:0">Exam analytics are not available yet.</p>';return}
    // Exam totals by course and category, from the database (portal_exam_analytics).
    const E=r.data.exams||[],T=E.reduce((t,e)=>{t.n++;if(e.status==='published')t.live++;t.cand+=e.candidates;t.enr=(t.enr||0)+(e.enrolled_candidates||0);t.ext=(t.ext||0)+(e.not_enrolled_candidates||0)+(e.other_course_candidates||0);t.sub+=e.submitted;t.mark+=e.to_mark;t.marked+=e.marked;t.flag+=e.flagged;t.auto+=e.auto_submitted;t.p+=e.passed;t.pd+=e.pass_den;if(e.results_published)t.pub++;if(e.avg_pct!=null&&e.marked){t.w+=e.avg_pct*e.marked;t.wn+=e.marked}return t},{n:0,live:0,cand:0,sub:0,mark:0,marked:0,flag:0,auto:0,p:0,pd:0,pub:0,w:0,wn:0});
    const pc=v=>v==null?'–':(Math.round(v*10)/10)+'%',card=(l,v,n,c='')=>`<div class="card ${c}"><small>${l}</small><b>${v}</b>${n?`<span class="xm-note">${n}</span>`:''}</div>`;
    const cat={};E.forEach(e=>{const k=e.category||'No category';const c=cat[k]=cat[k]||{n:0,cand:0,sub:0,mark:0,w:0,wn:0,p:0,pd:0};c.n++;c.cand+=e.candidates;c.sub+=e.submitted;c.mark+=e.to_mark;c.p+=e.passed;c.pd+=e.pass_den;if(e.avg_pct!=null&&e.marked){c.w+=e.avg_pct*e.marked;c.wn+=e.marked}});
    const ovxNew=`<h3>Exam Portal</h3><div class="cards">${card('Exams',T.n,T.live+' published','o')}${card('Candidates linked',T.cand,(T.enr||0)+' enrolled students · '+(T.ext||0)+' not enrolled · '+T.sub+' submitted')}${card('Awaiting marking',T.mark,T.marked+' marked',T.mark?'warn':'')}${card('Average score',pc(T.wn?T.w/T.wn:null),T.wn?T.wn+' marked scripts':'No marked scripts yet')}${card('Pass rate',pc(T.pd?T.p*100/T.pd:null),T.pd?T.p+' of '+T.pd+' passed':'No pass marks set')}${card('Results published',T.pub,'of '+T.n+' exams')}${card('Supervision flags',T.flag,T.auto+' submitted automatically',T.auto?'warn':'')}</div>${E.length?`<div class="tw"><table class="rt"><thead><tr><th>Category</th><th>Exams</th><th>Candidates</th><th>Submitted</th><th>To mark</th><th>Average</th><th>Pass rate</th></tr></thead><tbody>${Object.keys(cat).sort().map(k=>{const c=cat[k];return `<tr><td data-l="Category"><b>${esc(k)}</b></td><td data-l="Exams">${c.n}</td><td data-l="Candidates">${c.cand}</td><td data-l="Submitted">${c.sub}</td><td data-l="To mark">${c.mark}</td><td data-l="Average">${pc(c.wn?c.w/c.wn:null)}</td><td data-l="Pass rate">${pc(c.pd?c.p*100/c.pd:null)}</td></tr>`}).join('')}</tbody></table></div>`:''}<button class="btn s g" data-ovx>Open Exam Portal</button>`;
    // Shown from cache at once on later visits; repainted only when the figures change.
    if(ovxNew!==ovxHtml){ovxHtml=ovxNew;box.innerHTML=ovxNew;ovxBind()}})()}
  if(view==='lecturers'){if(can('lect')){$('#addL').onclick=async()=>{const pickedTutor=D.tutorAccounts.find(x=>x.name+' — '+x.email===$('#tutorSearch').value.trim()),staffId=pickedTutor?.id||null,n=$('#ln').value.trim(),em=$('#le').value.trim(),ph=$('#lp').value.trim();if(!staffId&&!n)return toast('Select a registered tutor account or enter a new lecturer name.',1);const r=await sb.rpc('admin_add_lecturer',{p_staff:staffId,p_name:n,p_email:em,p_phone:ph});if(r.error)return toast(r.error.message,1);toast(staffId?'Tutor account linked.':'Lecturer added.');await load();render()}}
   M.querySelectorAll('[data-la]').forEach(b=>b.onclick=async()=>{const l=D.lects.find(x=>x.id===b.dataset.id),k=b.dataset.la,s=lstats(l);
    if(k==='toggle'){const r=await sb.rpc('admin_set_lecturer_active',{p_id:l.id,p_active:!l.is_active});if(r.error)return toast(r.error.message,1);toast(l.is_active?'Lecturer deactivated. Login and tutor access are blocked.':'Lecturer activated.');await load();return render()}
    if(k==='delete'){if(!confirm('Delete this lecturer? Their course assignments, lectures, assignments, exams and feedback will be removed. The tutor account will be suspended.'))return;const r=await sb.rpc('admin_delete_lecturer',{p_id:l.id});if(r.error)return toast(r.error.message,1);toast('Lecturer deleted and access suspended.');await load();return render()}
    if(k==='assign'){const m=modal(`<h3>Assign ${L.courses.toLowerCase()} to ${esc(l.full_name)}</h3><div class="grid">${D.courses.map(c=>`<label><input type="checkbox" value="${c.code}" ${s.cs.includes(c.code)?'checked':''}> ${esc(c.name)} <small>(${esc(c.category)})</small></label>`).join('')}</div><div class="row"><button class="btn" id="sv">Save</button><button class="btn g" id="cx">Cancel</button></div>`);
     m.querySelector('#cx').onclick=()=>m.remove();m.querySelector('#sv').onclick=async()=>{const want=[...m.querySelectorAll('input:checked')].map(x=>x.value);await sb.from('lecturer_courses').delete().eq('lecturer_id',l.id);
      if(want.length){const r=await sb.from('lecturer_courses').insert(want.map(c=>({lecturer_id:l.id,course_code:c})));if(r.error)return toast(r.error.message,1)}m.remove();toast('Saved.');await load();render()}}
    if(k==='plan'){if(!s.cs.length)return toast('Assign at least one course to this tutor first.',1);
     // A lecture planned here appears in the tutor's Lectures page and on their dashboard under Upcoming lectures.
     const m=modal(`<h3>Plan a lecture for ${esc(l.full_name)}</h3><p class="sub">The tutor sees it on their dashboard and in Lectures, marked as planned by you.</p><div class="grid"><label class="f">Course<select class="in" id="plc">${s.cs.map(c=>{const cc=D.courses.find(x=>x.code===c);return `<option value="${esc(c)}">${esc(cc?cc.name+' ('+cc.category+')':c)}</option>`}).join('')}</select></label><label class="f">Intake<select class="in" id="pli"><option value="">All intakes</option>${D.intakes.map(i=>`<option value="${i.id}">${esc(i.label)}</option>`).join('')}</select></label><label class="f">Date and time<input class="in" type="datetime-local" id="pld" required></label><label class="f">Title<input class="in" id="plt" maxlength="200" placeholder="e.g. Week 3: Site safety and PPE"></label></div><label class="f">Notes for the tutor and students (optional)<textarea class="in" id="plx" rows="3" maxlength="4000"></textarea></label><div class="row"><button class="btn" id="plsv">Plan lecture</button><button class="btn g" id="plcx">Cancel</button></div>`);
     m.querySelector('#plcx').onclick=()=>m.remove();m.querySelector('#plsv').onclick=async e=>{const t=m.querySelector('#plt').value.trim(),d=m.querySelector('#pld').value;if(t.length<3)return toast('Enter a lecture title.',1);if(!d)return toast('Choose the date and time.',1);e.target.disabled=true;
      const r=await sb.from('lectures').insert({lecturer_id:l.id,course_code:m.querySelector('#plc').value,intake_id:m.querySelector('#pli').value||null,title:t,description:m.querySelector('#plx').value.trim()||null,held_at:new Date(d).toISOString()});
      if(r.error){e.target.disabled=false;return toast(r.error.message,1)}m.remove();toast('Lecture planned for '+l.full_name+'.');await load();render()};return}
    if(k==='view'){const m=modal(`<h3>${esc(l.full_name)} - performance</h3><div class="cards"><div class="card"><small>Students</small><b>${s.students}</b></div><div class="card"><small>Lectures</small><b>${s.lectures}</b></div><div class="card"><small>Assignments</small><b>${s.assigns}</b></div><div class="card"><small>Avg rating</small><b>${s.avg}</b></div></div><h3 style="font-size:13px">Student comments</h3><ul class="act">${s.fb.slice(0,10).map(x=>`<li>${x.rating?'&#9733;'.repeat(x.rating)+' ':''}${esc(x.comment||'')}<br><small>${new Date(x.created_at).toLocaleDateString()}</small></li>`).join('')||'<li><small>No comments yet.</small></li>'}</ul><div class="row"><button class="btn g" id="cx">Close</button></div>`);m.querySelector('#cx').onclick=()=>m.remove()}})}
  if(view==='team'){if(isAdmin&&window.AHAdminAccounts&&$('#accRoot'))window.AHAdminAccounts.mount({root:$('#accRoot'),sb,toast,esc,roles:D.roles,onCreated:async()=>{await load();render(true)}});
   M.querySelectorAll('[data-s]').forEach(box=>box.querySelectorAll('[data-st]').forEach(b=>b.onclick=()=>setStaff(box.dataset.s,b.dataset.st,box.querySelector('[data-r]').value)));
   M.querySelectorAll('[data-role]').forEach(sel=>sel.onchange=()=>{const s=D.staff.find(x=>x.id===sel.dataset.role);setStaff(s.id,s.status,sel.value)});
   M.querySelectorAll('[data-st2]').forEach(b=>b.onclick=()=>setStaff(b.dataset.id,b.dataset.st2,null));
   M.querySelectorAll('[data-del-staff]').forEach(b=>b.onclick=()=>delDialog('staff',b.dataset.delStaff));
       M.querySelectorAll('[data-sync]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{if(b.dataset.sync==='all'){const r=await sb.rpc('admin_resync_sheet');if(r.error)throw new Error(r.error.message);toast(r.data+' records queued.')}const r=await api('admin-sync',{});toast(r.message||'Sync worker completed.');setTimeout(async()=>{await load();render()},1800)}catch(e){b.disabled=false;toast(e.message||'Sync failed. Check the sync status and function logs.',1)}})}
  if(view==='archives'){M.querySelectorAll('[data-restore]').forEach(b=>b.onclick=async()=>{if(!confirm('Restore this record to the active admissions queue?'))return;b.disabled=true;const r=await sb.rpc('admin_restore_application',{p_application:b.dataset.restore});if(r.error){b.disabled=false;return toast(r.error.message,1)}toast('Application restored.');await load();render()})}
  if(view==='danger')M.querySelectorAll('[data-maint]').forEach(b=>b.onclick=async()=>{
  const kind=b.dataset.maint,reason=$('#maintenanceReason').value.trim(),intake=$('#maintenanceIntake').value;
  if(reason.length<12)return toast('Maintenance reason must be at least 12 characters.',1);
  if(kind==='counter'&&!intake)return toast('Choose an unused intake.',1);
  if(!confirm('Run guarded maintenance? This will refuse to remove protected records. An audit entry will be created.'))return;
  b.disabled=true;try{const rpc=kind==='state'?'admin_clean_orphan_application_state':kind==='erasure'?'admin_prune_nonfinancial_erasure_register':'admin_reset_unused_intake_counter';
    const args=kind==='counter'?{p_intake:intake,p_reason:reason}:{p_reason:reason};const r=await sb.rpc(rpc,args);if(r.error)throw r.error;
    $('#maintenanceResult').textContent=kind==='counter'?'Unused intake counter reset to zero. Historical IDs were preserved.':String(r.data)+' non-protected historical record(s) cleared. Financial and audit records preserved.';
    toast('Maintenance completed with safeguards.');
  }catch(err){$('#maintenanceResult').textContent=err.message||'Maintenance refused';toast(err.message,1)}finally{b.disabled=false}
 });
  if(view==='danger'){$('#dq').oninput=e=>{DQ=e.target.value;clearTimeout(wire.t);wire.t=setTimeout(()=>{render(true);const i=$('#dq');i.focus();i.setSelectionRange(99,99)},200)};M.querySelectorAll('[data-del-app]').forEach(b=>b.onclick=()=>delDialog('application',b.dataset.delApp))}
  if(view==='documents'){
    const a=$('#docApprovalApplication'),k=$('#docApprovalType'),note=$('#docApprovalNote'),feedback=$('#docEligibilityFeedback');
    const getEligibility=async()=>{
      if(!a.value)throw Error('Select a student first.');
      const res=await sb.rpc('ahct_academic_document_eligibility',{p_application:a.value,p_key:k.value});
      if(res.error)throw res.error;const v=res.data||{};
      feedback.textContent=v.eligible?'Eligible based on published grades. Academic review and independent registrar approval are still required.':(v.reason||'Not eligible');
      return v;
    };
    $('#docCheckEligibility').onclick=async()=>{try{await getEligibility()}catch(err){feedback.textContent=err.message||'Eligibility check unavailable'}};
    $('#docApproveIssuance').onclick=async(e)=>{const b=e.currentTarget;b.disabled=true;try{
       const eligibility=await getEligibility();if(!eligibility.eligible)throw Error(eligibility.reason||'Record is not eligible');
       if(note.value.trim().length<10)throw Error('Enter at least 10 characters describing the evidence reviewed');
       if(!confirm('Record your official academic/registrar decision in the audit trail?'))return;
       const rr=await sb.rpc('ahct_review_document_issuance',{p_application:a.value,p_key:k.value,p_note:note.value.trim()});
       if(rr.error)throw rr.error;feedback.textContent='Recorded: '+(rr.data?.stage||'review')+'. A distinct registrar must complete approval before issuance.';toast('Academic document decision recorded.');
     }catch(err){feedback.textContent=err.message||'Document authorization failed';toast(feedback.textContent,1)}finally{b.disabled=false}};
    M.querySelectorAll('[data-doc-student]').forEach(b=>b.onclick=()=>student360Detail(b.dataset.docStudent,null));const go=()=>openStudent360($('#documentSearch')?.value.trim()||'');$('#documentFind')?.addEventListener('click',go);$('#documentSearch')?.addEventListener('keydown',e=>{if(e.key==='Enter')go()})}
  if(view==='attendance'){const r=M.querySelector('#attRoot');if(window.AHLearning)window.AHLearning.report({root:r,sb,toast,esc,courses:(D.courses||[]).map(c=>({code:c.code,name:c.name,category:c.category})),intakes:D.intakes||[]});else r.textContent='Attendance could not load. Refresh the page.'}
if(view==='materials'){const r=M.querySelector('#matRoot');if(window.AHLearning)window.AHLearning.tutorMaterials({root:r,sb,toast,esc,bare:true,userId:me.id,canRemoveAll:true,courses:(D.courses||[]).map(c=>({code:c.code,name:c.name,category:c.category})),intakes:D.intakes||[]});else r.textContent='Course materials could not load. Refresh the page.'}
if(view==='calendar'){if(window.AHCalendar)window.AHCalendar.view({root:M.querySelector('#calRoot'),sb,toast,role:me.role,canEdit:isAdmin||me.role==='academic'});else M.querySelector('#calRoot').innerHTML='<div class="notice e">The calendar module did not load. Refresh the page.</div>'}
  if(view==='examPortal'){if(window.AHExamManager)window.AHExamManager.mount({root:M.querySelector('#examPortalRoot'),sb,toast,esc,mode:'coordinator',canCreate:true,isAdmin:me.role==='administrator',userId:me.id,courses:(D.courses||[]).map(c=>({code:c.code,name:c.name,category:c.category}))});else M.querySelector('#examPortalRoot').textContent='The Exam Portal could not load. Refresh the page.';}
  if(view==='integrations'&&isAdmin){if(window.AHAiAssistantSettings)window.AHAiAssistantSettings.mount({root:M.querySelector('#aiAssistRoot'),sb,toast});if(window.AHAdminIntegrations)window.AHAdminIntegrations.mount({root:M.querySelector('#integrationsRoot'),sb,toast,esc});else M.querySelector('#integrationsRoot').textContent='Integration settings are unavailable. Refresh and try again.';let whatsappLoaded=false;const section=M.querySelector('#whatsappSettings');section.addEventListener('toggle',()=>{if(section.open&&!whatsappLoaded){whatsappLoaded=true;renderWhatsAppPanel()}});}
  wireNew(M)}
 
 // Navigation keeps the browser address in step (#view), so Back and Forward move between pages.
 function go(v,opts={}){if(!navf().some(n=>n[0]===v))return;view=v;if(!opts.noPush&&location.hash!=='#'+v)history.pushState({v},'','#'+v);render()}
 window.addEventListener('popstate',()=>{const v=decodeURIComponent((location.hash||'').slice(1));if(v&&v!==view&&navf().some(n=>n[0]===v)){view=v;render()}});
 // "You are here" trail and a plain-language purpose line on every page.
 function decoratePage(){const main=$('#main');if(!main)return;const g=NAV_GROUPS.find(x=>x.ids.includes(view)),label=navLabel(view);
  const trail='<nav class="crumbs" aria-label="You are here"><ol><li>'+(view==='overview'?'<span aria-current="page">Home</span>':'<a href="#overview" data-crumb="overview">Home</a>')+'</li>'+(g&&g.key!=='overview'?'<li>'+esc(g.label)+'</li>':'')+(view!=='overview'?'<li><span aria-current="page">'+esc(label)+'</span></li>':'')+'</ol></nav>';
  main.insertAdjacentHTML('afterbegin',trail);main.querySelector('[data-crumb]')?.addEventListener('click',e=>{e.preventDefault();go('overview')});
  const h1=main.querySelector('h1');if(h1&&!h1.children.length&&label&&h1.textContent.trim()!==label)h1.textContent=label;
  const after=h1&&h1.nextElementSibling;if(h1&&PURPOSE[view]&&!(after&&after.matches('p.sub')))h1.insertAdjacentHTML('afterend','<p class="page-purpose">'+esc(PURPOSE[view])+'</p>');
  if(!h1&&PURPOSE[view])main.querySelector('.crumbs').insertAdjacentHTML('afterend','<p class="page-purpose">'+esc(PURPOSE[view])+'</p>')}
 // "Find a page": filters the menu as you type; Enter opens the first match.
 function wireNavFind(){const box=$('#navFind');if(!box)return;const none=$('#navFindNone');
  const apply=()=>{const q=box.value.trim().toLowerCase();let first=null,any=false;
   $('#nav').querySelectorAll('[data-nav-group]').forEach(sec=>{let hit=false;sec.querySelectorAll('[data-v]').forEach(b=>{const m=!q||b.textContent.toLowerCase().includes(q)||(PURPOSE[b.dataset.v]||'').toLowerCase().includes(q);b.hidden=!m;if(m&&q){hit=true;if(!first&&!b.classList.contains('nav-denied'))first=b}});
    const items=sec.querySelector('.nav-group-items'),t=sec.querySelector('[data-nav-toggle]');if(q){sec.hidden=!hit;if(items)items.hidden=!hit;any=any||hit}else{sec.hidden=false;const open=t?.getAttribute('aria-expanded')==='true';if(items)items.hidden=!open}});
   if(none)none.hidden=!q||any;return first};
  box.addEventListener('input',apply);box.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();const b=apply();if(b)b.click()}if(e.key==='Escape'){box.value='';apply()}})}
 function render(keep){const NAVF=navf();if(!NAVF.some(n=>n[0]===view))view=NAVF[0][0];const n=verify().length;
  const allowedTabs=new Set(NAVF.map(item=>item[0]));
  const navButton=([k,t])=>{const allowed=allowedTabs.has(k);return `<button type="button" data-v="${k}" class="${k===view?'act':''}${allowed?'':' nav-denied'}" ${k===view?'aria-current="page"':''} ${allowed?'':'aria-disabled="true"'}>${t}${allowed&&k==='payments'&&n&&can('pay')?`<span class="b">${n}</span>`:''}${allowed&&k==='team'&&D.staff.some(s=>s.status==='pending')?`<span class="b">${D.staff.filter(s=>s.status==='pending').length}</span>`:''}${allowed?'':'<span class="nav-lock" aria-hidden="true">🔒</span>'}</button>`};
  const hasWebsiteWorkspace=allowedTabs.has('site');
  const grouped=NAV_GROUPS.map((group,index)=>{const items=group.ids.map(id=>NAV2.find(x=>x[0]===id)).filter(Boolean),hasAllowed=items.some(x=>allowedTabs.has(x[0]));const heading='admin-nav-group-'+index,region='admin-nav-group-items-'+index,hasActive=items.some(x=>x[0]===view),open=hasActive||(Object.prototype.hasOwnProperty.call(navGroupState,group.key)?navGroupState[group.key]===true:group.key!=='settings');if(hasAllowed&&items.length===1&&items[0][1]===group.label)return '<section class="nav-group nav-single is-open" data-nav-group="'+group.key+'">'+navButton(items[0])+'</section>';return hasAllowed?'<section class="nav-group '+(open?'is-open':'is-collapsed')+'" data-nav-group="'+group.key+'" aria-labelledby="'+heading+'"><h2 class="nav-group-title" id="'+heading+'"><button class="nav-group-toggle" type="button" data-nav-toggle="'+group.key+'" aria-expanded="'+String(open)+'" aria-controls="'+region+'"><span>'+esc(group.label)+'</span><span class="nav-group-chevron" aria-hidden="true">⌄</span></button></h2><div class="nav-group-items" id="'+region+'"'+(open?'':' hidden')+'>'+items.map(navButton).join('')+'</div></section>':''}).join('');
  const activeRole=D.roles.find(r=>r.code===me.role),activeModules=activeRole?.dashboard_modules||[];
  const hrAccess=isAdmin||(['recruitment','hr_activities'].some(module=>lvl(module)!=='none'&&(!activeRole||(!activeRole.is_system||activeModules.length>0?activeModules.includes(module):true))));
  $('#nav').innerHTML=(isAdmin?'<div class="cap">Admin workspace</div>':'')+'<div class="nav-find" role="search"><label class="nav-find-label" for="navFind">Find a page</label><input id="navFind" type="search" placeholder="Type to find a page…" autocomplete="off" aria-describedby="navFindNone"><p class="nav-find-none" id="navFindNone" aria-live="polite" hidden>No page matches. Try another word.</p></div>'+grouped+'<a class="btn g" style="margin:10px 0" href="/hr-dashboard">'+(hrAccess?'HR workspace':'Company activities &amp; learning')+'</a><p class="nav-guide">Only approved staff can enter this workspace. Changes are subject to your assigned role.</p>';
  $('#nav').querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>{if(!allowedTabs.has(b.dataset.v))return toast('You do not have permission to access this area. Contact your administrator.',1);const group=b.closest('[data-nav-group]')?.dataset.navGroup;if(group){navGroupState[group]=true;saveNavGroupState()}$('#nav').classList.remove('open');go(b.dataset.v)});
  wireNavFind();
  $('#nav').querySelectorAll('[data-nav-toggle]').forEach(b=>b.onclick=()=>{const section=b.closest('[data-nav-group]'),items=section?.querySelector('.nav-group-items');if(!section||!items)return;const open=b.getAttribute('aria-expanded')!=='true';navGroupState[b.dataset.navToggle]=open;saveNavGroupState();b.setAttribute('aria-expanded',String(open));items.hidden=!open;section.classList.toggle('is-open',open);section.classList.toggle('is-collapsed',!open)});
  const warn=D.errs.length?`<div class="warnbox"><b>Some information could not be loaded.</b>${isAdmin?' Verify that Supabase migrations <code>001–022</code> have been applied in numerical order in the SQL Editor.':' Your role may not include every area.'}<br><small>${D.errs.map(esc).join(' | ')}</small></div>`:'';
  const content=V[view](),returnLink='';
  $('#main').innerHTML=warn+returnLink+(view==='site'?content+siteSectionsMarkup():content);wire();
  $('#main').querySelectorAll('[data-site-view],[data-site-return]').forEach(button=>button.onclick=()=>{const target=button.hasAttribute('data-site-return')?'site':button.dataset.siteView;if(!allowedTabs.has(target))return toast('You do not have permission to access this area. Contact your administrator.',1);go(target)});
  decoratePage();
  if(view==='site'&&window.AHWebsiteSettingsScroll)window.AHWebsiteSettingsScroll.mount($('#main'));
  if(!keep)scrollTo(0,0)}
 $('#burger').onclick=()=>$('#nav').classList.toggle('open');
 const globalSearch=document.getElementById('globalSearch');
 globalSearch?.addEventListener('keydown',e=>{if(e.key!=='Enter')return;const q=globalSearch.value.trim();if(!q)return;openStudent360(q);globalSearch.value='';});
 await load();window.AHLoader?.stage(2,'Arranging your dashboard items…');{const h=decodeURIComponent((location.hash||'').slice(1));view=h&&navf().some(n=>n[0]===h)?h:landing();history.replaceState({v:view},'','#'+view)}render();window.AHLoader?.done();
  // The Exam Portal tab gets its exam list and first exams quietly once the dashboard is drawn,
  // so opening it (or an exam in it) is instant.
  if(window.AHExamManager?.prefetch&&navf().some(n=>n[0]==='examPortal'))setTimeout(()=>window.AHExamManager.prefetch({sb,mode:'coordinator',canCreate:true,isAdmin:me.role==='administrator',userId:me.id,courses:(D.courses||[]).map(c=>({code:c.code,name:c.name,category:c.category}))}),1200);
  // Quiet background refresh (js/ah-refresh.js): list views repaint in place only when their
  // data changed and the person is not typing, editing or in a dialog. Other views keep their
  // own live data and pick up the new records the next time they are opened.
  const QUIET_VIEWS=new Set(['overview','apps','payments','deferments','enrolment','courses','intakes','lecturers','team','documents','archives']);
  if(window.AHRefresh)window.AHRefresh.watch({name:'admin',every:120000,minGap:30000,root:()=>$('#main'),run:async()=>{
   const fp=()=>window.AHRefresh.fingerprint([D.apps,D.courses,D.intakes,D.lects,D.lc,D.lectures,D.assigns,D.fb,D.staff,D.deferments,D.adds,D.codes,D.prov,D.site,D.lectStats,D.errs]);
   const before=fp();await load();if(fp()===before||!QUIET_VIEWS.has(view)||!window.AHRefresh.idle($('#main')))return;
   window.AHRefresh.preserve($('#main'),()=>render(true))}});if(window.AHCalendar)window.AHCalendar.banner({sb,role:me.role,before:document.querySelector('.shell'),href:'#calendar',onOpen:()=>{view='calendar';render()}});// Synchronization is a separate operational task; dashboard loading never runs the worker.
 sb.channel('adm').on('postgres_changes',{event:'*',schema:'public',table:'applications'},async()=>{await load();if(!document.querySelector('.mdl')&&!(document.activeElement||{}).matches?.('input,textarea,select'))render(true)}).subscribe();
}

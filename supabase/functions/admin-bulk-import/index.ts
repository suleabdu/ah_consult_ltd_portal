/** Adds one student (add_student), and AHCT manual applications: validate -> stage -> explicitly confirm -> resumable draft import.
 * Runs with service-role key only server-side. Uploaded file stays in the browser.
 */
import { admin, json, safe, userFrom } from '../_shared/lib.ts';
import { prepareIssuedDocuments } from '../_shared/documents.ts';

const FIELDS = ['Source Reference','First Name','Surname','Email','Phone','Intake','Course Codes','Date of Birth','Gender','Registration Note'];
const clean = (x: unknown, cap = 160) => String(x ?? '').trim().slice(0, cap);
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail = (message: string, code = 400) => json({ error: message }, code);
const hexDigest = async (v: unknown) => {
  const bytes = new TextEncoder().encode(JSON.stringify(v));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash)).map(x => x.toString(16).padStart(2,'0')).join('');
};

Deno.serve(safe(async (req) => {
  if (req.method !== 'POST') return fail('POST required',405);
  const auth = await userFrom(req);
  if (!auth) return fail('Sign in again',401);
  const db = admin();
  const { data: officer, error: officerError } = await db.from('staff').select('role,status').eq('id',auth.id).maybeSingle();
  if (officerError || !officer || officer.status !== 'approved' || !['registrar','administrator'].includes(officer.role))
    return fail('Only approved admissions officers can import applications',403);
  let input: Record<string, any>;
  try { input = await req.json(); } catch { return fail('Malformed request'); }
  if (!input || typeof input !== 'object') return fail('Invalid request');

  // One student, typed in by the office. Nothing is saved until the same duplicate check as the spreadsheet has passed.
  if (input.action === 'add_student') {
    const s=input.student&&typeof input.student==='object'?input.student:{},one=(v:unknown,n:number)=>clean(v,n).replace(/\s+/g,' ');
    const first=one(s.first_name,90),last=one(s.surname,90),mail=clean(s.email,254).toLowerCase(),phone=one(s.phone,40),dob=clean(s.dob,10),gender=clean(s.gender,32),intake=clean(s.intake_id,40);
    const courses=[...new Set((Array.isArray(s.courses)?s.courses:[]).map((c:unknown)=>clean(c,40)).filter(Boolean))].slice(0,20);
    const pay=s.payment&&typeof s.payment==='object'?s.payment:{},payment={state:clean(pay.state,10),reference:clean(pay.reference,64),reason:clean(pay.reason,500)};
    if(!first||!last)return fail('Enter the first name and surname.');
    if(!emailPattern.test(mail))return fail('Enter a valid email address.');
    if(!/^[+0-9() .-]{7,25}$/.test(phone))return fail('Enter a valid phone number.');
    if(dob&&!/^\d{4}-\d{2}-\d{2}$/.test(dob))return fail('Check the date of birth.');
    if(gender&&!['Male','Female','Other','Prefer not to say'].includes(gender))return fail('Choose a gender from the list.');
    if(!UUID.test(intake))return fail('Choose a start date.');
    if(!courses.length)return fail('Choose at least one course.');
    if(!['paid','waived','owes'].includes(payment.state))return fail('Choose Paid, Waived or Owes.');
    const quota=await db.rpc('check_rate_limit',{p_key:'student-register:'+auth.id,p_max:200,p_window_seconds:3600});
    if(!quota.error&&quota.data!==true)return fail('Too many registrations in the last hour. Please wait.',429);
    const {data:known,error:knownErr}=await db.from('profiles').select('id,full_name').ilike('email',mail.replace(/([%_\\])/g,'\\$1')).maybeSingle();
    if(knownErr)return fail('Could not check existing students. Nothing was saved.',503);
    let warning='',uid:string|null=known?.id||null,made=false;
    if(uid){
      const [st,ap]=await Promise.all([db.from('staff').select('id').eq('id',uid).maybeSingle(),db.from('applications').select('student_id').eq('user_id',uid).not('status','in','(rejected,expired)').limit(1)]);
      if(st.error||ap.error)return fail('Could not check existing students. Nothing was saved.',503);
      if(st.data)return fail('That email belongs to a staff account and cannot be registered as a student.',409);
      if(ap.data?.length)return fail(`This email already belongs to ${known?.full_name||'a student'}${ap.data[0].student_id?' ('+ap.data[0].student_id+')':''}. Open their record to add a course.`,409);
      warning=`This email already has an account (${known?.full_name||'no name'}) from an earlier application that was refused or has expired. That account will be used.`;
    }else{
      const m=await db.rpc('bulk_registration_matches',{p_rows:[{row_number:1,email:mail,data:{first_name:first,surname:last,phone,...(dob?{date_of_birth:dob}:{})}}],p_batch:null});
      if(m.error)return fail('Could not check existing students. Nothing was saved.',503);
      const hit=((m.data||[]) as any[])[0];
      if(hit?.kind==='block')return fail(hit.reason,409);
      warning=hit?.reason||'';
    }
    if(warning&&clean(input.confirmed,1000)!==warning)return json({status:'review',warning});
    if(!uid){
      const {data:created,error:createErr}=await db.auth.admin.createUser({email:mail,email_confirm:true,user_metadata:{full_name:first+' '+last,phone,created_from:'internal_registration'}});
      if(createErr||!created.user)return fail('Could not create the student account. Check whether this email already has an account.',409);
      uid=created.user.id;made=true;
    }
    const {data:saved,error:saveErr}=await db.rpc('office_add_student',{p_actor:auth.id,p_user:uid,p_data:{first_name:first,surname:last,email:mail,phone,dob,gender,intake_id:intake,courses,payment,admit:s.admit===true,warning}});
    if(saveErr){if(made)await db.auth.admin.deleteUser(uid);return fail(saveErr.message.replace(/^.*?ERROR:\s*/,''));}
    // The student ID is the first password; without one yet the account stays locked. A password the student chose is kept.
    const pw=await db.rpc('student_set_temporary_password',{p_user:uid});
    if(saved?.admitted){await db.rpc('student_activation_done',{p_user:uid,p_outcome:pw.error?'failed: '+pw.error.message:'student ID set as first password'});prepareIssuedDocuments(db);}
    return json({status:'saved',...saved,new_account:made});
  }
  if (input.action === 'history') {
    const {data,error}=await db.from('manual_import_batches').select('id,file_name,status,row_count,created_at')
      .eq('created_by',auth.id).order('created_at',{ascending:false}).limit(12);
    if(error)return fail('Could not retrieve previous imports',503);
    return json({batches:data||[]});
  }
  if(input.action==='recover'){
    const batchId=clean(input.batchId,40);
    if(!UUID.test(batchId))return fail('Invalid import batch');
    const stale=new Date(Date.now()-10*60*1000).toISOString();
    const {data,error}=await db.from('manual_import_batches').update({status:'partial',updated_at:new Date().toISOString()})
      .eq('id',batchId).eq('created_by',auth.id).eq('status','processing').lt('updated_at',stale).select('id').maybeSingle();
    if(error||!data)return fail('Import is still processing or is not eligible for recovery. Check again after ten minutes.',409);
    return json({recovered:true});
  }
  if (input.action === 'cancel') {
    const batchId=clean(input.batchId,40);
    if(!UUID.test(batchId))return fail('Invalid import batch');
    const {data:batch}=await db.from('manual_import_batches').select('status').eq('id',batchId).eq('created_by',auth.id).maybeSingle();
    if(!batch||batch.status!=='validated')return fail('Only an uncommitted preview may be discarded',409);
    const {error}=await db.from('manual_import_batches').delete().eq('id',batchId).eq('created_by',auth.id).eq('status','validated');
    if(error)return fail('Could not discard preview',503);
    return json({discarded:true});
  }
  if (input.action === 'preview') {
    if (!Array.isArray(input.rows) || input.rows.length === 0 || input.rows.length > 100)
      return fail('Upload between 1 and 100 application rows per file');
    if (JSON.stringify(input).length > 250000) return fail('Import is too large');
    if (input.columns?.length !== FIELDS.length || FIELDS.some((f,i)=>input.columns[i]!==f))
      return fail('Columns do not match the AHCT template. Download a fresh template and keep the headings unchanged.');
    const { data: intakes, error: intakeErr } = await db.from('intakes').select('id,label').is('archived_at', null);
    const { data: courses, error: courseErr } = await db.from('courses').select('code,fee_ngn,workflow_status,is_active');
    if (intakeErr || courseErr) return fail('Could not verify the current intake and course catalogue',503);
    const byIntake = new Map<string, any[]>();
    (intakes||[]).forEach(x=>{for(const key of [String(x.id).toLowerCase(),String(x.label).trim().toLowerCase()])byIntake.set(key,[...(byIntake.get(key)||[]),x]);});
    const byCode = new Map((courses||[]).map(x=>[x.code.toUpperCase(),x]));
    const rows: any[] = [], errors: {row:number;name?:string;reason:string}[]=[];
    const seenRef = new Set<string>();
    // Row numbers as the officer sees them in the spreadsheet (blank rows in between are skipped by the page).
    const lines=Array.isArray(input.lines)&&input.lines.length===input.rows.length&&new Set(input.lines).size===input.lines.length&&input.lines.every((n:unknown)=>Number.isInteger(n)&&Number(n)>=2&&Number(n)<=10000)?input.lines:null;
    for (const [index, raw] of input.rows.entries()) {
      const line=lines?lines[index]:index+2;const problems:string[]=[];
      if (!raw || typeof raw!=='object' || Array.isArray(raw)) {errors.push({row:line,reason:'Invalid row format'});continue;}
      const get=(f:string,n=160)=>clean(raw[f],n);
      const ref=get('Source Reference',64).toUpperCase(),first=get('First Name',90),last=get('Surname',90),
        mail=get('Email',254).toLowerCase(),phone=get('Phone',40),intakeName=get('Intake',130).toLowerCase(),note=get('Registration Note',350),
        dob=get('Date of Birth',20),gender=get('Gender',32);
      const codes=get('Course Codes',300).toUpperCase().split(/[,;|\s]+/).filter(Boolean);
      if(!/^[A-Z0-9][A-Z0-9/_-]{2,63}$/.test(ref))problems.push('Source Reference must contain 3–64 letters/numbers/-/_');
      if(!first||!last)problems.push('First Name and Surname required');
      if(!emailPattern.test(mail)||mail.length>254)problems.push('Valid Email required for a student portal invitation');
      if(!/^[+0-9() .-]{7,25}$/.test(phone))problems.push('Valid Phone required');
      if(seenRef.has(ref))problems.push('Duplicate paper Source Reference in this spreadsheet');seenRef.add(ref);
      const matching=byIntake.get(intakeName)||[];
      if(matching.length!==1)problems.push('Intake must match exactly one existing intake label or ID');
      if(!codes.length||codes.length>10||new Set(codes).size!==codes.length)problems.push('Choose 1–10 unique Course Codes');
      for(const code of codes){const c=byCode.get(code);if(!c||c.workflow_status!=='published'||!c.is_active)problems.push(`Course ${code} is not published`);}
      if(dob&&!/^\d{4}-\d{2}-\d{2}$/.test(dob))problems.push('Date of Birth must be YYYY-MM-DD');
      if(gender&&!['Male','Female','Other','Prefer not to say'].includes(gender))problems.push('Unrecognized Gender; use the template dropdown');
      if(Object.values(raw).some(v=>typeof v==='string'&&/^\s*=/.test(v)))problems.push('Spreadsheet formulas are not permitted');
      if(problems.length){errors.push({row:line,name:(first+' '+last).trim(),reason:problems.join('; ')+'.'});continue;}
      rows.push({row_number:line,source_reference:ref,email:mail,data:{
        first_name:first,surname:last,email:mail,phone,intake_id:matching[0].id,course_codes:codes,
        ...(dob?{date_of_birth:dob}:{}),...(gender?{gender}:{}),note
      }});
    }
    const warnings: {row:number;name:string;reason:string}[]=[];
    // My own earlier previews that were never confirmed are replaced by this one, so correcting a file and uploading it again works.
    const replaced = new Set<string>();
    let sameFile: any = null;
    const checksum=await hexDigest(rows.map(r=>[r.source_reference,r.email,r.data]));
    if(rows.length){
      if(!errors.length){
        const {data,error}=await db.from('manual_import_batches').select('id,status,created_at').eq('created_by',auth.id).eq('checksum',checksum).maybeSingle();
        if(error)return fail('Could not check earlier uploads',503);
        sameFile=data;
        if(sameFile&&sameFile.status!=='validated')return json({ready:false,total:input.rows.length,valid:0,duplicateUpload:true,errors:[{row:0,reason:
          sameFile.status==='completed'?`This same file was already imported on ${String(sameFile.created_at).slice(0,10)}. Nothing was added again.`:'This same file was already started. Press View recent import batches and continue it there.'}]});
      }
      const emails=rows.map(r=>r.email),refs=rows.map(r=>r.source_reference);
      const [m,s,st]=await Promise.all([
        db.rpc('bulk_registration_matches',{p_rows:rows,p_batch:null}),
        db.from('manual_registration_sources').select('source_reference').in('source_reference',refs),
        db.from('manual_import_rows').select('email,batch_id,manual_import_batches!inner(created_by,status)').in('email',emails).in('status',['validated','invited','failed'])
      ]);
      if(m.error||s.error||st.error)return fail('Could not check existing student identities and paper references',503);
      const priorRefs=new Set((s.data||[]).map(x=>x.source_reference)),pendingEmails=new Set<string>();
      for(const x of (st.data||[]) as any[]){
        const batch=Array.isArray(x.manual_import_batches)?x.manual_import_batches[0]:x.manual_import_batches;
        if(batch?.created_by===auth.id&&batch?.status==='validated')replaced.add(x.batch_id);else pendingEmails.add(x.email);
      }
      const names=new Map(rows.map(r=>[r.row_number,r.data.first_name+' '+r.data.surname]));
      for(const x of (m.data||[]) as any[])(x.kind==='block'?errors:warnings).push({row:x.row,name:names.get(x.row)||'',reason:x.reason});
      for(const r of rows){
        const name=names.get(r.row_number);
        if(priorRefs.has(r.source_reference))errors.push({row:r.row_number,name,reason:'This paper Source Reference was already imported.'});
        if(pendingEmails.has(r.email))errors.push({row:r.row_number,name,reason:'This email is waiting in another upload that is not finished.'});
      }
    }
    if(errors.length){
      const byRow=new Map<number,{row:number;name?:string;reason:string}>();
      for(const e of errors){const had=byRow.get(e.row);if(had)had.reason+=' '+e.reason;else byRow.set(e.row,{...e});}
      const list=[...byRow.values()].sort((a,b)=>a.row-b.row);
      return json({ready:false,total:input.rows.length,valid:input.rows.length-list.length,errors:list.slice(0,100)});
    }
    const preview=rows.slice(0,10).map(r=>({row:r.row_number,source:r.source_reference,name:r.data.first_name+' '+r.data.surname,courses:r.data.course_codes.join(', ')}));
    if(sameFile)return json({ready:true,batchId:sameFile.id,total:rows.length,valid:rows.length,status:sameFile.status,duplicateUpload:true,errors:[],warnings,preview});
    const {data:recent,error:quotaErr}=await db.from('manual_import_batches').select('row_count').eq('created_by',auth.id).gte('created_at',new Date(Date.now()-24*3600*1000).toISOString());
    if(quotaErr)return fail('Import quota verification is unavailable',503);
    if((recent||[]).reduce((sum,b)=>sum+Number(b.row_count||0),0)+rows.length>500)return fail('Daily import limit reached (500 rows per officer). Try again tomorrow.',429);
    const {data:batch,error:batchErr}=await db.from('manual_import_batches').insert({created_by:auth.id,file_name:clean(input.fileName,140)||'manual-registrations.xlsx',checksum,row_count:rows.length}).select('id').single();
    if(batchErr||!batch)return fail('Unable to stage import for review',500);
    const {error:rowErr}=await db.from('manual_import_rows').insert(rows.map(r=>({...r,batch_id:batch.id})));
    if(rowErr){await db.from('manual_import_batches').delete().eq('id',batch.id);return fail('Unable to stage application rows',500);}
    if(replaced.size)await db.from('manual_import_batches').delete().in('id',[...replaced]).eq('created_by',auth.id).eq('status','validated');
    return json({ready:true,batchId:batch.id,total:rows.length,valid:rows.length,errors:[],warnings,preview});
  }

  if(input.action==='commit'){
    const batchId=clean(input.batchId,40);
    if(!UUID.test(batchId)||input.confirm!==true)return fail('You must confirm the validated import');
    const {data:batch,error:batchErr}=await db.from('manual_import_batches').select('*').eq('id',batchId).eq('created_by',auth.id).maybeSingle();
    if(batchErr||!batch)return fail('Import batch not found',404);
    if(batch.status==='completed')return json({status:'completed',message:'This batch was already imported.',imported:batch.row_count,failed:0});
    if(!['validated','partial'].includes(batch.status))return fail('This batch is already processing. Please retry after a failed or completed attempt.',409);
    const {data:entries,error:rowsErr}=await db.from('manual_import_rows').select('*').eq('batch_id',batchId).order('row_number');
    if(rowsErr||!entries)return fail('Unable to retrieve staged application rows',503);
    // Someone may have registered since the preview, so the same check runs again right before anything is created.
    const {data:found,error:foundErr}=await db.rpc('bulk_registration_matches',{p_rows:entries.map(x=>({row_number:x.row_number,email:x.email,data:x.data})),p_batch:batchId});
    if(foundErr)return fail('Could not check existing students. Nothing was imported.',503);
    const waiting=new Map(entries.filter(x=>x.status!=='imported'&&!x.invited_user_id).map(x=>[x.row_number,x.data.first_name+' '+x.data.surname]));
    const matches=((found||[]) as any[]).filter(x=>waiting.has(x.row)),blocked=new Map(matches.filter(x=>x.kind==='block').map(x=>[x.row,x.reason]));
    const doubtful=matches.filter(x=>x.kind==='confirm').map(x=>({row:x.row,name:waiting.get(x.row),reason:x.reason}));
    const agreed=new Set((Array.isArray(input.different)?input.different:[]).map(Number));
    if(doubtful.some(x=>!agreed.has(x.row)))return json({status:'review',warnings:doubtful,imported:entries.filter(x=>x.status==='imported').length,failed:0,pending:0,errors:[]});
    const {data:locked,error:lockErr}=await db.from('manual_import_batches').update({status:'processing',updated_at:new Date().toISOString()}).eq('id',batch.id).eq('status',batch.status).select('id').maybeSingle();
    if(lockErr||!locked)return fail('Another import is already processing',409);
    if(batch.status==='validated'&&doubtful.length)await db.from('audit_log').insert({actor:auth.id,action:'manual_application.duplicates_confirmed',target:batchId,note:('Confirmed as different people: '+doubtful.map(x=>`row ${x.row} ${x.name}: ${x.reason}`).join(' | ')).slice(0,2000)});
    const {data:current,error:currentErr}=await db.from('manual_import_rows').select('*').eq('batch_id',batchId).order('row_number');
    if(currentErr||!current){await db.from('manual_import_batches').update({status:'partial'}).eq('id',batchId).eq('status','processing');return fail('Unable to retrieve staged application rows',503);}
    const failures: {row:number;reason:string}[]=[];
    const unfinished=current.filter(x=>x.status==='validated'||x.status==='invited');
    const selected=(unfinished.length?unfinished:current.filter(x=>x.status==='failed')).slice(0,15);
    for(const row of selected){
      let uid=row.invited_user_id;
      try{
        if(!uid){
          if(blocked.has(row.row_number))throw new Error('Not created. '+blocked.get(row.row_number));
          // The account stays locked until the import below gives the registration ID, which is then the first password.
          const {data:invite,error:inviteErr}=await db.auth.admin.createUser({email:row.email,email_confirm:true,
            user_metadata:{full_name:row.data.first_name+' '+row.data.surname,phone:row.data.phone,manual_import:true}
          });
          if(inviteErr||!invite.user)throw new Error('Could not create the student account. Check whether this email already has an account.');
          uid=invite.user.id;
          const {error:pwErr}=await db.rpc('student_set_temporary_password',{p_user:uid});
          if(pwErr)throw new Error('The account was created but it could not be locked for first use. Retry this row.');
          const {error:saveErr}=await db.from('manual_import_rows').update({invited_user_id:uid,status:'invited',updated_at:new Date().toISOString()}).eq('id',row.id);
          if(saveErr)throw new Error('Account invitation was sent but staging could not be updated. Contact support before retrying.');
        }
        const {error:writeErr}=await db.rpc('ahct_import_application_row',{p_batch:batchId,p_row:row.row_number,p_user:uid,p_actor:auth.id});
        if(writeErr)throw new Error(writeErr.message);
      }catch(err){
        const message=(err instanceof Error?err.message:'Import failed').slice(0,280);
        await db.from('manual_import_rows').update({status:'failed',error_message:message,updated_at:new Date().toISOString()}).eq('id',row.id);
        failures.push({row:row.row_number,reason:message});
      }
      await db.from('manual_import_batches').update({updated_at:new Date().toISOString()}).eq('id',batchId).eq('status','processing');
    }
    const {data:summary}=await db.from('manual_import_rows').select('row_number,status,error_message').eq('batch_id',batchId);
    const imported=(summary||[]).filter(x=>x.status==='imported').length;
    const failed=(summary||[]).filter(x=>x.status==='failed').length;
    const pending=(summary||[]).filter(x=>['validated','invited'].includes(x.status)).length;
    await db.from('manual_import_batches').update({status:(failed||pending)?'partial':'completed',updated_at:new Date().toISOString()}).eq('id',batchId);
    // The list the office gives to students: each one signs in with the email address and the registration ID.
    const users=(await db.from('manual_import_rows').select('invited_user_id').eq('batch_id',batchId).eq('status','imported').not('invited_user_id','is',null)).data||[];
    const {data:issued}=users.length?await db.from('applications').select('student_id,user_id,profiles!applications_user_id_fkey(full_name,email)').in('user_id',users.map(x=>x.invited_user_id)).not('student_id','is',null).order('student_id'):{data:[]};
    const students=((issued||[]) as any[]).map(a=>({name:a.profiles?.full_name||'',email:a.profiles?.email||'',student_id:a.student_id}));
    return json({status:(failed||pending)?'partial':'completed',imported,failed,pending,students,errors:(summary||[]).filter(x=>x.status==='failed').map(x=>({row:x.row_number,reason:x.error_message||'Failed'}))});
  }
  return fail('Choose preview or commit');
}));

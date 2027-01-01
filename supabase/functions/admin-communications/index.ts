// Administrator-only WhatsApp configuration and campaign queueing.
// Browser code never reads or writes provider secrets or recipient phone values.
import { admin, json, safe, userFrom, withinRateLimit } from "../_shared/lib.ts";
import { decryptText, encryptText } from "../_shared/crypto.ts";
import { fillTemplate, maskPhone, meta, META_VERSION, normalizeTemplateLanguage, normalizeTemplateName, normalizeWhatsAppE164, readTemplates, type Template, templatePayload } from "../_shared/whatsapp.ts";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const clean=(value:unknown,max=500)=>String(value??"").trim().slice(0,max);

/** A reason that the administrator should read. Anything else stays in the log. */
class Told extends Error {}

async function requireAdministrator(req:Request) {
  const user=await userFrom(req); if(!user) return null;
  const db=admin();
  const {data:staff}=await db.from("staff").select("id,full_name,role,status").eq("id",user.id).maybeSingle();
  if(staff?.status!=="approved"||staff.role!=="administrator") return null;
  return {user,staff,db};
}
function secretHint(value:string){return value?"••••"+value.slice(-4):null;}
function sanitizeProvider(row:any){
  if(!row)return {configured:false,enabled:false};
  return {configured:true,enabled:!!row.enabled,provider_kind:"meta_cloud",graph_version:row.graph_version,
    phone_number_id:row.phone_number_id||"",business_account_id:row.business_account_id||"",
    number_label:row.number_label||"",checked_at:row.checked_at||null,
    chatbot_enabled:row.chatbot_enabled!==false,chatbot_handoff_text:row.chatbot_handoff_text||"",
    secret_hints:row.secret_hints||{},updated_at:row.updated_at||null};
}

async function overview(db:any) {
  const [{data:settings},{data:apps},{data:staffRows},{data:campaigns},{data:handoffRows}]=await Promise.all([
    db.from("whatsapp_provider_settings").select("*").eq("id",true).maybeSingle(),
    db.from("applications").select("user_id,student_id,created_at").order("created_at",{ascending:false}).limit(1000),
    db.from("staff").select("id,full_name,status,whatsapp_e164,whatsapp_opt_in_at").order("full_name").limit(500),
    db.from("whatsapp_campaigns").select("id,subject,template_name,template_language,status,recipient_count,created_at,queued_at,completed_at").order("created_at",{ascending:false}).limit(20),
    db.from("whatsapp_conversations").select("id,user_id,phone_e164,status,last_inbound_at,handoff_requested_at,updated_at").eq("status","handoff").order("handoff_requested_at",{ascending:false}).limit(30)
  ]);
  const ids=[...new Set([...(apps||[]).map((a:any)=>a.user_id),...(handoffRows||[]).map((h:any)=>h.user_id)].filter(Boolean))];
  const [{data:profiles},{data:preferences}]=await Promise.all([
    ids.length?db.from("profiles").select("id,full_name,whatsapp_e164,whatsapp_opt_in_at").in("id",ids):Promise.resolve({data:[]}),
    ids.length?db.from("communication_preferences").select("user_id,whatsapp_enabled").in("user_id",ids):Promise.resolve({data:[]})
  ]);
  const preferenceMap=new Map((preferences||[]).map((p:any)=>[p.user_id,p.whatsapp_enabled===true]));
  const latest=new Map<string,any>(); for(const app of apps||[]){if(!latest.has(app.user_id))latest.set(app.user_id,app);}
  const students=[...(profiles||[])].map((p:any)=>({id:p.id,kind:"student",label:p.full_name||latest.get(p.id)?.student_id||"Student",reference:latest.get(p.id)?.student_id||"",whatsapp_available:!!p.whatsapp_e164&&!!p.whatsapp_opt_in_at&&preferenceMap.get(p.id)===true,phone_hint:maskPhone(p.whatsapp_e164)})).sort((a,b)=>a.label.localeCompare(b.label));
  const staffTargets=(staffRows||[]).filter((s:any)=>s.status==="approved").map((s:any)=>({id:s.id,kind:"staff",label:s.full_name||"Staff member",reference:"Staff",whatsapp_available:!!s.whatsapp_e164&&!!s.whatsapp_opt_in_at,phone_hint:maskPhone(s.whatsapp_e164)}));
  const handoffIds=(handoffRows||[]).map((h:any)=>h.id);
  const {data:messages}=handoffIds.length?await db.from("whatsapp_messages").select("conversation_id,body,created_at").in("conversation_id",handoffIds).eq("direction","inbound").order("created_at",{ascending:false}).limit(100):{data:[]};
  const latestMessage=new Map<string,any>();for(const message of messages||[])if(!latestMessage.has(message.conversation_id))latestMessage.set(message.conversation_id,message);
  const profileName=new Map((profiles||[]).map((p:any)=>[p.id,p.full_name]));
  const handoffs=(handoffRows||[]).map((h:any)=>({id:h.id,user_id:h.user_id,name:profileName.get(h.user_id)||"WhatsApp contact",phone_hint:maskPhone(h.phone_e164),last_inbound_at:h.last_inbound_at,handoff_requested_at:h.handoff_requested_at,last_message:clean(latestMessage.get(h.id)?.body,700)}));
  const campaignIds=(campaigns||[]).map((c:any)=>c.id),{data:results}=campaignIds.length?await db.from("whatsapp_campaign_recipients").select("campaign_id,status,last_error").in("campaign_id",campaignIds).limit(5000):{data:[]};
  const listed=(campaigns||[]).map((c:any)=>{const mine=(results||[]).filter((x:any)=>x.campaign_id===c.id),counts:Record<string,number>={};for(const x of mine)counts[x.status]=(counts[x.status]||0)+1;return {...c,counts,problem:mine.find((x:any)=>x.status==="failed"&&x.last_error)?.last_error||null};});
  return {provider:sanitizeProvider(settings),recipients:{students,staff:staffTargets},campaigns:listed,handoffs};
}

/** Reads the saved connection. The token stays on the server. */
async function connection(db:any) {
  const {data,error}=await db.from("whatsapp_provider_settings").select("*").eq("id",true).maybeSingle();
  if(error) throw new Told("The WhatsApp settings could not be read. Try again.");
  if(!data?.access_token_enc||!data.phone_number_id||!data.business_account_id) throw new Told("Connect WhatsApp first.");
  let token=""; try { token=await decryptText(data.access_token_enc); } catch { throw new Told("The saved access token cannot be read any more. Enter it again."); }
  return {row:data,token};
}
async function templates(db:any) {
  const c=await connection(db);
  return readTemplates((await meta(c.token,encodeURIComponent(c.row.business_account_id)+"/message_templates?fields=name,language,status,category,components&limit=200")).data);
}
async function pick(db:any, body:any):Promise<Template> {
  const name=normalizeTemplateName(body.template_name),language=normalizeTemplateLanguage(body.template_language);
  if(!name||!language) throw new Told("Choose a template.");
  const t=(await templates(db)).find((x)=>x.name===name&&x.language===language);
  if(!t) throw new Told("Meta has no template with this name and language."); if(!t.ok) throw new Told("This template cannot be sent: "+t.why+".");
  return t;
}
/** Nothing is saved unless Meta accepts the token, the app secret, the account and the number together. */
async function saveProvider(db:any, actor:any, body:any) {
  if(body.provider_kind&&body.provider_kind!=="meta_cloud") throw new Told("This release supports the Meta WhatsApp Cloud API only.");
  const phoneNumberId=clean(body.phone_number_id,40),businessAccountId=clean(body.business_account_id,40);
  if(!/^\d{5,40}$/.test(phoneNumberId)) throw new Told("Enter the phone number ID. It has digits only, and is not the phone number.");
  if(!/^\d{5,40}$/.test(businessAccountId)) throw new Told("Enter the WhatsApp Business Account ID. It has digits only.");
  const handoff=clean(body.chatbot_handoff_text,500)||"Thank you. A member of the AH Consult team will respond during office hours.";
  const {data:current,error:readError}=await db.from("whatsapp_provider_settings").select("*").eq("id",true).maybeSingle();
  if(readError) throw new Told("The WhatsApp settings could not be read. Try again.");
  const secrets=body.secrets&&typeof body.secrets==="object"?body.secrets:{};
  const next:any={id:true,provider_kind:"meta_cloud",enabled:true,graph_version:META_VERSION,phone_number_id:phoneNumberId,business_account_id:businessAccountId,endpoint_url:null,chatbot_enabled:body.chatbot_enabled!==false,chatbot_handoff_text:handoff,updated_at:new Date().toISOString(),updated_by:actor.id,
    access_token_enc:current?.access_token_enc||null,app_secret_enc:current?.app_secret_enc||null,verify_token_enc:current?.verify_token_enc||null};
  for(const [input,column] of [["access_token","access_token_enc"],["app_secret","app_secret_enc"],["verify_token","verify_token_enc"]] as const){
    const value=clean(secrets[input],2000); if(value) next[column]=await encryptText(value);
  }
  if(!next.access_token_enc) throw new Told("Enter the access token."); if(!next.app_secret_enc) throw new Told("Enter the app secret."); if(!next.verify_token_enc) throw new Told("Choose a verify token. Any words of your own will do.");
  let token="",appSecret="",verify="";
  try { token=await decryptText(next.access_token_enc); appSecret=await decryptText(next.app_secret_enc); verify=await decryptText(next.verify_token_enc); }
  catch { throw new Told("Stored WhatsApp secrets cannot be read with the current encryption key. Re-enter all three secrets."); }
  // Meta checks the app secret with this signature of the token.
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(appSecret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const proof=[...new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(token)))].map((x)=>x.toString(16).padStart(2,"0")).join("");
  const numbers=(await meta(token,businessAccountId+"/phone_numbers?fields=id,display_phone_number,verified_name&limit=100&appsecret_proof="+proof)).data||[];
  const mine=numbers.find((n:any)=>String(n.id)===phoneNumberId); if(!mine) throw new Told("This phone number ID is not in that WhatsApp Business Account. Copy both from the same page in Meta.");
  // Without this, Meta does not pass replies on to the portal.
  await meta(token,businessAccountId+"/subscribed_apps",{});
  next.number_label=clean([mine.verified_name,mine.display_phone_number].filter(Boolean).join(", "),200)||null; next.checked_at=new Date().toISOString();
  next.secret_hints={access_token:secretHint(token),app_secret:secretHint(appSecret),verify_token:secretHint(verify)};
  const worker=await db.from("communication_worker_key").upsert({id:true,url:(Deno.env.get("SUPABASE_URL")??"").replace(/\/$/,"")+"/functions/v1/communication-worker"}); if(worker.error) throw new Told("Could not save WhatsApp settings.");
  const {data,error}=await db.from("whatsapp_provider_settings").upsert(next,{onConflict:"id"}).select("*").single();
  if(error) throw new Told("Could not save WhatsApp settings.");
  await db.from("audit_log").insert({actor:actor.id,actor_name:actor.full_name,action:"whatsapp.provider_saved",target:"meta_cloud",note:"Checked with Meta and turned on"});
  return sanitizeProvider(data);
}
/** Off: nothing more is sent, and what still waits is cancelled. */
async function stopProvider(db:any, actor:any) {
  const {data,error}=await db.from("whatsapp_provider_settings").update({enabled:false,updated_at:new Date().toISOString(),updated_by:actor.id}).eq("id",true).select("*").maybeSingle();
  if(error) throw new Told("WhatsApp could not be turned off. Try again.");
  const jobs=await db.from("communication_outbox").update({status:"cancelled"}).eq("channel","whatsapp").eq("status","queued").select("id"); if(jobs.error) throw new Told("WhatsApp is off, but waiting messages could not be cancelled. Try again.");
  const left=await db.from("whatsapp_campaign_recipients").update({status:"cancelled",updated_at:new Date().toISOString()}).eq("status","queued").select("campaign_id");
  for(const id of new Set((left.data||[]).map((x:any)=>x.campaign_id))) await db.rpc("ahct_refresh_whatsapp_campaign_status",{p_campaign:id});
  await db.from("audit_log").insert({actor:actor.id,actor_name:actor.full_name,action:"whatsapp.provider_stopped",target:"meta_cloud",note:(jobs.data||[]).length+" waiting message(s) cancelled"});
  return sanitizeProvider(data);
}
/** One message to the administrator's own number, sent at once so that the answer is known. */
async function sendTest(db:any, actor:any, body:any) {
  const phone=normalizeWhatsAppE164(body.phone); if(!phone) throw new Told("Enter your WhatsApp number, for example 08012345678.");
  if(!await withinRateLimit(db,"whatsapp-test:"+actor.id,10,900)) throw new Told("Too many tests. Wait 15 minutes and try again.");
  const t=await pick(db,body),filled=fillTemplate(t,body.values,actor.full_name||"there"); if(!filled) throw new Told("Fill in every blank of the template.");
  const c=await connection(db); await meta(c.token,encodeURIComponent(c.row.phone_number_id)+"/messages",templatePayload(phone.slice(1),t.name,t.language,filled.params));
  await db.from("audit_log").insert({actor:actor.id,actor_name:actor.full_name,action:"whatsapp.test_sent",target:t.name,note:"To "+maskPhone(phone)});
  return {ok:true,to:maskPhone(phone)};
}

async function resolveRecipients(db:any, targets:any[]) {
  const cleanTargets=targets.filter(t=>t&&UUID.test(String(t.id||""))&&["student","staff"].includes(t.kind)).slice(0,500);
  if(!cleanTargets.length) throw new Told("Select at least one recipient with an opted-in WhatsApp number.");
  const students=[...new Set(cleanTargets.filter(t=>t.kind==="student").map(t=>String(t.id)))],staffIds=[...new Set(cleanTargets.filter(t=>t.kind==="staff").map(t=>String(t.id)))];
  const [profilesResult,staffResult,preferencesResult]=await Promise.all([
    students.length?db.from("profiles").select("id,full_name,whatsapp_e164,whatsapp_opt_in_at").in("id",students):Promise.resolve({data:[]}),
    staffIds.length?db.from("staff").select("id,full_name,whatsapp_e164,whatsapp_opt_in_at,status").in("id",staffIds):Promise.resolve({data:[]}),
    students.length?db.from("communication_preferences").select("user_id,whatsapp_enabled").in("user_id",students):Promise.resolve({data:[]})
  ]);
  const preferences=new Map((preferencesResult.data||[]).map((p:any)=>[p.user_id,p.whatsapp_enabled===true]));
  const out:any[]=[]; const phoneSeen=new Set<string>();
  for(const profile of profilesResult.data||[]){const phone=normalizeWhatsAppE164(profile.whatsapp_e164);if(phone&&profile.whatsapp_opt_in_at&&preferences.get(profile.id)===true&&!phoneSeen.has(phone)){phoneSeen.add(phone);out.push({user_id:profile.id,recipient_kind:"student",recipient_name:clean(profile.full_name||"Student",160),phone_e164:phone});}}
  for(const staff of staffResult.data||[]){const phone=normalizeWhatsAppE164(staff.whatsapp_e164);if(phone&&staff.whatsapp_opt_in_at&&staff.status==="approved"&&!phoneSeen.has(phone)){phoneSeen.add(phone);out.push({user_id:staff.id,recipient_kind:"staff",recipient_name:clean(staff.full_name||"Staff member",160),phone_e164:phone});}}
  if(!out.length) throw new Told("None of the selected recipients has an opted-in WhatsApp number.");
  return out;
}

async function queueCampaign(db:any, actor:any, body:any) {
  const provider=await db.from("whatsapp_provider_settings").select("enabled").eq("id",true).maybeSingle();
  if(!provider.data?.enabled) throw new Told("WhatsApp is off. Turn it on first.");
  const allowed=await db.rpc("communication_channel_allowed",{p_channel:"whatsapp"}); if(allowed.data!==true) throw new Told("WhatsApp messages are switched off under Communication channels. Tick them there first.");
  const t=await pick(db,body),templateName=t.name,templateLanguage=t.language;
  if(!fillTemplate(t,body.values,"there")) throw new Told("Fill in every blank of the template.");
  const recipients=await resolveRecipients(db,Array.isArray(body.targets)?body.targets:[]);
  const subject=clean(body.subject,140),preview=clean(t.text,700);
  const {data:campaign,error:campaignError}=await db.from("whatsapp_campaigns").insert({created_by:actor.id,subject:subject||null,template_name:templateName,template_language:templateLanguage,message_preview:preview||null,status:"preparing",recipient_count:recipients.length,metadata:{source:"admin_dashboard",template_only:true}}).select("id").single();
  if(campaignError||!campaign) throw new Told("Could not create the campaign record.");
  // Register recipients before the outbox jobs are visible to the worker. This
  // preserves the campaign ledger even when a fast worker claims a new job
  // immediately after insertion.
  const recipientRows=recipients.map(r=>({campaign_id:campaign.id,user_id:r.user_id,recipient_kind:r.recipient_kind,recipient_name:r.recipient_name,phone_e164:r.phone_e164,status:"queued"}));
  const {error:recipientError}=await db.from("whatsapp_campaign_recipients").insert(recipientRows);
  if(recipientError){await db.from("whatsapp_campaigns").update({status:"failed",completed_at:new Date().toISOString()}).eq("id",campaign.id);throw new Told("Could not register campaign recipients.");}
  const outboxRows=recipients.map(r=>{const filled=fillTemplate(t,body.values,r.recipient_name)!;return {user_id:r.user_id,channel:"whatsapp",recipient:r.phone_e164,subject:subject||null,message:filled.text.slice(0,4096),metadata:{message_mode:"template",template_params:filled.params,template_name:templateName,template_language:templateLanguage,campaign_id:campaign.id,recipient_kind:r.recipient_kind,initiated_by:actor.id}};});
  const {data:outbox,error:outboxError}=await db.from("communication_outbox").insert(outboxRows).select("id,user_id,recipient");
  if(outboxError||!outbox?.length){await db.from("whatsapp_campaign_recipients").update({status:"failed",last_error:"Campaign delivery jobs could not be queued",updated_at:new Date().toISOString()}).eq("campaign_id",campaign.id);await db.from("whatsapp_campaigns").update({status:"failed",completed_at:new Date().toISOString()}).eq("id",campaign.id);throw new Told("Could not queue WhatsApp delivery jobs.");}
  const links=await Promise.all(outbox.map((row:any)=>db.from("whatsapp_campaign_recipients").update({communication_id:row.id,updated_at:new Date().toISOString()}).eq("campaign_id",campaign.id).eq("phone_e164",row.recipient).select("id")));
  if(links.some((result:any)=>result.error||!(result.data||[]).length)){
    await db.from("communication_outbox").update({status:"cancelled",last_error:"Campaign recipient linkage failed"}).in("id",outbox.map((x:any)=>x.id)).in("status",["queued","failed"]);
    await db.from("whatsapp_campaign_recipients").update({status:"failed",last_error:"Campaign recipient linkage failed",updated_at:new Date().toISOString()}).eq("campaign_id",campaign.id).eq("status","queued");
    await db.from("whatsapp_campaigns").update({status:"failed",completed_at:new Date().toISOString()}).eq("id",campaign.id);
    throw new Told("Could not link WhatsApp delivery jobs to the campaign ledger.");
  }
  await db.from("whatsapp_campaigns").update({queued_at:new Date().toISOString()}).eq("id",campaign.id);
  const {error:refreshError}=await db.rpc("ahct_refresh_whatsapp_campaign_status",{p_campaign:campaign.id});
  if(refreshError){
    // The jobs are already durable; do not make the caller retry and create a
    // second campaign solely because the non-critical summary refresh failed.
    console.error("WhatsApp campaign summary refresh failed",refreshError.name||"unknown");
    await db.from("whatsapp_campaigns").update({status:"queued"}).eq("id",campaign.id);
  }
  await db.from("audit_log").insert({actor:actor.id,actor_name:actor.full_name,action:"whatsapp.campaign_queued",target:campaign.id,note:"Template "+templateName+"; "+recipients.length+" opted-in recipient(s)"});
  return {campaign_id:campaign.id,queued:recipients.length,template_name:templateName};
}

async function handle(req:Request):Promise<Response> {
  if(req.method!=="POST") return json({error:"POST required"},405);
  const context=await requireAdministrator(req); if(!context) return json({error:"Administrator access required"},403);
  const body=await req.json().catch(()=>({})); const action=String(body.action||"overview");
  if(action==="overview") return json(await overview(context.db));
  if(action==="templates") return json({templates:await templates(context.db)});
  if(action==="send_test") return json(await sendTest(context.db,context.staff,body));
  if(action==="stop_provider") return json({provider:await stopProvider(context.db,context.staff)});
  if(action==="save_provider") return json({provider:await saveProvider(context.db,context.staff,body)});
  if(action==="queue_campaign") return json(await queueCampaign(context.db,context.staff,body),201);
  if(action==="cancel_campaign") {
    const id=String(body.campaign_id||"");if(!UUID.test(id))return json({error:"Valid campaign ID required"},400);
    const {data:rows}=await context.db.from("whatsapp_campaign_recipients").select("communication_id").eq("campaign_id",id).in("status",["queued"]);
    const jobIds=(rows||[]).map((r:any)=>r.communication_id).filter(Boolean);
    if(jobIds.length) await context.db.from("communication_outbox").update({status:"cancelled",last_error:"Cancelled by administrator"}).in("id",jobIds).in("status",["queued","failed"]);
    await context.db.from("whatsapp_campaign_recipients").update({status:"cancelled",updated_at:new Date().toISOString()}).eq("campaign_id",id).eq("status","queued");
    await context.db.from("whatsapp_campaigns").update({status:"cancelled",completed_at:new Date().toISOString()}).eq("id",id);
    await context.db.from("audit_log").insert({actor:context.staff.id,actor_name:context.staff.full_name,action:"whatsapp.campaign_cancelled",target:id});
    return json({ok:true});
  }
  if(action==="send_handoff_reply") {
    const id=String(body.conversation_id||"");const message=clean(body.message,1000);
    if(!UUID.test(id)||message.length<2) return json({error:"Select a handoff and enter a concise reply."},400);
    const {data:conversation,error}=await context.db.from("whatsapp_conversations").select("id,user_id,phone_e164,status,last_inbound_at").eq("id",id).maybeSingle();
    if(error||!conversation||conversation.status!=="handoff") return json({error:"This support conversation is no longer awaiting handoff."},409);
    const inbound=conversation.last_inbound_at?new Date(conversation.last_inbound_at).getTime():0;
    if(!Number.isFinite(inbound)||Date.now()-inbound>24*60*60*1000) return json({error:"The 24-hour customer-service window has closed. Send an approved template campaign instead."},409);
    const {error:queueError}=await context.db.from("communication_outbox").insert({user_id:conversation.user_id,channel:"whatsapp",recipient:conversation.phone_e164,subject:"AH Student Hub",message,metadata:{message_mode:"text",conversation_id:conversation.id,recipient_kind:"student",handoff_reply:true,initiated_by:context.staff.id}});
    if(queueError) return json({error:"Could not queue the support reply."},500);
    await context.db.from("whatsapp_conversations").update({updated_at:new Date().toISOString()}).eq("id",id);
    await context.db.from("audit_log").insert({actor:context.staff.id,actor_name:context.staff.full_name,action:"whatsapp.handoff_reply_queued",target:id,note:"Customer-service reply queued"});
    return json({ok:true});
  }
  if(action==="close_handoff") {
    const id=String(body.conversation_id||"");if(!UUID.test(id)) return json({error:"Valid conversation ID required"},400);
    const {error}=await context.db.from("whatsapp_conversations").update({status:"closed",updated_at:new Date().toISOString()}).eq("id",id).eq("status","handoff");
    if(error) return json({error:"Could not close the support handoff."},500);
    await context.db.from("audit_log").insert({actor:context.staff.id,actor_name:context.staff.full_name,action:"whatsapp.handoff_closed",target:id});
    return json({ok:true});
  }
  return json({error:"Unsupported action"},400);
}

Deno.serve(safe(async req=>{
  try { return await handle(req); }
  catch(e) { if(e instanceof Told||typeof (e as any)?.final==="boolean") return json({error:(e as Error).message},422); throw e; }
}));

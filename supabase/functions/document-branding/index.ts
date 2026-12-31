/** Native institutional identity profiles, including AH Consult vector stationery. All actions require a valid staff JWT. */
import {admin, safe, json, corsHeaders, userFrom} from '../_shared/lib.ts';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const allowedFields=['letterhead_name','organisation_name','registration_no','organisation_tagline','postal_address','phone','email','website','header_alignment','stationery_style'] as const;
const STATIONERY_STYLES=new Set(['native','ah_consult_diagonal','classic_frame','modern_band','executive_sidebar','minimal_corner']);
const ACCENTS=new Set(['brand_orange','navy','emerald','burgundy','charcoal','royal_blue']);
const CONTACTS=new Set(['registration_no','organisation_tagline','postal_address','phone','email','website']);
const textField=(v:unknown,max:number):string=>{
 if(typeof v!=='string') throw Error('Invalid identity field');
 const str=v.trim();
 if(str.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(str))throw Error('Text exceeds limit or contains invalid characters');
 return str;
};
const visible=(p:any)=>({id:p.id,label:p.label,status:p.status,is_default:p.is_default,revision:p.revision,
 letterhead_name:p.letterhead_name||'AH Student Hub',organisation_name:p.organisation_name,registration_no:p.registration_no||'',organisation_tagline:p.organisation_tagline,postal_address:p.postal_address,
 phone:p.phone,email:p.email,website:p.website,header_alignment:p.header_alignment,
 stationery_style:p.stationery_style||'ah_consult_diagonal',accent_color:p.accent_color||'brand_orange',show_watermark:p.show_watermark!==false,watermark_size:Number(p.watermark_size)||30,watermark_opacity:Number(p.watermark_opacity)||5,contact_size:Number(p.contact_size)||7,
 registration_align:p.registration_align||'auto',contact_align:p.contact_align||'auto',contact_layout:p.contact_layout||'together',contact_hidden:p.contact_hidden||[],has_logo:!!p.logo_path,has_watermark:!!p.watermark_path,
 updated_at:p.updated_at,deleted_at:p.deleted_at||null});
const failure=(message:string,status=422)=>json({error:message},status);
const parseId=(v:unknown)=>typeof v==='string'&&UUID.test(v)?v:null;

Deno.serve(safe(async(req)=>{
 if(!['GET','POST'].includes(req.method))return failure('Unsupported method',405);
 const user=await userFrom(req);if(!user)return failure('Sign in again to manage institutional identities.',401);
 const db=admin();// Asked together: the answer is used only once the account is known to be an administrator's.
 const [{data:staff,error:staffErr},{data:active,error:activeErr}]=await Promise.all([db.from('staff').select('role,status').eq('id',user.id).maybeSingle(),db.from('institution_document_identity').select('*').eq('id',true).maybeSingle()]);
 if(staffErr||staff?.role!=='administrator'||staff?.status!=='approved')return failure('An approved administrator account is required.',403);
 const profiles=db.from('institution_document_identity_profiles');
 if(activeErr||!active)return failure('Institutional identity unavailable. Apply database migration 040.',503);
 const removeOrphanedLogo=async(path:string)=>{
   // Delete storage bytes only when no saved identity uses the asset. Already
   // issued PDFs embed their own logo and remain separate immutable files.
   const [{data:remaining,error:lookupError},{data:live,error:liveError}]=await Promise.all([
     db.from('institution_document_identity_profiles').select('id').or(`logo_path.eq.${path},watermark_path.eq.${path}`).limit(1),
     db.from('institution_document_identity').select('logo_path,watermark_path').eq('id',true).maybeSingle()
   ]);
   if(!lookupError&&!liveError&&!remaining?.length&&live?.logo_path!==path&&live?.watermark_path!==path)
     await db.storage.from('institution-document-logos').remove([path]);
 };
 const putInUse=(id:string)=>db.rpc('ahct_publish_document_identity',{p_profile:id,p_actor:user.id});
 const params=new URL(req.url).searchParams;
 if(req.method==='GET'){
  if(params.has('logo')){
   const profileId=parseId(params.get('profile_id'));
   let logoPath=active.logo_path,logoMime=active.logo_mime;
   if(profileId){const {data:p,error}=await profiles.select('logo_path,logo_mime').eq('id',profileId).maybeSingle();
    if(error||!p)return failure('Identity profile not found.',404);
    logoPath=p.logo_path;logoMime=p.logo_mime;
   }
   if(!logoPath)return failure('No logo exists for this identity.',404);
   const {data,error}=await db.storage.from('institution-document-logos').download(logoPath);
   if(error||!data)return failure('The saved logo file is unavailable.',404);
   return new Response(await data.arrayBuffer(),{headers:{...corsHeaders(req),'Content-Type':logoMime||'image/png',
    'Cache-Control':'private,no-store','X-Content-Type-Options':'nosniff'}});
  }
  const {data:list,error}=await profiles.select('*').order('updated_at',{ascending:false}).limit(100);
  if(error)return failure('Identity profiles unavailable. Apply migration 041 and redeploy document-branding.',503);
  return json({identity:visible({...active,is_default:true}),profiles:(list||[]).map(visible),
    message:'The design in use is on every document, old and new.'});
 }
 let input:any={};const ct=req.headers.get('content-type')||'';
 if(ct.includes('multipart/form-data')){
  const form=await req.formData();const id=parseId(form.get('profile_id'));
  if(!id)return failure('Choose a saved draft before uploading its logo.');
  // The same steps for the logo and for a watermark of its own.
  const mark=form.get('kind')==='watermark',what=mark?'watermark':'logo';
  const file=form.get('logo');if(!(file instanceof File))return failure(`Choose a PNG or JPEG ${what}.`);
  if(file.size<100||file.size>1048576)return failure('The picture must be between 100 bytes and 1 MB.');
  const {data:profile,error:lookupError}=await profiles.select('*').eq('id',id).maybeSingle();
  if(lookupError||!profile)return failure('Identity profile not found.',404);
  if(profile.is_default)return failure('Save a draft identity before replacing its live logo.',409);
  const raw=new Uint8Array(await file.arrayBuffer());
  const png=raw.length>8&&[137,80,78,71,13,10,26,10].every((n,i)=>raw[i]===n);
  const jpg=raw.length>4&&raw[0]===255&&raw[1]===216&&raw[2]===255;
  const mime=png?'image/png':jpg?'image/jpeg':null;
  if(!mime||file.type!==mime)return failure('Only genuine PNG/JPEG pictures are accepted.');
  try{const {PDFDocument}=await import('npm:pdf-lib@1.17.1');const pdf=await PDFDocument.create();
   const img=png?await pdf.embedPng(raw):await pdf.embedJpg(raw);
   if(img.width<100||img.height<100||img.width/img.height<(mark?0.4:0.82)||img.width/img.height>5)
    return failure(mark?'Choose a watermark picture of at least 100 pixels that is not too tall or too wide.':'Use a compact logo rather than a full-page letterhead.');
  }catch{return failure('The image could not be read.');}
  const path=`${mark?'watermarks':'logos'}/${crypto.randomUUID()}.${png?'png':'jpg'}`;
  const {error:uploadErr}=await db.storage.from('institution-document-logos').upload(path,raw,{contentType:mime,upsert:false});
  if(uploadErr)return failure('The picture could not be uploaded.',503);
  const {data:savedLogo,error:editErr}=await profiles.update({...(mark?{watermark_path:path,watermark_mime:mime}:{logo_path:path,logo_mime:mime}),status:'draft',revision:profile.revision+1,
    updated_at:new Date().toISOString(),updated_by:user.id}).eq('id',id).eq('is_default',false).eq('revision',profile.revision).select('id').maybeSingle();
  if(editErr||!savedLogo){await db.storage.from('institution-document-logos').remove([path]);return failure('Identity changed before the upload completed. Refresh and try again.',409);}
  if(form.get('publish')==='true'){const {data:revision,error}=await putInUse(id);if(error)return failure('Unable to publish identity. '+error.message,503);return json({ok:true,revision,profile_id:id});}
  return json({ok:true,profile_id:id,message:'Picture saved to the draft. Publish the identity to use it on new documents.'});
 }
 if(!ct.includes('application/json'))return failure('Send identity settings as JSON or upload a logo.',415);
 try{input=await req.json();}catch{return failure('Malformed JSON.');}
 if(!input||Array.isArray(input)||typeof input!=='object')return failure('Invalid request body.');
 const action=input.action||'save';
 const profileId=parseId(input.profile_id);
 if(action==='save'){
  const raw:any={};
  for(const f of allowedFields)raw[f]=textField(f==='stationery_style'?(input[f]??'ah_consult_diagonal'):f==='letterhead_name'?String(input[f]??'AH Student Hub').replace(/\s+/g,' '):f==='registration_no'?(input[f]??''):input[f],({letterhead_name:40,registration_no:60,organisation_name:130,organisation_tagline:150,
   postal_address:300,phone:80,email:150,website:250,header_alignment:12,stationery_style:32} as any)[f]);
  raw.label=textField(input.label||'Document identity',100);
  if(raw.label.length<2||raw.organisation_name.length<3)return failure('Enter an identity label and official institution name.');
  if(raw.letterhead_name.length<2)return failure('Enter the letterhead name.');
  if(!['left','center'].includes(raw.header_alignment))return failure('Choose left or center alignment.');
  if(!STATIONERY_STYLES.has(raw.stationery_style))return failure('Choose one of the available document designs.');
  raw.accent_color=typeof input.accent_color==='string'&&ACCENTS.has(input.accent_color)?input.accent_color:'brand_orange';
  raw.show_watermark=input.show_watermark!==false;
  raw.watermark_size=input.watermark_size===undefined?30:Number(input.watermark_size);raw.watermark_opacity=input.watermark_opacity===undefined?5:Number(input.watermark_opacity);
  if(!Number.isInteger(raw.watermark_size)||raw.watermark_size<10||raw.watermark_size>100)return failure('Choose a size from 10% to 100% for the faint logo.');
  if(!Number.isInteger(raw.watermark_opacity)||raw.watermark_opacity<1||raw.watermark_opacity>25)return failure('Choose from 1% to 25% for how strong the faint logo is.');
  raw.contact_size=input.contact_size===undefined?7:Number(input.contact_size);
  if(![6,7,8,9,10].includes(raw.contact_size))return failure('Choose one of the sizes for the contact details.');
  raw.registration_align=input.registration_align??'auto';raw.contact_align=input.contact_align??'auto';raw.contact_layout=input.contact_layout??'together';raw.contact_hidden=input.contact_hidden??[];
  if(!['auto','top_left','top_center','top_right'].includes(raw.registration_align))return failure('Choose where the company number stands.');
  if(!['auto','left','center','right'].includes(raw.contact_align))return failure('Choose where the contact details stand.');
  if(!['together','separate'].includes(raw.contact_layout))return failure('Choose how the contact details are arranged.');
  if(!Array.isArray(raw.contact_hidden)||raw.contact_hidden.some((k:unknown)=>typeof k!=='string'||!CONTACTS.has(k)))return failure('Choose which contact details are shown.');
  raw.contact_hidden=[...new Set(raw.contact_hidden)];
  if(raw.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.email))return failure('Enter a valid email.');
  if(raw.website){let url:URL;try{url=new URL(raw.website)}catch{return failure('Enter an HTTPS website URL.');}
   if(url.protocol!=='https:')return failure('Official website must use HTTPS.');}
  const when=new Date().toISOString();
  if(profileId){
   const {data:old,error:lookupErr}=await profiles.select('*').eq('id',profileId).maybeSingle();
   if(lookupErr||!old)return failure('Identity profile not found.',404);
   if(!old.is_default){
    const {data:saved,error}=await profiles.update({...raw,status:'draft',revision:old.revision+1,updated_at:when,updated_by:user.id})
     .eq('id',profileId).eq('is_default',false).eq('revision',old.revision).select('id').maybeSingle();
    if(error||!saved)return failure('Draft changed or became default. Reload before saving.',409);
    return json({ok:true,profile_id:profileId,message:'Draft saved. Publish or mark as default to activate.'});
   }
   // Published identities are immutable through Save: create an independent draft.
   if(input.no_logo!==true){raw.logo_path=old.logo_path;raw.logo_mime=old.logo_mime;}
   if(input.no_watermark!==true){raw.watermark_path=old.watermark_path;raw.watermark_mime=old.watermark_mime;}
  }
  const {data:created,error}=await profiles.insert({...raw,is_default:false,status:'draft',updated_by:user.id,updated_at:when})
   .select('id').single();
  if(error||!created)return failure('Could not create identity draft.',503);
  // Saved and put in use in one request. A copy that could not be used is removed: it was never seen.
  if(input.publish===true){const {data:revision,error:useErr}=await putInUse(created.id);
   if(useErr){await profiles.delete().eq('id',created.id).eq('is_default',false);return failure('Unable to publish identity. '+useErr.message,503);}
   return json({ok:true,revision,profile_id:created.id});}
  return json({ok:true,profile_id:created.id,message:'New identity draft saved. Publish to make it the default.'});
 }
 if(!profileId)return failure('Select a valid identity profile.');
 const {data:profile,error:lookupErr}=await profiles.select('*').eq('id',profileId).maybeSingle();
 if(lookupErr||!profile)return failure('Identity profile not found.',404);
 if(profile.deleted_at&&action!=='restore'&&action!=='delete')return failure('This design was deleted. Put it back first.',409);
 if(action==='publish'||action==='set_default'){
  const {data:revision,error}=await putInUse(profileId);
  if(error)return failure('Unable to publish identity. '+error.message,503);
  return json({ok:true,revision,profile_id:profileId,message:'Every document, old and new, now opens in this design.'});
 }
 if(action==='delete'){
  const {data:done,error}=await db.rpc('ahct_delete_document_identity',{p_profile:profileId,p_actor:user.id});
  if(error)return failure(error.message,409);
  // A design can be put back for 30 days; after that it goes for good, with its logo if nothing else uses it.
  const {data:old}=await profiles.delete().lt('deleted_at',new Date(Date.now()-30*864e5).toISOString()).eq('is_default',false).select('logo_path,watermark_path');
  for(const x of old||[])for(const file of [x.logo_path,x.watermark_path])if(file)await removeOrphanedLogo(file);
  return json({ok:true,...done});
 }
 if(action==='restore'){
  const {data:done,error}=await db.rpc('ahct_restore_document_identity',{p_profile:profileId,p_actor:user.id});
  if(error)return failure(error.message,409);
  return json({ok:true,...done});
 }
 // A copy that failed half-way is removed at once: it was never used.
 if(action==='discard'){
  const {data:gone}=await profiles.delete().eq('id',profileId).eq('is_default',false).eq('status','draft').select('id').maybeSingle();
  if(gone)for(const file of [profile.logo_path,profile.watermark_path])if(file)await removeOrphanedLogo(file);
  return json({ok:true});
 }
 if(action==='remove_logo'||action==='delete_published_logo'){
  if(!profile.logo_path)return json({ok:true,message:'This identity has no logo.'});
  if(profile.is_default){
   const {error}=await db.rpc('ahct_remove_published_document_logo',{p_profile:profileId,p_actor:user.id});
   if(error)return failure('Unable to remove live logo. '+error.message,503);
  }else{
   const {error}=await profiles.update({logo_path:null,logo_mime:null,status:'draft',revision:profile.revision+1,
    updated_by:user.id,updated_at:new Date().toISOString()}).eq('id',profileId).eq('is_default',false);
   if(error)return failure('Unable to remove draft logo.',503);
  }
  await removeOrphanedLogo(profile.logo_path);
  return json({ok:true,message:profile.is_default?'Published logo removed. New documents use the AH logo.':'Draft logo removed.'});
 }
 return failure('Unsupported identity operation.',400);
}));

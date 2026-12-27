/** Public authenticity check against archived SHA-256 bytes (no student PII is exposed). */
import { admin, safe, json, withinRateLimit } from "../_shared/lib.ts";
Deno.serve(safe(async(req)=>{
 if(req.method!=='POST')return json({error:'POST required'},405);
 const body=await req.json().catch(()=>({}));
 const id=String(body.document_id||''),hash=String(body.sha256||'').toLowerCase();
 if(!/^[0-9a-f-]{36}$/i.test(id)||!/^[0-9a-f]{64}$/.test(hash))return json({error:'Provide a valid document ID and SHA-256 fingerprint'},422);
 const db=admin();
 const ip=(req.headers.get('x-forwarded-for')||'unidentified').split(',')[0].trim().slice(0,64);
 if(!await withinRateLimit(db,`public-document-verify:${ip}`,20,60))return json({error:'Too many checks. Try again later.'},429);
 const {data,error}=await db.from('student_documents').select('status,metadata').eq('id',id).maybeSingle();
 if(error)return json({error:'Verification service is temporarily unavailable'},503);
 // The first archived PDF, or a registered copy of it in a newer letterhead (it carries the same document ID).
 let authentic=Boolean(data?.status==='available' && data?.metadata?.pdf_path && data?.metadata?.sha256===hash);
 if(!authentic && data?.status==='available' && data?.metadata?.sha256){
  const {data:copy}=await db.from('document_style_reprints').select('sha256').eq('document_id',id).eq('sha256',hash).eq('original_sha256',data.metadata.sha256).maybeSingle();
  authentic=Boolean(copy);
 }
 // Money that was only a test is not proof of payment, even though the stored PDF is genuine.
 if(authentic && data?.metadata?.payment_id){
  const {data:pay,error:payError}=await db.from('payments').select('is_test').eq('id',data.metadata.payment_id).maybeSingle();
  if(payError)return json({error:'Verification service is temporarily unavailable'},503);
  if(pay?.is_test)return json({authentic:false,explanation:'This receipt belongs to a test payment. It is not proof of payment.'});
 }
 return json({authentic,explanation: authentic?'This file matches the institution\'s archived official document and has not been revoked.':'This file does not match an active, archived official document. Contact the records office.'});
}));

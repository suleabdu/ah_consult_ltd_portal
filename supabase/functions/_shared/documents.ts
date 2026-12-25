import type { admin } from './lib.ts';
/** Internal-only receipt queue kick. Public callers must never see service-role credentials. */
export async function kickReceiptIssuance(documentId?: string): Promise<{ok:boolean; error?:string; issued?:number}> {
  const base = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!base || !key) return {ok:false,error:'Service configuration missing'};
  try {
    const r = await fetch(`${base.replace(/\/$/,'')}/functions/v1/document-issue`, {
      method:'POST', headers:{Authorization:`Bearer ${key}`,apikey:key,'Content-Type':'application/json'},
      body:JSON.stringify(documentId?{document_id:documentId}:{limit:12}), signal:AbortSignal.timeout(55000)
    });
    const result = await r.json().catch(()=>({}));
    if (!r.ok || result.failed) console.error('Receipt issuance not fully completed',r.status, result.failed || result.error);
    return {ok:r.ok&&!result.failed,issued:Number(result.issued||0),error:String(result.failures?.[0]?.reason||result.error||(!r.ok?`HTTP ${r.status}`:result.failed?"Receipt PDF generation failed":""))||undefined};
  } catch (e) {
    const message=e instanceof Error?e.message:String(e);
    console.error('Receipt issuance worker unavailable:',message);
    return {ok:false,error:message};
  }
}
/** Run work after responding to the provider; database pending records remain retryable. */
export function scheduleReceiptIssuance() {
  const task=kickReceiptIssuance();
  // @ts-ignore EdgeRuntime is supplied by Supabase's deployed runtime
  if(typeof EdgeRuntime!=='undefined') EdgeRuntime.waitUntil(task);
  else return task;
}
/** Prepares the PDFs of documents that were just issued, after the reply is sent, so the student's first click opens a ready file.
 *  Nothing is lost if this fails: the PDF is then made when the student first opens it, as before. */
export function prepareIssuedDocuments(db: ReturnType<typeof admin>, limit = 10): void {
  const work = (async () => {
    const base = Deno.env.get('SUPABASE_URL'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!base || !key) return;
    const { data } = await db.from('student_documents').select('id').eq('status', 'available').eq('document_type', 'admission_letter')
      .is('metadata->>pdf_path', null).not('application_id', 'is', null).order('created_at', { ascending: false }).limit(limit);
    for (const doc of data || []) {
      const r = await fetch(`${base.replace(/\/$/, '')}/functions/v1/student-document`, {
        method: 'POST', headers: { Authorization: `Bearer ${key}`, apikey: key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ document_id: doc.id }), signal: AbortSignal.timeout(30000)
      });
      await r.body?.cancel();
      if (!r.ok) { console.warn('Document not prepared in advance', doc.id, r.status); continue; }
    }
  })().catch((e) => console.warn('Documents not prepared in advance:', e instanceof Error ? e.message : String(e)));
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
  if (runtime) runtime.waitUntil(work);
}

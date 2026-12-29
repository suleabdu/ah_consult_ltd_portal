/* Admin dashboard: Document designer page (V20.2 split, nineteenth area). Step 1 sets the design, colours,
   logo and letterhead details of official PDFs; step 2 sets each document's wording and signatory.
   Drafts are private until published, and PDFs already issued never change. The database functions and
   the document-branding Edge Function accept an administrator only. */
(function(){
 'use strict';
 const DOC_TEMPLATE_TYPES=Object.freeze([['admission_letter','Admission letter'],['deferment_letter','Deferment letter'],['payment_receipt','Payment receipt'],['academic_transcript','Transcript'],['result_statement','Result statement'],['certificate','Certificate']]);
 // A logo prints at about 3 cm, so 640 pixels is plenty. A smaller file makes every PDF quicker to prepare.
 async function compactLogo(file,side=640){
  if(file.size<=131072)return file;
  const picture=await createImageBitmap(file).catch(()=>null);if(!picture)throw new Error('This picture could not be read. Choose a PNG or JPEG logo.');
  const scale=Math.min(1,side/Math.max(picture.width,picture.height));if(scale===1&&file.size<=262144)return file;
  const c=document.createElement('canvas');c.width=Math.max(1,Math.round(picture.width*scale));c.height=Math.max(1,Math.round(picture.height*scale));
  const g=c.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(picture,0,0,c.width,c.height);
  const small=await new Promise(done=>c.toBlob(done,file.type,.92));if(!small)throw new Error('This picture could not be resized. Choose another logo.');
  return small.size<file.size?new File([small],file.name,{type:file.type}):file;
 }
 function make(ctx){
  const {sb,C,esc,toast,modal,askNote,api,fnUrl}=ctx;
  let ddStep='look',designerSelectedKind='admission_letter'; // the open step and document are kept while the dashboard is open
  const view=()=>`<h1>Document designer</h1><p class="sub">Design how official PDFs look, then set the wording and who signs them. Changes apply to newly issued documents only.</p>
  <div class="dd-steps" role="group" aria-label="Document designer steps"><button type="button" data-dd-step="look" aria-pressed="true"><b>1</b> Look &amp; branding<small>Design, colour, logo and contact details</small></button><button type="button" data-dd-step="words" aria-pressed="false"><b>2</b> Wording &amp; signatories<small>Text for each document and who signs it</small></button></div>
  <div class="panel" id="nativeIdentityPanel" data-dd-panel="look"><h3>Look &amp; branding</h3>
  <p class="sub">Choose a design and colour, check the live preview, then <b>Save draft</b> and <b>Publish</b>. The published style is used for every new PDF in all portals; archived originals never change.</p>
  <div id="docDesignGallery" aria-live="polite"></div>
  <h4 class="dd-sub">Institution details on the letterhead</h4><div class="grid"><label>Letterhead name <small>(printed at the top of every student document)</small><input class="in" id="nativeLetterhead" maxlength="40" required></label><label>Registered company name <small>(for your records)</small><input class="in" id="nativeName" maxlength="130" required></label><label>Tagline<input class="in" id="nativeTagline" maxlength="150"></label></div>
  <label>Official postal address<textarea class="in" id="nativeAddress" rows="2" maxlength="300" placeholder="Enter the official address"></textarea></label>
  <div class="grid"><label>Telephone <small>(for more than one number, put a comma between them)</small><input class="in" id="nativePhone" maxlength="80"></label><label>Contact email<input class="in" id="nativeEmail" type="email" maxlength="150"></label></div>
  <div class="grid"><label>Official website (HTTPS)<input class="in" id="nativeWebsite" type="url" maxlength="250" placeholder="https://"></label><label>Masthead alignment<select class="in" id="nativeAlign"><option value="left">Left aligned</option><option value="center">Centered</option></select></label><label class="dd-field-hidden" hidden>Document design<select class="in" id="nativeStationery"><option value="ah_consult_diagonal">AH Consult diagonal</option><option value="classic_frame">Classic frame</option><option value="modern_band">Modern band</option><option value="executive_sidebar">Executive sidebar</option><option value="minimal_corner">Minimal corner</option><option value="native">Clean (no decoration)</option></select></label></div>
  <div class="grid"><label class="dd-field-hidden" hidden>Accent colour<select class="in" id="nativeAccent"><option value="brand_orange">AH bronze</option><option value="navy">Navy</option><option value="royal_blue">Royal blue</option><option value="emerald">Emerald</option><option value="burgundy">Burgundy</option><option value="charcoal">Charcoal</option></select></label><label>Watermark<select class="in" id="nativeWatermark"><option value="true">Show a faint logo watermark</option><option value="false">No watermark</option></select></label></div>
  <h4 class="dd-sub">Logo</h4><div class="row" style="margin-top:4px"><label>Logo (PNG or JPEG; resized for you)<input class="in" id="nativeLogoUpload" type="file" accept="image/png,image/jpeg"></label><button type="button" class="btn g" id="uploadNativeLogo">Save logo to draft</button><button type="button" class="btn r" id="removeNativeLogo">Delete selected logo</button></div>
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
  function wire(M){
    const showStep=k=>{ddStep=k;M.querySelectorAll('[data-dd-step]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.ddStep===k)));M.querySelectorAll('[data-dd-panel]').forEach(p=>p.hidden=p.dataset.ddPanel!==k);if(k==='look'&&window.AHDocumentDesigns)window.AHDocumentDesigns.refresh()};M.querySelectorAll('[data-dd-step]').forEach(b=>b.onclick=()=>showStep(b.dataset.ddStep));if(ddStep!=='look')showStep(ddStep);
    const k=M.querySelector('#docKind'),fields={body_text:M.querySelector('#docBody'),signatory_name:M.querySelector('#docSign'),signatory_title:M.querySelector('#docTitle'),footer_text:M.querySelector('#docFooter')};
    let loadSequence=0,editGeneration=0,dirty=false,busy=false,hasSavedDraft=false;
    const tabs=[...M.querySelectorAll('[data-template-tab]')];
    const markDirty=()=>{dirty=true;editGeneration++;const status=M.querySelector('#templateStatus');if(status)status.textContent='Unsaved edits · Save draft before switching document tabs or publishing.';};
    Object.values(fields).forEach(el=>el.addEventListener('input',markDirty));
    const selectTab=key=>{
      if(key===k.value||!DOC_TEMPLATE_TYPES.some(([id])=>id===key))return;
      if(busy)return toast('Complete the current template action before changing tabs.',1);
      if(dirty&&!confirm('Discard unsaved text changes and switch document templates?'))return;
      k.value=key;designerSelectedKind=key;dirty=false;hasSavedDraft=false;editGeneration++;
      tabs.forEach(t=>{const selected=t.dataset.templateTab===key;t.setAttribute('aria-selected',String(selected));t.tabIndex=selected?0:-1;});
      M.querySelector('#docTemplateEditor').setAttribute('aria-labelledby','doc-tab-'+key);
      M.querySelector('#docTemplateHeading').textContent=DOC_TEMPLATE_TYPES.find(([id])=>id===key)[1];
      M.querySelector('#docTemplateCurrentLabel').textContent='Loading…';M.querySelector('#deleteDocDraft').disabled=true;
      M.querySelector('#templateStatus').textContent='Loading published template…';M.querySelector('#docVersionHistory').textContent='Loading revision history…';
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
        M.querySelector('#templateStatus').textContent=`Published v${currentVersion||'?'} · ${hasSavedDraft?'Saved unpublished draft':'No saved draft'}`;
        M.querySelector('#docTemplateCurrentLabel').textContent=`Current version ${currentVersion||'—'}`;
        M.querySelector('#deleteDocDraft').disabled=!hasSavedDraft;
        const h=await sb.rpc('admin_list_document_template_versions',{p_key:selectedKey});
        if(!document.contains(k)||selectedKey!==k.value||sequence!==loadSequence)return;
        const history=M.querySelector('#docVersionHistory');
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
      }catch(err){if(document.contains(k)&&selectedKey===k.value&&sequence===loadSequence){M.querySelector('#templateStatus').textContent='Unable to load template: '+(err.message||'Unknown error');toast(err.message||'Could not load document template',1);}}
    };
    void get();
    M.querySelector('#insertDocField').onclick=()=>{const textarea=fields.body_text,field='{{'+M.querySelector('#docField').value+'}}',start=textarea.selectionStart??textarea.value.length,end=textarea.selectionEnd??start;textarea.setRangeText(field,start,end,'end');markDirty();textarea.focus();};
    M.querySelector('#deleteDocDraft').onclick=async e=>{
      if(busy||!hasSavedDraft)return;
      if(!confirm('Delete the saved unpublished draft for this document? The current approved template will be reloaded and all issued PDFs remain unchanged.'))return;
      const key=k.value;busy=true;e.currentTarget.disabled=true;
      try{const rr=await sb.rpc('admin_delete_document_template_draft',{p_key:key});if(rr.error)throw rr.error;dirty=false;editGeneration++;toast('Unpublished template draft deleted.');await get();}
      catch(err){toast(err.message||'Could not delete draft',1)}finally{busy=false;const deleteButton=M.querySelector('#deleteDocDraft');if(deleteButton)deleteButton.disabled=!hasSavedDraft;}
    };
    M.querySelector('#retryOfficialReceipts').onclick=async e=>{
      const button=e.currentTarget,feedback=M.querySelector('#receiptWorkerFeedback');button.disabled=true;button.textContent='Issuing receipts…';
      try{const result=await api('document-issue',{limit:20});feedback.textContent=`Archived ${result.issued||0} official receipt(s); ${result.failed||0} pending attempt(s) need attention.`;if(result.failed)toast('Some receipts require investigation. Check Edge Function logs and institutional identity settings.',1);else toast('Pending verified receipts processed.');}
      catch(err){feedback.textContent=err.message||'Receipt issuance unavailable';toast(feedback.textContent,1)}
      finally{button.disabled=false;button.textContent='Process pending verified receipts';}
    };
    M.querySelector('#saveDocTemplate').onclick=async e=>{
      if(busy)return;const key=k.value,b=e.currentTarget;busy=true;b.disabled=true;
      try{const rr=await sb.rpc('admin_save_document_template_draft',{p_key:key,p_body:fields.body_text.value,p_signatory:fields.signatory_name.value,p_title:fields.signatory_title.value,p_footer:fields.footer_text.value});if(rr.error)throw rr.error;dirty=false;editGeneration++;toast('Unpublished draft saved.');await get();}
      catch(err){toast(err.message||'Could not save draft',1)}finally{busy=false;b.disabled=false;}
    };
    M.querySelector('#publishDocTemplate').onclick=async e=>{
      if(busy)return;if(dirty)return toast('Save the latest changes as a draft before publishing.',1);
      if(!hasSavedDraft)return toast('Save a draft before publishing.',1);
      if(!confirm("Publish this document type's approved template to all future official PDFs? Previously archived PDFs will not change."))return;
      const key=k.value,b=e.currentTarget;busy=true;b.disabled=true;
      try{const x=await sb.rpc('admin_publish_document_template_draft',{p_key:key});if(x.error)throw x.error;toast('Approved revision '+x.data+' published for all new documents.');await get();}
      catch(err){toast(err.message||'Could not publish template',1)}finally{busy=false;b.disabled=false;}
    };
    M.querySelector('#previewDocTemplate').onclick=async e=>{
      e.target.disabled=true;try{
        const {data:{session}}=await sb.auth.getSession();if(!session)throw Error('Sign in required');
        const r=await fetch(fnUrl('student-document'),{method:'POST',headers:{'Content-Type':'application/json',apikey:C.SUPABASE_ANON_KEY,Authorization:'Bearer '+session.access_token},body:JSON.stringify({preview:true,document_key:k.value,template:Object.fromEntries(Object.entries(fields).map(([key,input])=>[key,input.value]))})});
        if(!r.ok){const x=await r.json().catch(()=>({}));throw Error(x.error||'Preview could not be rendered');}
        const url=URL.createObjectURL(await r.blob());const m=modal('<h3>Actual PDF preview · Not issued</h3><p class="sub">Sample student information; current native institutional identity and your unsaved wording.</p><iframe title="Document PDF preview" style="width:100%;height:65vh;border:1px solid #ddd" allow="fullscreen"></iframe><div class="row"><button class="btn g" id="close">Close</button></div>');m.querySelector('.mbox').style.maxWidth='830px';m.querySelector('iframe').src=url;m.querySelector('#close').onclick=()=>{URL.revokeObjectURL(url);m.remove()};
      }catch(err){toast(err.message,1)}finally{e.target.disabled=false}
    };
    // Institutional identity profiles. All writes require an administrator JWT.
    const brandingUrl=fnUrl('document-branding'),idFeedback=M.querySelector('#nativeIdentityFeedback');
    const picker=M.querySelector('#nativeProfilePicker'),label=M.querySelector('#nativeProfileLabel');
    const identityFields={letterhead_name:M.querySelector('#nativeLetterhead'),organisation_name:M.querySelector('#nativeName'),organisation_tagline:M.querySelector('#nativeTagline'),postal_address:M.querySelector('#nativeAddress'),phone:M.querySelector('#nativePhone'),email:M.querySelector('#nativeEmail'),website:M.querySelector('#nativeWebsite'),header_alignment:M.querySelector('#nativeAlign'),stationery_style:M.querySelector('#nativeStationery'),accent_color:M.querySelector('#nativeAccent'),show_watermark:M.querySelector('#nativeWatermark')};
    let profiles=[],currentId=null,logoPreviewUrl=null;
    if(window.AHDocumentDesigns)window.AHDocumentDesigns.mount({root:M.querySelector('#docDesignGallery'),fields:identityFields,logo:()=>{const i=M.querySelector('#nativeLogoPreview img');return i?i.src:''}});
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
      else {const approvedDefaults={letterhead_name:'AH Student Hub',organisation_name:'AH Consult Ltd',organisation_tagline:'RC 7056527 · Training and Consultancy',postal_address:'Office No. 1, Maiyadi Plaza, Dass Park Adjacent FRSC Bauchi, Bauchi State, Nigeria',phone:'08037155105',email:'ahconsultltd02@gmail.com',website:'',header_alignment:'left',stationery_style:'ah_consult_diagonal',accent_color:'brand_orange',show_watermark:'true'};for(const [key,field] of Object.entries(identityFields))field.value=approvedDefaults[key]||'';label.value='Student Hub official stationery';}
      if(window.AHDocumentDesigns)window.AHDocumentDesigns.refresh();
      M.querySelector('#nativeIdentityRevision').textContent=p?`${p.is_default?'DEFAULT / PUBLISHED':p.status.toUpperCase()} · Revision ${p.revision}`:'Unsaved new identity';
      M.querySelector('#deleteNativeIdentity').disabled=!p||p.is_default;
      M.querySelector('#publishNativeIdentity').disabled=!p||p.is_default;
      M.querySelector('#uploadNativeLogo').disabled=!p||p.is_default;
      M.querySelector('#removeNativeLogo').disabled=!p?.has_logo;
      picker.value=p?.id||'';
      const area=M.querySelector('#nativeLogoPreview');area.replaceChildren();
      if(logoPreviewUrl){URL.revokeObjectURL(logoPreviewUrl);logoPreviewUrl=null;}
      if(p?.has_logo){try{
        const logo=await brandFetch(brandingUrl+'?logo=1&profile_id='+encodeURIComponent(p.id));
        const blob=await logo.blob();if(currentId!==p.id||!document.contains(area))return; // another style was chosen meanwhile
        logoPreviewUrl=URL.createObjectURL(blob);const img=document.createElement('img');
        img.alt='Institutional logo for selected identity';img.src=logoPreviewUrl;
        img.style.cssText='max-width:180px;max-height:90px;object-fit:contain;display:block';area.append(img);
      }catch(err){if(currentId===p.id)area.textContent='Logo preview unavailable: '+err.message;}}
      else area.textContent='The AH logo is used when no logo is uploaded.';
    };
    const refreshIdentity=async(selectId)=>{
      try{
        const x=await(await brandFetch(brandingUrl+'?settings=1')).json();if(!document.contains(picker))return; // the page was left while styles were loading
        profiles=x.profiles||[];
        const previous=selectId===undefined?currentId:selectId;
        picker.innerHTML='<option value="">+ New identity</option>'+profiles.map(p=>`<option value="${esc(p.id)}">${esc(p.label)}${p.is_default?' (Default)':''}${p.status==='draft'?' (Draft)':''}</option>`).join('');
        await applyProfile(profiles.some(p=>p.id===previous)?previous:(profiles.find(p=>p.is_default)?.id||null));
        idFeedback.textContent='Identity profiles ready. Save a draft and publish it to activate the approved vector-native style.';
      }catch(err){if(!document.contains(picker))return;idFeedback.textContent=err.message;M.querySelector('#nativeIdentityRevision').textContent='Settings unavailable';}
    };
    picker.onchange=()=>applyProfile(picker.value);
    M.querySelector('#newNativeIdentity').onclick=()=>applyProfile(null);
    M.querySelector('#saveNativeIdentity').onclick=async(e)=>{const btn=e.currentTarget;btn.disabled=true;try{
      const data=Object.fromEntries(Object.entries(identityFields).map(([key,input])=>[key,input.value.trim()]));data.show_watermark=data.show_watermark!=='false';
      const result=await brandAction('save',{...data,label:label.value.trim()});
      await refreshIdentity(result.profile_id);toast('Identity draft saved. Publish to make it live.');
    }catch(err){idFeedback.textContent=err.message;toast(err.message,1);}finally{btn.disabled=false;}};
    M.querySelector('#publishNativeIdentity').onclick=async(e)=>{if(!currentId)return toast('Save a draft first.',1);
      if(!confirm('Publish this identity as the default for NEW official PDFs on all portals? Existing archived original PDFs remain intact.'))return;
      const btn=e.currentTarget;btn.disabled=true;try{await brandAction('publish');await refreshIdentity(currentId);toast('Institutional identity published across all portals.');}
      catch(err){idFeedback.textContent=err.message;toast(err.message,1);}finally{btn.disabled=false;}};
    M.querySelector('#deleteNativeIdentity').onclick=async(e)=>{const p=selectedProfile();if(!p||p.is_default)return toast('Publish a different default before deleting this identity.',1);
      if(!confirm('Delete this non-default institutional identity? This will not affect issued documents.'))return;
      const btn=e.currentTarget;btn.disabled=true;try{await brandAction('delete');await refreshIdentity(null);toast('Identity deleted.');}
      catch(err){toast(err.message,1);}finally{btn.disabled=false;}};
    M.querySelector('#uploadNativeLogo').onclick=async(e)=>{const file=M.querySelector('#nativeLogoUpload').files[0],p=selectedProfile();
      if(!p||p.is_default)return toast('Save a draft identity before uploading a logo.',1);
      if(!file)return toast('Choose a PNG or JPEG logo.',1);
      if(!['image/png','image/jpeg'].includes(file.type)||file.size>10485760)return toast('Choose a PNG or JPEG picture of up to 10 MB.',1);
      const btn=e.currentTarget;btn.disabled=true;try{const data=new FormData();data.append('profile_id',currentId);data.append('logo',await compactLogo(file));
        await brandFetch(brandingUrl,{method:'POST',body:data});M.querySelector('#nativeLogoUpload').value='';await refreshIdentity(currentId);toast('Draft logo saved. Publish the identity to make it visible.');}
      catch(err){toast(err.message,1);}finally{btn.disabled=false;}};
    M.querySelector('#removeNativeLogo').onclick=async(e)=>{if(!selectedProfile()?.has_logo)return;
      if(!confirm(selectedProfile().is_default?'Delete the PUBLISHED logo from future PDFs? Archived PDFs remain unchanged.':'Remove logo from selected draft?'))return;
      const btn=e.currentTarget;btn.disabled=true;try{await brandAction('remove_logo');await refreshIdentity(currentId);toast('Logo removed.');}
      catch(err){toast(err.message,1);}finally{btn.disabled=false;}};
    refreshIdentity();
  }
  return{view,wire};
 }
 window.AHAdminDesigner={make,compactLogo};
})();

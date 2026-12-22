/* Admin dashboard: Homepage gallery page (V20.2 split, eighteenth area). Upload, describe, order, publish and
   remove photos in gallery_items. Row-level security decides who may change them. */
(function(){
 'use strict';
 function make(ctx){
  const {sb,C,esc,toast,uploadAsset}=ctx;
  const view=()=>`<h1>Homepage gallery</h1><p class="sub">Upload photos, choose the pages they appear on, and make them live. A photo is shown to visitors only when it is <b>Live</b> and at least one page is ticked.</p><div class="panel"><div id="galMgr"><p class="sub">Loading gallery…</p></div></div>`;
  async function wire(M){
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
  return{view,wire};
 }
 window.AHAdminGallery={make};
})();

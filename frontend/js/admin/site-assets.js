/* Admin dashboard: photo upload shared by Website settings and Homepage gallery (V20.2 split).
   Checks type and size, shrinks large photos, stores the file and returns its public address. */
(function(){
 'use strict';
 function make(ctx){
  const {sb}=ctx;
  async function shrink(file,max=1600){if(/svg|icon|gif/.test(file.type))return file;const bmp=await createImageBitmap(file),sc=Math.min(1,max/Math.max(bmp.width,bmp.height)),c=document.createElement('canvas');c.width=Math.round(bmp.width*sc);c.height=Math.round(bmp.height*sc);c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
   const type=file.type==='image/png'?'image/png':'image/jpeg';return new Promise(r=>c.toBlob(b=>r(b),type,.86))}
  async function uploadAsset(folder,file){if(folder==='gallery'&&!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Upload JPEG, PNG or WebP photos only.');if(file.size>8*1024*1024)throw new Error('That image is over 8 MB. Choose a smaller one.');const blob=await shrink(file),ext=/svg/.test(file.type)?'svg':/icon/.test(file.type)?'ico':blob.type==='image/png'?'png':/gif/.test(file.type)?'gif':'jpg',path=`${folder}/${Date.now()}-${Math.random().toString(36).slice(2,7)}.${ext}`;
   const r=await sb.storage.from('site-assets').upload(path,blob,{contentType:blob.type||file.type,upsert:true});if(r.error)throw new Error(r.error.message);return sb.storage.from('site-assets').getPublicUrl(path).data.publicUrl}
  return{uploadAsset};
 }
 window.AHAdminAssets={make};
})();

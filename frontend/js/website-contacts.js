(function () {
 'use strict';
 const defaults={emails:['ahconsultltd02@gmail.com'],phones:['+234 803 715 5105'],addresses:[]};
 const types=[['emails','Email addresses','email','address@example.com'],['phones','Phone numbers','tel','+234 800 000 0000'],['addresses','Additional addresses','text','Office address']];
 function mount({root,contacts,save,toast}) {
  const data=contacts&&typeof contacts==='object'&&!Array.isArray(contacts)?contacts:defaults;
  const values={};types.forEach(([key])=>{values[key]=Array.isArray(data[key])?data[key].filter(x=>typeof x==='string').slice(0,20):[];});
  const panel=document.createElement('section');panel.className='panel';
  panel.innerHTML='<h3>Public contact details</h3><p class="sub">Add or remove the email addresses, phone numbers and additional addresses shown on the website. Saving publishes these details. The office map and WhatsApp enquiry destination are managed separately.</p><div data-contact-groups></div><div class="row"><button type="button" class="btn" data-save-contacts>Save public contacts</button></div><p class="sub" role="status" data-contact-status></p>';
  root.replaceChildren(panel);
  const groups=panel.querySelector('[data-contact-groups]'),status=panel.querySelector('[data-contact-status]');
  function draw(){
   groups.replaceChildren();
   types.forEach(([key,label,inputType,placeholder])=>{
    const group=document.createElement('fieldset');group.className='panel';
    const legend=document.createElement('legend');legend.textContent=label;group.append(legend);
    values[key].forEach((value,index)=>{
     const row=document.createElement('div');row.className='row';
     const input=document.createElement('input');input.className='in';input.type=inputType;input.value=value;input.placeholder=placeholder;input.maxLength=key==='emails'?254:key==='phones'?30:240;input.setAttribute('aria-label',label+' '+(index+1));
     input.addEventListener('input',()=>{values[key][index]=input.value;});
     const remove=document.createElement('button');remove.type='button';remove.className='btn s g';remove.textContent='Remove';remove.setAttribute('aria-label','Remove '+label.toLowerCase()+' '+(index+1));remove.onclick=()=>{values[key].splice(index,1);draw();};row.append(input,remove);group.append(row);
    });
    const add=document.createElement('button');add.type='button';add.className='btn s g';add.textContent='Add '+(key==='emails'?'email':key==='phones'?'phone number':'address');add.disabled=values[key].length>=20;add.onclick=()=>{values[key].push('');draw();group.focus();};group.append(add);groups.append(group);
   });
  }
  draw();
  panel.querySelector('[data-save-contacts]').onclick=async function(){
   const next={};
   for(const [key,label] of types){
    next[key]=values[key].map(x=>x.trim()).filter(Boolean);
    if(new Set(next[key].map(x=>x.toLowerCase())).size!==next[key].length){status.textContent='Remove duplicate '+label.toLowerCase()+'.';return;}
    if(key==='emails'&&next[key].some(x=>x.length>254||!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}$/i.test(x))){status.textContent='Enter valid email addresses.';return;}
    if(key==='phones'&&next[key].some(x=>!/^\+?[0-9 ()-]{7,30}$/.test(x)||x.replace(/\D/g,'').length<7)){status.textContent='Enter valid phone numbers using digits, spaces, brackets or hyphens.';return;}
    if(key==='addresses'&&next[key].some(x=>x.length>240)){status.textContent='Each address must be 240 characters or fewer.';return;}
   }
   this.disabled=true;status.textContent='Saving public contact details…';
   try{await save('contacts',next);Object.assign(values,next);draw();status.textContent='Public contact details saved.';toast('Public contact details saved.');}
   catch(error){status.textContent='Could not save public contact details. Please try again.';toast(error.message||'Could not save contact details.',1);}
   finally{this.disabled=false;}
  };
 }
 window.AHWebsiteContacts={mount};
})();

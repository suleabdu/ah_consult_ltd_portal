(function () {
 'use strict';

 // Called after the Website Settings view is rendered and wired. Existing
 // sections are moved, rather than copied, so their handlers and values survive.
 function mount(root) {
  if(!root||root.querySelector('.website-settings-layout'))return;
  const sections=[...root.querySelectorAll('[data-settings-section]')].filter(section=>!section.hidden);
  if(!sections.length)return;

  const layout=document.createElement('div'),content=document.createElement('div'),sidebar=document.createElement('aside');
  layout.className='website-settings-layout';content.className='website-settings-content';
  sidebar.className='website-settings-index';sidebar.setAttribute('role','navigation');sidebar.setAttribute('aria-label','Website settings sections');
  const heading=document.createElement('p');heading.className='website-settings-index-title';heading.textContent='On this page';sidebar.append(heading);
  const links=document.createElement('div');links.className='website-settings-index-links';sidebar.append(links);
  while(root.firstChild)content.append(root.firstChild);
  layout.append(content,sidebar);root.append(layout);

  const items=sections.map((section,index)=>{
   if(!section.id)section.id='website-settings-section-'+(index+1);
   section.classList.add('website-settings-section');
   const link=document.createElement('a');link.href='#'+section.id;link.textContent=section.dataset.settingsSection;
   links.append(link);return {section,link};
  });
  let active=-1,observer=null;
  function activate(index){
   if(index===active)return;active=index;
   items.forEach((item,i)=>{if(i===index)item.link.setAttribute('aria-current','location');else item.link.removeAttribute('aria-current');});
   // Keep the active section visible in the horizontally scrolling phone menu
   // without moving the document's vertical scroll position.
   if(window.matchMedia&&window.matchMedia('(max-width: 960px)').matches){
    const track=links.getBoundingClientRect(),link=items[index].link.getBoundingClientRect();
    if(link.left<track.left)links.scrollLeft-=track.left-link.left;
    else if(link.right>track.right)links.scrollLeft+=link.right-track.right;
   }
  }
  function measure(){
   if(!layout.isConnected){destroy();return;}
   const top=document.querySelector('.top'),height=top?top.getBoundingClientRect().height:55;
   layout.style.setProperty('--website-header-height',Math.ceil(height)+'px');
   const isCompact=window.matchMedia&&window.matchMedia('(max-width: 960px)').matches;
   const threshold=height+(isCompact?sidebar.getBoundingClientRect().height:0)+24;
   let current=0;items.forEach((item,i)=>{if(item.section.getBoundingClientRect().top<=threshold)current=i;});
   activate(current);
  }
  function destroy(){window.removeEventListener('scroll',measure);window.removeEventListener('resize',measure);if(observer)observer.disconnect();}
  items.forEach((item,index)=>item.link.addEventListener('click',event=>{
   event.preventDefault();activate(index);
   const reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
   item.section.scrollIntoView({behavior:reduce?'auto':'smooth',block:'start'});
  }));
  window.addEventListener('scroll',measure,{passive:true});window.addEventListener('resize',measure,{passive:true});
  if(window.MutationObserver){observer=new MutationObserver(()=>{if(!layout.isConnected)destroy();});observer.observe(root,{childList:true});}
  measure();
 }
 window.AHWebsiteSettingsScroll={mount};
})();

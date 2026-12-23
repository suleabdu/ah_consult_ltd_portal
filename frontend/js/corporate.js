/* Corporate public pages: lightweight navigation, contact routing and approved project photos. */
(function(){'use strict';
var $=function(s){return document.querySelector(s);}, config=window.APPLY_CONFIG||{};
// The header link is always available; the announcement appears only for open positions.
if((location.pathname==='/'||/\/index(?:\.html)?$/.test(location.pathname))&&config.SUPABASE_URL&&config.SUPABASE_ANON_KEY){
 fetch(String(config.SUPABASE_URL).replace(/\/$/,'')+'/rest/v1/rpc/recruitment_featured_vacancies',{method:'POST',headers:{apikey:config.SUPABASE_ANON_KEY,'Content-Type':'application/json'},body:JSON.stringify({p_surface:'homepage'}),cache:'no-store'})
 .then(function(r){if(!r.ok)throw Error('Unavailable');return r.json()}).then(function(rows){if(!Array.isArray(rows)||!rows.length)return;var entry=$('#hiring-entry'),notice=$('#hiring-notice'),job=rows[0],id=String(job.id||'');if(entry)entry.hidden=false;if(!notice||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))return;var heading=notice.querySelector('.hiring-notice-heading'),details=notice.querySelector('.hiring-notice-text'),link=notice.querySelector('.hiring-notice-link');if(heading)heading.textContent=String(job.title||'Join the AH Consult team');if(details)details.textContent=[job.department,job.location,job.employment_type].filter(Boolean).join(' · ')+(rows.length>1?' · '+(rows.length-1)+' more position'+(rows.length===2?'':'s'):'');if(link){link.href='/careers?job='+encodeURIComponent(id);link.textContent='View details and apply'}notice.hidden=false}).catch(function(){});
}
var hiringClose=$('#hiring-notice .hiring-notice-close');if(hiringClose)hiringClose.addEventListener('click',function(){var notice=$('#hiring-notice');if(notice)notice.hidden=true});
var menu=$('#siteMenu'), toggle=$('#menuBtn');
if(menu&&toggle){function open(v){menu.classList.toggle('open',v);toggle.setAttribute('aria-expanded',String(v));toggle.textContent=v?'Close':'Menu';}
 toggle.addEventListener('click',function(){open(!menu.classList.contains('open'))});
 menu.addEventListener('click',function(e){if(e.target.closest('a'))open(false)});
 document.addEventListener('keydown',function(e){if(e.key==='Escape'&&menu.classList.contains('open')){open(false);toggle.focus()}});
 window.addEventListener('resize',function(){if(window.innerWidth>1180)open(false)});
}
var yr=$('#yr');if(yr)yr.textContent=String(new Date().getFullYear());
function address(s){var l=s&&s.location||{},row=$('#publicAddressRow'),txt=$('#publicAddress'),map=$('#publicMap');if(!row||!txt||!map)return;
 if(!l.published_at||!l.address||!l.city||!l.state){row.hidden=true;return;}
 txt.textContent=[l.address,l.city,l.lga,l.state,'Nigeria'].filter(Boolean).join(', ');
 var lat=Number(l.lat),lon=Number(l.lon),valid=l.lat!=null&&l.lon!=null&&Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180;
 map.hidden=!valid;if(valid)map.href='https://www.openstreetmap.org/?mlat='+encodeURIComponent(lat)+'&mlon='+encodeURIComponent(lon)+'#map=16/'+encodeURIComponent(lat)+'/'+encodeURIComponent(lon);row.hidden=false;
}
window.addEventListener('site-settings',function(e){address(e.detail||{})});if(window.SITE)address(window.SITE);
var sel=$('#cSvc');
function setService(){if(!sel)return;var params=new URLSearchParams(location.search);var requested=params.get('service');if(requested&&Array.from(sel.options).some(function(o){return o.value===requested;}))sel.value=requested;}
setService();
document.addEventListener('click',function(e){var a=e.target.closest('[data-service]');if(a&&sel)sel.value=a.getAttribute('data-service')});
var form=$('#consultForm');if(form)form.addEventListener('submit',function(e){e.preventDefault();var n=$('#cName').value.trim(),p=$('#cPhone').value.trim(),s=sel.value,m=$('#cMsg').value.trim(),err=$('#cErr');
if(!n||!s){err.textContent='Enter your name and select a service.';err.hidden=false;(!n?$('#cName'):sel).focus();return;}
err.hidden=true;var msg='Hello AH Consult, my name is '+n+(p?' ('+p+')':'')+'. I am interested in: '+s+'.'+(m?' '+m:'');
window.open('https://wa.me/2348037155105?text='+encodeURIComponent(msg),'_blank','noopener');
});
// Backward compatibility with homepage anchors that were relocated to Student Hub.
if(location.pathname==='/'||/\/index(?:\.html)?$/.test(location.pathname)){var redirect={training:'training',courses:'training',programs:'training',register:'register',apply:'apply',admissions:'register',applicants:'portal-access',gallery:'gallery',impact:'impact'};
var anchorKey=decodeURIComponent(location.hash.slice(1));if(Object.prototype.hasOwnProperty.call(redirect,anchorKey)){location.replace('/student-hub#'+encodeURIComponent(redirect[anchorKey]));return;}}
var stage=$('#project-highlights');if(!stage)return;
var base=String(config.SUPABASE_URL||'').replace(/\/$/,''),publicAnonKey=config.SUPABASE_ANON_KEY;
// No published photographs yet: one designed panel with a drawing (never passed off as a photograph) and a way to ask.
function info(message){stage.textContent='';var box=document.createElement('div'),art=document.createElement('div'),copy=document.createElement('div'),h=document.createElement('h3'),p=document.createElement('p'),a=document.createElement('a');
box.className='project-soon';art.className='project-soon-art art-architecture';art.setAttribute('aria-hidden','true');h.textContent=message;p.textContent='Have a project in mind? Tell us about it and we will talk through how we would approach it.';a.className='btn';a.href='#consult';a.textContent='Discuss your project';copy.append(h,p,a);box.append(art,copy);stage.appendChild(box)}
if(!base||!publicAnonKey){info('Project photographs are on the way.');return;}
fetch(base+'/rest/v1/gallery_items?select=id,image_url,caption,alt_text&status=eq.published&display_locations=cs.%7Bhomepage%7D&order=sort_order.asc,created_at.asc&limit=3',{headers:{apikey:publicAnonKey},cache:'no-store'})
.then(function(r){if(!r.ok)throw Error('Gallery unavailable');return r.json()}).then(function(rows){if(!rows.length){info('Project photographs are on the way.');return;}
stage.textContent='';var intro=$('#project-intro');if(intro)intro.hidden=false;rows.forEach(function(r){var f=document.createElement('figure');f.className='project-photo';var img=document.createElement('img');img.src=r.image_url;img.alt=r.alt_text||r.caption||'Published project photograph';img.loading='lazy';img.decoding='async';img.width=640;img.height=450;var cap=document.createElement('figcaption');cap.textContent=r.caption||'AH Consult project';f.append(img,cap);stage.appendChild(f)})}).catch(function(){info('Project photographs could not be loaded right now.')});
})();

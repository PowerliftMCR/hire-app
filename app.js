'use strict';
const BIZ={name:'Powerwall Dolly Hire',email:'Powerliftmcr@gmail.com',phone:'+44 7729 246809',web:'powerwalldollyhire.co.uk'};
// Source: powerwalldollyhire.co.uk/hire-terms, clause 9.2 "Damage and missing-item charges"
const CHECKS=[{name:'Damage to tyre',charge:'£60 each'},{name:'Loss of or damage to ratchet strap',charge:'£50 each'},{name:'Damage to lifting mechanism',charge:'£600'},{name:'Damage to clamp mechanism',charge:'£200'},{name:'Damage to lifting bar',charge:'£250 each'},{name:'Damage to brakes or brake components',charge:'£100'},{name:'Missing Powerwall lifting bar',charge:'£300 each'},{name:'Missing lifting socket',charge:'£30'},{name:'Tracker broken, removed, lost or damaged',charge:'£200'}];
// ---------- Google Drive upload ----------
// PDFs are POSTed to a Google Apps Script web app (drive-upload/Code.gs) running as the Drive owner, which saves them
// into 01 Customers/<customer>/Jobs, or into 00 Inbox - To File when no customer folder matches.
// UPLOAD_URL: the web app's /exec URL. UPLOAD_TOKEN: must equal the script's UPLOAD_TOKEN property ('' if none is set).
const UPLOAD_URL='https://script.google.com/macros/s/AKfycbxAB2B9YzWwqBkaXEZG_S1GigjEj1wwWNLLKBpc9LONNDAm_KreJ0_-_VHMdEjpXk2Q_Q/exec';
const UPLOAD_TOKEN='';
const UPLOAD_TIMEOUT=120000;
// ---------- storage (IndexedDB key-value) ----------
// Existing keys (unchanged): customers, items, hires, drivers. Also: lastDriver, draft-delivery, draft-collection, lastBackup,
// uploadQueue (PDFs not yet confirmed saved in Drive) and uploadLog (last 30 confirmed Drive saves).
// v18: Delivery form Customer ID section, shown only when Fulfilment is Self-collection. Photos (front and back), optional ID type and note, saved on the hire, included in drafts, backup and the delivery PDF. Optional to save. Older hires without the fields still load.
// v17: Delivery form Tracking fitted? Yes/No. Yes reveals tracker photos (zip-tie serials visible) and a serial-numbers box, saved on the hire, included in drafts, backup and the delivery PDF. Collection shows the recorded serials so the driver can check the ties. Older hires without the field still load.
// v16: Phone enquiry screens (enquiries store, DB version 2), saved enquiries list, share/copy, start a Delivery from an enquiry. App version shown in Settings.
// v15: enqueue before any share/download; no auto-download on save; 120s upload timeout; pending list shows filename and lastError.
// v13: leaveBase (completed leave-base checks, newest first), draft-leave-base, notifyQueue (leave-base messages to Dylan not yet confirmed).
// v14: customers may include a booking object from the Master Sheet Bookings tab; customersSyncedAt is the last successful sync; customersPin is the 4-8 digit read PIN stored on this device.
// v16: DB version 2 adds the 'enquiries' store (keyPath id). The upgrade only creates stores that are missing, so v1 data (kv) is untouched.
const DB=new Promise((res,rej)=>{const r=indexedDB.open('pdh',2);
 r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains('kv'))db.createObjectStore('kv');if(!db.objectStoreNames.contains('enquiries'))db.createObjectStore('enquiries',{keyPath:'id'})};
 r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>db.close();res(db)};r.onerror=()=>rej(r.error);r.onblocked=()=>{try{toast('Close other copies of the app to finish updating')}catch(_){}}});
async function get(k,d){const db=await DB;return new Promise(r=>{const q=db.transaction('kv').objectStore('kv').get(k);q.onsuccess=()=>r(q.result===undefined||q.result===null?d:q.result);q.onerror=()=>r(d)})}
async function put(k,v){const db=await DB;return new Promise((r,j)=>{const t=db.transaction('kv','readwrite');t.objectStore('kv').put(v,k);t.oncomplete=r;t.onerror=()=>j(t.error)})}
async function del(k){const db=await DB;return new Promise((r,j)=>{const t=db.transaction('kv','readwrite');t.objectStore('kv').delete(k);t.oncomplete=r;t.onerror=()=>j(t.error)})}
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const pad2=n=>String(n).padStart(2,'0');
const today=()=>{const d=new Date();return`${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}`};
const nowTime=()=>{const d=new Date();return`${pad2(d.getHours())}:${pad2(d.getMinutes())}`};
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const $=s=>document.querySelector(s);
const app=$('#app');
function toast(m){const t=document.createElement('div');t.className='toast';t.textContent=m;document.body.appendChild(t);setTimeout(()=>t.remove(),3000)}
async function items(){let it=await get('items');if(!it){it=[{id:uid(),name:'Powerwall Dolly 1'},{id:uid(),name:'Powerwall Dolly 2'}];await put('items',it)}return it}
function fmt(d){if(!d)return'';const[y,m,dd]=d.split('-');return`${dd}/${m}/${y}`}
function addDays(s,n){const d=new Date(s+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
// ---------- hire length ----------
// Hire length = end date minus start date (collection day not charged), minimum 1: 21->22 Oct = 1 day, 2->6 Nov = 4 days, same day = 1 day.
function hireDays(start,end){if(!start||!end)return 0;const n=Math.round((new Date(end+'T00:00:00Z')-new Date(start+'T00:00:00Z'))/864e5);return Math.max(1,n)}
function hireTypeOf(days){return days>=3?'week':'day'}
// Always recomputed from the dates (older records may hold a hire type or an exclusive day count; both are ignored for display).
// Length label: whole weeks of 7 days; leftover 1-2 days shown as days, 3-6 leftover days round up to another week (weekly rate caps it).
function lengthLabel(d){if(!d)return'-';let w=Math.floor(d/7),r=d%7;if(r>=3){w++;r=0}const p=[];if(w)p.push(`${w} week${w>1?'s':''}`);if(r)p.push(`${r} day${r>1?'s':''}`);return p.join(' ')}
function hireLabel(h){return lengthLabel(hireDays(h.start,h.end))}
// ---------- customer sync (pure: no DOM, tested by /workspace/out/customers-sync.test.js) ----------
function sheetCustomerId(bookingId, company, name){
  const id=String(bookingId||'').replace(/[^A-Za-z0-9_-]/g,'').slice(0,60);
  if(id)return 'sh-'+id;
  const fb=(String(company||'')+'-'+String(name||'')).replace(/[^A-Za-z0-9_-]+/g,'-').replace(/^-|-$/g,'').slice(0,60);
  return 'sh-'+(fb||'unknown')}
function sameCust(a,b){const n=s=>String(s||'').trim().toLowerCase();return n(a&&a.name)===n(b&&b.name)&&n(a&&a.company)===n(b&&b.company)&&n(a&&a.name)!==''}
/** Merge remote sheet customers into the local list. Never deletes local customers. Match by id, else company+name (once). */
function mergeCustomers(local, remote){
  const out=(local||[]).map(c=>{const n={...c};if(c.booking)n.booking={...c.booking};return n});
  const used=new Set();let added=0,updated=0;
  for(const r of remote||[]){
    if(!r||!r.id)continue;
    let i=out.findIndex(c=>c.id===r.id);
    if(i<0)i=out.findIndex(c=>!used.has(c.id)&&sameCust(c,r));
    if(i>=0){
      used.add(out[i].id);
      const prev=out[i], next={...prev, name:r.name||prev.name, company:r.company!==undefined&&r.company!==''?r.company:prev.company,
        phone:r.phone!==undefined&&r.phone!==''?r.phone:prev.phone, email:r.email||prev.email, address:r.address||prev.address};
      if(r.booking)next.booking={...(prev.booking||{}),...r.booking};
      out[i]=next;updated++}
    else{out.push({id:r.id,name:r.name||'',company:r.company||'',phone:r.phone||'',email:r.email||'',address:r.address||'',booking:r.booking||null});used.add(r.id);added++}}
  return{customers:out,added,updated}}
function customerOptionLabel(c){
  let s=c&&c.name||'Customer';if(c&&c.company)s+=' ('+c.company+')';
  const b=c&&c.booking;if(!b)return s;
  const bits=[];if(b.start)bits.push(fmt(b.start)+(b.end&&b.end!==b.start?'–'+fmt(b.end):''));
  if(b.siteAddress)bits.push(b.siteAddress);else if(b.po)bits.push('PO '+b.po);
  return bits.length?s+' — '+bits.join(', '):s}
function bookingSummaryText(c){
  const b=c&&c.booking;if(!b)return'';
  const lines=[];if(b.siteAddress)lines.push('Site: '+b.siteAddress);
  if(b.start||b.end)lines.push('Hire: '+(b.start?fmt(b.start):'?')+' to '+(b.end?fmt(b.end):'?')+(b.time?' at '+b.time:''));
  if(b.item)lines.push('Item: '+b.item);if(b.po)lines.push('PO: '+b.po);if(b.invoice)lines.push('Invoice: '+b.invoice);
  if(b.notes)lines.push(b.notes);return lines.join('\n')}
/** Field values to apply from a customer booking. current values equal to defaults (e.g. today's date) count as empty. Never overwrites a non-empty, non-default field. */
function bookingPrefill(cust, current, items, defaults){
  const cur=current||{}, def=defaults||{}, empty=(v,d)=>!String(v??'').trim()||(d!==undefined&&d!==null&&String(v)===String(d));
  const out={}, b=cust&&cust.booking;
  const site=b&&b.siteAddress||(cust&&cust.address)||'';
  if(site&&empty(cur.delAddr, def.delAddr))out.delAddr=site;
  if(!b)return out;
  if(b.start&&empty(cur.start, def.start))out.start=b.start;
  if(b.end&&empty(cur.end, def.end))out.end=b.end;
  if(b.time&&empty(cur.time, def.time))out.time=b.time;
  if(b.prepaid&&empty(cur.prepaid, def.prepaid))out.prepaid=b.prepaid;
  if(b.invoice&&empty(cur.invoice, def.invoice))out.invoice=b.invoice;
  if(b.payMethod&&empty(cur.payMethod, def.payMethod))out.payMethod=b.payMethod;
  if(b.item&&empty(cur.itemId, def.itemId)){const it=(items||[]).find(i=>String(i.name||'').trim().toLowerCase()===String(b.item).trim().toLowerCase());if(it)out.itemId=it.id}
  if(b.po)out.po=b.po;if(b.notes)out.notes=b.notes;return out}
function customersRequestUrl(base,pin){const u=String(base||'')+(String(base||'').indexOf('?')>=0?'&':'?')+'action=customers';return pin?u+'&pin='+encodeURIComponent(pin):u}
function isValidPin(p){return/^\d{4,8}$/.test(String(p||''))}
/** Classify a customers-endpoint JSON body. Returns {ok:true,customers} or {ok:false,error,code?}. Never treats a pin/locked error as a customer list. */
function interpretCustomersResponse(data){
  if(data&&data.ok===false){const e=String(data.error||'pin');const code=(e==='pin'||e==='locked')?e:'error';return{ok:false,error:e,code}}
  if(!data||data.ok!==true||!Array.isArray(data.customers))return{ok:false,error:(data&&data.error)||'Bad customers response',code:'error'};
  return{ok:true,customers:data.customers}}
// ---------- customer sync (end pure) ----------
// Fetch Bookings from the Apps Script (GET ?action=customers&pin=...). Timeout, never blocks the UI, never deletes local customers. Offline is a no-op.
const SYNC_MS=8000;
let customerSyncing=null,pinPromptedThisLaunch=false,pinLockedThisLaunch=false,pinPromptPending=null;
async function fetchCustomersRemote(pin){if(!UPLOAD_URL)return null;if(typeof navigator!=='undefined'&&navigator.onLine===false)return null;
  const ctl=new AbortController(),t=setTimeout(()=>ctl.abort(),SYNC_MS);
  try{const res=await fetch(customersRequestUrl(UPLOAD_URL,pin),{method:'GET',signal:ctl.signal,cache:'no-store'});
    if(!res.ok)throw new Error('HTTP '+res.status);
    const data=await res.json();
    const parsed=interpretCustomersResponse(data);
    if(!parsed.ok){const err=new Error(parsed.error);err.code=parsed.code;throw err}
    return parsed.customers}
  finally{clearTimeout(t)}}
function promptForPin(opts){
  if(typeof document==='undefined')return Promise.resolve(null);
  if(pinPromptPending)return pinPromptPending;
  const wrong=opts&&opts.wrong;
  pinPromptPending=new Promise(resolve=>{
    if($('#pinModal'))$('#pinModal').remove();
    const el=document.createElement('div');el.id='pinModal';el.className='pinmodal';el.setAttribute('role','dialog');el.setAttribute('aria-labelledby','pinTitle');
    el.innerHTML=`<div class="card"><h2 id="pinTitle">Customer sync PIN</h2><p class="hint" id="pinHint">${wrong?'That PIN was not accepted. Enter the customer PIN.':'Enter the customer PIN to sync customers.'}</p><label for="pinInput">PIN</label><input id="pinInput" type="password" inputmode="numeric" pattern="[0-9]*" minlength="4" maxlength="8" autocomplete="one-time-code" autocapitalize="off" spellcheck="false"><p class="err" id="pinErr" hidden></p><button type="button" class="btn wide" id="pinOk">Continue</button><button type="button" class="btn sec wide" id="pinSkip">Not now</button></div>`;
    document.body.appendChild(el);
    const input=$('#pinInput'),err=$('#pinErr');
    const finish=v=>{el.remove();pinPromptPending=null;resolve(v)};
    input.addEventListener('input',()=>{input.value=String(input.value||'').replace(/\D/g,'').slice(0,8);err.hidden=true});
    const submit=()=>{const p=String(input.value||'').replace(/\D/g,'');if(!isValidPin(p)){err.hidden=false;err.textContent='Enter the customer PIN (4 to 8 digits)';input.focus();return}finish(p)};
    $('#pinOk').onclick=submit;
    $('#pinSkip').onclick=()=>finish(null);
    input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();submit()}});
    setTimeout(()=>input.focus(),50);
  });
  return pinPromptPending}
async function askForPin(opts){
  pinPromptedThisLaunch=true;
  const p=await promptForPin(opts);
  if(p)await put('customersPin',p);
  return p||null}
async function syncCustomers(opts){if(customerSyncing)return customerSyncing;if(pinLockedThisLaunch){if(typeof toast==='function')toast('Customer sync is locked. Try again later.');return{ok:false,error:'locked',locked:true}}
  const silent=!opts||opts.silent!==false;
  customerSyncing=(async()=>{try{
      if(typeof navigator!=='undefined'&&navigator.onLine===false)return{ok:false,skipped:true};
      let pin=await get('customersPin','');
      let prompted=false;
      if(!isValidPin(pin)){
        if(silent&&pinPromptedThisLaunch)return{ok:false,skipped:true,error:'pin'};
        pin=await askForPin();prompted=true;
        if(!isValidPin(pin))return{ok:false,skipped:true,error:'pin'}}
      const tryFetch=async(p)=>{const remote=await fetchCustomersRemote(p);if(!remote)return{ok:false,skipped:true};
        const local=await get('customers',[]);const{customers,added,updated}=mergeCustomers(local,remote);
        await put('customers',customers);await put('customersSyncedAt',new Date().toISOString());
        return{ok:true,added,updated,count:remote.length}};
      try{return await tryFetch(pin)}
      catch(e){
        if(e&&e.code==='locked'){pinLockedThisLaunch=true;if(typeof toast==='function')toast('Customer sync is locked. Try again later.');return{ok:false,error:'locked',locked:true}}
        if(e&&e.code==='pin'){
          await del('customersPin');
          if(prompted||(silent&&pinPromptedThisLaunch)){if(typeof toast==='function')toast('That PIN was not accepted');return{ok:false,error:'pin'}}
          const next=await askForPin({wrong:true});prompted=true;
          if(!isValidPin(next)){return{ok:false,error:'pin'}}
          try{return await tryFetch(next)}
          catch(e2){
            if(e2&&e2.code==='locked'){pinLockedThisLaunch=true;if(typeof toast==='function')toast('Customer sync is locked. Try again later.');return{ok:false,error:'locked',locked:true}}
            if(e2&&e2.code==='pin'){await del('customersPin');if(typeof toast==='function')toast('That PIN was not accepted');return{ok:false,error:'pin'}}
            throw e2}}
        throw e}}
    catch(e){const err=String(e&&e.message||e);if(!silent)throw e;return{ok:false,error:err}}
    finally{customerSyncing=null}})();
  return customerSyncing}
function kickCustomerSync(){syncCustomers({silent:true})}
function syncedAtLabel(iso){if(!iso)return'Customers not synced yet';const d=new Date(iso);if(isNaN(d))return'Customers not synced yet';return'Customers synced '+pad2(d.getHours())+':'+pad2(d.getMinutes())}

// ---------- leave base (pure: no DOM, tested by /workspace/out/leave-base.test.js) ----------
// Packing check done at the Bury base before a delivery. Callüm's list first, then the agreed extras.
// when: 'pw2' = only when lifting a Powerwall 2, 'tracki' = only when leaving the Tracki on site.
const LB_ITEMS=[
 {id:'dolly',name:'Dolly'},{id:'ramps',name:'Ramps'},{id:'strap',name:'Strap',hint:'Needed because you are lifting a Powerwall 2',when:'pw2'},
 {id:'pump',name:'Tyre pump'},{id:'drill',name:'Drill'},{id:'tiedowns',name:'Tie down straps'},{id:'tracki',name:'Tracki',hint:'Being left on site',when:'tracki'},
 {id:'socket',name:'Socket for screw'},{id:'sparesocket',name:'Spare socket'},{id:'drillbatt',name:'Batteries and charger for the drill'},
 {id:'device',name:'iPad or phone with the latest version of the app installed'},
 {id:'dollycheck',name:'Quick dolly check',hint:'Wheels, brakes, clamps, lifting bars and straps',extra:1},{id:'ppe',name:'PPE',hint:'Boots, gloves, hi-vis',extra:1},
 {id:'firstaid',name:'Travel first aid kit',extra:1},{id:'torch',name:'Torch',hint:'For early/dark load-ups',extra:1},{id:'charger',name:'Phone charger',extra:1},
 {id:'fuel',name:'Full tank of fuel',extra:1},{id:'blanket',name:'Blanket or sheet to protect the vehicle interior',hint:'Especially when using a personal car',extra:1},
 {id:'paperwork',name:'Paperwork on the iPad or printed',hint:"RAMS, agreement, and Dylan's morning brief",extra:1}];
// Text used in the saved record and in Dylan's message, e.g. "PPE (boots, gloves, hi-vis)".
const lbItemText=i=>i.hint&&!i.when?`${i.name} (${(/^[A-Z][a-z]/.test(i.hint)?i.hint.charAt(0).toLowerCase()+i.hint.slice(1):i.hint)})`:i.when==='pw2'?'Strap (lifting Powerwall 2)':i.when==='tracki'?'Tracki (left on site)':i.name;
function lbVisibleItems(pw2,tracki){return LB_ITEMS.filter(i=>!i.when||(i.when==='pw2'?pw2==='yes':tracki==='yes'))}
// s: {customerName, pw2:'yes'|'no'|'', tracki, ticked:[ids], contactInfo, parking, driver, date, time}. Returns the list of things still missing.
function lbValidate(s){const e=[];if(!String(s.customerName||'').trim())e.push('Customer name');
 if(s.pw2!=='yes'&&s.pw2!=='no')e.push('Lifting a Powerwall 2? (Yes/No)');if(s.tracki!=='yes'&&s.tracki!=='no')e.push('Leaving Tracki on site? (Yes/No)');
 const t=new Set(s.ticked||[]),miss=lbVisibleItems(s.pw2,s.tracki).filter(i=>!t.has(i.id));if(miss.length)e.push(`Tick ${miss.map(i=>i.name).join(', ')}`);
 if(!String(s.contactInfo||'').trim())e.push('Delivery contact info');if(!String(s.parking||'').trim())e.push('Parking details for the van');
 if(!String(s.driver||'').trim())e.push('Driver');if(!s.date)e.push('Date');if(!s.time)e.push('Time');return e}
// Notify body POSTed to UPLOAD_URL. No pdf property: the Apps Script tells it apart from a PDF upload by kind === 'LeaveBase'.
function lbBody(rec,token){const c=rec.customer||{};return{token,id:rec.id,kind:'LeaveBase',customer:{name:c.name||'',company:c.company||''},
 meta:{driver:rec.driver||'',date:rec.date||'',time:rec.time||'',company:c.company||'',contact:c.name||'',contactInfo:rec.contactInfo||'',parking:rec.parking||'',
  powerwall2:!!rec.powerwall2,trackiOnSite:!!rec.trackiOnSite,items:[...(rec.items||[])],savedAt:rec.savedAt||''}}}
// ---------- leave base (end pure) ----------
// ---------- phone enquiries (pure: no DOM, tested by /workspace/hire-tests/enquiry.test.js) ----------
// v16: enquiries taken on the phone. Stored only on this device in the IndexedDB 'enquiries' store (DB version 2). No network calls.
const APP_VERSION='v18';
const ENQ_STATUS=[['new','New'],['quoted','Quoted'],['booked','Booked'],['lost','Lost']];
const ENQ_LEN=[['same','Same day'],['multi','Multi-day'],['unsure','Not sure']];
const ENQ_YNM=[['yes','Yes'],['no','No'],['maybe','Maybe']];
const ENQ_LIFT=[['Powerwall 3','Powerwall 3'],['Powerwall 2','Powerwall 2'],['Other','Other']];
const ENQ_WINDOWS=['Before 8am','8am-10am','10am-12pm','12pm-2pm','2pm-4pm','4pm-6pm','Any time'];
const ENQ_HEARD=['Google','Facebook','Instagram','Word of mouth','Installer recommendation','Tesla','Returning customer','Other'];
const ENQ_ROLES=['Installer','Electrician','Homeowner','Site manager','Office / admin'];
const enqLabel=(opts,v)=>{const o=opts.find(o=>o[0]===v);return o?o[1]:''};
const enqStr=v=>String(v??'').trim();
function enqValidate(r){return enqStr(r&&r.name)||enqStr(r&&r.phone)?[]:['Caller name or phone']}
function enqTitle(r){const n=enqStr(r.name),c=enqStr(r.company);return n&&c?`${n} (${c})`:n||c||enqStr(r.phone)||'Enquiry'}
function enqSort(list){return [...(list||[])].sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')))}
function enqTel(p){return enqStr(p).replace(/[^\d+]/g,'')}
function enqDates(r){const s=r.start?fmt(r.start):'',e=r.end&&r.end!==r.start?fmt(r.end):'';let t=s&&e?`${s} to ${e}`:s||(e?`to ${e}`:'');if(r.flexible)t=t?`${t} (flexible)`:'Flexible';return t}
// Follow-up is due when a date is set, it is today or earlier, and the enquiry is still New or Quoted.
function enqDue(r,todayStr){return!!(r.followUp&&r.followUp<=todayStr&&(r.status||'new')!=='booked'&&r.status!=='lost')}
function enqSummaryText(r){const L=[],add=(k,v)=>{v=enqStr(v);if(v)L.push(`${k}: ${v}`)};
 L.push(`Phone enquiry${r.callDate?' - '+fmt(r.callDate):''}${r.callTime?' '+r.callTime:''}`);
 add('Status',enqLabel(ENQ_STATUS,r.status||'new'));
 add('Caller',r.name);add('Phone',r.phone);add('Email',r.email);add('Company',r.company);add('Role',r.role);
 add('Company address',r.companyAddr);add('Site address',r.siteAddr);
 add('Hire dates',enqDates(r));add('Length',enqLabel(ENQ_LEN,r.length));add('Delivery window',r.delWindow);add('Collection window',r.colWindow);add('Item',r.item);
 const lift=[r.lift,r.liftDetail].map(enqStr).filter(Boolean).join(' - ');if(lift)add('Lifting',(+r.liftQty>0?`${+r.liftQty} x `:'')+lift);
 add('Access',r.access);add('Installer',[r.installerName,r.installerPhone].map(enqStr).filter(Boolean).join(', '));
 add('Heard about us',r.heard);add('Wants Callum on site as electrician',enqLabel(ENQ_YNM,r.electrician));
 add('Quote',enqStr(r.quote)?'£'+enqStr(r.quote).replace(/^£\s*/,''):'');add('Quote notes',r.quoteNotes);
 add('Follow up by',r.followUp?fmt(r.followUp):'');add('Notes',r.notes);
 return L.join('\n')}
// A Delivery form draft (same shape the Delivery screen restores) prefilled from an enquiry.
// Uses the saved customer when name + company match one; otherwise fills in a new customer.
function enqDeliveryDraft(r,custs,its){const v={fulfil:'delivery'},segs={},n=s=>enqStr(s).toLowerCase();
 const c=(custs||[]).find(c=>sameCust(c,{name:r.name,company:r.company}));
 if(c){segs.custType='existing';v.custSel=c.id}
 else{segs.custType='new';v.cName=enqStr(r.name);v.cCompany=enqStr(r.company);v.cPhone=enqStr(r.phone);v.cEmail=enqStr(r.email);v.cAddr=enqStr(r.companyAddr)||enqStr(r.siteAddr)}
 const site=enqStr(r.siteAddr)||(c?enqStr(c.address):'')||enqStr(r.companyAddr);if(site)v.delAddr=site;
 if(r.start){v.start=r.start;v.end=r.end&&r.end>=r.start?r.end:r.start}
 const it=(its||[]).find(i=>n(i.name)&&n(i.name)===n(r.item));if(it){v.item=it.id;if(it.serial)v.serial=it.serial}
 return{savedAt:new Date().toISOString(),fromEnquiry:r.id||'',data:{v,segs,photos:[],sigs:{}}}}
// ---------- phone enquiries (end pure) ----------
// ---------- navigation ----------
// A simple back stack so ← returns to the screen you came from (e.g. Settings -> the form you left).
let cur='home';const stack=[];let form=null;
function setHeader(t,back){$('#title').textContent=t;$('#back').hidden=!back}
async function leaveOk(){if(!form||!form.hasContent())return true;await form.flush();
 if(!confirm('Leave this form? Your progress is saved as a draft and will be restored when you come back.'))return false;form=null;return true}
async function go(v,...a){if(v===cur&&v!=='home')return;if(!await leaveOk())return;if(v==='home')stack.length=0;else if(cur!=='saved')stack.push(cur);cur=v;history.pushState({v},'');await VIEWS[v](...a)}
async function back(fromPop){if(!await leaveOk()){if(fromPop)history.pushState({v:cur},'');return}let v=stack.pop()||'home';while(v===cur&&stack.length)v=stack.pop();if(v===cur)v='home';cur=v;await VIEWS[v]()}
$('#back').onclick=()=>back(false);$('#settingsBtn').onclick=()=>go('settings');
addEventListener('popstate',()=>{if(cur!=='home')back(true)});
addEventListener('beforeunload',e=>{if(form&&form.dirty){form.flush();e.preventDefault();e.returnValue=''}});
// ---------- shared UI pieces ----------
function seg(name,opts,val){return `<div class="seg" data-seg="${name}">${opts.map(([v,l])=>`<button type="button" data-v="${v}" class="${v===val?'on':''}${v===val&&(v==='defect'||v==='worse')?' bad':''}">${l}</button>`).join('')}</div>`}
function segVal(n){const b=app.querySelector(`[data-seg="${n}"] .on`);return b?b.dataset.v:''}
function setSeg(n,v){app.querySelectorAll(`[data-seg="${n}"] button`).forEach(b=>{b.classList.toggle('on',b.dataset.v===v);b.classList.toggle('bad',b.dataset.v===v&&(v==='defect'||v==='worse'))})}
function bindSegs(onchange){app.querySelectorAll('.seg').forEach(s=>s.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;setSeg(s.dataset.seg,b.dataset.v);onchange&&onchange(s.dataset.seg,b.dataset.v)}))}
// pre = delivery record when used at collection, so items already defective at delivery are shown as pre-existing
function preDefect(pre,c){if(!pre||!pre.checks)return null;return pre.checks.find(k=>k.name===c.name&&k.status==='defect')||null}
function conditionHTML(pre){return `<div class="card"><h2>Condition checklist</h2><p class="hint">Standard charges from the hire terms (clause 9.2)${pre?'. Items marked at delivery are pre-existing: they are only charged if marked Worsened.':''}</p>${CHECKS.map((c,i)=>{const p=preDefect(pre,c);
 return `<div class="row"><span>${esc(c.name)}<br><small class="hint">${esc(c.charge)}</small>${p?`<br><small class="pre">Defect at delivery: ${esc(p.note||pre.notes||'no note')}</small>`:''}</span>${p?seg('chk'+i,[['same','Unchanged'],['worse','Worsened']],'same'):seg('chk'+i,[['ok','OK'],['defect','Defect']],'ok')}</div>
 <input id="cnote${i}" class="cnote" placeholder="${p?'What has got worse?':'Note for this defect (optional)'}" hidden>`}).join('')}
<label>Defect notes</label><textarea id="notes" placeholder="Describe any damage or missing parts"></textarea>
<label>Defect photos</label><input type="file" id="photoIn" accept="image/*" capture="environment" multiple><div class="photos" id="photos"></div></div>`}
function syncNotes(){CHECKS.forEach((c,i)=>{const v=segVal('chk'+i);const e=$('#cnote'+i);if(e)e.hidden=!(v==='defect'||v==='worse')})}
function trackingHTML(){return `<div class="card" id="trackCard"><h2>Tracking</h2><label>Tracking fitted?</label>${seg('tracking',[['yes','Yes'],['no','No']],'')}<div id="trackDetails" hidden><p class="hint">Add pictures of the tracker attached, with the zip-tie serial numbers visible.</p><label>Tracker photos</label><input type="file" id="trackPhotoIn" accept="image/*" capture="environment" multiple><div class="photos" id="trackPhotos"></div><label for="trackSerials">Zip-tie serial numbers</label><textarea id="trackSerials" placeholder="Serial numbers of the zip ties"></textarea></div></div>`}
function syncTracking(){const el=$('#trackDetails');if(el)el.hidden=segVal('tracking')!=='yes'}
function readTracking(){const fitted=segVal('tracking');return fitted==='yes'?{tracking:'yes',trackingSerials:(($('#trackSerials')||{}).value||'').trim(),trackingPhotos:[...trackPhotos]}:{tracking:fitted||'',trackingSerials:'',trackingPhotos:[]}}
function trackingCheckHTML(d){if(!d||d.tracking!=='yes')return '';const s=String(d.trackingSerials||'').trim();return `<div class="card" id="trackCheck"><h2>Tracking</h2><p>A tracker was fitted at delivery.</p>${s?`<label>Zip-tie serial numbers</label><input value="${esc(s)}" readonly>`:'<p class="hint">No zip-tie serial numbers were recorded.</p>'}<p class="hint">Check the zip ties are still intact.</p></div>`}
const ID_TYPES={licence:'Driving licence',passport:'Passport',other:'Other'};
function idTypeLabel(v){return ID_TYPES[v]||(v?String(v):'Not recorded')}
function idPhotoHTML(){return `<div class="card" id="idCard" hidden><h2>Customer ID</h2><p class="hint">Take a photo of their ID. Front and back if it has two sides.</p><label>ID type</label>${seg('idType',[['licence','Driving licence'],['passport','Passport'],['other','Other']],'')}<label>ID photos</label><input type="file" id="idPhotoIn" accept="image/*" capture="environment" multiple><div class="photos" id="idPhotos"></div><label for="idNote">ID notes</label><textarea id="idNote" placeholder="Optional, e.g. licence number or expiry"></textarea></div>`}
function syncIdPhoto(){const el=$('#idCard');if(el)el.hidden=(($('#fulfil')||{}).value!=='self')}
function readIdPhoto(){const self=(($('#fulfil')||{}).value==='self');return self?{idType:segVal('idType')||'',idNote:(($('#idNote')||{}).value||'').trim(),idPhotos:[...idPhotos]}:{idType:'',idNote:'',idPhotos:[]}}
function sigHTML(){return `<div class="card"><h2>Customer signature</h2><label>Customer printed name</label><input id="custSigName"><canvas class="sig" id="custSig"></canvas><button type="button" class="btn sec" data-clear="custSig">Clear</button></div>
<div class="card"><h2>Driver signature</h2><label>Driver printed name</label><input id="drvSigName"><canvas class="sig" id="drvSig"></canvas><button type="button" class="btn sec" data-clear="drvSig">Clear</button></div>`}
async function driverHTML(dateLabel,dateHTML,timeLabel){const d=await get('drivers',[]);const last=await get('lastDriver',d[0]||'');
 return `<div class="card"><h2>Driver &amp; time</h2><label>Driver</label><select id="driver">${d.map(n=>`<option${n===last?' selected':''}>${esc(n)}</option>`).join('')}<option value="__new"${d.length?'':' selected'}>+ New driver...</option></select>
 <div id="driverNewWrap" hidden><label>New driver name</label><input id="driverNew" autocomplete="off"></div>
 ${dateHTML}<label>${timeLabel}</label><input type="time" id="time" value="${nowTime()}"></div>`}
function driverName(){const v=$('#driver').value;return v==='__new'?$('#driverNew').value.trim():v}
// Leave base has no signature pads, so #drvSigName may not exist.
function bindDriver(){const sn=$('#drvSigName');const s=()=>{$('#driverNewWrap').hidden=$('#driver').value!=='__new';const n=driverName();if(sn&&n&&!sn.dataset.edited)sn.value=n};
 $('#driver').addEventListener('change',s);$('#driverNew').addEventListener('input',s);if(sn)sn.addEventListener('input',()=>sn.dataset.edited=1);s()}
let photos=[],trackPhotos=[],idPhotos=[];
function bindPhotos(){photos=[];const inp=$('#photoIn');if(!inp)return;inp.onchange=async e=>{for(const f of e.target.files)photos.push(await shrink(f));e.target.value='';drawPhotos();form&&form.touch()}}
function drawPhotos(){const el=$('#photos');if(!el)return;el.innerHTML=photos.map((p,i)=>`<div><img src="${p}"><button type="button" data-del="${i}">&times;</button></div>`).join('');el.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{photos.splice(+b.dataset.del,1);drawPhotos();form&&form.touch()})}
function bindTrackPhotos(){trackPhotos=[];const inp=$('#trackPhotoIn');if(!inp)return;inp.onchange=async e=>{for(const f of e.target.files)trackPhotos.push(await shrink(f));e.target.value='';drawTrackPhotos();form&&form.touch()}}
function drawTrackPhotos(){const el=$('#trackPhotos');if(!el)return;el.innerHTML=trackPhotos.map((p,i)=>`<div><img src="${p}"><button type="button" data-del="${i}">&times;</button></div>`).join('');el.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{trackPhotos.splice(+b.dataset.del,1);drawTrackPhotos();form&&form.touch()})}
function bindIdPhotos(){idPhotos=[];const inp=$('#idPhotoIn');if(!inp)return;inp.onchange=async e=>{for(const f of e.target.files)idPhotos.push(await shrink(f));e.target.value='';drawIdPhotos();form&&form.touch()}}
function drawIdPhotos(){const el=$('#idPhotos');if(!el)return;el.innerHTML=idPhotos.map((p,i)=>`<div><img src="${p}"><button type="button" data-del="${i}">&times;</button></div>`).join('');el.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{idPhotos.splice(+b.dataset.del,1);drawIdPhotos();form&&form.touch()})}
function shrink(file){return new Promise(res=>{const img=new Image();img.onload=()=>{const m=1200,s=Math.min(1,m/Math.max(img.width,img.height));const c=document.createElement('canvas');c.width=img.width*s;c.height=img.height*s;c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(img.src);res(c.toDataURL('image/jpeg',0.7))};img.src=URL.createObjectURL(file)})}
// Each signature pad has its own canvas, context and state object; pads are rebuilt every time a form is drawn.
let pads={};
function makePad(id){const c=$('#'+id),r=c.getBoundingClientRect(),dpr=window.devicePixelRatio||1;c.width=Math.max(1,r.width*dpr);c.height=Math.max(1,r.height*dpr);const x=c.getContext('2d');x.scale(dpr,dpr);x.lineWidth=2.5;x.lineCap='round';x.lineJoin='round';x.strokeStyle='#000';
 const p={id,drawn:false,c,x};let down=false;const pt=e=>{const b=c.getBoundingClientRect();return[e.clientX-b.left,e.clientY-b.top]};
 c.onpointerdown=e=>{down=true;try{c.setPointerCapture(e.pointerId)}catch(_){}const[a,b]=pt(e);x.beginPath();x.moveTo(a,b);x.lineTo(a+.1,b+.1);x.stroke();p.drawn=true};
 c.onpointermove=e=>{if(!down)return;const[a,b]=pt(e);x.lineTo(a,b);x.stroke()};c.onpointerup=c.onpointercancel=()=>{if(down){down=false;form&&form.touch()}};
 p.clear=()=>{x.save();x.setTransform(1,0,0,1,0,0);x.clearRect(0,0,c.width,c.height);x.restore();p.drawn=false};
 p.load=src=>new Promise(res=>{const i=new Image();i.onload=()=>{p.clear();x.save();x.setTransform(1,0,0,1,0,0);x.drawImage(i,0,0,c.width,c.height);x.restore();p.drawn=true;res()};i.onerror=res;i.src=src});
 p.data=()=>{const o=document.createElement('canvas');o.width=c.width;o.height=c.height;const ox=o.getContext('2d');ox.fillStyle='#fff';ox.fillRect(0,0,o.width,o.height);ox.drawImage(c,0,0);return o.toDataURL('image/jpeg',0.85)};
 return p}
function bindSigs(){pads={custSig:makePad('custSig'),drvSig:makePad('drvSig')};app.querySelectorAll('[data-clear]').forEach(b=>b.onclick=()=>{pads[b.dataset.clear].clear();form&&form.touch()})}
function readCond(pre){return{checks:CHECKS.map((c,i)=>{const v=segVal('chk'+i),note=($('#cnote'+i)||{}).value||'';const p=preDefect(pre,c);
  if(p)return{name:c.name,charge:c.charge,status:'defect',pre:true,preNote:p.note||'',change:v,note:v==='worse'?note.trim():''};
  return{name:c.name,charge:c.charge,status:v,note:v==='defect'?note.trim():''}}),notes:$('#notes').value.trim(),photos:[...photos]}}
function readSigs(err){if(!pads.custSig.drawn)err.push('Customer signature');if(!pads.drvSig.drawn)err.push('Driver signature');if(!$('#custSigName').value.trim())err.push('Customer printed name');if(!$('#drvSigName').value.trim())err.push('Driver printed name');
 const cs=pads.custSig.drawn?pads.custSig.data():'',ds=pads.drvSig.drawn?pads.drvSig.data():'';
 return{custSig:cs,drvSig:ds,custSigName:$('#custSigName').value.trim(),drvSigName:$('#drvSigName').value.trim()}}
async function rememberDriver(n){if(!n)return;const d=await get('drivers',[]);if(!d.includes(n)){d.push(n);await put('drivers',d)}await put('lastDriver',n)}
async function saveSerial(itemId,serial){const its=await items();const it=its.find(i=>i.id===itemId);if(it&&(it.serial||'')!==serial){it.serial=serial;await put('items',its)}}
// ---------- drafts (autosave of an in-progress form) ----------
function captureForm(){const f={v:{},segs:{},photos:[...photos],trackPhotos:[...trackPhotos],idPhotos:[...idPhotos],sigs:{}};
 app.querySelectorAll('input[id],select[id],textarea[id]').forEach(e=>{if(e.type==='file'||e.readOnly)return;f.v[e.id]=e.type==='checkbox'?e.checked:e.value});
 app.querySelectorAll('[data-seg]').forEach(s=>f.segs[s.dataset.seg]=segVal(s.dataset.seg));
 for(const k in pads)if(pads[k].drawn)f.sigs[k]=pads[k].data();
 if($('#drvSigName')&&$('#drvSigName').dataset.edited)f.drvEdited=1;return f}
async function applyForm(f,skip=[]){for(const[id,v]of Object.entries(f.v||{})){if(skip.includes(id))continue;const e=app.querySelector('#'+CSS.escape(id));if(!e)continue;if(e.type==='checkbox')e.checked=v;else e.value=v}
 for(const[n,v]of Object.entries(f.segs||{}))if(v)setSeg(n,v);
 photos=[...(f.photos||[])];if($('#photos'))drawPhotos();
 trackPhotos=[...(f.trackPhotos||[])];if($('#trackPhotos'))drawTrackPhotos();
 idPhotos=[...(f.idPhotos||[])];if($('#idPhotos'))drawIdPhotos();
 if(f.drvEdited&&$('#drvSigName'))$('#drvSigName').dataset.edited=1;
 for(const[k,src]of Object.entries(f.sigs||{}))if(pads[k])await pads[k].load(src)}
function startForm(key,extra){let timer=null;const F={key,dirty:false,restored:false,extra:extra||{},
 hasContent(){return F.dirty||F.restored},
 async flush(){clearTimeout(timer);if(!F.dirty||form!==F)return;const data=captureForm();Object.assign(data,F.extra.capture?F.extra.capture():{});await put(key,{savedAt:new Date().toISOString(),data})},
 touch(){if(form!==F)return;F.dirty=true;clearTimeout(timer);timer=setTimeout(()=>F.flush(),500)},
 async discard(){clearTimeout(timer);F.dirty=false;F.restored=false;await del(key)}};
 form=F;return F}
// one set of listeners for every form: any edit marks the current form dirty and schedules a draft save
app.addEventListener('change',e=>{const l=e.target.closest&&e.target.closest('.lbi');if(l&&e.target.checked)l.classList.remove('miss')});
app.addEventListener('input',()=>form&&form.touch());app.addEventListener('change',()=>form&&form.touch());app.addEventListener('click',e=>{if(form&&e.target.closest('.seg button'))form.touch()});
function draftBanner(d){const t=new Date(d.savedAt);return`<div class="card draft" id="draftBar"><b>Draft restored</b> <span class="hint">(saved ${pad2(t.getDate())}/${pad2(t.getMonth()+1)} ${pad2(t.getHours())}:${pad2(t.getMinutes())})</span><button type="button" class="btn sec" id="discardDraft">Discard draft</button></div>`}
// ---------- home ----------
async function home(){cur='home';form=null;setHeader('Powerwall Dolly Hire',false);const hires=await get('hires',[]);const act=hires.filter(h=>!h.collection).length;
 const dd=await get('draft-delivery'),dc=await get('draft-collection'),dl=await get('draft-leave-base'),de=await get('draft-enquiry'),ne=(await enqAll()).length;
 app.innerHTML=`<button class="big lb" id="goLb">Leave base${dl?'<div style="font-size:15px;font-weight:500;margin-top:6px">Draft in progress</div>':''}</button><button class="big del" id="goDel">Delivery${dd?'<div style="font-size:15px;font-weight:500;margin-top:6px">Draft in progress</div>':''}</button><button class="big col" id="goCol">Collection<div style="font-size:15px;font-weight:500;margin-top:6px">${act} active hire${act===1?'':'s'}${dc?' &middot; draft in progress':''}</div></button><button class="big enq" id="goEnq">Phone enquiry<div style="font-size:15px;font-weight:500;margin-top:6px">${ne} saved${de?' &middot; draft in progress':''}</div></button>
 <div class="card pend" id="pendCard" hidden><span id="pendTxt"></span><button class="btn" id="pendRetry">Retry now</button></div>
 <div class="card pend" id="lbPendCard" hidden><span id="lbPendTxt"></span><button class="btn" id="lbPendRetry">Retry now</button></div>
 <p class="hint" style="text-align:center">${BIZ.email} &middot; ${BIZ.phone}</p>`;
 $('#goLb').onclick=()=>go('leaveBase');$('#goDel').onclick=()=>go('delivery');$('#goCol').onclick=()=>go('collection');$('#goEnq').onclick=()=>go('enquiry','new');
 $('#pendRetry').onclick=async()=>{$('#pendRetry').disabled=true;$('#pendTxt').textContent='Saving to Google Drive...';const r=await flushQueue(true);if(r.fail)toast(`${r.fail} PDF${r.fail===1?'':'s'} still not saved: ${r.lastError}`);else if(r.ok)toast('Saved to Google Drive');refreshPending()};
 $('#lbPendRetry').onclick=async()=>{$('#lbPendRetry').disabled=true;$('#lbPendTxt').textContent='Telling Dylan...';const r=await flushNotify();if(r.fail)toast(`Dylan still not told: ${r.lastError}`);else if(r.ok)toast('Dylan has been told');refreshNotifyPending()};
 refreshPending();refreshNotifyPending();scrollTo(0,0)}
async function refreshPending(){const c=$('#pendCard');if(!c)return;const q=await get('uploadQueue',[]);c.hidden=!q.length;$('#pendRetry').disabled=false;
 $('#pendTxt').innerHTML=`<b>${q.length} PDF${q.length===1?'':'s'} waiting to save to Google Drive.</b><br><small class="hint">Kept on this tablet; the app retries when there's signal.</small>${queueListHTML(q)}`;bindRemoveQueue(c)}
// ---------- delivery ----------
async function delivery(){setHeader('Delivery',true);form=null;const custs=await get('customers',[]);const its=await items();const draft=await get('draft-delivery');
 app.innerHTML=`${draft?draftBanner(draft):''}<div class="card"><h2>Customer</h2>${seg('custType',[['existing','Existing'],['new','New']],custs.length?'existing':'new')}
 <div id="custExisting"><label>Select customer</label><select id="custSel"><option value="">-- choose --</option>${custs.map(c=>`<option value="${c.id}">${esc(customerOptionLabel(c))}</option>`).join('')}</select><div id="bookSum" class="booksum" hidden></div></div>
 <div id="custNew"><label>Name</label><input id="cName" autocomplete="off"><label>Company</label><input id="cCompany"><label>Phone</label><input id="cPhone" type="tel"><label>Email</label><input id="cEmail" type="email"><label>Address</label><textarea id="cAddr"></textarea></div></div>
 <div class="card"><h2>Payment</h2><label>Prepaid?</label>${seg('prepaid',[['yes','Yes'],['no','No']],'')}
 <div id="payYes" hidden><label>Invoice number</label><input id="invoice"></div>
 <div id="payNo" hidden><label>Payment method</label><select id="payMethod"><option value="">-- choose --</option><option>BACS</option><option>Card</option><option>Cash</option></select>
 <label class="chk"><input type="checkbox" id="payConf"> Payment confirmed</label></div></div>
 <div class="card"><h2>Hire</h2><label>Item</label><select id="item"><option value="">-- choose --</option>${its.map(i=>`<option value="${i.id}">${esc(i.name)}</option>`).join('')}</select>
 <label>Dolly serial number</label><input id="serial" autocomplete="off" placeholder="Fills in from the saved item">
 <label>Fulfilment</label><select id="fulfil"><option value="delivery">Delivery</option><option value="self">Self-collection</option></select>
 <div id="addrWrap"><label>Delivery address</label><textarea id="delAddr"></textarea></div>
 <label>Hire start</label><input type="date" id="start" value="${today()}"><label>Hire end</label><input type="date" id="end" value="${today()}">
 <div class="quick"><button type="button" class="btn sec" data-quick="1">End +1 day</button><button type="button" class="btn sec" data-quick="7">End +1 week</button></div>
 <label>Hire length</label><input id="hireLen" readonly></div>
 ${await driverHTML('','<label>Delivery date</label><input id="delDate" readonly><p class="hint">The delivery date is the hire start date.</p>','Delivery time')}
 ${idPhotoHTML()}${trackingHTML()}${conditionHTML(null)}${sigHTML()}<div id="errs" class="err"></div><div class="save"><button class="btn" id="saveBtn">Save &amp; download PDF</button></div>`;
 const showCust=t=>{$('#custExisting').hidden=t!=='existing';$('#custNew').hidden=t!=='new'};
 const showPay=v=>{$('#payYes').hidden=v!=='yes';$('#payNo').hidden=v!=='no'};
 const len=()=>{const s=$('#start').value,e=$('#end').value;$('#delDate').value=fmt(s);$('#hireLen').value=s&&e?(e<s?'End date is before start date':hireLabel({start:s,end:e})):''};
 const sync=()=>{showCust(segVal('custType'));showPay(segVal('prepaid'));$('#addrWrap').hidden=$('#fulfil').value!=='delivery';len();syncNotes();syncTracking();syncIdPhoto()};
 bindSegs((n,v)=>{if(n==='custType'){showCust(v);const sum=$('#bookSum');if(sum){if(v!=='existing')sum.hidden=true;else{const c=custs.find(c=>c.id===(($('#custSel')||{}).value||''));const t=bookingSummaryText(c);sum.hidden=!t;sum.textContent=t}}}if(n==='prepaid')showPay(v);if(n==='tracking')syncTracking();syncNotes()});
 app.querySelectorAll('[data-quick]').forEach(b=>b.onclick=()=>{if(!$('#start').value)return;$('#end').value=addDays($('#start').value,+b.dataset.quick);len();form.touch()});
 $('#start').onchange=()=>{if($('#end').value&&$('#end').value<$('#start').value)$('#end').value=$('#start').value;len()};$('#end').onchange=len;
 $('#fulfil').onchange=()=>{$('#addrWrap').hidden=$('#fulfil').value!=='delivery';syncIdPhoto()};
 const formDefaults={start:$('#start').value,end:$('#end').value,time:$('#time').value};
 const applyCustPrefill=c=>{const sum=$('#bookSum');if(sum){const t=bookingSummaryText(c);sum.hidden=!t;sum.textContent=t}
  if(!c)return;const cur={delAddr:$('#delAddr').value,start:$('#start').value,end:$('#end').value,time:$('#time').value,prepaid:segVal('prepaid'),invoice:$('#invoice').value,payMethod:$('#payMethod').value,itemId:$('#item').value};
  const p=bookingPrefill(c,cur,its,formDefaults);
  if(p.delAddr)$('#delAddr').value=p.delAddr;if(p.start)$('#start').value=p.start;if(p.end)$('#end').value=p.end;if(p.time)$('#time').value=p.time;
  if(p.prepaid){setSeg('prepaid',p.prepaid);showPay(p.prepaid)}if(p.invoice)$('#invoice').value=p.invoice;if(p.payMethod)$('#payMethod').value=p.payMethod;
  if(p.itemId){$('#item').value=p.itemId;const it=its.find(i=>i.id===p.itemId);$('#serial').value=it&&it.serial||''}len()};
 $('#custSel').onchange=()=>{const c=custs.find(c=>c.id===$('#custSel').value);applyCustPrefill(c||null)};
 $('#cAddr').oninput=()=>{$('#delAddr').value=$('#cAddr').value};
 $('#item').onchange=()=>{const it=its.find(i=>i.id===$('#item').value);$('#serial').value=it&&it.serial||''};
 bindPhotos();bindTrackPhotos();bindIdPhotos();bindSigs();bindDriver();
 const F=startForm('draft-delivery');
 if(draft){await applyForm(draft.data);F.restored=true;$('#driver').dispatchEvent(new Event('change'));const c=custs.find(c=>c.id===$('#custSel').value);const sum=$('#bookSum');if(sum){const t=bookingSummaryText(c);sum.hidden=!t;sum.textContent=t}}
 sync();
 if(draft)$('#discardDraft').onclick=async()=>{if(!confirm('Discard this draft and start a blank form?'))return;await F.discard();form=null;delivery()};
 $('#saveBtn').onclick=async()=>{const err=[];let cust;const ct=segVal('custType');
  if(ct==='existing'){cust=custs.find(c=>c.id===$('#custSel').value);if(!cust)err.push('Customer')}
  else{cust={id:uid(),name:$('#cName').value.trim(),company:$('#cCompany').value.trim(),phone:$('#cPhone').value.trim(),email:$('#cEmail').value.trim(),address:$('#cAddr').value.trim()};if(!cust.name)err.push('Customer name')}
  const pre=segVal('prepaid');if(!pre)err.push('Prepaid yes/no');if(pre==='yes'&&!$('#invoice').value.trim())err.push('Invoice number');if(pre==='no'&&!$('#payMethod').value)err.push('Payment method');
  const item=its.find(i=>i.id===$('#item').value);if(!item)err.push('Item');
  if($('#fulfil').value==='delivery'&&!$('#delAddr').value.trim())err.push('Delivery address');
  if(!$('#start').value||!$('#end').value)err.push('Hire dates');else if($('#end').value<$('#start').value)err.push('End date is before start date');
  const drv=driverName();if(!drv)err.push('Driver');if(!$('#time').value)err.push('Delivery time');
  const sig=readSigs(err);if(err.length){$('#errs').textContent='Please complete: '+err.join(', ');$('#errs').scrollIntoView({behavior:'smooth'});return}
  $('#errs').textContent='';const serial=$('#serial').value.trim();const days=hireDays($('#start').value,$('#end').value);
  const rec={id:uid(),createdAt:new Date().toISOString(),customer:cust,payment:{prepaid:pre==='yes',invoice:$('#invoice').value.trim(),method:pre==='no'?$('#payMethod').value:'',confirmed:pre==='no'&&$('#payConf').checked},
   item:{id:item.id,name:item.name,serial},fulfilment:$('#fulfil').value,address:$('#fulfil').value==='delivery'?$('#delAddr').value.trim():'',hireType:hireTypeOf(days),days,start:$('#start').value,end:$('#end').value,po:(cust.booking&&cust.booking.po)||'',
   delivery:{date:$('#start').value,time:$('#time').value,savedAt:new Date().toISOString(),driver:drv,...readCond(null),...readTracking(),...readIdPhoto(),...sig},collection:null};
  if(ct==='new'){custs.push(cust);await put('customers',custs)}
  const hires=await get('hires',[]);hires.push(rec);await put('hires',hires);await rememberDriver(drv);await saveSerial(item.id,serial);
  await F.discard();form=null;await done(await makePdf(rec,'Delivery'),'Delivery',rec)}}
// ---------- collection ----------
async function collection(){setHeader('Collection',true);form=null;const hires=await get('hires',[]);const act=hires.filter(h=>!h.collection);let draft=await get('draft-collection');
 if(draft&&!act.find(h=>h.id===draft.data.hireId)){await del('draft-collection');draft=null}
 app.innerHTML=`${draft?draftBanner(draft):''}<div class="card"><h2>Active hires</h2>${act.length?`<select id="hireSel"><option value="">-- choose hire --</option>${act.map(h=>`<option value="${h.id}">${esc(h.customer.name)} - ${esc(h.item.name)} (${fmt(h.start)} to ${fmt(h.end)})</option>`).join('')}</select>`:'<p class="hint">No active hires. Save a delivery first.</p>'}
 <div id="hireInfo"></div></div><div id="rest"></div>`;
 if(!act.length)return;let h=null;const its=await items();
 const F=startForm('draft-collection',{capture:()=>({hireId:h?h.id:'',qty:{...qty},dmgOverride})});
 let qty={},dmgOverride=false;
 if(draft){$('#discardDraft').onclick=async()=>{if(!confirm('Discard this draft and start a blank form?'))return;await F.discard();form=null;collection()}}
 const render=async(fromDraft)=>{h=act.find(x=>x.id===$('#hireSel').value);qty={};dmgOverride=false;pads={};
  if(!h){$('#rest').innerHTML='';$('#hireInfo').innerHTML='';return}
  const c=h.customer,p=h.payment||{},d=h.delivery||{};
  $('#hireInfo').innerHTML=`<label>Customer</label><input value="${esc(c.name+(c.company?' ('+c.company+')':''))}" readonly><label>Item</label><input value="${esc(h.item.name)}" readonly>
  <label>Hire dates</label><input value="${fmt(h.start)} to ${fmt(h.end)} - ${esc(hireLabel(h))}" readonly>
  <label>Payment</label><input value="${p.prepaid?'Prepaid'+(p.invoice?' (invoice '+esc(p.invoice)+')':'')+' - no hire balance due':'Not prepaid'+(p.method?' - '+esc(p.method):'')+(p.confirmed?', payment confirmed':', payment not confirmed')}" readonly>`;
  const serial=h.item.serial||((its.find(i=>i.id===h.item.id)||{}).serial)||'';
  $('#rest').innerHTML=`${await driverHTML('','<label>Collection date</label><input type="date" id="colDate">','Collection time')}
  <div class="card"><h2>Dolly</h2><label>Dolly serial number</label><input id="serial" value="${esc(serial)}"></div>
  ${trackingCheckHTML(d)}
  ${conditionHTML(d)}
  <div class="card"><h2>Collected late?</h2><p class="hint" id="lateHint"></p>${seg('late',[['no','No'],['yes','Yes']],'no')}</div>
  ${sigHTML()}<div class="card" id="dmgCard" hidden><h2>Balance owed for damages</h2><p class="hint">Only new defects and items marked Worsened are charged. Pre-existing unchanged defects are £0. Adjust quantities or override the total if needed.</p><div id="dmgList"></div>
  <label>Calculated total</label><input id="dmgCalc" readonly><label>Amount owed (£) - edit to override</label><input id="dmgAmt" type="number" inputmode="decimal" step="0.01" min="0"><label>Damage notes</label><textarea id="dmgNotes"></textarea><label>Invoice to be raised?</label>${seg('dmgInv',[['yes','Yes'],['no','No']],'yes')}</div>
  <div id="errs" class="err"></div><div class="save"><button class="btn" id="saveBtn">Save &amp; download PDF</button></div>`;
  $('#colDate').value=h.end||today();
  const sugg=()=>{const late=$('#colDate').value>h.end;$('#lateHint').textContent=`Hire end: ${fmt(h.end)}. Suggested: ${late?'YES - late':'No - on time'}.`;setSeg('late',late?'yes':'no')};
  bindSegs(n=>{if(n.startsWith('chk')){syncNotes();dmgUpdate()}});
  bindPhotos();bindSigs();bindDriver();$('#custSigName').value='';
  $('#colDate').onchange=sugg;$('#dmgAmt').oninput=()=>dmgOverride=$('#dmgAmt').value!=='';
  if(fromDraft){const fd=draft.data;qty=fd.qty||{};await applyForm(fd,['hireSel']);dmgOverride=!!fd.dmgOverride;$('#driver').dispatchEvent(new Event('change'))}else sugg();
  syncNotes();dmgUpdate(fromDraft);if(fromDraft&&draft.data.v&&draft.data.v.dmgAmt!==undefined&&dmgOverride)$('#dmgAmt').value=draft.data.v.dmgAmt;
  $('#saveBtn').onclick=save};
 const dmgItems=()=>CHECKS.map((c,i)=>({...c,i,v:segVal('chk'+i),pre:!!preDefect(h.delivery,c)})).filter(c=>c.pre?c.v==='worse':c.v==='defect').map(c=>{const unit=parseFloat(c.charge.replace(/[^0-9.]/g,''))||0,each=/each/i.test(c.charge),q=each?(qty[c.i]||1):1;return{name:c.name,charge:c.charge,unit,qty:q,each,amount:unit*q,worsened:c.pre,i:c.i}});
 const dmgUpdate=()=>{const it=dmgItems();$('#dmgCard').hidden=!it.length;
  $('#dmgList').innerHTML=it.map(d=>`<div class="row"><span>${esc(d.name)}${d.worsened?' <b class="pre">(worsened)</b>':' <b class="pre">(new)</b>'}<br><small class="hint">${esc(d.charge)}</small></span>${d.each?`<input type="number" min="1" value="${d.qty}" data-q="${d.i}" style="width:70px;flex:0 0 70px">`:''}<b style="min-width:70px;text-align:right">£${d.amount.toFixed(2)}</b></div>`).join('');
  $('#dmgList').querySelectorAll('[data-q]').forEach(e=>e.onchange=()=>{qty[e.dataset.q]=Math.max(1,parseInt(e.value)||1);dmgUpdate()});
  const tot=it.reduce((a,d)=>a+d.amount,0);$('#dmgCalc').value='£'+tot.toFixed(2);if(!dmgOverride)$('#dmgAmt').value=tot.toFixed(2)};
 const save=async()=>{const err=[];const drv=driverName();if(!drv)err.push('Driver');if(!$('#colDate').value)err.push('Collection date');if(!$('#time').value)err.push('Collection time');
  const sig=readSigs(err);if(err.length){$('#errs').textContent='Please complete: '+err.join(', ');$('#errs').scrollIntoView({behavior:'smooth'});return}
  const all=await get('hires',[]);const rec=all.find(x=>x.id===h.id);if(!rec){toast('This hire no longer exists');return}
  const di=dmgItems(),calc=di.reduce((a,d)=>a+d.amount,0),amt=di.length?(parseFloat($('#dmgAmt').value)||0):0;const serial=$('#serial').value.trim();
  rec.collection={date:$('#colDate').value,time:$('#time').value,savedAt:new Date().toISOString(),driver:drv,serial,late:segVal('late')==='yes',
   damages:{items:di.map(({i,...d})=>d),calculated:calc,amount:amt,overridden:di.length>0&&Math.abs(amt-calc)>0.001,notes:di.length?$('#dmgNotes').value.trim():'',invoice:di.length?segVal('dmgInv')==='yes':false},...readCond(h.delivery),...sig};
  if(serial&&!rec.item.serial)rec.item.serial=serial;
  await put('hires',all);await rememberDriver(drv);if(serial)await saveSerial(h.item.id,serial);await F.discard();form=null;await done(await makePdf(rec,'Collection'),'Collection',rec)};
 $('#hireSel').onchange=()=>render(false);
 if(draft){$('#hireSel').value=draft.data.hireId;await render(true);F.restored=true}}
// ---------- leave base (packing check before leaving the Bury base) ----------
// Tick-only, no PDF. Saved in IndexedDB 'leaveBase' (newest first), then Dylan is told via the notify queue.
async function leaveBase(){setHeader('Leave base',true);form=null;pads={};photos=[];trackPhotos=[];const custs=await get('customers',[]);const draft=await get('draft-leave-base');
 const tick=i=>`<label class="chk lbi" data-item="${i.id}"${i.when?` data-when="${i.when}"`:''}><input type="checkbox" id="lb_${i.id}"><span>${esc(i.name)}${i.hint?`<br><small class="hint">${esc(i.hint)}</small>`:''}</span></label>`;
 app.innerHTML=`${draft?draftBanner(draft):''}<div class="card"><h2>Customer</h2><p class="hint">Packing check before leaving the Bury base. Not the on-site delivery form.</p>${seg('custType',[['existing','Existing'],['new','New']],custs.length?'existing':'new')}
 <div id="custExisting"><label>Select customer</label><select id="custSel"><option value="">-- choose --</option>${custs.map(c=>`<option value="${c.id}">${esc(customerOptionLabel(c))}</option>`).join('')}</select><div id="bookSum" class="booksum" hidden></div></div>
 <div id="custNew"><label>Name</label><input id="cName" autocomplete="off"><label>Company</label><input id="cCompany"><label>Phone</label><input id="cPhone" type="tel"><label>Email</label><input id="cEmail" type="email"><label>Address</label><textarea id="cAddr"></textarea></div></div>
 <div class="card"><h2>This job</h2><label>Lifting a Powerwall 2?</label>${seg('pw2',[['yes','Yes'],['no','No']],'')}<label>Leaving Tracki on site?</label>${seg('tracki',[['yes','Yes'],['no','No']],'')}</div>
 <div class="card"><h2>Kit</h2>${LB_ITEMS.filter(i=>!i.extra).map(tick).join('')}</div>
 <div class="card"><h2>Safety, vehicle &amp; paperwork</h2>${LB_ITEMS.filter(i=>i.extra).map(tick).join('')}</div>
 <div class="card"><h2>Delivery details</h2><label>Delivery contact info</label><p class="hint">From Dylan's morning brief</p><textarea id="lbContact"></textarea><label>Parking details for the van</label><textarea id="lbParking"></textarea></div>
 ${await driverHTML('','<label>Date</label><input type="date" id="lbDate" value="'+today()+'">','Time')}
 <div id="errs" class="err"></div><div class="save"><button class="btn" id="saveBtn">Save &amp; tell Dylan</button></div>`;
 const showCust=t=>{$('#custExisting').hidden=t!=='existing';$('#custNew').hidden=t!=='new'};
 const syncLb=()=>{const pw2=segVal('pw2'),tr=segVal('tracki');app.querySelectorAll('.lbi[data-when]').forEach(l=>l.hidden=!(l.dataset.when==='pw2'?pw2==='yes':tr==='yes'))};
 const showBook=()=>{const c=custs.find(c=>c.id===(($('#custSel')||{}).value||''));const sum=$('#bookSum');if(!sum)return;const t=segVal('custType')==='existing'?bookingSummaryText(c):'';sum.hidden=!t;sum.textContent=t};
 bindSegs((n,v)=>{if(n==='custType'){showCust(v);showBook()}syncLb()});bindDriver();
 $('#custSel').onchange=showBook;
 const F=startForm('draft-leave-base');
 if(draft){await applyForm(draft.data);F.restored=true;$('#driver').dispatchEvent(new Event('change'))}
 showCust(segVal('custType'));syncLb();showBook();
 if(draft)$('#discardDraft').onclick=async()=>{if(!confirm('Discard this draft and start a blank form?'))return;await F.discard();form=null;leaveBase()};
 $('#saveBtn').onclick=async()=>{let cust;const ct=segVal('custType');
  if(ct==='existing')cust=custs.find(c=>c.id===$('#custSel').value);
  else cust={id:uid(),name:$('#cName').value.trim(),company:$('#cCompany').value.trim(),phone:$('#cPhone').value.trim(),email:$('#cEmail').value.trim(),address:$('#cAddr').value.trim()};
  const pw2=segVal('pw2'),tr=segVal('tracki'),vis=lbVisibleItems(pw2,tr),ticked=vis.filter(i=>$('#lb_'+i.id).checked).map(i=>i.id),drv=driverName();
  const err=lbValidate({customerName:cust&&cust.name,pw2,tracki:tr,ticked,contactInfo:$('#lbContact').value,parking:$('#lbParking').value,driver:drv,date:$('#lbDate').value,time:$('#time').value});
  if(ct==='existing'&&!cust)err[0]='Customer';
  app.querySelectorAll('.lbi').forEach(l=>l.classList.toggle('miss',!l.hidden&&!ticked.includes(l.dataset.item)));
  if(err.length){$('#errs').textContent='Please complete: '+err.join('; ');$('#errs').scrollIntoView({behavior:'smooth'});return}
  $('#errs').textContent='';const now=new Date().toISOString();
  const rec={id:'lb-'+uid(),createdAt:now,savedAt:now,customer:{id:cust.id,name:cust.name,company:cust.company||'',phone:cust.phone||'',email:cust.email||'',address:cust.address||''},
   driver:drv,date:$('#lbDate').value,time:$('#time').value,powerwall2:pw2==='yes',trackiOnSite:tr==='yes',items:vis.map(lbItemText),
   contactInfo:$('#lbContact').value.trim(),parking:$('#lbParking').value.trim(),notifiedAt:''};
  if(ct==='new'){custs.push(cust);await put('customers',custs)}
  const all=await get('leaveBase',[]);all.unshift(rec);await put('leaveBase',all);await rememberDriver(drv);
  await enqueueNotify(rec);await F.discard();form=null;lbDone(rec)}}
function lbDone(rec){cur='saved';stack.length=0;form=null;setHeader('Saved',true);const c=rec.customer||{};
 app.innerHTML=`<div class="card"><h2>Leave-base check saved &#10003;</h2><p>Saved on this device: ${esc(c.name)}${c.company?' ('+esc(c.company)+')':''}, ${fmt(rec.date)} ${esc(rec.time)}, ${rec.items.length} items ticked.</p>
 <div class="drive pending" id="lbStatus">Telling Dylan...</div><p><button class="btn wide" id="lbRetry" hidden>Retry telling Dylan</button></p>
 <p><button class="btn wide sec" id="homeBtn">Back to home</button></p></div>`;
 $('#homeBtn').onclick=()=>go('home');scrollTo(0,0);
 const attempt=async()=>{const st=$('#lbStatus'),rb=$('#lbRetry');if(!st)return;st.className='drive pending';st.textContent='Telling Dylan...';rb.hidden=true;
  try{await sendNotify(rec.id);if(!$('#lbStatus'))return;st.className='drive ok';st.innerHTML='<b>Dylan has been told the leave-base check is done.</b>'}
  catch(e){if(!$('#lbStatus'))return;st.className='drive fail';st.innerHTML=`<b>Dylan hasn't been told yet.</b> ${esc(e&&e.message||e)}<br><small>The check is saved on this device and the app will keep retrying when there's signal.</small>`;rb.hidden=false}};
 $('#lbRetry').onclick=attempt;attempt()}
// ---------- notify queue (tells Dylan a leave-base check is done) ----------
// Separate from the PDF uploadQueue so the "PDFs waiting" banners only count PDFs. Same rules: queued before the first attempt,
// leaves the queue only when the service replies ok:true, retried on open / online / foreground. The id (= leave-base record id) dedupes.
async function enqueueNotify(rec){const q=await get('notifyQueue',[]);if(!q.find(x=>x.id===rec.id)){q.push({id:rec.id,body:lbBody(rec,''),createdAt:new Date().toISOString(),tries:0,lastError:''});await put('notifyQueue',q)}return rec.id}
async function postNotify(it){if(!UPLOAD_URL)throw new Error('Notifying Dylan is not set up in this version of the app.');if(navigator.onLine===false)throw new Error('No internet connection.');
 const ctl=new AbortController(),t=setTimeout(()=>ctl.abort(),60000);let r;
 try{r=await fetch(UPLOAD_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({...it.body,token:UPLOAD_TOKEN,id:it.id}),signal:ctl.signal,redirect:'follow',cache:'no-store'})}
 catch(e){throw new Error(e&&e.name==='AbortError'?'The message service took too long to answer.':'Could not reach the message service (no signal?).')}finally{clearTimeout(t)}
 if(!r.ok)throw new Error(`Message to Dylan failed (HTTP ${r.status}).`);let j;try{j=await r.json()}catch(_){throw new Error('Unexpected reply from the message service.')}
 if(!j||!j.ok)throw new Error((j&&j.error)||'The message service refused the message.');return j}
const nInflight=new Map();
function sendNotify(id){if(nInflight.has(id))return nInflight.get(id);const p=(async()=>{const q=await get('notifyQueue',[]);const it=q.find(x=>x.id===id);
  if(!it){const lb=await get('leaveBase',[]);const d=lb.find(x=>x.id===id);if(d&&d.notifiedAt)return{id,at:d.notifiedAt};throw new Error('Message not found.')}
  try{await postNotify(it);const at=new Date().toISOString();const q2=await get('notifyQueue',[]);await put('notifyQueue',q2.filter(x=>x.id!==id));
   const lb=await get('leaveBase',[]);const d=lb.find(x=>x.id===id);if(d){d.notifiedAt=at;await put('leaveBase',lb)}return{id,at}}
  catch(e){const q2=await get('notifyQueue',[]);const x=q2.find(y=>y.id===id);if(x){x.tries=(x.tries||0)+1;x.lastError=String(e&&e.message||e);x.lastTry=new Date().toISOString();await put('notifyQueue',q2)}throw e}})().finally(()=>nInflight.delete(id));
 nInflight.set(id,p);return p}
let nFlushing=null;
function flushNotify(){if(nFlushing)return nFlushing;nFlushing=(async()=>{const q=await get('notifyQueue',[]);let ok=0,fail=0,lastError='';for(const it of q){try{await sendNotify(it.id);ok++}catch(e){fail++;lastError=String(e&&e.message||e)}}return{ok,fail,lastError}})().finally(()=>{nFlushing=null;refreshNotifyPending()});return nFlushing}
async function refreshNotifyPending(){const c=$('#lbPendCard');if(!c)return;const q=await get('notifyQueue',[]);c.hidden=!q.length;$('#lbPendRetry').disabled=false;
 $('#lbPendTxt').innerHTML=`<b>Dylan not told yet about ${q.length} leave-base check${q.length===1?'':'s'}.</b><br><small class="hint">Saved on this device; the app retries when there's signal.</small>`}
// ---------- after save ----------
function download(blob,name){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
function canShareFile(f){try{return!!(navigator.canShare&&navigator.share&&navigator.canShare({files:[f]}))}catch(_){return false}}
async function done({blob,name},kind,rec){cur='saved';stack.length=0;form=null;setHeader('Saved',true);
 // Queue the PDF in IndexedDB and wait for the write before any share/download UI, so a phone download sheet cannot drop it.
 let qid=null,enqErr=null;try{qid=(await enqueueUpload(rec,kind,blob,name)).id}catch(e){enqErr=e}
 const url=URL.createObjectURL(blob);const file=new File([blob],name,{type:'application/pdf'});const share=canShareFile(file);
 app.innerHTML=`<div class="card"><h2>Saved &#10003;</h2><p>${esc(name)} has been saved on this device.</p>
 <div class="drive pending" id="driveStatus">Saving to Google Drive...</div>
 <p><button class="btn wide" id="retryBtn" hidden>Retry saving to Drive</button></p>
 <p><button class="btn wide sec" id="shareBtn">${share?'Share PDF':'Download PDF'}</button></p>
 <p class="hint" id="shareHint">The app saves the PDF into the customer's Google Drive folder for you. Use ${share?'Share':'Download'} only if you need another copy.</p>
 <p><a class="btn wide sec" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="${url}" download="${esc(name)}" id="dlAgain">Download PDF again</a></p>
 <p><button class="btn wide sec" id="homeBtn">Back to home</button></p></div>`;
 $('#homeBtn').onclick=()=>go('home');
 $('#shareBtn').onclick=async()=>{if(canShareFile(file)){try{await navigator.share({files:[file],title:name})}catch(e){if(e&&e.name!=='AbortError')download(blob,name)}}else download(blob,name)};
 scrollTo(0,0);
 const attempt=async()=>{const st=$('#driveStatus'),rb=$('#retryBtn');if(!st)return;st.className='drive pending';st.textContent='Saving to Google Drive...';rb.hidden=true;
  try{if(!qid)qid=(await enqueueUpload(rec,kind,blob,name)).id;const r=await sendQueued(qid);if(!$('#driveStatus'))return;showDriveResult(st,r)}
  catch(e){if(!$('#driveStatus'))return;st.className='drive fail';st.innerHTML=`<b>Not saved to Google Drive yet.</b> ${esc(e&&e.message||e)}<br><small>The PDF is kept on this tablet and the app will keep retrying when there's signal.</small>`;rb.hidden=false}};
 $('#retryBtn').onclick=attempt;if(enqErr){const st=$('#driveStatus'),rb=$('#retryBtn');if(st){st.className='drive fail';st.innerHTML=`<b>Not saved to Google Drive yet.</b> ${esc(enqErr&&enqErr.message||enqErr)}<br><small>The PDF is kept on this tablet and the app will keep retrying when there's signal.</small>`}if(rb)rb.hidden=false}else attempt()}
function showDriveResult(st,r){if(r.matched){st.className='drive ok';st.innerHTML=`<b>Saved to Drive: ${esc(r.folderName||r.folder)}</b><br><small>${esc(r.folder||'')}</small>${r.url?`<br><a href="${esc(r.url)}" target="_blank" rel="noopener">Open in Drive</a>`:''}`}
 else{st.className='drive warn';st.innerHTML=`<b>Saved to Drive: ${esc(r.folderName||'00 Inbox - To File')}</b><br><small>No customer folder matched, so it needs filing into the right customer folder by hand.</small>${r.url?`<br><a href="${esc(r.url)}" target="_blank" rel="noopener">Open in Drive</a>`:''}`}}
// ---------- Drive upload queue ----------
// A PDF is queued in IndexedDB before the first upload attempt and leaves the queue only once the web app confirms the save,
// so nothing is lost with no signal. The web app de-duplicates by upload id, so a retry after a lost reply can't make a second copy.
const blobToB64=b=>new Promise((r,j)=>{const f=new FileReader();f.onload=()=>r(String(f.result).split(',')[1]||'');f.onerror=()=>j(f.error);f.readAsDataURL(b)});
function postcodeOf(a){const m=String(a||'').toUpperCase().match(/\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/);return m?`${m[1]} ${m[2]}`:''}
function jobMeta(h,kind){const isDel=kind==='Delivery',r=(isDel?h.delivery:h.collection)||{},c=h.customer||{};
 return{hireId:h.id,jobDate:isDel?(h.start||r.date||''):(r.date||''),time:r.time||'',company:c.company||'',contact:c.name||'',address:h.address||c.address||'',postcode:postcodeOf(h.address||c.address),
  item:(h.item&&h.item.name)||'',serial:(isDel?(h.item&&h.item.serial):(r.serial||(h.item&&h.item.serial)))||'',driver:r.driver||'',start:h.start||'',end:h.end||''}}
function queuedFor(q,h,kind){const hireId=h&&h.id;return (q||[]).find(x=>x.kind===kind&&(x.hireId||(x.meta&&x.meta.hireId))===hireId)}
async function enqueueUpload(h,kind,blob,name){const b64=await blobToB64(blob),hireId=h&&h.id,customer={name:(h.customer&&h.customer.name)||'',company:(h.customer&&h.customer.company)||''},meta=jobMeta(h,kind);
 const q=await get('uploadQueue',[]);let it=queuedFor(q,h,kind);
 if(it){it.name=name;it.b64=b64;it.customer=customer;it.meta=meta;it.hireId=hireId;await put('uploadQueue',q);return it}
 const lg=await get('uploadLog',[]);const prev=(lg||[]).find(x=>x.kind===kind&&x.hireId===hireId);
 it={id:(prev&&prev.id)||uid(),kind,name,b64,hireId,customer,meta,createdAt:new Date().toISOString(),tries:0,lastError:''};
 q.push(it);await put('uploadQueue',q);return it}
async function postUpload(it){if(!UPLOAD_URL)throw new Error('Drive upload is not set up in this version of the app.');if(navigator.onLine===false)throw new Error('No internet connection.');
 const ctl=new AbortController(),t=setTimeout(()=>ctl.abort(),UPLOAD_TIMEOUT);let r;
 try{r=await fetch(UPLOAD_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({token:UPLOAD_TOKEN,id:it.id,kind:it.kind,filename:it.name,customer:it.customer,meta:it.meta,pdf:it.b64}),signal:ctl.signal,redirect:'follow',cache:'no-store'})}
 catch(e){throw new Error(e&&e.name==='AbortError'?'Drive took too long to answer.':'Could not reach Google Drive (no signal?).')}finally{clearTimeout(t)}
 if(!r.ok)throw new Error(`Drive upload failed (HTTP ${r.status}).`);let j;try{j=await r.json()}catch(_){throw new Error('Unexpected reply from the Drive upload service.')}
 if(!j||!j.ok)throw new Error((j&&j.error)||'Drive upload was refused.');return j}
const inflight=new Map();
function sendQueued(id){if(inflight.has(id))return inflight.get(id);const p=(async()=>{const q=await get('uploadQueue',[]);const it=q.find(x=>x.id===id);if(!it){const lg=await get('uploadLog',[]);const d=lg.find(x=>x.id===id);if(d)return d;return{id,cancelled:true}}
  try{const r=await postUpload(it);const res={id,name:it.name,kind:it.kind,hireId:it.hireId||(it.meta&&it.meta.hireId)||'',matched:!!r.matched,folder:r.folder||'',folderName:r.folderName||'',url:r.url||'',fileId:r.fileId||'',at:new Date().toISOString()};
   const q2=await get('uploadQueue',[]);await put('uploadQueue',q2.filter(x=>x.id!==id));const lg=await get('uploadLog',[]);lg.unshift(res);await put('uploadLog',lg.slice(0,30));return res}
  catch(e){const q2=await get('uploadQueue',[]);const x=q2.find(y=>y.id===id);if(x){x.tries=(x.tries||0)+1;x.lastError=String(e&&e.message||e);x.lastTry=new Date().toISOString();await put('uploadQueue',q2)}throw e}})().finally(()=>inflight.delete(id));
 inflight.set(id,p);return p}
let flushing=null;
function flushQueue(){if(flushing)return flushing;flushing=(async()=>{const q=await get('uploadQueue',[]);let ok=0,fail=0,lastError='';for(const it of q){const still=(await get('uploadQueue',[])).find(x=>x.id===it.id);if(!still)continue;try{const r=await sendQueued(it.id);if(r&&r.cancelled)continue;ok++}catch(e){fail++;lastError=String(e&&e.message||e)}}return{ok,fail,lastError}})().finally(()=>{flushing=null;refreshPending()});return flushing}
function queueListHTML(q){return (q||[]).map(it=>`<div class="penditem"><span><b>${esc(it.name||'PDF')}</b>${it.lastError?`<br><small class="hint">${esc(it.lastError)}</small>`:''}</span><button type="button" class="btn sec" data-rmq="${esc(it.id)}">Remove</button></div>`).join('')}
async function removeQueued(id){const q=await get('uploadQueue',[]);const it=q.find(x=>x.id===id);if(!it)return false;if(!confirm(`Remove ${it.name||'this PDF'} from the waiting list? It will stay on this device, but the app will not keep trying to save it to Google Drive.`))return false;await put('uploadQueue',q.filter(x=>x.id!==id));return true}
function bindRemoveQueue(root){(root||document).querySelectorAll('[data-rmq]').forEach(b=>{b.onclick=async()=>{if(await removeQueued(b.dataset.rmq)){if(cur==='settings')settings();else refreshPending()}}})}
async function saveHireToDrive(h,kind){try{const o=await makePdf(h,kind);const it=await enqueueUpload(h,kind,o.blob,o.name);const r=await sendQueued(it.id);if(r&&r.cancelled)return r;toast('Saved to Google Drive');if(cur==='settings')settings();else refreshPending();return r}
 catch(e){toast('Not saved to Google Drive yet: '+(e&&e.message||e));if(cur==='settings')settings();else refreshPending();throw e}}
// ---------- PDF ----------
async function makePdf(h,kind){const {jsPDF}=window.jspdf;const doc=new jsPDF({unit:'mm',format:'a4',compress:true});const W=210,M=14,BOT=284;let y=0;
 const isDel=kind==='Delivery';const r=(isDel?h.delivery:h.collection)||{};const c=h.customer||{};
 const date=isDel?(h.start||r.date):r.date;const time=r.time||'';const driver=r.driver||r.drvSigName||'';
 const serial=(isDel?(h.item&&h.item.serial):(r.serial||(h.item&&h.item.serial)))||'';
 const head=()=>{doc.setFillColor(31,37,45);doc.rect(0,0,W,26,'F');doc.setFillColor(180,99,43);doc.rect(0,26,W,1.2,'F');doc.setTextColor(255);doc.setFont('helvetica','bold');doc.setFontSize(18);doc.text(BIZ.name,M,12);
  doc.setFont('helvetica','normal');doc.setFontSize(9.5);doc.text(`${BIZ.email}  |  ${BIZ.phone}  |  ${BIZ.web}`,M,20);doc.setFont('helvetica','bold');doc.setFontSize(13);doc.text(kind.toUpperCase()+' FORM',W-M,12,{align:'right'});doc.setTextColor(0);y=34};
 const need=n=>{if(y+n>BOT){doc.addPage();head();return true}return false};
 const sect=t=>{need(14);doc.setFillColor(238,240,243);doc.rect(M,y-4.5,W-2*M,7,'F');doc.setFont('helvetica','bold');doc.setFontSize(11);doc.setTextColor(31,37,45);doc.text(t,M+2,y);doc.setTextColor(0);y+=7};
 const field=(l,v)=>{const lines=doc.splitTextToSize(String(v||'-'),W-2*M-50);need(lines.length*4.6+2);doc.setFont('helvetica','bold');doc.setFontSize(9.5);doc.text(l,M+2,y);doc.setFont('helvetica','normal');doc.text(lines,M+50,y);y+=lines.length*4.6+1.2};
 // two columns of label/value pairs, each with its own heading
 const cw=(W-2*M-6)/2,lw=30;
 const colH=arr=>arr.reduce((a,[,v])=>a+doc.splitTextToSize(String(v||'-'),cw-lw-2).length*4.4+1,0);
 const twoCols=(lt,left,rt,right)=>{doc.setFontSize(9.5);const hh=Math.max(colH(left),colH(right))+8;need(hh);
  [[lt,left,M],[rt,right,M+cw+6]].forEach(([t,arr,x])=>{let yy=y;doc.setFillColor(238,240,243);doc.rect(x,yy-4.5,cw,7,'F');doc.setFont('helvetica','bold');doc.setFontSize(11);doc.setTextColor(31,37,45);doc.text(t,x+2,yy);doc.setTextColor(0);yy+=7;
   doc.setFontSize(9.5);for(const[l,v]of arr){const lines=doc.splitTextToSize(String(v||'-'),cw-lw-2);doc.setFont('helvetica','bold');doc.text(l,x+2,yy);doc.setFont('helvetica','normal');doc.text(lines,x+lw,yy);yy+=lines.length*4.4+1}});y+=hh+2};
 const addPhotoBox=async(title,ph,alias)=>{if(!ph||!ph.length)return;need(50);sect(title);const n=ph.length,cols=n===1?1:(n===2||n===4)?2:3,gap=4,inner=W-2*M-6,cellW=(inner-(cols-1)*gap)/cols,maxH=cols===1?90:cols===2?75:55;
  const dm=[];for(const s of ph)dm.push(await dims(s));let boxTop=y-1;
  const closeBox=yy=>{doc.setDrawColor(200);doc.setLineWidth(0.3);doc.roundedRect(M,boxTop,W-2*M,yy-boxTop,1.5,1.5,'S')};
  for(let i=0;i<n;i+=cols){const row=dm.slice(i,i+cols).map(d=>{const s=Math.min(cellW/d.w,maxH/d.h);return{w:d.w*s,h:d.h*s}});let rh=Math.max(...row.map(d=>d.h));
   if(y+3+rh>BOT){const avail=BOT-y-3;if(avail>=40&&i===0){const k=avail/rh;row.forEach(d=>{d.w*=k;d.h*=k});rh=avail}else{closeBox(y);doc.addPage();head();boxTop=y-1}}
   row.forEach((d,j)=>{const x=M+3+j*(cellW+gap)+(cellW-d.w)/2;doc.addImage(ph[i+j],'JPEG',x,y+2,d.w,d.h,`${alias}-${i+j}`,'FAST')});y+=rh+gap}
  closeBox(y);y+=6};
 head();
 // top line: reference, date, time, driver
 doc.setFontSize(9.5);const top=[['Reference',h.id.toUpperCase()],[kind+' date',fmt(date)],[kind+' time',time||'-'],['Driver',driver||'-']];
 top.forEach(([l,v],i)=>{const x=M+2+i*((W-2*M)/4);doc.setFont('helvetica','normal');doc.setTextColor(90);doc.setFontSize(8);doc.text(l.toUpperCase(),x,y);doc.setTextColor(0);doc.setFont('helvetica','bold');doc.setFontSize(10.5);doc.text(String(v),x,y+5)});y+=13;
 const p=h.payment||{};
 const cust=[['Name',c.name],['Company',c.company],['Phone',c.phone],['Email',c.email],['Address',c.address]];
 const hire=[['Item',h.item&&h.item.name],['Serial no.',serial||'-'],['Hire start',fmt(h.start)],['Hire end',fmt(h.end)],['Hire length',hireLabel(h)],['Fulfilment',h.fulfilment==='delivery'?'Delivery':'Self-collection']];
 if(h.fulfilment==='delivery')hire.push(['Delivery address',h.address]);
 if(isDel){cust.push(['Prepaid',p.prepaid?'Yes':'No']);if(p.prepaid)cust.push(['Invoice no.',p.invoice]);else{cust.push(['Payment method',p.method]);cust.push(['Payment conf.',p.confirmed?'Yes':'No'])}}
 else{cust.push(['Payment',p.prepaid?'Prepaid'+(p.invoice?' (inv. '+p.invoice+')':'')+' - no hire balance due':'Not prepaid'+(p.method?', '+p.method:'')+(p.confirmed?', confirmed':', not confirmed')]);
  hire.push(['Delivered',fmt(h.start||(h.delivery&&h.delivery.date))+(h.delivery&&h.delivery.time?' '+h.delivery.time:'')]);hire.push(['Collected late',r.late?'YES':'No'])}
 if(h.po)cust.push(['PO no.',h.po]);
 twoCols('Customer',cust,'Hire',hire);
 if(isDel){const d=h.delivery||{};const fitted=d.tracking==='yes'?'Yes':d.tracking==='no'?'No':'Not recorded';sect('Tracking');field('Tracking fitted',fitted);if(d.tracking==='yes'){field('Zip-tie serial numbers',(d.trackingSerials||'').trim()||'None recorded');await addPhotoBox('Tracker photos',d.trackingPhotos||[],`track-${kind}`)}}else{const d=h.delivery||{};if(d.tracking==='yes')field('Tracking at delivery','Yes'+((d.trackingSerials||'').trim()?'; zip-tie serials: '+d.trackingSerials.trim():''));else if(d.tracking==='no')field('Tracking at delivery','No')}
 if(h.fulfilment==='self'){const d=h.delivery||{};if(isDel){sect('Customer ID');field('ID type',idTypeLabel(d.idType));field('ID notes',(d.idNote||'').trim()||'None');if(d.idPhotos&&d.idPhotos.length)await addPhotoBox('ID photos',d.idPhotos,`id-${kind}`);else field('ID photos','None')}else{const bits=[];if(d.idType)bits.push(idTypeLabel(d.idType));if((d.idNote||'').trim())bits.push(d.idNote.trim());const n=(d.idPhotos||[]).length;if(n)bits.push(n+' photo'+(n===1?'':'s'));field('Customer ID at self-collection',bits.length?bits.join('; '):'Not recorded')}}
 sect('Condition checklist (hire terms cl. 9.2)');doc.setFont('helvetica','bold');doc.setFontSize(8.5);doc.setTextColor(90);doc.text('Item',M+2,y);doc.text('Standard charge',M+100,y);doc.text('Status',M+135,y);doc.setTextColor(0);y+=5;
 (r.checks||[]).forEach(k=>{need(6);doc.setFont('helvetica','normal');doc.setFontSize(9.5);doc.text(k.name,M+2,y);doc.text(k.charge||'',M+100,y);
  let st,col;if(k.pre){if(k.change==='worse'){st='WORSENED (charged)';col=[192,57,43]}else{st='PRE-EXISTING - unchanged';col=[110,110,110]}}
  else if(k.status==='defect'){st=!isDel&&r.savedAt?'NEW DEFECT':'DEFECT';col=[192,57,43]}else{st='OK';col=[27,127,75]}
  doc.setFont('helvetica','bold');doc.setTextColor(...col);doc.text(st,M+135,y);doc.setTextColor(0);y+=5;
  const notes=[];if(k.pre)notes.push('At delivery: '+(k.preNote||(h.delivery&&h.delivery.notes)||'no note'));if(k.note)notes.push((k.pre?'Now: ':'')+k.note);
  if(notes.length){doc.setFont('helvetica','italic');doc.setFontSize(8.5);doc.setTextColor(80);const ls=doc.splitTextToSize(notes.join('  |  '),W-2*M-10);need(ls.length*4);doc.text(ls,M+6,y-0.8);y+=ls.length*4;doc.setTextColor(0)}});
 y+=1;field('Defect notes',r.notes||'None');
 await addPhotoBox('Defect photos',r.photos||[],`photo-${kind}`);
 if(!isDel){const dm=r.damages;const chargeable=dm&&dm.items&&dm.items.length;
  if(!chargeable){field('Damage charges','None - £0.00'+((r.checks||[]).some(k=>k.pre)?' (pre-existing defects unchanged, not charged)':''))}else{sect('Balance owed for damages');
   doc.setFont('helvetica','bold');doc.setFontSize(8.5);doc.setTextColor(90);doc.text('Item',M+2,y);doc.text('Standard charge',M+100,y);doc.text('Qty',M+140,y);doc.text('Amount',W-M-2,y,{align:'right'});doc.setTextColor(0);y+=5.5;
   dm.items.forEach(d=>{need(7);doc.setFont('helvetica','normal');doc.setFontSize(9.5);doc.text(d.name+(d.worsened?' (worsened)':''),M+2,y);doc.text(d.charge,M+100,y);doc.text(String(d.qty),M+140,y);doc.text('£'+d.amount.toFixed(2),W-M-2,y,{align:'right'});y+=5.5});
   need(8);doc.setDrawColor(150);doc.line(M+100,y-3,W-M,y-3);doc.setFont('helvetica','bold');doc.text('Standard charges total',M+100,y+1);doc.text('£'+dm.calculated.toFixed(2),W-M-2,y+1,{align:'right'});y+=7;
   if(dm.overridden){field('Adjusted amount','£'+dm.amount.toFixed(2)+' (manually adjusted)')}
   need(9);doc.setFillColor(253,236,234);doc.rect(M,y-5,W-2*M,8,'F');doc.setFont('helvetica','bold');doc.setFontSize(11);doc.setTextColor(192,57,43);doc.text('TOTAL OWED FOR DAMAGES',M+2,y);doc.text('£'+dm.amount.toFixed(2),W-M-2,y,{align:'right'});doc.setTextColor(0);y+=9;
   field('Invoice to be raised',dm.invoice?'Yes':'No');if(dm.notes)field('Damage notes',dm.notes)}}
 need(60);sect('Signatures');const sw=(W-2*M-10)/2;const signed='Signed '+fmt(date)+(time?' '+time:'');
 // each signature gets its own image alias so the PDF can never reuse one image for both
 [['Customer',r.custSig,r.custSigName,'cust'],['Driver',r.drvSig,r.drvSigName,'drv']].forEach(([l,img,n,a],i)=>{const x=M+i*(sw+10);doc.setDrawColor(150);doc.rect(x,y,sw,32);if(img&&img.startsWith('data:image'))doc.addImage(img,'JPEG',x+1,y+1,sw-2,30,`sig-${kind}-${a}-${h.id}`);doc.setFont('helvetica','bold');doc.setFontSize(10);doc.text(`${l}: ${n||'-'}`,x,y+38);doc.setFont('helvetica','normal');doc.setFontSize(8.5);doc.text(signed,x,y+43)});y+=48;
 const n=doc.getNumberOfPages();for(let i=1;i<=n;i++){doc.setPage(i);doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(120);doc.text(`${BIZ.name} - ${kind} form - page ${i} of ${n}`,W/2,292,{align:'center'})}
 const name=`${kind}_${(c.name||'Customer').replace(/[^A-Za-z0-9]+/g,'_').replace(/^_|_$/g,'')}_${date||today()}.pdf`;return{blob:doc.output('blob'),name}}
function dims(src){return new Promise(r=>{const i=new Image();i.onload=()=>r({w:i.width||1,h:i.height||1});i.onerror=()=>r({w:4,h:3});i.src=src})}
// ---------- phone enquiries (screens) ----------
// The 'enquiries' object store (keyPath id) is created by the DB version 2 upgrade. Drafts use the kv store:
// draft-enquiry for a new enquiry, draft-enquiry-<id> for unsaved edits to a saved one.
async function enqAll(){const db=await DB;return new Promise(r=>{const q=db.transaction('enquiries').objectStore('enquiries').getAll();q.onsuccess=()=>r(enqSort(q.result||[]));q.onerror=()=>r([])})}
async function enqGet(id){const db=await DB;return new Promise(r=>{const q=db.transaction('enquiries').objectStore('enquiries').get(id);q.onsuccess=()=>r(q.result||null);q.onerror=()=>r(null)})}
async function enqTx(fn){const db=await DB;return new Promise((r,j)=>{const t=db.transaction('enquiries','readwrite');fn(t.objectStore('enquiries'));t.oncomplete=r;t.onerror=()=>j(t.error)})}
const enqPut=rec=>enqTx(s=>s.put(rec)),enqDel=id=>enqTx(s=>s.delete(id)),enqReplaceAll=list=>enqTx(s=>{s.clear();list.forEach(x=>x&&x.id&&s.put(x))});
let enqEditId=null,enqCurId=null;
const enqDraftKey=id=>id?'draft-enquiry-'+id:'draft-enquiry';
const enqOpts=(list,id)=>`<datalist id="${id}">${list.map(x=>`<option value="${esc(x)}">`).join('')}</datalist>`;
// form field id -> record property
const ENQ_FIELDS={eCallDate:'callDate',eCallTime:'callTime',eName:'name',ePhone:'phone',eEmail:'email',eCompany:'company',eRole:'role',eCompanyAddr:'companyAddr',eSiteAddr:'siteAddr',
 eStart:'start',eEnd:'end',eDelWin:'delWindow',eColWin:'colWindow',eItem:'item',eLiftQty:'liftQty',eLiftDetail:'liftDetail',eAccess:'access',eInstName:'installerName',eInstPhone:'installerPhone',
 eHeard:'heard',eQuote:'quote',eQuoteNotes:'quoteNotes',eFollow:'followUp',eNotes:'notes'};
const ENQ_SEGS={eLen:'length',eLift:'lift',eElec:'electrician',eStatus:'status'};
function enqRead(){const r={};for(const[id,k]of Object.entries(ENQ_FIELDS))r[k]=($('#'+id).value||'').trim();for(const[n,k]of Object.entries(ENQ_SEGS))r[k]=segVal(n);r.flexible=$('#eFlex').checked;if(!r.status)r.status='new';return r}
function enqFill(r){for(const[id,k]of Object.entries(ENQ_FIELDS)){const e=$('#'+id);if(e&&r[k]!==undefined&&r[k]!==null)e.value=r[k]}for(const[n,k]of Object.entries(ENQ_SEGS))if(r[k])setSeg(n,r[k]);$('#eFlex').checked=!!r.flexible}
async function enquiry(arg){if(arg==='new')enqEditId=null;else if(arg)enqEditId=arg;const editId=enqEditId;form=null;
 const rec=editId?await enqGet(editId):null;if(editId&&!rec){enqEditId=null;toast('That enquiry was deleted');return enquiry('new')}
 setHeader(rec?'Edit enquiry':'Phone enquiry',true);
 const key=enqDraftKey(editId),draft=await get(key),its=await items(),custs=await get('customers',[]),n=(await enqAll()).length;
 const cos=[...new Set(custs.map(c=>enqStr(c.company)).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
 const itemNames=its.map(i=>enqStr(i.name)).filter(Boolean);
 app.innerHTML=`${draft?draftBanner(draft):''}${rec?'':`<button type="button" class="btn sec wide" id="enqListBtn">Saved enquiries (${n})</button>`}
 <div class="card"><h2>Caller</h2><div class="two"><div><label for="eCallDate">Call date</label><input type="date" id="eCallDate" value="${today()}"></div><div><label for="eCallTime">Call time</label><input type="time" id="eCallTime" value="${nowTime()}"></div></div>
 <label for="eName">Caller name</label><input id="eName" autocomplete="off" autocapitalize="words">
 <label for="ePhone">Phone</label><input id="ePhone" type="tel" inputmode="tel" autocomplete="off">
 <label for="eEmail">Email</label><input id="eEmail" type="email" inputmode="email" autocomplete="off" autocapitalize="off">
 <label for="eCompany">Company</label><input id="eCompany" list="enqCos" autocomplete="off" autocapitalize="words">${enqOpts(cos,'enqCos')}
 <label for="eRole">Role</label><input id="eRole" list="enqRoles" autocomplete="off" placeholder="e.g. Installer">${enqOpts(ENQ_ROLES,'enqRoles')}</div>
 <div class="card"><h2>Addresses</h2><label for="eCompanyAddr">Company address</label><textarea id="eCompanyAddr" rows="2"></textarea>
 <label for="eSiteAddr">Site address</label><textarea id="eSiteAddr" rows="2" placeholder="Street, town, postcode"></textarea></div>
 <div class="card"><h2>Hire</h2><div class="two"><div><label for="eStart">Start</label><input type="date" id="eStart"></div><div><label for="eEnd">End</label><input type="date" id="eEnd"></div></div>
 <label class="chk"><input type="checkbox" id="eFlex"> Dates flexible / not fixed yet</label>
 <label>Same day or multi-day?</label>${seg('eLen',ENQ_LEN,'')}
 <label for="eDelWin">Delivery time window</label><input id="eDelWin" list="enqWins" autocomplete="off" placeholder="e.g. 8am-10am">
 <label for="eColWin">Collection time window</label><input id="eColWin" list="enqWins" autocomplete="off" placeholder="e.g. 4pm-6pm">${enqOpts(ENQ_WINDOWS,'enqWins')}
 <label for="eItem">Item</label><select id="eItem"><option value="">-- not sure yet --</option>${itemNames.map(x=>`<option>${esc(x)}</option>`).join('')}</select></div>
 <div class="card"><h2>The job</h2><label>What's being lifted?</label>${seg('eLift',ENQ_LIFT,'')}
 <div class="two"><div><label for="eLiftQty">Quantity</label><input id="eLiftQty" type="number" inputmode="numeric" min="1" step="1" placeholder="1"></div><div><label for="eLiftDetail">Details</label><input id="eLiftDetail" autocomplete="off" placeholder="e.g. + expansion"></div></div>
 <label for="eAccess">Access notes</label><textarea id="eAccess" rows="3" placeholder="Parking, steps, stairs, distance from the van"></textarea>
 <label>Installer (if different from the caller)</label><div class="two"><div><input id="eInstName" autocomplete="off" placeholder="Name" aria-label="Installer name"></div><div><input id="eInstPhone" type="tel" inputmode="tel" autocomplete="off" placeholder="Phone" aria-label="Installer phone"></div></div>
 <label for="eHeard">How did they hear about us?</label><input id="eHeard" list="enqHeard" autocomplete="off">${enqOpts(ENQ_HEARD,'enqHeard')}
 <label>Wants Callum on site as electrician?</label>${seg('eElec',ENQ_YNM,'')}</div>
 <div class="card"><h2>Quote &amp; follow-up</h2><label for="eQuote">Quote given (£)</label><input id="eQuote" inputmode="decimal" autocomplete="off" placeholder="e.g. 95">
 <label for="eQuoteNotes">Quote notes</label><textarea id="eQuoteNotes" rows="2"></textarea>
 <label for="eFollow">Follow up by</label><input type="date" id="eFollow">
 <label>Status</label>${seg('eStatus',ENQ_STATUS,'new')}
 <label for="eNotes">Notes</label><textarea id="eNotes" rows="4"></textarea></div>
 <div id="errs" class="err"></div><div class="save"><button class="btn" id="saveBtn">Save enquiry</button></div>`;
 if(rec)enqFill(rec);
 const syncLen=()=>{const s=$('#eStart').value,e=$('#eEnd').value;if(s&&e){if(e<s)$('#eEnd').value=s;setSeg('eLen',$('#eEnd').value===s?'same':'multi')}};
 $('#eStart').addEventListener('change',()=>{if(!$('#eEnd').value)$('#eEnd').value=$('#eStart').value;syncLen()});$('#eEnd').addEventListener('change',syncLen);
 $('#eCompany').addEventListener('change',()=>{const v=enqStr($('#eCompany').value).toLowerCase();const c=v&&custs.find(c=>enqStr(c.company).toLowerCase()===v&&enqStr(c.address));if(c&&!$('#eCompanyAddr').value.trim()){$('#eCompanyAddr').value=c.address;form&&form.touch()}});
 bindSegs();
 if($('#enqListBtn'))$('#enqListBtn').onclick=()=>go('enquiries');
 const F=startForm(key,{capture:()=>({editId:editId||''})});
 if(draft){await applyForm(draft.data);F.restored=true;$('#discardDraft').onclick=async()=>{if(!confirm(rec?'Discard your unsaved changes to this enquiry?':'Discard this draft and start a blank enquiry?'))return;await F.discard();form=null;enquiry(rec?rec.id:'new')}}
 $('#saveBtn').onclick=async()=>{const r=enqRead(),err=enqValidate(r);$('#errs').innerHTML=err.length?'Still needed: '+err.map(esc).join(', '):'';if(err.length){$('#errs').scrollIntoView({block:'center'});return}
  const now=new Date().toISOString(),out={...(rec||{}),...r,id:rec?rec.id:uid(),createdAt:rec&&rec.createdAt||now,updatedAt:now};
  $('#saveBtn').disabled=true;try{await enqPut(out)}catch(e){$('#saveBtn').disabled=false;$('#errs').textContent='Could not save: '+(e&&e.message||e)+'. Your draft is still kept.';return}
  await F.discard();form=null;toast('Enquiry saved');cur='saved';go('enquiryView',out.id)};
 scrollTo(0,0)}
async function enquiries(){setHeader('Saved enquiries',true);form=null;const list=await enqAll(),t=today();let filter='all';
 app.innerHTML=`<button type="button" class="btn wide" id="enqNew">+ New phone enquiry</button>
 ${list.length?seg('enqFilter',[['all','All'],...ENQ_STATUS],'all'):''}<div id="enqList"></div>`;
 const draw=()=>{const show=list.filter(r=>filter==='all'||(r.status||'new')===filter);
  $('#enqList').innerHTML=show.length?show.map(r=>{const st=r.status||'new';return`<button type="button" class="enqrow" data-id="${esc(r.id)}"><b>${esc(enqTitle(r))}</b><span class="pill ${st}">${esc(enqLabel(ENQ_STATUS,st))}</span>
  <small class="hint">${esc([r.callDate?fmt(r.callDate)+(r.callTime?' '+r.callTime:''):'',r.phone,enqDates(r)?'Hire '+enqDates(r):''].filter(Boolean).join(' · '))}</small>${r.followUp?`<small class="${enqDue(r,t)?'due':'hint'}">Follow up by ${esc(fmt(r.followUp))}</small>`:''}</button>`}).join(''):`<p class="hint" style="text-align:center">${list.length?'No enquiries with this status.':'No saved enquiries yet.'}</p>`;
  app.querySelectorAll('.enqrow').forEach(b=>b.onclick=()=>go('enquiryView',b.dataset.id))};
 bindSegs((n,v)=>{if(n==='enqFilter'){filter=v;draw()}});$('#enqNew').onclick=()=>go('enquiry','new');draw();scrollTo(0,0)}
async function shareText(title,text){if(navigator.share){try{await navigator.share({title,text});return'shared'}catch(e){if(e&&e.name==='AbortError')return'cancelled'}}
 try{await navigator.clipboard.writeText(text);return'copied'}catch(_){}
 const ta=document.createElement('textarea');ta.value=text;ta.setAttribute('readonly','');ta.style.position='fixed';ta.style.opacity='0';document.body.appendChild(ta);ta.select();let ok=false;try{ok=document.execCommand('copy')}catch(_){}ta.remove();return ok?'copied':'failed'}
async function enquiryView(id){if(id)enqCurId=id;form=null;setHeader('Enquiry',true);const r=await enqGet(enqCurId);
 if(!r){app.innerHTML='<p class="hint" style="text-align:center">This enquiry has been deleted.</p>';return}
 const pend=await get(enqDraftKey(r.id)),tel=enqTel(r.phone);
 app.innerHTML=`${pend?`<div class="card draft"><b>Unsaved changes</b><button type="button" class="btn sec" id="enqResume">Keep editing</button></div>`:''}
 <div class="card"><h2>${esc(enqTitle(r))}</h2><label>Status</label>${seg('vStatus',ENQ_STATUS,r.status||'new')}
 <div class="enqact">${tel?`<a class="btn" id="enqCall" href="tel:${esc(tel)}">Call ${esc(r.phone)}</a>`:''}${enqStr(r.email)?`<a class="btn sec" href="mailto:${esc(enqStr(r.email))}">Email</a>`:''}</div>
 <div class="enqsum" id="enqSum"></div></div>
 <div class="enqact"><button type="button" class="btn" id="enqEdit">Edit</button><button type="button" class="btn sec" id="enqShare">Share / copy</button>
 <button type="button" class="btn sec" id="enqStartDel">Start delivery from this enquiry</button><button type="button" class="btn danger" id="enqRemove">Delete enquiry</button></div>`;
 const sum=()=>{$('#enqSum').textContent=enqSummaryText(r)};sum();
 bindSegs(async(n,v)=>{if(n!=='vStatus')return;r.status=v;r.updatedAt=new Date().toISOString();await enqPut(r);sum();toast('Status: '+enqLabel(ENQ_STATUS,v))});
 if($('#enqResume'))$('#enqResume').onclick=()=>go('enquiry',r.id);
 $('#enqEdit').onclick=()=>go('enquiry',r.id);
 $('#enqShare').onclick=async()=>{const res=await shareText('Phone enquiry: '+enqTitle(r),enqSummaryText(r));if(res==='copied')toast('Copied - paste it anywhere');else if(res==='failed')toast('Could not copy on this device')};
 $("#enqStartDel").onclick=async()=>{if(await get('draft-delivery')&&!confirm('There is already a Delivery draft. Replace it with this enquiry?'))return;
  await put('draft-delivery',enqDeliveryDraft(r,await get('customers',[]),await items()));go('delivery')};
 $('#enqRemove').onclick=async()=>{if(!confirm(`Delete the enquiry from ${enqTitle(r)}? This can't be undone.`))return;await enqDel(r.id);await del(enqDraftKey(r.id));toast('Enquiry deleted');back(false)};
 scrollTo(0,0)}
// ---------- settings ----------
async function settings(){setHeader('Settings',true);form=null;let its=await items();const custs=await get('customers',[]);const hires=await get('hires',[]);let drivers=await get('drivers',[]);const lastBk=await get('lastBackup',null);const upQ=await get('uploadQueue',[]);const lbs=await get('leaveBase',[]);const nQ=await get('notifyQueue',[]);const syncedAt=await get('customersSyncedAt',null);
 const list=[...hires].sort((a,b)=>(b.start||'').localeCompare(a.start||'')||(b.createdAt||'').localeCompare(a.createdAt||''));
 app.innerHTML=`<div class="card"><h2>Hire items</h2><p class="hint">Serial numbers fill in automatically on the delivery form.</p><div class="list" id="itemList"></div><button class="btn sec" id="addItem">+ Add item</button> <button class="btn" id="saveItems">Save items</button></div>
 <div class="card"><h2>Drivers</h2><div id="drvList"></div><div class="list"><div class="item"><input id="newDrv" placeholder="Driver name"><button class="btn" id="addDrv">Add</button></div></div></div>
 <div class="card"><h2>Hire records (${hires.length})</h2>${list.map(h=>`<div class="row hirerow"><span>${esc(h.customer&&h.customer.name)} - ${esc(h.item&&h.item.name)}<br><small class="hint">${fmt(h.start)} to ${fmt(h.end)} &middot; ${h.collection?'Collected':'<b>Active</b>'}</small></span>
  <button class="btn sec" data-pdf="${h.id}" data-kind="Delivery">PDF</button><button class="btn" data-drive="${h.id}" data-kind="Delivery">Save to Drive</button>${h.collection?`<button class="btn sec" data-pdf="${h.id}" data-kind="Collection">Col. PDF</button><button class="btn" data-drive="${h.id}" data-kind="Collection">Save to Drive</button>`:''}<button class="btn sec delbtn" data-dh="${h.id}">Delete</button></div>`).join('')||'<p class="hint">None yet</p>'}</div>
 <div class="card"><h2>Leave-base checks (${lbs.length})</h2>${lbs.slice(0,5).map(r=>`<div class="row"><span>${esc(r.customer&&r.customer.name)}${r.customer&&r.customer.company?' - '+esc(r.customer.company):''}<br><small class="hint">${fmt(r.date)} ${esc(r.time)} &middot; ${esc(r.driver)} &middot; ${r.notifiedAt?'Dylan told':'<b>Dylan not told yet</b>'}</small></span></div>`).join('')||'<p class="hint">None yet</p>'}${lbs.length>5?`<p class="hint">Showing the latest 5. All ${lbs.length} are in the backup.</p>`:''}</div>
 <div class="card"><h2>Saved customers (${custs.length})</h2><p class="hint" id="custSyncLine">${esc(syncedAtLabel(syncedAt))}</p><p><button type="button" class="btn sec" id="custSync">Sync customers now</button></p>${custs.map(c=>`<div class="row"><span>${esc(c.name)}${c.company?' - '+esc(c.company):''}${c.booking&&c.booking.start?`<br><small class="hint">${esc(customerOptionLabel(c).split(' — ')[1]||fmt(c.booking.start))}</small>`:''}</span><button class="btn sec" data-dc="${c.id}">Delete</button></div>`).join('')||'<p class="hint">None yet</p>'}</div>
 <div class="card"><h2>Data</h2><p class="hint">${hires.length} hire records stored on this device only (${hires.filter(h=>!h.collection).length} active). Back up regularly.</p><p class="hint">Last backup: ${lastBk?fmt(lastBk):'never'}</p><div class="hint" id="upInfo"><p>PDFs waiting to save to Google Drive: ${upQ.length}${upQ.length?` <button class="btn sec" id="upRetry">Retry now</button>`:''}</p>${upQ.length?queueListHTML(upQ):''}</div>${nQ.length?`<p class="hint">Leave-base messages waiting for Dylan: ${nQ.length} <button class="btn sec" id="nRetry">Retry now</button></p>`:''}
 <button class="btn sec wide" id="exp">Export backup</button><label>Restore backup</label><input type="file" id="imp" accept="application/json"></div><p class="hint" style="text-align:center" id="appVer">App version ${APP_VERSION}</p>`;
 const draw=()=>{$('#itemList').innerHTML=its.map((i,k)=>`<div class="item"><input value="${esc(i.name)}" data-k="${k}" placeholder="Item name"><input value="${esc(i.serial||'')}" data-s="${k}" placeholder="Serial no." style="flex:0 0 32%"><button class="btn sec" data-rm="${k}">&times;</button></div>`).join('');
  app.querySelectorAll('[data-k]').forEach(e=>e.oninput=()=>its[e.dataset.k].name=e.value);app.querySelectorAll('[data-s]').forEach(e=>e.oninput=()=>its[e.dataset.s].serial=e.value.trim());app.querySelectorAll('[data-rm]').forEach(b=>b.onclick=()=>{its.splice(+b.dataset.rm,1);draw()})};draw();
 $('#addItem').onclick=()=>{its.push({id:uid(),name:''});draw()};$('#saveItems').onclick=async()=>{its=its.filter(i=>i.name.trim());await put('items',its);toast('Items saved');draw()};
 const drawDrv=()=>{$('#drvList').innerHTML=drivers.map((d,k)=>`<div class="row"><span>${esc(d)}</span><button class="btn sec" data-rd="${k}">Remove</button></div>`).join('')||'<p class="hint">No drivers yet</p>';
  app.querySelectorAll('[data-rd]').forEach(b=>b.onclick=async()=>{if(!confirm(`Remove driver ${drivers[+b.dataset.rd]}?`))return;drivers.splice(+b.dataset.rd,1);await put('drivers',drivers);drawDrv()})};drawDrv();
 $('#addDrv').onclick=async()=>{const n=$('#newDrv').value.trim();if(!n)return;if(!drivers.includes(n)){drivers.push(n);await put('drivers',drivers)}$('#newDrv').value='';drawDrv();toast('Driver added')};
 app.querySelectorAll('[data-dh]').forEach(b=>b.onclick=async()=>{const h=hires.find(x=>x.id===b.dataset.dh);if(!h)return;
  if(!confirm(`Delete this hire record?\n\n${h.customer&&h.customer.name} - ${h.item&&h.item.name}\n${fmt(h.start)} to ${fmt(h.end)} (${h.collection?'collected':'ACTIVE'})\n\nThis cannot be undone.`))return;
  const all=await get('hires',[]);await put('hires',all.filter(x=>x.id!==h.id));const dc=await get('draft-collection');if(dc&&dc.data&&dc.data.hireId===h.id)await del('draft-collection');toast('Hire deleted');settings()});
 app.querySelectorAll('[data-pdf]').forEach(b=>b.onclick=async()=>{const h=hires.find(x=>x.id===b.dataset.pdf);if(!h)return;const o=await makePdf(h,b.dataset.kind);download(o.blob,o.name)});
 app.querySelectorAll('[data-drive]').forEach(b=>b.onclick=async()=>{const h=hires.find(x=>x.id===b.dataset.drive);if(!h)return;b.disabled=true;try{await saveHireToDrive(h,b.dataset.kind)}catch(_){ }finally{if(cur==='settings'&&b.isConnected)b.disabled=false}});
 bindRemoveQueue($('#upInfo'));
 app.querySelectorAll('[data-dc]').forEach(b=>b.onclick=async()=>{if(!confirm('Delete this customer?'))return;await put('customers',custs.filter(c=>c.id!==b.dataset.dc));settings()});
 if($('#custSync'))$('#custSync').onclick=async()=>{const btn=$('#custSync');btn.disabled=true;$('#custSyncLine').textContent='Syncing customers...';
  try{const r=await syncCustomers({silent:false});if(r.ok)toast(`Customers synced (${r.count} from sheet)`);else if(r.error!=='pin'&&r.error!=='locked'&&!r.skipped)toast('Could not sync customers')}catch(e){toast('Could not sync: '+(e&&e.message||e))}
  if(cur==='settings')settings()};
 $('#exp').onclick=async()=>{const data={customers:await get('customers',[]),items:await get('items',[]),hires:await get('hires',[]),drivers:await get('drivers',[]),leaveBase:await get('leaveBase',[]),enquiries:await enqAll()};const name=`pdh-backup-${today()}.json`,blob=new Blob([JSON.stringify(data)],{type:'application/json'}),file=new File([blob],name,{type:'application/json'});let ok=true;if(canShareFile(file)){try{await navigator.share({files:[file],title:name})}catch(e){if(e&&e.name==='AbortError')ok=false;else download(blob,name)}}else download(blob,name);if(ok){await put('lastBackup',today());settings()}};
 if($('#nRetry'))$('#nRetry').onclick=async()=>{const r=await flushNotify();toast(r.fail?`Dylan still not told: ${r.lastError}`:'Dylan has been told');if(cur==='settings')settings()};
 if($('#upRetry'))$('#upRetry').onclick=async()=>{const r=await flushQueue();toast(r.fail?`${r.fail} still waiting: ${r.lastError}`:'Saved to Google Drive');if(cur==='settings')settings()};
 $('#imp').onchange=async e=>{const f=e.target.files[0];if(!f||!confirm('Replace all data on this device with this backup?'))return;const d=JSON.parse(await f.text());for(const k of['customers','items','hires','drivers','leaveBase'])if(Array.isArray(d[k]))await put(k,d[k]);if(Array.isArray(d.enquiries))await enqReplaceAll(d.enquiries);toast('Backup restored');settings()}}
const VIEWS={home,leaveBase,delivery,collection,settings,enquiry,enquiries,enquiryView};
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js');
history.replaceState({v:'home'},'');home();
// Retry queued Drive uploads and leave-base messages to Dylan, and sync customers, on open, when signal returns, and when the app comes back to the foreground. Sync never blocks the UI.
flushQueue();flushNotify();kickCustomerSync();addEventListener('online',()=>{flushQueue();flushNotify();kickCustomerSync()});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){flushQueue();flushNotify();kickCustomerSync()}});

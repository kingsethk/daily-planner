// app.js — main app init, integrates all modules with Supabase

// ── CONSTANTS ─────────────────────────────────────────────────────────────────
const DAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const JOURNAL_WORD_LIMIT=5000;
const JOURNAL_CHAR_LIMIT=40000; // far above 5,000 normal words; stops endless text with no spaces
const NOTE_CHAR_LIMIT=10000;
const GOFUNDME='https://www.gofundme.com/f/help-fund-a-college-students-dreams';
const pad=n=>String(n).padStart(2,'0');
const dateKey=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const todayKey=dateKey(new Date());
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

const BUILTIN_CATS=[
  {id:'none',label:'None',color:'#8A7E75'},
  {id:'work',label:'Work',color:'#5B7BC0'},
  {id:'personal',label:'Personal',color:'#4F7D62'},
  {id:'health',label:'Health',color:'#C98A2E'},
  {id:'finance',label:'Finance',color:'#B4537A'},
];

// ── STATE ─────────────────────────────────────────────────────────────────────
function defaultState(){
  return{
    selectedKey:todayKey,calYear:new Date().getFullYear(),calMonth:new Date().getMonth(),
    tasks:{},filter:'all',catFilter:'all',prioFilter:'all',taskSort:'default',
    notes:[],noteGroups:[],activeNoteId:null,notesLayout:'two',
    goals:[],journal:{},journalDate:todayKey,
    editingId:null,editingGoalId:null,customCats:[],
    userId: null,
    // Per-device notification settings (see js/notify.js)
    notifPrefs:{enabled:false,taskReminders:true,leadMin:10,startOfDay:true,startTime:'08:00',endOfDay:true,endTime:'21:00'},
    widgets:{
      tasks:{x:0,y:0,w:520,h:null,collapsed:false},
      calendar:{x:540,y:0,w:320,h:null,collapsed:false},
      goals:{x:540,y:400,w:320,h:null,collapsed:false}
    }
  };
}

let S = defaultState();

// ── SAVE ──────────────────────────────────────────────────────────────────────
// Saves to localStorage immediately, then syncs to Supabase
// Tasks are stored once, compactly, under progrex_tasks (see LS in db.js);
// everything else in one progrex_state entry. Open-dialog ids are not saved;
// notification prefs have their own key (see notify.js).
const UNSAVED_STATE_KEYS = ['tasks', 'editingId', 'editingGoalId', 'notifPrefs'];
function saveLocal() {
  try {
    const st = {};
    Object.keys(S).forEach(k => { if (!UNSAVED_STATE_KEYS.includes(k)) st[k] = S[k]; });
    localStorage.setItem('progrex_state', JSON.stringify(st));
  } catch(e) {}
  // Keep the offline task snapshot (read by dbLoadTasks when offline) current,
  // so a reload while offline never brings back tasks that were moved/deleted.
  LS.set('tasks', S.tasks);
}
// Restores the saved copy (offline start). Older versions kept tasks inside
// progrex_state; those are used only if there's no progrex_tasks yet.
function loadLocalState() {
  const st = readLocalState();
  if (!st) return false;
  UNSAVED_STATE_KEYS.forEach(k => { if (k !== 'tasks') delete st[k]; });
  const tasks = LS.get('tasks');
  if (tasks) st.tasks = tasks;
  Object.assign(S, st);
  return true;
}

// ── ON USER SIGNED IN ─────────────────────────────────────────────────────────
// Called from boot() and from auth events (SIGNED_IN, INITIAL_SESSION,
// TOKEN_REFRESHED...). It loads data and starts the app only once per user;
// later calls for the same user just return the first run's promise.
let _signedInUserId = null;
let _signInPromise = null;
function onUserSignedIn(user) {
  if (!user) return Promise.resolve();
  if (_signedInUserId === user.id) return _signInPromise;
  _signedInUserId = user.id;
  _signInPromise = loadUserAndStart(user);
  return _signInPromise;
}

const LOAD_LIMIT_MS = 25000; // last resort: open with the saved copy after this
function withLimit(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, fail) => { timer = setTimeout(() => fail(new Error('Loading took too long')), ms); })])
    .finally(() => clearTimeout(timer));
}
function showLoadingNote(on) {
  const el = document.getElementById('app-loading');
  if (el) el.hidden = !on;
}

async function loadUserAndStart(user) {
  await _pageReady;
  S.userId = user.id;
  updateUserBadge(user.email);
  // During a password-reset link the reset form must stay on screen
  if (isRecoveryMode()) showResetForm(); else showApp();
  showSyncStatus('Loading your data...');
  showLoadingNote(true);

  // Load from Supabase, merge with any local data
  try {
    // Push queued offline writes first, so the data we load already has them
    const remote = await withLimit((async () => { await syncPendingWrites(); return dbLoadAll(); })(), LOAD_LIMIT_MS);
    // Merge: remote wins for cloud data, but keep local unsaved tasks
    if (Object.keys(remote.tasks).length > 0) S.tasks = mergeRemoteTasks(remote.tasks);
    if (remote.goals.length > 0) S.goals = remote.goals;
    if (remote.notes.length > 0) S.notes = remote.notes;
    if (remote.notes.length > 0 || remote.noteGroups.length > 0) S.noteGroups = remote.noteGroups;
    if (Object.keys(remote.journal).length > 0) S.journal = remote.journal;
    if (remote.customCats.length > 0) S.customCats = remote.customCats;
    if (remote.widgetLayout) S.widgets = { ...S.widgets, ...remote.widgetLayout };
    saveLocal();
    showSyncStatus(failedCount() ? syncStatusText() : 'Data loaded ✓');
  } catch(e) {
    // Fallback to the copy on this device, if it belongs to this account
    console.warn('Loading from the cloud failed, using the saved copy:', e);
    const saved = readLocalState();
    if (saved && (!saved.userId || saved.userId === user.id)) loadLocalState();
    S.userId = user.id;
    showSyncStatus('Offline — using local data');
  }
  showLoadingNote(false);

  initApp();
}

function updateUserBadge(email) {
  const badge = document.getElementById('user-badge');
  const avatar = document.getElementById('user-avatar');
  const emailEl = document.getElementById('user-email');
  if (badge) badge.style.display = 'flex';
  if (avatar) avatar.textContent = (email || 'U')[0].toUpperCase();
  if (emailEl) emailEl.textContent = email || '';
}

// ── HELPERS ───────────────────────────────────────────────────────────────────
function allCats(){return[...BUILTIN_CATS,...(S.customCats||[])];}
function catById(id){return allCats().find(c=>c.id===id)||BUILTIN_CATS[0];}
function injectCatStyles(){
  let el=document.getElementById('cat-styles');
  if(!el){el=document.createElement('style');el.id='cat-styles';document.head.appendChild(el);}
  el.textContent=(S.customCats||[]).map(c=>`.task-item.cat-${c.id}{border-left-color:${c.color};}`).join('');
}

// ── TASKS ─────────────────────────────────────────────────────────────────────
// A task: { id, text, done, time, cat, priority ('high'|'medium'|'low'),
//   description, subtasks:[{id,text,done}], autoMove, recurDays,
//   seriesId (shared by every occurrence of a repeating task), recurFreq }
const PRIORITY_META={
  high:{label:'High',color:'#ef4444',rank:0},
  medium:{label:'Medium',color:'#d97706',rank:1},
  low:{label:'Low',color:'#64748b',rank:2},
};
function normTask(t){
  return{
    id:t.id,text:String(t.text||''),done:!!t.done,time:t.time||null,cat:t.cat||'none',
    priority:PRIORITY_META[t.priority]?t.priority:'medium',
    description:t.description||'',
    subtasks:Array.isArray(t.subtasks)?t.subtasks.map(s=>({id:s.id||crypto.randomUUID(),text:String(s.text||''),done:!!s.done})):[],
    autoMove:!!t.autoMove,recurDays:t.recurDays||[],
    seriesId:t.seriesId||null,recurFreq:t.recurFreq||null,seriesUntil:t.seriesUntil||null,
  };
}
function getTasks(k){return S.tasks[k]||[];}
function findTask(k,id){return getTasks(k).find(t=>t.id===id)||null;}
function keyToDate(k){const[y,m,d]=k.split('-').map(Number);return new Date(y,m-1,d);}
function addDays(k,n){const d=keyToDate(k);d.setDate(d.getDate()+n);return dateKey(d);}
function saveTaskRemote(k,t){if(S.userId)dbSaveTask(k,t,S.userId);}
// Many tasks at once (a whole series): one request instead of one per task.
function saveTasksRemote(pairs){if(S.userId&&pairs.length)dbSaveTasksBatch(pairs,S.userId);}

// While the database lacks the new task columns (migration not run yet), rows
// loaded from it have no priority/description/subtasks/series fields. Keep the
// values this device already has (in memory or in its saved snapshot) instead
// of wiping them with the server's defaults.
const LOCAL_ONLY_TASK_FIELDS=['priority','description','subtasks','seriesId','recurFreq','seriesUntil'];
function mergeRemoteTasks(remote){
  if(!(typeof _legacySchema!=='undefined'&&_legacySchema.tasks))return remote;
  const local=new Map();
  const addAll=m=>Object.values(m||{}).forEach(l=>(l||[]).forEach(t=>{if(t&&t.id&&!local.has(t.id))local.set(t.id,t);}));
  addAll(S.tasks);addAll(LS.get('tasks'));
  const out={};
  Object.keys(remote).forEach(k=>{out[k]=remote[k].map(t=>{
    const l=local.get(t.id);if(!l)return t;
    const m={...t};LOCAL_ONLY_TASK_FIELDS.forEach(f=>{if(l[f]!==undefined&&l[f]!==null)m[f]=l[f];});
    return m;
  });});
  return out;
}

// Kept for older callers: replaces a day's list and saves every task in it.
function setTasks(k,list){
  S.tasks[k]=list;
  saveLocal();
  list.forEach(t=>saveTaskRemote(k,t));
}
// Inserts or replaces ONE task on a day and saves only that task.
function putTask(k,t,{save=true}={}){
  const list=getTasks(k).slice();const i=list.findIndex(x=>x.id===t.id);
  const wasDone=i>=0&&!!list[i].done;
  if(i>=0)list[i]=t;else list.push(t);
  S.tasks[k]=list;
  if(save&&wasDone!==!!t.done&&typeof onTaskDoneChange==='function')onTaskDoneChange(k,t,!!t.done);
  if(save){saveLocal();saveTaskRemote(k,t);}
}

// ── Repeating tasks (a linked series) ──
// Window of generated occurrences: up to the end of the month 6 months ahead.
function seriesWindowEnd(){const n=new Date();return dateKey(new Date(n.getFullYear(),n.getMonth()+6,0));}
// Same series + same date always gives the same id, so generating twice (two
// tabs, two devices, a reload) upserts the same rows instead of duplicating.
function seriesInstanceId(seriesId,k){return seriesId.slice(0,24)+'0000'+k.replace(/-/g,'');}
// Dates after `afterKey` (exclusive) up to `untilKey` (inclusive) on which the series occurs.
function occurrenceKeys(freq,days,anchorDay,afterKey,untilKey){
  const out=[];let cur=addDays(afterKey,1);
  while(cur<=untilKey&&out.length<400){
    const d=keyToDate(cur);
    if(freq==='daily')out.push(cur);
    else if(freq==='weekly'){if((days||[]).includes(d.getDay()))out.push(cur);}
    else if(freq==='monthly'){
      const last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();
      if(d.getDate()===Math.min(anchorDay,last))out.push(cur);
    }
    cur=addDays(cur,1);
  }
  return out;
}
function allTaskIds(){const s=new Set();Object.values(S.tasks).forEach(l=>l.forEach(t=>s.add(t.id)));return s;}
function seriesTasks(seriesId){
  const out=[];
  Object.keys(S.tasks).forEach(k=>getTasks(k).forEach(t=>{if(t.seriesId===seriesId)out.push({k,t});}));
  return out.sort((a,b)=>a.k<b.k?-1:a.k>b.k?1:0);
}
// Copy of a series template for a new date: same details, fresh progress.
function occurrenceFrom(tpl,seriesId,k){
  return{...normTask(tpl),id:seriesInstanceId(seriesId,k),done:false,
    subtasks:(tpl.subtasks||[]).map(s=>({...s,done:false})),seriesId};
}

// fields: {text, time, cat, priority, description, subtasks, autoMove,
//          repeat: {freq:'none'|'daily'|'weekly'|'monthly', days:[0-6]}}
// The old positional form addTask(key,text,time,cat,recurDays,autoMove) still works.
function addTask(key,fields,time,cat,recurDays,autoMove){
  if(typeof fields==='string'){
    fields={text:fields,time,cat,autoMove,repeat:recurDays&&recurDays.length?{freq:'weekly',days:recurDays}:{freq:'none'}};
  }
  const rep=fields.repeat||{freq:'none'};
  const freq=['daily','weekly','monthly'].includes(rep.freq)?rep.freq:'none';
  const days=freq==='weekly'?(rep.days&&rep.days.length?[...rep.days]:[keyToDate(key).getDay()]):freq==='daily'?[0,1,2,3,4,5,6]:[];
  const base=normTask({...fields,id:crypto.randomUUID(),done:false,recurDays:days});
  if(freq==='none'){putTask(key,base);return base;}
  const seriesId=crypto.randomUUID();
  // Weekly on days that don't include the chosen date: start on the next matching day.
  let start=key;
  if(freq==='weekly'&&!days.includes(keyToDate(key).getDay()))start=occurrenceKeys(freq,days,0,key,addDays(key,7))[0]||key;
  const keys=[start,...occurrenceKeys(freq,days,keyToDate(start).getDate(),start,seriesWindowEnd())];
  // Every occurrence records how far the series has been generated, so dates
  // the user deletes one by one are never generated again (on any device).
  const first={...base,id:seriesInstanceId(seriesId,start),seriesId,recurFreq:freq,seriesUntil:keys[keys.length-1]};
  const saved=keys.map((k2,i)=>{const t=i===0?first:occurrenceFrom(first,seriesId,k2);putTask(k2,t,{save:false});return[k2,t];});
  saveLocal();
  saveTasksRemote(saved);
  return first;
}

// Keeps every live series generated up to the window end. Runs after load.
function extendSeries(){
  const groups={};
  Object.keys(S.tasks).forEach(k=>getTasks(k).forEach(t=>{if(t.seriesId)(groups[t.seriesId]=groups[t.seriesId]||[]).push({k,t});}));
  const until=seriesWindowEnd();const soon=addDays(todayKey,150);const ids=allTaskIds();
  const saved=[];
  Object.entries(groups).forEach(([sid,items])=>{
    if(items.some(x=>x.t.recurFreq==='ended'))return;
    const freq=(items.find(x=>x.t.recurFreq)||{}).t?.recurFreq;
    if(!['daily','weekly','monthly'].includes(freq))return;
    items.sort((a,b)=>a.k<b.k?-1:1);
    const last=items[items.length-1];
    // Generated through = the later of the last remaining date and the furthest
    // date any occurrence says was generated. Deleted tail dates stay deleted.
    let through=last.k;
    items.forEach(x=>{if(x.t.seriesUntil&&x.t.seriesUntil>through)through=x.t.seriesUntil;});
    if(through>=soon)return;
    const anchor=Math.max(...items.map(x=>keyToDate(x.k).getDate()));
    const keys=occurrenceKeys(freq,last.t.recurDays,anchor,through,until).filter(k2=>!ids.has(seriesInstanceId(sid,k2)));
    if(!keys.length)return;
    const newUntil=keys[keys.length-1];
    items.forEach(x=>{const t={...x.t,seriesUntil:newUntil};putTask(x.k,t,{save:false});saved.push([x.k,t]);});
    keys.forEach(k2=>{const t={...occurrenceFrom(last.t,sid,k2),seriesUntil:newUntil};putTask(k2,t,{save:false});saved.push([k2,t]);ids.add(t.id);});
  });
  if(saved.length){saveLocal();saveTasksRemote(saved);}
}

function toggleTask(k,id){
  const t=findTask(k,id);if(!t)return;
  putTask(k,{...t,done:!t.done});
}

function toggleSubtask(k,id,subId){
  const t=findTask(k,id);if(!t)return;
  putTask(k,{...t,subtasks:(t.subtasks||[]).map(s=>s.id===subId?{...s,done:!s.done}:s)});
}

function deleteTask(k,id){
  S.tasks[k]=getTasks(k).filter(t=>t.id!==id);
  saveLocal();
  if (S.userId) dbDeleteTask(id, S.userId);
}

// scope 'one' = just this occurrence; 'future' = this and every later one in its series.
function deleteTaskScoped(k,id,scope){
  const t=findTask(k,id);if(!t)return;
  if(scope!=='future'||!t.seriesId){deleteTask(k,id);return;}
  const all=seriesTasks(t.seriesId);
  all.filter(x=>x.k>=k).forEach(x=>deleteTask(x.k,x.t.id));
  // Mark the series stopped so extendSeries() never refills it.
  all.filter(x=>x.k<k).forEach(x=>putTask(x.k,{...x.t,recurFreq:'ended'}));
}

// changes: any of text,time,cat,priority,description,subtasks,autoMove.
// scope 'future' also applies them to later occurrences of the series.
function updateTask(k,id,changes,scope){
  const t=findTask(k,id);if(!t)return;
  putTask(k,normTask({...t,...changes}));
  if(scope!=='future'||!t.seriesId)return;
  const shared={...changes};delete shared.done;
  const batch=[];
  seriesTasks(t.seriesId).filter(x=>x.k>k).forEach(x=>{
    const next={...x.t,...shared};
    if(shared.subtasks){
      // Same checklist, but each occurrence keeps its own progress
      next.subtasks=shared.subtasks.map(s=>({...s,done:!!(x.t.subtasks||[]).find(o=>o.id===s.id&&o.done)}));
    }
    const nt=normTask(next);putTask(x.k,nt,{save:false});batch.push([x.k,nt]);
  });
  if(batch.length){saveLocal();saveTasksRemote(batch);}
}

// Moves a task to another day. It keeps its id (one upsert, no delete), so
// the move can't create a duplicate on another tab or device.
function moveTaskToDate(k,id,newKey){
  if(!newKey||newKey===k)return;
  const t=findTask(k,id);if(!t)return;
  S.tasks[k]=getTasks(k).filter(x=>x.id!==id);
  putTask(newKey,{...t});
}
function moveToNext(k,id){moveTaskToDate(k,id,addDays(k,1));}
function moveAllOverdueToToday(){
  getOverdueDays().forEach(o=>o.tasks.forEach(t=>moveTaskToDate(o.key,t.id,todayKey)));
}

// Sort: unfinished first, then by the chosen mode.
function sortTasks(list,mode){
  const pr=t=>(PRIORITY_META[t.priority]||PRIORITY_META.medium).rank;
  const tm=t=>t.time||'99:99';
  return list.map((t,i)=>({t,i})).sort((a,b)=>{
    if(a.t.done!==b.t.done)return a.t.done?1:-1;
    if(mode==='priority')return pr(a.t)-pr(b.t)||tm(a.t).localeCompare(tm(b.t))||a.i-b.i;
    if(mode==='time')return tm(a.t).localeCompare(tm(b.t))||pr(a.t)-pr(b.t)||a.i-b.i;
    return a.i-b.i;
  }).map(x=>x.t);
}

// Search titles, descriptions and subtasks across all days.
// filters: {priority:'all'|..., cat:'all'|id, status:'all'|'active'|'done'}
function searchTasks(q,filters){
  q=(q||'').trim().toLowerCase();const f=filters||{};const hits=[];
  Object.keys(S.tasks).sort().forEach(k=>getTasks(k).forEach(t=>{
    if(f.priority&&f.priority!=='all'&&t.priority!==f.priority)return;
    if(f.cat&&f.cat!=='all'&&t.cat!==f.cat)return;
    if(f.status==='active'&&t.done)return;
    if(f.status==='done'&&!t.done)return;
    let where=null;
    if(!q)where='filter';
    else if(t.text.toLowerCase().includes(q))where='title';
    else if((t.description||'').toLowerCase().includes(q))where='description';
    else if((t.subtasks||[]).some(s=>s.text.toLowerCase().includes(q)))where='subtask';
    if(where)hits.push({task:t,key:k,where});
  }));
  return hits;
}

function isOverdue(k,t){if(t.done)return false;if(k<todayKey)return true;if(k===todayKey&&t.time){const now=new Date(),[h,m]=t.time.split(':').map(Number);return now>new Date(now.getFullYear(),now.getMonth(),now.getDate(),h,m);}return false;}
function getOverdueDays(){return Object.keys(S.tasks).filter(k=>k<todayKey).sort().map(k=>({key:k,tasks:getTasks(k).filter(t=>!t.done)})).filter(o=>o.tasks.length);}
function getUpcoming(){const res=[];const base=new Date();base.setHours(0,0,0,0);for(let i=1;i<=45&&res.length<5;i++){const d=new Date(base);d.setDate(d.getDate()+i);const k=dateKey(d);const tasks=getTasks(k).filter(t=>!t.done);if(tasks.length)res.push({key:k,label:`${MONTHS[d.getMonth()].slice(0,3)} ${d.getDate()}`,tasks});}return res;}
function fmtKey(k){const[y,m,d]=k.split('-').map(Number);const dt=new Date(y,m-1,d);const long=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][dt.getDay()];return{big:`${long}, ${MONTHS[m-1]} ${d}`,sub:k===todayKey?'Today':(y!==new Date().getFullYear()?String(y):''),short:`${MONTHS[m-1].slice(0,3)} ${d}`};}
function goalExpired(g){return!g.done&&g.deadline&&g.deadline<todayKey;}

// Auto-move: carries yesterday's unfinished auto-move tasks to today.
// Runs from initApp(), after the user's tasks have loaded.
// The task keeps its id and only its date changes (one upsert), so running
// this twice, in two tabs, or on two devices never creates duplicates.
function autoMove(){
  const y=new Date();y.setDate(y.getDate()-1);const yk=dateKey(y);
  const moving=getTasks(yk).filter(t=>!t.done&&t.autoMove);
  if(!moving.length)return;
  const movingIds=new Set(moving.map(t=>t.id));
  const today=getTasks(todayKey).slice();
  const todayIds=new Set(today.map(t=>t.id));
  S.tasks[yk]=getTasks(yk).filter(t=>!movingIds.has(t.id));
  const moved=moving.map(t=>({...t,done:false}));
  moved.forEach(t=>{if(!todayIds.has(t.id))today.push(t);});
  S.tasks[todayKey]=today;
  saveLocal();
  if(S.userId)moved.forEach(t=>dbSaveTask(todayKey,t,S.userId));
}

// Prune old data
function pruneOldData(){const now=new Date();const past=dateKey(new Date(now.getFullYear(),now.getMonth()-6,1));const future=dateKey(new Date(now.getFullYear(),now.getMonth()+6,1));Object.keys(S.tasks).forEach(k=>{if(k<past||k>future)delete S.tasks[k];});saveLocal();}

// ── GOALS ─────────────────────────────────────────────────────────────────────
function saveGoal(goal){
  const idx = S.goals.findIndex(g=>g.id===goal.id);
  const wasDone = idx>=0 && !!S.goals[idx].done;
  if (wasDone !== !!goal.done && typeof onGoalDoneChange==='function') onGoalDoneChange(goal, !!goal.done);
  if (idx>=0) S.goals[idx]=goal; else S.goals.push(goal);
  saveLocal();
  if (S.userId) dbSaveGoal(goal, S.userId);
}

function removeGoal(id){
  S.goals=S.goals.filter(g=>g.id!==id);
  saveLocal();
  if (S.userId) dbDeleteGoal(id, S.userId);
}

function saveSubtask(goalId, subtask){
  // Replace in place so a renamed or ticked step keeps its position
  S.goals=S.goals.map(g=>{if(g.id!==goalId)return g;const list=g.subtasks||[];const i=list.findIndex(s=>s.id===subtask.id);return {...g,subtasks:i>=0?list.map(s=>s.id===subtask.id?subtask:s):[...list,subtask]};});
  saveLocal();
  if (S.userId) dbSaveSubtask(subtask, goalId, S.userId);
}

function removeSubtask(goalId, subtaskId){
  S.goals=S.goals.map(g=>g.id===goalId?{...g,subtasks:(g.subtasks||[]).filter(s=>s.id!==subtaskId)}:g);
  saveLocal();
  if (S.userId) dbDeleteSubtask(subtaskId, S.userId);
}

// ── NOTES ─────────────────────────────────────────────────────────────────────
function saveNote(note){
  const idx=S.notes.findIndex(n=>n.id===note.id);
  if(idx>=0)S.notes[idx]=note;else S.notes.unshift(note);
  saveLocal();
  if(S.userId) dbSaveNote(note, S.userId);
}

function removeNote(id){
  S.notes=S.notes.filter(n=>n.id!==id);
  saveLocal();
  if(S.userId) dbDeleteNote(id, S.userId);
}

function saveNoteGroup(group){
  const idx=S.noteGroups.findIndex(g=>g.id===group.id);
  if(idx>=0)S.noteGroups[idx]=group;else S.noteGroups.push(group);
  saveLocal();
  if(S.userId) dbSaveNoteGroup(group, S.userId);
}

// ── JOURNAL ───────────────────────────────────────────────────────────────────
function saveJournal(date, body){
  S.journal[date]=body;
  saveLocal();
  if(typeof onJournalSaved==='function') onJournalSaved(date, body);
  if(S.userId) dbSaveJournal(date, body, S.userId);
}

// ── CATEGORIES ────────────────────────────────────────────────────────────────
function saveCategory(cat){
  const idx=S.customCats.findIndex(c=>c.id===cat.id);
  if(idx>=0)S.customCats[idx]=cat;else S.customCats.push(cat);
  saveLocal();
  if(S.userId) dbSaveCategory(cat, S.userId);
}

function removeCategory(id){
  S.customCats=S.customCats.filter(c=>c.id!==id);
  saveLocal();
  if(S.userId) dbDeleteCategory(id, S.userId);
}

// ── WIDGET LAYOUT ─────────────────────────────────────────────────────────────
function saveWidgets(){
  saveLocal();
  if(S.userId) dbSaveWidgetLayout(S.widgets, S.userId);
}

// ── INACTIVITY REFRESH ────────────────────────────────────────────────────────
// After 45 minutes idle, or when the tab comes back after being hidden, quietly
// re-sync with the server and redraw — no page reload, so nothing typed is lost.
let _inactivityTimer=null,_quietRefreshing=false,_hiddenAt=0;
const INACTIVITY_MS=45*60*1000;
const HIDDEN_REFRESH_MS=60*1000; // only refresh on return if hidden at least this long

function isUserEditing(){
  const a=document.activeElement;
  if(a){
    const tag=String(a.tagName||'').toLowerCase();
    if(tag==='input'||tag==='textarea'||tag==='select')return true;
    if(a.isContentEditable)return true;
  }
  // An open modal (goal editor, calendar add bar) counts as editing too
  return !!document.querySelector('.modal-backdrop.open .modal');
}

// A tab left open past midnight would keep treating yesterday as "today"
// (overdue list, move-to-today, auto-move). Reload once the date changes,
// but never while the user is typing or has a dialog open.
let _rollingOver=false;
async function checkDayRollover(){
  if(_rollingOver||dateKey(new Date())===todayKey||isUserEditing())return false;
  _rollingOver=true;
  try{await syncPendingWrites();}catch(e){}
  if(isUserEditing()){_rollingOver=false;return false;}
  location.reload();
  return true;
}
setInterval(checkDayRollover,60*1000);

async function quietRefresh(){
  if(_quietRefreshing||!S.userId||!_eventsBound||!navigator.onLine)return;
  if(isUserEditing()){resetInactivityTimer();return;}
  if(await checkDayRollover())return;
  _quietRefreshing=true;
  try{
    // Check again whether the new task columns exist (picks up the migration)
    if(typeof _legacySchema!=='undefined')_legacySchema.tasks=false;
    await syncPendingWrites();
    // Unsynced local changes would be overwritten by older server data: skip this round
    if(getPending().length||(typeof _inflight!=='undefined'&&_inflight>0))return;
    const seq=_writeSeq;
    const remote=await dbLoadAll();
    // A write during the load (a tick, a move) means the snapshot may be older
    // than what's on screen: skip it, the next refresh will catch up.
    if(_writeSeq!==seq||getPending().length||_inflight>0)return;
    if(isUserEditing())return; // user started typing meanwhile
    if(Object.keys(remote.tasks).length>0)S.tasks=mergeRemoteTasks(remote.tasks);
    if(remote.goals.length>0)S.goals=remote.goals;
    // Notes and journal only when their page isn't open, so an open editor is never replaced
    const notesOpen=document.getElementById('page-notes')?.classList.contains('active');
    const journalOpen=document.getElementById('page-journal')?.classList.contains('active');
    if(!notesOpen&&remote.notes.length>0)S.notes=remote.notes;
    if(!notesOpen&&(remote.notes.length>0||remote.noteGroups.length>0))S.noteGroups=remote.noteGroups;
    if(!journalOpen&&Object.keys(remote.journal).length>0)S.journal=remote.journal;
    if(remote.customCats.length>0)S.customCats=remote.customCats;
    saveLocal();
    injectCatStyles();renderTasksWidget();renderCalWidget();renderGoalsWidget();
    showSyncStatus(syncStatusText());
  }catch(e){
    // Network hiccup: keep what's on screen, try again later
  }finally{
    _quietRefreshing=false;
    resetInactivityTimer();
  }
}

function resetInactivityTimer(){
  clearTimeout(_inactivityTimer);
  _inactivityTimer=setTimeout(quietRefresh,INACTIVITY_MS);
}
['mousemove','keydown','click','scroll','touchstart'].forEach(evt=>document.addEventListener(evt,resetInactivityTimer,{passive:true}));
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='hidden'){_hiddenAt=Date.now();return;}
  if(_hiddenAt&&Date.now()-_hiddenAt>=HIDDEN_REFRESH_MS)quietRefresh();
  else checkDayRollover();
  _hiddenAt=0;
});
resetInactivityTimer();

// ── PAGE INIT ─────────────────────────────────────────────────────────────────
let _eventsBound = false;
function initApp(){
  // One part failing must not take the rest of the app down with it
  const step = fn => { try { fn(); } catch (e) { console.error('Start-up step failed:', e); } };
  // Bind page-level listeners once, however many times initApp runs
  if (!_eventsBound) {
    _eventsBound = true;
    step(setupPageNav);
    step(setupGlobalEvents);
  }
  step(pruneOldData);
  step(autoMove);
  step(extendSeries);
  step(injectCatStyles);
  step(renderTasksWidget);
  step(renderCalWidget);
  step(renderGoalsWidget);
  if (typeof loadGroups === 'function') step(loadGroups);
  if (typeof startNotifications === 'function') step(startNotifications);
  if (typeof loadRewards === 'function') step(loadRewards);
  if (typeof loadPlan === 'function') step(loadPlan);
  if (typeof startImports === 'function') step(startImports);
  if (typeof startActivity === 'function') step(startActivity);
  if (typeof maybeStartTour === 'function') step(maybeStartTour);
}

function setupGlobalEvents(){
  document.getElementById('donate-trigger')?.addEventListener('click',()=>window.open(GOFUNDME,'_blank'));
  document.getElementById('settings-btn')?.addEventListener('click',openSettings);
  document.getElementById('settings-close')?.addEventListener('click',closeSettings);
  document.getElementById('settings-overlay')?.addEventListener('click',closeSettings);
  document.getElementById('signout-btn')?.addEventListener('click',signOut);
  setupGoalModal();
  setupCalPopout();
}

function setupPageNav(){
  document.querySelectorAll('.nav-tab').forEach(tab=>{
    tab.addEventListener('click',()=>switchPage(tab.dataset.page));
  });
}

function switchPage(page){
  document.querySelectorAll('.nav-tab').forEach(t=>t.classList.remove('active'));
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.querySelector(`.nav-tab[data-page="${page}"]`)?.classList.add('active');
  document.getElementById('page-'+page)?.classList.add('active');
  if(page==='notes')renderNotes();
  if(page==='journal')renderJournal();
  if(page==='groups'&&typeof renderGroupsPage==='function')renderGroupsPage();
  if(typeof syncBottomNav==='function')syncBottomNav(page);
}

// ── BOOT ──────────────────────────────────────────────────────────────────────
async function boot(){
  setupAuthListeners();
  // Renewing an old sign-in can be slow. Show the home page meanwhile instead of
  // a blank one; the app replaces it as soon as the sign-in is confirmed.
  const slow = setTimeout(() => { if (!_signedInUserId && !isRecoveryMode()) showAuthScreen(); }, 3000);
  let session = null;
  try { session = await getSession(); } catch (e) { console.warn('Could not read the saved sign-in:', e); }
  clearTimeout(slow);
  if (session) {
    await onUserSignedIn(session.user);
  } else {
    // Check for magic link in URL
    const hash = window.location.hash || '';
    if (_signedInUserId) return; // an auth event got there first
    if (hash.includes('access_token=') || _linkError) {
      // By now the link should have signed the person in. It didn't, so say so
      // and offer a new one. Never open the app without an account.
      history.replaceState(null, '', window.location.pathname + window.location.search);
      _recoveryMode = false;
      openAuth('magic');
      authError(_linkError === 'otp_expired' || !_linkError
        ? 'That link has expired or was already used. Enter your email to get a new one.'
        : 'That link didn\u2019t work. Enter your email to get a new one.');
    } else {
      // Try local data for offline use
      loadLocalState();
      // Leave the sign-in form alone if the person opened it while waiting
      if (document.getElementById('auth-screen').style.display !== 'flex') showAuthScreen();
    }
  }
}

boot();

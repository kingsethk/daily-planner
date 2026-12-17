// ui.js — all render functions (widgets, calendar, notes, journal, settings)
// Depends on: app.js globals (S, allCats, getTasks, etc.)

// ── DRAG + RESIZE ─────────────────────────────────────────────────────────────
// Phones get a stacked layout (css/mobile.css), so widgets don't drag or resize there.
function isPhone(){try{return !!(window.matchMedia&&window.matchMedia('(max-width:700px)').matches);}catch(e){return false;}}

function bindDraggable(el,wKey){
  const header=el.querySelector('.widget-header');if(!header)return;
  const fresh=header.cloneNode(true);header.parentNode.replaceChild(fresh,header);
  let ox=0,oy=0,sx=0,sy_=0;
  fresh.addEventListener('mousedown',e=>{
    if(isPhone())return;
    if(e.target.closest('button')||e.target.closest('.widget-header-btns'))return;
    e.preventDefault();sx=e.clientX;sy_=e.clientY;ox=S.widgets[wKey].x;oy=S.widgets[wKey].y;el.classList.add('dragging');
    const mv=e=>{const nx=Math.max(0,ox+e.clientX-sx),ny=Math.max(0,oy+e.clientY-sy_);S.widgets[wKey].x=nx;S.widgets[wKey].y=ny;el.style.left=nx+'px';el.style.top=ny+'px';};
    const up=()=>{el.classList.remove('dragging');saveWidgets();document.removeEventListener('mousemove',mv);document.removeEventListener('mouseup',up);};
    document.addEventListener('mousemove',mv);document.addEventListener('mouseup',up);
  });
}

function bindResize(el,wKey){
  const handle=el.querySelector('.resize-handle');if(!handle)return;
  let sw=0,sh=0,sx=0,sy_=0;
  handle.addEventListener('mousedown',e=>{
    if(isPhone())return;
    e.preventDefault();e.stopPropagation();
    sx=e.clientX;sy_=e.clientY;sw=S.widgets[wKey].w;sh=S.widgets[wKey].h||el.offsetHeight;
    const mv=e=>{const nw=Math.max(280,sw+e.clientX-sx),nh=Math.max(200,sh+e.clientY-sy_);S.widgets[wKey].w=nw;S.widgets[wKey].h=nh;el.style.width=nw+'px';el.style.height=nh+'px';};
    const up=()=>{saveWidgets();document.removeEventListener('mousemove',mv);document.removeEventListener('mouseup',up);};
    document.addEventListener('mousemove',mv);document.addEventListener('mouseup',up);
  });
}

function applyWidgetSize(el,wKey){
  const w=S.widgets[wKey];
  el.style.left=w.x+'px';el.style.top=w.y+'px';el.style.width=w.w+'px';
  if(w.h)el.style.height=w.h+'px';else el.style.height='';
  el.classList.toggle('collapsed',w.collapsed);
}

function timeOpts(sel){let o='<option value="">No time</option>';for(let h=0;h<24;h++)for(let m=0;m<60;m+=30){const hh=pad(h),mm=pad(m),val=`${hh}:${mm}`,ampm=h<12?'AM':'PM',h12=h===0?12:h>12?h-12:h;o+=`<option value="${val}"${sel===val?' selected':''}>${h12}:${mm} ${ampm}</option>`;}return o;}

// ── TASK COMPOSER STATE ───────────────────────────────────────────────────────
// What the "Add a task" panel holds while it's open (kept across re-renders).
let _add={cat:'none',priority:'medium',repeat:'none',days:[],subtasks:[],details:false};
function resetComposer(){_add={cat:'none',priority:'medium',repeat:'none',days:[],subtasks:[],details:false};}
// Search panel filters
let _search={q:'',priority:'all',cat:'all',status:'all'};

const REPEAT_LABELS={none:'Never',daily:'Daily',weekly:'Weekly',monthly:'Monthly'};
function prioMeta(p){return PRIORITY_META[p]||PRIORITY_META.medium;}
function fmtTime12(t){if(!t)return'';const[h,m]=t.split(':').map(Number);const h12=h===0?12:h>12?h-12:h;return`${h12}:${pad(m)} ${h<12?'AM':'PM'}`;}
function repeatText(t){
  if(!t.seriesId||!t.recurFreq||t.recurFreq==='ended')return'';
  if(t.recurFreq==='daily')return'Repeats daily';
  if(t.recurFreq==='monthly')return'Repeats monthly';
  const days=(t.recurDays||[]).slice().sort().map(d=>DAYS[d]);
  return days.length===7?'Repeats daily':`Repeats weekly on ${days.join(', ')}`;
}
const ICON={
  flag:'<svg width="11" height="11" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 15V2m0 0h8.5l-1.6 3.2L11.5 8.5H3" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  note:'<svg width="11" height="11" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4h10M3 8h10M3 12h6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/></svg>',
  repeat:'<svg width="11" height="11" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 7a5 5 0 0 1 8.6-3.4L13 5M13 2v3h-3M13 9a5 5 0 0 1-8.6 3.4L3 11m0 3v-3h3" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  list:'<svg width="11" height="11" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.5l1.2 1.2L6 3.4M2.5 10.5l1.2 1.2L6 9.4M8.5 5h5M8.5 11h5" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  cal:'<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="11" rx="2" stroke="currentColor" stroke-width="1.4" fill="none"/><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  clock:'<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.4" fill="none"/><path d="M8 4.5V8l2.3 1.6" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  tag:'<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2.5h5.5L14 9l-5 5-6.5-6.5V2.5z" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linejoin="round"/><circle cx="5" cy="5.5" r="1" fill="currentColor"/></svg>',
  trash:'<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.7 9h6.6l.7-9" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

// ── TASK HTML ─────────────────────────────────────────────────────────────────
function taskHTML(t,k,isOD=false){
  const cat=catById(t.cat);const od=isOD||isOverdue(k,t);const pm=prioMeta(t.priority);
  const subs=t.subtasks||[];const subDone=subs.filter(s=>s.done).length;
  const id=esc(t.id),kk=esc(k);
  return`<div class="task-item cat-${esc(t.cat)} prio-${esc(t.priority||'medium')}${t.done?' done':''}${od&&!t.done?' is-overdue':''}" data-id="${id}" data-key="${kk}" style="border-left-color:${od&&!t.done?'var(--danger)':cat.color}" tabindex="0" role="button" aria-label="Open task: ${esc(t.text)}">
    <button class="task-check" data-check="${id}" data-key="${kk}" aria-label="${t.done?'Mark not done':'Mark done'}">${t.done?'<svg width="10" height="10" viewBox="0 0 12 12"><polyline points="1,6 4,10 11,2" fill="none" stroke="var(--success)" stroke-width="2" stroke-linecap="round"/></svg>':''}</button>
    <div class="task-body">
      <div class="task-name">${esc(t.text)}</div>
      <div class="task-meta">
        ${t.priority&&t.priority!=='medium'?`<span class="prio-flag" style="color:${pm.color}" title="${pm.label} priority">${ICON.flag}${pm.label}</span>`:''}
        ${t.cat!=='none'?`<span class="task-badge" style="background:${cat.color}22;color:${cat.color}">${esc(cat.label)}</span>`:''}
        ${t.time?`<span class="task-time-lbl">${fmtTime12(t.time)}</span>`:''}
        ${subs.length?`<span class="task-sub-count${subDone===subs.length?' all':''}" title="Subtasks">${ICON.list}${subDone}/${subs.length}</span>`:''}
        ${t.description?`<span class="task-icon-lbl" title="Has a description">${ICON.note}</span>`:''}
        ${repeatText(t)?`<span class="task-icon-lbl" title="${esc(repeatText(t))}">${ICON.repeat}</span>`:''}
        ${t.autoMove?'<span class="task-time-lbl">auto-move</span>':''}
      </div>
      ${isOD?`<div class="od-picker" hidden><input class="inp od-date-inp" type="date" value="${esc(todayKey)}" aria-label="New date"/><button class="btn sm primary od-date-go" data-id="${id}" data-key="${kk}">Move</button><button class="btn sm ghost od-date-cancel">Cancel</button></div>`:''}
    </div>
    <div class="task-acts">
      ${isOD?`<button class="task-act-btn move-btn" data-id="${id}" data-key="${kk}" title="Move to today" aria-label="Move to today">&#8594;</button>
      <button class="task-act-btn pick-date-btn" data-id="${id}" title="Pick a date" aria-label="Pick a date">${ICON.cal}</button>`:''}
      <button class="task-act-btn edit-btn" data-id="${id}" data-key="${kk}" title="Open" aria-label="Open task">&#9998;</button>
      <button class="task-act-btn del del-btn" data-id="${id}" data-key="${kk}" title="Delete" aria-label="Delete task">&#10005;</button>
    </div>
  </div>`;
}

function rerenderTaskViews(){renderTasksWidget();renderCalWidget();if(document.getElementById('cal-popout-modal')?.classList.contains('open'))renderCalPopout();}

function bindTaskEvents(el,currentKey){
  el.querySelectorAll('.task-item[data-id]').forEach(item=>{
    const k=()=>item.dataset.key||currentKey;
    item.onclick=e=>{if(e.target.closest('.task-acts')||e.target.closest('.task-check')||e.target.closest('.od-picker'))return;openTaskModal(k(),item.dataset.id);};
    item.onkeydown=e=>{if(e.target!==item)return;if(e.key==='Enter'){e.preventDefault();openTaskModal(k(),item.dataset.id);}else if(e.key===' '){e.preventDefault();toggleTask(k(),item.dataset.id);rerenderTaskViews();}};
  });
  el.querySelectorAll('[data-check]').forEach(b=>{b.onclick=e=>{e.stopPropagation();toggleTask(b.dataset.key||currentKey,b.dataset.check);rerenderTaskViews();};});
  el.querySelectorAll('.edit-btn').forEach(b=>{b.onclick=e=>{e.stopPropagation();openTaskModal(b.dataset.key||currentKey,b.dataset.id);};});
  el.querySelectorAll('.del-btn').forEach(b=>{b.onclick=e=>{
    e.stopPropagation();const k=b.dataset.key||currentKey;const t=findTask(k,b.dataset.id);
    // Repeating tasks ask "this one or all future" in the task window
    if(t&&t.seriesId&&t.recurFreq!=='ended'){openTaskModal(k,t.id,{confirmDelete:true});return;}
    deleteTask(k,b.dataset.id);rerenderTaskViews();
  };});
  el.querySelectorAll('.move-btn').forEach(b=>{b.onclick=e=>{e.stopPropagation();moveTaskToDate(b.dataset.key,b.dataset.id,todayKey);rerenderTaskViews();};});
  el.querySelectorAll('.pick-date-btn').forEach(b=>{b.onclick=e=>{
    e.stopPropagation();const p=b.closest('.task-item').querySelector('.od-picker');if(!p)return;
    p.hidden=!p.hidden;if(!p.hidden){const inp=p.querySelector('input');inp.focus();try{inp.showPicker&&inp.showPicker();}catch(_){}}
  };});
  el.querySelectorAll('.od-date-go').forEach(b=>{b.onclick=e=>{
    e.stopPropagation();const v=b.parentElement.querySelector('input').value;if(!v)return;
    moveTaskToDate(b.dataset.key,b.dataset.id,v);rerenderTaskViews();
  };});
  el.querySelectorAll('.od-date-cancel').forEach(b=>{b.onclick=e=>{e.stopPropagation();b.parentElement.hidden=true;};});
}

// ── TASKS WIDGET ──────────────────────────────────────────────────────────────
function composerHTML(cats){
  const segBtn=(group,val,label,active,extra='')=>`<button type="button" class="seg-btn${active?' on':''}" data-${group}="${val}" ${extra}>${label}</button>`;
  return`<div class="add-dropdown task-composer${_add.details?' show-details':''}" id="add-dropdown" role="group" aria-label="Add a task">
    <input class="composer-title" type="text" id="add-text" placeholder="What needs to be done?" autocomplete="off" aria-label="Task name"/>
    <div class="composer-row">
      <label class="composer-field"><span class="add-label">Time</span><select class="inp" id="add-time">${timeOpts('')}</select></label>
      <div class="composer-field"><span class="add-label">Priority</span>
        <div class="seg" role="radiogroup" aria-label="Priority">${['low','medium','high'].map(p=>segBtn('prio',p,`<span class="seg-dot" style="background:${PRIORITY_META[p].color}"></span>${PRIORITY_META[p].label}`,_add.priority===p,`role="radio" aria-checked="${_add.priority===p}"`)).join('')}</div>
      </div>
    </div>
    <div class="composer-field"><span class="add-label">Category</span>
      <div class="cat-picker">${cats.map(c=>{const sel=_add.cat===c.id;return`<button type="button" class="cat-opt" data-cat="${esc(c.id)}" style="${sel?`background:${c.color}22;border-color:${c.color};color:${c.color}`:''}">${esc(c.label)}</button>`;}).join('')}</div>
    </div>
    <div class="composer-field"><span class="add-label">Repeat</span>
      <div class="seg" role="radiogroup" aria-label="Repeat">${Object.keys(REPEAT_LABELS).map(r=>segBtn('rep',r,REPEAT_LABELS[r],_add.repeat===r,`role="radio" aria-checked="${_add.repeat===r}"`)).join('')}</div>
      <div class="day-picker composer-days"${_add.repeat==='weekly'?'':' hidden'}>${DAYS.map((d,i)=>`<button type="button" class="day-btn${_add.days.includes(i)?' sel':''}" data-day="${i}">${d}</button>`).join('')}</div>
    </div>
    <button type="button" class="composer-more" id="add-more" aria-expanded="${_add.details}">${_add.details?'Hide details':'+ Description, subtasks, auto-move'}</button>
    <div class="composer-details">
      <label class="composer-field"><span class="add-label">Description</span><textarea class="inp" id="add-desc" rows="3" placeholder="Notes, links, anything that helps"></textarea></label>
      <div class="composer-field"><span class="add-label">Subtasks</span>
        <div class="sub-list" id="add-subs">${subsEditorHTML(_add.subtasks)}</div>
        <input class="inp sub-add" type="text" id="add-sub-inp" placeholder="Add a subtask and press Enter"/>
      </div>
      <label class="recur-toggle"><input type="checkbox" id="add-automove"/> Move to the next day if not finished</label>
    </div>
    <div class="add-actions">
      <button class="btn primary" id="add-submit">Add task</button>
      <button class="btn ghost" id="add-cancel">Cancel</button>
      <span class="composer-hint">Enter to add · Esc to close</span>
    </div>
  </div>`;
}

function subsEditorHTML(subs){
  return subs.map(s=>`<div class="sub-row" data-sub="${esc(s.id)}">
    <input type="checkbox" class="sub-chk" ${s.done?'checked':''} aria-label="Done"/>
    <input class="sub-text" type="text" value="${esc(s.text)}" aria-label="Subtask"/>
    <button type="button" class="sub-del" aria-label="Remove subtask">&#10005;</button>
  </div>`).join('');
}
// Reads a subtask editor back into [{id,text,done}]
function readSubs(container){
  return[...container.querySelectorAll('.sub-row')].map(r=>({id:r.dataset.sub,text:r.querySelector('.sub-text').value.trim(),done:r.querySelector('.sub-chk').checked})).filter(s=>s.text);
}
function bindSubsEditor(listEl,inputEl,getList,setList){
  const redraw=()=>{listEl.innerHTML=subsEditorHTML(getList());bindRows();};
  const bindRows=()=>{
    listEl.querySelectorAll('.sub-del').forEach(b=>{b.onclick=e=>{e.preventDefault();const id=b.closest('.sub-row').dataset.sub;setList(readSubs(listEl).filter(s=>s.id!==id));redraw();};});
    listEl.querySelectorAll('.sub-text,.sub-chk').forEach(i=>{i.onchange=()=>setList(readSubs(listEl));});
  };
  inputEl.onkeydown=e=>{
    if(e.key!=='Enter')return;e.preventDefault();e.stopPropagation();
    const v=inputEl.value.trim();if(!v)return;
    setList([...readSubs(listEl),{id:crypto.randomUUID(),text:v,done:false}]);inputEl.value='';redraw();
  };
  bindRows();
}

function renderTasksWidget(){
  injectCatStyles();
  let el=document.getElementById('w-tasks');
  if(!el){el=document.createElement('div');el.id='w-tasks';el.className='widget';document.getElementById('planner-canvas').appendChild(el);}
  applyWidgetSize(el,'tasks');
  const k=S.selectedKey;const allTasks=getTasks(k);
  const prioF=S.prioFilter||'all',sortMode=S.taskSort||'default';
  let filtered=[...allTasks];
  if(S.filter==='active')filtered=filtered.filter(t=>!t.done);
  if(S.filter==='done')filtered=filtered.filter(t=>t.done);
  if(S.catFilter!=='all')filtered=filtered.filter(t=>t.cat===S.catFilter);
  if(prioF!=='all')filtered=filtered.filter(t=>(t.priority||'medium')===prioF);
  filtered=sortTasks(filtered,sortMode);
  const done=allTasks.filter(t=>t.done).length,total=allTasks.length,pct=total?Math.round(done/total*100):0;
  const{big,sub}=fmtKey(k);const overDays=getOverdueDays();const cats=allCats();
  const overCount=overDays.reduce((n,o)=>n+o.tasks.length,0);
  const w=S.widgets.tasks;
  // Keep the composer / search open across re-renders
  const addWasOpen=!!el.querySelector('#add-dropdown.open'),searchWasOpen=!!el.querySelector('#search-dropdown.open');
  el.innerHTML=`
    <div class="widget-header">
      <div class="widget-title"><div class="dot"></div>Tasks</div>
      <div class="widget-header-btns"><button class="widget-collapse">${w.collapsed?'+':'&#8722;'}</button></div>
    </div>
    <div class="widget-body" style="${w.h?'overflow-y:auto;height:calc(100% - 42px);':''}">
      ${typeof rewardsStripHTML==='function'?rewardsStripHTML():''}
      <div class="date-header"><span class="date-big">${big}</span>${sub?`<span class="date-sub">${sub}</span>`:''}</div>
      <div class="stats">
        <div class="stat"><div class="stat-num">${total}</div><div class="stat-label">tasks</div></div>
        <div class="stat"><div class="stat-num">${done}</div><div class="stat-label">done</div></div>
        <div class="stat"><div class="stat-num">${pct}%</div><div class="stat-label">complete</div></div>
      </div>
      <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
      <div class="task-toolbar">
        <button class="add-task-trigger" id="add-trigger" aria-expanded="${addWasOpen}">+ Add a task</button>
        <button class="nav-icon-btn" id="task-search-btn" title="Search tasks" aria-expanded="${searchWasOpen}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg> Search</button>
      </div>
      <div class="add-dropdown task-search" id="search-dropdown">
        <input class="inp" type="search" id="task-search-inp" placeholder="Search titles, descriptions and subtasks" value="${esc(_search.q)}" aria-label="Search tasks"/>
        <div class="search-filters">
          <select class="inp sm" id="ts-prio" aria-label="Priority filter"><option value="all">Any priority</option>${['high','medium','low'].map(p=>`<option value="${p}"${_search.priority===p?' selected':''}>${PRIORITY_META[p].label}</option>`).join('')}</select>
          <select class="inp sm" id="ts-cat" aria-label="Category filter"><option value="all">Any category</option>${cats.map(c=>`<option value="${esc(c.id)}"${_search.cat===c.id?' selected':''}>${esc(c.label)}</option>`).join('')}</select>
          <select class="inp sm" id="ts-status" aria-label="Status filter"><option value="all">Any status</option><option value="active"${_search.status==='active'?' selected':''}>Not done</option><option value="done"${_search.status==='done'?' selected':''}>Done</option></select>
        </div>
        <div id="task-search-results" class="search-results" aria-live="polite"></div>
      </div>
      ${composerHTML(cats)}
      <div class="filter-row">
        <button class="chip${S.filter==='all'?' active':''}" data-f="all">All</button>
        <button class="chip${S.filter==='active'?' active':''}" data-f="active">Active</button>
        <button class="chip${S.filter==='done'?' active':''}" data-f="done">Done</button>
        <span class="divider-v"></span>
        <button class="chip${S.catFilter==='all'?' active':''}" data-cf="all">All</button>
        ${cats.filter(c=>c.id!=='none').map(c=>`<button class="chip${S.catFilter===c.id?' active':''}" data-cf="${esc(c.id)}" style="${S.catFilter===c.id?`background:${c.color}22;border-color:${c.color};color:${c.color}`:''}">${esc(c.label)}</button>`).join('')}
      </div>
      <div class="filter-row prio-row">
        <span class="filter-lbl">Priority</span>
        ${['all','high','medium','low'].map(p=>`<button class="chip${prioF===p?' active':''}" data-pf="${p}">${p==='all'?'Any':`<span class="seg-dot" style="background:${PRIORITY_META[p].color}"></span>${PRIORITY_META[p].label}`}</button>`).join('')}
        <label class="sort-lbl">Sort <select class="inp sm" id="task-sort" aria-label="Sort tasks"><option value="default"${sortMode==='default'?' selected':''}>Added</option><option value="priority"${sortMode==='priority'?' selected':''}>Priority</option><option value="time"${sortMode==='time'?' selected':''}>Time</option></select></label>
      </div>
      <div class="task-list">${filtered.length===0?`<div class="empty">${total===0?'No tasks yet. Add one above.':'Nothing matches these filters'}</div>`:filtered.map(t=>taskHTML(t,k)).join('')}</div>
      ${typeof groupTasksSectionHTML==='function'?groupTasksSectionHTML(k):''}
      ${overDays.length?`<div class="overdue-section">
        <div class="overdue-head"><div class="section-label">Overdue · ${overCount}</div><button class="btn sm" id="od-all">Move all to today</button></div>
        ${overDays.map(o=>{const{short}=fmtKey(o.key);return`<div class="overdue-date">${short}</div>${o.tasks.map(t=>taskHTML(t,o.key,true)).join('')}`;}).join('')}
      </div>`:''}
    </div>
    <div class="resize-handle"></div>`;
  bindDraggable(el,'tasks');bindResize(el,'tasks');
  el.querySelector('.widget-collapse').onclick=()=>{S.widgets.tasks.collapsed=!S.widgets.tasks.collapsed;saveWidgets();renderTasksWidget();};
  bindComposer(el,addWasOpen);
  el.querySelectorAll('[data-f]').forEach(b=>b.onclick=()=>{S.filter=b.dataset.f;saveLocal();renderTasksWidget();});
  el.querySelectorAll('[data-cf]').forEach(b=>b.onclick=()=>{S.catFilter=b.dataset.cf;saveLocal();renderTasksWidget();});
  el.querySelectorAll('[data-pf]').forEach(b=>b.onclick=()=>{S.prioFilter=b.dataset.pf;saveLocal();renderTasksWidget();});
  const sortSel=el.querySelector('#task-sort');if(sortSel)sortSel.onchange=()=>{S.taskSort=sortSel.value;saveLocal();renderTasksWidget();};
  const odAll=el.querySelector('#od-all');if(odAll)odAll.onclick=()=>{moveAllOverdueToToday();rerenderTaskViews();};
  bindTaskEvents(el,k);
  if(typeof bindGroupTaskRows==='function')bindGroupTaskRows(el.querySelector('#group-tasks-section'));
  setupTaskSearch(el,searchWasOpen);
}

function bindComposer(el,wasOpen){
  const trigger=el.querySelector('#add-trigger'),box=el.querySelector('#add-dropdown');
  const title=el.querySelector('#add-text');
  const open=()=>{box.classList.add('open');trigger.setAttribute('aria-expanded','true');el.querySelector('#search-dropdown').classList.remove('open');title.focus();};
  const close=()=>{box.classList.remove('open');trigger.setAttribute('aria-expanded','false');resetComposer();trigger.focus();};
  if(wasOpen)box.classList.add('open');
  trigger.onclick=()=>{box.classList.contains('open')?close():open();};
  el.querySelector('#add-cancel').onclick=close;
  box.onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();close();}};
  title.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();doAdd();}};
  el.querySelector('#add-submit').onclick=doAdd;
  const setSeg=(attr,val)=>box.querySelectorAll(`[data-${attr}]`).forEach(b=>{const on=b.dataset[attr]===val;b.classList.toggle('on',on);b.setAttribute('aria-checked',String(on));});
  box.querySelectorAll('[data-prio]').forEach(b=>{b.onclick=e=>{e.preventDefault();_add.priority=b.dataset.prio;setSeg('prio',_add.priority);};});
  box.querySelectorAll('[data-rep]').forEach(b=>{b.onclick=e=>{
    e.preventDefault();_add.repeat=b.dataset.rep;setSeg('rep',_add.repeat);
    const dp=box.querySelector('.composer-days');dp.hidden=_add.repeat!=='weekly';
    if(_add.repeat==='weekly'&&!_add.days.length){_add.days=[keyToDate(S.selectedKey).getDay()];dp.querySelectorAll('[data-day]').forEach(x=>x.classList.toggle('sel',_add.days.includes(Number(x.dataset.day))));}
  };});
  box.querySelectorAll('.composer-days [data-day]').forEach(b=>{b.onclick=e=>{
    e.preventDefault();const d=Number(b.dataset.day);
    _add.days=_add.days.includes(d)?_add.days.filter(x=>x!==d):[..._add.days,d];b.classList.toggle('sel',_add.days.includes(d));
  };});
  box.querySelectorAll('.cat-opt').forEach(b=>{b.onclick=e=>{
    e.preventDefault();_add.cat=b.dataset.cat;
    box.querySelectorAll('.cat-opt').forEach(x=>{const c=catById(x.dataset.cat);const on=x.dataset.cat===_add.cat;x.style.background=on?`${c.color}22`:'';x.style.borderColor=on?c.color:'';x.style.color=on?c.color:'';});
  };});
  const more=el.querySelector('#add-more');
  more.onclick=e=>{e.preventDefault();_add.details=!_add.details;box.classList.toggle('show-details',_add.details);more.setAttribute('aria-expanded',String(_add.details));more.textContent=_add.details?'Hide details':'+ Description, subtasks, auto-move';};
  bindSubsEditor(el.querySelector('#add-subs'),el.querySelector('#add-sub-inp'),()=>_add.subtasks,l=>{_add.subtasks=l;});
}

// Says which task was made and where it went, since the open form covers the list
function tellTaskAdded(t){
  if(!t||typeof showNotifToast!=='function')return;
  const k=Object.keys(S.tasks).find(d=>getTasks(d).some(x=>x.id===t.id))||S.selectedKey;
  const day=k===todayKey?'today':k===addDays(todayKey,1)?'tomorrow':fmtKey(k).big;
  const rep=repeatText(t);
  showNotifToast({key:'task-added',title:`Task added for ${day}`,
    body:t.text+(t.time?` at ${fmtTime12(t.time)}`:'')+(rep?` · ${rep}`:''),
    openLabel:'View',open:()=>{document.getElementById('add-dropdown')?.classList.remove('open');openTaskModal(k,t.id);}});
}

function doAdd(){
  const title=document.getElementById('add-text');const text=title?.value.trim();
  if(!text){title?.focus();title?.classList.add('shake');setTimeout(()=>title?.classList.remove('shake'),400);return;}
  const subsEl=document.getElementById('add-subs');
  const subtasks=subsEl?readSubs(subsEl):_add.subtasks;
  const pending=document.getElementById('add-sub-inp')?.value.trim();
  if(pending)subtasks.push({id:crypto.randomUUID(),text:pending,done:false});
  const made=addTask(S.selectedKey,{
    text,time:document.getElementById('add-time')?.value||null,cat:_add.cat||'none',priority:_add.priority,
    description:(document.getElementById('add-desc')?.value||'').trim(),subtasks,
    autoMove:!!document.getElementById('add-automove')?.checked,
    repeat:{freq:_add.repeat,days:_add.days},
  });
  resetComposer();
  rerenderTaskViews();
  // Stay in the composer for fast entry of several tasks
  const box=document.getElementById('add-dropdown');if(box){box.classList.add('open');document.getElementById('add-text')?.focus();}
  showSyncStatus('Task added');
  tellTaskAdded(made);
}

function setupTaskSearch(el,wasOpen){
  const searchBtn=el.querySelector('#task-search-btn');
  const box=el.querySelector('#search-dropdown');
  const addBox=el.querySelector('#add-dropdown');
  const inp=el.querySelector('#task-search-inp');
  const resultsEl=el.querySelector('#task-search-results');
  if(!searchBtn)return;
  const whereLbl={title:'',description:'in description',subtask:'in a subtask',filter:''};
  const run=()=>{
    _search.q=inp.value;
    const filtering=_search.priority!=='all'||_search.cat!=='all'||_search.status!=='all';
    if(!_search.q.trim()&&!filtering){resultsEl.innerHTML='';return;}
    const hits=searchTasks(_search.q,_search);
    if(!hits.length){resultsEl.innerHTML='<div class="empty" style="padding:12px 0;">No tasks found</div>';return;}
    resultsEl.innerHTML=hits.slice(0,30).map(({task:t,key:k,where})=>{const cat=catById(t.cat);const{short}=fmtKey(k);const pm=prioMeta(t.priority);
      return`<button class="task-search-result" data-skey="${esc(k)}" data-sid="${esc(t.id)}">
        <span class="task-search-result-name" style="border-left:3px solid ${cat.color};">${esc(t.text)}</span>
        <span class="task-search-result-date">${short}${t.time?' · '+fmtTime12(t.time):''}${t.done?' · done':''}${t.priority!=='medium'?` · <span style="color:${pm.color}">${pm.label}</span>`:''}${whereLbl[where]?' · '+whereLbl[where]:''}</span>
      </button>`;}).join('')+(hits.length>30?`<div class="search-more">${hits.length-30} more — refine your search</div>`:'');
    resultsEl.querySelectorAll('.task-search-result').forEach(r=>{r.onclick=()=>{
      const sk=r.dataset.skey;const[y,m]=sk.split('-').map(Number);
      S.calYear=y;S.calMonth=m-1;S.selectedKey=sk;saveLocal();box.classList.remove('open');
      rerenderTaskViews();openTaskModal(sk,r.dataset.sid);
    };});
  };
  if(wasOpen){box.classList.add('open');run();}
  searchBtn.onclick=e=>{e.stopPropagation();const on=!box.classList.contains('open');box.classList.toggle('open',on);searchBtn.setAttribute('aria-expanded',String(on));addBox.classList.remove('open');if(on){inp.focus();run();}};
  inp.oninput=run;
  box.onkeydown=e=>{if(e.key==='Escape'){box.classList.remove('open');searchBtn.focus();}};
  [['#ts-prio','priority'],['#ts-cat','cat'],['#ts-status','status']].forEach(([sel,key])=>{const s=el.querySelector(sel);s.onchange=()=>{_search[key]=s.value;run();};});
}

// ── TASK WINDOW (view + edit every field) ─────────────────────────────────────
let _tm=null; // {k, id, draft, confirmDelete}
function openTaskModal(k,id,opts={}){
  const t=findTask(k,id);if(!t)return;
  _tm={k,id,draft:normTask(t),date:k,confirmDelete:!!opts.confirmDelete,lastFocus:document.activeElement};
  renderTaskModal();
  document.getElementById('task-modal')?.classList.add('open');
  setTimeout(()=>document.getElementById('tm-title')?.focus(),30);
}
function closeTaskModal(){
  document.getElementById('task-modal')?.classList.remove('open');
  const f=_tm&&_tm.lastFocus;_tm=null;
  if(f&&f.focus&&document.body.contains(f))f.focus();
}
function renderTaskModal(){
  const body=document.getElementById('task-modal-body');if(!body||!_tm)return;
  const t=findTask(_tm.k,_tm.id);if(!t){closeTaskModal();return;}
  const d=_tm.draft;const isSeries=!!(t.seriesId&&t.recurFreq&&t.recurFreq!=='ended');
  const subs=d.subtasks||[];const subDone=subs.filter(s=>s.done).length;
  body.innerHTML=`
    <div class="tm-head">
      <button class="task-check tm-check${d.done?' on':''}" id="tm-done" aria-label="${d.done?'Mark not done':'Mark done'}">${d.done?'<svg width="12" height="12" viewBox="0 0 12 12"><polyline points="1,6 4,10 11,2" fill="none" stroke="var(--success)" stroke-width="2" stroke-linecap="round"/></svg>':''}</button>
      <input class="tm-title" id="tm-title" type="text" value="${esc(d.text)}" aria-label="Task name"/>
      <button class="tm-close" id="tm-close" aria-label="Close">&#10005;</button>
    </div>
    ${repeatText(t)?`<div class="tm-repeat">${ICON.repeat} ${esc(repeatText(t))}</div>`:''}
    <div class="tm-props">
      <label class="tm-prop"><span class="tm-prop-lbl">${ICON.cal}Date</span><input class="tm-prop-inp" type="date" id="tm-date" value="${esc(_tm.date)}"/></label>
      <label class="tm-prop"><span class="tm-prop-lbl">${ICON.clock}Time</span><select class="tm-prop-inp" id="tm-time">${timeOpts(d.time||'')}</select></label>
      <div class="tm-prop"><span class="tm-prop-lbl">${ICON.flag}Priority</span>
        <div class="seg" role="radiogroup" aria-label="Priority">${['low','medium','high'].map(p=>`<button type="button" class="seg-btn${d.priority===p?' on':''}" data-tmprio="${p}" role="radio" aria-checked="${d.priority===p}"><span class="seg-dot" style="background:${PRIORITY_META[p].color}"></span>${PRIORITY_META[p].label}</button>`).join('')}</div>
      </div>
      <label class="tm-prop"><span class="tm-prop-lbl">${ICON.tag}Category</span><span class="tm-cat-wrap"><span class="seg-dot" id="tm-cat-dot" style="background:${catById(d.cat).color}"></span><select class="tm-prop-inp" id="tm-cat">${allCats().map(c=>`<option value="${esc(c.id)}"${d.cat===c.id?' selected':''}>${esc(c.label)}</option>`).join('')}</select></span></label>
    </div>
    <div class="tm-section">
      <textarea class="tm-desc" id="tm-desc" rows="3" placeholder="Add a description, links or notes…" aria-label="Description">${esc(d.description||'')}</textarea>
    </div>
    <div class="tm-section">
      <div class="tm-section-head"><span>Subtasks</span>${subs.length?`<span class="tm-section-count">${subDone} of ${subs.length} done</span>`:''}</div>
      ${subs.length?`<div class="sub-progress"><div style="width:${Math.round(subDone/subs.length*100)}%"></div></div>`:''}
      <div class="sub-list" id="tm-subs">${subsEditorHTML(subs)}</div>
      <input class="sub-add tm-sub-add" type="text" id="tm-sub-inp" placeholder="+ Add a subtask" aria-label="New subtask"/>
    </div>
    <label class="tm-switch"><input type="checkbox" id="tm-automove"${d.autoMove?' checked':''}/><span class="tm-switch-track" aria-hidden="true"></span><span>Move to the next day if not finished</span></label>
    <div class="tm-foot">
      ${_tm.confirmDelete?`<div class="tm-confirm" role="alert"><span>${isSeries?'Delete which tasks?':'Delete this task?'}</span>
        ${isSeries?`<button class="btn sm danger" id="tm-del-one">This one</button><button class="btn sm danger" id="tm-del-future">This and all future</button>`:`<button class="btn sm danger" id="tm-del-one">Delete</button>`}
        <button class="btn sm ghost" id="tm-del-cancel">Keep it</button></div>`
      :`<button class="tm-del-link" id="tm-delete">${ICON.trash}Delete</button>
        <div class="tm-save">
          <button class="btn ghost" id="tm-cancel">Cancel</button>
          ${isSeries?`<button class="btn" id="tm-save-one">Save this one</button><button class="btn primary" id="tm-save-future">Save this and future</button>`:`<button class="btn primary" id="tm-save-one">Save</button>`}
        </div>`}
    </div>`;
  // Keep the draft in step with the form, so re-renders never lose typing
  const syncDraft=()=>{
    if(!_tm)return;const g=id=>document.getElementById(id);
    _tm.draft.text=g('tm-title').value;_tm.draft.time=g('tm-time').value||null;_tm.draft.cat=g('tm-cat').value;
    _tm.draft.description=g('tm-desc').value;_tm.draft.autoMove=g('tm-automove').checked;
    _tm.draft.subtasks=readSubs(g('tm-subs'));_tm.date=g('tm-date').value||_tm.k;
  };
  body.querySelectorAll('input,select,textarea').forEach(i=>{i.addEventListener('input',syncDraft);i.addEventListener('change',syncDraft);});
  const catSel=document.getElementById('tm-cat'),catDot=document.getElementById('tm-cat-dot');
  catSel.addEventListener('change',()=>{catDot.style.background=catById(catSel.value).color;});
  // Description grows with its text instead of showing a scrollbar
  const desc=document.getElementById('tm-desc');
  const grow=()=>{desc.style.height='auto';desc.style.height=Math.min(desc.scrollHeight+2,320)+'px';};
  desc.addEventListener('input',grow);setTimeout(grow,0);
  document.getElementById('tm-close').onclick=closeTaskModal;
  document.getElementById('tm-done').onclick=()=>{syncDraft();_tm.draft.done=!_tm.draft.done;renderTaskModal();};
  body.querySelectorAll('[data-tmprio]').forEach(b=>{b.onclick=()=>{syncDraft();_tm.draft.priority=b.dataset.tmprio;renderTaskModal();};});
  bindSubsEditor(document.getElementById('tm-subs'),document.getElementById('tm-sub-inp'),()=>_tm.draft.subtasks,l=>{_tm.draft.subtasks=l;});
  const save=scope=>{
    syncDraft();const d2=_tm.draft;if(!d2.text.trim()){document.getElementById('tm-title').focus();return;}
    const before=findTask(_tm.k,_tm.id);
    // Task deleted elsewhere (another tab/device, or a refresh) while the dialog was open
    if(!before){closeTaskModal();return;}
    const changes={};
    ['text','time','cat','priority','description','autoMove','done'].forEach(f=>{const v=f==='text'||f==='description'?String(d2[f]).trim():d2[f];if(JSON.stringify(v)!==JSON.stringify(before[f]))changes[f]=v;});
    if(JSON.stringify(d2.subtasks)!==JSON.stringify(before.subtasks||[]))changes.subtasks=d2.subtasks;
    if(Object.keys(changes).length)updateTask(_tm.k,_tm.id,changes,scope);
    if(_tm.date&&_tm.date!==_tm.k)moveTaskToDate(_tm.k,_tm.id,_tm.date);
    closeTaskModal();rerenderTaskViews();showSyncStatus('Task saved');
  };
  const on=(id,fn)=>{const b=document.getElementById(id);if(b)b.onclick=fn;};
  on('tm-cancel',closeTaskModal);
  on('tm-save-one',()=>save('one'));
  on('tm-save-future',()=>save('future'));
  on('tm-delete',()=>{syncDraft();_tm.confirmDelete=true;renderTaskModal();});
  on('tm-del-cancel',()=>{_tm.confirmDelete=false;renderTaskModal();});
  on('tm-del-one',()=>{deleteTaskScoped(_tm.k,_tm.id,'one');closeTaskModal();rerenderTaskViews();});
  on('tm-del-future',()=>{deleteTaskScoped(_tm.k,_tm.id,'future');closeTaskModal();rerenderTaskViews();});
  bindTaskModalOnce();
}
let _tmBound=false;
function bindTaskModalOnce(){
  if(_tmBound)return;_tmBound=true;
  const modal=document.getElementById('task-modal');if(!modal)return;
  modal.addEventListener('click',e=>{if(e.target===modal)closeTaskModal();});
  modal.addEventListener('keydown',e=>{
    if(!_tm)return;
    if(e.key==='Escape'){e.preventDefault();if(_tm.confirmDelete){_tm.confirmDelete=false;renderTaskModal();}else closeTaskModal();}
    else if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();(document.getElementById('tm-save-one'))?.click();}
  });
}

// ── CALENDAR WIDGET ───────────────────────────────────────────────────────────
// Color used for a task everywhere on the calendar. Category color for now;
// priority or group color can take over here later without touching callers.
function taskColor(t){
  if(!t)return BUILTIN_CATS[0].color;
  if(typeof t.color==='string'&&/^#[0-9a-f]{6}$/i.test(t.color))return t.color;
  return catById(t.cat).color;
}

// One day in the small calendar: date + up to three colored task dots.
function calMiniCell(ck,d,other){
  const tasks=getTasks(ck),od=tasks.some(t=>isOverdue(ck,t));
  const dots=tasks.slice(0,3).map(t=>`<span class="cal-chip${t.done?' done':''}" style="background:${isOverdue(ck,t)?'var(--danger)':taskColor(t)}"></span>`).join('');
  const more=tasks.length>3?'<span class="cal-chip-more">+</span>':'';
  return `<div class="cal-day${other?' other':''}${ck===todayKey?' is-today':''}${ck===S.selectedKey?' selected':''}${tasks.length?' has-tasks':''}${od?' has-overdue':''}" data-key="${ck}" aria-label="${ck}${tasks.length?`, ${tasks.length} task${tasks.length>1?'s':''}`:''}"><span class="cal-day-num">${d}</span><span class="cal-chips">${dots}${more}</span></div>`;
}

function renderCalWidget(){
  let el=document.getElementById('w-calendar');
  if(!el){el=document.createElement('div');el.id='w-calendar';el.className='widget';document.getElementById('planner-canvas').appendChild(el);}
  applyWidgetSize(el,'calendar');
  const w=S.widgets.calendar;
  const dim=new Date(S.calYear,S.calMonth+1,0).getDate(),fdow=new Date(S.calYear,S.calMonth,1).getDay(),prevD=new Date(S.calYear,S.calMonth,0).getDate();
  let cells='';
  for(let i=0;i<fdow;i++){const d=prevD-fdow+1+i;cells+=calMiniCell(dateKey(new Date(S.calYear,S.calMonth-1,d)),d,true);}
  for(let d=1;d<=dim;d++){cells+=calMiniCell(dateKey(new Date(S.calYear,S.calMonth,d)),d,false);}
  const trail=42-fdow-dim;for(let d=1;d<=trail;d++){cells+=calMiniCell(dateKey(new Date(S.calYear,S.calMonth+1,d)),d,true);}
  const upcoming=getUpcoming();
  el.innerHTML=`
    <div class="widget-header">
      <div class="widget-title"><div class="dot"></div>Calendar</div>
      <div class="widget-header-btns">
        <button class="widget-expand" id="cal-popout-btn">&#9974; Expand</button>
        <button class="widget-collapse">${w.collapsed?'+':'&#8722;'}</button>
      </div>
    </div>
    <div class="widget-body" style="${w.h?'overflow-y:auto;height:calc(100% - 42px);':''}">
      <div class="cal-nav"><button class="cal-nav-btn" id="cal-prev" aria-label="Previous month">&#8249;</button><button class="cal-month-lbl" id="cal-month-open" title="Open full calendar">${MONTHS[S.calMonth]} ${S.calYear}</button><button class="cal-nav-btn" id="cal-next" aria-label="Next month">&#8250;</button></div>
      <div class="cal-grid">${DAYS.map(d=>`<div class="cal-day-name">${d[0]}</div>`).join('')}${cells}</div>
      ${upcoming.length?`<div class="upcoming"><div class="upcoming-lbl">Upcoming</div>${upcoming.map(u=>`<div class="upcoming-item" data-key="${u.key}"><div class="upcoming-dot${u.tasks.some(t=>isOverdue(u.key,t))?' od':''}"></div><span class="upcoming-dt">${u.label}</span><span class="upcoming-txt">${u.tasks.length} task${u.tasks.length>1?'s':''}: ${u.tasks.map(t=>esc(t.text)).join(', ')}</span></div>`).join('')}</div>`:''}
      <button class="cal-pullup" id="cal-pullup" aria-label="Open full calendar"><span class="cal-pullup-bar"></span><span>Open full calendar</span></button>
    </div>
    <div class="resize-handle"></div>`;
  bindDraggable(el,'calendar');bindResize(el,'calendar');
  el.querySelector('.widget-collapse').onclick=()=>{S.widgets.calendar.collapsed=!S.widgets.calendar.collapsed;saveWidgets();renderCalWidget();};
  el.querySelector('#cal-popout-btn')?.addEventListener('click',()=>openCalPopout());
  el.querySelector('#cal-month-open')?.addEventListener('click',()=>openCalPopout());
  const pull=el.querySelector('#cal-pullup');
  if(pull){
    pull.addEventListener('click',()=>openCalPopout());
    // Swipe up on the handle also opens it (phones)
    let sy=null;
    pull.addEventListener('touchstart',e=>{sy=e.touches[0].clientY;},{passive:true});
    pull.addEventListener('touchend',e=>{if(sy!==null&&sy-e.changedTouches[0].clientY>30)openCalPopout();sy=null;},{passive:true});
  }
  el.querySelector('#cal-prev').onclick=()=>{if(S.calMonth===0){S.calMonth=11;S.calYear--;}else S.calMonth--;saveLocal();renderCalWidget();};
  el.querySelector('#cal-next').onclick=()=>{if(S.calMonth===11){S.calMonth=0;S.calYear++;}else S.calMonth++;saveLocal();renderCalWidget();};
  // Clicking a day opens it: that day's tasks, in time order, in the full calendar.
  el.querySelectorAll('.cal-day[data-key]').forEach(d=>{d.onclick=()=>openCalPopDay(d.dataset.key);});
  el.querySelectorAll('.upcoming-item[data-key]').forEach(u=>{u.onclick=()=>{const[y,m,d]=u.dataset.key.split('-').map(Number);S.calYear=y;S.calMonth=m-1;S.selectedKey=u.dataset.key;saveLocal();renderTasksWidget();renderCalWidget();};});
}

// ── GOALS WIDGET ──────────────────────────────────────────────────────────────
// Goal = { id, text, done, deadline: 'YYYY-MM-DD' | null, subtasks: [{id,text,done}] }
let _gmOriginal=null;      // goal being edited (null = new goal)
let _gmSteps=[];           // working copy of the steps shown in the modal
let _goalsShowDone=false;  // "Completed" section open/closed
try{_goalsShowDone=localStorage.getItem('progrex_goals_show_done')==='1';}catch(e){}

function isValidDateKey(v){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v||''))return false;
  const[y,m,d]=v.split('-').map(Number);const dt=new Date(y,m-1,d);
  return dt.getFullYear()===y&&dt.getMonth()===m-1&&dt.getDate()===d;
}
// Whole days from today to the deadline (negative = overdue)
function daysUntil(dateStr){
  const[y,m,d]=dateStr.split('-').map(Number);
  const due=new Date(y,m-1,d);const t=new Date();t.setHours(0,0,0,0);
  return Math.round((due-t)/86400000);
}
function goalCountdown(g){
  if(g.done)return{label:'Completed',cls:'done'};
  if(!g.deadline||!isValidDateKey(g.deadline))return null;
  const n=daysUntil(g.deadline);
  if(n>1)return{label:`${n} days left`,cls:n<=3?'soon':'ok'};
  if(n===1)return{label:'1 day left',cls:'soon'};
  if(n===0)return{label:'Due today',cls:'today'};
  return{label:`Overdue by ${-n} day${n===-1?'':'s'}`,cls:'over'};
}
function goalProgress(g){
  const st=g.subtasks||[];const done=st.filter(s=>s.done).length;
  return{done,total:st.length,pct:st.length?Math.round(done/st.length*100):0};
}
function fmtDeadline(v){
  if(!isValidDateKey(v))return '';
  const[y,m,d]=v.split('-').map(Number);
  return `${MONTHS[m-1].slice(0,3)} ${d}${y!==new Date().getFullYear()?', '+y:''}`;
}

function setGoalModalError(msg){const el=document.getElementById('gm-error');if(el)el.textContent=msg||'';}
function updateDeadlineHint(){
  const v=document.getElementById('gm-deadline')?.value,hint=document.getElementById('gm-deadline-hint');if(!hint)return;
  if(!v||!isValidDateKey(v)){hint.textContent='';return;}
  const c=goalCountdown({done:false,deadline:v});hint.textContent=c?c.label:'';hint.className='gm-hint '+(c?c.cls:'');
}
function renderGoalModalSteps(){
  const list=document.getElementById('gm-st-list');if(!list)return;
  list.innerHTML=_gmSteps.length?_gmSteps.map(s=>`<div class="gm-st-row" data-stid="${esc(s.id)}">
      <input type="checkbox" class="gm-st-chk" aria-label="Step done"${s.done?' checked':''}/>
      <input class="inp gm-st-inp" type="text" value="${esc(s.text)}" aria-label="Step"/>
      <button type="button" class="gm-st-del" title="Remove step" aria-label="Remove step">&#10005;</button>
    </div>`).join(''):'<div class="gm-st-empty">No steps yet. Steps show progress toward the goal.</div>';
  list.querySelectorAll('.gm-st-row').forEach(row=>{
    const s=_gmSteps.find(x=>x.id===row.dataset.stid);if(!s)return;
    row.querySelector('.gm-st-inp').oninput=e=>{s.text=e.target.value;};
    row.querySelector('.gm-st-chk').onchange=e=>{s.done=e.target.checked;};
    row.querySelector('.gm-st-del').onclick=()=>{_gmSteps=_gmSteps.filter(x=>x.id!==s.id);renderGoalModalSteps();};
  });
}
function addGoalModalStep(){
  const inp=document.getElementById('gm-st-new');const text=(inp?.value||'').trim();if(!text)return;
  _gmSteps.push({id:crypto.randomUUID(),text,done:false});inp.value='';renderGoalModalSteps();inp.focus();
}
function closeGoalModal(){S.editingGoalId=null;_gmOriginal=null;_gmSteps=[];setGoalModalError('');document.getElementById('goal-modal')?.classList.remove('open');}

function saveGoalFromModal(){
  const text=document.getElementById('gm-text').value.trim();
  if(!text){setGoalModalError('Give the goal a name.');document.getElementById('gm-text').focus();return;}
  const deadline=document.getElementById('gm-deadline').value||null;
  if(deadline&&!isValidDateKey(deadline)){setGoalModalError('That date is not valid. Pick a date from the calendar.');return;}
  const deadlineChanged=!_gmOriginal||(_gmOriginal.deadline||null)!==deadline;
  if(deadline&&deadlineChanged&&daysUntil(deadline)<0){setGoalModalError('The time limit is in the past. Pick today or a later date.');return;}
  const orig=_gmOriginal;
  const done=orig?!!document.getElementById('gm-done').checked:false;
  // Keep everything the goal already had; only change what the modal edits.
  const goal={...(orig||{}),id:orig?orig.id:crypto.randomUUID(),text,deadline,done,subtasks:orig?(S.goals.find(g=>g.id===orig.id)?.subtasks||[]):[]};
  saveGoal(goal);
  // Steps: remove deleted, save new or changed (goal row is saved first so new steps can reference it)
  const before=new Map((goal.subtasks||[]).map(s=>[s.id,s]));
  const steps=_gmSteps.map(s=>({...s,text:s.text.trim()})).filter(s=>s.text);
  const keep=new Set(steps.map(s=>s.id));
  before.forEach((s,id)=>{if(!keep.has(id))removeSubtask(goal.id,id);});
  steps.forEach(s=>{const b=before.get(s.id);if(!b||b.text!==s.text||!!b.done!==!!s.done)saveSubtask(goal.id,{id:s.id,text:s.text,done:!!s.done});});
  closeGoalModal();renderGoalsWidget();
}

let _goalModalBound=false;
function setupGoalModal(){
  if(_goalModalBound)return;_goalModalBound=true;
  document.getElementById('gm-save')?.addEventListener('click',saveGoalFromModal);
  document.getElementById('gm-cancel')?.addEventListener('click',closeGoalModal);
  document.getElementById('goal-modal')?.addEventListener('click',e=>{if(e.target===document.getElementById('goal-modal'))closeGoalModal();});
  document.getElementById('gm-text')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();saveGoalFromModal();}});
  document.getElementById('gm-deadline')?.addEventListener('input',()=>{setGoalModalError('');updateDeadlineHint();});
  document.getElementById('gm-st-add-btn')?.addEventListener('click',addGoalModalStep);
  document.getElementById('gm-st-new')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();addGoalModalStep();}});
  document.getElementById('goal-modal')?.addEventListener('keydown',e=>{if(e.key==='Escape')closeGoalModal();});
}

function openGoalModal(g){
  setupGoalModal();
  const modal=document.getElementById('goal-modal');
  document.getElementById('goal-modal-title').textContent=g?'Edit Goal':'Add Goal';
  document.getElementById('gm-text').value=g?g.text:'';
  document.getElementById('gm-deadline').value=g?.deadline||'';
  if(!g)document.getElementById('gm-deadline').min=todayKey;else document.getElementById('gm-deadline').removeAttribute('min');
  const doneRow=document.getElementById('gm-done-row');if(doneRow)doneRow.style.display=g?'flex':'none';
  const doneChk=document.getElementById('gm-done');if(doneChk)doneChk.checked=!!g?.done;
  S.editingGoalId=g?g.id:null;_gmOriginal=g?{...g}:null;
  _gmSteps=(g?.subtasks||[]).map(s=>({...s}));
  document.getElementById('gm-st-new').value='';
  setGoalModalError('');updateDeadlineHint();renderGoalModalSteps();
  modal.classList.add('open');
  setTimeout(()=>document.getElementById('gm-text').focus(),50);
}

function goalItemHTML(g){
  const cd=goalCountdown(g),pr=goalProgress(g),expired=goalExpired(g);
  return `<div class="goal-item${g.done?' done':''}${expired?' expired':''}" data-gid="${g.id}">
      <button type="button" class="goal-check" data-gcheck="${g.id}" role="checkbox" aria-checked="${g.done?'true':'false'}" title="${g.done?'Mark not done':'Mark complete'}">${g.done?'<svg width="10" height="10" viewBox="0 0 12 12"><polyline points="1,6 4,10 11,2" fill="none" stroke="var(--success)" stroke-width="2" stroke-linecap="round"/></svg>':''}</button>
      <div class="goal-body">
        <div class="goal-txt">${esc(g.text)}</div>
        <div class="goal-meta">
          ${cd?`<span class="goal-chip ${cd.cls}"${g.deadline?` title="Time limit: ${esc(fmtDeadline(g.deadline))}"`:''}>${expired?'&#9888; ':''}${cd.label}</span>`:''}
          ${g.deadline&&!g.done?`<span class="goal-due">${esc(fmtDeadline(g.deadline))}</span>`:''}
          ${pr.total?`<span class="goal-prog-lbl">${pr.done}/${pr.total} steps</span>`:''}
        </div>
        ${pr.total?`<div class="goal-prog" aria-label="${pr.pct}% of steps done"><div class="goal-prog-fill${pr.pct===100?' full':''}" style="width:${pr.pct}%"></div></div>`:''}
      </div>
      <div class="goal-acts">
        <button type="button" class="goal-act-btn edit-goal-btn" data-gid="${g.id}" title="Edit goal">&#9998;</button>
        <button type="button" class="goal-act-btn del del-goal-btn" data-gid="${g.id}" title="Delete goal">&#10005;</button>
      </div>
    </div>`;
}
function goalStepsHTML(g){
  return `<div class="subtask-list">
      ${(g.subtasks||[]).map(st=>`<div class="subtask-item${st.done?' st-done':''}" data-stid="${st.id}" data-pgid="${g.id}">
        <div class="subtask-check">${st.done?'<svg width="8" height="8" viewBox="0 0 12 12"><polyline points="1,6 4,10 11,2" fill="none" stroke="var(--success)" stroke-width="2.5" stroke-linecap="round"/></svg>':''}</div>
        <span>${esc(st.text)}</span>
        <button type="button" class="subtask-del" data-stdel="${st.id}" data-pgid="${g.id}" title="Remove step">&#10005;</button>
      </div>`).join('')}
      <div class="subtask-add-row">
        <input type="text" class="st-inp" data-gid="${g.id}" placeholder="Add a step..."/>
        <button type="button" class="subtask-add-btn st-add" data-gid="${g.id}">+ Add</button>
      </div>
    </div>`;
}

function renderGoalsWidget(){
  let el=document.getElementById('w-goals');
  if(!el){el=document.createElement('div');el.id='w-goals';el.className='widget';document.getElementById('planner-canvas').appendChild(el);}
  applyWidgetSize(el,'goals');
  const w=S.widgets.goals;
  const active=S.goals.filter(g=>!g.done).sort((a,b)=>(a.deadline||'9999')<(b.deadline||'9999')?-1:(a.deadline||'9999')>(b.deadline||'9999')?1:0);
  const done=S.goals.filter(g=>g.done);
  el.innerHTML=`
    <div class="widget-header"><div class="widget-title"><div class="dot"></div>Goals${active.length?` <span class="goal-count">${active.length}</span>`:''}</div><div class="widget-header-btns"><button class="widget-collapse">${w.collapsed?'+':'&#8722;'}</button></div></div>
    <div class="widget-body" style="${w.h?'overflow-y:auto;height:calc(100% - 42px);':''}">
      <button class="add-goal-trigger" id="add-goal-trigger">+ Add a goal...</button>
      <div>${S.goals.length===0?'<div class="empty">No goals yet. Add one and give it a time limit.</div>':''}
        ${active.map(g=>goalItemHTML(g)+goalStepsHTML(g)).join('')}
        ${!active.length&&done.length?'<div class="empty">All goals completed. Nice work.</div>':''}
      </div>
      ${done.length?`<div class="goals-done-section">
        <button type="button" class="goals-done-toggle" id="goals-done-toggle" aria-expanded="${_goalsShowDone}">${_goalsShowDone?'&#9662;':'&#9656;'} Completed (${done.length})</button>
        ${_goalsShowDone?`<div class="goals-done-list">${done.map(g=>goalItemHTML(g)).join('')}</div>`:''}
      </div>`:''}
    </div>
    <div class="resize-handle"></div>`;
  bindDraggable(el,'goals');bindResize(el,'goals');
  el.querySelector('.widget-collapse').onclick=()=>{S.widgets.goals.collapsed=!S.widgets.goals.collapsed;saveWidgets();renderGoalsWidget();};
  el.querySelector('#add-goal-trigger').onclick=()=>openGoalModal(null);
  el.querySelector('#goals-done-toggle')?.addEventListener('click',()=>{_goalsShowDone=!_goalsShowDone;try{localStorage.setItem('progrex_goals_show_done',_goalsShowDone?'1':'0');}catch(e){}renderGoalsWidget();});
  el.querySelectorAll('[data-gcheck]').forEach(b=>{b.onclick=e=>{e.stopPropagation();const goal=S.goals.find(x=>x.id===b.dataset.gcheck);if(!goal)return;saveGoal({...goal,done:!goal.done});renderGoalsWidget();};});
  el.querySelectorAll('.goal-item[data-gid] .goal-body').forEach(body=>{body.onclick=()=>{const g=S.goals.find(x=>x.id===body.closest('.goal-item').dataset.gid);if(g)openGoalModal(g);};});
  el.querySelectorAll('.edit-goal-btn').forEach(b=>{b.onclick=e=>{e.stopPropagation();openGoalModal(S.goals.find(x=>x.id===b.dataset.gid));};});
  el.querySelectorAll('.del-goal-btn').forEach(b=>{b.onclick=e=>{e.stopPropagation();const g=S.goals.find(x=>x.id===b.dataset.gid);if(!g)return;if(!confirm(`Delete the goal "${g.text}"? This can't be undone.`))return;removeGoal(b.dataset.gid);renderGoalsWidget();};});
  el.querySelectorAll('.subtask-check').forEach(chk=>{chk.onclick=e=>{e.stopPropagation();const item=chk.closest('.subtask-item');const goalId=item.dataset.pgid,stid=item.dataset.stid;const g=S.goals.find(x=>x.id===goalId);const st=(g?.subtasks||[]).find(s=>s.id===stid);if(st){saveSubtask(goalId,{...st,done:!st.done});renderGoalsWidget();}};});
  el.querySelectorAll('[data-stdel]').forEach(b=>{b.onclick=e=>{e.stopPropagation();removeSubtask(b.dataset.pgid,b.dataset.stdel);renderGoalsWidget();};});
  const addStep=(gid,inp)=>{const text=inp.value.trim();if(!text)return;saveSubtask(gid,{id:crypto.randomUUID(),text,done:false});renderGoalsWidget();el.querySelector(`.st-inp[data-gid="${gid}"]`)?.focus();};
  el.querySelectorAll('.st-add').forEach(btn=>{btn.onclick=e=>{e.stopPropagation();const gid=btn.dataset.gid;addStep(gid,el.querySelector(`.st-inp[data-gid="${gid}"]`));};});
  el.querySelectorAll('.st-inp').forEach(inp=>{inp.onkeydown=e=>{if(e.key!=='Enter')return;e.stopPropagation();addStep(inp.dataset.gid,inp);};});
}

// ── NOTES ─────────────────────────────────────────────────────────────────────
let _noteSearch='',_noteSaveTmr=null,_draggingNoteId=null;
let _noteSelectMode=false;const _noteSelected=new Set();

// HTML that came from storage or the clipboard is cleaned before it is shown.
const NOTE_ALLOWED_TAGS=new Set(['p','div','br','b','strong','i','em','u','s','strike','del','a','ul','ol','li','h1','h2','h3','h4','blockquote','hr','span','font','mark','code','pre','sub','sup']);
const NOTE_DROP_TAGS=new Set(['script','style','iframe','object','embed','link','meta','svg','math','img','video','audio','source','form','input','button','textarea','select','option','template','noscript','frame','frameset','base','canvas']);
const NOTE_STYLE_PROPS=['color','background-color','font-weight','font-style','text-decoration','text-align'];
function safeHref(h){h=(h||'').trim();return /^(https?:|mailto:)/i.test(h)?h:'';}
function sanitizeNoteHTML(html){
  const doc=new DOMParser().parseFromString(`<body>${html||''}</body>`,'text/html');
  const clean=node=>{
    [...node.childNodes].forEach(n=>{
      if(n.nodeType===8){n.remove();return;}           // comments
      if(n.nodeType!==1)return;                         // text stays
      const tag=n.tagName.toLowerCase();
      if(NOTE_DROP_TAGS.has(tag)){n.remove();return;}
      clean(n);
      if(!NOTE_ALLOWED_TAGS.has(tag)){n.replaceWith(...n.childNodes);return;}
      [...n.attributes].forEach(a=>{
        const name=a.name.toLowerCase();
        if(tag==='a'&&name==='href'){const h=safeHref(a.value);if(h)n.setAttribute('href',h);else n.removeAttribute('href');return;}
        if(tag==='ul'&&name==='class'){if(/\bchecklist\b/.test(a.value))n.setAttribute('class','checklist');else n.removeAttribute('class');return;}
        if(tag==='li'&&name==='data-checked'){n.setAttribute('data-checked',a.value==='true'?'true':'false');return;}
        if(tag==='font'&&name==='color'&&/^#?[0-9a-z]+$/i.test(a.value))return;
        if(tag==='font'&&name==='size'&&/^[1-7]$/.test(a.value))return;
        if(name==='style'){
          const kept=[];
          a.value.split(';').forEach(decl=>{const i=decl.indexOf(':');if(i<0)return;const prop=decl.slice(0,i).trim().toLowerCase(),val=decl.slice(i+1).trim();
            if(NOTE_STYLE_PROPS.includes(prop)&&/^[#(),.%\w\s-]+$/.test(val)&&!/url|expression/i.test(val))kept.push(`${prop}:${val}`);});
          if(kept.length)n.setAttribute('style',kept.join(';'));else n.removeAttribute('style');return;
        }
        n.removeAttribute(a.name);                      // on*, src, id, class, etc.
      });
      if(tag==='a'){n.setAttribute('target','_blank');n.setAttribute('rel','noopener noreferrer');}
    });
  };
  clean(doc.body);
  return doc.body.innerHTML;
}
// Plain text of a note's HTML, without running anything in it.
function stripHTML(html){const d=new DOMParser().parseFromString(`<body>${html||''}</body>`,'text/html');return d.body.textContent||'';}

function renderNotes(){
  applyNotesLayout();renderNotesList();renderNoteEditor();
  document.getElementById('notes-search').oninput=e=>{_noteSearch=e.target.value;renderNotesList();};
  document.getElementById('notes-search').value=_noteSearch;
  document.getElementById('new-note-btn').onclick=()=>{exitNoteSelect();const n={id:crypto.randomUUID(),title:'Untitled',body:'',groupId:null,updatedAt:new Date().toISOString()};saveNote(n);S.activeNoteId=n.id;renderNotesList();renderNoteEditor();document.getElementById('note-title-inp')?.select();};
  document.getElementById('new-group-btn').onclick=()=>{const g={id:crypto.randomUUID(),name:'New Group'};saveNoteGroup(g);renderNotesList();};
  document.getElementById('layout-two').onclick=()=>{S.notesLayout='two';saveLocal();applyNotesLayout();};
  document.getElementById('layout-one').onclick=()=>{S.notesLayout='one';saveLocal();applyNotesLayout();};
}

function applyNotesLayout(){
  const sidebar=document.getElementById('notes-sidebar');
  document.getElementById('layout-two')?.classList.toggle('active',S.notesLayout==='two');
  document.getElementById('layout-one')?.classList.toggle('active',S.notesLayout==='one');
  sidebar?.classList.toggle('hidden',S.notesLayout==='one');
}

// Delete one or more notes after one confirmation. Returns true if deleted.
function deleteNotes(ids){
  ids=ids.filter(id=>S.notes.some(n=>n.id===id));if(!ids.length)return false;
  const msg=ids.length===1?`Delete "${S.notes.find(n=>n.id===ids[0])?.title||'Untitled'}"? This can't be undone.`:`Delete ${ids.length} notes? This can't be undone.`;
  if(!confirm(msg))return false;
  ids.forEach(id=>{removeNote(id);_noteSelected.delete(id);});
  if(!S.notes.some(n=>n.id===S.activeNoteId)){
    const next=[...S.notes].sort((a,b)=>new Date(b.updatedAt)-new Date(a.updatedAt))[0];
    S.activeNoteId=next?next.id:null;
  }
  saveLocal();showSyncStatus(ids.length===1?'Note deleted':`${ids.length} notes deleted`);
  return true;
}
function exitNoteSelect(){_noteSelectMode=false;_noteSelected.clear();}
function renderNoteSelectBar(){
  const bar=document.getElementById('notes-select-bar');if(!bar)return;
  if(!S.notes.length){bar.innerHTML='';return;}
  bar.innerHTML=_noteSelectMode
    ?`<span class="nsb-count">${_noteSelected.size} selected</span><button type="button" class="nsb-btn danger" id="nsb-delete"${_noteSelected.size?'':' disabled'}>Delete</button><button type="button" class="nsb-btn" id="nsb-cancel">Cancel</button>`
    :`<button type="button" class="nsb-btn" id="nsb-select">Select notes</button>`;
  bar.querySelector('#nsb-select')?.addEventListener('click',()=>{_noteSelectMode=true;renderNotesList();});
  bar.querySelector('#nsb-cancel')?.addEventListener('click',()=>{exitNoteSelect();renderNotesList();});
  bar.querySelector('#nsb-delete')?.addEventListener('click',()=>{if(deleteNotes([..._noteSelected])){exitNoteSelect();renderNotesList();renderNoteEditor();}});
}

function renderNotesList(){
  const container=document.getElementById('notes-groups-list');if(!container)return;
  renderNoteSelectBar();
  renderNoteGroupSelect();
  let notes=[...S.notes];
  if(_noteSearch){const q=_noteSearch.toLowerCase();notes=notes.filter(n=>(n.title||'').toLowerCase().includes(q)||stripHTML(n.body||'').toLowerCase().includes(q));}
  notes.sort((a,b)=>new Date(b.updatedAt)-new Date(a.updatedAt));
  const ungrouped=notes.filter(n=>!n.groupId);
  let html=dropZoneHTML(null,'top')+ungrouped.map(n=>noteItemHTML(n)).join('')+dropZoneHTML(null,'bottom');
  S.noteGroups.forEach(g=>{
    html+=`<div class="note-group-section"><div class="note-group-header"><span class="note-group-name-lbl" data-gid="${g.id}">${esc(g.name)}</span><button class="notes-group-edit-btn" data-gedit="${g.id}">&#9998;</button></div>`;
    html+=dropZoneHTML(g.id,'top');
    const gnotes=notes.filter(n=>n.groupId===g.id);
    html+=gnotes.length?gnotes.map(n=>noteItemHTML(n)).join(''):'<div style="font-size:11px;color:var(--text3);padding:3px 10px 5px;">Empty</div>';
    html+=dropZoneHTML(g.id,'bottom')+'</div>';
  });
  container.innerHTML=html;
  container.classList.toggle('selecting',_noteSelectMode);
  container.querySelectorAll('.note-list-item[data-nid]').forEach(item=>{
    const nid=item.dataset.nid;
    item.onclick=e=>{
      if(e.target.closest('.note-item-del'))return;
      if(_noteSelectMode){if(_noteSelected.has(nid))_noteSelected.delete(nid);else _noteSelected.add(nid);renderNotesList();return;}
      S.activeNoteId=nid;saveLocal();renderNoteEditor();container.querySelectorAll('.note-list-item').forEach(x=>x.classList.toggle('active',x.dataset.nid===S.activeNoteId));
    };
    item.querySelector('.note-item-del')?.addEventListener('click',e=>{e.stopPropagation();if(deleteNotes([nid])){renderNotesList();renderNoteEditor();}});
    // Long-press on touch screens starts selecting with this note picked
    let lpTimer=null;
    item.addEventListener('touchstart',()=>{lpTimer=setTimeout(()=>{lpTimer=null;_noteSelectMode=true;_noteSelected.add(nid);renderNotesList();},550);},{passive:true});
    ['touchend','touchmove','touchcancel'].forEach(ev=>item.addEventListener(ev,()=>{if(lpTimer){clearTimeout(lpTimer);lpTimer=null;}},{passive:true}));
    item.addEventListener('dragstart',e=>{if(_noteSelectMode){e.preventDefault();return;}_draggingNoteId=nid;item.classList.add('dragging-note');e.dataTransfer.effectAllowed='move';});
    item.addEventListener('dragend',()=>{_draggingNoteId=null;item.classList.remove('dragging-note');container.querySelectorAll('.note-drop-zone').forEach(z=>z.classList.remove('drag-over'));});
  });
  container.querySelectorAll('.note-drop-zone').forEach(zone=>{
    zone.addEventListener('dragover',e=>{e.preventDefault();zone.classList.add('drag-over');});
    zone.addEventListener('dragleave',()=>zone.classList.remove('drag-over'));
    zone.addEventListener('drop',e=>{
      e.preventDefault();zone.classList.remove('drag-over');if(!_draggingNoteId)return;
      const gid=zone.dataset.gid==='null'?null:zone.dataset.gid;
      const note=S.notes.find(n=>n.id===_draggingNoteId);
      if(note){const updated={...note,groupId:gid,updatedAt:new Date().toISOString()};saveNote(updated);renderNotesList();}
    });
  });
  container.querySelectorAll('[data-gedit]').forEach(btn=>{
    btn.onclick=e=>{
      e.stopPropagation();const gid=btn.dataset.gedit;
      const nameEl=container.querySelector(`.note-group-name-lbl[data-gid="${gid}"]`);
      const g=S.noteGroups.find(x=>x.id===gid);if(!g||!nameEl)return;
      const inp=document.createElement('input');inp.className='notes-group-name-input';inp.value=g.name;
      nameEl.replaceWith(inp);inp.focus();inp.select();
      const commit=()=>{g.name=inp.value.trim()||g.name;saveNoteGroup(g);renderNotesList();};
      inp.onblur=commit;inp.onkeydown=e=>{if(e.key==='Enter')commit();if(e.key==='Escape'){saveLocal();renderNotesList();}};
    };
  });
}

function dropZoneHTML(gid,pos){return`<div class="note-drop-zone" data-gid="${gid}" data-pos="${pos}" style="margin:2px 4px;"></div>`;}
function noteItemHTML(n){
  const sel=_noteSelected.has(n.id);
  const preview=stripHTML(n.body||'').slice(0,55);
  return`<div class="note-list-item${S.activeNoteId===n.id&&!_noteSelectMode?' active':''}${sel?' selected':''}" data-nid="${n.id}" draggable="${_noteSelectMode?'false':'true'}">
    ${_noteSelectMode?`<span class="note-item-chk${sel?' on':''}" aria-hidden="true">${sel?'&#10003;':''}</span>`:''}
    <div class="note-item-main"><div class="note-list-title">${esc(n.title||'Untitled')}</div><div class="note-list-preview">${preview?esc(preview):'No content'}</div><div class="note-list-date">${new Date(n.updatedAt).toLocaleDateString()}</div></div>
    ${_noteSelectMode?'':`<button type="button" class="note-item-del" title="Delete note" aria-label="Delete note">&#128465;</button>`}
  </div>`;
}

// The open note's group menu. Redrawn with the list, so new, renamed and
// dragged-into groups show up right away.
function renderNoteGroupSelect(){
  const sel=document.getElementById('note-group-sel'),note=S.notes.find(n=>n.id===S.activeNoteId);if(!sel||!note)return;
  sel.innerHTML=`<option value="">No group</option>${S.noteGroups.map(g=>`<option value="${g.id}"${note.groupId===g.id?' selected':''}>${esc(g.name)}</option>`).join('')}`;
}

function renderNoteEditor(){
  const emptyState=document.getElementById('note-empty-state'),editorWrap=document.getElementById('note-editor-wrap');if(!editorWrap)return;
  const note=S.notes.find(n=>n.id===S.activeNoteId);
  if(!note){emptyState.style.display='flex';editorWrap.classList.remove('open');return;}
  emptyState.style.display='none';editorWrap.classList.add('open');
  const titleInp=document.getElementById('note-title-inp'),content=document.getElementById('note-content'),groupSel=document.getElementById('note-group-sel');
  if(!content)return;
  titleInp.value=note.title||'';content.innerHTML=sanitizeNoteHTML(note.body||'');
  updateNoteCharCount(note);
  renderNoteGroupSelect();
  groupSel.onchange=()=>{const n=S.notes.find(x=>x.id===S.activeNoteId);if(!n)return;saveNote({...n,groupId:groupSel.value||null,updatedAt:new Date().toISOString()});renderNotesList();};
  titleInp.oninput=()=>{const n=S.notes.find(x=>x.id===S.activeNoteId);if(!n)return;saveNote({...n,title:titleInp.value,updatedAt:new Date().toISOString()});clearTimeout(_noteSaveTmr);_noteSaveTmr=setTimeout(()=>renderNotesList(),400);};
  content.oninput=saveNoteContent;
  document.getElementById('note-del-btn').onclick=()=>{if(deleteNotes([S.activeNoteId])){renderNotesList();renderNoteEditor();}};
  setupRichText();
}
function saveNoteContent(){
  const content=document.getElementById('note-content');
  const n=S.notes.find(x=>x.id===S.activeNoteId);if(!n||!content)return;
  if(stripHTML(content.innerHTML).length>NOTE_CHAR_LIMIT){content.innerHTML=sanitizeNoteHTML(n.body);showSyncStatus(`Notes are limited to ${NOTE_CHAR_LIMIT.toLocaleString()} characters`);return;}
  saveNote({...n,body:content.innerHTML,updatedAt:new Date().toISOString()});
  updateNoteCharCount(S.notes.find(x=>x.id===S.activeNoteId));
  clearTimeout(_noteSaveTmr);_noteSaveTmr=setTimeout(()=>renderNotesList(),600);
}

function updateNoteCharCount(n){const charCount=document.getElementById('note-char-count');if(!charCount||!n)return;const len=stripHTML(n.body||'').length;charCount.textContent=`${len} / ${NOTE_CHAR_LIMIT.toLocaleString()}`;charCount.style.color=len>NOTE_CHAR_LIMIT*0.9?'var(--danger)':'var(--text3)';}

// ── NOTE EDITOR TOOLBAR ───────────────────────────────────────────────────────
const RTE_TOOLS=[
  {id:'format',label:'Headings'},{id:'bold',label:'Bold'},{id:'italic',label:'Italic'},{id:'underline',label:'Underline'},
  {id:'strike',label:'Strikethrough'},{id:'bullets',label:'Bulleted list'},{id:'numbers',label:'Numbered list'},
  {id:'checklist',label:'Checklist'},{id:'color',label:'Text color'},{id:'highlight',label:'Highlight'},
  {id:'link',label:'Link'},{id:'quote',label:'Quote'},{id:'divider',label:'Divider'},{id:'align',label:'Alignment'},
  {id:'indent',label:'Indent'},{id:'size',label:'Font size'},{id:'undo',label:'Undo and redo'},{id:'clear',label:'Clear formatting'},
];
const RTE_DEFAULT_HIDDEN=['divider','align','indent','size'];
const RTE_TEXT_COLORS=['#2B2420','#6b7280','#dc2626','#ea580c','#ca8a04','#16a34a','#2563eb','#7c3aed','#db2777'];
const RTE_HL_COLORS=['#fef08a','#bbf7d0','#bfdbfe','#fbcfe8','#fed7aa','#e9d5ff','#e5e7eb'];
function getRteHidden(){
  if(Array.isArray(S.rteHidden))return S.rteHidden;
  try{const v=JSON.parse(localStorage.getItem('progrex_rte_hidden')||'null');if(Array.isArray(v))return v;}catch(e){}
  return RTE_DEFAULT_HIDDEN;
}
function setRteHidden(list){S.rteHidden=list;saveLocal();try{localStorage.setItem('progrex_rte_hidden',JSON.stringify(list));}catch(e){}}
function applyRteTools(){
  const hidden=new Set(getRteHidden());
  document.querySelectorAll('#rte-toolbar .rte-group[data-tool]').forEach(g=>{g.hidden=hidden.has(g.dataset.tool);});
}

let _rteRange=null,_rteBound=false;
function rteContent(){return document.getElementById('note-content');}
function rteSaveSel(){const c=rteContent(),sel=window.getSelection();if(c&&sel&&sel.rangeCount&&c.contains(sel.anchorNode))_rteRange=sel.getRangeAt(0).cloneRange();}
function rteRestoreSel(){const c=rteContent();if(!c)return;c.focus();if(_rteRange){const sel=window.getSelection();sel.removeAllRanges();sel.addRange(_rteRange);}}
function rteExec(cmd,val){rteRestoreSel();document.execCommand(cmd,false,val===undefined?null:val);rteSaveSel();saveNoteContent();updateRteState();}
function closeRtePops(except){document.querySelectorAll('.rte-pop.open').forEach(p=>{if(p!==except)p.classList.remove('open');});}
function updateRteState(){
  document.querySelectorAll('#rte-toolbar .rte-btn[data-cmd]').forEach(b=>{let on=false;try{on=document.queryCommandState(b.dataset.cmd);}catch(e){}b.classList.toggle('active',!!on);});
  const fmt=document.getElementById('rte-format');
  if(fmt){let v='';try{v=(document.queryCommandValue('formatBlock')||'').toLowerCase().replace(/[<>]/g,'');}catch(e){}fmt.value=['h1','h2','h3'].includes(v)?v:'p';}
  const li=rteClosest('li');document.getElementById('rte-checklist')?.classList.toggle('active',!!(li&&li.parentElement?.classList.contains('checklist')));
}
function rteClosest(tag){
  const c=rteContent(),sel=window.getSelection();if(!c||!sel||!sel.rangeCount)return null;
  let n=sel.anchorNode;while(n&&n!==c){if(n.nodeType===1&&n.tagName.toLowerCase()===tag)return n;n=n.parentNode;}return null;
}
function toggleChecklist(){
  rteRestoreSel();
  const li=rteClosest('li');const list=li?.parentElement;
  if(list&&list.tagName.toLowerCase()==='ul'&&list.classList.contains('checklist')){
    list.classList.remove('checklist');if(!list.getAttribute('class'))list.removeAttribute('class');
    list.querySelectorAll(':scope > li').forEach(x=>x.removeAttribute('data-checked'));
  }else{
    if(!list||list.tagName.toLowerCase()!=='ul')document.execCommand('insertUnorderedList');
    const ul=rteClosest('ul');
    if(ul){ul.classList.add('checklist');ul.querySelectorAll(':scope > li').forEach(x=>{if(x.getAttribute('data-checked')!=='true')x.setAttribute('data-checked','false');});}
  }
  rteSaveSel();saveNoteContent();updateRteState();
}
function buildSwatches(popId,barId,colors,cmd){
  const pop=document.getElementById(popId),bar=document.getElementById(barId);if(!pop)return;
  pop.innerHTML=`<div class="rte-swatches">${colors.map(c=>`<button type="button" class="rte-swatch" data-color="${c}" style="background:${c}" title="${c}" aria-label="${c}"></button>`).join('')}</div>
    <label class="rte-custom-color">Custom <input type="color" value="${colors[0]}"/></label>
    ${cmd==='hiliteColor'?'<button type="button" class="rte-pop-link" data-color="transparent">Remove highlight</button>':''}`;
  const apply=c=>{rteExec(cmd,c);if(bar&&c!=='transparent')bar.style.background=c;pop.classList.remove('open');};
  pop.querySelectorAll('[data-color]').forEach(b=>{b.onmousedown=e=>e.preventDefault();b.onclick=()=>apply(b.dataset.color);});
  const inp=pop.querySelector('input[type=color]');inp.onchange=()=>apply(inp.value);
  if(bar)bar.style.background=cmd==='hiliteColor'?colors[0]:colors[2];
}
function renderRteCustomizer(){
  const pop=document.getElementById('rte-custom-pop');if(!pop)return;
  const hidden=new Set(getRteHidden());
  pop.innerHTML=`<div class="rte-pop-title">Show in toolbar</div>
    ${RTE_TOOLS.map(t=>`<label class="rte-custom-row"><input type="checkbox" data-tool="${t.id}"${hidden.has(t.id)?'':' checked'}/> ${esc(t.label)}</label>`).join('')}
    <button type="button" class="rte-pop-link" id="rte-custom-reset">Reset to default</button>`;
  pop.querySelectorAll('input[data-tool]').forEach(chk=>{chk.onchange=()=>{const h=new Set(getRteHidden());if(chk.checked)h.delete(chk.dataset.tool);else h.add(chk.dataset.tool);setRteHidden([...h]);applyRteTools();};});
  pop.querySelector('#rte-custom-reset').onclick=()=>{setRteHidden([...RTE_DEFAULT_HIDDEN]);applyRteTools();renderRteCustomizer();};
}
function promptLink(){
  rteSaveSel();
  let url=prompt('Link address:','https://');if(!url)return;url=url.trim();
  if(!/^[a-z][a-z0-9+.-]*:/i.test(url))url='https://'+url;
  if(!safeHref(url)){alert('Only web (https://) and email (mailto:) links are allowed.');return;}
  rteExec('createLink',url);
  const a=rteClosest('a');if(a){a.setAttribute('target','_blank');a.setAttribute('rel','noopener noreferrer');saveNoteContent();}
}

function setupRichText(){
  applyRteTools();
  if(_rteBound)return;_rteBound=true;           // bind once; the editor element is reused
  const content=rteContent();if(!content)return;
  const tb=document.getElementById('rte-toolbar');
  // Buttons must not steal the text selection
  tb?.querySelectorAll('button').forEach(b=>b.addEventListener('mousedown',e=>e.preventDefault()));
  tb?.querySelectorAll('.rte-btn[data-cmd]').forEach(btn=>{btn.onclick=()=>rteExec(btn.dataset.cmd);});
  document.getElementById('rte-undo').onclick=()=>rteExec('undo');
  document.getElementById('rte-redo').onclick=()=>rteExec('redo');
  document.getElementById('rte-clear').onclick=()=>{rteExec('removeFormat');rteExec('unlink');};
  document.getElementById('rte-checklist').onclick=toggleChecklist;
  document.getElementById('rte-quote').onclick=()=>{const q=rteClosest('blockquote');rteExec('formatBlock',q?'<p>':'<blockquote>');};
  document.getElementById('rte-link').onclick=promptLink;
  document.getElementById('rte-format').onchange=function(){rteExec('formatBlock','<'+this.value+'>');};
  document.getElementById('rte-size').onchange=function(){rteExec('fontSize',this.value);};
  buildSwatches('rte-color-pop','rte-color-bar',RTE_TEXT_COLORS,'foreColor');
  buildSwatches('rte-hl-pop','rte-hl-bar',RTE_HL_COLORS,'hiliteColor');
  const popToggle=(btnId,popId,onOpen)=>{const btn=document.getElementById(btnId),pop=document.getElementById(popId);if(!btn||!pop)return;
    btn.onclick=e=>{e.stopPropagation();const open=!pop.classList.contains('open');closeRtePops();if(open){onOpen?.();pop.classList.add('open');}};
    pop.addEventListener('click',e=>e.stopPropagation());};
  popToggle('rte-color-btn','rte-color-pop');
  popToggle('rte-hl-btn','rte-hl-pop');
  popToggle('rte-custom-btn','rte-custom-pop',renderRteCustomizer);
  popToggle('note-export-btn','note-export-pop');
  document.querySelectorAll('#note-export-pop [data-export]').forEach(b=>{b.onclick=()=>{document.getElementById('note-export-pop').classList.remove('open');exportActiveNote(b.dataset.export);};});
  document.addEventListener('click',()=>closeRtePops());
  // Selection tracking + toolbar state
  document.addEventListener('selectionchange',()=>{const sel=window.getSelection();if(sel&&sel.rangeCount&&content.contains(sel.anchorNode)){rteSaveSel();updateRteState();}});
  // Paste: keep formatting but strip anything unsafe
  content.addEventListener('paste',e=>{
    const cd=e.clipboardData;if(!cd)return;e.preventDefault();
    const html=cd.getData('text/html');
    if(html)document.execCommand('insertHTML',false,sanitizeNoteHTML(html));
    else document.execCommand('insertText',false,cd.getData('text/plain'));
    saveNoteContent();
  });
  // Drops of HTML from other pages go through the same cleaner
  content.addEventListener('drop',e=>{const html=e.dataTransfer?.getData('text/html');if(!html)return;e.preventDefault();document.execCommand('insertHTML',false,sanitizeNoteHTML(html));saveNoteContent();});
  // Checklist: click the box to tick; new items start unticked
  content.addEventListener('click',e=>{
    const li=e.target.closest&&e.target.closest('li');if(!li||!li.parentElement?.classList.contains('checklist'))return;
    if(e.clientX-li.getBoundingClientRect().left>24)return;
    li.setAttribute('data-checked',li.getAttribute('data-checked')==='true'?'false':'true');saveNoteContent();
  });
  content.addEventListener('keydown',e=>{
    if(e.key==='Enter')setTimeout(()=>{const li=rteClosest('li');if(li&&li.parentElement?.classList.contains('checklist')&&!li.textContent.trim()){li.setAttribute('data-checked','false');saveNoteContent();}},0);
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();promptLink();}
  });
  // Floating toolbar on text selection
  const ft=document.getElementById('floating-toolbar');
  ft?.querySelectorAll('button').forEach(b=>b.addEventListener('mousedown',e=>e.preventDefault()));
  ft?.querySelectorAll('.ft-btn[data-cmd]').forEach(btn=>{btn.onclick=()=>rteExec(btn.dataset.cmd);});
  document.getElementById('ft-link')?.addEventListener('click',promptLink);
  content.addEventListener('mouseup',()=>setTimeout(showFloatingToolbar,10));
  content.addEventListener('keyup',e=>{if(e.shiftKey)setTimeout(showFloatingToolbar,10);});
  document.addEventListener('mousedown',e=>{if(ft&&!ft.contains(e.target))ft.classList.remove('visible');});
}

function showFloatingToolbar(){
  const ft=document.getElementById('floating-toolbar');
  const sel=window.getSelection();
  if(!sel||sel.isCollapsed||!sel.rangeCount||!rteContent()?.contains(sel.anchorNode)){ft?.classList.remove('visible');return;}
  const rect=sel.getRangeAt(0).getBoundingClientRect();
  if(rect.width===0){ft?.classList.remove('visible');return;}
  ft.classList.add('visible');
  ft.style.left=Math.max(50,rect.left+rect.width/2)+'px';
  ft.style.top=Math.max(10,rect.top-44)+'px';
}

// ── NOTE EXPORT ───────────────────────────────────────────────────────────────
// A note's HTML becomes a list of blocks that each exporter turns into its format.
// block = {type:'p'|'h1'|'h2'|'h3'|'li'|'quote'|'hr', level, ordered, index, checked, runs:[{text,b,i,u,s,href}]}
function noteToBlocks(html){
  const doc=new DOMParser().parseFromString(`<body>${sanitizeNoteHTML(html||'')}</body>`,'text/html');
  const blocks=[];let cur=null;
  const flush=()=>{
    if(cur){
      const r=cur.runs;if(r.length){r[0].text=r[0].text.replace(/^\s+/,'');r[r.length-1].text=r[r.length-1].text.replace(/\s+$/,'');}
      cur.runs=r.filter(x=>x.text);
      if(cur.runs.length||cur.type==='li')blocks.push(cur);
    }
    cur=null;
  };
  const ensure=ctx=>{if(!cur)cur={type:ctx.type||'p',level:ctx.level||0,ordered:!!ctx.ordered,index:ctx.index||0,checked:ctx.checked,runs:[]};return cur;};
  const walk=(node,fmt,ctx)=>{
    node.childNodes.forEach(n=>{
      if(n.nodeType===3){const t=n.nodeValue.replace(/\s+/g,' ');if(t&&(t!==' '||cur))ensure(ctx).runs.push({text:t,...fmt});return;}
      if(n.nodeType!==1)return;
      const tag=n.tagName.toLowerCase();
      if(tag==='br'){ensure(ctx);flush();return;}
      if(tag==='hr'){flush();blocks.push({type:'hr',runs:[]});return;}
      if(/^h[1-6]$/.test(tag)){flush();walk(n,fmt,{...ctx,type:'h'+Math.min(3,+tag[1])});flush();return;}
      if(tag==='blockquote'){flush();walk(n,fmt,{...ctx,type:'quote'});flush();return;}
      if(tag==='ul'||tag==='ol'){
        flush();const check=tag==='ul'&&n.classList.contains('checklist');const level=ctx.listLevel||0;let i=0;
        [...n.children].forEach(li=>{if(li.tagName.toLowerCase()!=='li')return;i++;
          walk(li,fmt,{type:'li',level,listLevel:level+1,ordered:tag==='ol',index:i,checked:check?li.getAttribute('data-checked')==='true':undefined});flush();});
        return;
      }
      if(tag==='p'||tag==='div'||tag==='li'||tag==='pre'){flush();walk(n,fmt,(ctx.type==='li'||ctx.type==='quote')?ctx:{...ctx,type:'p'});flush();return;}
      const f={...fmt};const st=(n.getAttribute('style')||'').toLowerCase();
      if(tag==='b'||tag==='strong'||/font-weight:\s*(bold|[6-9]00)/.test(st))f.b=true;
      if(tag==='i'||tag==='em'||/font-style:\s*italic/.test(st))f.i=true;
      if(tag==='u'||/underline/.test(st))f.u=true;
      if(tag==='s'||tag==='strike'||tag==='del'||/line-through/.test(st))f.s=true;
      if(tag==='a'){const h=safeHref(n.getAttribute('href'));if(h)f.href=h;}
      walk(n,f,ctx);
    });
  };
  walk(doc.body,{},{type:'p'});flush();
  return blocks;
}

function mdEscape(t){return t.replace(/([\\`*_[\]#~|<>])/g,'\\$1');}
function runsToMarkdown(runs){
  return runs.map(r=>{
    const m=r.text.match(/^(\s*)([\s\S]*?)(\s*)$/);let [,lead,body,trail]=m;if(!body)return r.text;
    body=mdEscape(body);
    if(r.href)body=`[${body}](${r.href.replace(/[()]/g,c=>encodeURIComponent(c))})`;
    if(r.s)body=`~~${body}~~`;
    if(r.i)body=`*${body}*`;
    if(r.b)body=`**${body}**`;
    return lead+body+trail;
  }).join('');
}
function blocksToMarkdown(blocks,title){
  const out=[];if(title)out.push(`# ${mdEscape(title)}`);
  let prevLi=false;
  blocks.forEach(b=>{
    let line;
    if(b.type==='hr')line='---';
    else if(b.type==='h1')line='# '+runsToMarkdown(b.runs);
    else if(b.type==='h2')line='## '+runsToMarkdown(b.runs);
    else if(b.type==='h3')line='### '+runsToMarkdown(b.runs);
    else if(b.type==='quote')line='> '+runsToMarkdown(b.runs);
    else if(b.type==='li'){
      const marker=b.checked!==undefined?`- [${b.checked?'x':' '}] `:b.ordered?`${b.index}. `:'- ';
      line='    '.repeat(b.level)+marker+runsToMarkdown(b.runs);
    }else line=runsToMarkdown(b.runs);
    const isLi=b.type==='li';
    if(out.length)out.push(isLi&&prevLi?'\n':'\n\n');
    out.push(line);prevLi=isLi;
  });
  return out.join('')+'\n';
}

const _scriptLoads={};
// integrity: Subresource Integrity hash — the browser refuses the file if the CDN
// ever serves different bytes than the ones we checked.
function loadScriptOnce(src,integrity){
  if(!_scriptLoads[src])_scriptLoads[src]=new Promise((res,rej)=>{const s=document.createElement('script');s.src=src;s.async=true;if(integrity){s.integrity=integrity;s.crossOrigin='anonymous';}s.onload=()=>res();s.onerror=()=>{delete _scriptLoads[src];rej(new Error('Could not load '+src));};document.head.appendChild(s);});
  return _scriptLoads[src];
}
const DOCX_URL='https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js';
const DOCX_SRI='sha384-4xaIisuLEy2lo2HkB2C4rEf7v8jbTb2kuogX6TkuEt9feTWKBSFSOzsqNNbV+sKh';
const JSPDF_URL='https://cdnjs.cloudflare.com/ajax/libs/jspdf/3.0.4/jspdf.umd.min.js';
const JSPDF_SRI='sha384-5D+9rOA7QhIVVlbglgjfeZ3vcuDz3a+TTrJbV3qiZqHpkTOTowdlTqQXF8E8pw/j';

function exportFileName(title,ext){const base=(title||'Untitled').replace(/[\\/:*?"<>|\x00-\x1f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,80)||'Untitled';return `${base}.${ext}`;}
function downloadBlob(blob,name){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}

async function exportActiveNote(kind){
  const n=S.notes.find(x=>x.id===S.activeNoteId);if(!n)return;
  const title=n.title||'Untitled';const blocks=noteToBlocks(n.body||'');
  try{
    if(kind==='md'){downloadBlob(new Blob([blocksToMarkdown(blocks,title)],{type:'text/markdown;charset=utf-8'}),exportFileName(title,'md'));}
    else if(kind==='docx'){showSyncStatus('Preparing Word file...');await loadScriptOnce(DOCX_URL,DOCX_SRI);downloadBlob(await blocksToDocx(blocks,title),exportFileName(title,'docx'));}
    else if(kind==='pdf'){showSyncStatus('Preparing PDF...');await loadScriptOnce(JSPDF_URL,JSPDF_SRI);downloadBlob(blocksToPdf(blocks,title),exportFileName(title,'pdf'));}
    showSyncStatus('Exported ✓');
  }catch(err){console.error(err);showSyncStatus('Export failed — check your connection and try again');}
}

async function blocksToDocx(blocks,title){
  const D=window.docx;
  const runs=rs=>rs.map(r=>{
    const tr=new D.TextRun({text:r.text,bold:!!r.b,italics:!!r.i,underline:r.u?{}:undefined,strike:!!r.s,style:r.href?'Hyperlink':undefined});
    return r.href?new D.ExternalHyperlink({link:r.href,children:[tr]}):tr;
  });
  const paras=[new D.Paragraph({heading:D.HeadingLevel.TITLE,children:[new D.TextRun(title)]})];
  blocks.forEach(b=>{
    if(b.type==='hr'){paras.push(new D.Paragraph({border:{bottom:{style:D.BorderStyle.SINGLE,size:6,color:'999999',space:1}},children:[]}));return;}
    if(b.type==='h1'||b.type==='h2'||b.type==='h3'){paras.push(new D.Paragraph({heading:D.HeadingLevel['HEADING_'+b.type[1]],children:runs(b.runs)}));return;}
    if(b.type==='quote'){paras.push(new D.Paragraph({indent:{left:480},border:{left:{style:D.BorderStyle.SINGLE,size:12,color:'BBBBBB',space:8}},children:runs(b.runs)}));return;}
    if(b.type==='li'){
      if(b.checked!==undefined){paras.push(new D.Paragraph({indent:{left:360*(b.level+1)},children:[new D.TextRun((b.checked?'☑':'☐')+' '),...runs(b.runs)]}));return;}
      if(b.ordered){paras.push(new D.Paragraph({numbering:{reference:'note-numbers',level:Math.min(b.level,8)},children:runs(b.runs)}));return;}
      paras.push(new D.Paragraph({bullet:{level:Math.min(b.level,8)},children:runs(b.runs)}));return;
    }
    paras.push(new D.Paragraph({children:runs(b.runs)}));
  });
  const doc=new D.Document({
    creator:'Progrex',title,
    numbering:{config:[{reference:'note-numbers',levels:Array.from({length:9},(_,l)=>({level:l,format:D.LevelFormat.DECIMAL,text:`%${l+1}.`,alignment:D.AlignmentType.START,style:{paragraph:{indent:{left:720*(l+1),hanging:360}}}}))}]},
    sections:[{children:paras}],
  });
  return D.Packer.toBlob(doc);
}

// Simple text-layout PDF (built-in fonts cover Latin text; other scripts may not render)
function pdfSafe(t){return t.replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-').replace(/…/g,'...').replace(/[^\x09\x0a\x0d\x20-\x7e -ÿ•]/g,'?');}
function blocksToPdf(blocks,title){
  const {jsPDF}=window.jspdf;const pdf=new jsPDF({unit:'pt',format:'letter'});
  const W=pdf.internal.pageSize.getWidth(),H=pdf.internal.pageSize.getHeight(),M=56;let y=M;
  const style=r=>r.b&&r.i?'bolditalic':r.b?'bold':r.i?'italic':'normal';
  const newPageIfNeeded=h=>{if(y+h>H-M){pdf.addPage();y=M;}};
  // Lay out runs as words, wrapping at the right margin
  const writeRuns=(runs,size,x0,opts={})=>{
    const lh=size*1.4;let x=x0;newPageIfNeeded(lh);
    runs.forEach(r=>{
      pdf.setFont('helvetica',opts.bold?'bold':style(r));pdf.setFontSize(size);
      pdf.setTextColor(r.href?'#1d4ed8':(opts.color||'#111111'));
      pdfSafe(r.text).split(/(\s+)/).forEach(tok=>{
        if(!tok)return;const isSpace=/^\s+$/.test(tok);const w=pdf.getTextWidth(isSpace?' ':tok);
        if(isSpace){if(x>x0)x+=w;return;}
        if(x+w>W-M&&x>x0){y+=lh;x=x0;newPageIfNeeded(lh);}
        pdf.text(tok,x,y+size);
        if(r.u||r.href){pdf.setDrawColor(r.href?'#1d4ed8':'#111111');pdf.line(x,y+size+1.5,x+w,y+size+1.5);}
        if(r.s){pdf.setDrawColor('#111111');pdf.line(x,y+size*0.68,x+w,y+size*0.68);}
        if(r.href)pdf.link(x,y,w,size*1.2,{url:r.href});
        x+=w;
      });
    });
    y+=lh;
  };
  writeRuns([{text:title,b:true}],20,M,{bold:true});y+=6;
  blocks.forEach(b=>{
    if(b.type==='hr'){newPageIfNeeded(14);pdf.setDrawColor('#bbbbbb');pdf.line(M,y+6,W-M,y+6);y+=14;return;}
    if(b.type==='h1'||b.type==='h2'||b.type==='h3'){const sz={h1:17,h2:14.5,h3:12.5}[b.type];y+=6;writeRuns(b.runs,sz,M,{bold:true});y+=2;return;}
    if(b.type==='quote'){const top=y;writeRuns(b.runs,11,M+16,{color:'#444444'});pdf.setDrawColor('#bbbbbb');pdf.setLineWidth(2);pdf.line(M+4,top+2,M+4,y-4);pdf.setLineWidth(1);y+=4;return;}
    if(b.type==='li'){
      const x0=M+18*(b.level+1);const marker=b.checked!==undefined?(b.checked?'[x]':'[ ]'):b.ordered?`${b.index}.`:'•';
      newPageIfNeeded(15);pdf.setFont('helvetica','normal');pdf.setFontSize(11);pdf.setTextColor('#111111');
      pdf.text(marker,x0-pdf.getTextWidth(marker)-6,y+11);
      writeRuns(b.runs.length?b.runs:[{text:' '}],11,x0);return;
    }
    writeRuns(b.runs,11,M);y+=5;
  });
  return pdf.output('blob');
}

// ── JOURNAL ───────────────────────────────────────────────────────────────────
function countWords(s){return s.trim().split(/\s+/).filter(Boolean).length;}
function renderJournal(){
  const dateInput=document.getElementById('j-date'),ta=document.getElementById('j-text');if(!dateInput||!ta)return;
  dateInput.value=S.journalDate;ta.value=S.journal[S.journalDate]||'';updateJCount();
  let tmr,prev=ta.value;
  ta.oncompositionend=()=>ta.oninput();
  ta.oninput=e=>{if(e&&e.isComposing)return;const fit=fitJournal(prev,ta.value);if(fit.text!==ta.value){const top=ta.scrollTop;ta.value=fit.text;ta.setSelectionRange(fit.caret,fit.caret);ta.scrollTop=top;showSyncStatus('You\u2019ve reached the journal limit for this day');}if(ta.value===prev){updateJCount();return;}prev=ta.value;saveJournal(S.journalDate,ta.value);updateJCount();document.getElementById('j-status').textContent='Saving...';clearTimeout(tmr);tmr=setTimeout(()=>{document.getElementById('j-status').textContent='Auto-saved';},700);};
  dateInput.onchange=()=>{if(!dateInput.value)return;S.journalDate=dateInput.value;saveLocal();ta.value=prev=S.journal[S.journalDate]||'';updateJCount();};
  document.getElementById('j-prev').onclick=()=>{const[y,m,d]=S.journalDate.split('-').map(Number);S.journalDate=dateKey(new Date(y,m-1,d-1));saveLocal();renderJournal();};
  document.getElementById('j-next').onclick=()=>{const[y,m,d]=S.journalDate.split('-').map(Number);S.journalDate=dateKey(new Date(y,m-1,d+1));saveLocal();renderJournal();};
}
// Keeps a journal entry within its limits. Only the text just typed or pasted is
// shortened, so what was already written (and its line breaks) is never touched.
function journalFits(s){return s.length<=JOURNAL_CHAR_LIMIT&&countWords(s)<=JOURNAL_WORD_LIMIT;}
function fitJournal(prev,next){
  if(journalFits(next))return{text:next,caret:next.length};
  // An entry that was already too long can still be edited down
  if(next.length<=prev.length&&countWords(next)<=countWords(prev))return{text:next,caret:next.length};
  let a=0;const max=Math.min(prev.length,next.length);
  while(a<max&&prev[a]===next[a])a++;
  let b=0;while(b<max-a&&prev[prev.length-1-b]===next[next.length-1-b])b++;
  const head=next.slice(0,a),added=next.slice(a,next.length-b),tail=next.slice(next.length-b);
  let lo=0,hi=added.length; // longest start of the new text that still fits
  while(lo<hi){const mid=(lo+hi+1)>>1;if(journalFits(head+added.slice(0,mid)+tail))lo=mid;else hi=mid-1;}
  if(!journalFits(head+added.slice(0,lo)+tail))return{text:prev,caret:Math.min(a,prev.length)};
  return{text:head+added.slice(0,lo)+tail,caret:a+lo};
}
function updateJCount(){const ta=document.getElementById('j-text'),c=document.getElementById('j-count');if(!ta||!c)return;const w=countWords(ta.value);const full=w>=JOURNAL_WORD_LIMIT||ta.value.length>=JOURNAL_CHAR_LIMIT;c.textContent=`${w.toLocaleString()} / ${JOURNAL_WORD_LIMIT.toLocaleString()} words${full?' · limit reached':''}`;c.style.color=full||w>JOURNAL_WORD_LIMIT*0.9?'var(--danger)':'var(--text3)';}

// ── CALENDAR POPOUT ───────────────────────────────────────────────────────────
// Full calendar: a full-screen view on desktop, a slide-up sheet on phones.
// Tap a day (or an hour in week view) to add a task right there.
let _calPopView='month',_calPopYear=new Date().getFullYear(),_calPopMonth=new Date().getMonth();
let _calPopAddKey=null,_calPopAddTime=null;

function setupCalPopout(){
  document.getElementById('cal-popout-close')?.addEventListener('click',closeCalPopout);
  document.getElementById('cal-pop-prev')?.addEventListener('click',()=>{if(_calPopView==='week'){calPopShiftWeek(-7);return;}if(_calPopView==='day'){calPopShiftWeek(-1);return;}if(_calPopMonth===0){_calPopMonth=11;_calPopYear--;}else _calPopMonth--;renderCalPopout();});
  document.getElementById('cal-pop-next')?.addEventListener('click',()=>{if(_calPopView==='week'){calPopShiftWeek(7);return;}if(_calPopView==='day'){calPopShiftWeek(1);return;}if(_calPopMonth===11){_calPopMonth=0;_calPopYear++;}else _calPopMonth++;renderCalPopout();});
  document.getElementById('cal-pop-today')?.addEventListener('click',()=>{_calPopYear=new Date().getFullYear();_calPopMonth=new Date().getMonth();S.selectedKey=todayKey;saveLocal();renderTasksWidget();renderCalWidget();renderCalPopout();});
  document.getElementById('cal-pop-view-month')?.addEventListener('click',()=>{_calPopView='month';closeCalPopAdd();renderCalPopout();});
  document.getElementById('cal-pop-view-week')?.addEventListener('click',()=>{_calPopView='week';closeCalPopAdd();renderCalPopout();});
  document.getElementById('cal-pop-view-day')?.addEventListener('click',()=>{_calPopView='day';closeCalPopAdd();renderCalPopout();});
  document.getElementById('cal-popout-modal')?.addEventListener('click',e=>{if(e.target===document.getElementById('cal-popout-modal'))closeCalPopout();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.getElementById('cal-popout-modal')?.classList.contains('open')&&!document.getElementById('task-modal')?.classList.contains('open')&&!e.defaultPrevented){if(_calPopAddKey)closeCalPopAdd();else closeCalPopout();}});

  // Inline "add a task to this day" bar
  const inp=document.getElementById('cal-pop-add-inp');
  document.getElementById('cal-pop-add-btn')?.addEventListener('click',submitCalPopAdd);
  document.getElementById('cal-pop-add-close')?.addEventListener('click',closeCalPopAdd);
  inp?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();submitCalPopAdd();}});

  // Drag the sheet's handle down to close it (phones)
  const handle=document.getElementById('cal-pop-handle'),panel=document.getElementById('cal-pop-panel');
  if(handle&&panel){
    let sy=null,dy=0;
    handle.addEventListener('touchstart',e=>{sy=e.touches[0].clientY;dy=0;panel.style.transition='none';},{passive:true});
    handle.addEventListener('touchmove',e=>{if(sy===null)return;dy=Math.max(0,e.touches[0].clientY-sy);panel.style.transform=`translateY(${dy}px)`;},{passive:true});
    handle.addEventListener('touchend',()=>{panel.style.transition='';panel.style.transform='';if(dy>90)closeCalPopout();sy=null;dy=0;},{passive:true});
    handle.addEventListener('click',closeCalPopout);
  }
}

function calPopShiftWeek(days){
  const[y,m,d]=(S.selectedKey||todayKey).split('-').map(Number);
  const nd=new Date(y,m-1,d+days);
  S.selectedKey=dateKey(nd);_calPopYear=nd.getFullYear();_calPopMonth=nd.getMonth();
  saveLocal();renderTasksWidget();renderCalWidget();renderCalPopout();
  if(_calPopView==='day'&&_calPopAddKey)openCalPopAdd(S.selectedKey,null);
}

// Opens the full calendar straight on one day's task list.
function openCalPopDay(ck){
  selectCalPopDay(ck);
  if(!document.getElementById('cal-popout-modal')?.classList.contains('open'))openCalPopout('day');
  else{_calPopView='day';closeCalPopAdd();renderCalPopout();}
}

// "Open full calendar" starts on the month; a clicked day starts on that day.
function openCalPopout(view){
  _calPopView=view||(_calPopView==='day'?'month':_calPopView);
  closeCalPopAdd();
  _calPopYear=S.calYear;_calPopMonth=S.calMonth;
  const modal=document.getElementById('cal-popout-modal');if(!modal)return;
  modal.classList.toggle('sheet',isPhone());
  modal.classList.add('open');
  renderCalPopout();
}

function closeCalPopout(){
  closeCalPopAdd();
  document.getElementById('cal-popout-modal')?.classList.remove('open');
}

function openCalPopAdd(ck,time){
  _calPopAddKey=ck;_calPopAddTime=time||null;
  const bar=document.getElementById('cal-pop-add'),lbl=document.getElementById('cal-pop-add-lbl'),inp=document.getElementById('cal-pop-add-inp');
  if(!bar)return;
  const f=fmtKey(ck);
  if(lbl)lbl.textContent=`Add to ${f.short}${time?` at ${fmtTime12(time)}`:''}`;
  bar.hidden=false;
  if(inp){inp.value='';setTimeout(()=>inp.focus(),30);}
}

function closeCalPopAdd(){
  _calPopAddKey=null;_calPopAddTime=null;
  const bar=document.getElementById('cal-pop-add');if(bar)bar.hidden=true;
}

function submitCalPopAdd(){
  const inp=document.getElementById('cal-pop-add-inp');
  const text=(inp?.value||'').trim();
  if(!text||!_calPopAddKey)return;
  tellTaskAdded(addTask(_calPopAddKey,text,_calPopAddTime,'none',[],false));
  inp.value='';
  // Show where it went: the day's list, not a crowded month cell
  if(_calPopView==='month'){selectCalPopDay(_calPopAddKey);_calPopView='day';}
  renderCalPopout();renderTasksWidget();renderCalWidget();
  inp.focus();
}


function renderCalPopout(){
  const lbl=document.getElementById('cal-pop-month-lbl');
  if(lbl)lbl.textContent=MONTHS[_calPopMonth]+' '+_calPopYear;
  document.getElementById('cal-pop-view-month')?.classList.toggle('primary',_calPopView==='month');
  document.getElementById('cal-pop-view-week')?.classList.toggle('primary',_calPopView==='week');
  document.getElementById('cal-pop-view-day')?.classList.toggle('primary',_calPopView==='day');
  if(_calPopView==='month')renderCalPopMonth();else if(_calPopView==='week')renderCalPopWeek();else renderCalPopDay();
}

// Day view: every task on the selected day, in time order. Timed tasks first
// (earliest at the top), then "Anytime" tasks in the order they were added.
function calPopDayOrder(list){
  const timed=list.map((t,i)=>({t,i})).filter(x=>x.t.time).sort((a,b)=>a.t.time.localeCompare(b.t.time)||a.i-b.i).map(x=>x.t);
  return{timed,anytime:list.filter(t=>!t.time)};
}
function calPopDayRow(ck,t){
  const c=taskColor(t),od=isOverdue(ck,t),pm=PRIORITY_META[t.priority]||PRIORITY_META.medium;
  const subs=t.subtasks||[],sd=subs.filter(s=>s.done).length,cat=catById(t.cat);
  const meta=[
    t.priority!=='medium'?`<span class="prio-flag" style="color:${pm.color}">${pm.label}</span>`:'',
    t.cat&&t.cat!=='none'?`<span class="day-meta-cat"><span class="seg-dot" style="background:${cat.color}"></span>${esc(cat.label)}</span>`:'',
    subs.length?`<span class="task-sub-count${sd===subs.length?' all':''}">${sd}/${subs.length} subtasks</span>`:'',
    repeatText(t)?`<span class="task-icon-lbl">${ICON.repeat} ${esc(repeatText(t))}</span>`:'',
    od?`<span class="day-meta-overdue">Overdue</span>`:'',
  ].filter(Boolean).join('');
  return`<div class="day-task${t.done?' done':''}" data-key="${ck}" data-id="${t.id}" tabindex="0" role="button" aria-label="${esc(t.text)}${t.time?', '+fmtTime12(t.time):''}">
    <span class="day-task-time">${t.time?fmtTime12(t.time):''}</span>
    <span class="day-task-bar" style="background:${c}"></span>
    <button class="task-check${t.done?' on':''}" data-check aria-label="${t.done?'Mark not done':'Mark done'}">${t.done?'<svg width="10" height="10" viewBox="0 0 12 12"><polyline points="1,6 4,10 11,2" fill="none" stroke="var(--success)" stroke-width="2" stroke-linecap="round"/></svg>':''}</button>
    <span class="day-task-main"><span class="day-task-name">${esc(t.text)}</span>${meta?`<span class="day-task-meta">${meta}</span>`:''}${t.description?`<span class="day-task-desc">${esc(t.description.length>140?t.description.slice(0,140)+'…':t.description)}</span>`:''}</span>
  </div>`;
}
function renderCalPopDay(){
  const body=document.getElementById('cal-pop-body');if(!body)return;
  const ck=S.selectedKey||todayKey,f=fmtKey(ck),list=getTasks(ck);
  const lbl=document.getElementById('cal-pop-month-lbl');if(lbl)lbl.textContent=f.short+(f.sub?` · ${f.sub}`:'');
  const done=list.filter(t=>t.done).length,{timed,anytime}=calPopDayOrder(list);
  let html=`<div class="day-view"><div class="day-view-head"><div><div class="day-view-title">${esc(f.big)}</div>
    <div class="day-view-sub">${list.length?`${list.length} task${list.length>1?'s':''} · ${done} done`:'Nothing planned yet'}</div></div>
    <button class="btn primary" id="day-view-add">+ Add task</button></div>
    ${list.length?`<div class="sub-progress day-progress"><div style="width:${Math.round(done/list.length*100)}%"></div></div>`:''}`;
  if(timed.length)html+=`<div class="day-section">Scheduled</div>${timed.map(t=>calPopDayRow(ck,t)).join('')}`;
  if(anytime.length)html+=`<div class="day-section">Anytime</div>${anytime.map(t=>calPopDayRow(ck,t)).join('')}`;
  const gList=typeof groupTasksForDay==='function'?groupTasksForDay(ck):[];
  if(gList.length)html+=`<div class="day-section">Group tasks</div><div class="day-group-tasks">${gList.map(groupTaskRowHTML).join('')}</div>`;
  if(!list.length&&!gList.length)html+=`<div class="empty">No tasks on this day. Click “+ Add task” to plan one.</div>`;
  html+='</div>';body.innerHTML=html;
  if(gList.length)bindGroupTaskRows(body.querySelector('.day-group-tasks'));
  document.getElementById('day-view-add').onclick=()=>openCalPopAdd(ck,null);
  body.querySelectorAll('.day-task[data-id]').forEach(row=>{
    const toggle=()=>{toggleTask(row.dataset.key,row.dataset.id);rerenderTaskViews();};
    row.querySelector('[data-check]').onclick=e=>{e.stopPropagation();toggle();};
    row.onclick=()=>openTaskModal(row.dataset.key,row.dataset.id);
    row.onkeydown=e=>{if(e.target!==row)return;if(e.key==='Enter'){e.preventDefault();openTaskModal(row.dataset.key,row.dataset.id);}else if(e.key===' '){e.preventDefault();toggle();}};
  });
}

function selectCalPopDay(ck){
  S.selectedKey=ck;const[y,m]=ck.split('-').map(Number);S.calYear=y;S.calMonth=m-1;
  saveLocal();renderTasksWidget();renderCalWidget();
}

function renderCalPopMonth(){
  const body=document.getElementById('cal-pop-body');if(!body)return;
  const dim=new Date(_calPopYear,_calPopMonth+1,0).getDate(),fdow=new Date(_calPopYear,_calPopMonth,1).getDay(),prevD=new Date(_calPopYear,_calPopMonth,0).getDate();
  let html='<div class="cal-pop-grid-month">';
  DAYS.forEach(d=>{html+=`<div class="cal-pop-day-name">${d}</div>`;});
  for(let i=0;i<fdow;i++){const d=prevD-fdow+1+i,ck=dateKey(new Date(_calPopYear,_calPopMonth-1,d));html+=calPopCell(ck,d,true);}
  for(let d=1;d<=dim;d++){html+=calPopCell(dateKey(new Date(_calPopYear,_calPopMonth,d)),d,false);}
  const trail=42-fdow-dim;for(let d=1;d<=trail;d++){html+=calPopCell(dateKey(new Date(_calPopYear,_calPopMonth+1,d)),d,true);}
  html+='</div>';body.innerHTML=html;
  body.querySelectorAll('.cal-pop-task-pill').forEach(pill=>{pill.onclick=e=>{e.stopPropagation();toggleTask(pill.dataset.key,pill.dataset.id);renderCalPopout();renderTasksWidget();renderCalWidget();};});
  // Click a day to open its full task list; the "+" adds straight to that day.
  body.querySelectorAll('.cal-pop-add-hint[data-add]').forEach(b=>{b.onclick=e=>{e.stopPropagation();selectCalPopDay(b.dataset.add);renderCalPopout();openCalPopAdd(b.dataset.add,null);};});
  body.querySelectorAll('.cal-pop-cell[data-key]').forEach(cell=>{cell.onclick=()=>openCalPopDay(cell.dataset.key);});
}

function calPopCell(ck,d,other){
  const tasks=getTasks(ck),isToday=ck===todayKey,isSel=ck===S.selectedKey;
  const show=tasks.slice(0,3),more=tasks.length-show.length;
  let pills=show.map(t=>{const c=taskColor(t);return`<div class="cal-pop-task-pill${t.done?' done-pill':''}" style="background:${c}22;color:${c};border-left:3px solid ${c}" data-key="${ck}" data-id="${t.id}" title="${esc(t.text)}">${t.time?`<span class="cal-pop-pill-time">${fmtTime12(t.time)}</span> `:''}${esc(t.text)}</div>`;}).join('');
  if(more>0)pills+=`<div class="cal-pop-more">+${more} more</div>`;
  return`<div class="cal-pop-cell${other?' other-month':''}${isToday?' is-today':''}${isSel?' selected':''}" data-key="${ck}"><div class="cal-pop-date"><span>${d}</span><button class="cal-pop-add-hint" data-add="${ck}" aria-label="Add a task to ${fmtKey(ck).short}" title="Add a task">+</button></div>${pills}</div>`;
}

function renderCalPopWeek(){
  const body=document.getElementById('cal-pop-body');if(!body)return;
  const[sy,sm,sd]=(S.selectedKey||todayKey).split('-').map(Number);
  const ref=new Date(sy,sm-1,sd);
  const weekStart=new Date(ref);weekStart.setDate(ref.getDate()-ref.getDay());
  const weekDays=Array.from({length:7},(_,i)=>{const d=new Date(weekStart);d.setDate(weekStart.getDate()+i);return d;});
  const lbl=document.getElementById('cal-pop-month-lbl');
  if(lbl){const a=weekDays[0],b=weekDays[6];lbl.textContent=`${MONTHS[a.getMonth()].slice(0,3)} ${a.getDate()} – ${MONTHS[b.getMonth()].slice(0,3)} ${b.getDate()}`;}
  let html='<div class="cal-pop-week-grid"><div class="cal-pop-week-header"></div>';
  weekDays.forEach(d=>{const ck=dateKey(d);html+=`<button class="cal-pop-week-header${ck===todayKey?' is-today-h':''}" data-key="${ck}">${DAYS[d.getDay()]} ${d.getDate()}</button>`;});
  for(let h=0;h<24;h++){
    html+=`<div class="cal-pop-hour-lbl">${h===0?'12am':h<12?h+'am':h===12?'12pm':(h-12)+'pm'}</div>`;
    weekDays.forEach(d=>{
      const ck=dateKey(d);
      const hTasks=getTasks(ck).filter(t=>t.time&&parseInt(t.time.split(':')[0])===h);
      const allDay=h===0?getTasks(ck).filter(t=>!t.time):[];
      const pills=[...hTasks,...allDay].map(t=>{const c=taskColor(t);return`<div class="cal-pop-hour-task${t.done?' done-pill':''}" style="background:${c}22;color:${c};border-left:3px solid ${c}" data-key="${ck}" data-id="${t.id}">${esc(t.text)}</div>`;}).join('');
      html+=`<div class="cal-pop-hour-cell" data-key="${ck}" data-hour="${h}">${pills}</div>`;
    });
  }
  html+='</div>';body.innerHTML=html;
  body.querySelectorAll('.cal-pop-hour-task').forEach(p=>{p.onclick=e=>{e.stopPropagation();toggleTask(p.dataset.key,p.dataset.id);renderCalPopout();renderTasksWidget();renderCalWidget();};});
  body.querySelectorAll('.cal-pop-week-header[data-key]').forEach(hd=>{hd.onclick=()=>openCalPopDay(hd.dataset.key);});
  body.querySelectorAll('.cal-pop-hour-cell[data-key]').forEach(c=>{c.onclick=()=>{openCalPopAdd(c.dataset.key,`${pad(Number(c.dataset.hour))}:00`);};});
}

// ── SETTINGS ──────────────────────────────────────────────────────────────────
function openSettings(){renderSettingsBody();document.getElementById('settings-panel').classList.add('open');document.getElementById('settings-overlay').classList.add('open');}
function closeSettings(){document.getElementById('settings-panel').classList.remove('open');document.getElementById('settings-overlay').classList.remove('open');}

function renderSettingsBody(){
  const el=document.getElementById('settings-body');if(!el)return;
  el.innerHTML=`
    <div class="settings-section" id="help-section">
      <h3>Help</h3>
      <p>New here, or want a refresher? The tour walks you through tasks, streaks, the calendar, goals, the journal, notes and groups.</p>
      <div class="help-row"><button class="btn primary sm" id="help-tour-btn">Show the tour</button></div>
    </div>
    ${typeof planSettingsHTML==='function'?planSettingsHTML():''}
    <div class="settings-section">
      <h3>Categories</h3>
      ${BUILTIN_CATS.filter(c=>c.id!=='none').map(c=>`<div class="cat-row"><div class="cat-swatch" style="background:${c.color}"></div><span class="cat-row-name">${esc(c.label)}</span><span style="font-size:11px;color:var(--text3)">Built-in</span></div>`).join('')}
      ${(S.customCats||[]).map(c=>`<div class="cat-row"><div class="cat-swatch" style="background:${c.color}"></div><span class="cat-row-name">${esc(c.label)}</span><button class="cat-row-del" data-cdel="${c.id}">&#10005;</button></div>`).join('')}
      <div class="new-cat-form"><input type="text" id="scat-name" placeholder="Category name..."/><input type="color" class="color-pick" id="scat-color" value="#8b5cf6"/><button class="btn primary sm" id="scat-add">+ Add</button></div>
    </div>
    ${typeof notifSettingsHTML==='function'?notifSettingsHTML():''}
    ${typeof importsSettingsHTML==='function'?importsSettingsHTML():''}
    <div class="settings-section">
      <h3>Show Progrex in your calendar</h3>
      <p>Show your Progrex tasks in Google Calendar, Apple Calendar or Outlook. Generate a private link, then add it to your calendar app as a subscription. Keep the link secret: anyone who has it can see your tasks.</p>
      <div id="cal-feed-section">
        <button class="btn" id="gen-cal-token-btn">Generate Calendar Link</button>
        <div id="cal-feed-error" role="alert" style="display:none;font-size:12px;color:var(--danger);margin-top:8px;"></div>
        <div id="cal-feed-url-wrap" style="display:none;margin-top:10px;">
          <div style="display:flex;gap:6px;">
            <input class="inp" type="text" id="cal-feed-url" readonly style="font-size:12px;background:var(--bg3);color:var(--text2);"/>
            <button class="btn sm" id="copy-cal-url">Copy</button>
          </div>
          <div style="font-size:11px;color:var(--text3);margin-top:6px;line-height:1.6;">
            Google Calendar (on a computer): Other calendars + &#8594; From URL &#8594; paste the link<br/>
            Apple Calendar: File &#8594; New Calendar Subscription &#8594; paste the link<br/>
            Outlook: Add calendar &#8594; Subscribe from web &#8594; paste the link<br/>
            Changes can take several hours to appear, because calendar apps (Google especially) only re-check subscribed links every few hours. Canvas can&#8217;t subscribe to outside calendar links.
          </div>
          <button class="btn danger sm" id="revoke-cal-token" style="margin-top:10px;">Revoke Link</button>
        </div>
      </div>
    </div>
    <div class="settings-section">
      <h3>Data</h3>
      <p>Your data syncs to Supabase automatically. Export a JSON backup anytime.</p>
      <div class="export-row">
        <button class="btn" id="export-btn">&#8595; Export JSON</button>
        <label class="btn" style="cursor:pointer;">&#8593; Import JSON<input type="file" accept=".json" id="import-file" style="display:none;"/></label>
      </div>
      <div class="danger-zone">
        <div class="section-label" style="color:var(--danger);margin-bottom:10px;">Danger Zone</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn danger sm" id="reset-widgets-btn">Reset Widgets</button>
          <button class="btn danger sm" id="clear-all-btn">Clear All Data</button>
        </div>
      </div>
      <p class="settings-legal"><a href="privacy.html" target="_blank" rel="noopener">Privacy policy</a> · <a href="terms.html" target="_blank" rel="noopener">Terms of service</a></p>
    </div>`;
  if(typeof bindPlanCard==='function')bindPlanCard();
  if(typeof bindImports==='function')bindImports();
  el.querySelector('#help-tour-btn').onclick=()=>{closeSettings();if(typeof startTour==='function')setTimeout(startTour,150);};
  el.querySelectorAll('[data-cdel]').forEach(b=>{b.onclick=()=>{removeCategory(b.dataset.cdel);injectCatStyles();renderSettingsBody();renderTasksWidget();};});
  el.querySelector('#scat-add').onclick=()=>{const name=el.querySelector('#scat-name').value.trim();if(!name)return;const color=el.querySelector('#scat-color').value;const cat={id:crypto.randomUUID(),label:name,color};saveCategory(cat);injectCatStyles();renderSettingsBody();renderTasksWidget();el.querySelector('#scat-name').value='';};
  el.querySelector('#export-btn').onclick=()=>{const blob=new Blob([JSON.stringify(S,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`progrex-backup-${todayKey}.json`;a.click();};
  el.querySelector('#import-file').onchange=e=>{const file=e.target.files[0];if(!file)return;const reader=new FileReader();reader.onload=ev=>{try{Object.assign(S,JSON.parse(ev.target.result));saveLocal();location.reload();}catch(err){alert('Invalid backup file.');}};reader.readAsText(file);};
  el.querySelector('#reset-widgets-btn').onclick=()=>{if(!confirm('Reset widget positions?'))return;S.widgets=defaultState().widgets;saveWidgets();renderTasksWidget();renderCalWidget();renderGoalsWidget();closeSettings();};
  el.querySelector('#clear-all-btn').onclick=async()=>{if(!confirm('Delete ALL data? This cannot be undone.'))return;if(!confirm('Are you really sure?'))return;if(S.userId){const failed=await dbDeleteAllUserData(S.userId);if(failed.length){alert('Could not delete: '+failed.join(', ')+'. Nothing was cleared on this device. Check your connection and try again.');return;}}localStorage.clear();location.reload();};

  // ── CALENDAR FEED ──
  setupCalFeedSection();
  if(typeof bindNotifSettings==='function')bindNotifSettings(el);
}

function setupCalFeedSection(){
  const genBtn   = document.getElementById('gen-cal-token-btn');
  const urlWrap  = document.getElementById('cal-feed-url-wrap');
  const urlInp   = document.getElementById('cal-feed-url');
  const copyBtn  = document.getElementById('copy-cal-url');
  const revokeBtn= document.getElementById('revoke-cal-token');
  const errEl    = document.getElementById('cal-feed-error');
  if(!genBtn||!S.userId) return;

  function showCalError(msg){
    if(!errEl) return;
    errEl.textContent = msg || '';
    errEl.style.display = msg ? 'block' : 'none';
  }

  // Check if token already exists
  sb.from('calendar_tokens').select('token').eq('user_id', S.userId).maybeSingle().then(({data,error})=>{
    if(error){showCalError('Couldn’t check for an existing calendar link. Check your connection and reopen Settings.');return;}
    if(data?.token) showCalUrl(data.token);
  });

  genBtn.onclick = async ()=>{
    const label = genBtn.textContent;
    genBtn.textContent = 'Generating...';genBtn.disabled=true;showCalError('');
    try{
      // Insert a new token row; the database generates the secret token.
      let {data,error} = await sb.from('calendar_tokens')
        .insert({user_id:S.userId})
        .select('token').single();
      // A link already exists for this user (unique user_id): load it instead.
      if(error && error.code==='23505'){
        ({data,error} = await sb.from('calendar_tokens').select('token').eq('user_id',S.userId).single());
      }
      if(error||!data?.token) throw error||new Error('No token returned');
      showCalUrl(data.token);
    }catch(e){
      console.error('Calendar link error:', e);
      showCalError('Couldn’t create your calendar link. Check your connection and try again.');
    }finally{
      genBtn.textContent=label;genBtn.disabled=false;
    }
  };

  function showCalUrl(token){
    const base = window.location.origin;
    const url  = `${base}/api/calendar/${token}`;
    if(urlInp) urlInp.value = url;
    if(urlWrap) urlWrap.style.display='block';
    if(genBtn) genBtn.style.display='none';
  }

  if(copyBtn) copyBtn.onclick=()=>{
    if(!urlInp) return;
    navigator.clipboard.writeText(urlInp.value)
      .then(()=>{copyBtn.textContent='Copied!';setTimeout(()=>{copyBtn.textContent='Copy';},2000);})
      .catch(()=>{urlInp.focus();urlInp.select();showCalError('Copy didn’t work here. The link is selected, so press Ctrl+C (or ⌘C) to copy it.');});
  };

  if(revokeBtn) revokeBtn.onclick=async()=>{
    if(!confirm('Revoke this link? Your calendar subscriptions will stop working.')) return;
    showCalError('');
    const {error} = await sb.from('calendar_tokens').delete().eq('user_id',S.userId);
    if(error){
      console.error('Calendar revoke error:', error);
      showCalError('Couldn’t revoke the link. Check your connection and try again.');
      return;
    }
    if(urlWrap) urlWrap.style.display='none';
    if(genBtn){genBtn.style.display='block';genBtn.textContent='Generate New Calendar Link';}
  };
}

// ── BOTTOM NAV (phones) ───────────────────────────────────────────────────────
// One delegated listener: the bottom bar switches pages / opens settings, and
// any page switch (top tabs or bottom bar) keeps the bottom bar's active tab in step.
function syncBottomNav(page){
  document.querySelectorAll('.bnav-tab[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
}
document.addEventListener('click',e=>{
  const t=e.target&&e.target.closest?e.target.closest('.bnav-tab, .nav-tab'):null;
  if(!t)return;
  if(t.classList.contains('bnav-tab')){
    if(t.dataset.action==='settings'){openSettings();return;}
    if(t.dataset.page){switchPage(t.dataset.page);window.scrollTo&&window.scrollTo(0,0);}
  }
  if(t.dataset.page)syncBottomNav(t.dataset.page);
});

// ── SUPPORT BANNER ────────────────────────────────────────────────────────────
// Small, dismissible. Dismissal is remembered for 30 days on this device.
const BANNER_KEY='progrex_banner_dismissed',BANNER_SNOOZE_MS=30*24*60*60*1000;
function setupSupportBanner(){
  const bar=document.getElementById('support-banner');if(!bar)return;
  let dismissedAt=0;
  try{dismissedAt=Number(localStorage.getItem(BANNER_KEY))||0;}catch(e){}
  const link=document.getElementById('support-banner-link');
  if(link)link.href=GOFUNDME;
  bar.hidden=!!dismissedAt&&(Date.now()-dismissedAt<BANNER_SNOOZE_MS);
  document.getElementById('support-banner-close')?.addEventListener('click',()=>{
    bar.hidden=true;
    try{localStorage.setItem(BANNER_KEY,String(Date.now()));}catch(e){}
  });
}
setupSupportBanner();

// ui.js — all render functions (widgets, calendar, notes, journal, settings)
// Depends on: app.js globals (S, allCats, getTasks, etc.)

// ── DRAG + RESIZE ─────────────────────────────────────────────────────────────
function bindDraggable(el,wKey){
  const header=el.querySelector('.widget-header');if(!header)return;
  const fresh=header.cloneNode(true);header.parentNode.replaceChild(fresh,header);
  let ox=0,oy=0,sx=0,sy_=0;
  fresh.addEventListener('mousedown',e=>{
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

let _addCat='none',_selDays=[];

// ── TASK HTML ─────────────────────────────────────────────────────────────────
function taskHTML(t,k,isOD=false){
  const cat=catById(t.cat);const od=isOD||isOverdue(k,t);
  if(S.editingId===t.id){
    return`<div class="task-item" data-id="${t.id}" data-key="${k}" style="cursor:default;border-left-color:${cat.color}"><div class="task-edit-wrap">
      <input class="edit-text" type="text" value="${esc(t.text)}"/>
      <select class="edit-cat">${allCats().map(c=>`<option value="${c.id}"${t.cat===c.id?' selected':''}>${esc(c.label)}</option>`).join('')}</select>
      <select class="edit-time">${timeOpts(t.time||'')}</select>
      <button class="btn sm primary save-edit" data-id="${t.id}" data-key="${k}">Save</button>
      <button class="btn sm ghost cancel-edit">Cancel</button>
    </div></div>`;
  }
  return`<div class="task-item cat-${esc(t.cat)}${t.done?' done':''}${od&&!t.done?' is-overdue':''}" data-id="${t.id}" data-key="${k}" style="border-left-color:${od&&!t.done?'var(--danger)':cat.color}">
    <div class="task-check">${t.done?'<svg width="10" height="10" viewBox="0 0 12 12"><polyline points="1,6 4,10 11,2" fill="none" stroke="var(--success)" stroke-width="2" stroke-linecap="round"/></svg>':''}</div>
    <div class="task-body">
      <div class="task-name">${esc(t.text)}</div>
      <div class="task-meta">
        ${t.cat!=='none'?`<span class="task-badge" style="background:${cat.color}22;color:${cat.color}">${esc(cat.label)}</span>`:''}
        ${t.time?`<span class="task-time-lbl">${t.time}</span>`:''}
        ${t.autoMove?'<span class="task-time-lbl">auto-move</span>':''}
      </div>
    </div>
    <div class="task-acts">
      <button class="task-act-btn edit-btn" data-id="${t.id}" title="Edit">&#9998;</button>
      ${isOD?`<button class="task-act-btn move-btn" data-id="${t.id}" data-key="${k}" title="Move to today">&#8594;</button>`:''}
      <button class="task-act-btn del del-btn" data-id="${t.id}" data-key="${k}" title="Delete">&#10005;</button>
    </div>
  </div>`;
}

function bindTaskEvents(el,currentKey){
  el.querySelectorAll('.task-item[data-id]').forEach(item=>{item.onclick=e=>{if(e.target.closest('.task-acts')||e.target.closest('.task-edit-wrap'))return;const k=item.dataset.key||currentKey;toggleTask(k,item.dataset.id);renderTasksWidget();renderCalWidget();};});
  el.querySelectorAll('.edit-btn').forEach(b=>{b.onclick=e=>{e.stopPropagation();S.editingId=b.dataset.id;saveLocal();renderTasksWidget();};});
  el.querySelectorAll('.save-edit').forEach(b=>{b.onclick=e=>{e.stopPropagation();const row=b.closest('.task-item');const text=row.querySelector('.edit-text').value.trim();if(!text)return;saveTaskEdit(b.dataset.key||currentKey,b.dataset.id,text,row.querySelector('.edit-cat').value,row.querySelector('.edit-time').value);renderTasksWidget();};});
  el.querySelectorAll('.cancel-edit').forEach(b=>{b.onclick=e=>{e.stopPropagation();S.editingId=null;saveLocal();renderTasksWidget();};});
  el.querySelectorAll('.del-btn').forEach(b=>{b.onclick=e=>{e.stopPropagation();deleteTask(b.dataset.key||currentKey,b.dataset.id);renderTasksWidget();renderCalWidget();};});
  el.querySelectorAll('.move-btn').forEach(b=>{b.onclick=e=>{e.stopPropagation();moveToNext(b.dataset.key,b.dataset.id);renderTasksWidget();renderCalWidget();};});
}

// ── TASKS WIDGET ──────────────────────────────────────────────────────────────
function renderTasksWidget(){
  injectCatStyles();
  let el=document.getElementById('w-tasks');
  if(!el){el=document.createElement('div');el.id='w-tasks';el.className='widget';document.getElementById('planner-canvas').appendChild(el);}
  applyWidgetSize(el,'tasks');
  const k=S.selectedKey;const allTasks=getTasks(k);
  let filtered=[...allTasks];
  if(S.filter==='active')filtered=filtered.filter(t=>!t.done);
  if(S.filter==='done')filtered=filtered.filter(t=>t.done);
  if(S.catFilter!=='all')filtered=filtered.filter(t=>t.cat===S.catFilter);
  const done=allTasks.filter(t=>t.done).length,total=allTasks.length,pct=total?Math.round(done/total*100):0;
  const{big,sub}=fmtKey(k);const overDays=getOverdueDays();const cats=allCats();
  const w=S.widgets.tasks;
  el.innerHTML=`
    <div class="widget-header">
      <div class="widget-title"><div class="dot"></div>Tasks</div>
      <div class="widget-header-btns"><button class="widget-collapse">${w.collapsed?'+':'&#8722;'}</button></div>
    </div>
    <div class="widget-body" style="${w.h?'overflow-y:auto;height:calc(100% - 42px);':''}">
      <div class="storage-info"><strong>&#9729; Cloud Sync</strong> &#8212; your data is saved to Supabase and synced across devices.</div>
      <div class="date-header"><span class="date-big">${big}</span>${sub?`<span class="date-sub">${sub}</span>`:''}</div>
      <div class="stats">
        <div class="stat"><div class="stat-num">${total}</div><div class="stat-label">tasks</div></div>
        <div class="stat"><div class="stat-num">${done}</div><div class="stat-label">done</div></div>
        <div class="stat"><div class="stat-num">${pct}%</div><div class="stat-label">complete</div></div>
      </div>
      <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
      <div style="display:flex;gap:8px;margin-bottom:14px;">
        <button class="add-task-trigger" id="add-trigger" style="margin-bottom:0;flex:1;">+ Add a task...</button>
        <button class="nav-icon-btn" id="task-search-btn" title="Search tasks" style="padding:7px 12px;border-radius:var(--radius-sm);">&#128269; Search</button>
      </div>
      <div class="add-dropdown" id="search-dropdown" style="margin-bottom:14px;">
        <div class="add-label">Search tasks across all days</div>
        <input class="inp" type="text" id="task-search-inp" placeholder="Search..." style="margin-top:6px;"/>
        <div id="task-search-results" style="margin-top:10px;display:flex;flex-direction:column;gap:4px;max-height:220px;overflow-y:auto;"></div>
      </div>
      <div class="add-dropdown" id="add-dropdown">
        <div class="add-field"><div class="add-label">Task name</div><input class="inp" type="text" id="add-text" placeholder="What needs to be done?"/></div>
        <div class="add-field"><div class="add-label">Time (optional)</div><select class="inp" id="add-time">${timeOpts('')}</select></div>
        <div class="add-field">
          <div class="add-label">Category</div>
          <div class="cat-picker">${cats.map(c=>{const sel=_addCat===c.id;return`<button class="cat-opt" data-cat="${c.id}" style="${sel?`background:${c.color}22;border-color:${c.color};color:${c.color}`:''}">${esc(c.label)}</button>`;}).join('')}</div>
        </div>
        <label class="recur-toggle"><input type="checkbox" id="recur-chk"/> Repeat on specific days</label>
        <div class="recur-extra" id="recur-extra">
          <div class="add-field"><div class="add-label">Select days</div>
            <div class="day-picker">
              <button class="day-btn${_selDays.length===7?' sel':''}" id="day-all">All</button>
              ${DAYS.map((d,i)=>`<button class="day-btn${_selDays.includes(i)?' sel':''}" data-day="${i}">${d}</button>`).join('')}
            </div>
          </div>
          <label class="recur-toggle" style="margin-top:8px;"><input type="checkbox" id="add-automove"/> Auto-move to next day if incomplete</label>
        </div>
        <div class="add-actions">
          <button class="btn primary" id="add-submit">Add Task</button>
          <button class="btn ghost" id="add-cancel">Cancel</button>
        </div>
      </div>
      <div class="filter-row">
        <button class="chip${S.filter==='all'?' active':''}" data-f="all">All</button>
        <button class="chip${S.filter==='active'?' active':''}" data-f="active">Active</button>
        <button class="chip${S.filter==='done'?' active':''}" data-f="done">Done</button>
        <span class="divider-v"></span>
        <button class="chip${S.catFilter==='all'?' active':''}" data-cf="all">All</button>
        ${cats.filter(c=>c.id!=='none').map(c=>`<button class="chip${S.catFilter===c.id?' active':''}" data-cf="${c.id}" style="${S.catFilter===c.id?`background:${c.color}22;border-color:${c.color};color:${c.color}`:''}">${esc(c.label)}</button>`).join('')}
      </div>
      <div class="task-list">${filtered.length===0?`<div class="empty">${total===0?'No tasks yet':'Nothing matches'}</div>`:filtered.map(t=>taskHTML(t,k)).join('')}</div>
      ${overDays.length?`<div class="overdue-section"><div class="section-label">Incomplete from Previous Days</div>${overDays.map(o=>{const{short}=fmtKey(o.key);return`<div class="overdue-date">${short}</div>${o.tasks.map(t=>taskHTML(t,o.key,true)).join('')}`;}).join('')}</div>`:''}
    </div>
    <div class="resize-handle"></div>`;
  bindDraggable(el,'tasks');bindResize(el,'tasks');
  el.querySelector('.widget-collapse').onclick=()=>{S.widgets.tasks.collapsed=!S.widgets.tasks.collapsed;saveWidgets();renderTasksWidget();};
  const trigger=el.querySelector('#add-trigger'),dropdown=el.querySelector('#add-dropdown');
  const recurChk=el.querySelector('#recur-chk'),recurExt=el.querySelector('#recur-extra');
  trigger.onclick=()=>{dropdown.classList.toggle('open');el.querySelector('#search-dropdown').classList.remove('open');if(dropdown.classList.contains('open'))el.querySelector('#add-text').focus();};
  el.querySelector('#add-cancel').onclick=()=>dropdown.classList.remove('open');
  recurChk.onchange=()=>recurExt.classList.toggle('open',recurChk.checked);
  el.querySelector('#add-text').onkeydown=e=>{if(e.key==='Enter')doAdd();};
  el.querySelector('#add-submit').onclick=doAdd;
  el.querySelectorAll('.cat-opt').forEach(b=>{b.onclick=e=>{e.stopPropagation();_addCat=b.dataset.cat;el.querySelectorAll('.cat-opt').forEach(x=>{const c=catById(x.dataset.cat);if(x.dataset.cat===_addCat){x.style.background=`${c.color}22`;x.style.borderColor=c.color;x.style.color=c.color;}else{x.style.background='';x.style.borderColor='';x.style.color='';}});};});
  el.querySelector('#day-all').onclick=e=>{e.stopPropagation();_selDays=_selDays.length===7?[]:[0,1,2,3,4,5,6];el.querySelectorAll('.day-btn[data-day]').forEach(b=>b.classList.toggle('sel',_selDays.includes(Number(b.dataset.day))));el.querySelector('#day-all').classList.toggle('sel',_selDays.length===7);};
  el.querySelectorAll('.day-btn[data-day]').forEach(b=>{b.onclick=e=>{e.stopPropagation();const day=Number(b.dataset.day);if(_selDays.includes(day))_selDays=_selDays.filter(d=>d!==day);else _selDays.push(day);b.classList.toggle('sel',_selDays.includes(day));el.querySelector('#day-all').classList.toggle('sel',_selDays.length===7);};});
  el.querySelectorAll('[data-f]').forEach(b=>b.onclick=()=>{S.filter=b.dataset.f;saveLocal();renderTasksWidget();});
  el.querySelectorAll('[data-cf]').forEach(b=>b.onclick=()=>{S.catFilter=b.dataset.cf;saveLocal();renderTasksWidget();});
  bindTaskEvents(el,k);
  setupTaskSearch(el);
}

function doAdd(){
  const text=document.getElementById('add-text')?.value.trim();if(!text)return;
  const time=document.getElementById('add-time')?.value||null;
  const cat=_addCat||'none';
  const recurChk=document.getElementById('recur-chk')?.checked;
  const recurDays=recurChk?[..._selDays]:[];
  const autoMove=document.getElementById('add-automove')?.checked||false;
  addTask(S.selectedKey,text,time,cat,recurDays,autoMove);
  _addCat='none';_selDays=[];
  document.getElementById('add-dropdown')?.classList.remove('open');
  renderTasksWidget();renderCalWidget();
}

function setupTaskSearch(el){
  const searchBtn=el.querySelector('#task-search-btn');
  const searchDropdown=el.querySelector('#search-dropdown');
  const addDropdown=el.querySelector('#add-dropdown');
  const searchInp=el.querySelector('#task-search-inp');
  const resultsEl=el.querySelector('#task-search-results');
  if(!searchBtn)return;
  searchBtn.onclick=e=>{e.stopPropagation();searchDropdown.classList.toggle('open');addDropdown.classList.remove('open');if(searchDropdown.classList.contains('open'))searchInp.focus();};
  searchInp.oninput=()=>{
    const q=searchInp.value.trim().toLowerCase();
    if(!q){resultsEl.innerHTML='';return;}
    const hits=[];
    Object.keys(S.tasks).sort().forEach(k=>{getTasks(k).forEach(t=>{if(t.text.toLowerCase().includes(q))hits.push({task:t,key:k});});});
    if(!hits.length){resultsEl.innerHTML='<div class="empty" style="padding:12px 0;">No tasks found</div>';return;}
    resultsEl.innerHTML=hits.slice(0,20).map(({task:t,key:k})=>{const cat=catById(t.cat);const{short}=fmtKey(k);return`<div class="task-search-result" data-skey="${k}" data-sid="${t.id}"><div class="task-search-result-name" style="border-left:3px solid ${cat.color};padding-left:7px;">${esc(t.text)}</div><div class="task-search-result-date">${short}${t.time?' · '+t.time:''}${t.done?' · done':''}</div></div>`;}).join('');
    resultsEl.querySelectorAll('.task-search-result').forEach(r=>{r.onclick=()=>{const[y,m,d]=r.dataset.skey.split('-').map(Number);S.calYear=y;S.calMonth=m-1;S.selectedKey=r.dataset.skey;saveLocal();searchDropdown.classList.remove('open');searchInp.value='';resultsEl.innerHTML='';renderTasksWidget();renderCalWidget();};});
  };
}

// ── CALENDAR WIDGET ───────────────────────────────────────────────────────────
function renderCalWidget(){
  let el=document.getElementById('w-calendar');
  if(!el){el=document.createElement('div');el.id='w-calendar';el.className='widget';document.getElementById('planner-canvas').appendChild(el);}
  applyWidgetSize(el,'calendar');
  const w=S.widgets.calendar;
  const dim=new Date(S.calYear,S.calMonth+1,0).getDate(),fdow=new Date(S.calYear,S.calMonth,1).getDay(),prevD=new Date(S.calYear,S.calMonth,0).getDate();
  let cells='';
  for(let i=0;i<fdow;i++){const d=prevD-fdow+1+i,ck=dateKey(new Date(S.calYear,S.calMonth-1,d));cells+=`<div class="cal-day other${ck===S.selectedKey?' selected':''}${getTasks(ck).length?' has-tasks':''}${getTasks(ck).some(t=>isOverdue(ck,t))?' has-overdue':''}" data-key="${ck}">${d}</div>`;}
  for(let d=1;d<=dim;d++){const ck=dateKey(new Date(S.calYear,S.calMonth,d));cells+=`<div class="cal-day${ck===todayKey?' is-today':''}${ck===S.selectedKey?' selected':''}${getTasks(ck).length?' has-tasks':''}${getTasks(ck).some(t=>isOverdue(ck,t))?' has-overdue':''}" data-key="${ck}">${d}</div>`;}
  const trail=42-fdow-dim;for(let d=1;d<=trail;d++){const ck=dateKey(new Date(S.calYear,S.calMonth+1,d));cells+=`<div class="cal-day other${ck===S.selectedKey?' selected':''}${getTasks(ck).length?' has-tasks':''}${getTasks(ck).some(t=>isOverdue(ck,t))?' has-overdue':''}" data-key="${ck}">${d}</div>`;}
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
      <div class="cal-nav"><button class="cal-nav-btn" id="cal-prev">&#8249;</button><span class="cal-month-lbl">${MONTHS[S.calMonth]} ${S.calYear}</span><button class="cal-nav-btn" id="cal-next">&#8250;</button></div>
      <div class="cal-grid">${DAYS.map(d=>`<div class="cal-day-name">${d[0]}</div>`).join('')}${cells}</div>
      ${upcoming.length?`<div class="upcoming"><div class="upcoming-lbl">Upcoming</div>${upcoming.map(u=>`<div class="upcoming-item" data-key="${u.key}"><div class="upcoming-dot${u.tasks.some(t=>isOverdue(u.key,t))?' od':''}"></div><span class="upcoming-dt">${u.label}</span><span class="upcoming-txt">${u.tasks.length} task${u.tasks.length>1?'s':''}: ${u.tasks.map(t=>esc(t.text)).join(', ')}</span></div>`).join('')}</div>`:''}
    </div>
    <div class="resize-handle"></div>`;
  bindDraggable(el,'calendar');bindResize(el,'calendar');
  el.querySelector('.widget-collapse').onclick=()=>{S.widgets.calendar.collapsed=!S.widgets.calendar.collapsed;saveWidgets();renderCalWidget();};
  el.querySelector('#cal-popout-btn')?.addEventListener('click',()=>openCalPopout());
  el.querySelector('#cal-prev').onclick=()=>{if(S.calMonth===0){S.calMonth=11;S.calYear--;}else S.calMonth--;saveLocal();renderCalWidget();};
  el.querySelector('#cal-next').onclick=()=>{if(S.calMonth===11){S.calMonth=0;S.calYear++;}else S.calMonth++;saveLocal();renderCalWidget();};
  el.querySelectorAll('.cal-day[data-key]').forEach(d=>{d.onclick=()=>{S.selectedKey=d.dataset.key;saveLocal();renderTasksWidget();renderCalWidget();};});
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

function renderNoteEditor(){
  const emptyState=document.getElementById('note-empty-state'),editorWrap=document.getElementById('note-editor-wrap');if(!editorWrap)return;
  const note=S.notes.find(n=>n.id===S.activeNoteId);
  if(!note){emptyState.style.display='flex';editorWrap.classList.remove('open');return;}
  emptyState.style.display='none';editorWrap.classList.add('open');
  const titleInp=document.getElementById('note-title-inp'),content=document.getElementById('note-content'),groupSel=document.getElementById('note-group-sel');
  if(!content)return;
  titleInp.value=note.title||'';content.innerHTML=sanitizeNoteHTML(note.body||'');
  updateNoteCharCount(note);
  groupSel.innerHTML=`<option value="">No group</option>${S.noteGroups.map(g=>`<option value="${g.id}"${note.groupId===g.id?' selected':''}>${esc(g.name)}</option>`).join('')}`;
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
const RTE_TEXT_COLORS=['#1a1a18','#6b7280','#dc2626','#ea580c','#ca8a04','#16a34a','#2563eb','#7c3aed','#db2777'];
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
function loadScriptOnce(src){
  if(!_scriptLoads[src])_scriptLoads[src]=new Promise((res,rej)=>{const s=document.createElement('script');s.src=src;s.async=true;s.onload=()=>res();s.onerror=()=>{delete _scriptLoads[src];rej(new Error('Could not load '+src));};document.head.appendChild(s);});
  return _scriptLoads[src];
}
const DOCX_URL='https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js';
const JSPDF_URL='https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';

function exportFileName(title,ext){const base=(title||'Untitled').replace(/[\\/:*?"<>|\x00-\x1f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,80)||'Untitled';return `${base}.${ext}`;}
function downloadBlob(blob,name){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}

async function exportActiveNote(kind){
  const n=S.notes.find(x=>x.id===S.activeNoteId);if(!n)return;
  const title=n.title||'Untitled';const blocks=noteToBlocks(n.body||'');
  try{
    if(kind==='md'){downloadBlob(new Blob([blocksToMarkdown(blocks,title)],{type:'text/markdown;charset=utf-8'}),exportFileName(title,'md'));}
    else if(kind==='docx'){showSyncStatus('Preparing Word file...');await loadScriptOnce(DOCX_URL);downloadBlob(await blocksToDocx(blocks,title),exportFileName(title,'docx'));}
    else if(kind==='pdf'){showSyncStatus('Preparing PDF...');await loadScriptOnce(JSPDF_URL);downloadBlob(blocksToPdf(blocks,title),exportFileName(title,'pdf'));}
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
  let tmr;
  ta.oninput=()=>{if(countWords(ta.value)>JOURNAL_WORD_LIMIT)ta.value=ta.value.trim().split(/\s+/).slice(0,JOURNAL_WORD_LIMIT).join(' ');saveJournal(S.journalDate,ta.value);updateJCount();document.getElementById('j-status').textContent='Saving...';clearTimeout(tmr);tmr=setTimeout(()=>{document.getElementById('j-status').textContent='Auto-saved';},700);};
  dateInput.onchange=()=>{S.journalDate=dateInput.value;saveLocal();ta.value=S.journal[S.journalDate]||'';updateJCount();};
  document.getElementById('j-prev').onclick=()=>{const[y,m,d]=S.journalDate.split('-').map(Number);S.journalDate=dateKey(new Date(y,m-1,d-1));saveLocal();renderJournal();};
  document.getElementById('j-next').onclick=()=>{const[y,m,d]=S.journalDate.split('-').map(Number);S.journalDate=dateKey(new Date(y,m-1,d+1));saveLocal();renderJournal();};
}
function updateJCount(){const ta=document.getElementById('j-text'),c=document.getElementById('j-count');if(!ta||!c)return;const w=countWords(ta.value);c.textContent=`${w.toLocaleString()} / ${JOURNAL_WORD_LIMIT.toLocaleString()} words`;c.style.color=w>JOURNAL_WORD_LIMIT*0.9?'var(--danger)':'var(--text3)';}

// ── CALENDAR POPOUT ───────────────────────────────────────────────────────────
let _calPopView='month',_calPopYear=new Date().getFullYear(),_calPopMonth=new Date().getMonth();

function setupCalPopout(){
  document.getElementById('cal-popout-close')?.addEventListener('click',closeCalPopout);
  document.getElementById('cal-pop-prev')?.addEventListener('click',()=>{if(_calPopMonth===0){_calPopMonth=11;_calPopYear--;}else _calPopMonth--;renderCalPopout();});
  document.getElementById('cal-pop-next')?.addEventListener('click',()=>{if(_calPopMonth===11){_calPopMonth=0;_calPopYear++;}else _calPopMonth++;renderCalPopout();});
  document.getElementById('cal-pop-today')?.addEventListener('click',()=>{_calPopYear=new Date().getFullYear();_calPopMonth=new Date().getMonth();renderCalPopout();});
  document.getElementById('cal-pop-view-month')?.addEventListener('click',()=>{_calPopView='month';renderCalPopout();});
  document.getElementById('cal-pop-view-week')?.addEventListener('click',()=>{_calPopView='week';renderCalPopout();});
  document.getElementById('cal-popout-modal')?.addEventListener('click',e=>{if(e.target===document.getElementById('cal-popout-modal'))closeCalPopout();});
}

function openCalPopout(){
  _calPopYear=S.calYear;_calPopMonth=S.calMonth;
  document.getElementById('cal-popout-modal').classList.add('open');
  renderCalPopout();
}

function closeCalPopout(){document.getElementById('cal-popout-modal').classList.remove('open');}

function renderCalPopout(){
  const lbl=document.getElementById('cal-pop-month-lbl');
  if(lbl)lbl.textContent=MONTHS[_calPopMonth]+' '+_calPopYear;
  document.getElementById('cal-pop-view-month')?.classList.toggle('primary',_calPopView==='month');
  document.getElementById('cal-pop-view-week')?.classList.toggle('primary',_calPopView==='week');
  if(_calPopView==='month')renderCalPopMonth();else renderCalPopWeek();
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
  body.querySelectorAll('.cal-pop-task-pill').forEach(pill=>{pill.onclick=e=>{e.stopPropagation();toggleTask(pill.dataset.key,pill.dataset.id);renderCalPopout();};});
  body.querySelectorAll('.cal-pop-cell[data-key]').forEach(cell=>{cell.onclick=()=>{S.selectedKey=cell.dataset.key;const[y,m]=cell.dataset.key.split('-').map(Number);S.calYear=y;S.calMonth=m-1;saveLocal();renderTasksWidget();renderCalWidget();};});
}

function calPopCell(ck,d,other){
  const tasks=getTasks(ck),isToday=ck===todayKey,isSel=ck===S.selectedKey;
  const show=tasks.slice(0,3),more=tasks.length-show.length;
  let pills=show.map(t=>{const cat=catById(t.cat);return`<div class="cal-pop-task-pill${t.done?' done-pill':''}" style="background:${cat.color}22;color:${cat.color}" data-key="${ck}" data-id="${t.id}">${esc(t.text)}</div>`;}).join('');
  if(more>0)pills+=`<div class="cal-pop-more">+${more} more</div>`;
  return`<div class="cal-pop-cell${other?' other-month':''}${isToday?' is-today':''}${isSel?' selected':''}" data-key="${ck}"><div class="cal-pop-date"><span>${d}</span></div>${pills}</div>`;
}

function renderCalPopWeek(){
  const body=document.getElementById('cal-pop-body');if(!body)return;
  const ref=S.selectedKey?new Date(S.selectedKey.split('-').map(Number).map((v,i)=>i===1?v-1:v)):new Date();
  const weekStart=new Date(ref);weekStart.setDate(ref.getDate()-ref.getDay());
  const weekDays=Array.from({length:7},(_,i)=>{const d=new Date(weekStart);d.setDate(weekStart.getDate()+i);return d;});
  let html='<div class="cal-pop-week-grid"><div class="cal-pop-week-header"></div>';
  weekDays.forEach(d=>{const ck=dateKey(d);html+=`<div class="cal-pop-week-header${ck===todayKey?' is-today-h':''}">${DAYS[d.getDay()]} ${d.getDate()}</div>`;});
  for(let h=0;h<24;h++){
    html+=`<div class="cal-pop-hour-lbl">${h===0?'12am':h<12?h+'am':h===12?'12pm':(h-12)+'pm'}</div>`;
    weekDays.forEach(d=>{
      const ck=dateKey(d);
      const hTasks=getTasks(ck).filter(t=>t.time&&parseInt(t.time.split(':')[0])===h);
      const allDay=h===0?getTasks(ck).filter(t=>!t.time):[];
      const pills=[...hTasks,...allDay].map(t=>{const cat=catById(t.cat);return`<div class="cal-pop-hour-task" style="background:${cat.color}22;color:${cat.color}">${esc(t.text)}</div>`;}).join('');
      html+=`<div class="cal-pop-hour-cell">${pills}</div>`;
    });
  }
  html+='</div>';body.innerHTML=html;
}

// ── SETTINGS ──────────────────────────────────────────────────────────────────
function openSettings(){renderSettingsBody();document.getElementById('settings-panel').classList.add('open');document.getElementById('settings-overlay').classList.add('open');}
function closeSettings(){document.getElementById('settings-panel').classList.remove('open');document.getElementById('settings-overlay').classList.remove('open');}

function renderSettingsBody(){
  const el=document.getElementById('settings-body');if(!el)return;
  el.innerHTML=`
    <div class="settings-section">
      <h3>Categories</h3>
      ${BUILTIN_CATS.filter(c=>c.id!=='none').map(c=>`<div class="cat-row"><div class="cat-swatch" style="background:${c.color}"></div><span class="cat-row-name">${esc(c.label)}</span><span style="font-size:11px;color:var(--text3)">Built-in</span></div>`).join('')}
      ${(S.customCats||[]).map(c=>`<div class="cat-row"><div class="cat-swatch" style="background:${c.color}"></div><span class="cat-row-name">${esc(c.label)}</span><button class="cat-row-del" data-cdel="${c.id}">&#10005;</button></div>`).join('')}
      <div class="new-cat-form"><input type="text" id="scat-name" placeholder="Category name..."/><input type="color" class="color-pick" id="scat-color" value="#8b5cf6"/><button class="btn primary sm" id="scat-add">+ Add</button></div>
    </div>
    <div class="settings-section">
      <h3>Calendar Feed (iCal)</h3>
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
    </div>`;
  el.querySelectorAll('[data-cdel]').forEach(b=>{b.onclick=()=>{removeCategory(b.dataset.cdel);injectCatStyles();renderSettingsBody();renderTasksWidget();};});
  el.querySelector('#scat-add').onclick=()=>{const name=el.querySelector('#scat-name').value.trim();if(!name)return;const color=el.querySelector('#scat-color').value;const cat={id:crypto.randomUUID(),label:name,color};saveCategory(cat);injectCatStyles();renderSettingsBody();renderTasksWidget();el.querySelector('#scat-name').value='';};
  el.querySelector('#export-btn').onclick=()=>{const blob=new Blob([JSON.stringify(S,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`progrex-backup-${todayKey}.json`;a.click();};
  el.querySelector('#import-file').onchange=e=>{const file=e.target.files[0];if(!file)return;const reader=new FileReader();reader.onload=ev=>{try{Object.assign(S,JSON.parse(ev.target.result));saveLocal();location.reload();}catch(err){alert('Invalid backup file.');}};reader.readAsText(file);};
  el.querySelector('#reset-widgets-btn').onclick=()=>{if(!confirm('Reset widget positions?'))return;S.widgets=defaultState().widgets;saveWidgets();renderTasksWidget();renderCalWidget();renderGoalsWidget();closeSettings();};
  el.querySelector('#clear-all-btn').onclick=async()=>{if(!confirm('Delete ALL data? This cannot be undone.'))return;if(!confirm('Are you really sure?'))return;if(S.userId){const failed=await dbDeleteAllUserData(S.userId);if(failed.length){alert('Could not delete: '+failed.join(', ')+'. Nothing was cleared on this device. Check your connection and try again.');return;}}localStorage.clear();location.reload();};

  // ── CALENDAR FEED ──
  setupCalFeedSection();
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

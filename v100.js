(() => {
  'use strict';
  // Ver.1.00 production-capable local-first app. Dedicated v100 storage and tables only.
  const SESSION_KEY = 'pricelog_v100_screen_test_session_v1'; // read only on explicit trial migration
  const ACCESS_KEY = 'pricelog_v100_screen_test_entry_v1';
  const BACKUP_FORMAT = 'PriceLog.v100.backup';
  const OLD_BACKUP_FORMAT = 'PriceLog.v100.trial.backup';
  const MODE_KEY='pricelog_v100_prod_mode_v1';
  // Google認証から戻ったことを判定するための一時フラグ。商品データとは完全に別管理。
  const OAUTH_PENDING_KEY='pricelog_v100_google_oauth_pending_v1';
  const isOAuthPending=()=>{
    const started=Number(localStorage.getItem(OAUTH_PENDING_KEY)||0);
    return started>0 && Date.now()-started>=0 && Date.now()-started<15*60*1000;
  };
  const clearOAuthPending=()=>localStorage.removeItem(OAUTH_PENDING_KEY);
  const GUEST_KEY='pricelog_v100_prod_guest_v1';
  const CLOUD_KEY='pricelog_v100_prod_cloud_v1_';
  const CLOUD_SCOPE_KEY='pricelog_v100_prod_last_scope_v1_';
  const LAST_USER_KEY='pricelog_v100_last_signed_in_user_v1';
  const OFFER_MIGRATION_KEY='pricelog_v100_local_migration_offered_';
  const SHARE_FORMAT = 'PriceLog.v100.share';
  const OLD_SHARE_FORMAT = 'PriceLog.v100.trial.share';
  const $ = id => document.getElementById(id);
  const str = x => String(x ?? '');
  const html = x => str(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const newid = () => `test-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const timestamp = () => new Date().toISOString();
  const dateJST = () => new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'});
  const yen = n => Number(n).toLocaleString('ja-JP',{maximumFractionDigits:2});
  // Per-minimum-unit prices often fall below 0.01 yen. Never print a positive price as 0.00.
  const yenUnit = value => {
    const n=Number(value);
    if(!Number.isFinite(n))return '-';
    const places = n!==0 && Math.abs(n)<0.0001 ? 10 : 6;
    return n.toLocaleString('ja-JP',{maximumFractionDigits:places});
  };
  // Unit fields accept free text. Suggestions contain only units actually used in this trial.
  // Keep the entered unit unchanged; known measurement units are normalized only for calculations.
  function usedUnitSuggestions() {
    const counts=new Map();
    const collect=(value)=>{
      const unit=str(value).trim().slice(0,12);
      if(!unit)return;
      counts.set(unit,(counts.get(unit)||0)+1);
    };
    state.products.forEach(p=>collect(p.unit));
    state.compareRows.forEach(r=>collect(r.unit));
    bulkRows.forEach(r=>collect(r.unit));
    // Preserve common typed defaults even if there are no saved rows yet.
    collect($('itemUnit')?.value);
    return [...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ja')).map(([unit])=>unit);
  }
  function unitField({value='',field='',id=''}) {
    return `<input ${id?`id="${html(id)}"`:''} ${field?`data-${field}-field="unit"`:''} data-suggest="unit" maxlength="12" autocomplete="off" placeholder="単位" aria-label="単位（自由入力・登録済み候補あり）" value="${html(value)}">`;
  }

  const normalize = s => str(s).normalize('NFKC').trim().replace(/\s+/g,'').toLowerCase();
  const toHiragana=value=>str(value).replace(/[\u30A1-\u30F6]/g,ch=>String.fromCharCode(ch.charCodeAt(0)-0x60));
  const normalizedReading=value=>toHiragana(str(value).trim().normalize('NFKC')).toLowerCase();
  const hanPattern=/\p{Script=Han}|[々〆〻]/u;
  const validReading=value=>!!str(value).trim()&&!hanPattern.test(str(value));
  function dictionaryReading(name){
    const raw=str(name).trim();if(!raw)return '';
    const converted=window.PriceLogReading26?.convert(raw);
    if(converted)return converted;
    return hanPattern.test(raw)?'':normalizedReading(raw);
  }
  function learnedReading(name){
    const key=normalize(name);
    return (state.readingOverrides||[]).find(r=>r.id===key)?.reading||'';
  }
  // Old app versions sometimes stored only the predictive IME prefix (e.g. ぶ).
  // A strict prefix of a complete dictionary reading is suspicious; never overwrite
  // an explicitly learned correction and do not mutate old product records on load.
  function usableStoredReading(reading,generated){
    const r=normalizedReading(reading).replace(/\s+/g,''),g=normalizedReading(generated).replace(/\s+/g,'');
    return validReading(r)&&!(g&&g!==r&&g.startsWith(r));
  }
  function knownReading(name){
    const explicit=learnedReading(name);if(explicit)return explicit;
    const key=normalize(name),generated=dictionaryReading(name);
    const candidates=state.products.filter(p=>normalize(p.name)===key&&usableStoredReading(p.reading,generated));
    candidates.sort((a,b)=>str(b.updatedAt).localeCompare(str(a.updatedAt)));
    return candidates[0]?.reading||'';
  }
  function readingCandidate(name){
    const raw=str(name).trim();if(!raw)return '';
    return normalizedReading(knownReading(raw)||dictionaryReading(raw));
  }
  function effectiveReading(p){
    if(!p)return '';
    const explicit=learnedReading(p.name);if(explicit)return explicit;
    const generated=dictionaryReading(p.name);
    return normalizedReading(usableStoredReading(p.reading,generated)?p.reading:generated);
  }
  function learnReading(name,value){
    name=str(name).trim().slice(0,80);const reading=normalizedReading(value).slice(0,80);
    if(!name||!validReading(reading))return;
    const id=normalize(name),existing=(state.readingOverrides||[]).find(r=>r.id===id);
    if(existing&&existing.reading===reading)return;
    state.readingOverrides=(state.readingOverrides||[]).filter(r=>r.id!==id);
    state.readingOverrides.push({id,name,reading,updatedAt:timestamp()});
  }
  const readingSortKey=p=>normalizedReading(effectiveReading(p)||p?.name||'');
  const groupReadingSortKey=rows=>readingSortKey(rows.find(p=>effectiveReading(p))||rows[0]);
  const compareJapanese=(a,b)=>a.localeCompare(b,'ja',{sensitivity:'base',numeric:true});

  const singleReadingControl={manualFor:null,composing:false};
  const groupReadingControl={manualFor:null,composing:false};
  function refreshReadingPair(nameInput,readingInput,control,force=false){
    if(!force&&control.composing)return;
    const key=normalize(nameInput.value);
    if(control.manualFor!==key)control.manualFor=null;
    if(control.manualFor===key&&str(readingInput.value).trim())return;
    readingInput.value=readingCandidate(nameInput.value);
    readingInput.placeholder=key&&!readingInput.value?'読みが不明な場合は入力':'自動補完・修正可';
  }
  function bindReadingPair(nameId,readingId,control){
    const name=$(nameId),reading=$(readingId);
    const manual=()=>{control.manualFor=normalize(name.value);};
    reading.addEventListener('input',manual);reading.addEventListener('change',manual);
    name.addEventListener('compositionstart',()=>{control.composing=true;});
    name.addEventListener('compositionend',()=>{control.composing=false;refreshReadingPair(name,reading,control,true);});
    name.addEventListener('input',e=>{if(!e.isComposing)refreshReadingPair(name,reading,control);});
    // Predictive keyboards, suggestions, pasted text and autofill may commit only on change/blur.
    name.addEventListener('change',()=>{control.composing=false;refreshReadingPair(name,reading,control,true);});
    name.addEventListener('blur',()=>{control.composing=false;refreshReadingPair(name,reading,control,true);});
  }
  function resetReadingPair(nameId,readingId,control){
    control.manualFor=null;control.composing=false;refreshReadingPair($(nameId),$(readingId),control,true);
  }
  function isManualReading(name,reading,control){
    return control.manualFor===normalize(name)&&validReading(reading);
  }

  const defaultCompare = () => [{id:newid(),name:'',amount:'',unit:'',price:''},{id:newid(),name:'',amount:'',unit:'',price:''}];
  function seed(){return {
    trialSchema:2,
    labels:[{id:'vegetable',name:'野菜'},{id:'drink',name:'飲料'},{id:'seasoning',name:'調味料'}],
    products:[
      {id:'sample-1',name:'キャベツ',info:'国産',store:'サンディ',amount:1,unit:'個',price:198,special:'',taxMode:'inc',tax:8,labelId:'vegetable',updatedAt:'2026-12-10T08:00:00Z'},
      {id:'sample-2',name:'牛乳',info:'成分無調整',store:'アオキ',amount:1,unit:'L',price:228,special:'特売：198円',taxMode:'inc',tax:8,labelId:'drink',updatedAt:'2026-12-11T08:00:00Z'},
      {id:'sample-3',name:'サラダ油',info:'日清キャノーラ油',store:'業務スーパー',amount:900,unit:'g',price:598,special:'特売：499円',taxMode:'ex',tax:8,labelId:'seasoning',updatedAt:'2026-12-12T08:00:00Z'},
      {id:'sample-4',name:'サラダ油',info:'日清キャノーラ油',store:'サンディ',amount:1,unit:'kg',price:638,special:'',taxMode:'inc',tax:8,labelId:'seasoning',updatedAt:'2026-12-12T09:00:00Z'}
    ],
    memoStores:['アオキ','サンディ'],
    memoItems:[{id:'memo-sample-1',productId:'sample-2',name:'牛乳',store:'アオキ',price:228,checked:false}],
    defaultMode:'single',defaultPriceType:'inc',standardTax:10,reducedTax:8,
    compareDate:dateJST(),compareLayoutVersion:1,compareRows:defaultCompare()
  };}
  function normalizedProduct(p){
    if(!p||typeof p!=='object'||!str(p.name).trim())return null;
    const special=str(p.special ?? (p.salePrice!==''&&p.salePrice!=null?`特売：${p.salePrice}円（旧データ）`:''));
    return {id:str(p.id||newid()).slice(0,100),name:str(p.name).trim().slice(0,80),reading:str(p.reading||'').trim().slice(0,80),info:str(p.info).trim().slice(0,80),
      store:str(p.store).trim().slice(0,60),amount:Number(p.amount)>0?Number(p.amount):1,
      unit:str(p.unit||'個').slice(0,12),price:p.price===''||p.price==null?'':Math.max(0,Number(p.price)||0),
      special:special.slice(0,240),taxMode:p.taxMode==='ex'?'ex':'inc',tax:Number(p.tax)>=0?Number(p.tax):8,
      labelId:str(p.labelId||''),updatedAt:str(p.updatedAt||timestamp()),
      history:Array.isArray(p.history)?p.history.slice(0,500).map(x=>({...x})):[],
      legacyHistory:Array.isArray(p.legacyHistory)?p.legacyHistory.slice(0,1000).map(x=>({...x})):[]};
  }
  function cloneProducts(list){
    if(!Array.isArray(list))return [];
    const seen=new Set();return list.slice(0,15000).map(normalizedProduct).filter(p=>{
      if(!p||seen.has(p.id))return false;seen.add(p.id);return true;
    });
  }
  function cloneLabels(list){
    if(!Array.isArray(list))return [];
    const ids=new Set(),names=new Set();return list.slice(0,40).map(l=>{
      const id=str(l?.id).slice(0,100),name=str(l?.name).trim().slice(0,32);const key=normalize(name);
      if(!id||!key||ids.has(id)||names.has(key))return null;ids.add(id);names.add(key);return {id,name};
    }).filter(Boolean);
  }
  function normalizeMemoItems(data,products){
    if(Array.isArray(data.memoItems))return data.memoItems.slice(0,5000).filter(x=>x&&x.id&&(x.name||x.productId)).map(x=>({
      id:str(x.id),productId:products.some(p=>p.id===x.productId)?str(x.productId):'',name:str(x.name||products.find(p=>p.id===x.productId)?.name||'').slice(0,100),
      store:str(x.store).slice(0,60),price:x.price===''?'':Math.max(0,Number(x.price)||0),checked:!!x.checked,
      info:str(x.info||'').slice(0,80),amount:x.amount===''?'':(Number(x.amount)>0?Number(x.amount):''),unit:str(x.unit||'').slice(0,12)
    }));
    return (Array.isArray(data.memoIds)?data.memoIds:[]).map(id=>{
      const p=products.find(x=>x.id===id);return p?{id:newid(),productId:p.id,name:p.name,store:p.store,price:gross(p.price,p.taxMode,p.tax),checked:(data.checkedIds||[]).includes(id)}:null;
    }).filter(Boolean);
  }
  function migrate(data){
    const s=emptyState(),products=cloneProducts(data?.products||s.products),labels=cloneLabels(data?.labels||s.labels);
    const memoItems=normalizeMemoItems(data||{},products);
    const learned=new Map();
    for(const r of (Array.isArray(data?.readingOverrides)?data.readingOverrides:[])){
      const name=str(r?.name).trim().slice(0,80),reading=normalizedReading(r?.reading).slice(0,80),id=normalize(name);
      if(!id||!validReading(reading))continue;
      const entry={id,name,reading,updatedAt:str(r?.updatedAt||'')};
      if(!learned.has(id)||entry.updatedAt>=learned.get(id).updatedAt)learned.set(id,entry);
    }
    const readingOverrides=[...learned.values()];
    const aliasSeen=new Set(),nameAliases=(Array.isArray(data?.nameAliases)?data.nameAliases:[]).filter(x=>x&&typeof x==='object').map(x=>({
      id:normalize(x.alias),alias:str(x.alias).trim().slice(0,80),target:str(x.target).trim().slice(0,80)
    })).filter(x=>x.id&&normalize(x.target)&&x.id!==normalize(x.target)&&!aliasSeen.has(x.id)&&aliasSeen.add(x.id));
    const memoStores=[...new Set([...(Array.isArray(data?.memoStores)?data.memoStores:[]),...memoItems.map(x=>x.store)].map(x=>str(x).trim()).filter(Boolean))];
    return {...s,labels,products,nameAliases,readingOverrides,memoItems,memoStores: data?.trialSchema===2?memoStores: [...new Set([...memoStores,...s.memoStores])],
      defaultMode:(data?.defaultMode||data?.defaultKind)==='bulk'?'bulk':'single',
      defaultPriceType:data?.defaultPriceType==='ex'?'ex':'inc',
      standardTax:Number.isFinite(Number(data?.standardTax))?Number(data.standardTax):10,
      reducedTax:Number.isFinite(Number(data?.reducedTax))?Number(data.reducedTax):8,
      compareDate:dateJST(),compareLayoutVersion:1,
      // Reset legacy same-day trial comparison so former tax-exclusive entries are not mistaken for tax-included prices.
      compareRows:data?.compareLayoutVersion===1 && data?.compareDate===dateJST() && Array.isArray(data.compareRows)?data.compareRows.map(r=>({id:str(r.id||newid()),name:str(r.name??r.info??'').slice(0,80),amount:r.amount??'',unit:(!str(r.name??r.info??'').trim() && (r.amount??'')==='' && (r.price??'')==='' && r.unit==='g')?'':str(r.unit??'').slice(0,12),price:r.price??''})):defaultCompare(),trialSchema:2};
  }
  function emptyState(){const x=seed();return {...x,products:[],labels:[],nameAliases:[],readingOverrides:[],memoItems:[],memoStores:[],compareRows:defaultCompare()};}
  let currentMode='';
  try{currentMode=localStorage.getItem(MODE_KEY)||'';}catch{}
  function loadGuest(){try{const raw=localStorage.getItem(GUEST_KEY);return raw?migrate(JSON.parse(raw)):emptyState();}catch{return emptyState();}}
  let state=currentMode==='guest'?loadGuest():emptyState();let activePage='home';let activeRegisterMode='single';let bulkRows=[];
  let pendingRegistration=null,confirmAction=null,shareSelected=new Set(),suggestInput=null,toastTimer=null;
  let currentUser=null,scope={type:'personal'},cloudDoc=null,cloudDirty=false,cloudConflict=false;
  let cloudTimer=null,cloudPoll=null,cloudBusy=false,saveSequence=0,scopeEpoch=0,cloudAlert='',storageError='';
  let cloudBase=null,cloudConflictItems=[],cloudWatchStop=null,realtimeStatus='',lastCloudCheck=0,cloudOpened=false;
  const sync25=window.PriceLogSync25;
  const cloud=window.PriceLogCloud100;
  const scopeId=()=>scope.type==='group'?`group_${scope.id}`:'personal';
  const cloudCacheKey=()=>CLOUD_KEY+(currentUser?.id||'unknown')+'_'+scopeId();
  function cacheCloud(){
    if(!currentUser)return;
    try{localStorage.setItem(cloudCacheKey(),JSON.stringify({data:state,doc:cloudDoc,dirty:cloudDirty,base:cloudBase}));}
    catch(e){reportStorageFailure();}
  }
  function reportStorageFailure(){
    storageError='端末保存に失敗しました。容量またはブラウザの設定を確認し、JSONでバックアップしてください。';
    const el=$('syncStatus');if(el){el.textContent='端末保存に失敗しました。容量またはブラウザの設定を確認し、JSONでバックアップしてください。';el.classList.add('sync-warning');}
  }
  function sharedSnapshot(){return normalizedSnapshot(state);}
  function normalizedSnapshot(data){
    const snapshot=migrate(data);
    delete snapshot.compareRows;delete snapshot.compareDate;delete snapshot.compareLayoutVersion;
    return snapshot;
  }
  function saveDeviceOnly(){
    try{if(currentMode==='cloud'&&currentUser)cacheCloud();else localStorage.setItem(GUEST_KEY,JSON.stringify(state));}
    catch(e){reportStorageFailure();}
  
  }
  function withDeviceCompare(remote,cached){
    const next=migrate(remote);const own=cached?.data;
    if(own?.compareDate===dateJST()&&Array.isArray(own.compareRows)){
      next.compareDate=own.compareDate;next.compareRows=own.compareRows;
    }else {next.compareDate=dateJST();next.compareRows=defaultCompare();}
    return next;
  }
  function save(){
    try{
      storageError='';
      if(currentMode==='cloud'&&currentUser){
        saveSequence++;cloudDirty=true;
        if(cloudBase&&!cloudBusy&&sync25.equal(sharedSnapshot(),cloudBase)&&!cloudConflict)cloudDirty=false;
        cacheCloud();if(cloudDirty)scheduleCloudSave();
      }
      else localStorage.setItem(GUEST_KEY,JSON.stringify(state));
    }catch(e){reportStorageFailure();}
    updateScopeStatus();
  }
  function updateScopeStatus(){
    const el=$('syncStatus');if(!el)return;
    el.classList.toggle('sync-warning',cloudConflict || !!cloudAlert || !!storageError);
    const time=lastCloudCheck?new Date(lastCloudCheck).toLocaleTimeString('ja-JP',{hour12:false}):'未確認';
    if(storageError)el.textContent=storageError;
    else if(currentMode==='cloud'){
      if(cloudConflict)el.textContent='同期競合：内容を確認してください';
      else if(cloudAlert)el.textContent='未同期：'+cloudAlert;
      else if(cloudDirty)el.textContent='端末に保存済み・同期中';
      else{
        const locationLabel=document.createElement('span');
        locationLabel.className='sync-status-scope';
        locationLabel.textContent=`（${scope.type==='group'?'家族共有':'自分だけ'}） ${time}`;
        el.replaceChildren(document.createTextNode('クラウド保存済み'),locationLabel);
      }
    }else el.textContent='端末内に保存（クラウド共有なし）';
    if($('cloudSyncDetail'))$('cloudSyncDetail').textContent=el.textContent+(currentMode==='cloud'?` ／ 最終確認：${time} ／ ${realtimeStatus==='SUBSCRIBED'?'リアルタイム受信＋5秒確認':'5秒ごとに確認'}`:'');
    if($('resolveSyncConflict'))$('resolveSyncConflict').classList.toggle('hidden',!cloudConflict||!cloudConflictItems.length);
    if($('preferLocalConflict'))$('preferLocalConflict').classList.toggle('hidden',!cloudConflict||cloudConflictItems.length>0);
    if($('registrationSyncStatus'))$('registrationSyncStatus').textContent=currentMode==='cloud'?`共有データ：${cloudConflict?'競合あり':cloudAlert?'未同期':cloudDirty?'送信待ち':time+' 確認済み'}`:'端末内保存';
  }
  function showSaveError(error){cloudAlert=error?.message||'ネットワーク接続を確認してください。';updateScopeStatus();}
  function scheduleCloudSave(){
    if(currentMode!=='cloud'||cloudConflict||!currentUser)return;
    clearTimeout(cloudTimer);cloudTimer=setTimeout(()=>flushCloud(),900);
  }
  function stopCloudWatcher(){
    if(cloudPoll){clearInterval(cloudPoll);cloudPoll=null;}
    if(cloudWatchStop){cloudWatchStop();cloudWatchStop=null;}
    realtimeStatus='';
  }
  function startCloudWatcher(){
    stopCloudWatcher();
    const epoch=scopeEpoch;
    cloudPoll=setInterval(()=>checkCloudUpdates(),5000);
    try{cloudWatchStop=cloud.watchDoc?.(scope,()=>{
      if(epoch===scopeEpoch)checkCloudUpdates();
    },status=>{if(epoch===scopeEpoch){realtimeStatus=status;updateScopeStatus();}})||null;}catch{}
  }
  function safeToRefresh(){
    // New registration can receive changes without touching the form. Existing record edits,
    // destructive confirmations and label editing retain their original snapshot until closed.
    return [...document.querySelectorAll('dialog[open]')].every(d=>
      d.id==='accountDialog'||d.id==='settingsDialog'||d.id==='aliasManagerDialog'||
      (d.id==='productDialog'&&!$('editId').value)||d.id==='aliasChoiceDialog');
  }
  function renderSyncedState(){
    renderAll();
    // A correction learned on another family device can fill the new registration form
    // immediately; never touch a manual reading or a still-composing name.
    if($('productDialog')?.open&&!$('editId').value){
      if(activeRegisterMode==='single')refreshReadingPair($('itemName'),$('itemReading'),singleReadingControl);
      else for(const host of $('bulkRows').querySelectorAll('[data-bulk-id]')){
        const row=bulkRows.find(r=>r.id===host.dataset.bulkId);if(row)refreshBulkReading(row,host);
      }
    }
    if($('aliasManagerDialog')?.open)renderAliases();
    if(suggestInput&&suggestInput.isConnected)showSuggestions(suggestInput);
    else if(document.activeElement?.matches?.('[data-suggest]'))showSuggestions(document.activeElement);
    updateScopeStatus();
  }
  function acceptRemote(doc,choices={}){
    lastCloudCheck=Date.now();
    if(!doc){
      if(cloudDoc){cloudConflict=true;cloudConflictItems=[];cloudAlert='クラウドの保存先が見つかりません。バックアップを確認してください。';updateScopeStatus();return false;}
      cloudAlert='';updateScopeStatus();return true;
    }
    if(cloudDoc&&doc.id===cloudDoc.id&&Number(doc.revision)<Number(cloudDoc.revision))return true;
    if(cloudDoc&&doc.id===cloudDoc.id&&Number(doc.revision)===Number(cloudDoc.revision)&&!cloudConflict){
      if(!cloudBase){cloudBase=normalizedSnapshot(doc.data);cacheCloud();}
      cloudAlert='';updateScopeStatus();return true;
    }
    const remote=normalizedSnapshot(doc.data);
    if(cloudDirty&&cloudDoc&&doc.id!==cloudDoc.id){cloudConflict=true;cloudConflictItems=[];cloudAlert='共有の保存先が再作成されました。バックアップを取って確認してください。';cacheCloud();updateScopeStatus();return false;}
    if(cloudDirty){
      if(!cloudBase){
        cloudConflict=true;cloudConflictItems=[];cloudAlert='旧版の未同期データのため自動統合できません。バックアップを取ってください。';cacheCloud();updateScopeStatus();return false;
      }
      const result=sync25.reconcile(cloudBase,sharedSnapshot(),remote,choices);
      if(result.conflicts.length){
        cloudConflict=true;cloudConflictItems=result.conflicts;cloudAlert='同じ商品などの変更内容を選択してください。';cacheCloud();updateScopeStatus();return false;
      }
      state=withDeviceCompare(result.data,{data:state});
      cloudDirty=!sync25.equal(sharedSnapshot(),remote);
      saveSequence++;
    }else{state=withDeviceCompare(remote,{data:state});cloudDirty=false;}
    cloudDoc={id:doc.id,revision:doc.revision,updated_at:doc.updated_at};
    cloudBase=remote;cloudConflict=false;cloudConflictItems=[];cloudAlert='';cacheCloud();renderSyncedState();
    if(cloudDirty)scheduleCloudSave();return true;
  }
  async function flushCloud(){
    if(cloudBusy||!cloudDirty||cloudConflict||currentMode!=='cloud'||!currentUser||!cloudOpened)return;
    // A single lock serializes fetch/write; revision CAS remains the final guard against races.
    const epoch=scopeEpoch;cloudBusy=true;
    try{
      for(let attempt=0;attempt<4;attempt++){
        if(epoch!==scopeEpoch||!cloudDirty||cloudConflict)return;
        const record=sharedSnapshot(),doc=cloudDoc,version=saveSequence;
        try{
          const result=await cloud.writeDoc(scope,doc,record);
          if(epoch!==scopeEpoch)return;
          cloudDoc={id:result.id,revision:result.revision,updated_at:result.updated_at};
          cloudBase=normalizedSnapshot(record);lastCloudCheck=Date.now();cloudAlert='';
          if(saveSequence===version||sync25.equal(sharedSnapshot(),cloudBase))cloudDirty=false;
          cacheCloud();updateScopeStatus();return;
        }catch(e){
          if(epoch!==scopeEpoch)return;
          if(e.code!=='CONFLICT')throw e;
          // Rebase only against the latest confirmed base; never replace the whole remote document blindly.
          const latest=await cloud.fetchDoc(scope);
          if(epoch!==scopeEpoch)return;
          // Avoid applying remote changes to an in-progress destructive/editing dialog.
          if(!safeToRefresh()){cloudAlert='別端末の更新あり。編集を閉じると再確認します。';updateScopeStatus();return;}
          if(!acceptRemote(latest))return;
        }
      }
      cloudAlert='更新が集中しています。自動で再試行します。';updateScopeStatus();
    }catch(e){if(epoch===scopeEpoch){showSaveError(e);cacheCloud();}}
    finally{if(epoch===scopeEpoch){cloudBusy=false;if(cloudDirty&&!cloudConflict&&!cloudAlert)scheduleCloudSave();}}
  }
  async function checkCloudUpdates(force=false){
    if(currentMode!=='cloud'||!currentUser||!cloudOpened||cloudBusy||(!force&&!safeToRefresh()))return false;
    const epoch=scopeEpoch;cloudBusy=true;
    try{
      // Most polls need only a tiny revision query, not the shared JSON document.
      if(cloud.fetchMeta&&cloudBase&&!cloudConflict){
        const meta=await cloud.fetchMeta(scope);
        if(epoch!==scopeEpoch||(!force&&!safeToRefresh()))return false;
        if(meta&&cloudDoc&&meta.id===cloudDoc.id&&Number(meta.revision)===Number(cloudDoc.revision)){
          lastCloudCheck=Date.now();cloudAlert='';updateScopeStatus();return true;
        }
        if(!meta&&!cloudDoc){lastCloudCheck=Date.now();cloudAlert='';updateScopeStatus();return true;}
      }
      const doc=await cloud.fetchDoc(scope);
      if(epoch!==scopeEpoch)return false;
      if(!force&&!safeToRefresh())return false;
      const ok=acceptRemote(doc);
      return ok;
    }catch(e){if(epoch===scopeEpoch)showSaveError(e);return false;}
    finally{if(epoch===scopeEpoch){cloudBusy=false;if(cloudDirty&&!cloudConflict&&!cloudAlert)scheduleCloudSave();}}
  }
  async function refreshBeforeRegistration(){
    if(currentMode!=='cloud')return;
    // Wait for an in-flight write so duplicate checking can use the latest server state.
    const epoch=scopeEpoch;
    for(let i=0;cloudBusy&&i<30;i++)await new Promise(r=>setTimeout(r,100));
    if(epoch===scopeEpoch&&!cloudBusy)await checkCloudUpdates(true);
  }
  function cloudCache(){try{return JSON.parse(localStorage.getItem(cloudCacheKey())||'null');}catch{return null;}}
  async function openCloudScope(nextScope){
    if(!currentUser)throw Error('ログインが必要です。');
    clearTimeout(cloudTimer);stopCloudWatcher();scopeEpoch++;const openingEpoch=scopeEpoch;cloudBusy=false;cloudOpened=false;scope=nextScope;
    localStorage.setItem(CLOUD_SCOPE_KEY+currentUser.id,JSON.stringify(scope));
    const cached=cloudCache();let remote=null,fetchOK=false;
    try{remote=await cloud.fetchDoc(scope);fetchOK=true;cloudAlert='';lastCloudCheck=Date.now();}catch(e){
      if(openingEpoch!==scopeEpoch)return;
      if(!cached)throw e;
      cloudAlert='接続できないため端末内の保存済みデータを表示しています。';lastCloudCheck=0;
    }
    if(openingEpoch!==scopeEpoch)return;
    currentMode='cloud';localStorage.setItem(MODE_KEY,'cloud');
    cloudDoc=cached?.doc||null;cloudBase=cached?.base?normalizedSnapshot(cached.base):null;
    cloudConflict=false;cloudConflictItems=[];
    if(cached?.dirty){
      state=migrate(cached.data);cloudDirty=true;
      if(fetchOK){
        if(!cloudDoc&&!cloudBase)cloudBase=normalizedSnapshot(emptyState());
        if(remote&&cloudDoc&&remote.id===cloudDoc.id&&Number(remote.revision)===Number(cloudDoc.revision))cloudBase=normalizedSnapshot(remote.data);
        acceptRemote(remote);
      }
    }else if(fetchOK){
      cloudDoc=remote?{id:remote.id,revision:remote.revision,updated_at:remote.updated_at}:null;
      cloudBase=normalizedSnapshot(remote?.data||emptyState());state=withDeviceCompare(remote?.data||emptyState(),cached);cloudDirty=false;
    }else if(cached){state=migrate(cached.data);cloudBase=cloudBase||normalizedSnapshot(state);cloudDirty=false;}
    else{state=emptyState();cloudDirty=false;}
    cloudOpened=true;cacheCloud();renderAll();showApp();updateScopeStatus();startCloudWatcher();
    if(cloudDirty&&!cloudConflict&&fetchOK)scheduleCloudSave();
    if(scope.type==='personal'&&!cloudDirty&&!state.products.length&&!state.memoItems.length){
      const guest=loadGuest(),key=OFFER_MIGRATION_KEY+currentUser.id;
      if(guest.products.length&&!localStorage.getItem(key)){
        localStorage.setItem(key,'1');
        setTimeout(()=>{
          if(currentMode!=='cloud'||scope.type!=='personal'||state.products.length)return;
          if(confirm(`端末に${guest.products.length}件の商品データがあります。個人クラウドへコピーしますか？
※端末内の元データは残ります。`)){
            setCurrentData(guest);toast('端末のデータをクラウドへコピーしています。同期状態をご確認ください。');
          }
        },0);
      }
    }
  }
  async function enterCloud(){
    currentUser=cloud?.getUser?.();if(!currentUser)throw Error('ログインしてください。');
    let last={type:'personal'};
    try{last=JSON.parse(localStorage.getItem(CLOUD_SCOPE_KEY+currentUser.id)||'null')||last;}catch{}
    try{await openCloudScope(last);}catch(e){
      if(last.type==='group')await openCloudScope({type:'personal'});else throw e;
    }
  }
  function enterCloudOffline(){
    try{
      const previous=JSON.parse(localStorage.getItem(LAST_USER_KEY)||'null');if(!previous?.id)return false;
      currentUser=previous;scope=JSON.parse(localStorage.getItem(CLOUD_SCOPE_KEY+previous.id)||'null')||{type:'personal'};
      const cached=cloudCache();if(!cached?.data)return false;
      currentMode='cloud';cloudDoc=cached.doc||null;state=migrate(cached.data);
      cloudDirty=!!cached.dirty;cloudBase=cached.base?normalizedSnapshot(cached.base):(!cloudDirty?normalizedSnapshot(state):null);cloudOpened=false;cloudConflict=false;cloudConflictItems=[];cloudAlert='オフラインです。端末内のデータは利用できますが、同期できません。';
      renderAll();showApp();updateScopeStatus();return true;
    }catch{return false;}
  }
  function enterGuest(){
    clearTimeout(cloudTimer);scopeEpoch++;cloudOpened=false;cloudBusy=false;stopCloudWatcher();
    currentMode='guest';localStorage.setItem(MODE_KEY,'guest');
    state=loadGuest();renderAll();showApp();updateScopeStatus();
  }
  function getOldTrial(){try{const d=sessionStorage.getItem(SESSION_KEY);return d?JSON.parse(d):null;}catch{return null;}}
  function setCurrentData(next){state=migrate(next);save();renderAll();}
  function toast(message){const e=$('toast');e.textContent=message;e.classList.remove('hidden');clearTimeout(toastTimer);toastTimer=setTimeout(()=>e.classList.add('hidden'),3100);}

  function toast(message){const e=$('toast');e.textContent=message;e.classList.remove('hidden');clearTimeout(toastTimer);toastTimer=setTimeout(()=>e.classList.add('hidden'),2400);}
  function gross(price,mode,tax){if(price===''||price==null||!Number.isFinite(Number(price))||Number(price)<0)return null;return Number(price)*(mode==='ex'?1+Number(tax)/100:1);}
  function actualPrice(p){return gross(p.price,p.taxMode,p.tax);}
  function unitBasis(n,unit){
    const a=Number(n);if(!Number.isFinite(a)||a<=0)return null;
    // Compare compatible quantities using a shared smallest display unit.
    const normalizedUnit=str(unit).normalize('NFKC').trim();
    const u=normalizedUnit.toLowerCase();
    const mass={mg:0.001,g:1,kg:1000,t:1000000};
    const volume={ml:1,cc:1,cl:10,dl:100,l:1000};
    const length={mm:1,cm:10,m:1000};
    const area={'cm2':1,'cm²':1,'m2':10000,'m²':10000};
    if(Object.hasOwn(mass,u))return {quantity:a*mass[u],key:'mass',denom:1,suffix:'g'};
    if(Object.hasOwn(volume,u))return {quantity:a*volume[u],key:'volume',denom:1,suffix:'ml'};
    if(Object.hasOwn(length,u))return {quantity:a*length[u],key:'length',denom:1,suffix:'mm'};
    if(Object.hasOwn(area,u))return {quantity:a*area[u],key:'area',denom:1,suffix:'cm²'};
    return {quantity:a,key:`count:${normalize(normalizedUnit)}`,denom:1,suffix:normalizedUnit||'個'};
  }
  function unitPrice(p){const b=unitBasis(p.amount,p.unit),price=actualPrice(p);return b&&price!=null?`${yenUnit(price/b.quantity)}円/${b.suffix}`:'単価未登録';}
  function variantKey(p){const b=unitBasis(p.amount,p.unit);return [normalize(p.name),normalize(p.info),b?.key||p.unit,b?.quantity||p.amount].join('|');}
  function categoryName(p){return state.labels.find(x=>x.id===p.labelId)?.name||'未分類';}
  function showAuth(step='authStart'){
    $('appShell').classList.add('hidden');$('authShell').classList.remove('hidden');
    ['authStart','authLogin','authRegister','authConfirm','authReset','authNewPassword'].forEach(id=>$(id).classList.toggle('hidden',id!==step));
    $('authMessage').classList.add('hidden');if(step==='authStart')pendingRegistration=null;
  }
  function showApp(){
    $('authShell').classList.add('hidden');$('appShell').classList.remove('hidden');
    renderAll();showPage(activePage);updateScopeStatus();
  }
  function showPage(page){
    activePage=['home','products','compare','memo'].includes(page)?page:'home';
    for(const name of ['Home','Products','Compare','Memo'])$('page'+name).classList.toggle('hidden',name.toLowerCase()!==activePage);
    document.querySelectorAll('[data-nav]').forEach(b=>{const active=b.dataset.nav===activePage;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
    if(activePage==='compare'&&state.compareDate!==dateJST()){state.compareDate=dateJST();state.compareRows=defaultCompare();saveDeviceOnly();renderCompare();}
    window.scrollTo(0,0);
  }
  function productGroups(list){
    const map=new Map();for(const p of list){const key=variantKey(p);if(!map.has(key))map.set(key,[]);map.get(key).push(p);}
    return [...map.values()];
  }
  // Store illustrations reused from the unchanged v0.93 design.
  function getStoreIllustrationCategory(storeName) {
    const name = String(storeName || '').normalize('NFKC').toLowerCase();
    const has = (...words) => words.some(word => name.includes(word));
  
    if (has('amazon','アマゾン','楽天','ネット','オンライン','通販')) return 'online';
    if (has('ドラッグ','薬局','くすり','クスリ','スギ','ウエルシア','welcia','マツキヨ','マツモトキヨシ','コスモス','サンドラッグ')) return 'drug';
    if (has('ホームセンター','コーナン','カインズ','dcm','アヤハ','ナフコ','コメリ')) return 'home';
    if (has('コンビニ','セブン','ローソン','ファミマ','ファミリーマート','ミニストップ','デイリー')) return 'convenience';
    if (has('スーパー','マート','イオン','西友','平和堂','フレンドマート','バロー','ライフ','業務','マックスバリュ','ラムー','ラ・ムー','イズミヤ','アルプラザ','アル・プラザ')) return 'supermarket';
    return 'shop';
  }
  
  function storeIllustrationAccent(storeName) {
    const palette = ['#6f9d63','#c7835a','#d2a343','#6f95a8','#8f806d','#9b7f91'];
    let hash = 0;
    for (const ch of String(storeName || '')) hash = ((hash * 31) + ch.codePointAt(0)) >>> 0;
    return palette[hash % palette.length];
  }
  
  function createStoreIllustration(storeName) {
    const category = getStoreIllustrationCategory(storeName);
    const icon = document.createElement('span');
    icon.className = `store-illustration store-illustration-${category}`;
    icon.setAttribute('aria-hidden', 'true');
    icon.style.setProperty('--store-accent', storeIllustrationAccent(storeName));
  
    const svgs = {
      supermarket: `<svg viewBox="0 0 48 48" focusable="false"><rect x="7" y="19" width="34" height="22" rx="5" fill="#fffaf0"/><path d="M6 18h36l-4-9H10z" fill="var(--store-accent)"/><path d="M10 9h28l1.7 4H8.3z" fill="#f3dfb6"/><path d="M12 18v5M20 18v5M28 18v5M36 18v5" stroke="#fff" stroke-width="3" stroke-linecap="round"/><rect x="13" y="27" width="9" height="14" rx="2" fill="#d9e9d1"/><rect x="26" y="27" width="10" height="7" rx="2" fill="#f1d7a7"/></svg>`,
      drug: `<svg viewBox="0 0 48 48" focusable="false"><rect x="7" y="18" width="34" height="23" rx="5" fill="#fffaf0"/><path d="M6 18h36l-4-8H10z" fill="var(--store-accent)"/><circle cx="24" cy="29" r="8" fill="#eef5e8"/><path d="M24 24v10M19 29h10" stroke="#5d8f59" stroke-width="3.4" stroke-linecap="round"/><rect x="11" y="25" width="6" height="16" rx="2" fill="#f0ddbd"/></svg>`,
      home: `<svg viewBox="0 0 48 48" focusable="false"><path d="M6 21L24 7l18 14v20H6z" fill="#fffaf0"/><path d="M5 21L24 6l19 15-4 4-15-12L9 25z" fill="var(--store-accent)"/><rect x="12" y="27" width="10" height="14" rx="2" fill="#d8e7d0"/><path d="M29 27l7 7M36 27l-7 7" stroke="#b17a56" stroke-width="3" stroke-linecap="round"/></svg>`,
      convenience: `<svg viewBox="0 0 48 48" focusable="false"><rect x="7" y="18" width="34" height="23" rx="5" fill="#fffaf0"/><path d="M6 18h36l-3-8H9z" fill="#f1dfb9"/><path d="M10 10h7v8h-7zM17 10h7v8h-7zM24 10h7v8h-7zM31 10h7v8h-7z" fill="var(--store-accent)"/><rect x="12" y="26" width="9" height="15" rx="2" fill="#dbead3"/><rect x="26" y="26" width="10" height="7" rx="2" fill="#d8e7ef"/></svg>`,
      online: `<svg viewBox="0 0 48 48" focusable="false"><rect x="9" y="12" width="30" height="25" rx="6" fill="#fffaf0" stroke="var(--store-accent)" stroke-width="3"/><path d="M15 20h18M15 26h13" stroke="#c6b18e" stroke-width="3" stroke-linecap="round"/><path d="M29 31l9 4-4 2 2 4-3 1-2-5-3 1z" fill="var(--store-accent)"/></svg>`,
      shop: `<svg viewBox="0 0 48 48" focusable="false"><rect x="7" y="18" width="34" height="23" rx="5" fill="#fffaf0"/><path d="M6 18h36l-4-9H10z" fill="var(--store-accent)"/><path d="M10 18v5M20 18v5M28 18v5M38 18v5" stroke="#fff" stroke-width="3" stroke-linecap="round"/><rect x="12" y="27" width="10" height="14" rx="2" fill="#d9e9d1"/><rect x="27" y="27" width="9" height="8" rx="2" fill="#f0ddbd"/></svg>`
    };
    icon.innerHTML = svgs[category] || svgs.shop;
    return icon;
  }
  function storeIconMarkup(name){return name?createStoreIllustration(name).outerHTML:'';}
  function renderHome(){
    $('statProducts').innerHTML=`${productGroups(state.products).length}<small> 件</small>`;
    $('statMemo').innerHTML=`${state.memoItems.filter(x=>!x.checked).length}<small> 件</small>`;
    const recent=state.products.slice().sort((a,b)=>str(b.updatedAt).localeCompare(str(a.updatedAt))).slice(0,3);
    $('recentItems').innerHTML=recent.length?recent.map(p=>productCard([p],false)).join(''):'<div class="empty-state">登録商品がありません。</div>';
  }
  function productCard(group,buttons=true){
    const p=group[0],best=group.slice().sort((a,b)=>(actualPrice(a)??Infinity)-(actualPrice(b)??Infinity))[0];
    const price=best?actualPrice(best):null;
    const spec=`${yen(p.amount)}${p.unit}`;const info=p.info?` ・ ${html(p.info)}`:'';
    return `<article class="item-card product-variant-card">
      <div class="item-main"><b>${html(p.name)} <span class="chip">${html(categoryName(p))}</span></b>
        <small>${info?html(p.info)+' ・ ':''}${html(spec)} ・ ${group.length}店舗</small><small>${html(unitPrice(best||p))}</small></div>
      <div class="item-price"><strong>${price===null?'未登録':yen(price)+'円'}</strong><small class="store-with-art">${storeIconMarkup(best?.store)}${html(best?.store||'')}</small></div>
      ${buttons?`<details class="store-details"><summary>店舗別の価格を見る（${group.length}件）</summary>
        ${group.slice().sort((a,b)=>(actualPrice(a)??Infinity)-(actualPrice(b)??Infinity)).map(row=>`<div class="store-price-row"><div><b>${html(row.store)}</b><small>${yen(actualPrice(row)||0)}円（税込）・${html(unitPrice(row))}</small>${row.special?`<small class="sale-note">特売情報：${html(row.special)}</small>`:''}</div><div class="row-actions"><button type="button" data-memo="${html(row.id)}">買い物メモに追加</button><button type="button" data-edit="${html(row.id)}">編集</button></div></div>`).join('')}</details>`:''}
    </article>`;
  }
  // 商品一覧は「種類」でまとめる。店舗・容量・商品名が違う価格記録は、同じ種類の中で必ず別の行にする。
  // 統合するのは表示上の見出しだけで、登録データのIDや価格は変更しない。
  function kindsFromProducts(list){
    const groups=new Map();
    for(const product of list){
      const key=normalize(product.name);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(product);
    }
    return [...groups.values()];
  }
  // Ver.1.00: 種類 → メーカー・商品名 → 店舗別の価格記録。データ形式は変更しない。
  // 最安は「税込価格 / 換算済み数量」で判定し、互換性のない単位は混ぜない。
  const listFilterByKind=new Map();
  const expandedKindNames=new Set();
  const productIdentity=p=>`${normalize(p.name)}\u0000${normalize(p.info)}`;
  function manufacturerGroups(rows){
    const groups=new Map();
    for(const p of rows){const key=normalize(p.info);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(p);}
    return [...groups.entries()].map(([key,records])=>({key,records,info:records[0].info})).sort((a,b)=>compareJapanese(a.info||'〜未指定',b.info||'〜未指定'));
  }
  function unitCandidates(rows){
    const units=new Map();
    for(const row of rows){
      const base=unitBasis(row.amount,row.unit),price=actualPrice(row);
      if(!base||price===null)continue;
      const rate=price/base.quantity;
      const previous=units.get(base.key);
      if(!previous||rate<previous.rate||(rate===previous.rate&&price<previous.price))
        units.set(base.key,{row,base,rate,price});
    }
    return [...units.values()].sort((a,b)=>compareJapanese(a.base.key,b.base.key));
  }
  function compareStoreByUnit(a,b){
    const aa=unitBasis(a.amount,a.unit),bb=unitBasis(b.amount,b.unit);
    if((aa?.key||'')!==(bb?.key||''))return compareJapanese(aa?.key||'',bb?.key||'');
    const ar=aa&&actualPrice(a)!==null?actualPrice(a)/aa.quantity:Infinity;
    const br=bb&&actualPrice(b)!==null?actualPrice(b)/bb.quantity:Infinity;
    return ar-br || compareJapanese(a.store,b.store) || (a.amount-b.amount);
  }
  // 折りたたみ一覧：１行目は商品名を広く、２行目はラベル→容量→店舗と価格・単価を配置。
  function previewUnitRow(item,labelMarkup=''){
    const p=item.row;
    return `<span class="v100-preview-line">
      <span class="v100-preview-meta">
        ${labelMarkup}
        <span class="v100-preview-size">${html(yen(p.amount))}${html(p.unit)}</span>
        <span class="v100-preview-store" title="${html(p.store||'店舗未入力')}">${html(p.store||'店舗未入力')}</span>
      </span>
      <span class="v100-preview-value"><strong class="v093-best-price">${yen(item.price)}円</strong>
        <small class="v093-best-unit">${html(unitPrice(p))}</small></span>
    </span>`;
  }
  function listingStoreRow(row){
    const price=actualPrice(row);
    return `<div class="v093-store-row" data-product-row-id="${html(row.id)}">
      <div class="v093-store-main"><b>${html(row.store||'店舗未入力')}</b>
        <span class="v093-store-size">${html(yen(row.amount))}${html(row.unit)}</span>
        ${row.special?`<span class="v093-row-special">${html(row.special)}</span>`:''}
      </div>
      <div class="v093-store-value"><strong>${price===null?'未登録':yen(price)+'円'}</strong>
        <small>${html(unitPrice(row))}</small></div>
      <div class="v093-store-actions"><button type="button" data-memo="${html(row.id)}">メモに追加</button><button type="button" class="v100-danger-link" data-delete-store="${html(row.id)}" aria-label="${html(row.store||'店舗未入力')}の価格記録を削除">店舗記録を削除</button></div>
    </div>`;
  }
  function manufacturerSection(group){
    const {records,info}=group,ordered=records.slice().sort(compareStoreByUnit),unitBest=unitCandidates(records);
    const first=unitBest[0]?.row||ordered[0];
    const firstKey=first?.id;
    const others=ordered.filter(r=>r.id!==firstKey);
    const leading=first?listingStoreRow(first):'';
    // 種類タブを展開した時点ですべての店舗行を表示。二重の折りたたみは不要。
    const extra=others.map(listingStoreRow).join('');
    const bestLine=unitBest.length?unitBest.map(item=>`<span>${html(unitPrice(item.row))}（${html(item.row.store)}）</span>`).join(' ／ '):'単価未登録';
    return `<section class="v100-manufacturer" data-manufacturer-key="${html(group.key)}">
      <div class="v100-manufacturer-head"><div class="v100-manufacturer-title">
        <b>${html(info||'メーカー・商品名未指定')}</b><small>この商品の最安単価：${bestLine}</small>
      </div><div class="v100-product-actions">
        <button type="button" data-edit-group="${html(records[0].id)}" aria-label="${html(info||records[0].name)}を編集">編集</button>
        <button type="button" data-history-group="${html(records[0].id)}" aria-label="${html(info||records[0].name)}の価格履歴">履歴</button>
        <button type="button" data-merge-group="${html(records[0].id)}" aria-label="${html(info||records[0].name)}を他の商品に結合">結合</button>
        <button type="button" class="v100-danger-link" data-delete-group="${html(records[0].id)}" aria-label="${html(info||records[0].name)}をすべて削除">商品削除</button>
      </div></div>
      <div class="v100-store-list">${leading}${extra}</div>
    </section>`;
  }
  function kindGroupCard(rows){
    const p=rows[0],kindKey=normalize(p.name),options=manufacturerGroups(rows),
      selected=options.some(o=>o.key===listFilterByKind.get(kindKey))?listFilterByKind.get(kindKey):'__all__';
    const filtered=selected==='__all__'?rows:rows.filter(r=>normalize(r.info)===selected);
    const bestForUnit=unitCandidates(filtered);
    const collapsedBest=unitCandidates(rows);
    const preview=collapsedBest[0]?.row||rows[0];
    const chips=[...new Set(rows.map(r=>categoryName(r)))];
    const title=html(p.name),previewName=preview.info&&normalize(preview.info)!==normalize(p.name)?html(preview.info):'';
    const labelMarkup=chips.map(x=>`<span class="v093-label-chip">${html(x)}</span>`).join('');
    const summary=collapsedBest.length?collapsedBest.map((item,index)=>previewUnitRow(item,index===0?labelMarkup:'')).join(''):
      `<span class="v100-preview-line"><span class="v100-preview-meta">${labelMarkup}<span class="v100-preview-size">${html(yen(preview.amount))}${html(preview.unit)}</span><span class="v100-preview-store" title="${html(preview.store||'店舗未入力')}">${html(preview.store||'店舗未入力')}</span></span><small class="v100-preview-empty">価格・単価未登録</small></span>`;
    const notice=collapsedBest.length>1?'<small class="v100-mixed-note">比較できない単位は、それぞれの最安を表示</small>':'';
    const filterUI=options.length>1?`<label class="v100-filter-label">比較対象
      <select data-kind-filter="${title}" aria-label="${title}の比較対象">
        <option value="__all__" ${selected==='__all__'?'selected':''}>種類全体（全メーカー）</option>
        ${options.map(g=>`<option value="${html(g.key)}" ${selected===g.key?'selected':''}>${html(g.info||'メーカー・商品名未指定')}</option>`).join('')}
      </select></label>`:'<span class="v100-filter-single">同じ商品を店舗・容量別に比較</span>';
    const activeItems=manufacturerGroups(filtered);
    const activeBest=unitCandidates(filtered);
    const unitMessage=activeBest.length?activeBest.map(item=>`${html(unitPrice(item.row))}（${html(item.row.store||'店舗未入力')}）`).join(' ／ '):'価格未登録';
    return `<details class="v093-product-card" data-kind-key="${html(kindKey)}" ${expandedKindNames.has(kindKey)?'open':''}>
      <summary class="v093-product-summary">
        <span class="v093-summary-main"><span class="v093-name-line"><b class="v093-product-name">${title}</b>${previewName?`<span class="v093-product-info">${previewName}</span>`:''}</span></span>
        <span class="v093-best-wrap">${summary}${notice}</span><span class="v093-chevron" aria-hidden="true">›</span>
      </summary>
      <div class="v093-product-detail">
        <div class="v100-comparison-bar">${filterUI}
          <div class="v100-type-low">${selected==='__all__'?'種類全体':'選択した商品'}の最安単価：${unitMessage}</div>
        </div>
        ${activeItems.map(manufacturerSection).join('')}
      </div>
    </details>`;
  }
  function v093KanaGroup(rows){
    const r=groupReadingSortKey(rows),ch=r.charAt(0);
    if(/[a-z]/i.test(ch))return ch.toUpperCase();
    if(/[0-9]/.test(ch))return '0-9';
    const parts=[['あ',/^[ぁあぃいうぅえぇお]/],['か',/^[かがきぎくぐけげこご]/],['さ',/^[さざしじすずせぜそぞ]/],['た',/^[ただちぢっつづてでとど]/],['な',/^[なにぬねの]/],['は',/^[はばぱひびぴふぶぷへべぺほぼぽ]/],['ま',/^[まみむめも]/],['や',/^[ゃやゅゆょよ]/],['ら',/^[らりるれろ]/],['わ',/^[ゎわをん]/]];
    return parts.find(([,test])=>test.test(ch))?.[0]||'その他';
  }
  function v093GroupRank(group){
    const kana=['あ','か','さ','た','な','は','ま','や','ら','わ'];
    const idx=kana.indexOf(group);
    if(idx!==-1)return idx;
    if(/^[A-Z]$/.test(group))return 100+group.charCodeAt(0)-65;
    if(group==='0-9')return 200;
    return 300;
  }
  function updateLabelOptions(){
    const f=$('filterLabel'),old=f.value;
    f.innerHTML='<option value="all">すべての分類</option><option value="unclassified">未分類</option>'+state.labels.map(x=>`<option value="${html(x.id)}">${html(x.name)}</option>`).join('');
    f.value=[...f.options].some(x=>x.value===old)?old:'all';
    for(const sel of [...document.querySelectorAll('.js-label-select'),$('itemLabel')]){
      if(!sel)continue;const val=sel.value;sel.innerHTML='<option value="">未分類</option>'+state.labels.map(x=>`<option value="${html(x.id)}">${html(x.name)}</option>`).join('');sel.value=state.labels.some(x=>x.id===val)?val:'';
    }
  }
  function renderProducts(){
    const q=normalize($('searchProducts').value),label=$('filterLabel').value;
    const filtered=state.products.filter(p=>(label==='all'||(label==='unclassified'?!p.labelId:p.labelId===label))&&[p.name,effectiveReading(p),p.info,p.store,str(p.amount)+p.unit,...(state.nameAliases||[]).filter(a=>normalize(a.target)===normalize(p.name)).map(a=>a.alias)].some(x=>normalize(x).includes(q)));
    const groups=kindsFromProducts(filtered),sort=$('sortProducts').value;
    groups.sort((a,b)=>{
      if(sort==='recent')return Math.max(...b.map(x=>Date.parse(x.updatedAt)||0))-Math.max(...a.map(x=>Date.parse(x.updatedAt)||0));
      if(sort==='price'){const ar=Math.min(...unitCandidates(a).map(x=>x.rate)),br=Math.min(...unitCandidates(b).map(x=>x.rate));return ar-br || compareJapanese(groupReadingSortKey(a),groupReadingSortKey(b));}
      return compareJapanese(groupReadingSortKey(a),groupReadingSortKey(b)) || compareJapanese(a[0].name,b[0].name);
    });
    $('productCount').textContent=`${groups.length}種類・${filtered.length}件`;
    // 五十音順のときだけ、Ver.0.93と同じ「あ・か・さ...」区切りを表示。
    if(sort==='name')groups.sort((a,b)=>v093GroupRank(v093KanaGroup(a))-v093GroupRank(v093KanaGroup(b))||compareJapanese(groupReadingSortKey(a),groupReadingSortKey(b)));
    let lastKana='';
    $('productItems').innerHTML=groups.length?groups.map(g=>{
      const kana=sort==='name'?v093KanaGroup(g):'';
      const heading=kana&&kana!==lastKana?`<div class="v093-kana-label">${html(kana)}</div>`:'';
      lastKana=kana;
      return heading+kindGroupCard(g);
    }).join(''):'<div class="empty-state">該当する商品がありません。</div>';
  }
  function renderLabels(){
    updateLabelOptions();$('labelCount').textContent=`${state.labels.length}種類のラベル`;
    const host=$('labelItems');host.replaceChildren();
    state.labels.forEach((label,index)=>{
      const row=document.createElement('div');row.className='label-manager-row';
      const input=document.createElement('input');input.type='text';input.maxLength=32;input.value=label.name;input.setAttribute('aria-label','ラベル名');
      input.addEventListener('change',()=>{
        const name=input.value.trim();if(!name||state.labels.some(x=>x.id!==label.id&&normalize(x.name)===normalize(name))){toast('同じ名前のラベルは登録できません。');input.value=label.name;return;}
        label.name=name;save();renderAll();
      });
      const up=document.createElement('button');up.textContent='↑';up.className='outline small';up.disabled=index===0;up.onclick=()=>{[state.labels[index-1],state.labels[index]]=[state.labels[index],state.labels[index-1]];save();renderAll();};
      const down=document.createElement('button');down.textContent='↓';down.className='outline small';down.disabled=index===state.labels.length-1;down.onclick=()=>{[state.labels[index+1],state.labels[index]]=[state.labels[index],state.labels[index+1]];save();renderAll();};
      const del=document.createElement('button');del.textContent='削除';del.className='outline small';del.dataset.labelDelete=label.id;
      row.append(input,up,down,del);host.appendChild(row);
    });
  }
  // The memo is one list across all shops. Rows retain their original store and checked state.
  // Product-linked rows show the current item, store and tax-included price from the product list.
  function memoDetails(m){
    const p=state.products.find(x=>x.id===m.productId);
    return {
      kind:p?.name||m.name||'未設定',
      title:p?(p.info||p.name):m.name,
      store:p?.store||m.store||'',
      info:p?.info||m.info||'',
      amount:p?.amount??m.amount??'',
      unit:p?.unit||m.unit||'',
      price:p?actualPrice(p):(m.price===''?null:Number(m.price)),
      unitText:p?unitPrice(p):''
    };
  }
  function renderMemo(){
    const entries=state.memoItems.map(m=>({m,d:memoDetails(m)}));
    const pending=entries.filter(({m})=>!m.checked);
    $('memoCount').textContent=`未購入 ${pending.length}件 / 全${entries.length}件`;
    $('memoTotal').textContent=`${yen(pending.reduce((sum,{d})=>sum+(d.price??0),0))}円`;
    const groups=new Map();
    for(const entry of entries){
      const key=normalize(entry.d.kind);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(entry);
    }
    const sortedGroups=[...groups.values()].sort((a,b)=>a[0].d.kind.localeCompare(b[0].d.kind,'ja'));
    $('memoItems').innerHTML=sortedGroups.map(group=>`<section class="memo-kind-group" aria-label="種類：${html(group[0].d.kind)}">
      <div class="product-kind-head"><h2>${html(group[0].d.kind)}</h2><span>${group.length}件</span></div>
      <div class="memo-kind-rows">${group.map(({m,d})=>`<div class="memo-row${m.checked?' done':''}" data-memo-row-id="${html(m.id)}">
        <label class="memo-check"><input type="checkbox" data-check="${html(m.id)}" ${m.checked?'checked':''} aria-label="${html(d.title)}を購入済みにする">
          <span class="memo-description"><b class="memo-name">${html(d.title)}</b>
            <small class="memo-store-capacity">${storeIconMarkup(d.store)}<b>${html(d.store||'店舗未設定')}</b>${d.amount!==''?`<span>${html(yen(d.amount))}${html(d.unit)}</span>`:''}</small>
            ${d.unitText?`<small class="memo-unit-note">${html(d.unitText)}</small>`:''}
          </span>
        </label>
        <div class="memo-price"><strong>${d.price===null?'価格未入力':yen(d.price)+'円'}</strong>${d.price!==null?'<small>税込</small>':''}</div>
        <button class="memo-remove" type="button" data-remove-memo="${html(m.id)}">外す</button>
      </div>`).join('')}</div></section>`).join('')||'<div class="empty-state">買い物メモは空です。商品一覧から追加するか、上の入力欄から登録してください。</div>';
  }
  function addMemoProduct(id){
    const p=state.products.find(x=>x.id===id);if(!p)return;
    if(state.memoItems.some(x=>x.productId===p.id)){
      toast('この商品は買い物メモに登録済みです。');showPage('memo');return;
    }
    state.memoItems.push({id:newid(),productId:p.id,name:p.name,info:p.info,amount:p.amount,unit:p.unit,store:p.store,price:actualPrice(p)??'',checked:false});
    save();renderAll();toast(`「${p.name}」を買い物メモに追加しました。`);
  }
  function addMemoManual(e){
    e.preventDefault();
    const name=$('memoAddName').value.trim(),store=$('memoAddStore').value.trim(),price=$('memoAddPrice').value;
    if(!name){toast('商品名を入力してください。');$('memoAddName').focus();return;}
    if(price!==''&&(!Number.isFinite(Number(price))||Number(price)<0)){toast('価格を正しく入力してください。');return;}
    const refId=$('memoAddName').dataset.productId||'';
    const p=state.products.find(x=>x.id===refId);
    const originalName=p?[p.name,p.info,`${p.amount}${p.unit}`,p.store].filter(Boolean).join(' / '):'';
    // If the store or price was changed after choosing a product, keep an independent manual entry.
    const linked=!!p && normalize(name)===normalize(originalName) && normalize(store)===normalize(p.store)
      && (price===''||Math.abs(Number(price)-(actualPrice(p)??0))<0.011);
    if(linked&&state.memoItems.some(x=>x.productId===p.id)){
      toast('この商品は買い物メモに登録済みです。');return;
    }
    state.memoItems.push({id:newid(),productId:linked?p.id:'',name:linked?p.name:name,
      info:linked?p.info:'',amount:linked?p.amount:'',unit:linked?p.unit:'',
      store,price:linked?actualPrice(p)??'':price===''?'':Number(price),checked:false});
    $('memoAddName').value='';$('memoAddName').dataset.productId='';$('memoAddStore').value='';$('memoAddPrice').value='';
    save();renderAll();$('memoAddName').focus();
  }
  function calcLine(r){
    const basis=unitBasis(r.amount,r.unit);
    // The only price in this screen is the displayed tax-included amount at checkout.
    const price=gross(r.price,'inc',0);
    if(!basis||price==null)return null;
    const normalized=price/basis.quantity;
    return {key:basis.key,normalized,display:`${yenUnit(normalized)}円/${basis.suffix}`,gross:price};
  }
  function renderCompare(){
    if(!Array.isArray(state.compareRows))state.compareRows=[];
    while(state.compareRows.length<2)state.compareRows.push({id:newid(),name:'',amount:'',unit:'',price:''});
    $('compareRows').innerHTML=state.compareRows.map((r,i)=>{
      return `<div class="compare-row" data-compare-id="${html(r.id)}">
        <div class="compare-row-head"><b>商品 ${i+1}</b>${state.compareRows.length>2?`<button type="button" class="compare-remove" data-remove-compare="${html(r.id)}" aria-label="商品 ${i+1} を比較から削除">×</button>`:''}</div>
        <label class="compare-name">商品名<input data-c-field="name" data-suggest="compareItem" maxlength="80" value="${html(r.name||'')}" autocomplete="off" placeholder="例：日清キャノーラ油"></label>
        <label class="compare-amount">容量<input data-c-field="amount" type="number" min="0.001" step="any" value="${html(r.amount)}" inputmode="decimal" placeholder="例：900"></label>
        <label class="compare-unit">単位${unitField({value:r.unit,field:'c'})}</label>
        <label class="compare-price">価格<input data-c-field="price" type="number" min="0" step="any" value="${html(r.price)}" inputmode="decimal" placeholder="例：498"></label>
        <output class="compare-unit-price" aria-live="polite"></output>
      </div>`;
    }).join('');refreshCompare();
  }
  function refreshCompare(){
    const data=state.compareRows.map(r=>({row:r,calc:calcLine(r)}));
    const byUnit=new Map();
    for(const d of data){if(!d.calc)continue;const arr=byUnit.get(d.calc.key)||[];arr.push(d.calc.normalized);byUnit.set(d.calc.key,arr);}
    let comparablePairs=0;
    for(const arr of byUnit.values())if(arr.length>=2)comparablePairs++;
    for(const el of $('compareRows').querySelectorAll('[data-compare-id]')){
      const r=state.compareRows.find(x=>x.id===el.dataset.compareId);if(!r)continue;
      const calc=calcLine(r),output=el.querySelector('output');
      const sameUnit=calc?byUnit.get(calc.key):[];
      const best=calc?Math.min(...sameUnit):null;
      const isBest=!!(calc&&sameUnit.length>1&&Math.abs(best-calc.normalized)<1e-9);
      output.textContent=calc?`${isBest?'最安　':''}${yen(calc.gross)}円 ／ ${calc.display}`:'容量と価格を入力してください。';
      el.classList.toggle('is-best',isBest);
    }
    const valid=data.filter(x=>x.calc).length;
    $('compareResult').textContent=valid<2?'2件以上入力すると単価を比較できます。':
      comparablePairs?'同じ種類の単位を換算して最安を判定しています。':'単位の種類が異なるため比較できません。重さ同士・容量同士などで比較してください。';
  }
  function renderSettings(){
    $('importTrialData').classList.toggle('hidden',!getOldTrial());
    $('defaultKind').value=state.defaultMode==='bulk'?'bulk':'single';
    $('defaultPriceType').value=state.defaultPriceType==='ex'?'ex':'inc';
    $('standardTax').value=state.standardTax;$('reducedTax').value=state.reducedTax;
  }
  function renderAll(){renderLabels();renderHome();renderProducts();renderMemo();renderCompare();if(!$('settingsDialog').open)renderSettings();}
  function fillTax(select,value){
    select.innerHTML=[...new Set([state.reducedTax,state.standardTax,0,Number(value)])].filter(x=>Number.isFinite(x)&&x>=0).map(x=>`<option value="${x}">${x}%</option>`).join('');
    select.value=String(value);
  }
  function saveSettings(){
    const standard=Number($('standardTax').value),reduced=Number($('reducedTax').value);
    if($('standardTax').value===''||$('reducedTax').value===''||![standard,reduced].every(x=>Number.isFinite(x)&&x>=0&&x<=100))return toast('消費税率は0～100の数字で入力してください。');
    state.standardTax=standard;state.reducedTax=reduced;
    state.defaultMode=$('defaultKind').value==='bulk'?'bulk':'single';state.defaultPriceType=$('defaultPriceType').value==='ex'?'ex':'inc';
    save();$('settingsDialog').close();toast('設定を保存しました。');
  }
  function emptyBulkRow(){return {id:newid(),name:'',reading:'',info:'',amount:'',unit:'',price:'',special:'',labelId:'',readingManualFor:null,readingComposing:false};}
  function switchRegisterMode(mode){
    activeRegisterMode=$('editId').value?'single':(mode==='bulk'?'bulk':'single');
    $('singleFields').classList.toggle('hidden',activeRegisterMode!=='single');$('bulkFields').classList.toggle('hidden',activeRegisterMode!=='bulk');
    $('tabSingle').classList.toggle('active',activeRegisterMode==='single');$('tabBulk').classList.toggle('active',activeRegisterMode==='bulk');
    $('tabSingle').setAttribute('aria-selected',String(activeRegisterMode==='single'));$('tabBulk').setAttribute('aria-selected',String(activeRegisterMode==='bulk'));
    $('saveProductBtn').textContent=activeRegisterMode==='bulk'?'まとめて登録':'保存';
    $('productCalculated').classList.toggle('hidden',activeRegisterMode==='bulk');
    if(activeRegisterMode==='bulk')renderBulkRows();else refreshCalc();
  }
  let registrationToken=0;
  function openAdd(id=''){
    registrationToken++;
    const p=state.products.find(x=>x.id===id);
    if(id&&!p){toast('編集する商品が見つかりません。');return;}
    closeSuggestions();
    const editing=!!p;
    $('productDialog').classList.toggle('is-editing',editing);
    $('productHeading').textContent=editing?'商品編集':'商品登録';$('editId').value=p?.id||'';
    $('editItemSummary').textContent=editing?`${p.name}${p.info?' ／ '+p.info:''} ／ ${p.amount}${p.unit} ／ ${p.store}`:'';
    $('editItemSummary').classList.toggle('hidden',!editing);
    $('registerTabs').classList.toggle('hidden',editing);
    $('itemName').value=p?.name||'';resetReadingPair('itemName','itemReading',singleReadingControl);$('itemInfo').value=p?.info||'';$('itemStore').value=p?.store||'';
    $('itemAmount').value=p?.amount??'';$('itemUnit').value=p?.unit??'';$('itemPrice').value=p?.price??'';$('itemSpecial').value=p?.special||'';
    $('itemTaxMode').value=p?.taxMode||state.defaultPriceType;fillTax($('itemTax'),p?.tax??state.reducedTax);
    updateLabelOptions();$('itemLabel').value=p?.labelId||'';
    $('removeItem').classList.toggle('hidden',!p);
    $('tabBulk').disabled=!!p;$('productError').classList.add('hidden');
    bulkRows=[emptyBulkRow(),emptyBulkRow()];$('bulkStore').value='';$('bulkTaxMode').value=state.defaultPriceType;fillTax($('bulkTax'),state.reducedTax);
    switchRegisterMode(p?'single':state.defaultMode);
    if(p)$('saveProductBtn').textContent='変更を保存';
    $('productDialog').showModal();requestAnimationFrame(()=>(activeRegisterMode==='bulk'?$('bulkStore'):$('itemStore')).focus());
  }
  function renderBulkRows(){
    $('bulkRows').innerHTML=bulkRows.map((r,i)=>`<div class="bulk-registration-row" data-bulk-id="${html(r.id)}">
      <div class="bulk-row-head"><b>商品 ${i+1}</b><button type="button" class="danger-outline small" data-remove-bulk="${html(r.id)}" ${bulkRows.length<=1?'disabled':''}>削除</button></div>
      <label class="bulk-type">種類<input data-b-field="name" data-suggest="name" autocomplete="off" maxlength="80" placeholder="例：サラダ油" value="${html(r.name)}"></label>
      <label class="bulk-reading">よみがな<input data-b-field="reading" autocomplete="off" maxlength="80" placeholder="自動補完・修正可" value="${html(r.reading)}"></label>
      <label class="bulk-info">メーカー・商品名（任意）<input data-b-field="info" data-suggest="info" autocomplete="off" maxlength="80" placeholder="任意" value="${html(r.info)}"></label>
      <label class="bulk-amount">内容量<input data-b-field="amount" type="number" step="any" min="0.001" inputmode="decimal" placeholder="例：900" value="${html(r.amount)}"></label>
      <label class="bulk-unit">単位${unitField({value:r.unit,field:'b'})}</label>
      <label class="bulk-price">通常価格（円）<input data-b-field="price" type="number" min="0" step="any" inputmode="decimal" placeholder="価格" value="${html(r.price)}"></label>
      <label class="bulk-special">特売情報（任意）<input data-b-field="special" data-suggest="special" autocomplete="off" maxlength="240" placeholder="例：2個で900円" value="${html(r.special)}"></label>
      <label class="bulk-label">ラベル<select class="js-label-select" data-b-field="labelId"><option value="">未分類</option>${state.labels.map(l=>`<option value="${html(l.id)}"${l.id===r.labelId?' selected':''}>${html(l.name)}</option>`).join('')}</select></label>
    </div>`).join('');
  }
  function refreshBulkReading(row,host,force=false){
    if(!force&&row.readingComposing)return;
    const key=normalize(row.name);
    if(row.readingManualFor!==key)row.readingManualFor=null;
    if(row.readingManualFor!==key||!str(row.reading).trim())row.reading=readingCandidate(row.name);
    const field=host?.querySelector('[data-b-field="reading"]');
    if(field){field.value=row.reading;field.placeholder=key&&!row.reading?'読みが不明な場合は入力':'自動補完・修正可';}
  }
  function refreshBulkBeforeSave(){
    for(const host of $('bulkRows').querySelectorAll('[data-bulk-id]')){
      const row=bulkRows.find(r=>r.id===host.dataset.bulkId);if(!row)continue;
      for(const input of host.querySelectorAll('[data-b-field]'))row[input.dataset.bField]=input.value;
      row.readingComposing=false;refreshBulkReading(row,host,true);
    }
    for(const row of bulkRows)refreshBulkReading(row,null,true);
  }
  function refreshCalc(){
    const price=gross($('itemPrice').value,$('itemTaxMode').value,$('itemTax').value),basis=unitBasis($('itemAmount').value,$('itemUnit').value);
    $('productCalculated').textContent=price==null?'通常価格を入力してください。':`税込価格 ${yen(price)}円${basis?' ・ 単価 '+yenUnit(price/basis.quantity)+'円/'+basis.suffix:''}`;
  }
  function productInput(name,reading,info,store,amount,unit,price,special,taxMode,tax,labelId,id=''){
    return {id:id||newid(),name:name.trim(),reading:str(reading||readingCandidate(name)).trim().slice(0,80),info:info.trim(),store:store.trim(),amount:Number(amount),unit:str(unit).trim().slice(0,12),price:Number(price),special:special.trim(),taxMode,tax:Number(tax),labelId,updatedAt:timestamp(),history:[],legacyHistory:[]};
  }
  function validateProduct(p){return p.name&&p.store&&p.amount>0&&Number.isFinite(p.amount)&&Number.isFinite(p.price)&&p.price>=0&&p.unit&&Number.isFinite(p.tax)&&p.tax>=0;}
  function insertOrUpdate(products){
    const conflicts=[];for(const p of products){
      const match=state.products.find(x=>x.id!==p.id&&normalize(x.store)===normalize(p.store)&&variantKey(x)===variantKey(p));
      if(match)conflicts.push({existing:match,newItem:p});
    }
    if(conflicts.length){
      const message=`同じ商品・容量・店舗の価格が${conflicts.length}件登録済みです。\n登録済みの価格を上書きしますか？\n（キャンセルすると何も変更しません）`;
      if(!window.confirm(message))return false;
    }
    for(const p of products){
      const previous=state.products.find(x=>x.id===p.id);
      const group=state.products.find(x=>x.id!==p.id&&variantKey(x)===variantKey(p));
      if(!previous&&!p.labelId&&group)p.labelId=group.labelId;
      if(!p.reading)p.reading=previous?.reading||group?.reading||knownReading(p.name)||'';
      const match=state.products.find(x=>x.id!==p.id&&normalize(x.store)===normalize(p.store)&&variantKey(x)===variantKey(p));
      if(match){const idx=state.products.indexOf(match);const changed=Number(match.price)!==Number(p.price);
        state.products[idx]={...p,id:match.id,legacyHistory:match.legacyHistory||[],history:[...(match.history||[]),...(changed?[{at:timestamp(),before:match.price,after:p.price,store:p.store}]:[])]};
        state.products=state.products.filter(x=>x.id!==p.id||x.id===match.id);continue;}
      const idx=state.products.findIndex(x=>x.id===p.id);
      if(idx>=0){const old=state.products[idx];const changed=Number(old.price)!==Number(p.price);
        state.products[idx]={...p,legacyHistory:old.legacyHistory||[],history:[...(old.history||[]),...(changed?[{at:timestamp(),before:old.price,after:p.price,store:p.store}]:[])]};
      }else state.products.push(p);
    }
    return true;
  }
  let registrationSaving=false;
  async function submitProduct(e){
    e.preventDefault();if(registrationSaving)return;
    registrationSaving=true;$('saveProductBtn').disabled=true;$('productError').classList.add('hidden');
    const epoch=scopeEpoch,token=registrationToken,editing=!!$('editId').value;
    try{
    if(!editing)await refreshBeforeRegistration();
    if(epoch!==scopeEpoch||token!==registrationToken||!$('productDialog').open)return;
    if(cloudConflict)return showProductError('共有データが競合しています。先に設定のアカウント・保存先から競合を確認してください。');
    
    let next=[],manualReadings=[];
    if(activeRegisterMode==='single'){
      singleReadingControl.composing=false;
      refreshReadingPair($('itemName'),$('itemReading'),singleReadingControl,true);
      next=[productInput($('itemName').value,$('itemReading').value,$('itemInfo').value,$('itemStore').value,$('itemAmount').value,$('itemUnit').value,$('itemPrice').value,$('itemSpecial').value,$('itemTaxMode').value,$('itemTax').value,$('itemLabel').value,$('editId').value)];
      if($('itemPrice').value==='')next[0].price=NaN;
      if(isManualReading($('itemName').value,$('itemReading').value,singleReadingControl))
        manualReadings.push({index:0,name:next[0].name,reading:next[0].reading});
    }else{
      refreshBulkBeforeSave();
      const store=$('bulkStore').value.trim();
      const rows=bulkRows.filter(r=>r.name.trim()||r.info.trim()||r.amount!==''||r.price!==''||r.special.trim());
      if(!rows.length){showProductError('登録する商品を入力してください。');return;}
      next=rows.map(r=>productInput(r.name,r.reading,r.info,store,r.amount,r.unit,r.price,r.special,$('bulkTaxMode').value,$('bulkTax').value,r.labelId));
      rows.forEach((r,i)=>{
        if(r.price==='')next[i].price=NaN;
        if(r.readingManualFor===normalize(r.name)&&validReading(r.reading))manualReadings.push({index:i,name:next[i].name,reading:next[i].reading});
      });
    }
    if(!next.every(validateProduct))return showProductError('種類・店舗・内容量・通常価格を正しく入力してください。');
    const chosen=await resolveRegistrationNames(next);
    if(!chosen||epoch!==scopeEpoch||token!==registrationToken||!$('productDialog').open)return;
    // Check against current in-memory data; CAS/reconciliation also protects true concurrent writes.
    // Reject duplicate rows within the same batch. No silent data loss.
    const duplicateKeys=next.map(x=>`${variantKey(x)}|${normalize(x.store)}`);
    if(new Set(duplicateKeys).size!==duplicateKeys.length)return showProductError('一括登録内に同じ規格・店舗の商品が重複しています。');
    const corrections=new Map();
    for(const r of manualReadings){
      const target=next[r.index];if(!target||normalize(target.name)!==normalize(r.name))continue;
      const id=normalize(target.name),reading=normalizedReading(r.reading);
      if(corrections.has(id)&&corrections.get(id).reading!==reading)return showProductError('同じ種類のよみがなが複数あります。よみがなを統一してください。');
      corrections.set(id,{name:target.name,reading});
    }
    for(const p of next)if(corrections.has(normalize(p.name)))p.reading=corrections.get(normalize(p.name)).reading;
    if(!insertOrUpdate(next))return;
    for(const r of corrections.values())learnReading(r.name,r.reading);
    for(const entry of chosen)learnAlias(entry.alias,entry.target);
    save();renderAll();$('productDialog').close();toast(next.length===1?'商品を保存しました。':`${next.length}件の商品を登録しました。`);
    }catch(e){showProductError(e.message||'登録できませんでした。');}finally{registrationSaving=false;$('saveProductBtn').disabled=false;}
  }
  function showProductError(message){const el=$('productError');el.textContent=message;el.classList.remove('hidden');}
  function askConfirm(title,message,buttonText,callback){
    confirmAction=callback;$('confirmHeading').textContent=title;$('confirmDeleteText').textContent=message;$('confirmDelete').textContent=buttonText;
    $('confirmDeleteDialog').showModal();
  }
  function askDelete(message,callback){askConfirm('削除の確認',message,'削除する',callback);}
  function deleteProduct(){
    const id=$('editId').value,p=state.products.find(x=>x.id===id);if(!p)return;
    askDelete(`「${p.name} ${p.amount}${p.unit}（${p.store}）」を削除します。よろしいですか？`,()=>{
      state.products=state.products.filter(x=>x.id!==id);state.memoItems.forEach(m=>{if(m.productId===id)m.productId='';});
      save();renderAll();$('productDialog').close();toast('商品を削除しました。');
    });
  }
  function downloadJson(filename,data){
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  const day=dateJST;
  function exportBackup(){
    downloadJson(`PriceLog-v100-backup-${day()}.json`,{format:BACKUP_FORMAT,version:3,exportedAt:timestamp(),data:state});
    toast('バックアップを書き出しました。');
  }
  function convertV093(source){
    if(!Array.isArray(source?.products))throw Error('旧データ形式が不正です。');
    const result=emptyState();result.labels=cloneLabels(source.labels||[]);
    for(const p of source.products){
      if(!p?.name)continue;
      const rows=Array.isArray(p.stores)&&p.stores.length?p.stores:[{id:'none',store:'',price:'',amount:p.amount,unit:p.unit}];
      for(const r of rows){
        const isType=p.kind==='type';
        const val=r?.salePrice;
        const special=val!==''&&val!=null&&Number.isFinite(Number(val))?`旧データの安売価格：${val}円`:'';
        const amount=isType?(r.amount||p.amount):(p.amount||r.amount);
        const unit=isType?(r.unit||p.unit):(p.unit||r.unit);
        const id=`v093-${p.id||newid()}-${r.id||newid()}`;
        const migrated=normalizedProduct({id,name:p.name,reading:p.reading||'',info:r.productInfo||'',store:r.store||'',
          amount:amount||1,unit:unit||'個',price:r.price??'',special,taxMode:r.priceType==='ex'?'ex':'inc',
          tax:r.tax??p.defaultTax??8,labelId:p.labelId||'',updatedAt:r.updatedAt||p.updatedAt||timestamp(),
          legacyHistory:(p.history||[]).filter(h=>!h.store||!r.store||normalize(h.store)===normalize(r.store))});
        if(migrated)result.products.push(migrated);
      }
    }
    const settings=source.settings||{};
    result.reducedTax=Number(settings.reducedTax??8);result.standardTax=Number(settings.standardTax??10);
    result.defaultPriceType=settings.defaultPriceType==='ex'?'ex':'inc';
    return result;
  }
  async function readTrialFile(input,expectedFormat){
    const file=input.files?.[0];if(!file)return null;
    try{
      if(file.size>25*1024*1024)throw Error('ファイルが大きすぎます。');
      const data=JSON.parse(await file.text());
      const accepted=expectedFormat===BACKUP_FORMAT?[BACKUP_FORMAT,OLD_BACKUP_FORMAT,'PriceLog.legacy.v093']:[SHARE_FORMAT,OLD_SHARE_FORMAT];
      if(expectedFormat===BACKUP_FORMAT&&data?.app==='PriceLog'&&Array.isArray(data.data?.products)){data.format='PriceLog.legacy.v093';}
      if(!accepted.includes(data?.format)||!data?.data||!Array.isArray(data.data.products))throw Error('PriceLog用のバックアップではありません。');
      return data;
    }catch(e){toast(e.message||'ファイルを読み込めませんでした。');return null;}
    finally{input.value='';}
  }
  function importBackup(data){
    let imported;
    try{imported=data.format==='PriceLog.legacy.v093'?convertV093(data.data):migrate(data.data);}catch(e){toast('データの形式を確認してください。');return;}
    const n=imported.products.length;
    askConfirm('バックアップの読み込み',`表示中の保存先を、バックアップの商品${n}件で置き換えます。現在のデータは上書きされます。残しておきたい場合は、先に「エクスポート」でバックアップしてください。インポート時に自動ダウンロードは行いません。Ver.0.93のデータは変更しません。よろしいですか？`,'読み込む',()=>{
      setCurrentData(imported);toast(`${n}件をインポートしました。`);
    });
  }
  function renderShareList(){
    const q=normalize($('shareSearch').value);
    const matches=state.products.filter(p=>[p.name,effectiveReading(p),p.info,p.store].some(s=>normalize(s).includes(q)));
    $('shareProductItems').innerHTML=matches.map(p=>`<label class="share-item"><input type="checkbox" data-share-id="${html(p.id)}" ${shareSelected.has(p.id)?'checked':''}><span><b>${html(p.name)} ${html(p.amount)}${html(p.unit)}</b><small>${html(p.info)} ・ ${html(p.store)}</small></span></label>`).join('')||'<p class="hint">該当する商品がありません。</p>';
    $('shareCount').textContent=`${shareSelected.size}件選択`;
  }
  function shareExport(){
    if(!shareSelected.size)return toast('共有する商品を選択してください。');
    const products=state.products.filter(p=>shareSelected.has(p.id)).map(p=>({...p,reading:effectiveReading(p)||p.reading})),ids=new Set(products.map(p=>p.labelId));
    downloadJson(`PriceLog-v100-share-${day()}.json`,{format:SHARE_FORMAT,version:3,exportedAt:timestamp(),data:{products,labels:state.labels.filter(l=>ids.has(l.id)),readingOverrides:(state.readingOverrides||[]).filter(r=>products.some(p=>normalize(p.name)===r.id))}});
    $('shareDialog').close();toast(`${products.length}件の商品を書き出しました。`);
  }
  function mergeSharedFile(data){
    const incoming=cloneProducts(data.data.products),labels=cloneLabels(data.data.labels);
    askConfirm('共有データの追加','Ver.1.00Ver.1.00の共有ファイルから商品を追加します。同じIDの商品は現在のデータを残します。よろしいですか？','追加する',()=>{
      const labelMap=new Map();let addedLabels=0,added=0;
      for(const label of labels){
        const existing=state.labels.find(x=>normalize(x.name)===normalize(label.name));
        if(existing){labelMap.set(label.id,existing.id);continue;}
        if(state.labels.length>=40)continue;
        const id=state.labels.some(x=>x.id===label.id)?newid():label.id;
        state.labels.push({id,name:label.name});labelMap.set(label.id,id);addedLabels++;
      }
      const seen=new Set(state.products.map(x=>x.id));
      for(const p of incoming){if(seen.has(p.id))continue;p.labelId=labelMap.get(p.labelId)||'';state.products.push(p);seen.add(p.id);added++;}
      const importedReadings=migrate({products:[],readingOverrides:data.data.readingOverrides}).readingOverrides;
      for(const r of importedReadings)if(!(state.readingOverrides||[]).some(x=>x.id===r.id)&&state.products.some(p=>normalize(p.name)===r.id))state.readingOverrides.push(r);
      save();renderAll();toast(`商品${added}件、ラベル${addedLabels}件を追加しました。`);
    });
  }
  // Aliases are explicit, scope-local and synced with products. Fuzzy matches only suggest.
  function aliasTarget(value){
    const key=normalize(value),entry=(state.nameAliases||[]).find(a=>a.id===key);
    if(!entry)return '';
    return state.products.find(p=>normalize(p.name)===normalize(entry.target))?.name||'';
  }
  function nameMatchKey(value){
    return toHiragana(normalize(value)).replace(/挽き|挽|ひき/g,'ひき').replace(/みんち/g,'肉').replace(/合い?ひき/g,'合いひき');
  }
  function editDistance(a,b){
    let row=Array.from({length:b.length+1},(_,i)=>i);
    for(let i=1;i<=a.length;i++){const next=[i];for(let k=1;k<=b.length;k++)next[k]=Math.min(next[k-1]+1,row[k]+1,row[k-1]+(a[i-1]===b[k-1]?0:1));row=next;}
    return row[b.length];
  }
  function similarNames(name,extra=[]){
    const key=normalize(name),matchKey=nameMatchKey(name),unique=new Map();
    for(const p of [...state.products,...extra])if(p.name&&!unique.has(normalize(p.name)))unique.set(normalize(p.name),p.name);
    if(unique.has(key))return [];
    return [...unique.values()].map(value=>{
      const other=nameMatchKey(value),d=editDistance(matchKey,other),length=Math.max(matchKey.length,other.length);
      const score=other===matchKey?1:length>=4&&d<=Math.max(1,Math.floor(length*.25))?1-d/length:0;
      return {value,score};
    }).filter(x=>x.score>=.7).sort((a,b)=>b.score-a.score||compareJapanese(a.value,b.value)).slice(0,6).map(x=>x.value);
  }
  function learnAlias(alias,target){
    alias=str(alias).trim();target=str(target).trim();
    if(!alias||!target||normalize(alias)===normalize(target))return;
    const id=normalize(alias);
    state.nameAliases=(state.nameAliases||[]).filter(a=>a.id!==id);
    state.nameAliases.push({id,alias,target});
  }
  function openAliasChoice(raw,candidates){
    return new Promise(resolve=>{
      const d=$('aliasChoiceDialog');$('aliasInputName').textContent=raw;
      const sel=$('aliasCandidate');sel.replaceChildren(...candidates.map(name=>new Option(name,name)));
      let result=null;
      const close=()=>{d.removeEventListener('close',close);resolve(result);};
      d.addEventListener('close',close);
      $('aliasUseExisting').onclick=()=>{result={target:sel.value};d.close();};
      $('aliasUseSeparate').onclick=()=>{result={target:''};d.close();};
      $('aliasCancel').onclick=()=>d.close();
      closeSuggestions();d.showModal();
    });
  }
  async function resolveRegistrationNames(products){
    const learned=[],resolved=new Map(),prior=[];
    for(const p of products){
      const raw=p.name,key=normalize(raw);
      let target=resolved.get(key);
      if(target===undefined){
        const exact=[...state.products,...prior].find(x=>normalize(x.name)===key);
        target=exact?.name||aliasTarget(raw)||'';
        if(!target){
          const pending=learned.find(x=>normalize(x.alias)===key);
          if(pending)target=pending.target;
        }
        if(!target){
          const candidates=similarNames(raw,prior);
          if(candidates.length){
            const answer=await openAliasChoice(raw,candidates);
            if(!answer)return null;
            target=answer.target||raw;
            if(normalize(target)!==key)learned.push({alias:raw,target});
          }else target=raw;
        }
        resolved.set(key,target);
      }
      if(target!==p.name){const same=normalize(target)===normalize(p.name);p.name=target;if(!same)p.reading=knownReading(target)||prior.find(x=>normalize(x.name)===normalize(target))?.reading||readingCandidate(target)||'';}
      prior.push(p);
    }
    return learned;
  }
  function renderAliases(){
    const host=$('aliasItems');host.replaceChildren();
    const aliases=(state.nameAliases||[]).slice().sort((a,b)=>compareJapanese(a.alias,b.alias));
    if(!aliases.length){host.textContent='登録された別名はありません。';return;}
    for(const a of aliases){
      const row=document.createElement('div');row.className='alias-manager-row';
      const label=document.createElement('span');label.textContent=a.alias+' → '+a.target;
      const button=document.createElement('button');button.type='button';button.className='outline small';button.textContent='削除';
      button.onclick=()=>{if(!confirm('別名「'+a.alias+'」の対応を削除しますか？ 商品自体は削除されません。'))return;state.nameAliases=state.nameAliases.filter(x=>x.id!==a.id);save();renderAliases();};
      row.append(label,button);host.appendChild(row);
    }
  }

  // Free entry + suggestions on focus, isolated to this current data scope.
  function getSuggestions(input,showAll=false){
    const kind=input.dataset.suggest;const val=normalize(input.value);
    let list=[];
    if(kind==='unit')list=usedUnitSuggestions();
    if(kind==='name'){
      list=state.products.map(p=>({value:p.name}));
      for(const a of state.nameAliases||[]){
        const target=aliasTarget(a.alias);if(target&&val&&normalize(a.alias).includes(val))list.unshift({value:target,match:a.alias,display:target+'（別名：'+a.alias+'）'});
      }
    }
    if(kind==='store')list=[...state.products.slice().sort((a,b)=>str(b.updatedAt).localeCompare(str(a.updatedAt))).map(p=>p.store),...state.memoStores];
    if(kind==='special')list=state.products.map(p=>p.special).filter(Boolean);
    if(kind==='compareItem')list=[...state.products.map(p=>p.info||p.name),...state.compareRows.map(r=>r.name)].filter(Boolean);
    if(kind==='info'){
      const holder=input.closest('[data-bulk-id]');
      const category=holder ? holder.querySelector('[data-b-field="name"]')?.value : $('itemName').value;
      list=state.products.filter(p=>!category||normalize(p.name)===normalize(category)).map(p=>p.info).filter(Boolean);
    }
    if(kind==='memo'){
      list=state.products.map(p=>({value:[p.name,p.info,`${p.amount}${p.unit}`,p.store].filter(Boolean).join(' / '),productId:p.id}));
      list.push(...state.memoItems.map(x=>({value:x.name})));
    }
    const values=[];const used=new Set();
    for(const item of list){
      const x=typeof item==='string'?{value:item}:item;const key=normalize(x.value);
      if(!key||used.has(key)||(!showAll&&val&&!key.includes(val)&&!normalize(x.match).includes(val)))continue;
      used.add(key);values.push(x);if(kind!=='store'&&values.length>=(kind==='unit'?40:8))break;
    }
    return values;
  }
  function closeSuggestions(){
    $('suggestMenu').classList.add('hidden');$('suggestMenu').replaceChildren();suggestInput=null;
  }
  function showSuggestions(input,showAll=false){
    if(!input?.dataset?.suggest)return closeSuggestions();
    const results=getSuggestions(input,showAll),menu=$('suggestMenu');
    if(!results.length)return closeSuggestions();
    suggestInput=input;
    const host=input.closest('dialog')||document.body;
    if(menu.parentElement!==host)host.appendChild(menu);
    menu.replaceChildren();
    for(const item of results){
      const b=document.createElement('button');b.type='button';b.setAttribute('role','option');b.textContent=item.display||item.value;
      b.addEventListener('pointerdown',e=>e.preventDefault());
      b.addEventListener('click',()=>{
        if(!suggestInput)return;
        const target=suggestInput;target.value=item.value;
        target.dispatchEvent(new Event('input',{bubbles:true}));
        if(target.id==='memoAddName'){
          target.dataset.productId=item.productId||'';
          const p=state.products.find(x=>x.id===item.productId);
          if(p){$('memoAddStore').value=p.store;$('memoAddPrice').value=actualPrice(p)??'';}
        }
        closeSuggestions();target.focus();
      });menu.appendChild(b);
    }
    const rect=input.getBoundingClientRect(),below=window.innerHeight-rect.bottom;
    menu.style.left=`${Math.max(8,Math.min(rect.left,innerWidth-rect.width-8))}px`;
    menu.style.width=`${Math.min(Math.max(rect.width,220),innerWidth-16)}px`;
    menu.style.top=below>175?`${Math.min(rect.bottom+3,innerHeight-150)}px`:'auto';
    menu.style.bottom=below>175?'auto':`${Math.max(4,innerHeight-rect.top+4)}px`;
    menu.classList.remove('hidden');
  }
  // Open suggestions only when the field is tapped/clicked, not on automatic focus.
  // Pointerdown also closes the menu when the user taps a non-input area.
  document.addEventListener('pointerdown',e=>{
    if(!e.target.closest('#suggestMenu')&&!e.target.closest('[data-suggest]'))closeSuggestions();
  });
  document.addEventListener('click',e=>{
    const input=e.target.closest('[data-suggest]');
    if(input){showSuggestions(input,false);return;}
    if(!e.target.closest('#suggestMenu'))closeSuggestions();
  });
  document.addEventListener('input',e=>{
    if(!e.target?.matches('[data-suggest]'))return;
    if(e.target.id==='memoAddName')e.target.dataset.productId='';
    if(!e.isComposing&&(suggestInput===e.target||document.activeElement===e.target))showSuggestions(e.target);
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){closeSuggestions();return;}
    if(e.target?.matches('[data-suggest]') && (e.key==='ArrowDown'||(e.key==='Enter'&&e.target.tagName!=='TEXTAREA'))){
      if(suggestInput!==e.target){e.preventDefault();showSuggestions(e.target);}
    }
  });
  document.addEventListener('scroll',e=>{if(suggestInput && !e.target?.closest?.('#suggestMenu'))closeSuggestions();},true);
  // Supabase Auth: credentials are sent only to the configured authentication service.
  function accountError(message){const e=$('accountError');e.textContent=message;e.classList.remove('hidden');}
  async function renderAccount(){
    const active=currentMode==='cloud'&&!!currentUser;
    $('cloudControls').classList.toggle('hidden',!active);$('guestControls').classList.toggle('hidden',active);
    $('accountStatus').textContent=active?`ログイン：${currentUser.email||''} ／ 保存先：${scope.type==='group'?'家族共有':'自分だけ'}`:'現在は端末内保存で利用しています。';
    updateScopeStatus();
    $('accountError').classList.add('hidden');
    if(!active)return;
    try{
      const groups=await cloud.groups();
      $('cloudScopes').innerHTML=`<button type="button" class="outline full ${scope.type==='personal'?'selected-scope':''}" data-scope="personal">自分だけ（個人クラウド）</button>`+
        groups.map(g=>`<div class="scope-option"><button type="button" class="outline full ${scope.type==='group'&&scope.id===g.id?'selected-scope':''}" data-scope="${html(g.id)}">${html(g.name)}（家族共有）</button><div class="scope-code">招待コード：<b>${html(g.invite_code)}</b></div></div>`).join('');
    }catch(e){accountError('グループ情報を取得できません。'+e.message);}
  }
  // 商品（種類＋メーカー・商品名）単位の編集。店舗のIDと価格履歴は保持する。
  let groupEditIds=[];
  let pendingGroupEditMerge=null;
  function clearGroupEditMerge(){
    pendingGroupEditMerge=null;
    $('goMergeConflict').classList.add('hidden');
  }
  function groupEditRows(){return [...$('groupStoreRows').querySelectorAll('[data-group-row]')];}
  function addGroupEditRow(p={}){
    const el=document.createElement('div');el.className='v100-group-edit-row';
    el.dataset.groupRow=p.id||'';
    const old=!!p.id;
    el.innerHTML=`<div class="v100-group-edit-title"><b>${old?'登録済み店舗':'新しい店舗'}</b><button class="outline small" type="button" data-remove-group-row>削除</button></div>
      <div class="v100-group-edit-fields">
        <label>店舗<input data-ge="store" data-suggest="store" autocomplete="off" maxlength="60" value="${html(p.store||'')}" required></label>
        <label>容量<input data-ge="amount" type="number" min="0.001" step="any" value="${html(p.amount??'')}" required></label>
        <label>単位<input data-ge="unit" maxlength="12" value="${html(p.unit||'')}" required></label>
        <label>価格（円）<input data-ge="price" type="number" min="0" step="any" value="${html(p.price??'')}" required></label>
        <label>税込・税抜<select data-ge="taxMode"><option value="inc" ${p.taxMode!=='ex'?'selected':''}>税込</option><option value="ex" ${p.taxMode==='ex'?'selected':''}>税抜</option></select></label>
        <label>税率（%）<input data-ge="tax" type="number" min="0" max="100" step="any" value="${html(p.tax??state.reducedTax)}" required></label>
        <label class="v100-group-edit-special">特売情報（任意）<input data-ge="special" maxlength="240" value="${html(p.special||'')}"></label>
      </div>`;
    $('groupStoreRows').appendChild(el);
  }
  function openGroupEdit(id){
    const representative=state.products.find(p=>p.id===id);if(!representative)return toast('商品が見つかりません。');
    const key=productIdentity(representative),products=state.products.filter(p=>productIdentity(p)===key);
    groupEditIds=products.map(x=>x.id);
    $('groupEditName').value=representative.name;
    resetReadingPair('groupEditName','groupEditReading',groupReadingControl);
    $('groupEditInfo').value=representative.info;
    $('groupEditLabel').innerHTML='<option value="">未分類</option>'+state.labels.map(x=>`<option value="${html(x.id)}">${html(x.name)}</option>`).join('');
    $('groupEditLabel').value=representative.labelId||'';
    $('groupEditHeading').textContent=`商品編集：${representative.name}${representative.info?' '+representative.info:''}`;
    $('groupStoreRows').replaceChildren();products.forEach(addGroupEditRow);
    $('groupEditError').classList.add('hidden');
    clearGroupEditMerge();
    $('groupEditDialog').showModal();
  }
  function saveGroupEdit(e){
    e.preventDefault();
    const error=message=>{const el=$('groupEditError');el.textContent=message;el.classList.remove('hidden');};
    groupReadingControl.composing=false;refreshReadingPair($('groupEditName'),$('groupEditReading'),groupReadingControl,true);
    const name=$('groupEditName').value.trim(),reading=normalizedReading($('groupEditReading').value),info=$('groupEditInfo').value.trim(),labelId=$('groupEditLabel').value;
    if(!name)return error('種類を入力してください。');
    const rows=groupEditRows();if(!rows.length)return error('店舗を1件以上登録してください。');
    const original=state.products.filter(p=>groupEditIds.includes(p.id));
    if(!original.length)return error('元の商品が見つかりません。もう一度開いてください。');
    const newIdentity=`${normalize(name)}\u0000${normalize(info)}`;
    const duplicate=state.products.find(p=>!groupEditIds.includes(p.id)&&productIdentity(p)===newIdentity);
    if(duplicate){
      pendingGroupEditMerge={sourceId:original[0].id,targetId:duplicate.id,desiredIdentity:newIdentity};
      const targetLabel=productDisplayName(duplicate);
      $('goMergeConflict').textContent=`「${targetLabel}」へ結合する`;
      $('goMergeConflict').classList.remove('hidden');
      return error('同じ種類・メーカーの商品が既にあります。重複登録を避けるため、そのままの名前では保存できません。下のボタンから既存の商品へ結合できます。※編集画面で変更中の店舗・価格などは結合前に保存されません。');
    }
    clearGroupEditMerge();
    const entries=[];const unique=new Set();
    for(const element of rows){
      const get=field=>element.querySelector(`[data-ge="${field}"]`)?.value??'';
      const id=element.dataset.groupRow||newid(),existing=original.find(p=>p.id===id);
      const store=get('store').trim(),amount=Number(get('amount')),unit=get('unit').trim(),rawPrice=get('price'),price=Number(rawPrice),tax=Number(get('tax'));
      if(!store||!unit||!get('amount')||!Number.isFinite(amount)||amount<=0||rawPrice===''||!Number.isFinite(price)||price<0||get('tax')===''||!Number.isFinite(tax)||tax<0||tax>100)
        return error('各店舗の店名・容量・単位・価格・税率を正しく入力してください。');
      const basis=unitBasis(amount,unit),duplicateKey=`${normalize(store)}|${basis?.key||normalize(unit)}|${basis?.quantity||amount}`;
      if(unique.has(duplicateKey))return error('同じ店舗・容量・単位の重複があります。');
      unique.add(duplicateKey);
      const changed=existing&&Number(existing.price)!==price;
      const data={id,name,reading:reading||readingCandidate(name),info,labelId,store,amount,unit,price,tax,taxMode:get('taxMode'),special:get('special').trim(),
        updatedAt:timestamp(),history:existing?.history||[],legacyHistory:existing?.legacyHistory||[]};
      if(changed)data.history=[...data.history,{at:timestamp(),before:existing.price,after:price,store}];
      entries.push(data);
    }
    const removed=original.filter(p=>!entries.some(next=>next.id===p.id));
    if(removed.length&&!confirm(`${removed.length}件の店舗記録を削除します。過去の価格履歴も削除されます。よろしいですか？`))return;
    const nextIds=new Set(groupEditIds);
    state.products=[...state.products.filter(p=>!nextIds.has(p.id)),...entries];
    const oldName=original[0].name;
    if(normalize(oldName)!==normalize(name)&&!state.products.some(p=>normalize(p.name)===normalize(oldName))){
      for(const a of state.nameAliases||[])if(normalize(a.target)===normalize(oldName))a.target=name;
      state.nameAliases=(state.nameAliases||[]).filter(a=>a.id!==normalize(a.target));
    }
    if(removed.length){const removedIds=new Set(removed.map(p=>p.id));state.memoItems.forEach(m=>{if(removedIds.has(m.productId))m.productId='';});}
    if(isManualReading(name,reading,groupReadingControl))learnReading(name,reading);
    save();renderAll();$('groupEditDialog').close();toast('商品と店舗ごとの価格を保存しました。');
  }
  function openGroupHistory(id){
    const p=state.products.find(x=>x.id===id);if(!p)return;
    const rows=state.products.filter(x=>productIdentity(x)===productIdentity(p));
    const events=rows.flatMap(row=>[
      ...(row.history||[]).map(h=>({at:h.at,before:h.before,after:h.after,store:h.store||row.store,amount:row.amount,unit:row.unit,note:h.note||''})),
      ...(row.legacyHistory||[]).map(h=>({at:h.updatedAt,before:h.beforePrice,after:h.afterPrice,store:h.store||row.store,amount:row.amount,unit:row.unit,note:h.note||''}))
    ]).sort((a,b)=>str(b.at).localeCompare(str(a.at)));
    $('historyHeading').textContent=`価格変更履歴：${p.name}${p.info?' '+p.info:''}`;
    $('historyContent').innerHTML=events.length?events.map(h=>`<div class="history-row">
      <small>${html(str(h.at).slice(0,10))} ・ ${html(h.store)} ・ ${html(yen(h.amount))}${html(h.unit)}</small>
      <b>${h.before==null?'未設定':html(h.before)+'円'} → ${h.after==null?'未設定':html(h.after)+'円'}</b>${h.note?`<small class="v100-history-note">${html(h.note)}</small>`:''}</div>`).join(''):'<p class="hint">価格変更履歴はありません。</p>';
    $('historyDialog').showModal();
  }
  // Rev.23: 店舗記録だけの削除。最後の1件は商品自体が消えることを明示する。
  const productDisplayName=p=>[p?.name,p?.info].filter(Boolean).join(' ');
  function detachMemoLinks(ids){
    const gone=new Set(ids);
    state.memoItems.forEach(m=>{if(gone.has(m.productId))m.productId='';});
  }
  function deleteStoreRecord(id){
    const record=state.products.find(p=>p.id===id);if(!record)return toast('店舗記録が見つかりません。');
    const group=state.products.filter(p=>productIdentity(p)===productIdentity(record));
    const last=group.length===1;
    askDelete(`「${productDisplayName(record)}」の「${record.store||'店舗未入力'}／${yen(record.amount)}${record.unit}／${actualPrice(record)===null?'価格未登録':yen(actualPrice(record))+'円'}」の店舗記録を削除します。${last?'最後の店舗記録のため、この商品自体も一覧から削除されます。':'ほかの店舗記録は残ります。'}価格履歴は削除され、買い物メモは独立したメモとして残ります。よろしいですか？`,()=>{
      if(!state.products.some(p=>p.id===id))return toast('削除対象が見つかりません。');
      state.products=state.products.filter(p=>p.id!==id);
      detachMemoLinks([id]);save();renderAll();toast(last?'商品を削除しました。':'店舗記録を削除しました。');
    });
  }
  // Rev.23: 「種類＋メーカー・商品名」を一つの商品として削除する。
  function deleteProductGroup(id){
    const record=state.products.find(p=>p.id===id);if(!record)return toast('商品が見つかりません。');
    const identity=productIdentity(record),group=state.products.filter(p=>productIdentity(p)===identity);
    askDelete(`「${productDisplayName(record)}」を商品ごと削除します。${group.length}件の店舗・容量の記録と価格履歴が消えます。ほかの商品は削除しません。買い物メモは独立したメモとして残ります。よろしいですか？`,()=>{
      const removed=state.products.filter(p=>productIdentity(p)===identity);
      state.products=state.products.filter(p=>productIdentity(p)!==identity);
      detachMemoLinks(removed.map(p=>p.id));save();renderAll();toast('商品を削除しました。');
    });
  }
  // 同一店舗・同一換算数量のレコードを衝突と判定。別容量や別単位は残す。
  function mergeRowKey(p){
    const basis=unitBasis(p.amount,p.unit);
    return `${normalize(p.store)}\u0000${basis?.key||normalize(p.unit)}\u0000${basis?.quantity||p.amount}`;
  }
  let mergeSourceIdentity='';
  function mergeCandidates(){
    const map=new Map();
    for(const row of state.products){
      const key=productIdentity(row);if(key===mergeSourceIdentity)continue;
      if(!map.has(key))map.set(key,[]);map.get(key).push(row);
    }
    return [...map.values()].sort((a,b)=>compareJapanese(productDisplayName(a[0]),productDisplayName(b[0])));
  }
  function mergeSelection(){
    const target=state.products.find(p=>p.id===$('mergeDestination').value);
    const source=state.products.filter(p=>productIdentity(p)===mergeSourceIdentity);
    const destination=target?state.products.filter(p=>productIdentity(p)===productIdentity(target)):[];
    const keys=new Set(destination.map(mergeRowKey));
    const collisions=source.filter(p=>keys.has(mergeRowKey(p))).length;
    return {source,target,destination,collisions};
  }
  function renderMergePreview(){
    const {source,target,destination,collisions}=mergeSelection();
    $('mergePreview').textContent=target&&source.length?
      `結合元：${productDisplayName(source[0])}（${source.length}記録）\n結合先：${productDisplayName(target)}（${destination.length}記録）\n重複する店舗・容量：${collisions}件\n${collisions?'重複分は結合先の現在価格を優先し、結合元の価格と履歴は「履歴」に残します。':'すべての店舗記録を結合先に追加します。'}`:
      '結合先の商品を選択してください。';
    $('confirmMerge').disabled=!target||!source.length;
  }
  function openMergeProduct(id,preferredTargetId=''){
    const representative=state.products.find(p=>p.id===id);if(!representative)return;
    mergeSourceIdentity=productIdentity(representative);
    const options=mergeCandidates();
    if(!options.length)return toast('結合先の商品がありません。先に結合先を登録してください。');
    $('mergeSourceLabel').textContent=productDisplayName(representative);
    $('mergeDestination').innerHTML='<option value="">結合先を選んでください</option>'+options.map(rows=>
      `<option value="${html(rows[0].id)}">${html(productDisplayName(rows[0]))}（${rows.length}件）</option>`).join('');
    const preferred=state.products.find(p=>p.id===preferredTargetId);
    const candidate=preferred&&options.find(rows=>productIdentity(rows[0])===productIdentity(preferred));
    $('mergeDestination').value=candidate?candidate[0].id:'';
    renderMergePreview();$('mergeProductDialog').showModal();
  }
  function confirmProductMerge(){
    const {source,target,destination,collisions}=mergeSelection();
    if(!target||!source.length||productIdentity(target)===mergeSourceIdentity)return;
    const label=`「${productDisplayName(source[0])}」 → 「${productDisplayName(target)}」`;
    askConfirm('商品の結合',`${label}に結合します。${source.length}件の記録を移動し、${collisions}件の重複店舗・容量は結合先の価格を残します。結合元の現在価格と履歴は結合先の「履歴」に記録します。結合後は元の商品を単独では元に戻せません。よろしいですか？`,'結合する',()=>{
      // 確認時に再検証。共有中の別端末から同期で変わっていたら中断。
      const refreshed=mergeSelection();
      if(!refreshed.target||!refreshed.source.length||productIdentity(refreshed.target)===mergeSourceIdentity){toast('商品情報が変わったため結合を中止しました。');return;}
      const destinationRows=refreshed.destination;
      const destMap=new Map(destinationRows.map(p=>[mergeRowKey(p),p]));
      const moved=[],remapped=new Map();
      for(const original of refreshed.source){
        const dup=destMap.get(mergeRowKey(original));
        if(dup){
          const note=`結合元「${productDisplayName(original)}」`;
          dup.history=[...(dup.history||[]),...(original.history||[]).map(h=>({...h,note:[h.note,note].filter(Boolean).join(' / ')})),
            ...(original.price===''?[]:[{at:original.updatedAt||timestamp(),before:null,after:original.price,store:original.store,note:note+'の登録価格'}])];
          dup.legacyHistory=[...(dup.legacyHistory||[]),...(original.legacyHistory||[]).map(h=>({...h,note:[h.note,note].filter(Boolean).join(' / ')}))];
          dup.updatedAt=timestamp();
          remapped.set(original.id,dup.id);
        }else{
          moved.push({...original,name:refreshed.target.name,reading:refreshed.target.reading,info:refreshed.target.info,labelId:refreshed.target.labelId});
          destMap.set(mergeRowKey(original),moved[moved.length-1]);
        }
      }
      const removeIds=new Set(refreshed.source.map(p=>p.id));
      state.products=[...state.products.filter(p=>!removeIds.has(p.id)),...moved];
      const from=refreshed.source[0].name,to=refreshed.target.name;
      if(normalize(from)!==normalize(to)&&!state.products.some(p=>normalize(p.name)===normalize(from))){
        for(const a of state.nameAliases||[])if(normalize(a.target)===normalize(from))a.target=to;
        state.nameAliases=(state.nameAliases||[]).filter(a=>a.id!==normalize(a.target));
        learnAlias(from,to);
      }
      state.memoItems.forEach(m=>{if(remapped.has(m.productId))m.productId=remapped.get(m.productId);});
      // 既存のメモの購入済み状態・店名等は維持。重複は勝手に削除しない。
      listFilterByKind.clear();save();renderAll();$('mergeProductDialog').close();
      toast(`商品を結合しました（${refreshed.source.length}件、重複${refreshed.collisions}件）。`);
    });
  }

  function openHistory(id){
    const p=state.products.find(x=>x.id===id);if(!p)return;
    const list=[...(p.history||[]).map(x=>({at:x.at,before:x.before,after:x.after,store:x.store})),
      ...(p.legacyHistory||[]).map(x=>({at:x.updatedAt,before:x.beforePrice,after:x.afterPrice,store:x.store}))]
      .sort((a,b)=>str(b.at).localeCompare(str(a.at)));
    $('historyHeading').textContent=`価格変更履歴：${p.name}`;
    $('historyContent').innerHTML=list.length?list.map(x=>`<div class="history-row"><small>${html(str(x.at).slice(0,10))} ・ ${html(x.store||p.store)}</small><b>${x.before==null?'未設定':html(x.before)+'円'} → ${x.after==null?'未設定':html(x.after)+'円'}</b></div>`).join(''):'<p class="hint">変更履歴はありません。</p>';
    $('historyDialog').showModal();
  }
  $('chooseLogin').addEventListener('click',()=>showAuth('authLogin'));
  $('chooseRegister').addEventListener('click',()=>showAuth('authRegister'));
  $('chooseGuest').addEventListener('click',enterGuest);
  document.querySelectorAll('.auth-back').forEach(x=>x.addEventListener('click',()=>showAuth()));
  $('backRegister').addEventListener('click',()=>showAuth('authRegister'));
  document.querySelectorAll('.reveal').forEach(btn=>btn.addEventListener('click',()=>{
    const input=btn.previousElementSibling,visible=input.type==='password';input.type=visible?'text':'password';btn.classList.toggle('visible',visible);
    btn.setAttribute('aria-pressed',str(visible));btn.setAttribute('aria-label',visible?'パスワードを非表示':'パスワードを表示');
  }));
  const authNotice=msg=>{$('authMessage').textContent=msg;$('authMessage').classList.remove('hidden');};
  $('loginForm').addEventListener('submit',async e=>{
    e.preventDefault();const f=e.currentTarget,email=f.elements.email.value.trim().toLowerCase(),password=f.elements.password.value;
    if(!email.endsWith('@gmail.com'))return authNotice('Gmailアドレスを入力してください。');
    try{await cloud.init();await cloud.login(email,password);f.elements.password.value='';await enterCloud();}
    catch(error){authNotice('ログインまたはクラウド接続に失敗しました。'+(error?.message||''));}
  });
  $('registerForm').addEventListener('submit',e=>{
    e.preventDefault();const form=e.currentTarget,email=form.elements.email.value.trim().toLowerCase(),password=form.elements.password.value;
    if(!/^[^\s@]+@gmail\.com$/.test(email))return authNotice('Gmailアドレスを入力してください。');
    if(password.length<8)return authNotice('パスワードは8文字以上で入力してください。');
    pendingRegistration={email,password};showAuth('authConfirm');
  });
  $('confirmForm').addEventListener('submit',async e=>{
    e.preventDefault();const form=e.currentTarget,email=form.elements.email.value.trim().toLowerCase(),password=form.elements.password.value;
    if(!pendingRegistration||email!==pendingRegistration.email||password!==pendingRegistration.password)return authNotice('確認用のGmailアドレスまたはパスワードが一致しません。');
    try{
      if(!cloud)throw Error('認証サービスを読み込めません。');
      await cloud.init();const result=await cloud.register(email,password);
      pendingRegistration=null;form.reset();$('registerForm').reset();
      if(result.hasSession){await enterCloud();}
      else{showAuth('authLogin');authNotice('確認メールを送信しました。Gmailに届いたリンクで認証し、その後ログインしてください。');}
    }catch(error){authNotice('登録できませんでした。'+(error?.message||''));}
  });
  $('passwordForgot').addEventListener('click',()=>showAuth('authReset'));
  $('loginGoogle').addEventListener('click',async()=>{
    // 認証後のリダイレクトではJSが最初から実行されるため、ログイン試行中であることを保存。
    localStorage.setItem(OAUTH_PENDING_KEY,String(Date.now()));
    try{await cloud.init();await cloud.googleLogin();}
    catch(e){clearOAuthPending();authNotice('Googleログインを開始できません。'+e.message);}
  });
  $('resetForm').addEventListener('submit',async e=>{
    e.preventDefault();const email=e.currentTarget.elements.email.value.trim().toLowerCase();
    try{await cloud.init();await cloud.resetPassword(email);authNotice('再設定用のメールを送信しました。Gmailをご確認ください。');}
    catch(error){authNotice('メールを送信できませんでした。'+(error?.message||''));}
  });
  $('newPasswordForm').addEventListener('submit',async e=>{
    e.preventDefault();const password=e.currentTarget.elements.password.value;
    if(password.length<8)return authNotice('パスワードは8文字以上で入力してください。');
    try{await cloud.updatePassword(password);e.currentTarget.reset();showAuth('authLogin');authNotice('パスワードを変更しました。ログインしてください。');}
    catch(error){authNotice('パスワードを変更できませんでした。'+(error?.message||''));}
  });
  $('openSettings').addEventListener('click',()=>{renderSettings();$('settingsDialog').showModal();});
  $('saveSettings').addEventListener('click',saveSettings);
  $('openAdd').addEventListener('click',()=>openAdd());
  // Rev.26: derive from final product name (not the IME's partial composition).
  bindReadingPair('itemName','itemReading',singleReadingControl);
  bindReadingPair('groupEditName','groupEditReading',groupReadingControl);
  $('productForm').addEventListener('submit',submitProduct);
  $('removeItem').addEventListener('click',deleteProduct);
  for(const id of ['itemPrice','itemAmount','itemUnit','itemTaxMode','itemTax'])$(id).addEventListener('input',refreshCalc);
  document.querySelectorAll('[data-register-mode]').forEach(b=>b.addEventListener('click',()=>switchRegisterMode(b.dataset.registerMode)));
  $('addBulkRow').addEventListener('click',()=>{bulkRows.push(emptyBulkRow());renderBulkRows();});
  $('bulkRows').addEventListener('click',e=>{
    const b=e.target.closest('[data-remove-bulk]');if(!b||bulkRows.length<=1)return;
    bulkRows=bulkRows.filter(r=>r.id!==b.dataset.removeBulk);renderBulkRows();
  });
  const bulkReadingRow=e=>{
    const host=e.target.closest('[data-bulk-id]'),row=bulkRows.find(x=>x.id===host?.dataset.bulkId);return {host,row};
  };
  const updateBulk=e=>{
    const field=e.target.dataset.bField;if(!field)return;
    const {host,row}=bulkReadingRow(e);if(!row)return;
    row[field]=e.target.value;
    if(field==='reading'){row.name=host.querySelector('[data-b-field="name"]')?.value??row.name;row.readingManualFor=normalize(row.name);}
    if(field==='name'){
      if(e.type==='change'||e.type==='focusout')row.readingComposing=false;
      if(!e.isComposing&&!row.readingComposing)refreshBulkReading(row,host,true);
    }
  };
  $('bulkRows').addEventListener('input',updateBulk);
  $('bulkRows').addEventListener('change',updateBulk);
  $('bulkRows').addEventListener('focusout',e=>{if(e.target.dataset.bField==='name')updateBulk(e);});
  $('bulkRows').addEventListener('compositionstart',e=>{if(e.target.dataset.bField==='name'){const {row}=bulkReadingRow(e);if(row)row.readingComposing=true;}});
  $('bulkRows').addEventListener('compositionend',e=>{
    if(e.target.dataset.bField!=='name')return;
    const {row,host}=bulkReadingRow(e);if(!row)return;row.name=e.target.value;row.readingComposing=false;refreshBulkReading(row,host,true);
  });
  document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>$(b.dataset.close).close()));
  for(const id of ['settingsDialog','productDialog','confirmDeleteDialog','labelManagerDialog','shareDialog','accountDialog','historyDialog','groupEditDialog','mergeProductDialog','aliasManagerDialog','aliasChoiceDialog','syncConflictDialog']){
    $(id).addEventListener('click',e=>{if(e.target===$(id))$(id).close();});
    $(id).addEventListener('close',()=>{closeSuggestions();if(safeToRefresh())checkCloudUpdates();});
  }
  document.addEventListener('click',e=>{
    const el=e.target.closest('[data-nav],[data-jump],[data-edit-group],[data-history-group],[data-merge-group],[data-delete-group],[data-delete-store],[data-edit],[data-history],[data-memo],[data-check],[data-remove-memo],[data-label-delete]');if(!el)return;
    if(el.dataset.nav){showPage(el.dataset.nav);return;}
    if(el.dataset.jump){showPage(el.dataset.jump);return;}
    if(el.dataset.editGroup){openGroupEdit(el.dataset.editGroup);return;}
    if(el.dataset.historyGroup){openGroupHistory(el.dataset.historyGroup);return;}
    if(el.dataset.mergeGroup){openMergeProduct(el.dataset.mergeGroup);return;}
    if(el.dataset.deleteGroup){deleteProductGroup(el.dataset.deleteGroup);return;}
    if(el.dataset.deleteStore){deleteStoreRecord(el.dataset.deleteStore);return;}
    if(el.dataset.edit){openAdd(el.dataset.edit);return;}
    if(el.dataset.history){openHistory(el.dataset.history);return;}
    if(el.dataset.memo){addMemoProduct(el.dataset.memo);return;}
    if(el.dataset.removeMemo){state.memoItems=state.memoItems.filter(x=>x.id!==el.dataset.removeMemo);save();renderAll();return;}
    if(el.dataset.labelDelete){
      const id=el.dataset.labelDelete,name=state.labels.find(x=>x.id===id)?.name||'';
      askDelete(`ラベル「${name}」を削除します。商品は削除せず未分類に移動します。よろしいですか？`,()=>{
        state.labels=state.labels.filter(x=>x.id!==id);state.products.forEach(p=>{if(p.labelId===id)p.labelId='';});save();renderAll();toast('ラベルを削除しました。');
      });
    }
  });
  document.addEventListener('change',e=>{
    const id=e.target?.dataset?.check;if(!id)return;
    const item=state.memoItems.find(x=>x.id===id);if(item){item.checked=e.target.checked;save();renderMemo();renderHome();}
  });
  // 種類ごとの比較対象切替と展開状態は画面内だけで保持（データを書き換えない）。
  document.addEventListener('change',e=>{
    const select=e.target.closest('[data-kind-filter]');if(!select)return;
    const kind=normalize(select.dataset.kindFilter);
    listFilterByKind.set(kind,select.value);
    expandedKindNames.add(kind);
    // フィルターの変更は該当する種類だけを再描画。他商品の開閉状態を維持する。
    const card=select.closest('.v093-product-card');
    const item=state.products.filter(x=>normalize(x.name)===kind);
    if(card&&item.length){card.outerHTML=kindGroupCard(item);}
  });
  document.addEventListener('toggle',e=>{
    const el=e.target;
    if(!el?.matches?.('#productItems > details.v093-product-card')||!el.isConnected)return;
    if(el.open){
      // 一覧は常に1種類だけ展開。切替先を開いた時に以前の商品を閉じる。
      expandedKindNames.clear();
      expandedKindNames.add(el.dataset.kindKey);
      document.querySelectorAll('#productItems > details.v093-product-card[open]').forEach(other=>{
        if(other!==el)other.open=false;
      });
    }else expandedKindNames.delete(el.dataset.kindKey);
  },true);
  $('mergeDestination').addEventListener('change',renderMergePreview);
  $('confirmMerge').addEventListener('click',confirmProductMerge);
  $('groupEditForm').addEventListener('submit',saveGroupEdit);
  // 既存商品の名称に変えた場合、編集では上書きせず、安全な結合操作へ移る。
  $('goMergeConflict').addEventListener('click',()=>{
    const pending=pendingGroupEditMerge;
    if(!pending)return;
    const currentIdentity=`${normalize($('groupEditName').value.trim())}\u0000${normalize($('groupEditInfo').value.trim())}`;
    const source=state.products.find(p=>p.id===pending.sourceId);
    const destination=state.products.find(p=>p.id===pending.targetId);
    if(currentIdentity!==pending.desiredIdentity||!source||!destination||
       productIdentity(destination)!==pending.desiredIdentity||!groupEditIds.includes(source.id)){
      clearGroupEditMerge();
      const el=$('groupEditError');el.textContent='商品情報が変わりました。もう一度「変更を保存」を押してください。';el.classList.remove('hidden');
      return;
    }
    if(!confirm('既存の商品への結合画面を開きます。\n編集中の価格・容量・店舗などの未保存変更は反映されません。結合元の現在の登録データを引き継ぎます。続けますか？'))return;
    clearGroupEditMerge();
    $('groupEditDialog').close();
    openMergeProduct(source.id,destination.id);
  });
  for(const id of ['groupEditName','groupEditInfo'])$(id).addEventListener('input',clearGroupEditMerge);
  $('addGroupStore').addEventListener('click',()=>addGroupEditRow());
  $('groupStoreRows').addEventListener('click',e=>{
    const b=e.target.closest('[data-remove-group-row]');if(!b)return;
    if(groupEditRows().length<=1)return toast('店舗は1件以上必要です。');
    b.closest('[data-group-row]').remove();
  });
  $('searchProducts').addEventListener('input',renderProducts);
  $('filterLabel').addEventListener('change',renderProducts);$('sortProducts').addEventListener('change',renderProducts);
  $('memoAddForm').addEventListener('submit',addMemoManual);
  $('manageLabels').addEventListener('click',()=>$('labelManagerDialog').showModal());
  $('addLabel').addEventListener('click',()=>{
    const f=$('newLabel'),name=f.value.trim();if(!name)return f.focus();
    if(state.labels.some(x=>normalize(x.name)===normalize(name)))return toast('同じ名前のラベルが登録されています。');
    if(state.labels.length>=40)return toast('ラベルは40種類まで登録できます。');
    state.labels.push({id:newid(),name});f.value='';save();renderAll();f.focus();
  });
  $('newLabel').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('addLabel').click();}});
  $('exportBackup').addEventListener('click',exportBackup);
  $('importBackup').addEventListener('click',()=>$('backupFileInput').click());
  $('importTrialData').addEventListener('click',()=>{
    const src=getOldTrial();if(!src)return toast('試験版のデータが見つかりません。');
    if(!confirm('現在表示中のデータをバックアップに書き出してから、以前の試験版のデータに入れ替えますか？'))return;
    downloadJson(`PriceLog-v100-before-trial-transfer-${day()}.json`,{format:BACKUP_FORMAT,version:3,data:state});
    setCurrentData(src);toast('試験版のデータを引き継ぎました。');
  });
  $('backupFileInput').addEventListener('change',async()=>{const f=await readTrialFile($('backupFileInput'),BACKUP_FORMAT);if(f)importBackup(f);});
  $('shareProducts').addEventListener('click',()=>{shareSelected.clear();$('shareSearch').value='';renderShareList();$('shareDialog').showModal();});
  $('shareSearch').addEventListener('input',renderShareList);
  $('shareAll').addEventListener('click',()=>{for(const p of state.products)if([p.name,p.info,p.store].some(x=>normalize(x).includes(normalize($('shareSearch').value))))shareSelected.add(p.id);renderShareList();});
  $('shareNone').addEventListener('click',()=>{for(const x of $('shareProductItems').querySelectorAll('[data-share-id]'))shareSelected.delete(x.dataset.shareId);renderShareList();});
  $('shareProductItems').addEventListener('change',e=>{if(!e.target.dataset.shareId)return;
    if(e.target.checked)shareSelected.add(e.target.dataset.shareId);else shareSelected.delete(e.target.dataset.shareId);renderShareList();});
  $('shareExport').addEventListener('click',shareExport);
  $('mergeSharedData').addEventListener('click',()=>$('sharedFileInput').click());
  $('sharedFileInput').addEventListener('change',async()=>{const f=await readTrialFile($('sharedFileInput'),SHARE_FORMAT);if(f)mergeSharedFile(f);});
  $('deleteAll').addEventListener('click',()=>askDelete('表示中の商品情報を全て削除します。この操作は元に戻せません。削除してもよろしいですか？',()=>{
    state.products=[];state.memoItems=[];state.memoStores=[];state.nameAliases=[];state.readingOverrides=[];save();renderAll();toast('商品情報を全て削除しました。');
  }));
  $('confirmDelete').addEventListener('click',()=>{const f=confirmAction;confirmAction=null;$('confirmDeleteDialog').close();if(f)f();});
  $('manageAliases').addEventListener('click',()=>{renderAliases();$('aliasManagerDialog').showModal();});
  $('accountManage').addEventListener('click',async()=>{$('settingsDialog').close();$('accountDialog').showModal();await renderAccount();});
  $('goCloud').addEventListener('click',()=>{$('accountDialog').close();showAuth();});
  $('switchGuest').addEventListener('click',()=>{
    if(cloudDirty&&!confirm('クラウドへ未同期の変更があります。端末には残しますが、クラウドにはまだ保存されません。端末内保存に切り替えますか？'))return;
    $('accountDialog').close();enterGuest();
  });
  $('signOut').addEventListener('click',async()=>{
    if(cloudDirty&&!confirm('クラウドに未同期のデータがあります。現在の端末には残しますが、ログアウトしますか？'))return;
    try{await cloud.logout();currentUser=null;clearTimeout(cloudTimer);scopeEpoch++;cloudOpened=false;cloudBusy=false;stopCloudWatcher();currentMode='';localStorage.removeItem(MODE_KEY);
      localStorage.removeItem(LAST_USER_KEY);$('accountDialog').close();showAuth();}catch(e){accountError(e.message);}
  });
  $('createCloudGroup').addEventListener('click',async()=>{
    const name=$('groupName').value.trim();if(!name)return accountError('グループ名を入力してください。');
    try{await cloud.createGroup(name);$('groupName').value='';await renderAccount();}
    catch(e){accountError('共有グループを作成できません。'+e.message);}
  });
  $('joinCloudGroup').addEventListener('click',async()=>{
    const code=$('groupCode').value.trim();if(!code)return accountError('招待コードを入力してください。');
    try{await cloud.joinGroup(code);$('groupCode').value='';await renderAccount();}
    catch(e){accountError('共有グループに参加できません。'+e.message);}
  });
  $('cloudScopes').addEventListener('click',async e=>{
    const button=e.target.closest('[data-scope]');if(!button)return;
    if(cloudDirty&&!confirm('未同期の変更があります。この保存先にデータは残しますが、切り替えますか？'))return;
    const next=button.dataset.scope==='personal'?{type:'personal'}:{type:'group',id:button.dataset.scope};
    try{await openCloudScope(next);await renderAccount();}
    catch(err){accountError('保存先を切り替えられません。'+err.message);}
  });
  $('resolveSyncConflict').addEventListener('click',()=>{
    const d=$('syncConflictDialog'),host=$('syncConflictItems');host.replaceChildren();
    const revision=cloudDoc?.revision,epoch=scopeEpoch,version=saveSequence,snapshot=cloudConflictItems.slice();
    for(const [i,c] of snapshot.entries()){
      const row=document.createElement('section');row.className='sync-conflict-row';
      const h=document.createElement('b');h.textContent=c.title;
      const makeChoice=(value,caption,detail)=>{
        const wrap=document.createElement('label');wrap.className='sync-choice';
        const radio=document.createElement('input');radio.type='radio';radio.name='conflict-'+i;radio.value=value;
        const copy=document.createElement('span');copy.textContent=caption+'：'+detail;wrap.append(radio,copy);return wrap;
      };
      row.append(h,makeChoice('remote','クラウド',c.remote),makeChoice('local','この端末',c.local));host.appendChild(row);
    }
    $('syncConflictError').classList.add('hidden');
    $('applySyncConflict').onclick=async()=>{
      const choices={};
      for(let i=0;i<snapshot.length;i++){
        const selected=host.querySelector('input[name="conflict-'+i+'"]:checked');
        if(!selected){$('syncConflictError').textContent='すべての競合で残す内容を選んでください。';$('syncConflictError').classList.remove('hidden');return;}
        choices[snapshot[i].id]=selected.value;
      }
      if(epoch!==scopeEpoch||version!==saveSequence||revision!==cloudDoc?.revision){d.close();toast('データが変更されたため、再度競合を確認してください。');return;}
      if(cloudBusy)return;
      cloudBusy=true;$('applySyncConflict').disabled=true;
      try{
        const latest=await cloud.fetchDoc(scope);
        if(epoch!==scopeEpoch||version!==saveSequence)return;
        // Re-evaluate with the current data; do not apply choices to newly changed conflicts.
        const current=latest&&cloudBase?sync25.reconcile(cloudBase,sharedSnapshot(),normalizedSnapshot(latest.data)):null;
        if(!current||!sync25.equal(current.conflicts,snapshot)){acceptRemote(latest);d.close();toast('データが更新されました。競合を再確認してください。');return;}
        if(acceptRemote(latest,choices)){d.close();toast('競合を解決しました。同期します。');await renderAccount();}
      }catch(e){$('syncConflictError').textContent=e.message;$('syncConflictError').classList.remove('hidden');}
      finally{if(epoch===scopeEpoch){cloudBusy=false;if(cloudDirty&&!cloudConflict)scheduleCloudSave();}$('applySyncConflict').disabled=false;}
    };
    d.showModal();
  });
  $('syncNow').addEventListener('click',async()=>{
    cloudAlert='';await checkCloudUpdates(true);
    if(cloudConflict)return accountError('競合しています。変更内容を確認してください。');
    await flushCloud();await renderAccount();
  });
  $('loadCloudLatest').addEventListener('click',async()=>{
    if(cloudBusy)return accountError('同期処理中です。少し待ってからもう一度操作してください。');
    if(cloudDirty&&!confirm('端末の未同期データをバックアップに書き出し、クラウドの最新版に切り替えます。よろしいですか？'))return;
    const epoch=scopeEpoch;cloudBusy=true;
    try{
      const doc=await cloud.fetchDoc(scope);if(epoch!==scopeEpoch)return;if(!doc)return accountError('クラウドデータがありません。');
      if(cloudDirty)downloadJson(`PriceLog-v100-unsynced-${day()}.json`,{format:BACKUP_FORMAT,version:3,data:state});
      cloudDoc={id:doc.id,revision:doc.revision,updated_at:doc.updated_at};
      state=withDeviceCompare(doc.data,{data:state});cloudBase=normalizedSnapshot(doc.data);lastCloudCheck=Date.now();cloudDirty=false;cloudConflict=false;cloudConflictItems=[];cloudAlert='';cacheCloud();renderAll();await renderAccount();
    }catch(e){accountError(e.message);}finally{if(epoch===scopeEpoch)cloudBusy=false;}
  });
  $('preferLocalConflict').addEventListener('click',async()=>{
    if(!cloudConflict||cloudConflictItems.length)return;
    if(!confirm('他の端末の変更が失われる可能性があります。現在のクラウドをバックアップしてから、こちらのデータを優先しますか？'))return;
    try{
      const doc=await cloud.fetchDoc(scope);
      if(doc)downloadJson(`PriceLog-v100-remote-before-overwrite-${day()}.json`,{format:BACKUP_FORMAT,version:3,data:doc.data});
      if(!confirm('クラウドのバックアップを保存できましたか？ この端末の内容をクラウドに上書きします。'))return;
      cloudDoc=doc?{id:doc.id,revision:doc.revision,updated_at:doc.updated_at}:null;
      cloudBase=normalizedSnapshot(doc?.data||emptyState());cloudConflict=false;cloudConflictItems=[];cloudAlert='';cloudDirty=true;cacheCloud();await flushCloud();await renderAccount();
    }catch(e){accountError(e.message);}
  });
  $('importGuestData').addEventListener('click',()=>{
    const guest=loadGuest();if(!guest.products.length)return accountError('端末内の商品データがありません。');
    if(state.products.length||state.memoItems.length)return accountError('クラウド側にデータがあります。安全のため空の保存先にしかコピーできません。');
    if(!confirm(`ローカル保存の商品${guest.products.length}件を、現在のクラウド保存先へコピーしますか？`))return;
    setCurrentData(guest);renderAccount();toast('ローカルデータを引き継ぎました。同期状態をご確認ください。');
  });
  $('addCompareRow').addEventListener('click',()=>{
    if(!Array.isArray(state.compareRows))state.compareRows=defaultCompare();
    const added={id:newid(),name:'',amount:'',unit:'',price:''};
    state.compareRows.push(added);saveDeviceOnly();renderCompare();
    const entry=[...$('compareRows').querySelectorAll('[data-compare-id]')].find(x=>x.dataset.compareId===added.id);
    if(entry){entry.scrollIntoView({block:'nearest',behavior:'smooth'});entry.querySelector('[data-c-field="name"]')?.focus({preventScroll:true});}
  });
  $('compareRows').addEventListener('click',e=>{const b=e.target.closest('[data-remove-compare]');if(!b)return;
    if(state.compareRows.length<=2)return;
    state.compareRows=state.compareRows.filter(x=>x.id!==b.dataset.removeCompare);
    saveDeviceOnly();renderCompare();});
  const updateCompare=e=>{const field=e.target.dataset.cField;if(!field)return;const row=state.compareRows.find(x=>x.id===e.target.closest('[data-compare-id]')?.dataset.compareId);
    if(row){row[field]=e.target.value;saveDeviceOnly();refreshCompare();}};
  $('compareRows').addEventListener('input',updateCompare);$('compareRows').addEventListener('change',updateCompare);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkCloudUpdates();});
  window.addEventListener('focus',()=>checkCloudUpdates());
  window.addEventListener('online',async()=>{
    if(currentMode!=='cloud'||!cloudAlert)return;
    try{await cloud.init();const u=await cloud.refreshUser();if(u){currentUser=u;await openCloudScope(scope);}}catch(e){showSaveError(e);}
  });
  if('serviceWorker' in navigator && location.protocol==='https:'){
    window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(error=>console.warn('PriceLog v100 offline cache unavailable:',error)));
  }
  // V100 boots from its own storage only. Never open or mutate v0.93 documents.
  (async()=>{
    const oauthPending=isOAuthPending();
    // ローカル利用を選んだ場合は維持。ただしGoogleログインから戻った場合は認証状態を確認。
    if(currentMode==='guest'&&!oauthPending){enterGuest();return;}
    try{
      const user=await cloud.init();
      const isRecovery=location.hash.includes('type=recovery')||location.search.includes('type=recovery');
      if(user&&isRecovery){
        clearOAuthPending();showAuth('authNewPassword');
      }else if(user&&(currentMode!=='guest'||oauthPending)){
        // 初回GoogleログインではMODE_KEYが未設定だったため、旧コードではログイン画面に戻っていた。
        await enterCloud();
        clearOAuthPending();
      }else{
        clearOAuthPending();
        if(currentMode==='guest')enterGuest();
        else showAuth();
      }
    }catch(error){
      // ログイン後のクラウド読込失敗を、未ログインと誤認しないようにエラー表示。
      clearOAuthPending();
      if(!enterCloudOffline()){
        showAuth();
        authNotice('認証・クラウドデータの読み込みに失敗しました。'+(error?.message||''));
      }
    }
  })();
})();

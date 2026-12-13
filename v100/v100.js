(() => {
  'use strict';
  // Ver.1.00 trial only. No localStorage, IndexedDB, Supabase, service-worker or network calls.
  const SESSION_KEY = 'pricelog_v100_screen_test_session_v1';
  const ACCESS_KEY = 'pricelog_v100_screen_test_entry_v1';
  const BACKUP_FORMAT = 'PriceLog.v100.trial.backup';
  const SHARE_FORMAT = 'PriceLog.v100.trial.share';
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
    return `<div class="unit-combo"><input ${id?`id="${html(id)}"`:''} ${field?`data-${field}-field="unit"`:''} data-suggest="unit" maxlength="12" autocomplete="off" placeholder="単位" aria-label="単位（自由入力）" value="${html(value)}"><button type="button" class="unit-choices" data-unit-choices aria-label="使用した単位から選択" aria-haspopup="listbox" aria-controls="suggestMenu">⌄</button></div>`;
  }

  const normalize = s => str(s).normalize('NFKC').trim().replace(/\s+/g,'').toLowerCase();
  const defaultCompare = () => [{id:newid(),name:'',amount:'',unit:'g',price:''},{id:newid(),name:'',amount:'',unit:'g',price:''}];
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
    return {id:str(p.id||newid()).slice(0,100),name:str(p.name).trim().slice(0,80),info:str(p.info).trim().slice(0,80),
      store:str(p.store).trim().slice(0,60),amount:Number(p.amount)>0?Number(p.amount):1,
      unit:str(p.unit||'個').slice(0,12),price:p.price===''?0:Math.max(0,Number(p.price)||0),
      special:special.slice(0,240),taxMode:p.taxMode==='ex'?'ex':'inc',tax:Number(p.tax)>=0?Number(p.tax):8,
      labelId:str(p.labelId||''),updatedAt:str(p.updatedAt||timestamp())};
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
    if(Array.isArray(data.memoItems))return data.memoItems.slice(0,5000).filter(x=>x&&x.id&&x.store).map(x=>({
      id:str(x.id),productId:products.some(p=>p.id===x.productId)?str(x.productId):'',name:str(x.name||products.find(p=>p.id===x.productId)?.name||'').slice(0,100),
      store:str(x.store).slice(0,60),price:x.price===''?'':Math.max(0,Number(x.price)||0),checked:!!x.checked
    }));
    return (Array.isArray(data.memoIds)?data.memoIds:[]).map(id=>{
      const p=products.find(x=>x.id===id);return p?{id:newid(),productId:p.id,name:p.name,store:p.store,price:gross(p.price,p.taxMode,p.tax),checked:(data.checkedIds||[]).includes(id)}:null;
    }).filter(Boolean);
  }
  function migrate(data){
    const s=seed(),products=cloneProducts(data?.products||s.products),labels=cloneLabels(data?.labels||s.labels);
    const memoItems=normalizeMemoItems(data||{},products);
    const memoStores=[...new Set([...(Array.isArray(data?.memoStores)?data.memoStores:[]),...memoItems.map(x=>x.store)].map(x=>str(x).trim()).filter(Boolean))];
    return {...s,labels,products,memoItems,memoStores: data?.trialSchema===2?memoStores: [...new Set([...memoStores,...s.memoStores])],
      defaultMode:(data?.defaultMode||data?.defaultKind)==='bulk'?'bulk':'single',
      defaultPriceType:data?.defaultPriceType==='ex'?'ex':'inc',
      standardTax:Number.isFinite(Number(data?.standardTax))?Number(data.standardTax):10,
      reducedTax:Number.isFinite(Number(data?.reducedTax))?Number(data.reducedTax):8,
      compareDate:dateJST(),compareLayoutVersion:1,
      // Reset legacy same-day trial comparison so former tax-exclusive entries are not mistaken for tax-included prices.
      compareRows:data?.compareLayoutVersion===1 && data?.compareDate===dateJST() && Array.isArray(data.compareRows)?data.compareRows.map(r=>({id:str(r.id||newid()),name:str(r.name??r.info??'').slice(0,80),amount:r.amount??'',unit:str(r.unit||'g').slice(0,12),price:r.price??''})):defaultCompare(),trialSchema:2};
  }
  function load(){try{const value=sessionStorage.getItem(SESSION_KEY);return value?migrate(JSON.parse(value)):seed();}catch{return seed();}}
  let state=load();let activePage='home';let activeMemoStore='';let activeRegisterMode='single';let bulkRows=[];
  let pendingRegistration=null,confirmAction=null,shareSelected=new Set(),suggestInput=null,toastTimer=null;
  const save=()=>{try{sessionStorage.setItem(SESSION_KEY,JSON.stringify(state));}catch{toast('試験データの一時保存に失敗しました。');}};
  function toast(message){const e=$('toast');e.textContent=message;e.classList.remove('hidden');clearTimeout(toastTimer);toastTimer=setTimeout(()=>e.classList.add('hidden'),2400);}
  function gross(price,mode,tax){if(price===''||price==null||!Number.isFinite(Number(price))||Number(price)<0)return null;return Number(price)*(mode==='ex'?1+Number(tax)/100:1);}
  function actualPrice(p){return gross(p.price,p.taxMode,p.tax);}
  function unitBasis(n,unit){
    const a=Number(n);if(!Number.isFinite(a)||a<=0)return null;
    // Compare compatible quantities using a shared smallest display unit.
    const mass={mg:0.001,g:1,kg:1000,t:1000000};
    const volume={ml:1,cc:1,cl:10,dl:100,L:1000};
    const length={mm:1,cm:10,m:1000};
    const area={'cm²':1,'m²':10000};
    if(Object.hasOwn(mass,unit))return {quantity:a*mass[unit],key:'mass',denom:1,suffix:'g'};
    if(Object.hasOwn(volume,unit))return {quantity:a*volume[unit],key:'volume',denom:1,suffix:'ml'};
    if(Object.hasOwn(length,unit))return {quantity:a*length[unit],key:'length',denom:1,suffix:'mm'};
    if(Object.hasOwn(area,unit))return {quantity:a*area[unit],key:'area',denom:1,suffix:'cm²'};
    return {quantity:a,key:`count:${unit}`,denom:1,suffix:unit||'個'};
  }
  function unitPrice(p){const b=unitBasis(p.amount,p.unit),price=actualPrice(p);return b&&price!=null?`${yenUnit(price/b.quantity)}円/${b.suffix}`:'単価未登録';}
  function variantKey(p){const b=unitBasis(p.amount,p.unit);return [normalize(p.name),normalize(p.info),b?.key||p.unit,b?.quantity||p.amount].join('|');}
  function categoryName(p){return state.labels.find(x=>x.id===p.labelId)?.name||'未分類';}
  function showAuth(step='authStart'){
    $('appShell').classList.add('hidden');$('authShell').classList.remove('hidden');
    ['authStart','authLogin','authRegister','authConfirm'].forEach(id=>$(id).classList.toggle('hidden',id!==step));
    $('authMessage').classList.add('hidden');if(step==='authStart')pendingRegistration=null;
  }
  function showApp(){
    $('authShell').classList.add('hidden');$('appShell').classList.remove('hidden');
    try{sessionStorage.setItem(ACCESS_KEY,'guest');}catch{}
    renderAll();showPage(activePage);
  }
  function showPage(page){
    activePage=['home','products','compare','memo'].includes(page)?page:'home';
    for(const name of ['Home','Products','Compare','Memo'])$('page'+name).classList.toggle('hidden',name.toLowerCase()!==activePage);
    document.querySelectorAll('[data-nav]').forEach(b=>{const active=b.dataset.nav===activePage;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
    if(activePage==='compare'&&state.compareDate!==dateJST()){state.compareDate=dateJST();state.compareRows=defaultCompare();save();renderCompare();}
    window.scrollTo(0,0);
  }
  function productGroups(list){
    const map=new Map();for(const p of list){const key=variantKey(p);if(!map.has(key))map.set(key,[]);map.get(key).push(p);}
    return [...map.values()];
  }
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
      <div class="item-price"><strong>${price===null?'未登録':yen(price)+'円'}</strong><small>${html(best?.store||'')}</small></div>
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
  function kindGroupCard(rows, sort='name'){
    const kind=rows[0]?.name||'';
    const ordered=rows.slice().sort((a,b)=>{
      if(sort==='price')return (actualPrice(a)??Infinity)-(actualPrice(b)??Infinity) || a.store.localeCompare(b.store,'ja');
      if(sort==='recent')return (Date.parse(b.updatedAt)||0)-(Date.parse(a.updatedAt)||0);
      const storeOrder=a.store.localeCompare(b.store,'ja');
      if(storeOrder)return storeOrder;
      const aBasis=unitBasis(a.amount,a.unit),bBasis=unitBasis(b.amount,b.unit);
      if(aBasis?.key===bBasis?.key && aBasis?.quantity!==bBasis?.quantity)return (aBasis?.quantity||0)-(bBasis?.quantity||0);
      return a.info.localeCompare(b.info,'ja') || `${a.amount}${a.unit}`.localeCompare(`${b.amount}${b.unit}`,'ja');
    });
    const variants=new Set(rows.map(variantKey)).size;
    return `<section class="product-kind-group" aria-label="種類：${html(kind)}">
      <div class="product-kind-head"><h2>${html(kind)}</h2><span>${variants}規格・${rows.length}件</span></div>
      <div class="product-kind-rows">${ordered.map(row=>{
        const price=actualPrice(row);
        const meta=row.info?`<small class="product-kind-info">${html(row.info)}</small>`:'';
        const special=row.special?`<small class="sale-note">特売情報：${html(row.special)}</small>`:'';
        return `<article class="product-kind-line" data-product-row-id="${html(row.id)}">
          <div class="product-kind-description"><div class="product-kind-store"><b>${html(row.store)}</b><strong class="product-kind-capacity">${html(yen(row.amount))}${html(row.unit)}</strong></div>
            ${meta}<small class="product-kind-unit">${html(unitPrice(row))}</small>${special}
            <span class="chip">${html(categoryName(row))}</span>
          </div>
          <div class="product-kind-price"><strong>${price===null?'未登録':yen(price)+'円'}</strong><small>税込</small></div>
          <div class="row-actions product-kind-actions"><button type="button" data-memo="${html(row.id)}">買い物メモに追加</button><button type="button" data-edit="${html(row.id)}">編集</button></div>
        </article>`;
      }).join('')}</div>
    </section>`;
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
    const filtered=state.products.filter(p=>(label==='all'||(label==='unclassified'?!p.labelId:p.labelId===label))&&[p.name,p.info,p.store,str(p.amount)+p.unit].some(x=>normalize(x).includes(q)));
    const groups=kindsFromProducts(filtered),sort=$('sortProducts').value;
    groups.sort((a,b)=>{
      if(sort==='recent')return Math.max(...b.map(x=>Date.parse(x.updatedAt)||0))-Math.max(...a.map(x=>Date.parse(x.updatedAt)||0));
      if(sort==='price')return Math.min(...a.map(x=>actualPrice(x)??Infinity))-Math.min(...b.map(x=>actualPrice(x)??Infinity));
      return a[0].name.localeCompare(b[0].name,'ja');
    });
    $('productCount').textContent=`${groups.length}種類・${filtered.length}件`;
    $('productItems').innerHTML=groups.length?groups.map(g=>kindGroupCard(g,sort)).join(''):'<div class="empty-state">該当する商品がありません。</div>';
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
  function renderMemo(){
    // Keep each shop separate, including manual-only shops.
    const stores=[...new Set([...state.memoStores,...state.memoItems.map(x=>x.store)].filter(Boolean))];
    state.memoStores=stores;
    if(!stores.includes(activeMemoStore))activeMemoStore=stores[0]||'';
    $('memoStoreTabs').innerHTML=stores.map(x=>`<button type="button" class="memo-store-tab${activeMemoStore===x?' active':''}" data-memo-store="${html(x)}" role="tab" aria-selected="${activeMemoStore===x}">${html(x)} <small>${state.memoItems.filter(m=>m.store===x&&!m.checked).length}</small></button>`).join('');
    $('memoStoreBody').classList.toggle('hidden',!activeMemoStore);$('memoNoStore').classList.toggle('hidden',!!activeMemoStore);
    if(!activeMemoStore)return;
    $('memoStoreTitle').textContent=activeMemoStore;
    const entries=state.memoItems.filter(m=>m.store===activeMemoStore);
    const pending=entries.filter(x=>!x.checked);
    const rowPrice=m=>{
      const p=state.products.find(x=>x.id===m.productId);
      return m.price===''?(p?actualPrice(p):null):Number(m.price);
    };
    $('memoCount').textContent=`未購入 ${pending.length}件 / 全${entries.length}件`;
    $('memoTotal').textContent=`${yen(pending.reduce((sum,m)=>sum+(rowPrice(m)??0),0))}円（税込・目安）`;
    $('memoItems').innerHTML=entries.length?entries.map(m=>`<div class="memo-row${m.checked?' done':''}"><label><input type="checkbox" data-check="${html(m.id)}" ${m.checked?'checked':''}><span><b class="memo-name">${html(m.name)}</b><small class="memo-meta">${m.productId?'商品から追加':'手入力'}</small></span></label><span class="memo-price">${rowPrice(m)==null?'価格未入力':yen(rowPrice(m))+'円'}</span><button class="memo-remove" type="button" data-remove-memo="${html(m.id)}">外す</button></div>`).join(''):'<div class="empty-state">この店舗のメモは空です。商品を追加してください。</div>';
  }
  function addMemoStore(){
    const field=$('newMemoStore'),name=field.value.trim();
    if(!name){field.focus();return;}
    if(name.length>60){toast('店舗名は60文字以内で入力してください。');return;}
    const found=state.memoStores.find(x=>normalize(x)===normalize(name));
    if(found){activeMemoStore=found;toast('登録済みの店舗を表示しました。');}
    else{state.memoStores.push(name);activeMemoStore=name;save();toast('店舗を追加しました。');}
    field.value='';renderMemo();
  }
  function addMemoProduct(id){
    const p=state.products.find(x=>x.id===id);if(!p)return;
    if(!state.memoStores.includes(p.store))state.memoStores.push(p.store);
    activeMemoStore=p.store;
    if(state.memoItems.some(x=>x.productId===p.id&&x.store===p.store)){
      toast('この店舗のメモに登録済みです。');showPage('memo');renderMemo();return;
    }
    state.memoItems.push({id:newid(),productId:p.id,store:p.store,name:[p.name,p.info,str(p.amount)+p.unit].filter(Boolean).join(' / '),price:actualPrice(p)??'',checked:false});
    save();renderAll();toast(`「${p.store}」のメモに追加しました。`);
  }
  function addMemoManual(e){
    e.preventDefault();if(!activeMemoStore)return;
    const name=$('memoAddName').value.trim(),price=$('memoAddPrice').value;
    if(!name){toast('商品名を入力してください。');return;}
    if(price!==''&&(!Number.isFinite(Number(price))||Number(price)<0)){toast('価格を正しく入力してください。');return;}
    const refId=$('memoAddName').dataset.productId||'';
    const p=state.products.find(x=>x.id===refId&&x.store===activeMemoStore);
    state.memoItems.push({id:newid(),productId:p?.id||'',name,store:activeMemoStore,price:price===''?'':Number(price),checked:false});
    $('memoAddName').value='';$('memoAddName').dataset.productId='';$('memoAddPrice').value='';
    save();renderAll();$('memoAddName').focus();
  }
  function renameMemoStore(){
    if(!activeMemoStore)return;
    const previous=activeMemoStore;
    const next=window.prompt('店舗の新しい名前を入力してください。',previous);
    if(next===null)return;
    const name=next.trim();if(!name||name.length>60){toast('店舗名を正しく入力してください。');return;}
    if(state.memoStores.some(x=>x!==previous&&normalize(x)===normalize(name))){toast('同じ名前の店舗が登録されています。');return;}
    state.memoStores=state.memoStores.map(x=>x===previous?name:x);
    state.memoItems.forEach(m=>{if(m.store===previous)m.store=name;});
    activeMemoStore=name;save();renderAll();
    toast('買い物メモの店舗名を変更しました。商品価格の店舗名は変更されません。');
  }
  function deleteMemoStore(){
    if(!activeMemoStore)return;const store=activeMemoStore;
    const count=state.memoItems.filter(x=>x.store===store).length;
    askConfirm('店舗メモの削除',`「${store}」の買い物メモ（${count}件）を削除します。登録商品の価格は削除されません。よろしいですか？`,'削除する',()=>{
      state.memoStores=state.memoStores.filter(x=>x!==store);state.memoItems=state.memoItems.filter(x=>x.store!==store);activeMemoStore='';save();renderAll();toast('店舗の買い物メモを削除しました。');
    });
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
    $('compareRows').innerHTML=state.compareRows.map((r,i)=>{
      return `<div class="compare-row" data-compare-id="${html(r.id)}">
        <div class="compare-row-head"><b>商品 ${i+1}</b><button type="button" class="compare-remove" data-remove-compare="${html(r.id)}" aria-label="商品 ${i+1} を比較から削除">×</button></div>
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
  function emptyBulkRow(){return {id:newid(),name:'',info:'',amount:'',unit:'g',price:'',special:'',labelId:''};}
  function switchRegisterMode(mode){
    activeRegisterMode=$('editId').value?'single':(mode==='bulk'?'bulk':'single');
    $('singleFields').classList.toggle('hidden',activeRegisterMode!=='single');$('bulkFields').classList.toggle('hidden',activeRegisterMode!=='bulk');
    $('tabSingle').classList.toggle('active',activeRegisterMode==='single');$('tabBulk').classList.toggle('active',activeRegisterMode==='bulk');
    $('tabSingle').setAttribute('aria-selected',String(activeRegisterMode==='single'));$('tabBulk').setAttribute('aria-selected',String(activeRegisterMode==='bulk'));
    $('saveProductBtn').textContent=activeRegisterMode==='bulk'?'まとめて登録':'保存';
    $('productCalculated').classList.toggle('hidden',activeRegisterMode==='bulk');
    if(activeRegisterMode==='bulk')renderBulkRows();else refreshCalc();
  }
  function openAdd(id=''){
    const p=state.products.find(x=>x.id===id);
    if(id&&!p){toast('編集する商品が見つかりません。');return;}
    closeSuggestions();
    const editing=!!p;
    $('productDialog').classList.toggle('is-editing',editing);
    $('productHeading').textContent=editing?'商品編集':'商品登録';$('editId').value=p?.id||'';
    $('editItemSummary').textContent=editing?`${p.name}${p.info?' ／ '+p.info:''} ／ ${p.amount}${p.unit} ／ ${p.store}`:'';
    $('editItemSummary').classList.toggle('hidden',!editing);
    $('registerTabs').classList.toggle('hidden',editing);
    $('itemName').value=p?.name||'';$('itemInfo').value=p?.info||'';$('itemStore').value=p?.store||'';
    $('itemAmount').value=p?.amount??'';$('itemUnit').value=p?.unit||'g';$('itemPrice').value=p?.price??'';$('itemSpecial').value=p?.special||'';
    $('itemTaxMode').value=p?.taxMode||state.defaultPriceType;fillTax($('itemTax'),p?.tax??state.reducedTax);
    updateLabelOptions();$('itemLabel').value=p?.labelId||'';
    $('removeItem').classList.toggle('hidden',!p);
    $('tabBulk').disabled=!!p;$('productError').classList.add('hidden');
    bulkRows=[emptyBulkRow(),emptyBulkRow()];$('bulkStore').value='';$('bulkTaxMode').value=state.defaultPriceType;fillTax($('bulkTax'),state.reducedTax);
    switchRegisterMode(p?'single':state.defaultMode);
    if(p)$('saveProductBtn').textContent='変更を保存';
    $('productDialog').showModal();requestAnimationFrame(()=>(activeRegisterMode==='bulk'?$('bulkStore'):$('itemName')).focus());
  }
  function renderBulkRows(){
    $('bulkRows').innerHTML=bulkRows.map((r,i)=>`<div class="bulk-registration-row" data-bulk-id="${html(r.id)}">
      <div class="bulk-row-head"><b>商品 ${i+1}</b><button type="button" class="danger-outline small" data-remove-bulk="${html(r.id)}" ${bulkRows.length<=1?'disabled':''}>削除</button></div>
      <label class="bulk-type">種類<input data-b-field="name" data-suggest="name" autocomplete="off" maxlength="80" placeholder="例：サラダ油" value="${html(r.name)}"></label>
      <label class="bulk-info">メーカー・商品名（任意）<input data-b-field="info" data-suggest="info" autocomplete="off" maxlength="80" placeholder="任意" value="${html(r.info)}"></label>
      <label class="bulk-amount">内容量<input data-b-field="amount" type="number" step="any" min="0.001" inputmode="decimal" placeholder="例：900" value="${html(r.amount)}"></label>
      <label class="bulk-unit">単位${unitField({value:r.unit,field:'b'})}</label>
      <label class="bulk-price">通常価格（円）<input data-b-field="price" type="number" min="0" step="any" inputmode="decimal" placeholder="価格" value="${html(r.price)}"></label>
      <label class="bulk-special">特売情報（任意）<input data-b-field="special" data-suggest="special" autocomplete="off" maxlength="240" placeholder="例：2個で900円" value="${html(r.special)}"></label>
      <label class="bulk-label">ラベル<select class="js-label-select" data-b-field="labelId"><option value="">未分類</option>${state.labels.map(l=>`<option value="${html(l.id)}"${l.id===r.labelId?' selected':''}>${html(l.name)}</option>`).join('')}</select></label>
    </div>`).join('');
  }
  function refreshCalc(){
    const price=gross($('itemPrice').value,$('itemTaxMode').value,$('itemTax').value),basis=unitBasis($('itemAmount').value,$('itemUnit').value);
    $('productCalculated').textContent=price==null?'通常価格を入力してください。':`税込価格 ${yen(price)}円${basis?' ・ 単価 '+yenUnit(price/basis.quantity)+'円/'+basis.suffix:''}`;
  }
  function productInput(name,info,store,amount,unit,price,special,taxMode,tax,labelId,id=''){
    return {id:id||newid(),name:name.trim(),info:info.trim(),store:store.trim(),amount:Number(amount),unit:str(unit).trim().slice(0,12),price:Number(price),special:special.trim(),taxMode,tax:Number(tax),labelId,updatedAt:timestamp()};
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
      const match=state.products.find(x=>x.id!==p.id&&normalize(x.store)===normalize(p.store)&&variantKey(x)===variantKey(p));
      if(match){const idx=state.products.indexOf(match);state.products[idx]={...p,id:match.id};state.products=state.products.filter(x=>x.id!==p.id||x.id===match.id);continue;}
      const idx=state.products.findIndex(x=>x.id===p.id);if(idx>=0)state.products[idx]=p;else state.products.push(p);
    }
    return true;
  }
  function submitProduct(e){
    e.preventDefault();$('productError').classList.add('hidden');
    let next=[];
    if(activeRegisterMode==='single'){
      next=[productInput($('itemName').value,$('itemInfo').value,$('itemStore').value,$('itemAmount').value,$('itemUnit').value,$('itemPrice').value,$('itemSpecial').value,$('itemTaxMode').value,$('itemTax').value,$('itemLabel').value,$('editId').value)];
      if($('itemPrice').value==='')next[0].price=NaN;
    }else{
      const store=$('bulkStore').value.trim();
      const rows=bulkRows.filter(r=>r.name.trim()||r.info.trim()||r.amount!==''||r.price!==''||r.special.trim());
      if(!rows.length){showProductError('登録する商品を入力してください。');return;}
      next=rows.map(r=>productInput(r.name,r.info,store,r.amount,r.unit,r.price,r.special,$('bulkTaxMode').value,$('bulkTax').value,r.labelId));
      rows.forEach((r,i)=>{if(r.price==='')next[i].price=NaN;});
    }
    if(!next.every(validateProduct))return showProductError('種類・店舗・内容量・通常価格を正しく入力してください。');
    // Reject duplicate rows within the same batch. No silent data loss.
    const duplicateKeys=next.map(x=>`${variantKey(x)}|${normalize(x.store)}`);
    if(new Set(duplicateKeys).size!==duplicateKeys.length)return showProductError('一括登録内に同じ規格・店舗の商品が重複しています。');
    if(!insertOrUpdate(next))return;
    save();renderAll();$('productDialog').close();toast(next.length===1?'商品を保存しました。':`${next.length}件の商品を登録しました。`);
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
    downloadJson(`PriceLog-v100-test-backup-${day()}.json`,{format:BACKUP_FORMAT,version:2,exportedAt:timestamp(),data:state});
    toast('試験データをエクスポートしました。');
  }
  async function readTrialFile(input,expectedFormat){
    const file=input.files?.[0];if(!file)return null;
    try{
      if(file.size>5*1024*1024)throw Error('ファイルが大きすぎます。');
      const data=JSON.parse(await file.text());
      if(data?.format!==expectedFormat||!data?.data||!Array.isArray(data.data.products)||!Array.isArray(data.data.labels))throw Error('Ver.1.00試験版用のファイルではありません。');
      return data;
    }catch(e){toast(e.message||'ファイルを読み込めませんでした。');return null;}
    finally{input.value='';}
  }
  function importBackup(data){
    askConfirm('バックアップの読み込み','現在のVer.1.00試験データを選択したファイルの内容で置き換えます。Ver.0.93には影響しません。よろしいですか？','読み込む',()=>{
      state=migrate(data.data);activeMemoStore='';save();renderAll();toast('試験データをインポートしました。');
    });
  }
  function renderShareList(){
    const q=normalize($('shareSearch').value);
    const matches=state.products.filter(p=>[p.name,p.info,p.store].some(s=>normalize(s).includes(q)));
    $('shareProductItems').innerHTML=matches.map(p=>`<label class="share-item"><input type="checkbox" data-share-id="${html(p.id)}" ${shareSelected.has(p.id)?'checked':''}><span><b>${html(p.name)} ${html(p.amount)}${html(p.unit)}</b><small>${html(p.info)} ・ ${html(p.store)}</small></span></label>`).join('')||'<p class="hint">該当する商品がありません。</p>';
    $('shareCount').textContent=`${shareSelected.size}件選択`;
  }
  function shareExport(){
    if(!shareSelected.size)return toast('共有する商品を選択してください。');
    const products=state.products.filter(p=>shareSelected.has(p.id)),ids=new Set(products.map(p=>p.labelId));
    downloadJson(`PriceLog-v100-test-share-${day()}.json`,{format:SHARE_FORMAT,version:2,exportedAt:timestamp(),data:{products,labels:state.labels.filter(l=>ids.has(l.id))}});
    $('shareDialog').close();toast(`${products.length}件の商品を書き出しました。`);
  }
  function mergeSharedFile(data){
    const incoming=cloneProducts(data.data.products),labels=cloneLabels(data.data.labels);
    askConfirm('共有データの追加','Ver.1.00試験版の共有ファイルから商品を追加します。同じIDの商品は現在のデータを残します。よろしいですか？','追加する',()=>{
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
      save();renderAll();toast(`商品${added}件、ラベル${addedLabels}件を追加しました。`);
    });
  }
  // Free entry + suggestions on focus. Suggestions are only from Ver.1.00 trial data.
  function getSuggestions(input,showAll=false){
    const kind=input.dataset.suggest;const val=normalize(input.value);
    let list=[];
    if(kind==='unit')list=usedUnitSuggestions();
    if(kind==='name')list=state.products.map(p=>p.name);
    if(kind==='store')list=[...state.products.map(p=>p.store),...state.memoStores];
    if(kind==='special')list=state.products.map(p=>p.special).filter(Boolean);
    if(kind==='compareItem')list=[...state.products.map(p=>p.info||p.name),...state.compareRows.map(r=>r.name)].filter(Boolean);
    if(kind==='info'){
      const holder=input.closest('[data-bulk-id]');
      const category=holder ? holder.querySelector('[data-b-field="name"]')?.value : $('itemName').value;
      list=state.products.filter(p=>!category||normalize(p.name)===normalize(category)).map(p=>p.info).filter(Boolean);
    }
    if(kind==='memo'){
      list=state.products.filter(p=>p.store===activeMemoStore).map(p=>({value:[p.name,p.info,`${p.amount}${p.unit}`].filter(Boolean).join(' / '),productId:p.id}));
      list.push(...state.memoItems.filter(m=>m.store===activeMemoStore).map(x=>({value:x.name})));
    }
    const values=[];const used=new Set();
    for(const item of list){
      const x=typeof item==='string'?{value:item}:item;const key=normalize(x.value);
      if(!key||used.has(key)||(!showAll&&val&&!key.includes(val)))continue;
      used.add(key);values.push(x);if(values.length>=(kind==='unit'?40:8))break;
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
      const b=document.createElement('button');b.type='button';b.setAttribute('role','option');b.textContent=item.value;
      b.addEventListener('pointerdown',e=>e.preventDefault());
      b.addEventListener('click',()=>{
        if(!suggestInput)return;
        const target=suggestInput;target.value=item.value;
        target.dispatchEvent(new Event('input',{bubbles:true}));
        if(target.id==='memoAddName'){
          target.dataset.productId=item.productId||'';
          const p=state.products.find(x=>x.id===item.productId);
          if(p&&activeMemoStore===p.store)$('memoAddPrice').value=actualPrice(p)??'';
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
    const dropdown=e.target.closest('[data-unit-choices]');
    if(dropdown){
      const input=dropdown.closest('.unit-combo')?.querySelector('[data-suggest="unit"]');
      if(input){showSuggestions(input,true);}
      return;
    }
    const input=e.target.closest('[data-suggest]');
    if(input){showSuggestions(input,input.dataset.suggest==='unit');return;}
    if(!e.target.closest('#suggestMenu'))closeSuggestions();
  });
  document.addEventListener('input',e=>{
    if(!e.target?.matches('[data-suggest]'))return;
    if(e.target.id==='memoAddName')e.target.dataset.productId='';
    if(suggestInput===e.target)showSuggestions(e.target);
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){closeSuggestions();return;}
    if(e.target?.matches('[data-suggest]') && (e.key==='ArrowDown'||(e.key==='Enter'&&e.target.tagName!=='TEXTAREA'))){
      if(suggestInput!==e.target){e.preventDefault();showSuggestions(e.target);}
    }
  });
  document.addEventListener('scroll',e=>{if(suggestInput && !e.target?.closest?.('#suggestMenu'))closeSuggestions();},true);
  // Auth is a mock only; never transmit or persist entered credentials.
  $('chooseLogin').addEventListener('click',()=>showAuth('authLogin'));
  $('chooseRegister').addEventListener('click',()=>showAuth('authRegister'));
  $('chooseGuest').addEventListener('click',showApp);
  document.querySelectorAll('.auth-back').forEach(x=>x.addEventListener('click',()=>showAuth()));
  $('backRegister').addEventListener('click',()=>showAuth('authRegister'));
  document.querySelectorAll('.reveal').forEach(btn=>btn.addEventListener('click',()=>{
    const input=btn.previousElementSibling,visible=input.type==='password';input.type=visible?'text':'password';btn.classList.toggle('visible',visible);
    btn.setAttribute('aria-pressed',str(visible));btn.setAttribute('aria-label',visible?'パスワードを非表示':'パスワードを表示');
  }));
  const authNotice=msg=>{$('authMessage').textContent=msg;$('authMessage').classList.remove('hidden');};
  $('loginForm').addEventListener('submit',e=>{e.preventDefault();authNotice('画面テスト専用です。ログインやクラウド保存は行いません。「ログインなしで使用」から確認してください。');});
  $('registerForm').addEventListener('submit',e=>{
    e.preventDefault();const form=e.currentTarget,email=form.elements.email.value.trim().toLowerCase(),password=form.elements.password.value;
    if(!/^[^\s@]+@gmail\.com$/.test(email))return authNotice('Gmailアドレスを入力してください。');
    if(password.length<8)return authNotice('パスワードは8文字以上で入力してください。');
    pendingRegistration={email,password};showAuth('authConfirm');
  });
  $('confirmForm').addEventListener('submit',e=>{
    e.preventDefault();const form=e.currentTarget,email=form.elements.email.value.trim().toLowerCase(),password=form.elements.password.value;
    if(!pendingRegistration||email!==pendingRegistration.email||password!==pendingRegistration.password)return authNotice('確認用のGmailアドレスまたはパスワードが一致しません。');
    pendingRegistration=null;form.reset();$('registerForm').reset();authNotice('確認入力は一致しました。試験画面のため実際のアカウントは作成されません。');
  });
  $('openSettings').addEventListener('click',()=>{renderSettings();$('settingsDialog').showModal();});
  $('saveSettings').addEventListener('click',saveSettings);
  $('openAdd').addEventListener('click',()=>openAdd());
  $('productForm').addEventListener('submit',submitProduct);
  $('removeItem').addEventListener('click',deleteProduct);
  for(const id of ['itemPrice','itemAmount','itemUnit','itemTaxMode','itemTax'])$(id).addEventListener('input',refreshCalc);
  document.querySelectorAll('[data-register-mode]').forEach(b=>b.addEventListener('click',()=>switchRegisterMode(b.dataset.registerMode)));
  $('addBulkRow').addEventListener('click',()=>{bulkRows.push(emptyBulkRow());renderBulkRows();});
  $('bulkRows').addEventListener('click',e=>{
    const b=e.target.closest('[data-remove-bulk]');if(!b||bulkRows.length<=1)return;
    bulkRows=bulkRows.filter(r=>r.id!==b.dataset.removeBulk);renderBulkRows();
  });
  const updateBulk=e=>{
    const field=e.target.dataset.bField;if(!field)return;
    const row=bulkRows.find(x=>x.id===e.target.closest('[data-bulk-id]')?.dataset.bulkId);if(row)row[field]=e.target.value;
  };
  $('bulkRows').addEventListener('input',updateBulk);$('bulkRows').addEventListener('change',updateBulk);
  document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>$(b.dataset.close).close()));
  for(const id of ['settingsDialog','productDialog','confirmDeleteDialog','labelManagerDialog','shareDialog']){
    $(id).addEventListener('click',e=>{if(e.target===$(id))$(id).close();});
    $(id).addEventListener('close',closeSuggestions);
  }
  document.addEventListener('click',e=>{
    const el=e.target.closest('[data-nav],[data-jump],[data-edit],[data-memo],[data-check],[data-remove-memo],[data-label-delete],[data-memo-store]');if(!el)return;
    if(el.dataset.nav){showPage(el.dataset.nav);return;}
    if(el.dataset.jump){showPage(el.dataset.jump);return;}
    if(el.dataset.edit){openAdd(el.dataset.edit);return;}
    if(el.dataset.memo){addMemoProduct(el.dataset.memo);return;}
    if(el.dataset.memoStore){activeMemoStore=el.dataset.memoStore;renderMemo();return;}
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
  $('searchProducts').addEventListener('input',renderProducts);
  $('filterLabel').addEventListener('change',renderProducts);$('sortProducts').addEventListener('change',renderProducts);
  $('newMemoStore').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();addMemoStore();}});
  $('addMemoStore').addEventListener('click',addMemoStore);
  $('memoAddForm').addEventListener('submit',addMemoManual);
  $('renameMemoStore').addEventListener('click',renameMemoStore);$('deleteMemoStore').addEventListener('click',deleteMemoStore);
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
    state.products=[];state.memoItems=[];state.memoStores=[];save();renderAll();toast('試験用の商品情報を全て削除しました。');
  }));
  $('confirmDelete').addEventListener('click',()=>{const f=confirmAction;confirmAction=null;$('confirmDeleteDialog').close();if(f)f();});
  $('testAuthScreen').addEventListener('click',()=>{$('settingsDialog').close();showAuth();});
  $('addCompareRow').addEventListener('click',()=>{state.compareRows.push({id:newid(),name:'',amount:'',unit:'g',price:''});save();renderCompare();});
  $('compareRows').addEventListener('click',e=>{const b=e.target.closest('[data-remove-compare]');if(!b)return;
    state.compareRows=state.compareRows.filter(x=>x.id!==b.dataset.removeCompare);
    if(!state.compareRows.length)state.compareRows=defaultCompare();save();renderCompare();});
  const updateCompare=e=>{const field=e.target.dataset.cField;if(!field)return;const row=state.compareRows.find(x=>x.id===e.target.closest('[data-compare-id]')?.dataset.compareId);
    if(row){row[field]=e.target.value;save();refreshCompare();}};
  $('compareRows').addEventListener('input',updateCompare);$('compareRows').addEventListener('change',updateCompare);
  // v100 only. Never read existing v0.93 product or cloud data.
  try{if(sessionStorage.getItem(ACCESS_KEY)==='guest')showApp();else showAuth();}catch{showAuth();}
})();

(() => {
  'use strict';

  // Ver.1.00の画面テスト専用。Ver.0.93の保存キー、localStorage、IndexedDB、
  // 既存スクリプト、Supabase、外部通信には一切アクセスしない。
  const SESSION_KEY = 'pricelog_v100_screen_test_session_v1';
  const ACCESS_KEY = 'pricelog_v100_screen_test_entry_v1';
  const $ = id => document.getElementById(id);
  const text = s => String(s ?? '');
  const safe = s => text(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const makeId = () => 'test-' + Math.random().toString(36).slice(2) + '-' + Date.now().toString(36);
  const now = () => new Date().toISOString();
  const y = n => Number(n).toLocaleString('ja-JP',{maximumFractionDigits:2});
  const seed = () => ({
    labels:[{id:'vegetable',name:'野菜'},{id:'drink',name:'飲料'},{id:'seasoning',name:'調味料'}],
    products:[
      {id:'sample-1',kind:'type',name:'キャベツ',info:'国産 1玉',store:'サンディ',amount:1,unit:'個',price:198,salePrice:'',taxMode:'inc',tax:8,labelId:'vegetable',updatedAt:'2026-12-10T08:00:00Z'},
      {id:'sample-2',kind:'product',name:'牛乳',info:'成分無調整',store:'アオキ',amount:1,unit:'L',price:228,salePrice:198,taxMode:'inc',tax:8,labelId:'drink',updatedAt:'2026-12-11T08:00:00Z'},
      {id:'sample-3',kind:'type',name:'食用油',info:'900g',store:'業務スーパー',amount:900,unit:'g',price:598,salePrice:499,taxMode:'ex',tax:8,labelId:'seasoning',updatedAt:'2026-12-12T08:00:00Z'},
      {id:'sample-4',kind:'type',name:'食用油',info:'1kg',store:'サンディ',amount:1,unit:'kg',price:638,salePrice:'',taxMode:'inc',tax:8,labelId:'seasoning',updatedAt:'2026-12-12T09:00:00Z'}
    ],
    memoIds:['sample-2'],checkedIds:[],defaultKind:'product',defaultPriceType:'inc',standardTax:10,reducedTax:8,
    compareRows:[{id:'c1',info:'商品A',amount:900,unit:'g',price:548,salePrice:''},{id:'c2',info:'商品B',amount:1,unit:'kg',price:598,salePrice:499}]
  });
  const load = () => {
    try {
      const item = sessionStorage.getItem(SESSION_KEY);
      if (!item) return seed();
      const data = JSON.parse(item);
      if (!Array.isArray(data.products) || !Array.isArray(data.labels)) return seed();
      return {...seed(),...data};
    } catch { return seed(); }
  };
  let state = load();
  let currentPage = 'home';
  let pendingRegistration = null; // never written to storage
  let confirmHandler = null;
  let selectedShareIds = new Set();
  let toastTimer = null;
  const save = () => {
    try { sessionStorage.setItem(SESSION_KEY,JSON.stringify(state)); }
    catch { toast('このブラウザでは試験データを一時保存できません。'); }
  };
  const toast = message => {
    const el=$('toast'); el.textContent=message;el.classList.remove('hidden');
    clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.add('hidden'),2400);
  };
  const gross = (price, mode, tax) => {
    if (price === '' || price == null || !Number.isFinite(Number(price)) || Number(price)<0) return null;
    return Number(price)*(mode==='ex' ? 1+Number(tax)/100 : 1);
  };
  const actualPrice = item => {
    const hasSale = item.salePrice!=='' && item.salePrice!=null && Number.isFinite(Number(item.salePrice));
    return gross(hasSale?item.salePrice:item.price,item.taxMode,item.tax);
  };
  const unitBasis = (n,unit) => {
    if (!Number.isFinite(Number(n)) || Number(n)<=0) return null;
    const amount=Number(n);
    if(unit==='kg') return {quantity:amount*1000,key:'mass',denom:100,suffix:'100g'};
    if(unit==='g') return {quantity:amount,key:'mass',denom:100,suffix:'100g'};
    if(unit==='L') return {quantity:amount*1000,key:'volume',denom:100,suffix:'100ml'};
    if(unit==='ml') return {quantity:amount,key:'volume',denom:100,suffix:'100ml'};
    return {quantity:amount,key:'count:'+unit,denom:1,suffix:unit||'個'};
  };
  const unitPrice = item => {
    const basis=unitBasis(item.amount,item.unit),price=actualPrice(item);
    if(!basis || price===null)return '';
    return `${y(price/basis.quantity*basis.denom)}円/${basis.suffix}`;
  };
  const labelName = id => state.labels.find(x=>x.id===id)?.name || '未分類';

  function showAuth(step='authStart') {
    $('appShell').classList.add('hidden');$('authShell').classList.remove('hidden');
    for(const id of ['authStart','authLogin','authRegister','authConfirm']) $(id).classList.toggle('hidden',id!==step);
    $('authMessage').classList.add('hidden');
    if(step==='authStart')pendingRegistration=null;
  }
  function authNotice(message) {const el=$('authMessage');el.textContent=message;el.classList.remove('hidden');}
  function showApp() {
    $('authShell').classList.add('hidden');$('appShell').classList.remove('hidden');
    try {sessionStorage.setItem(ACCESS_KEY,'guest');}catch{}
    renderAll();showPage(currentPage);
  }
  function showPage(page) {
    currentPage=['home','products','compare','memo'].includes(page)?page:'home';
    for(const name of ['Home','Products','Compare','Memo']) {
      const id='page'+name;
      $(id).classList.toggle('hidden',name.toLowerCase()!==currentPage);
    }
    document.querySelectorAll('[data-nav]').forEach(btn=>{
      const active=btn.dataset.nav===currentPage;btn.classList.toggle('active',active);
      if(active)btn.setAttribute('aria-current','page');else btn.removeAttribute('aria-current');
    });
    window.scrollTo({top:0,behavior:'instant'});
  }

  function renderHome(){
    $('statProducts').innerHTML=`${state.products.length}<small> 件</small>`;
    $('statMemo').innerHTML=`${state.memoIds.filter(id=>state.products.some(p=>p.id===id)).length}<small> 件</small>`;
    const recent=state.products.slice().sort((a,b)=>text(b.updatedAt).localeCompare(text(a.updatedAt))).slice(0,3);
    $('recentItems').innerHTML=recent.length?recent.map(item=>itemCard(item,false)).join(''):'<div class="empty-state">登録商品がありません。</div>';
  }
  function itemCard(item,controls=true){
    const price=actualPrice(item), inMemo=state.memoIds.includes(item.id);
    return `<article class="item-card"><div class="item-main"><b>${safe(item.name)}<span class="chip">${safe(labelName(item.labelId))}</span></b><small>${safe(item.info||'商品情報なし')} ・ ${safe(item.store)} ・ ${safe(y(item.amount))}${safe(item.unit)}</small><small>${safe(item.kind==='product'?'商品名':'種類比較')} ・ ${safe(unitPrice(item))}</small></div><div class="item-price"><strong>${price===null?'未登録':y(price)+'円'}</strong><small>${item.salePrice!==''?'安売価格を反映':'税込'}</small></div>${controls?`<div class="row-actions"><button data-memo="${safe(item.id)}" type="button">${inMemo?'メモから外す':'メモに追加'}</button><button data-edit="${safe(item.id)}" type="button">編集</button></div>`:''}</article>`;
  }
  function refreshLabelOptions() {
    const filter=$('filterLabel'),value=filter.value;
    filter.innerHTML='<option value="all">すべての分類</option><option value="unclassified">未分類</option>'+state.labels.map(l=>`<option value="${safe(l.id)}">${safe(l.name)}</option>`).join('');
    filter.value=[...filter.options].some(o=>o.value===value)?value:'all';
    const itemSelect=$('itemLabel'),selected=itemSelect.value;
    itemSelect.innerHTML='<option value="">未分類</option>'+state.labels.map(l=>`<option value="${safe(l.id)}">${safe(l.name)}</option>`).join('');
    itemSelect.value=state.labels.some(l=>l.id===selected)?selected:'';
  }
  function renderProducts(){
    const q=$('searchProducts').value.trim().normalize('NFKC').toLowerCase(),filter=$('filterLabel').value;
    let products=state.products.filter(p=>(filter==='all'||(filter==='unclassified'?!p.labelId:p.labelId===filter))&&[p.name,p.info,p.store].some(x=>text(x).normalize('NFKC').toLowerCase().includes(q)));
    const sort=$('sortProducts').value;
    products.sort((a,b)=>sort==='recent'?text(b.updatedAt).localeCompare(text(a.updatedAt)):sort==='price'?(actualPrice(a)??Infinity)-(actualPrice(b)??Infinity):a.name.localeCompare(b.name,'ja'));
    $('productCount').textContent=`${products.length} / ${state.products.length} 件`;
    $('productItems').innerHTML=products.length?products.map(p=>itemCard(p)).join(''):'<div class="empty-state">該当する商品がありません。</div>';
  }
  function renderMemo(){
    state.memoIds=state.memoIds.filter(id=>state.products.some(p=>p.id===id));
    const items=state.memoIds.map(id=>state.products.find(p=>p.id===id)).filter(Boolean);
    const pending=items.filter(p=>!state.checkedIds.includes(p.id));
    $('memoTotal').textContent=y(pending.reduce((s,p)=>s+(actualPrice(p)||0),0))+'円';
    $('memoItems').innerHTML=items.length?items.map(p=>{
      const checked=state.checkedIds.includes(p.id);
      return `<div class="memo-row${checked?' done':''}"><label><input type="checkbox" data-check="${safe(p.id)}" ${checked?'checked':''}><span><b class="memo-name">${safe(p.name)}</b><small class="memo-meta">${safe(p.store)}・${safe(p.info)}</small></span></label><span class="memo-price">${y(actualPrice(p)||0)}円</span><button class="memo-remove" type="button" data-memo="${safe(p.id)}">外す</button></div>`;
    }).join(''):'<div class="empty-state">買い物メモは空です。商品一覧から追加できます。</div>';
  }
  function renderLabels(){
    refreshLabelOptions();
    $('labelCount').textContent=`${state.labels.length}種類のラベル`;
    const host=$('labelItems');host.textContent='';
    state.labels.forEach((label,index)=>{
      const row=document.createElement('div');row.className='label-manager-row';
      const input=document.createElement('input');input.type='text';input.maxLength=32;input.value=label.name;input.setAttribute('aria-label',`ラベル名：${label.name}`);
      input.addEventListener('change',()=>{
        const next=input.value.trim();
        if(!next || state.labels.some(l=>l.id!==label.id && l.name.normalize('NFKC').toLowerCase()===next.normalize('NFKC').toLowerCase())){
          toast('ラベル名を確認してください。同じ名前は登録できません。');input.value=label.name;return;
        }
        label.name=next;save();renderAll();
      });
      const up=document.createElement('button');up.className='outline small';up.type='button';up.textContent='↑';up.setAttribute('aria-label',`${label.name}を上へ移動`);up.disabled=index===0;
      up.addEventListener('click',()=>{[state.labels[index-1],state.labels[index]]=[state.labels[index],state.labels[index-1]];save();renderAll();});
      const down=document.createElement('button');down.className='outline small';down.type='button';down.textContent='↓';down.setAttribute('aria-label',`${label.name}を下へ移動`);down.disabled=index===state.labels.length-1;
      down.addEventListener('click',()=>{[state.labels[index+1],state.labels[index]]=[state.labels[index],state.labels[index+1]];save();renderAll();});
      const del=document.createElement('button');del.className='outline small';del.type='button';del.textContent='削除';del.dataset.labelDelete=label.id;
      row.append(input,up,down,del);host.appendChild(row);
    });
  }
  function calcLine(row){
    const basis=unitBasis(row.amount,row.unit),normal=gross(row.price,'inc',0),sale=row.salePrice===''?null:gross(row.salePrice,'inc',0);
    return basis && normal!==null?{key:basis.key,price:(sale!==null?sale:normal)/basis.quantity,display:`${y((sale!==null?sale:normal)/basis.quantity*basis.denom)}円/${basis.suffix}`}:null;
  }
  function renderCompare(){
    const rows=state.compareRows;
    $('compareRows').innerHTML=rows.map((r,i)=>{
      const calc=calcLine(r);
      const opts=['g','kg','ml','L','個','枚','本','袋'].map(u=>`<option value="${u}"${u===r.unit?' selected':''}>${u}</option>`).join('');
      return `<div class="compare-row" data-compare-id="${safe(r.id)}"><label>商品情報<input data-c-field="info" aria-label="比較商品${i+1}の名称" maxlength="80" value="${safe(r.info)}" placeholder="商品情報"></label><label>内容量<input data-c-field="amount" aria-label="比較商品${i+1}の容量" type="number" min="0" step="any" value="${safe(r.amount)}" placeholder="容量"></label><label>単位<select data-c-field="unit" aria-label="比較商品${i+1}の単位">${opts}</select></label><label>通常価格<input data-c-field="price" type="number" aria-label="比較商品${i+1}の通常価格" min="0" step="any" value="${safe(r.price)}" placeholder="円"></label><label>安売価格<input data-c-field="salePrice" type="number" aria-label="比較商品${i+1}の安売価格" min="0" step="any" value="${safe(r.salePrice)}" placeholder="任意"></label><output class="compare-unit-price">${safe(calc?.display||'-')}</output><button class="compare-remove" type="button" data-remove-compare="${safe(r.id)}" aria-label="比較行を削除">×</button></div>`;
    }).join('');
    refreshCompare();
  }
  function refreshCompare(){
    const rows=state.compareRows.map(r=>({r,calc:calcLine(r)}));
    const groups=new Map();
    for(const x of rows){if(!x.calc)continue;const group=groups.get(x.calc.key)||[];group.push(x);groups.set(x.calc.key,group);}
    document.querySelectorAll('.compare-row').forEach(el=>{
      const row=state.compareRows.find(x=>x.id===el.dataset.compareId);if(!row)return;
      const calc=calcLine(row);el.querySelector('output').textContent=calc?.display||'-';
      const best=calc?Math.min(...(groups.get(calc.key)||[]).map(x=>x.calc.price)):null;
      el.querySelector('output').style.fontWeight=calc && best!==null && Math.abs(calc.price-best)<1e-9?'800':'600';
    });
    const valid=rows.filter(x=>x.calc).length;
    $('compareResult').textContent=valid>=2?'同じ種類の単位を換算して比較しています。単位が違う種類同士は順位を付けません。':'容量と価格を2件以上入力すると比較できます。';
  }
  function renderSettings(){
    $('defaultKind').value=state.defaultKind==='type'?'type':'product';
    $('defaultPriceType').value=state.defaultPriceType==='ex'?'ex':'inc';
    $('standardTax').value=state.standardTax??10;
    $('reducedTax').value=state.reducedTax??8;
  }
  function renderAll(){renderLabels();renderHome();renderProducts();renderMemo();renderCompare();if(!$('settingsDialog').open)renderSettings();}
  function fillItemTax(value){
    const select=$('itemTax');
    const taxes=[state.reducedTax??8,state.standardTax??10,0,value].map(Number).filter(x=>Number.isFinite(x)&&x>=0);
    select.innerHTML=[...new Set(taxes)].map(x=>`<option value="${x}">${x}%</option>`).join('');
    select.value=String(value??state.reducedTax??8);
  }
  function saveSettings(){
    const standard=Number($('standardTax').value),reduced=Number($('reducedTax').value);
    if(!Number.isFinite(standard)||!Number.isFinite(reduced)||standard<0||reduced<0||standard>100||reduced>100||$('standardTax').value===''||$('reducedTax').value===''){
      toast('消費税率は0〜100の数字で入力してください。');return;
    }
    state.standardTax=standard;state.reducedTax=reduced;
    state.defaultKind=$('defaultKind').value==='type'?'type':'product';
    state.defaultPriceType=$('defaultPriceType').value==='ex'?'ex':'inc';
    save();$('settingsDialog').close();toast('設定を保存しました。');
  }


  function openAdd(id=''){
    const item=state.products.find(p=>p.id===id);
    $('productHeading').textContent=item?'商品編集':'商品登録';
    $('editId').value=item?.id||'';
    $('itemKind').value=item?.kind||state.defaultKind;
    $('itemName').value=item?.name||'';
    $('itemInfo').value=item?.info||'';
    $('itemStore').value=item?.store||'';
    $('itemAmount').value=item?.amount??'';
    $('itemUnit').value=item?.unit||'個';
    $('itemPrice').value=item?.price??'';
    $('itemSale').value=item?.salePrice??'';
    $('itemTaxMode').value=item?.taxMode||state.defaultPriceType||'inc';
    fillItemTax(item?.tax??state.reducedTax??8);
    $('itemLabel').value=item?.labelId||'';
    $('removeItem').classList.toggle('hidden',!item);
    $('productError').classList.add('hidden');
    refreshCalc();$('productDialog').showModal();
    requestAnimationFrame(()=>$('itemName').focus());
  }
  function refreshCalc(){
    const normal=gross($('itemPrice').value,$('itemTaxMode').value,$('itemTax').value);
    const sale=$('itemSale').value===''?null:gross($('itemSale').value,$('itemTaxMode').value,$('itemTax').value);
    const basis=unitBasis($('itemAmount').value,$('itemUnit').value);
    const unit=basis && normal!==null?` ・ 単価 ${y((sale??normal)/basis.quantity*basis.denom)}円/${basis.suffix}`:'';
    $('productCalculated').textContent=normal===null?'内容量・通常価格を入力してください。':`通常（税込） ${y(normal)}円${sale===null?'':` ・ 安売（税込） ${y(sale)}円`}${unit}`;
  }
  function submitProduct(e){
    e.preventDefault();
    const name=$('itemName').value.trim(),store=$('itemStore').value.trim(),amount=Number($('itemAmount').value),price=Number($('itemPrice').value),saleRaw=$('itemSale').value;
    if(!name||!store||!$('itemAmount').value||!$('itemPrice').value||!(amount>0)||!Number.isFinite(price)||price<0||(saleRaw!==''&&(!Number.isFinite(Number(saleRaw))||Number(saleRaw)<0))){
      $('productError').textContent='商品名、店舗名、内容量、通常価格を正しく入力してください。';$('productError').classList.remove('hidden');return;
    }
    const id=$('editId').value||makeId();
    const product={id,kind:$('itemKind').value,name,info:$('itemInfo').value.trim(),store,amount,unit:$('itemUnit').value,price,salePrice:saleRaw===''?'':Number(saleRaw),taxMode:$('itemTaxMode').value,tax:Number($('itemTax').value),labelId:$('itemLabel').value,updatedAt:now()};
    const idx=state.products.findIndex(p=>p.id===id);if(idx>=0)state.products[idx]=product;else state.products.push(product);
    save();renderAll();$('productDialog').close();toast(idx>=0?'試験商品を更新しました。':'試験商品を登録しました。');
  }
  function askConfirm(title,message,buttonText,callback){
    confirmHandler=callback;
    $('confirmHeading').textContent=title;
    $('confirmDeleteText').textContent=message;
    $('confirmDelete').textContent=buttonText;
    $('confirmDeleteDialog').showModal();
  }
  function askDelete(message,callback){askConfirm('削除の確認',message,'削除する',callback);}

  function deleteItem(){
    const id=$('editId').value;const item=state.products.find(p=>p.id===id);if(!item)return;
    askDelete(`「${item.name}」を削除します。この操作は元に戻せません。削除してもよろしいですか？`,()=>{
      state.products=state.products.filter(p=>p.id!==id);state.memoIds=state.memoIds.filter(x=>x!==id);state.checkedIds=state.checkedIds.filter(x=>x!==id);save();renderAll();$('productDialog').close();toast('試験商品を削除しました。');
    });
  }

  // File features are deliberately limited to the Ver.1.00 trial schema.
  // Older PriceLog backup formats are rejected, never imported silently.
  const BACKUP_FORMAT='PriceLog.v100.trial.backup';
  const SHARE_FORMAT='PriceLog.v100.trial.share';
  const day=()=>new Date().toISOString().slice(0,10);
  function downloadJson(name,value){
    const blob=new Blob([JSON.stringify(value,null,2)],{type:'application/json;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');link.href=url;link.download=name;
    document.body.appendChild(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  function exportTrialBackup(){
    downloadJson(`PriceLog-v100-test-backup-${day()}.json`,{format:BACKUP_FORMAT,version:1,exportedAt:now(),data:JSON.parse(JSON.stringify(state))});
    toast('試験データを書き出しました。');
  }
  async function readTrialFile(input,format){
    const file=input.files?.[0];if(!file)return null;
    try{
      if(file.size>5*1024*1024)throw Error('ファイルが大きすぎます。');
      const data=JSON.parse(await file.text());
      if(data?.format!==format||!data?.data)throw Error('Ver.1.00試験版用のファイルではありません。');
      if(!Array.isArray(data.data.products))throw Error('商品データを確認できません。');
      if(format===BACKUP_FORMAT&&!Array.isArray(data.data.labels))throw Error('ラベル情報を確認できません。');
      if(format===SHARE_FORMAT&&!Array.isArray(data.data.labels))throw Error('共有ラベル情報を確認できません。');
      return data;
    }catch(error){toast(error.message||'ファイルを読み込めませんでした。');return null;}
    finally{input.value='';}
  }
  function cloneProducts(list){
    // Keep known fields only, to avoid injecting foreign app data into this trial schema.
    const seen=new Set();const out=[];
    for(const p of list){
      if(!p||typeof p!=='object'||!p.id||!p.name||seen.has(String(p.id)))continue;
      const id=String(p.id).slice(0,120);seen.add(id);
      out.push({id,kind:p.kind==='type'?'type':'product',name:text(p.name).slice(0,80),info:text(p.info).slice(0,80),store:text(p.store).slice(0,60),amount:Number(p.amount)>0?Number(p.amount):1,unit:text(p.unit).slice(0,20)||'個',price:Number.isFinite(Number(p.price))?Number(p.price):0,salePrice:p.salePrice===''||p.salePrice==null?'':Number(p.salePrice),taxMode:p.taxMode==='ex'?'ex':'inc',tax:Number.isFinite(Number(p.tax))?Number(p.tax):8,labelId:text(p.labelId),updatedAt:text(p.updatedAt)||now()});
    }
    return out.slice(0,15000);
  }
  function cloneLabels(list){
    const seen=new Set();const out=[];
    for(const l of list){
      if(!l||!l.id||!l.name)continue;
      const id=text(l.id).slice(0,120);if(seen.has(id))continue;seen.add(id);
      out.push({id,name:text(l.name).slice(0,32)});
    }
    return out.slice(0,40);
  }
  function importTrialBackup(snapshot){
    askConfirm('バックアップの読み込み','現在のVer.1.00試験データを、選択したバックアップの内容で置き換えます。Ver.0.93には影響しません。よろしいですか？','読み込む',()=>{
      const source=snapshot.data;
      const products=cloneProducts(source.products),labels=cloneLabels(source.labels);
      state={...seed(),...source,products,labels,memoIds:(source.memoIds||[]).filter(id=>products.some(p=>p.id===id)),checkedIds:(source.checkedIds||[]).filter(id=>products.some(p=>p.id===id)),compareRows:Array.isArray(source.compareRows)?source.compareRows:[],defaultKind:source.defaultKind==='type'?'type':'product',defaultPriceType:source.defaultPriceType==='ex'?'ex':'inc'};
      save();renderAll();toast('試験データを読み込みました。');
    });
  }
  function renderShareList(){
    const q=$('shareSearch').value.trim().normalize('NFKC').toLowerCase();
    const matches=state.products.filter(p=>[p.name,p.store,p.info].some(v=>text(v).normalize('NFKC').toLowerCase().includes(q)));
    $('shareProductItems').innerHTML=matches.map(p=>`<label class="share-item"><input type="checkbox" data-share-id="${safe(p.id)}" ${selectedShareIds.has(p.id)?'checked':''}><span><b>${safe(p.name)}</b><small>${safe(p.store)}・${safe(p.info)}</small></span></label>`).join('')||'<p class="hint">該当する商品はありません。</p>';
    $('shareCount').textContent=`${selectedShareIds.size}件選択`;
  }
  function shareTrialProducts(){
    if(selectedShareIds.size===0){toast('共有する商品を選択してください。');return;}
    const products=state.products.filter(p=>selectedShareIds.has(p.id));
    const used=new Set(products.map(p=>p.labelId));
    const labels=state.labels.filter(l=>used.has(l.id));
    downloadJson(`PriceLog-v100-test-share-${day()}.json`,{format:SHARE_FORMAT,version:1,exportedAt:now(),data:{products,labels}});
    $('shareDialog').close();toast(`${products.length}件の試験商品を書き出しました。`);
  }
  function mergeTrialShared(snapshot){
    const incoming=cloneProducts(snapshot.data.products),incomingLabels=cloneLabels(snapshot.data.labels);
    askConfirm('共有データを追加','選択したVer.1.00試験用の共有データを追加します。同じIDの商品は現在の内容を残します。よろしいですか？','追加する',()=>{
      const knownIds=new Set(state.products.map(p=>p.id));
      // Avoid label-ID conflicts, remap incoming labels with a new ID when needed.
      const map=new Map();let addedLabels=0;
      for(const l of incomingLabels){
        const existing=state.labels.find(old=>old.name.normalize('NFKC').toLowerCase()===l.name.normalize('NFKC').toLowerCase());
        if(existing){map.set(l.id,existing.id);continue;}
        if(state.labels.length>=40)continue;
        const newId=state.labels.some(old=>old.id===l.id)?makeId():l.id;
        state.labels.push({id:newId,name:l.name});map.set(l.id,newId);addedLabels++;
      }
      let added=0;
      for(const p of incoming){
        if(knownIds.has(p.id))continue;
        p.labelId=map.get(p.labelId)||'';
        state.products.push(p);knownIds.add(p.id);added++;
      }
      save();renderAll();toast(`${added}件の商品、${addedLabels}件のラベルを追加しました。`);
    });
  }

  $('chooseLogin').addEventListener('click',()=>showAuth('authLogin'));
  $('chooseRegister').addEventListener('click',()=>showAuth('authRegister'));
  $('chooseGuest').addEventListener('click',showApp);
  document.querySelectorAll('.auth-back').forEach(x=>x.addEventListener('click',()=>showAuth()));
  $('backRegister').addEventListener('click',()=>showAuth('authRegister'));
  document.querySelectorAll('.reveal').forEach(btn=>btn.addEventListener('click',()=>{
    const input=btn.previousElementSibling,show=input.type==='password';input.type=show?'text':'password';btn.classList.toggle('visible',show);btn.setAttribute('aria-pressed',String(show));btn.setAttribute('aria-label',show?'パスワードを非表示':'パスワードを表示');
  }));
  $('loginForm').addEventListener('submit',e=>{e.preventDefault();authNotice('Ver.1.00は画面テスト専用です。ログイン情報は送信されず、実際のアカウントには接続しません。「ログインなしで使用」から画面をご確認ください。');});
  $('registerForm').addEventListener('submit',e=>{
    e.preventDefault();const f=e.currentTarget,email=f.elements.email.value.trim().toLowerCase(),password=f.elements.password.value;
    if(!/^[^\s@]+@gmail\.com$/.test(email)){authNotice('Gmailアドレスを入力してください。');return;}
    if(password.length<8){authNotice('パスワードは8文字以上で入力してください。');return;}
    pendingRegistration={email,password};showAuth('authConfirm');
  });
  $('confirmForm').addEventListener('submit',e=>{
    e.preventDefault();const f=e.currentTarget,email=f.elements.email.value.trim().toLowerCase(),password=f.elements.password.value;
    if(!pendingRegistration||email!==pendingRegistration.email||password!==pendingRegistration.password){authNotice('確認用のGmailアドレスまたはパスワードが一致しません。');return;}
    pendingRegistration=null;f.reset();$('registerForm').reset();authNotice('確認入力は一致しました。ただし、これは試験画面のためアカウントは作成されません。実際のメール送信やクラウド保存も行いません。');
  });
  $('openSettings').addEventListener('click',()=>{renderSettings();$('settingsDialog').showModal();});
  $('openAdd').addEventListener('click',()=>openAdd());
  $('productForm').addEventListener('submit',submitProduct);
  $('removeItem').addEventListener('click',deleteItem);
  for(const id of ['itemPrice','itemSale','itemAmount','itemUnit','itemTaxMode','itemTax']) $(id).addEventListener('input',refreshCalc);
  document.querySelectorAll('[data-close]').forEach(btn=>btn.addEventListener('click',()=>$(btn.dataset.close).close()));
  for(const id of ['settingsDialog','productDialog','confirmDeleteDialog','labelManagerDialog','shareDialog']) {
    $(id).addEventListener('click',e=>{if(e.target===$(id))$(id).close();});
  }
  document.addEventListener('click',e=>{
    const el=e.target.closest('[data-nav],[data-jump],[data-add],[data-edit],[data-memo],[data-check],[data-label-delete]');if(!el)return;
    if(el.dataset.nav){showPage(el.dataset.nav);return;}
    if(el.dataset.jump){showPage(el.dataset.jump);return;}
    if(el.dataset.add){openAdd();return;}
    if(el.dataset.edit){openAdd(el.dataset.edit);return;}
    if(el.dataset.memo){
      const id=el.dataset.memo;state.memoIds=state.memoIds.includes(id)?state.memoIds.filter(x=>x!==id):[...state.memoIds,id];save();renderHome();renderProducts();renderMemo();return;
    }
    if(el.dataset.labelDelete){
      const id=el.dataset.labelDelete;const name=labelName(id);
      askDelete(`ラベル「${name}」を削除します。分類されていた商品は「未分類」に移動します。よろしいですか？`,()=>{
        state.labels=state.labels.filter(l=>l.id!==id);state.products.forEach(p=>{if(p.labelId===id)p.labelId='';});save();renderAll();toast('ラベルを削除しました。');
      });return;
    }
  });
  document.addEventListener('change',e=>{
    const el=e.target;
    if(el.matches('[data-check]')){
      const id=el.dataset.check;state.checkedIds=el.checked?[...new Set([...state.checkedIds,id])]:state.checkedIds.filter(x=>x!==id);save();renderMemo();
    }
  });
  $('searchProducts').addEventListener('input',renderProducts);
  $('filterLabel').addEventListener('change',renderProducts);
  $('sortProducts').addEventListener('change',renderProducts);
  $('saveSettings').addEventListener('click',saveSettings);
  $('manageLabels').addEventListener('click',()=>{$('labelManagerDialog').showModal();});
  $('exportBackup').addEventListener('click',exportTrialBackup);
  $('importBackup').addEventListener('click',()=>$('backupFileInput').click());
  $('backupFileInput').addEventListener('change',async()=>{const file=await readTrialFile($('backupFileInput'),BACKUP_FORMAT);if(file)importTrialBackup(file);});
  $('shareProducts').addEventListener('click',()=>{selectedShareIds=new Set();$('shareSearch').value='';renderShareList();$('shareDialog').showModal();});
  $('shareSearch').addEventListener('input',renderShareList);
  $('shareAll').addEventListener('click',()=>{for(const p of state.products){const q=$('shareSearch').value.trim().normalize('NFKC').toLowerCase();if(!q||[p.name,p.info,p.store].some(v=>text(v).normalize('NFKC').toLowerCase().includes(q)))selectedShareIds.add(p.id);}renderShareList();});
  $('shareNone').addEventListener('click',()=>{for(const el of $('shareProductItems').querySelectorAll('[data-share-id]'))selectedShareIds.delete(el.dataset.shareId);renderShareList();});
  $('shareProductItems').addEventListener('change',e=>{const input=e.target.closest('[data-share-id]');if(!input)return;if(input.checked)selectedShareIds.add(input.dataset.shareId);else selectedShareIds.delete(input.dataset.shareId);renderShareList();});
  $('shareExport').addEventListener('click',shareTrialProducts);
  $('mergeSharedData').addEventListener('click',()=>$('sharedFileInput').click());
  $('sharedFileInput').addEventListener('change',async()=>{const file=await readTrialFile($('sharedFileInput'),SHARE_FORMAT);if(file)mergeTrialShared(file);});

  $('addLabel').addEventListener('click',()=>{
    const input=$('newLabel'),name=input.value.trim();if(!name){input.focus();return;}
    if(state.labels.some(x=>x.name.normalize('NFKC').toLowerCase()===name.normalize('NFKC').toLowerCase())){toast('同じ名前のラベルが登録されています。');return;}
    if(state.labels.length>=40){toast('ラベルは40種類まで登録できます。');return;}
    state.labels.push({id:makeId(),name});input.value='';save();renderAll();input.focus();
  });
  $('newLabel').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('addLabel').click();}});
  $('deleteAll').addEventListener('click',()=>askDelete('表示中の商品情報を全て削除します。この操作は元に戻せません。削除してもよろしいですか？',()=>{
    state.products=[];state.memoIds=[];state.checkedIds=[];save();renderAll();toast('試験用の商品情報を全て削除しました。');
  }));
  $('confirmDelete').addEventListener('click',()=>{const action=confirmHandler;confirmHandler=null;$('confirmDeleteDialog').close();if(action)action();});
  $('testAuthScreen').addEventListener('click',()=>{$('settingsDialog').close();showAuth();});
  $('addCompareRow').addEventListener('click',()=>{state.compareRows.push({id:makeId(),info:'',amount:'',unit:'g',price:'',salePrice:''});save();renderCompare();});
  $('compareRows').addEventListener('click',e=>{
    const btn=e.target.closest('[data-remove-compare]');if(!btn)return;
    state.compareRows=state.compareRows.filter(r=>r.id!==btn.dataset.removeCompare);save();renderCompare();
  });
  $('compareRows').addEventListener('input',e=>{
    const field=e.target.dataset.cField;if(!field)return;
    const row=state.compareRows.find(r=>r.id===e.target.closest('[data-compare-id]')?.dataset.compareId);if(!row)return;
    row[field]=e.target.value;save();refreshCompare();
  });
  $('compareRows').addEventListener('change',e=>{
    const field=e.target.dataset.cField;if(!field)return;
    const row=state.compareRows.find(r=>r.id===e.target.closest('[data-compare-id]')?.dataset.compareId);if(!row)return;
    row[field]=e.target.value;save();refreshCompare();
  });

  if((()=>{try{return sessionStorage.getItem(ACCESS_KEY)==='guest';}catch{return false;}})())showApp();else showAuth();
})();

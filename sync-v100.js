/* PriceLog Rev.25: pure three-way reconciliation. Never commits unresolved conflicts. */
(function(root){
  'use strict';
  const norm=x=>String(x??'').normalize('NFKC').trim().replace(/\s+/g,'').toLowerCase();
  const stable=x=>x===undefined?'undefined':Array.isArray(x)?'['+x.map(stable).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}':JSON.stringify(x);
  const equal=(a,b)=>stable(a)===stable(b);
  const union=(...lists)=>{const seen=new Set();return lists.flat().filter(x=>{const k=stable(x);if(seen.has(k))return false;seen.add(k);return true;});};
  const qty=p=>{
    const u=norm(p.unit),groups=[['mass',{mg:.001,g:1,kg:1000,t:1000000}],['volume',{ml:1,cc:1,cl:10,dl:100,l:1000}],['length',{mm:1,cm:10,m:1000}],['area',{'cm2':1,'cm²':1,'m2':10000,'m²':10000}]];
    for(const [key,map] of groups)if(Object.hasOwn(map,u))return [key,Number(p.amount)*map[u]];
    return ['count:'+u,Number(p.amount)];
  };
  const productKey=p=>JSON.stringify([norm(p.name),norm(p.info),norm(p.store),...qty(p)]);
  const price=p=>p?.price===''||p?.price==null?null:Math.round(Number(p.price)*(p.taxMode==='ex'?1+Number(p.tax)/100:1)*1e6)/1e6;
  const desc=p=>p?[(p.name||p.alias||''),(p.info||''),(p.store||''),p.amount?String(p.amount)+p.unit:'',p.price!==undefined?(price(p)==null?'価格未登録':p.price+'円（'+(p.taxMode==='ex'?'税抜':'税込')+'・税率'+(p.tax??0)+'%）'):'',p.target?'→ '+p.target:'',p.checked!==undefined?(p.checked?'購入済み':'未購入'):''].filter(Boolean).join(' / '):'削除';
  function reconcile(base,local,remote,choices={}){
    const conflicts=[];
    const details=(p,side)=>desc(p)+(p?.reading?' / よみがな：'+p.reading:'')+(p?.labelId?' / ラベル：'+((side.labels||[]).find(l=>l.id===p.labelId)?.name||'未分類'):'');
    const conflict=(id,title,l,r)=>{if(choices[id]==='local')return 'local';if(choices[id]==='remote')return 'remote';conflicts.push({id,title,local:l,remote:r});return 'remote';};
    const maps={};
    const mergeRows=(field)=>{
      const b=new Map((base[field]||[]).map(p=>[p.id,p])),l=new Map((local[field]||[]).map(p=>[p.id,p])),r=new Map((remote[field]||[]).map(p=>[p.id,p]));
      maps[field]={b,l,r};
      const out=[];
      const label={products:'商品',labels:'ラベル',memoItems:'買い物メモ',nameAliases:'商品名の別名',readingOverrides:'よみがな'}[field]||field;
      for(const id of new Set([...r.keys(),...l.keys(),...b.keys()])){
        const B=b.get(id),L=l.get(id),R=r.get(id);let val;
        if(equal(L,B))val=R;
        else if(equal(R,B)||equal(L,R))val=L;
        else if(field==='readingOverrides'&&L&&R&&norm(L.reading)===norm(R.reading))val=String(L.updatedAt||'')>String(R.updatedAt||'')?L:R;
        else if(!L||!R||!B){
          const choice=conflict(field+':'+id,label+'の変更が競合',details(L,local),details(R,remote));val=choice==='local'?L:R;
        }else if(field==='products'){
          // Price, tax, quantity and product identity form a coherent record. Never
          // mix independently edited price/tax/amount fields into a price nobody entered.
          const payload=p=>Object.fromEntries(Object.entries(p).filter(([k])=>!['updatedAt','history','legacyHistory'].includes(k)));
          const bPayload=payload(B),lPayload=payload(L),rPayload=payload(R);
          let picked=R;
          if(equal(lPayload,bPayload))picked=R;
          else if(equal(rPayload,bPayload)||equal(lPayload,rPayload))picked=L;
          else {
            const side=conflict(field+':'+id,label+'の同時編集',details(L,local)+(L.special?' / '+L.special:''),details(R,remote)+(R.special?' / '+R.special:''));
            picked=side==='local'?L:R;
          }
          val={...picked,history:union(R.history||[],L.history||[]),legacyHistory:union(R.legacyHistory||[],L.legacyHistory||[]),updatedAt:[L.updatedAt,R.updatedAt].filter(Boolean).sort().pop()};
          if(!equal(lPayload,bPayload)&&!equal(rPayload,bPayload)&&price(L)!==price(R)){
            const other=picked===L?R:L;
            if(price(other)!=null)val.history=union(val.history,[{at:other.updatedAt||new Date().toISOString(),before:null,after:other.price,store:other.store,note:'同時編集時の別価格（'+(other.taxMode==='ex'?'税抜':'税込')+'）'}]);
          }
        }else{
          val={};const contested=[];
          for(const k of new Set([...Object.keys(B),...Object.keys(L),...Object.keys(R)])){
            if(k==='history'||k==='legacyHistory'){val[k]=union(R[k]||[],L[k]||[]);continue;}
            if(k==='updatedAt'){val[k]=[L[k],R[k]].filter(Boolean).sort().pop();continue;}
            if(equal(L[k],B[k]))val[k]=R[k];
            else if(equal(R[k],B[k])||equal(L[k],R[k]))val[k]=L[k];
            else contested.push(k);
          }
          if(contested.length){
            const choice=conflict(field+':'+id,label+'の同じ項目が変更されました',details(L,local),details(R,remote));
            for(const k of contested)val[k]=(choice==='local'?L:R)[k];
            if(field==='products'&&price(L)!==price(R)&&price(L)!=null&&price(R)!=null){
              const other=choice==='local'?R:L;
              val.history=union(val.history||[],[{at:other.updatedAt||new Date().toISOString(),before:null,after:other.price,store:other.store,note:'同時編集時の別価格（'+(other.taxMode==='ex'?'税抜':'税込')+'）'}]);
            }
          }
        }
        if(val)out.push(structuredClone(val));
      }
      // Preserve local ordering when remote has not reordered existing rows.
      if(field==='labels'){
        const common=(m)=>[...m.keys()].filter(id=>b.has(id));
        if(equal(common(r),[...b.keys()].filter(id=>r.has(id)))&&!equal(common(l),[...b.keys()].filter(id=>l.has(id)))){
          const rank=new Map([...l.keys()].map((id,i)=>[id,i]));out.sort((a,b)=>(rank.get(a.id)??1e6)-(rank.get(b.id)??1e6));
        }
      }
      return out;
    };
    const out={...remote};for(const field of ['products','labels','memoItems','nameAliases','readingOverrides'])out[field]=mergeRows(field);
    const remap=new Map(),productMaps=maps.products;
    const changed=(m,id)=>!equal(m.get(id),productMaps.b.get(id));
    const kept=[],indicesByKey=new Map();
    for(const p of out.products){
      const key=productKey(p),indices=indicesByKey.get(key)||[];
      const matchIndex=indices.find(i=>{const q=kept[i];return !(productMaps.b.has(q.id)&&productMaps.b.has(p.id)&&productKey(productMaps.b.get(q.id))===productKey(productMaps.b.get(p.id)))&&
        ((changed(productMaps.l,p.id)&&changed(productMaps.r,q.id))||(changed(productMaps.r,p.id)&&changed(productMaps.l,q.id)));});
      if(matchIndex===undefined){indices.push(kept.length);indicesByKey.set(key,indices);kept.push(p);continue;}
      const match=kept[matchIndex];
      // Existing server ID wins to preserve references. Conflicting prices require explicit choice.
      const remoteP=productMaps.r.has(match.id)?match:p, localP=remoteP===match?p:match;
      const fieldsConflict=(a,b)=>a&&b&&a!==b;
      const conflictNeeded=price(remoteP)!==price(localP)||fieldsConflict(remoteP.special,localP.special)||fieldsConflict(remoteP.labelId,localP.labelId);
      const chosen=conflictNeeded?conflict('duplicate:'+productKey(p),'同じ商品・店舗・容量を同時に登録',details(localP,local)+(localP.special?' / '+localP.special:''),details(remoteP,remote)+(remoteP.special?' / '+remoteP.special:'')):'remote';
      const primary=chosen==='local'?localP:remoteP,other=primary===localP?remoteP:localP;
      const merged={...primary,id:remoteP.id,reading:primary.reading||other.reading,special:primary.special||other.special,labelId:primary.labelId||other.labelId,
        history:union(remoteP.history||[],localP.history||[]),legacyHistory:union(remoteP.legacyHistory||[],localP.legacyHistory||[]),
        updatedAt:[remoteP.updatedAt,localP.updatedAt].filter(Boolean).sort().pop()};
      if(price(remoteP)!==price(localP)&&price(other)!=null)merged.history=union(merged.history,[{at:other.updatedAt||new Date().toISOString(),before:null,after:other.price,store:other.store,note:'同時登録時の別価格（'+(other.taxMode==='ex'?'税抜':'税込')+'）'}]);
      remap.set(localP.id,remoteP.id);kept[matchIndex]=merged;
    }
    out.products=kept;
    // If both users independently create the same label, keep one ID and update references.
    const labelIds=new Map(),labels=[];
    for(const x of out.labels){const prior=labels.find(y=>norm(y.name)===norm(x.name));if(prior)labelIds.set(x.id,prior.id);else labels.push(x);}
    out.labels=labels;const existingLabels=new Set(labels.map(x=>x.id));
    for(const p of out.products){if(labelIds.has(p.labelId))p.labelId=labelIds.get(p.labelId);if(!existingLabels.has(p.labelId))p.labelId='';}
    const ids=new Set(out.products.map(p=>p.id));
    for(const m of out.memoItems){if(remap.has(m.productId))m.productId=remap.get(m.productId);if(!ids.has(m.productId))m.productId='';}
    // Sets: keep independent additions; honor a deletion of a value present in the base.
    const stores=(x)=>new Map((x.memoStores||[]).map(s=>[norm(s),s]));const B=stores(base),L=stores(local),R=stores(remote);
    out.memoStores=[...new Set([...R.keys(),...L.keys()])].filter(k=>!B.has(k)||(L.has(k)&&R.has(k))).map(k=>R.get(k)||L.get(k));
    for(const k of ['defaultMode','defaultPriceType','standardTax','reducedTax']){
      if(equal(local[k],base[k]))out[k]=remote[k];else if(equal(remote[k],base[k])||equal(local[k],remote[k]))out[k]=local[k];
      else out[k]=conflict('setting:'+k,'設定の同時変更：'+({defaultMode:'登録方法',defaultPriceType:'価格区分',standardTax:'標準税率',reducedTax:'軽減税率'}[k]),String(local[k]),String(remote[k]))==='local'?local[k]:remote[k];
    }
    return {data:out,conflicts};
  }
  const api={reconcile,equal,productKey};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.PriceLogSync25=api;
})(globalThis);

/* PriceLog 1.00: dedicated cloud service. Does not access any v0.93 tables or keys. */
window.PriceLogCloud100 = (() => {
  'use strict';
  const URL = 'https://icgwnxppibsbiciuyvjg.supabase.co';
  // Supabase publishable key, not a service-role secret. Database access is restricted by RLS.
  const KEY = 'sb_publishable_gzC7_Vxo4J0YJ-g-Psw0tw_gY8NF77M';
  let client = null;
  let user = null;
  let initPromise = null;
  const err = (msg) => { throw new Error(msg); };
  const need = () => { if (!client) err('ネットワークまたは認証サービスに接続できません。'); };
  const check = (r) => { if (r.error) throw r.error; return r.data; };
  const getScopeFilter = scope => scope?.type === 'group'
    ? {column:'group_id',id:scope.id,type:'group'}
    : {column:'owner_id',id:user?.id,type:'personal'};
  async function init(){
    if(initPromise)return initPromise;
    initPromise=(async()=>{
      const mod=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
      client=mod.createClient(URL,KEY,{auth:{storageKey:'pricelog-v100-auth-v1',persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
      const {data,error}=await client.auth.getUser();
      user=error?null:(data?.user||null);
      return user;
    })();
    try{return await initPromise;}catch(e){initPromise=null;throw e;}
  }
  async function login(email,password){need();const d=check(await client.auth.signInWithPassword({email,password}));user=d.user;return user;}
  async function register(email,password){need();const redirectTo=location.origin+location.pathname;const d=check(await client.auth.signUp({email,password,options:{emailRedirectTo:redirectTo}}));user=d.session?.user||null;return {hasSession:!!d.session,user:d.user};}
  async function googleLogin(){need();const redirectTo=location.origin+location.pathname;
    check(await client.auth.signInWithOAuth({provider:'custom:pricelog-google',options:{redirectTo}}));
  }
  async function resetPassword(email){need();check(await client.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname}));}
  async function updatePassword(password){need();check(await client.auth.updateUser({password}));}
  async function logout(){if(client)check(await client.auth.signOut({scope:'local'}));user=null;}
  async function refreshUser(){need();const d=check(await client.auth.getUser());user=d?.user||null;return user;}
  async function groups(){need();if(!user)return[];return check(await client.from('pricelog_v100_groups').select('id,name,invite_code,owner_id,created_at').order('created_at',{ascending:true}))||[];}
  async function createGroup(name){need();return check(await client.rpc('pricelog_v100_create_group',{p_name:name}));}
  async function joinGroup(code){need();return check(await client.rpc('pricelog_v100_join_group',{p_code:code}));}
  async function leaveGroup(id){need();return check(await client.rpc('pricelog_v100_leave_group',{p_group_id:id}));}
  async function fetchDoc(scope){
    need();if(!user)err('ログインが必要です。');
    const f=getScopeFilter(scope);
    const d=check(await client.from('pricelog_v100_documents').select('id,revision,data,updated_at')
      .eq('scope_type',f.type).eq(f.column,f.id).limit(1).maybeSingle());
    return d||null;
  }
  async function fetchMeta(scope){
    need();if(!user)err('ログインが必要です。');
    const f=getScopeFilter(scope);
    return check(await client.from('pricelog_v100_documents').select('id,revision,updated_at')
      .eq('scope_type',f.type).eq(f.column,f.id).limit(1).maybeSingle())||null;
  }
  // Optimistic lock: never overwrite a document that was changed on another device.
  async function writeDoc(scope,existing,snapshot){
    need();if(!user)err('ログインが必要です。');
    if(existing?.id){
      const d=check(await client.from('pricelog_v100_documents')
        .update({data:snapshot,revision:Number(existing.revision)+1,updated_at:new Date().toISOString(),updated_by:user.id})
        .eq('id',existing.id).eq('revision',existing.revision)
        .select('id,revision,updated_at').maybeSingle());
      if(!d){const e=new Error('他の端末で更新されています。上書きを中断しました。');e.code='CONFLICT';throw e;}
      return {...d,data:snapshot};
    }
    const f=getScopeFilter(scope);
    try{
      const d=check(await client.from('pricelog_v100_documents').insert({
        scope_type:f.type,owner_id:f.type==='personal'?user.id:null,group_id:f.type==='group'?scope.id:null,
        data:snapshot,revision:1,updated_by:user.id
      }).select('id,revision,updated_at').single());
      return {...d,data:snapshot};
    }catch(e){if(e.code==='23505'){e.code='CONFLICT';e.message='同じ保存先が別の端末で作成されました。自動上書きを中断しました。';}throw e;}
  }
  // Realtime is an invalidation signal only. Fetch/CAS and RLS remain authoritative.
  // When publication/connection does not allow events, the app uses its five-second polling fallback.
  function watchDoc(scope,onChange,onStatus){
    need();const f=getScopeFilter(scope);
    const channel=client.channel('pricelog-rev25-'+f.type+'-'+String(f.id)+'-'+Math.random().toString(36).slice(2))
      .on('postgres_changes',{event:'*',schema:'public',table:'pricelog_v100_documents',filter:f.column+'=eq.'+f.id},()=>onChange())
      .subscribe(status=>onStatus?.(status));
    return ()=>{client.removeChannel(channel).catch(()=>{});};
  }
  return {init,login,register,googleLogin,resetPassword,updatePassword,logout,refreshUser,groups,createGroup,joinGroup,leaveGroup,fetchDoc,fetchMeta,writeDoc,watchDoc,getUser:()=>user};
})();

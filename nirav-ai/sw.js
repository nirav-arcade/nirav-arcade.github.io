/* Nirav AI 2.0 - offline shell. HTML hamesha network se (taaki update turant mile). */
const C='nirav-ai-2-0-1';
const SHELL=['./','./index.html','./favicon.png','./manifest.json','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>Promise.all(SHELL.map(u=>c.add(u).catch(()=>{})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request;
  if(r.method!=='GET')return;
  let u;try{u=new URL(r.url)}catch(x){return}
  if(u.origin!==location.origin)return;
  const isHTML=r.mode==='navigate'||/\.html?$/i.test(u.pathname)||/\/$/.test(u.pathname);
  if(isHTML){
    e.respondWith(fetch(r,{cache:'no-store'}).then(res=>{if(res&&res.ok){const cp=res.clone();caches.open(C).then(c=>c.put('./index.html',cp)).catch(()=>{})}return res})
      .catch(()=>caches.match(r).then(m=>m||caches.match('./index.html')).then(m=>m||Response.error())));
    return;
  }
  e.respondWith(caches.match(r).then(m=>m||fetch(r).then(res=>{if(res&&res.ok){const cp=res.clone();caches.open(C).then(c=>c.put(r,cp)).catch(()=>{})}return res})));
});

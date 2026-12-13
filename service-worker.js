self.addEventListener('push',event=>{
  let payload={};
  try{payload=event.data?event.data.json():{}}catch{payload={body:event.data?.text?.()||''}}
  const title=String(payload.title||'Pi Monitor').slice(0,100);
  const options={
    body:String(payload.body||'Bạn có thông báo mới.').slice(0,500),
    tag:String(payload.tag||'pi-monitor-notification').slice(0,120),
    data:{url:String(payload.url||'/').slice(0,500)},
    renotify:false
  };
  event.waitUntil(self.registration.showNotification(title,options));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL(event.notification.data?.url||'/',self.location.origin).href;
  event.waitUntil((async()=>{
    const clientsList=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for(const client of clientsList){
      if(client.url.startsWith(self.location.origin)){
        await client.focus();
        if('navigate' in client)await client.navigate(target);
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});

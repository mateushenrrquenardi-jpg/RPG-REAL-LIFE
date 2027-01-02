// Notificações móveis disparadas pelo painel aberto. Sem cache de dados do jogador.
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const panel = windows.find(client => client.url.startsWith(self.registration.scope));
    if (panel) {
      await panel.focus();
      panel.postMessage("weekly-focus");
    } else {
      await self.clients.openWindow(self.registration.scope);
    }
  })());
});

// Loaded into the generated service worker through `importScripts` (see next.config.ts).
self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = {};
  }
  // Safari revokes a subscription whose pushes show nothing, so always show something.
  event.waitUntil(
    self.registration.showNotification(message.title || "SowCycle", {
      body: message.body || "มีรายการต้องเช็ควันนี้",
      icon: "/icon-192x192.png",
      lang: "th",
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // The query makes this a full navigation even when the home page is already open, so the list reloads.
  const url = `/?push=${Date.now()}#today-checks`;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        try {
          const focused = await client.focus();
          await focused.navigate(url);
          return;
        } catch {
          // This window is not controlled by this worker, or it just closed.
        }
      }
      await self.clients.openWindow(url);
    })()
  );
});

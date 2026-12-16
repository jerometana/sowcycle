import { createClient } from "@/utils/supabase/client";

const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

/** False until the deployment has a VAPID key, which hides every push control. */
export const pushConfigured = Boolean(publicKey);

export type PushState = "needs-home-screen" | "unsupported" | "denied" | "off" | "on";

const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const isInstalled = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

const hasPushApi = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const workerReady = () =>
  Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("service worker did not become ready")), 10_000)
    ),
  ]);

const currentSubscription = async () => {
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
};

const keyBytes = (base64url: string) => {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
};

export const readPushState = async (): Promise<PushState> => {
  // Safari on iOS exposes the push API only to apps opened from the home screen.
  if (isIos() && !isInstalled()) return "needs-home-screen";
  if (!hasPushApi()) return "unsupported";
  if (Notification.permission === "denied") return "denied";

  const subscription = await currentSubscription();
  if (!subscription || Notification.permission !== "granted") return "off";

  // The browser's subscription alone proves nothing: it may belong to another account on this device.
  const { data, error } = await createClient()
    .from("push_subscriptions")
    .select("id")
    .eq("endpoint", subscription.endpoint)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? "on" : "off";
};

const forget = async (subscription: PushSubscription) => {
  const { error } = await createClient()
    .from("push_subscriptions")
    .delete()
    .eq("endpoint", subscription.endpoint);
  if (error) throw new Error(error.message);
  await subscription.unsubscribe();
};

/** Call from a click handler: browsers only show the permission prompt in response to one. */
export const enablePush = async (): Promise<PushState> => {
  if (!publicKey) throw new Error("NEXT_PUBLIC_VAPID_PUBLIC_KEY is not set");
  const permission = await Notification.requestPermission();
  if (permission === "denied") return "denied";
  if (permission !== "granted") return "off";

  const registration = await workerReady();
  // Always start from a new endpoint, so a subscription left behind by another account is never reused.
  const previous = await registration.pushManager.getSubscription();
  if (previous) await forget(previous);

  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(publicKey),
  });
  const { keys } = subscription.toJSON();
  const { error } = await createClient()
    .from("push_subscriptions")
    .insert({ endpoint: subscription.endpoint, p256dh: keys?.p256dh, auth: keys?.auth });
  if (error) {
    await subscription.unsubscribe();
    throw new Error(error.message);
  }
  return "on";
};

export const disablePush = async (): Promise<PushState> => {
  const subscription = await currentSubscription();
  if (subscription) await forget(subscription);
  return "off";
};

/** Best effort, and bounded: signing out must not wait on a slow network. */
export const disablePushBeforeSignOut = async () => {
  if (!pushConfigured || !hasPushApi()) return;
  await Promise.race([
    disablePush().catch((error) => console.error("Failed to turn off push reminders", error)),
    new Promise((resolve) => setTimeout(resolve, 3_000)),
  ]);
};

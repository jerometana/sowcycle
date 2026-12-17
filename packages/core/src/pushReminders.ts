import { checkEvents, checksOn, type FarmDay } from "./checks";
import { PREGNANCY_CHECK_DAYS } from "./cycle";
import type { EventBreeding } from "./events";
import { checkReminderCopy } from "./reminders";

export type FarmBreeding = EventBreeding & { user_id: string };

export type DueReminder = { key: string; title: string; body: string };

export type PushMessage = { title: string; body: string };

export type PushSubscriptionRow = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

export const dueCheckReminders = (
  breedings: FarmBreeding[],
  day: FarmDay
): Map<string, DueReminder[]> => {
  const byFarm = new Map<string, DueReminder[]>();
  for (const breeding of breedings) {
    for (const event of checksOn(checkEvents([breeding]), day)) {
      const reminders = byFarm.get(breeding.user_id) ?? [];
      reminders.push({
        key: `breeding:${event.sourceId}:${event.kind}:${day}`,
        ...checkReminderCopy(event),
      });
      byFarm.set(breeding.user_id, reminders);
    }
  }
  return byFarm;
};

const DAY_MS = 86_400_000;

/** The `breed_date` ranges, `from` inclusive and `to` exclusive, that have a check due on `day`. */
export const breedDateWindows = (day: FarmDay): { from: Date; to: Date }[] => {
  const midnight = Date.parse(`${day}T00:00:00+07:00`);
  return PREGNANCY_CHECK_DAYS.map((days) => ({
    from: new Date(midnight - days * DAY_MS),
    to: new Date(midnight - (days - 1) * DAY_MS),
  }));
};

const MAX_LINES = 5;

export const composePush = (reminders: DueReminder[]): PushMessage => {
  if (reminders.length === 1) {
    const [{ title, body }] = reminders;
    return { title, body };
  }
  const lines = reminders.slice(0, MAX_LINES).map((r) => r.body);
  if (reminders.length > MAX_LINES) lines.push(`และอีก ${reminders.length - MAX_LINES} รายการ`);
  return { title: `วันนี้ต้องเช็ค ${reminders.length} รายการ`, body: lines.join("\n") };
};

// Endpoints are written by signed-in users and the server posts to them, so only real push services pass.
const PUSH_SERVICE_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)notify\.windows\.com$/,
];

export const isPushServiceEndpoint = (endpoint: string): boolean => {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    PUSH_SERVICE_HOSTS.some((host) => host.test(url.hostname))
  );
};

export type SendResult = "sent" | "gone" | "failed";

export type PushDeps = {
  listSubscriptions: () => Promise<PushSubscriptionRow[]>;
  listBreedings: (day: FarmDay) => Promise<FarmBreeding[]>;
  /** Records the keys as delivered to the device and returns the ones no earlier run had recorded. */
  claim: (subscriptionId: string, keys: string[]) => Promise<string[]>;
  release: (subscriptionId: string, keys: string[]) => Promise<void>;
  removeSubscription: (subscriptionId: string) => Promise<void>;
  pruneDeliveries: (before: Date) => Promise<void>;
  send: (subscription: PushSubscriptionRow, message: PushMessage) => Promise<SendResult>;
};

export type PushSummary = {
  day: FarmDay;
  sent: number;
  alreadySent: number;
  removed: number;
  failed: number;
};

type Outcome = "sent" | "alreadySent" | "removed" | "failed";

const remindDevice = async (
  subscription: PushSubscriptionRow,
  reminders: DueReminder[],
  deps: PushDeps
): Promise<Outcome> => {
  if (!isPushServiceEndpoint(subscription.endpoint)) {
    await deps.removeSubscription(subscription.id);
    return "removed";
  }

  // Claim before sending: two overlapping cron runs must not both notify the same device.
  const claimed = await deps.claim(subscription.id, reminders.map((r) => r.key));
  if (claimed.length === 0) return "alreadySent";

  const message = composePush(reminders.filter((r) => claimed.includes(r.key)));
  const result = await deps.send(subscription, message);
  if (result === "sent") return "sent";
  if (result === "gone") {
    await deps.removeSubscription(subscription.id);
    return "removed";
  }
  await deps.release(subscription.id, claimed);
  return "failed";
};

const CONCURRENCY = 10;

// Delivery keys contain their day, so a row only prevents a duplicate on that day.
const DELIVERY_RETENTION_DAYS = 7;

export const sendDailyReminders = async (day: FarmDay, deps: PushDeps): Promise<PushSummary> => {
  const summary: PushSummary = { day, sent: 0, alreadySent: 0, removed: 0, failed: 0 };
  const retainFrom = new Date(Date.parse(`${day}T00:00:00+07:00`) - DELIVERY_RETENTION_DAYS * DAY_MS);
  await deps.pruneDeliveries(retainFrom).catch((error) => {
    console.error("deleting old reminder deliveries failed:", error);
  });
  const subscriptions = await deps.listSubscriptions();
  if (subscriptions.length === 0) return summary;

  const dueByFarm = dueCheckReminders(await deps.listBreedings(day), day);
  const queue = subscriptions.flatMap((subscription) => {
    const reminders = dueByFarm.get(subscription.user_id);
    return reminders ? [{ subscription, reminders }] : [];
  });

  for (let i = 0; i < queue.length; i += CONCURRENCY) {
    const outcomes = await Promise.all(
      queue.slice(i, i + CONCURRENCY).map(({ subscription, reminders }) =>
        remindDevice(subscription, reminders, deps).catch((error): Outcome => {
          console.error(`reminder for subscription ${subscription.id} failed:`, error);
          return "failed";
        })
      )
    );
    for (const outcome of outcomes) summary[outcome] += 1;
  }
  return summary;
};

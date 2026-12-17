import "server-only";
import { createClient } from "@supabase/supabase-js";
import webpush, { WebPushError } from "web-push";
import {
  breedDateWindows,
  type FarmBreeding,
  type PushDeps,
  type PushSubscriptionRow,
} from "@sowcycle/core";

const PAGE_SIZE = 1000;
// A reminder for this morning is useless the next day, so the push service may drop it after this.
const TTL_SECONDS = 12 * 60 * 60;
const VAPID_SUBJECT = "https://sowcycle.vercel.app";

type PushEnv = {
  supabaseUrl: string;
  serviceRoleKey: string;
  vapidPublicKey: string;
  vapidPrivateKey: string;
};

export const readPushEnv = (): PushEnv | { missing: string[] } => {
  const values = {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
  };
  const missing = Object.entries(values).flatMap(([name, value]) => (value ? [] : [name]));
  if (missing.length > 0) return { missing };
  return {
    supabaseUrl: values.NEXT_PUBLIC_SUPABASE_URL!,
    serviceRoleKey: values.SUPABASE_SERVICE_ROLE_KEY!,
    vapidPublicKey: values.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
    vapidPrivateKey: values.VAPID_PRIVATE_KEY!,
  };
};

type Page<T> = { data: T[] | null; error: { message: string } | null };

const readAll = async <T>(page: (from: number, to: number) => PromiseLike<Page<T>>): Promise<T[]> => {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE_SIZE) return rows;
  }
};

type BreedingRow = {
  id: number;
  sow_id: number;
  breed_date: string;
  expected_farrow_date: string | null;
  actual_farrow_date: string | null;
  is_aborted: boolean | null;
  sows: { name: string | null; user_id: string };
};

export const pushDeps = (env: PushEnv): PushDeps => {
  const db = createClient(env.supabaseUrl, env.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    // Next.js caches GET fetches made while handling a request unless told not to.
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
  });

  return {
    listSubscriptions: () =>
      readAll<PushSubscriptionRow>((from, to) =>
        db.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth").order("id").range(from, to)
      ),

    listBreedings: async (day) => {
      const due = breedDateWindows(day)
        .map((w) => `and(breed_date.gte.${w.from.toISOString()},breed_date.lt.${w.to.toISOString()})`)
        .join(",");
      const rows = await readAll<BreedingRow>((from, to) =>
        db
          .from("breedings")
          .select("id, sow_id, breed_date, expected_farrow_date, actual_farrow_date, is_aborted, sows!inner(name, user_id)")
          .is("actual_farrow_date", null)
          .or(due)
          .order("id")
          .range(from, to)
          .returns<BreedingRow[]>()
      );
      return rows.map(
        (row): FarmBreeding => ({
          id: String(row.id),
          sow_id: String(row.sow_id),
          sow_name: row.sows.name ?? `Sow #${row.sow_id}`,
          user_id: row.sows.user_id,
          breed_date: row.breed_date,
          expected_farrow_date: row.expected_farrow_date ?? row.breed_date,
          actual_farrow_date: row.actual_farrow_date,
          is_aborted: row.is_aborted ?? false,
        })
      );
    },

    claim: async (subscriptionId, keys) => {
      const { data, error } = await db
        .from("reminder_deliveries")
        .upsert(
          keys.map((key) => ({ subscription_id: subscriptionId, reminder_key: key })),
          { onConflict: "subscription_id,reminder_key", ignoreDuplicates: true }
        )
        .select("reminder_key");
      if (error) throw new Error(error.message);
      return (data ?? []).map((row: { reminder_key: string }) => row.reminder_key);
    },

    release: async (subscriptionId, keys) => {
      const { error } = await db
        .from("reminder_deliveries")
        .delete()
        .eq("subscription_id", subscriptionId)
        .in("reminder_key", keys);
      if (error) throw new Error(error.message);
    },

    removeSubscription: async (subscriptionId) => {
      const { error } = await db.from("push_subscriptions").delete().eq("id", subscriptionId);
      if (error) throw new Error(error.message);
    },

    pruneDeliveries: async (before) => {
      const { error } = await db.from("reminder_deliveries").delete().lt("sent_at", before.toISOString());
      if (error) throw new Error(error.message);
    },

    send: async (subscription, message) => {
      try {
        await webpush.sendNotification(
          { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
          JSON.stringify(message),
          {
            vapidDetails: { subject: VAPID_SUBJECT, publicKey: env.vapidPublicKey, privateKey: env.vapidPrivateKey },
            TTL: TTL_SECONDS,
            urgency: "high",
            timeout: 10_000,
          }
        );
        return "sent";
      } catch (error) {
        if (error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410)) return "gone";
        const reason = error instanceof WebPushError ? `HTTP ${error.statusCode}` : String(error);
        console.error(`push to subscription ${subscription.id} failed: ${reason}`);
        return "failed";
      }
    },
  };
};

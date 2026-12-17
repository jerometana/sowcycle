import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { farmDay, sendDailyReminders } from "@sowcycle/core";
import { pushDeps, readPushEnv } from "@/lib/push/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const sha256 = (value: string) => createHash("sha256").update(value).digest();

const isAuthorized = (request: Request) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return timingSafeEqual(sha256(request.headers.get("authorization") ?? ""), sha256(`Bearer ${secret}`));
};

/** Called by Vercel Cron, which sends `Authorization: Bearer $CRON_SECRET`. */
export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const env = readPushEnv();
  if ("missing" in env) {
    console.error(`push reminders are not configured, missing: ${env.missing.join(", ")}`);
    return NextResponse.json({ error: "not configured" }, { status: 503 });
  }

  const summary = await sendDailyReminders(farmDay(new Date()), pushDeps(env));
  return NextResponse.json(summary, { status: summary.failed > 0 ? 502 : 200 });
}

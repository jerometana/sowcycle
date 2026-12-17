import { describe, expect, it } from "vitest";
import { breedDateWindows,
  composePush,
  dueCheckReminders,
  isPushServiceEndpoint,
  sendDailyReminders,
  type FarmBreeding,
  type PushDeps,
  type PushMessage,
  type PushSubscriptionRow,
  type SendResult,
} from "./pushReminders";

const day = "2026-12-17";

const breeding = (id: string, userId: string, name: string, breedDate: string): FarmBreeding => ({
  id,
  user_id: userId,
  sow_id: id,
  sow_name: name,
  breed_date: breedDate,
  expected_farrow_date: "2027-03-19T17:00:00Z",
  actual_farrow_date: null,
  is_aborted: false,
});

// Both are due on 17 December in Bangkok: bred 26 November (day 21) and 5 November (day 42).
const aDay21 = breeding("7", "farmer-a", "ชมพู่", "2026-11-25T17:00:00Z");
const aDay42 = breeding("8", "farmer-a", "มะลิ", "2026-11-04T17:00:00Z");
const bDay21 = breeding("9", "farmer-b", "ส้มโอ", "2026-11-25T17:00:00Z");
const aNotDue = breeding("10", "farmer-a", "ลำไย", "2026-11-30T17:00:00Z");

describe("dueCheckReminders", () => {
  it("groups the checks that are due by the farm that owns the sow", () => {
    const due = dueCheckReminders([aDay21, bDay21, aNotDue], day);
    expect(due.get("farmer-a")).toEqual([
      { key: "breeding:7:check21:2026-12-17", title: "ตรวจท้อง 21 วัน", body: "ชมพู่: ครบ 21 วันหลังผสมวันนี้" },
    ]);
    expect(due.get("farmer-b")?.map((r) => r.key)).toEqual(["breeding:9:check21:2026-12-17"]);
  });

  it("changes the key when the check moves to another day, so an edited breed date reminds again", () => {
    const moved = { ...aDay21, breed_date: "2026-11-26T17:00:00Z" };
    expect(dueCheckReminders([moved], "2026-12-18").get("farmer-a")?.[0].key).toBe(
      "breeding:7:check21:2026-12-18"
    );
  });

  it("has nothing for a farrowed or aborted breeding", () => {
    const farrowed = { ...aDay21, actual_farrow_date: "2026-12-10T17:00:00Z" };
    const aborted = { ...aDay42, is_aborted: true };
    expect(dueCheckReminders([farrowed, aborted], day).size).toBe(0);
  });
});

describe("composePush", () => {
  const reminder = (n: number) => ({ key: `k${n}`, title: "ตรวจท้อง 21 วัน", body: `แม่ ${n}` });

  it("uses the same words as the mobile notification when one sow is due", () => {
    expect(composePush([reminder(1)])).toEqual({ title: "ตรวจท้อง 21 วัน", body: "แม่ 1" });
  });

  it("puts several sows in one notification", () => {
    expect(composePush([reminder(1), reminder(2)])).toEqual({
      title: "วันนี้ต้องเช็ค 2 รายการ",
      body: "แม่ 1\nแม่ 2",
    });
  });

  it("shortens a long list", () => {
    const { title, body } = composePush([1, 2, 3, 4, 5, 6, 7].map(reminder));
    expect(title).toBe("วันนี้ต้องเช็ค 7 รายการ");
    expect(body).toBe("แม่ 1\nแม่ 2\nแม่ 3\nแม่ 4\nแม่ 5\nและอีก 2 รายการ");
  });
});

describe("isPushServiceEndpoint", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://web.push.apple.com/QGx",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAA",
    "https://wns2-sg2p.notify.windows.com/w/?token=abc",
  ])("accepts %s", (url) => {
    expect(isPushServiceEndpoint(url)).toBe(true);
  });

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://169.254.169.254/latest/meta-data",
    "https://localhost/admin",
    "https://fcm.googleapis.com.evil.example/x",
    "https://evilpush.apple.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://user:pass@fcm.googleapis.com/x",
    "not a url",
  ])("rejects %s", (url) => {
    expect(isPushServiceEndpoint(url)).toBe(false);
  });
});

describe("sendDailyReminders", () => {
  const device = (id: string, userId: string): PushSubscriptionRow => ({
    id,
    user_id: userId,
    endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
    p256dh: "p",
    auth: "a",
  });

  const setup = ({
    devices,
    breedings = [aDay21, aDay42, bDay21],
    send = async (): Promise<SendResult> => "sent",
  }: {
    devices: PushSubscriptionRow[];
    breedings?: FarmBreeding[];
    send?: (subscription: PushSubscriptionRow) => Promise<SendResult>;
  }) => {
    const rows = [...devices];
    const delivered = new Set<string>();
    const pushes: { device: string; message: PushMessage }[] = [];
    const deps: PushDeps = {
      listSubscriptions: async () => [...rows],
      listBreedings: async () => breedings,
      claim: async (id, keys) => {
        const fresh = keys.filter((key) => !delivered.has(`${id}|${key}`));
        fresh.forEach((key) => delivered.add(`${id}|${key}`));
        return fresh;
      },
      release: async (id, keys) => {
        keys.forEach((key) => delivered.delete(`${id}|${key}`));
      },
      pruneDeliveries: async () => {},
      removeSubscription: async (id) => {
        rows.splice(rows.findIndex((row) => row.id === id), 1);
      },
      send: async (subscription, message) => {
        const result = await send(subscription);
        if (result === "sent") pushes.push({ device: subscription.id, message });
        return result;
      },
    };
    return { deps, rows, pushes, delivered };
  };

  it("sends one push per device, holding only that farm's sows", async () => {
    const { deps, pushes } = setup({
      devices: [device("a-phone", "farmer-a"), device("a-laptop", "farmer-a"), device("b-phone", "farmer-b")],
    });
    const summary = await sendDailyReminders(day, deps);

    expect(summary).toEqual({ day, sent: 3, alreadySent: 0, removed: 0, failed: 0 });
    expect(pushes.map((p) => p.device).sort()).toEqual(["a-laptop", "a-phone", "b-phone"]);
    const bodyFor = (id: string) => pushes.find((p) => p.device === id)!.message.body;
    expect(bodyFor("a-phone")).toContain("ชมพู่");
    expect(bodyFor("a-phone")).toContain("มะลิ");
    expect(bodyFor("a-phone")).not.toContain("ส้มโอ");
    expect(bodyFor("b-phone")).toBe("ส้มโอ: ครบ 21 วันหลังผสมวันนี้");
  });

  it("sends nothing the second time it runs on the same day", async () => {
    const { deps, pushes } = setup({ devices: [device("a-phone", "farmer-a")] });
    await sendDailyReminders(day, deps);
    const second = await sendDailyReminders(day, deps);

    expect(second).toEqual({ day, sent: 0, alreadySent: 1, removed: 0, failed: 0 });
    expect(pushes).toHaveLength(1);
  });

  it("sends nothing to a farm with no check today", async () => {
    const { deps, pushes } = setup({ devices: [device("c-phone", "farmer-c")] });
    const summary = await sendDailyReminders(day, deps);

    expect(summary).toEqual({ day, sent: 0, alreadySent: 0, removed: 0, failed: 0 });
    expect(pushes).toEqual([]);
  });

  it("deletes a subscription the push service reports gone, and still serves the others", async () => {
    const { deps, rows } = setup({
      devices: [device("old-phone", "farmer-a"), device("b-phone", "farmer-b")],
      send: async (s) => (s.id === "old-phone" ? "gone" : "sent"),
    });
    const summary = await sendDailyReminders(day, deps);

    expect(summary).toEqual({ day, sent: 1, alreadySent: 0, removed: 1, failed: 0 });
    expect(rows.map((row) => row.id)).toEqual(["b-phone"]);
  });

  it("releases its claim when a send fails, so a later run tries again", async () => {
    let attempts = 0;
    const { deps } = setup({
      devices: [device("a-phone", "farmer-a")],
      send: async () => (++attempts === 1 ? "failed" : "sent"),
    });

    expect((await sendDailyReminders(day, deps)).failed).toBe(1);
    expect((await sendDailyReminders(day, deps)).sent).toBe(1);
  });

  it("keeps going when the database fails for one device", async () => {
    const { deps, pushes } = setup({
      devices: [device("a-phone", "farmer-a"), device("b-phone", "farmer-b")],
    });
    const claim = deps.claim;
    deps.claim = async (id, keys) => {
      if (id === "a-phone") throw new Error("connection reset");
      return claim(id, keys);
    };
    const summary = await sendDailyReminders(day, deps);

    expect(summary).toEqual({ day, sent: 1, alreadySent: 0, removed: 0, failed: 1 });
    expect(pushes.map((p) => p.device)).toEqual(["b-phone"]);
  });

  it("deletes a subscription whose endpoint is not a push service, without calling it", async () => {
    let called = false;
    const { deps, rows } = setup({
      devices: [{ ...device("x", "farmer-a"), endpoint: "https://internal.example/admin" }],
      send: async () => {
        called = true;
        return "sent";
      },
    });
    const summary = await sendDailyReminders(day, deps);

    expect(called).toBe(false);
    expect(rows).toEqual([]);
    expect(summary.removed).toBe(1);
  });
});

describe("delivery retention", () => {
  const deps = (pruneDeliveries: PushDeps["pruneDeliveries"], sent: string[]): PushDeps => ({
    listSubscriptions: async () => [
      { id: "a-phone", user_id: "farmer-a", endpoint: "https://fcm.googleapis.com/fcm/send/a", p256dh: "p", auth: "a" },
    ],
    listBreedings: async () => [aDay21],
    claim: async (_id, keys) => keys,
    release: async () => {},
    removeSubscription: async () => {},
    pruneDeliveries,
    send: async (subscription) => {
      sent.push(subscription.id);
      return "sent";
    },
  });

  it.each([
    ["2026-12-17", "2026-12-09T17:00:00.000Z"],
    ["2027-01-03", "2026-12-26T17:00:00.000Z"],
  ])("on %s keeps deliveries from %s, Bangkok midnight 7 days earlier", async (today, cutoff) => {
    const cutoffs: string[] = [];
    await sendDailyReminders(today, deps(async (before) => void cutoffs.push(before.toISOString()), []));
    expect(cutoffs).toEqual([cutoff]);
  });

  it("still sends today's reminders when the cleanup fails", async () => {
    const sent: string[] = [];
    const summary = await sendDailyReminders(
      day,
      deps(async () => {
        throw new Error("statement timeout");
      }, sent)
    );
    expect(sent).toEqual(["a-phone"]);
    expect(summary).toMatchObject({ sent: 1, failed: 0 });
  });
});

describe("breedDateWindows", () => {
  it.each([
    ["2026-11-25T16:59:59.999Z", false],
    ["2026-11-25T17:00:00.000Z", true],
    ["2026-11-26T16:59:59.999Z", true],
    ["2026-11-26T17:00:00.000Z", false],
    ["2026-11-04T17:00:00.000Z", true],
    ["2026-11-05T16:59:59.999Z", true],
    ["2026-11-05T17:00:00.000Z", false],
  ])("a breeding at %s is fetched for 17 December: %s", (breedDate, fetched) => {
    const at = new Date(breedDate);
    expect(breedDateWindows("2026-12-17").some((w) => at >= w.from && at < w.to)).toBe(fetched);
  });
});

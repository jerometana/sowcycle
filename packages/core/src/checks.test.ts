import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { format } from "date-fns";
import { reminderSchedule } from "./reminders";
import { checkEvents, checksOn, farmDay } from "./checks";
import type { EventBreeding } from "./events";

// Bred on 26 November 2026. The web date picker stores Bangkok midnight, which is still the 25th in UTC.
const pregnant: EventBreeding = {
  id: "7",
  sow_id: "1",
  sow_name: "Sow A",
  breed_date: "2026-11-25T17:00:00+00:00",
  expected_farrow_date: "2027-03-19T17:00:00+00:00",
  actual_farrow_date: null,
  is_aborted: false,
};

const kindsOn = (breedings: EventBreeding[], day: string) =>
  checksOn(checkEvents(breedings), day).map((e) => e.kind);

describe("farmDay", () => {
  it.each([
    ["2026-12-16T16:59:59.999Z", "2026-12-16"],
    ["2026-12-16T17:00:00.000Z", "2026-12-17"],
    ["2026-12-17T00:00:00.000Z", "2026-12-17"],
    ["2026-12-31T17:00:00.000Z", "2027-01-01"],
  ])("%s is %s in Bangkok", (instant, day) => {
    expect(farmDay(new Date(instant))).toBe(day);
  });
});

describe("checkEvents", () => {
  it("leaves out the farrowing date", () => {
    expect(checkEvents([pregnant]).map((e) => e.kind)).toEqual(["check21", "check42"]);
  });

  it("drops a breeding that has farrowed or aborted", () => {
    const farrowed = { ...pregnant, actual_farrow_date: "2026-12-10T17:00:00+00:00" };
    const aborted = { ...pregnant, is_aborted: true };
    expect(checkEvents([farrowed, aborted])).toEqual([]);
  });
});

describe("checksOn", () => {
  it.each([
    ["2026-12-16", []],
    ["2026-12-17", ["check21"]],
    ["2026-12-18", []],
    ["2027-01-06", []],
    ["2027-01-07", ["check42"]],
    ["2027-01-08", []],
  ])("on %s the due checks are %j", (day, kinds) => {
    expect(kindsOn([pregnant], day)).toEqual(kinds);
  });

  it.each(["2026-11-25T17:00:00Z", "2026-11-26T03:30:00Z", "2026-11-26T16:59:59Z"])(
    "gives the same day for any time of 26 November in Bangkok (%s)",
    (breed_date) => {
      expect(kindsOn([{ ...pregnant, breed_date }], "2026-12-17")).toEqual(["check21"]);
    }
  );

  it("returns every sow that is due on the same day", () => {
    const sowB = { ...pregnant, id: "8", sow_id: "2", sow_name: "Sow B", breed_date: "2026-11-04T17:00:00Z" };
    expect(checksOn(checkEvents([pregnant, sowB]), "2026-12-17").map((e) => `${e.sowName}:${e.kind}`).sort()).toEqual([
      "Sow A:check21",
      "Sow B:check42",
    ]);
  });
});

describe.each(["Europe/Berlin", "Asia/Bangkok", "UTC"])("on a device in %s", (zone) => {
  beforeEach(() => {
    vi.stubEnv("TZ", zone);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // Bred on 11 March 2027 in Bangkok. Europe moves its clocks on 28 March, inside the 21 days.
  const overDstChange = { ...pregnant, breed_date: "2027-03-10T17:00:00+00:00" };

  it("puts both checks on the farm's day", () => {
    expect(checkEvents([overDstChange]).map((e) => farmDay(e.date)).sort()).toEqual(["2027-04-01", "2027-04-22"]);
  });

  it("schedules both check reminders for 07:00 device time on the farm's day", () => {
    const checks = reminderSchedule([overDstChange], [], new Date("2027-03-11T00:00:00Z")).filter((r) => r.key.includes(":check"));
    expect(checks.map((r) => format(r.fireAt, "yyyy-MM-dd HH:mm"))).toEqual(["2027-04-01 07:00", "2027-04-22 07:00"]);
  });
});

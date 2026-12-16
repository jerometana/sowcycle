import { cycleEvents, type CycleEvent, type EventBreeding } from "./events";

/** A calendar day on the farm, as `yyyy-MM-dd` in Asia/Bangkok. */
export type FarmDay = string;

// Asia/Bangkok is UTC+7 all year, so a fixed offset is exact and needs no Intl support on Hermes.
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

export const farmDay = (instant: Date): FarmDay =>
  new Date(instant.getTime() + BANGKOK_OFFSET_MS).toISOString().slice(0, 10);

export type CheckKind = Extract<CycleEvent["kind"], "check21" | "check42">;
export type CheckEvent = CycleEvent & { kind: CheckKind };

const isCheck = (event: CycleEvent): event is CheckEvent =>
  event.kind === "check21" || event.kind === "check42";

export const checkEvents = (breedings: EventBreeding[]): CheckEvent[] =>
  cycleEvents(breedings, []).filter(isCheck);

export const checksOn = (breedings: EventBreeding[], day: FarmDay): CheckEvent[] =>
  checkEvents(breedings).filter((event) => farmDay(event.date) === day);

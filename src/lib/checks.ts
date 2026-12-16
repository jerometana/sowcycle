import type { CheckKind } from "@sowcycle/core";

// `title` matches the breeding card; `detail` matches the mobile home screen and its notification.
export const CHECK_COPY: Record<CheckKind, { title: string; detail: string }> = {
  check21: { title: "กลับสัดครั้งที่ 1", detail: "ตรวจท้อง 21 วัน" },
  check42: { title: "กลับสัดครั้งที่ 2", detail: "ตรวจท้อง 42 วัน" },
};

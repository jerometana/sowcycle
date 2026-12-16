"use client";

import { useEffect, useRef } from "react";
import { checksOn, farmDay, type CheckEvent } from "@sowcycle/core";
import { CheckEventList } from "@/components/Calendar/CheckEventList";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

interface TodayChecksProps {
  events: CheckEvent[];
  loading: boolean;
  error: string | null;
}

export function TodayChecks({ events, loading, error }: TodayChecksProps) {
  const section = useRef<HTMLElement>(null);

  // The list renders after its data loads, too late for the browser's own jump to the anchor.
  useEffect(() => {
    if (!loading && window.location.hash === "#today-checks") {
      section.current?.scrollIntoView();
    }
  }, [loading]);

  const due = checksOn(events, farmDay(new Date()));

  return (
    <section ref={section} id="today-checks" className="scroll-mt-16 space-y-4">
      <h2 className="text-xl font-semibold">
        วันนี้ต้องเช็ค{!loading && !error && ` (${due.length})`}
      </h2>
      {loading ? (
        <Skeleton className="h-32 w-full" />
      ) : error ? (
        <div className="rounded-lg bg-red-50 p-4 text-red-500">
          เกิดข้อผิดพลาดในการโหลดข้อมูล: {error}
        </div>
      ) : due.length === 0 ? (
        <Card className="bg-transparent">
          <CardContent className="flex h-20 items-center justify-center p-4 text-center text-muted-foreground">
            วันนี้ไม่มีแม่พันธุ์ที่ต้องเช็คกลับสัด
          </CardContent>
        </Card>
      ) : (
        <CheckEventList events={due} />
      )}
    </section>
  );
}

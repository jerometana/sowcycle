"use client";

import Link from "next/link";
import { parseISO } from "date-fns";
import { ChevronRight, CircleAlert } from "lucide-react";
import { farmDay, type CheckEvent } from "@sowcycle/core";
import { AddToCalendarButton } from "@/components/AddToCalendarButton";
import { FadeIn } from "@/components/animations/FadeIn";
import InfoIcon from "@/components/InfoIcon";
import { Card, CardContent } from "@/components/ui/card";
import { useFarmToday } from "@/hooks/useFarmToday";
import { CHECK_COPY } from "@/lib/checks";

export function CheckEventList({ events }: { events: CheckEvent[] }) {
  const today = useFarmToday();

  if (events.length === 0) return null;

  return (
    <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
      {events.map((event, index) => {
        const { title, detail } = CHECK_COPY[event.kind];
        const day = farmDay(event.date);
        // Local midnight of the Bangkok day, so formatting cannot shift it to a neighbouring date.
        const date = parseISO(day);

        return (
          <FadeIn key={`${event.kind}-${event.sourceId}`} delay={index * 0.1}>
            <Card className="overflow-hidden border-none">
              <CardContent className="space-y-4 p-4">
                <Link href={`/sows/${event.sowId}`} className="-m-2 block space-y-4 rounded-lg p-2 transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-lg font-bold text-amber-700">
                      {title} แม่{event.sowName}
                    </h3>
                    <ChevronRight size={20} className="shrink-0 text-muted-foreground" />
                  </div>
                  <InfoIcon
                    label={detail}
                    icon={<CircleAlert size={24} />}
                    className="text-amber-500"
                  >
                    <span className="font-semibold text-gray-900">
                      {date.toLocaleDateString("th-TH", {
                        year: "numeric",
                        month: "long",
                        day: "numeric",
                      })}
                    </span>{" "}
                    {day === today && (
                      <span className="text-sm font-medium text-amber-700">วันนี้</span>
                    )}
                  </InfoIcon>
                </Link>
                {day >= today && (
                  <AddToCalendarButton
                    title={`${title} แม่${event.sowName}`}
                    description={`${detail}\nแม่พันธุ์: ${event.sowName}`}
                    startDate={date}
                    className="w-full h-12 text-base font-medium"
                  />
                )}
              </CardContent>
            </Card>
          </FadeIn>
        );
      })}
    </div>
  );
}

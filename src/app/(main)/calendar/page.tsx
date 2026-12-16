"use client";

import React, { useState, useMemo, useCallback } from "react";
import { Calendar } from "@/components/ui/calendar";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertTriangle } from "lucide-react";
import { format, parseISO } from "date-fns";
import { checksOn, farmDay } from "@sowcycle/core";
import { CheckEventList } from "@/components/Calendar/CheckEventList";
import { cn } from "@/lib/utils";
import { FarrowEventList } from "@/components/Calendar/FarrowEventList";
import { SaleableEventList } from "@/components/Calendar/SaleableEventList";
import { useCalendarData } from "@/hooks/useCalendarData";
import { useFarmToday } from "@/hooks/useFarmToday";
import TopBar from "@/components/TopBar";

// Calendar cells are local midnights named after their day, so they compare to farm days by name.
const dayOf = (cell: Date) => format(cell, "yyyy-MM-dd");
const isOn = (instant: Date, cell: Date) => farmDay(instant) === dayOf(cell);

// Main component
export default function CalendarPage() {
  const today = useFarmToday();
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(() =>
    parseISO(farmDay(new Date()))
  );
  const { data, loading, error, refetch } = useCalendarData();
  const { farrowEvents, saleableEvents, checkEvents } = data;

  // Memoized filtered events for selected date
  const selectedDateEvents = useMemo(() => {
    if (!selectedDate) return { farrow: [], saleable: [] };

    return {
      farrow: farrowEvents.filter((event) =>
        isOn(event.actualFarrowDate || event.expectedDate, selectedDate)
      ),
      saleable: saleableEvents.filter((event) => {
        if (event.soldDate) {
          return isOn(event.soldDate, selectedDate);
        }
        return isOn(event.saleableDate, selectedDate);
      }),
    };
  }, [selectedDate, farrowEvents, saleableEvents]);

  const selectedDateChecks = useMemo(
    () =>
      selectedDate ? checksOn(checkEvents, dayOf(selectedDate)) : [],
    [selectedDate, checkEvents]
  );

  // Memoized calendar modifiers
  const calendarModifiers = useMemo(() => {
    const checkDays = new Set(checkEvents.map((event) => farmDay(event.date)));
    const hasOtherEvent = (date: Date) =>
      farrowEvents.some((event) =>
        isOn(event.actualFarrowDate || event.expectedDate, date)
      ) ||
      saleableEvents.some((event) =>
        isOn(event.soldDate || event.saleableDate, date)
      );

    return {
      hasCheck: (date: Date) =>
        checkDays.has(dayOf(date)) && dayOf(date) > today && !hasOtherEvent(date),
      pastCheck: (date: Date) =>
        checkDays.has(dayOf(date)) && dayOf(date) < today && !hasOtherEvent(date),
      // Today's cell is always black, so a fill cannot show there either.
      checkDot: (date: Date) =>
        checkDays.has(dayOf(date)) && (hasOtherEvent(date) || dayOf(date) === today),
      hasEvent: (date: Date) =>
        farrowEvents.some((event) =>
          isOn(event.actualFarrowDate || event.expectedDate, date)
        ),
      overdue: (date: Date) =>
        farrowEvents.some(
          (event) =>
            !event.actualFarrowDate &&
            isOn(event.expectedDate, date) &&
            event.isOverdue
        ),
      hasSaleableEvent: (date: Date) =>
        saleableEvents.some((event) => {
          if (event.soldDate) return isOn(event.soldDate, date);
          return isOn(event.saleableDate, date);
        }),
      saleablePastDue: (date: Date) =>
        saleableEvents.some(
          (event) =>
            !event.soldDate &&
            isOn(event.saleableDate, date) &&
            event.isPastDue
        ),
    };
  }, [farrowEvents, saleableEvents, checkEvents, today]);

  const handleDateSelect = useCallback((date: Date | undefined) => {
    if (date) {
      setSelectedDate(date);
    }
  }, []);

  if (error) {
    return (
      <div className="p-6">
        <Card>
          <CardContent className="flex items-center justify-center h-64">
            <div className="text-center">
              <AlertTriangle className="w-12 h-12 mx-auto mb-4 text-red-500" />
              <p className="text-red-600">{error}</p>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <>
      <TopBar title="ปฏิทิน" />
      <main className="space-y-4 p-4 pt-0 md:pb-8 md:p-8">
        <div className="grid grid-cols-1 gap-8">
          <div className="lg:col-span-1">
            <div className="p-1 bg-white rounded-2xl overflow-hidden">
              <Calendar
                mode="single"
                disabled={loading}
                numberOfMonths={1}
                selected={selectedDate}
                onSelect={handleDateSelect}
                today={parseISO(today)}
                defaultMonth={parseISO(today)}
                className={cn(
                  "w-full flex justify-center",
                  loading && "animate-pulse"
                )}
                modifiers={calendarModifiers}
                modifiersClassNames={{
                  hasEvent: "bg-primary text-white",
                  overdue: "bg-primary/50 text-white",
                  hasSaleableEvent: "bg-lime-500 text-white",
                  saleablePastDue: "bg-lime-500/50 text-white",
                  hasCheck: "bg-amber-700 text-white",
                  pastCheck: "bg-amber-100 text-amber-900",
                  checkDot:
                    "relative after:absolute after:bottom-0.5 after:left-1/2 after:h-1 after:w-1 after:-translate-x-1/2 after:rounded-full after:bg-amber-500 after:ring-1 after:ring-white",
                }}
              />
            </div>
            <ul className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {[
                ["bg-primary", "คลอด"],
                ["bg-lime-500", "ขายได้"],
                ["bg-amber-700", "เช็คกลับสัด"],
              ].map(([color, label]) => (
                <li key={label} className="flex items-center gap-1.5">
                  <span aria-hidden className={cn("h-2 w-2 rounded-full", color)} />
                  {label}
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-2">
            {loading ? (
              <div className="space-y-8">
                <div className="space-y-4">
                  <Skeleton className="w-48 h-8" />
                  <Skeleton className="w-full h-32 rounded-xl" />
                </div>
                <div className="space-y-4">
                  <Skeleton className="w-48 h-8" />
                  <Skeleton className="w-full h-32 rounded-xl" />
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <h2 className="text-xl font-bold">
                  {selectedDate?.toLocaleDateString("th-TH", {
                    year: "numeric",
                    month: "long",
                    day: "numeric",
                  })}
                </h2>
                <div className="space-y-2">
                  <CheckEventList events={selectedDateChecks} />
                  {selectedDateEvents.farrow.length > 0 && (
                    <div>
                      <FarrowEventList
                        events={selectedDateEvents.farrow}
                        onSuccess={refetch}
                      />
                    </div>
                  )}
                  {selectedDateEvents.saleable.length > 0 && (
                    <div>
                      <SaleableEventList
                        events={selectedDateEvents.saleable}
                        onSuccess={refetch}
                      />
                    </div>
                  )}
                  {selectedDateChecks.length === 0 &&
                    selectedDateEvents.farrow.length === 0 &&
                    selectedDateEvents.saleable.length === 0 && (
                      <div className="flex flex-col items-center justify-center h-64 border-gray-200">
                        <p className="text-muted-foreground">
                          ไม่มีรายการในวันที่นี้
                        </p>
                      </div>
                    )}
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </>
  );
}

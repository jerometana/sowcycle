"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff, BellRing, Loader2, Share } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import {
  disablePush,
  enablePush,
  pushConfigured,
  readPushState,
  type PushState,
} from "@/lib/push/client";

function HomeScreenSteps() {
  return (
    <div className="space-y-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
      <p className="font-semibold">บน iPhone และ iPad ต้องเพิ่ม SowCycle ไปที่หน้าจอโฮมก่อน</p>
      <ol className="list-decimal space-y-1.5 pl-5">
        <li>เปิดเว็บนี้ใน Safari</li>
        <li>
          กดปุ่มแชร์ <Share aria-hidden className="inline h-4 w-4 align-text-bottom" /> (ด้านล่างหน้าจอ)
        </li>
        <li>เลือก &quot;เพิ่มไปยังหน้าจอโฮม&quot; (Add to Home Screen)</li>
        <li>เปิด SowCycle จากไอคอนบนหน้าจอโฮม เข้าสู่ระบบ แล้วกลับมากดเปิดการแจ้งเตือนที่หน้านี้</li>
      </ol>
      <p>ต้องเป็น iOS 16.4 ขึ้นไป</p>
    </div>
  );
}

const MESSAGES: Record<"unsupported" | "denied", string> = {
  unsupported:
    "เบราว์เซอร์นี้ยังรับการแจ้งเตือนไม่ได้ ลองใช้ Chrome, Edge หรือ Safari เวอร์ชันล่าสุด (iPhone ต้องเป็น iOS 16.4 ขึ้นไป)",
  denied:
    "การแจ้งเตือนของ SowCycle ถูกปิดไว้ในเครื่องนี้ เปิดได้ที่การตั้งค่าการแจ้งเตือนของเบราว์เซอร์หรือของเครื่อง แล้วกลับมาที่หน้านี้",
};

export function PushReminderCard() {
  const { toast } = useToast();
  const [state, setState] = useState<PushState | "loading" | "error">("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pushConfigured) return;
    readPushState().then(setState, (error) => {
      console.error("Failed to read push state", error);
      setState("error");
    });
  }, []);

  // Permission is changed outside the page, in browser or device settings, so look again on return.
  useEffect(() => {
    if (state !== "denied") return;
    const recheck = () => {
      if (document.visibilityState !== "visible") return;
      readPushState().then(setState, (error) => {
        console.error("Failed to read push state", error);
      });
    };
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("focus", recheck);
    return () => {
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("focus", recheck);
    };
  }, [state]);

  if (!pushConfigured) return null;

  const run = async (action: () => Promise<PushState>) => {
    setBusy(true);
    try {
      setState(await action());
    } catch (error) {
      console.error("Failed to change push reminders", error);
      toast({
        title: "เกิดข้อผิดพลาด",
        description: "เปลี่ยนการแจ้งเตือนไม่สำเร็จ ลองใหม่อีกครั้ง",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const buttonClass = "h-12 w-full rounded-full text-base font-medium";
  const spinner = <Loader2 className="mr-2 h-5 w-5 animate-spin" />;

  return (
    <Card className="mb-4" id="push-reminders">
      <CardHeader>
        <CardTitle>การแจ้งเตือน</CardTitle>
        <CardDescription>
          เด้งเตือนบนเครื่องนี้ราว 7 โมงเช้า ในวันที่มีแม่หมูครบ 21 หรือ 42 วันหลังผสม
        </CardDescription>
      </CardHeader>
      <CardContent>
        {state === "loading" ? (
          <Button disabled className={buttonClass}>
            {spinner}
            กำลังตรวจสอบ...
          </Button>
        ) : state === "needs-home-screen" ? (
          <HomeScreenSteps />
        ) : state === "unsupported" || state === "denied" ? (
          <p className="rounded-2xl bg-secondary p-4 text-sm text-muted-foreground">
            {MESSAGES[state]}
          </p>
        ) : state === "on" ? (
          <div className="space-y-3">
            <p role="status" className="flex items-center gap-2 rounded-2xl bg-green-50 p-4 text-sm font-medium text-green-800">
              <BellRing aria-hidden className="h-5 w-5" />
              เปิดอยู่บนเครื่องนี้
            </p>
            <Button variant="secondary" className={buttonClass} disabled={busy} onClick={() => run(disablePush)}>
              {busy ? spinner : <BellOff aria-hidden className="mr-2 h-5 w-5" />}
              ปิดการแจ้งเตือน
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {state === "error" && (
              <p className="text-sm text-red-600">ตรวจสอบสถานะไม่สำเร็จ กดปุ่มเพื่อลองเปิดอีกครั้ง</p>
            )}
            <Button className={`${buttonClass} text-white`} disabled={busy} onClick={() => run(enablePush)}>
              {busy ? spinner : <Bell aria-hidden className="mr-2 h-5 w-5" />}
              เปิดการแจ้งเตือน
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

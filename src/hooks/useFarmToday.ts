import { useEffect, useState } from "react";
import { farmDay, type FarmDay } from "@sowcycle/core";

/** Today on the farm, kept current while the page stays open past midnight. */
export function useFarmToday(): FarmDay {
  const [today, setToday] = useState(() => farmDay(new Date()));

  useEffect(() => {
    const refresh = () => setToday(farmDay(new Date()));
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  return today;
}

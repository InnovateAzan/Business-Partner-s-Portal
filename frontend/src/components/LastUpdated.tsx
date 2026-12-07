import { useEffect, useState } from "react";
import { subscribeLastUpdated } from "../api/swrCache";

function format(at: number) {
  return new Date(at).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
}

/** Quiet "last updated" stamp. Only its own text changes, so nothing else on the page re-renders or blinks. */
export function LastUpdated() {
  const [at, setAt] = useState(Date.now());
  useEffect(() => {
    let timer: number | undefined;
    const unsubscribe = subscribeLastUpdated((value) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setAt(value), 1000);
    });
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, []);
  return <span className="last-updated no-initcap" title="Time of the latest data refresh">Last updated: {format(at)}</span>;
}

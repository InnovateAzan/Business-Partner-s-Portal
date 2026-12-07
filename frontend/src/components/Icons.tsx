import type { ReactNode } from "react";

/** Outline icon set (rounded, 1.75 stroke). Names are kept stable; unknown names fall back to the dashboard icon. */
const paths: Record<string, ReactNode> = {
  dashboard: <><rect x="3" y="3" width="7.5" height="9" rx="2" /><rect x="13.5" y="3" width="7.5" height="5" rx="2" /><rect x="13.5" y="11" width="7.5" height="10" rx="2" /><rect x="3" y="15" width="7.5" height="6" rx="2" /></>,
  po: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M9 13h6M9 17h4" /></>,
  grn: <><path d="M3 8l9-5 9 5v9l-9 5-9-5z" /><path d="M3 8l9 5 9-5M12 13v9" /></>,
  invoice: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></>,
  payment: <><rect x="3" y="5.5" width="18" height="13" rx="3" /><path d="M3 10h18M7 15h3" /></>,
  user: <><circle cx="12" cy="8" r="3.8" /><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" /></>,
  users: <><circle cx="9" cy="8.5" r="3.3" /><path d="M2.8 19.5c.7-3.2 3-4.9 6.2-4.9s5.5 1.7 6.2 4.9" /><path d="M16 5.4a3.3 3.3 0 0 1 0 6.2M18.5 14.9c1.5.6 2.5 2 2.8 4.6" /></>,
  bell: <><path d="M18 9a6 6 0 0 0-12 0c0 6-2.5 7.5-2.5 7.5h17S18 15 18 9" /><path d="M10 20a2.2 2.2 0 0 0 4 0" /></>,
  support: <><circle cx="12" cy="12" r="9" /><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.7M12 17.4h.01" /></>,
  download: <><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14" /></>,
  logout: <><path d="M9 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H9" /><path d="M15 8l4 4-4 4M19 12H9" /></>,
  admin: <><path d="M12 3l7.5 3v5.5c0 4.7-3.1 8-7.5 9.5-4.4-1.5-7.5-4.8-7.5-9.5V6z" /><path d="M8.8 12l2.2 2.2 4.2-4.6" /></>,
  integration: <><rect x="8" y="8" width="8" height="8" rx="2" /><path d="M12 3v5M12 16v5M3 12h5M16 12h5" /></>,
  history: <><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5" /><path d="M3.5 4v4.5H8M12 7.5V12l3 2" /></>,
  signup: <><circle cx="10" cy="8" r="3.8" /><path d="M3.5 20c.7-3.5 3.2-5.4 6.5-5.4 1.6 0 3 .4 4.2 1.2M18 10.5v6M15 13.5h6" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.2 2" /></>,
  check: <><circle cx="12" cy="12" r="9" /><path d="M8 12.3l2.7 2.7L16 9.5" /></>,
  alert: <><path d="M12 3.5l9.5 16.5h-19z" /><path d="M12 10v4.5M12 17.6h.01" /></>,
  ban: <><circle cx="12" cy="12" r="9" /><path d="M5.7 5.7l12.6 12.6" /></>,
  filter: <><path d="M4 5h16l-6.2 7.3v5.7l-3.6 2v-7.7z" /></>,
  chart: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  truck: <><path d="M2.5 6.5h11v10h-11zM13.5 10h4l3 3v3.5h-7" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></>,
  package: <><path d="M3.5 7.5L12 3l8.5 4.5v9L12 21l-8.5-4.5z" /><path d="M3.5 7.5L12 12l8.5-4.5M12 12v9M7.7 5.2l8.6 4.6" /></>,
  building: <><rect x="4" y="3" width="11" height="18" rx="2" /><path d="M15 9h3.5A1.5 1.5 0 0 1 20 10.5V21M8 7.5h3M8 11.5h3M8 15.5h3" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2.8v2.4M12 18.8v2.4M4.6 7.4l2.1 1.2M17.3 15.4l2.1 1.2M4.6 16.6l2.1-1.2M17.3 8.6l2.1-1.2" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  file: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></>,
  refresh: <><path d="M20 11a8 8 0 0 0-14.3-4.3L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14.3 4.3L20 15.5M20 20v-4.5h-4.5" /></>,
  x: <><path d="M6 6l12 12M18 6L6 18" /></>,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  trash: <><path d="M4 7h16M9 7V4.5h6V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5M14 11v5" /></>,
  edit: <><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17z" /><path d="M13.5 8.5l3 3" /></>,
  lock: <><rect x="4.5" y="10.5" width="15" height="10" rx="3" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M3.5 7.5L12 13l8.5-5.5" /></>,
  activity: <><path d="M3 12h4l2.5-7 5 14L17 12h4" /></>,
  wallet: <><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3" /><rect x="3" y="8" width="18" height="12" rx="3" /><circle cx="16.5" cy="14" r="1.2" /></>,
  "arrow-right": <><path d="M5 12h14M13 6l6 6-6 6" /></>,
  "arrow-left": <><path d="M19 12H5M11 6l-6 6 6 6" /></>,
  send: <><path d="M21 3L10.5 13.5M21 3l-6.5 18-4-7.5L3 9.5z" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.6h.01" /></>,
  circle: <><circle cx="12" cy="12" r="8" /></>,
  tick: <><path d="M5 12.5l4.5 4.5L19 7.5" /></>,
  "chevron-down": <><path d="M6 9l6 6 6-6" /></>,
  type: <><path d="M5 7V5h14v2M12 5v14M9 19h6" /></>,
  sliders: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2.2" /><circle cx="9" cy="17" r="2.2" /></>,
  warehouse: <><path d="M3 10l9-6 9 6v10H3z" /><path d="M8 20v-7h8v7M8 16.5h8" /></>,
};

export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name] ?? paths.dashboard}
    </svg>
  );
}

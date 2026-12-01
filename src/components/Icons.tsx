import type { ReactNode } from "react";

const base = { width: 16, height: 16, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;

function icon(children: ReactNode, fill = false) {
  return function Icon({ size = 16 }: { size?: number }) {
    return (
      <svg {...base} width={size} height={size} aria-hidden="true" fill={fill ? "currentColor" : "none"} stroke={fill ? "none" : "currentColor"}>
        {children}
      </svg>
    );
  };
}

export const IconPlay = icon(<path d="M4.5 2.8v10.4a.5.5 0 0 0 .77.42l8-5.2a.5.5 0 0 0 0-.84l-8-5.2a.5.5 0 0 0-.77.42Z" />, true);
export const IconStop = icon(<rect x="3.5" y="3.5" width="9" height="9" rx="1.8" />, true);
export const IconRestart = icon(<><path d="M13 8a5 5 0 1 1-1.6-3.7" /><path d="M13 2.5v3h-3" /></>);
export const IconTrash = icon(<><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8h5.8l.6-8" /></>);
export const IconPlus = icon(<path d="M8 3v10M3 8h10" />);
export const IconChecks = icon(<><rect x="2.5" y="3" width="11" height="10" rx="1.5" /><path d="M5.2 8.2l1.8 1.8 3.4-3.6" /></>);
export const IconX = icon(<path d="M4 4l8 8M12 4l-8 8" />);
export const IconChevron = icon(<path d="M4 6l4 4 4-4" />);
export const IconFolder = icon(<path d="M2 4.5A1.5 1.5 0 0 1 3.5 3H6l1.5 1.8h5A1.5 1.5 0 0 1 14 6.3v5.2a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7Z" />);
export const IconCamera = icon(<><path d="M2 5.5A1.5 1.5 0 0 1 3.5 4h1.2l.8-1.2h5l.8 1.2h1.2A1.5 1.5 0 0 1 14 5.5v6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-6Z" /><circle cx="8" cy="8.4" r="2.2" /></>);
export const IconBack = icon(<path d="M9.5 3.5L5 8l4.5 4.5" />);
export const IconForward = icon(<path d="M6.5 3.5L11 8l-4.5 4.5" />);
export const IconReload = icon(<><path d="M13 8a5 5 0 1 1-1.6-3.7" /><path d="M13 2.5v3h-3" /></>);
export const IconRotate = icon(<><rect x="2.5" y="5" width="8" height="9" rx="1.6" transform="rotate(-90 6.5 9.5)" /><path d="M10.5 2.5h3v3" /><path d="M13.5 2.5C12 1.5 10 1.6 8.7 2.7" /></>);
export const IconGear = icon(<><circle cx="8" cy="8" r="2.2" /><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1" /></>);
export const IconTouch = icon(<><path d="M6.2 8V3.6a1.2 1.2 0 0 1 2.4 0V7l3 .6a1.6 1.6 0 0 1 1.3 1.6l-.4 3a2 2 0 0 1-2 1.7H7.5a2 2 0 0 1-1.5-.7L3.4 10a1.1 1.1 0 0 1 1.6-1.5L6.2 9.6" /></>);
export const IconShield = icon(<path d="M8 2l5 1.8v3.9c0 3-2 5.2-5 6.3-3-1.1-5-3.3-5-6.3V3.8L8 2Z" />);
export const IconStatusBar = icon(<><rect x="1.8" y="2.5" width="12.4" height="11" rx="2" /><path d="M1.8 5.5h12.4" /></>);
export const IconInfo = icon(<><circle cx="8" cy="8" r="6" /><path d="M8 7.2v3.6" /><circle cx="8" cy="5.2" r=".4" fill="currentColor" /></>);
export const IconHistory = icon(<><circle cx="8" cy="8" r="5.5" /><path d="M8 5v3.2l2 1.2" /></>);
export const IconCheck = icon(<path d="M3.5 8.5l3 3 6-6.5" />);
export const IconLayout1 = icon(<rect x="4.5" y="2.5" width="7" height="11" rx="1.4" />);
export const IconLayout2 = icon(<><rect x="1.8" y="2.5" width="5.4" height="11" rx="1.2" /><rect x="8.8" y="2.5" width="5.4" height="11" rx="1.2" /></>);
export const IconLayout3 = icon(<><rect x="1.5" y="3" width="3.8" height="10" rx="1" /><rect x="6.1" y="3" width="3.8" height="10" rx="1" /><rect x="10.7" y="3" width="3.8" height="10" rx="1" /></>);
export const IconPhone = icon(<><rect x="4.5" y="1.8" width="7" height="12.4" rx="1.8" /><path d="M7 3.6h2" /></>);
export const IconTablet = icon(<><rect x="2.5" y="2" width="11" height="12" rx="1.6" /><circle cx="8" cy="3.6" r=".4" fill="currentColor" /></>);
export const IconSidebar = icon(<><rect x="2" y="3" width="12" height="10" rx="2" /><path d="M6 3v10" /></>);
export const IconFocus = icon(<><path d="M2 5.5V3.2A1.2 1.2 0 0 1 3.2 2H5.5M10.5 2h2.3A1.2 1.2 0 0 1 14 3.2v2.3M14 10.5v2.3a1.2 1.2 0 0 1-1.2 1.2h-2.3M5.5 14H3.2A1.2 1.2 0 0 1 2 12.8v-2.3" /><rect x="5.6" y="5" width="4.8" height="6" rx="1" /></>);
export const IconLaptop = icon(<><rect x="3" y="3" width="10" height="7.2" rx="1" /><path d="M1.6 12.2h12.8" /></>);
export const IconPin = icon(<><path d="M8 14s4.5-4 4.5-7.5a4.5 4.5 0 0 0-9 0C3.5 10 8 14 8 14Z" /><circle cx="8" cy="6.5" r="1.6" /></>);
export const IconTerminal = icon(<><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="2" /><path d="M4.6 6.2l2 1.8-2 1.8M8 10h3" /></>);

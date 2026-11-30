import type { PreviewConfig } from "./bridge";
import { getSafeArea } from "../devices/geometry";
import type { DeviceProfile, Orientation } from "../devices/types";

/** What the proxy and in-page agent need to impersonate a device. */
export function buildPreviewConfig(
  profile: DeviceProfile,
  orientation: Orientation,
  touch: boolean,
  geo?: { enabled: boolean; lat: number; lon: number } | null,
): PreviewConfig {
  touch = touch && profile.family !== "mac";
  return {
    insets: getSafeArea(profile, orientation),
    touch,
    userAgent: profile.userAgent.ua,
    platform: profile.userAgent.platform,
    maxTouchPoints: touch ? profile.userAgent.maxTouchPoints : 0,
    devicePixelRatio: profile.display.dpr,
    geo: geo?.enabled ? { lat: geo.lat, lon: geo.lon, accuracy: 10 } : null,
  };
}

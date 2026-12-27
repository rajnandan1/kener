import type { AdminTranslator } from "./context";
import { formatDistanceToNow } from "date-fns";
import { getAdminLanguage } from "./languages";
import { adminLocaleTag, maxDiagnosticLength, type AdminLocale } from "./messages";

/** Display-only duration formatting; source timestamps and stored values remain unchanged. */
export function formatAdminDuration(seconds: number, locale: AdminLocale, useDays = false): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  const value = Math.floor(seconds);
  const unit = (amount: number, name: string) =>
    new Intl.NumberFormat(adminLocaleTag(locale), {
      style: "unit",
      unit: name,
      unitDisplay: "short",
      maximumFractionDigits: 0,
    }).format(amount);
  if (value < 60) return unit(value, "second");
  const minutes = Math.floor(value / 60);
  if (minutes < 60) return unit(minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (useDays && hours >= 24) return [unit(Math.floor(hours / 24), "day"), unit(hours % 24, "hour")].join(" ");
  return [unit(hours, "hour"), minutes % 60 ? unit(minutes % 60, "minute") : ""].filter(Boolean).join(" ");
}

export function formatAdminRelative(date: Date, locale: AdminLocale): string {
  return formatDistanceToNow(date, { addSuffix: false, locale: getAdminLanguage(locale).dateLocale });
}

export function formatAdminDate(date: Date, locale: AdminLocale, timeZone?: string): string {
  return new Intl.DateTimeFormat(adminLocaleTag(locale), {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);
}

// Only peel off the notes Kener appends to a check. Other separators belong to the monitor's own diagnostic.
export function formatMonitorLog(message: string, t: AdminTranslator): string {
  if (message.length > maxDiagnosticLength) return message;
  const confirmation = /(?:^| \| )(Down|Degraded) confirmed after (\d+) consecutive checks$/.exec(message);
  const parts: string[] = [];
  if (confirmation) {
    parts.push(
      t("{severity} confirmed after {count} consecutive checks", {
        severity: t(confirmation[1]),
        count: confirmation[2],
      }),
    );
    message = message.slice(0, confirmation.index);
  }
  const held = "Status held during grace period";
  if (message.endsWith(" | " + held)) {
    parts.unshift(t(held));
    message = message.slice(0, -(held.length + 3));
  }
  if (message) parts.unshift(t(message));
  return parts.join(" | ");
}

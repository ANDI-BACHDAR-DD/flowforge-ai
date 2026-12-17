import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

const dateFormat = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" });
const dateTimeFormat = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });
export const formatDate = (d: Date | string) => dateFormat.format(new Date(d));
export const formatDateTime = (d: Date | string) => `${dateTimeFormat.format(new Date(d))} WIB`;

const secondsFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });
export const formatMs = (ms: number) => (ms < 1000 ? `${Math.round(ms)} md` : `${secondsFormat.format(ms / 1000)} dtk`);

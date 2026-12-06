export function money(value, currency = "USD") {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(Number(value || 0));
}

const businessTimeZone = import.meta.env.VITE_BUSINESS_TIMEZONE || "Asia/Phnom_Penh";

export function formatDate(value) {
  return value ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: businessTimeZone }).format(new Date(value)) : "-";
}

export function formatDateTime(value) {
  return value ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: businessTimeZone }).format(new Date(value)) : "-";
}

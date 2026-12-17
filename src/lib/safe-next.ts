export const APP_HOME = "/workflows";

/** Only allows paths inside the app, so ?next= cannot send someone to another site after login. */
export function safeNext(value: unknown): string {
  return typeof value === "string" && /^\/(workflows|runs|secrets|settings)(\/[\w/-]*)?$/.test(value) ? value : APP_HOME;
}

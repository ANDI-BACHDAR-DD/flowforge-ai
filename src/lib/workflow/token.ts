import { randomBytes } from "node:crypto";

/** 192 random bits: the address is the only thing that protects a webhook, so it must not be guessable. */
export const newWebhookToken = () => `wh_${randomBytes(24).toString("base64url")}`;

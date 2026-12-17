import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { StepError } from "./errors";

// Server-side request forgery: someone who controls an address could make this server call machines that only
// it can reach, such as the cloud's metadata service on 169.254.169.254. Three things prevent that:
//   1. the address is checked after DNS, on the very connection that is opened, so a name that resolves to a
//      private address, or that changes between check and use, is refused;
//   2. redirects are followed by hand and every hop is checked again;
//   3. only http and https on ordinary web ports are allowed.

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, prefix, "ipv4");
// Only 2000::/3 is public IPv6 today. Inside it, these ranges wrap an IPv4 address or are reserved.
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
for (const [net, prefix] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) blocked.addSubnet(net, prefix, "ipv6");

export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) return !blocked.check(address, "ipv4");
  return isIP(address) === 6 && publicV6.check(address, "ipv6") && !blocked.check(address, "ipv6");
}

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 256 * 1024;
const MAX_REDIRECTS = 3;
/** Headers that describe the connection itself. Letting a person set them invites request smuggling. */
const RESERVED = new Set(["host", "connection", "content-length", "transfer-encoding", "upgrade", "te", "trailer", "keep-alive", "expect", "proxy-authorization", "proxy-connection"]);

/** Marks every request a workflow makes. The webhook endpoint refuses it, so workflows cannot trigger each other in a circle. */
export const ORIGIN_HEADER = "x-flowforge-run";
const BASE_HEADERS = { "user-agent": "FlowForge/1.0", accept: "*/*", "accept-encoding": "identity" };
const MARK = { [ORIGIN_HEADER]: "1" };

export type SafeRequest = { method: string; url: string; headers: Record<string, string>; body?: string };
export type SafeResponse = { status: number; contentType: string; body: string; retryAfterMs?: number };

function checkUrl(text: string, allow: (address: string) => boolean): URL {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new StepError("Alamat tujuan tidak valid setelah datanya diisi.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new StepError("Alamat tujuan harus memakai http atau https.");
  if (url.username || url.password) throw new StepError("Jangan menaruh nama pengguna atau kata sandi di alamat. Pakai header Authorization.");
  const port = Number(url.port || (url.protocol === "https:" ? 443 : 80));
  if (port !== 80 && port !== 443 && port < 1024) throw new StepError(`Port ${port} tidak diizinkan.`);
  // An address written as a number never goes through DNS, so it is checked here. URL has already turned
  // disguises such as http://2130706433 or http://0x7f.1 into 127.0.0.1.
  const literal = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(literal) && !allow(literal)) throw new StepError("Alamat jaringan internal tidak boleh dipanggil.");
  return url;
}

const guardedLookup = (allow: (address: string) => boolean): LookupFunction => (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
    if (error) return callback(error, "", 0);
    if (!addresses.length || !addresses.every((a) => allow(a.address))) return callback(new StepError("Alamat jaringan internal tidak boleh dipanggil."), "", 0);
    if (options.all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, addresses);
    callback(null, addresses[0]!.address, addresses[0]!.family);
  });
};

function send(url: URL, { method, headers, body }: SafeRequest, allow: (address: string) => boolean, signal: AbortSignal): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? https : http).request(url, {
      method, signal, agent: false, lookup: guardedLookup(allow),
      headers: { ...headers, ...(body !== undefined && { "content-length": String(Buffer.byteLength(body)) }) },
    }, resolve);
    request.on("error", reject);
    request.end(body);
  });
}

async function readText(response: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of response as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BYTES) {
      response.destroy();
      throw new StepError("Balasannya lebih besar dari 256 KB.");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** One HTTP request to the public internet. `allow` exists for tests, which run against a server on this machine. */
export async function safeFetch(request: SafeRequest, allow = isPublicAddress): Promise<SafeResponse> {
  let url = checkUrl(request.url, allow);
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let current: SafeRequest = {
    ...request,
    headers: {
      ...BASE_HEADERS,
      ...Object.fromEntries(Object.entries(request.headers).map(([k, v]): [string, string] => [k.toLowerCase(), v]).filter(([k]) => !RESERVED.has(k))),
      ...MARK,
    },
  };
  try {
    for (let hop = 0; ; hop++) {
      const response = await send(url, current, allow, signal);
      const status = response.statusCode ?? 0;
      const location = response.headers.location;
      if (![301, 302, 303, 307, 308].includes(status) || !location) {
        const retryAfter = Number(response.headers["retry-after"]);
        return { status, contentType: response.headers["content-type"] ?? "", body: await readText(response), ...(retryAfter > 0 && { retryAfterMs: Math.min(retryAfter, 5) * 1000 }) };
      }
      response.destroy();
      if (hop === MAX_REDIRECTS) throw new StepError(`Alamatnya dialihkan lebih dari ${MAX_REDIRECTS} kali.`);
      const next = checkUrl(new URL(location, url).href, allow);
      // A secret meant for one server must not travel to another one.
      const headers = next.origin === url.origin ? current.headers : { ...BASE_HEADERS, ...MARK };
      // Like a browser: 307 and 308 repeat the request, the others turn it into a plain GET.
      const { body, ...bodyless } = current;
      current = status === 307 || status === 308 ? { ...bodyless, headers, ...(body !== undefined && { body }) } : { ...bodyless, headers, method: "GET" };
      url = next;
    }
  } catch (error) {
    if (error instanceof StepError) throw error;
    if (signal.aborted) throw new StepError(`Tidak ada balasan dari ${url.hostname} dalam ${TIMEOUT_MS / 1000} detik.`, true);
    const code = (error as { code?: string }).code ?? "";
    if (code === "ENOTFOUND") throw new StepError(`Alamat ${url.hostname} tidak ditemukan.`);
    if (code === "ERR_INVALID_CHAR" || code === "ERR_INVALID_HTTP_TOKEN") throw new StepError("Salah satu header berisi karakter yang tidak diizinkan.");
    if (code.startsWith("ERR_TLS") || code.includes("CERT") || code === "DEPTH_ZERO_SELF_SIGNED_CERT") throw new StepError(`Sertifikat keamanan ${url.hostname} tidak valid.`);
    throw new StepError(`Koneksi ke ${url.hostname} gagal.`, true);
  }
}

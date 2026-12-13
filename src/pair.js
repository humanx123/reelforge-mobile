// Pair with ReelForge on the PC ("📱 Conectar celular"): it opens a relay on the Wi-Fi (port 31416) that
// forwards to the PC's FreeLLMAPI. The phone finds it (QR, Wi-Fi scan or typed address), sends the 6-digit
// code shown on the PC and receives the address and FreeLLMAPI's key.
import { CapacitorHttp, Capacitor } from '@capacitor/core';
import { lan } from './net.js';
export const RELAY_PORT = 31416;

// reelforge://pair?h=192.168.1.50:31416,10.0.0.4:31416&c=123456
export function parsePairQr(text) {
  const m = String(text || '').trim().match(/^reelforge:\/\/pair\?(.+)$/i);
  if (!m) return null;
  const q = new URLSearchParams(m[1]);
  const hosts = String(q.get('h') || '').split(',').map((x) => x.trim()).filter((x) => /^[\w.-]+(:\d+)?$/.test(x));
  const code = String(q.get('c') || '').replace(/\D/g, '');
  return hosts.length && code.length === 6 ? { hosts, code } : null;
}

// reelforge://conectar?h=127.0.0.1:3001&k=freellmapi-…  (sent by the phone's own server: only this same device is accepted)
export function parseConnect(text) {
  const m = String(text || '').trim().match(/^reelforge:\/\/conectar\/?\?(.+)$/i);
  if (!m) return null;
  const q = new URLSearchParams(m[1]);
  const host = q.get('h') || '', key = q.get('k') || '';
  return /^(127\.0\.0\.1|localhost):\d{2,5}$/.test(host) && /^[\w-]{16,200}$/.test(key) ? { host, key } : null;
}

export function hostOf(input) {
  let s = String(input || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  if (!s) return '';
  if (!/:\d+$/.test(s)) s += `:${RELAY_PORT}`;
  return s;
}

async function quick(url, { method = 'GET', body, ms = 1200 } = {}) {
  if (Capacitor.isNativePlatform()) {
    const r = await CapacitorHttp.request({ url, method, headers: { 'Content-Type': 'application/json' }, data: body, connectTimeout: ms, readTimeout: Math.max(ms, 8000) });
    return { status: r.status, data: typeof r.data === 'string' ? JSON.parse(r.data || '{}') : r.data };
  }
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { method, signal: c.signal, ...lan(url), headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  } finally { clearTimeout(t); }
}

export async function hello(host, ms = 1200) {
  try { const r = await quick(`http://${host}/reelforge`, { ms }); return r.status === 200 && r.data?.app === 'ReelForge' ? { host, ...r.data } : null; } catch { return null; }
}

// Tries each address the PC announced and pairs with the first that answers.
export async function pair(hosts, code) {
  let lastErr = 'No se encontró la PC en la red. ¿Están el celular y la PC en la misma Wi-Fi?';
  for (const host of hosts) {
    try {
      const r = await quick(`http://${host}/reelforge/pair`, { method: 'POST', body: { code }, ms: 4000 });
      if (r.status === 200 && r.data?.apiKey) return { baseUrl: r.data.baseUrl, apiKey: r.data.apiKey, pc: r.data.pc };
      lastErr = r.data?.error || `La PC respondió ${r.status}.`;
    } catch { /* next address */ }
  }
  throw new Error(lastErr);
}

// Looks for ReelForge relays on the usual home networks. Stops at the first one found.
const SUBNETS = ['192.168.1', '192.168.0', '192.168.100', '192.168.2', '192.168.3', '192.168.8', '192.168.10', '192.168.88', '10.0.0', '10.0.1', '172.16.0'];
export async function scanWifi({ onProgress = () => {}, signal } = {}) {
  const targets = SUBNETS.flatMap((n) => Array.from({ length: 254 }, (_, i) => `${n}.${i + 1}:${RELAY_PORT}`));
  let next = 0, done = 0, found = null;
  const worker = async () => {
    while (!found && next < targets.length && !signal?.aborted) {
      const host = targets[next++];
      const r = await hello(host, 700);
      done++;
      if (done % 32 === 0) onProgress(done / targets.length, host);
      if (r && !found) found = r;
    }
  };
  await Promise.all(Array.from({ length: 48 }, worker));
  return found;
}

// Talking to the PC from the web page. The page is https and the PC answers by http: Chrome and Edge (142 or newer)
// allow it for addresses of the local network when the person accepts their permission; Safari and Firefox do not.
export function space(host) {
  const h = String(host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h === '::1' || /^127\./.test(h)) return 'loopback';
  if (/^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h) || h.endsWith('.local')) return 'local';
  return '';
}

const httpsPage = () => globalThis.location?.protocol === 'https:' && !globalThis.Capacitor?.isNativePlatform?.();

// Extra fetch options for an address of the local network. Empty everywhere else.
export function lan(url) {
  if (!httpsPage()) return {};
  let u; try { u = new URL(url); } catch { return {}; }
  const s = u.protocol === 'http:' && space(u.hostname);
  return s ? { targetAddressSpace: s } : {};
}

// '' when this browser can reach that address; if not, what to do, in plain words.
export function blocked(url) {
  if (!httpsPage()) return '';
  let u; try { u = new URL(url); } catch { return ''; }
  if (u.protocol !== 'http:') return '';
  if (!space(u.hostname)) return 'Desde la página web, un servidor de internet tiene que usar https://. Publícalo con un túnel (ver la guía) o usa la app de Android.';
  const v = Number((navigator.userAgentData?.brands || []).find((b) => b.brand === 'Chromium')?.version || 0);
  return v >= 142 ? '' : 'Este navegador no deja que una página web hable con tu PC. Ábrela en Chrome o Edge actualizado (en la computadora o en Android), usa la app de Android, o «Mi servidor» en la nube.';
}

export async function lanDenied(url) {
  const s = lan(url).targetAddressSpace;
  if (!s) return false;
  for (const name of [s === 'loopback' ? 'loopback-network' : 'local-network', 'local-network-access']) {
    try { return (await navigator.permissions.query({ name })).state === 'denied'; } catch { /* unknown name in this version */ }
  }
  return false;
}

// What the person types → addresses to try. A bare IP means ReelForge on that PC (relay 31416) or FreeLLMAPI itself (31415).
// On this same device it can also be the Termux server (3001).
export function candidates(input) {
  const s = String(input || '').trim().replace(/\/+$/, '');
  if (!s) return [];
  const u = new URL(/^https?:\/\//i.test(s) ? s : `http://${s}`);
  const path = u.pathname === '/' ? '/v1' : /\/v1$/.test(u.pathname) ? u.pathname : `${u.pathname}/v1`;
  const at = (port) => `${u.protocol}//${u.hostname}${port ? `:${port}` : ''}${path}`;
  if (u.protocol === 'https:' || u.port) return [at(u.port)];
  if (space(u.hostname) === 'loopback') return [at(3001), at(31416), at(31415)];
  return space(u.hostname) ? [at(31416), at(31415)] : [at(31415), at(31416)];
}

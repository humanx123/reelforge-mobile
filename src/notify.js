// Publishing reminders as local notifications (Android). They are scheduled on the phone itself:
// no server is involved. In the web version reminders show when the app is opened.
import { LocalNotifications } from '@capacitor/local-notifications';
const native = () => !!window.Capacitor?.isNativePlatform?.();
const LN = () => LocalNotifications;
export const DAILY_ID = 900001;

// Stable positive 31-bit id for a project's reminder.
export const idFor = (pid) => { let h = 7; for (const c of String(pid)) h = (h * 31 + c.charCodeAt(0)) | 0; return (Math.abs(h) % 800000) + 1000; };

export async function ensurePermission() {
  if (!native() || !LN()) return false;
  let p = await LN().checkPermissions();
  if (p.display !== 'granted') p = await LN().requestPermissions();
  if (p.display !== 'granted') return false;
  try {
    const ex = await LN().checkExactNotificationSetting?.();
    if (ex && ex.exact_alarm !== 'granted') { /* inexact alarms still fire, a few minutes late at most */ }
  } catch {}
  await LN().createChannel?.({ id: 'publicar', name: 'Publicaciones', description: 'Avisos para publicar tus reels', importance: 5, vibration: true }).catch(() => {});
  return true;
}

export async function schedulePost(p, at) {
  if (!(await ensurePermission())) return false;
  await LN().cancel({ notifications: [{ id: idFor(p.id) }] }).catch(() => {});
  await LN().schedule({ notifications: [{
    id: idFor(p.id), channelId: 'publicar',
    title: '🎬 Hora de publicar',
    body: `${p.title || p.topic}${p.schedule?.nets?.length ? ` · ${p.schedule.nets.join(', ')}` : ''}`,
    schedule: { at: new Date(at), allowWhileIdle: true },
    extra: { route: `#/p/${p.id}/publicar` },
  }] });
  return true;
}

export async function cancelPost(p) {
  if (native() && LN()) await LN().cancel({ notifications: [{ id: idFor(p.id) }] }).catch(() => {});
}

// Optional daily nudge at a fixed time ("HH:MM").
export async function setDaily(time) {
  if (!native() || !LN()) return false;
  await LN().cancel({ notifications: [{ id: DAILY_ID }] }).catch(() => {});
  if (!time) return true;
  if (!(await ensurePermission())) return false;
  const [hour, minute] = time.split(':').map(Number);
  await LN().schedule({ notifications: [{
    id: DAILY_ID, channelId: 'publicar', title: '📣 ¿Publicamos hoy?', body: 'Tienes reels listos en Producción.',
    schedule: { on: { hour, minute }, repeats: true, allowWhileIdle: true }, extra: { route: '#/produccion' },
  }] });
  return true;
}

export function onTap(go) {
  if (!native() || !LN()) return;
  LN().addListener('localNotificationActionPerformed', (e) => { const r = e?.notification?.extra?.route; if (r) go(r); });
}

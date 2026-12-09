// Channel analysis with the app's skills. YouTube channels are read automatically (public RSS feed:
// latest 15 videos with views); for TikTok, Instagram and Facebook the user pastes titles and numbers.
import { askJson } from './llm.js';
import { enabledSkills } from './skills.js';
import { CLOUD_URL } from './cloud.js';

export const NETS = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram', facebook: 'Facebook' };

const decode = (s) => String(s).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

export function parseFeed(xml) {
  const entries = String(xml).split('<entry>').slice(1);
  return entries.map((e) => ({
    title: decode((e.match(/<title>([^<]*)<\/title>/) || [])[1] || ''),
    date: ((e.match(/<published>([^<]*)<\/published>/) || [])[1] || '').slice(0, 10),
    views: Number((e.match(/<media:statistics views="(\d+)"/) || [])[1] || 0),
    likes: Number((e.match(/<media:starRating count="(\d+)"/) || [])[1] || 0),
    url: (e.match(/<link rel="alternate" href="([^"]+)"/) || [])[1] || '',
  })).filter((v) => v.title);
}

export function channelName(xml) {
  return decode((String(xml).match(/<author>\s*<name>([^<]*)<\/name>/) || [])[1] || '');
}

async function text(url) {
  const r = await fetch(url, { headers: { 'Accept-Language': 'es' } });
  if (!r.ok) throw new Error(`YouTube respondió ${r.status}.`);
  return r.text();
}

// "@canal", a channel URL, or "UC…" → { name, channelId, videos }.
export async function fetchYoutube(input, cloud) {
  const raw = String(input || '').trim();
  try {
    let id = (raw.match(/(UC[\w-]{22})/) || [])[1];
    if (!id) {
      const handle = raw.replace(/^https?:\/\/(www\.|m\.)?youtube\.com\//i, '').replace(/^\/?/, '').split(/[/?#]/)[0];
      const html = await text(`https://www.youtube.com/${handle.startsWith('@') ? handle : `@${handle}`}`);
      // The canonical link names the channel itself; other ids on the page belong to related channels.
      id = (html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/) || html.match(/"externalId":"(UC[\w-]{22})"/) || html.match(/<meta itemprop="identifier" content="(UC[\w-]{22})"/) || html.match(/"channelId":"(UC[\w-]{22})"/) || [])[1];
      if (!id) throw new Error('No encontré ese canal de YouTube. Escribe su @usuario o pega el enlace del canal.');
    }
    const xml = await text(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`);
    return { name: channelName(xml), channelId: id, videos: parseFeed(xml) };
  } catch (e) {
    // The web version can't read YouTube directly (CORS); the personal cloud server reads it instead.
    if (cloud?.apiKey && !(e.message || '').startsWith('No encontré')) {
      const r = await fetch(`${CLOUD_URL}/api/youtube?c=${encodeURIComponent(raw)}`, { headers: { Authorization: `Bearer ${cloud.apiKey}` } });
      const j = await r.json().catch(() => ({}));
      if (r.ok) return { name: channelName(j.xml), channelId: j.channelId, videos: parseFeed(j.xml) };
      throw new Error(j.error || 'No se pudo leer el canal.');
    }
    throw e;
  }
}

// "Título | 12.3K" or "Título - 1200 vistas" per line → videos.
export function parseManual(block) {
  const num = (s) => { const m = String(s).replace(/,/g, '.').match(/([\d.]+)\s*([kKmM]?)/); if (!m) return 0; const n = Number(m[1]); return Math.round(m[2].toLowerCase() === 'k' ? n * 1e3 : m[2].toLowerCase() === 'm' ? n * 1e6 : n); };
  return String(block || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = l.match(/^(.*?)[\s|·\-–—:]+([\d.,]+\s*[kKmM]?)\s*(vistas|views|reproducciones|likes)?\s*$/);
    return m ? { title: m[1].trim(), views: num(m[2]) } : { title: l, views: 0 };
  });
}

export function analysisPrompt(ch, s) {
  const list = (ch.videos || []).slice(0, 30).map((v, i) => `${i + 1}. «${v.title}»${v.views ? ` — ${v.views.toLocaleString('es')} vistas` : ''}${v.date ? ` (${v.date})` : ''}`).join('\n');
  const skills = enabledSkills(s).map((k) => `[${k.name}]\n${k.rules}`).join('\n\n');
  return `Eres estratega de contenido de video corto (${NETS[ch.net] || ch.net}). Analiza este canal con las skills profesionales de abajo y da un diagnóstico accionable en ${s.lang === 'en' ? 'inglés' : 'español'}.

Canal: ${ch.name || ch.handle} (${NETS[ch.net] || ch.net})
Nicho declarado: ${s.niche}
${ch.notes ? `Notas del creador: ${ch.notes}\n` : ''}Videos recientes:
${list || '(sin videos: analiza a partir del nicho y las notas)'}

Skills profesionales:
${skills}

Reglas: basa cada conclusión en los títulos y números de arriba; no inventes métricas. Compara los videos con más vistas contra los de menos y explica el patrón (tema, gancho, formato, palabras).
Responde SOLO con JSON:
{"resumen":"2-3 frases","puntaje":0-100,"fortalezas":["…"],"debilidades":["…"],"patrones_ganadores":["…"],"ganchos_recomendados":["gancho listo para usar", "…"],"seo":["…"],"frecuencia":"…","mejor_horario":"…","ideas":[{"tema":"…","gancho":"…","por_que":"…"}]}
Da 3-5 elementos por lista y 5 ideas. Cada «tema» es un reel concreto y específico listo para producir (ej.: «Por qué tu corazón late 100.000 veces al día sin cansarse»), nunca una categoría como «Historia» o «Psicología».`;
}

export async function analyze(cfg, ch, opts = {}) {
  opts.log?.('Analizando el canal con las skills…');
  const r = await askJson(cfg, analysisPrompt(ch, cfg), opts);
  const arr = (x) => (Array.isArray(x) ? x.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))).filter(Boolean) : []);
  return {
    at: Date.now(),
    resumen: String(r.resumen || ''),
    puntaje: Math.max(0, Math.min(100, Number(r.puntaje) || 0)),
    fortalezas: arr(r.fortalezas), debilidades: arr(r.debilidades), patrones: arr(r.patrones_ganadores),
    ganchos: arr(r.ganchos_recomendados), seo: arr(r.seo),
    frecuencia: String(r.frecuencia || ''), horario: String(r.mejor_horario || ''),
    ideas: (Array.isArray(r.ideas) ? r.ideas : []).map((i) => ({ tema: String(i.tema || ''), gancho: String(i.gancho || ''), por_que: String(i.por_que || '') })).filter((i) => i.tema).slice(0, 8),
  };
}

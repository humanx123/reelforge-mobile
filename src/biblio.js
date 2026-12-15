// Bibliographic search for the Create screen. Every reference comes from a real index (OpenAlex, PubMed, Crossref):
// the AI only turns the question into search terms and writes a short answer citing the papers that were found.
import { askJson, complete, solo } from './llm.js';

const MAIL = ''; // no personal data in requests
const T = (ms, outer) => {
  const c = new AbortController(), t = setTimeout(() => c.abort(new Error('tiempo agotado')), ms);
  outer?.addEventListener('abort', () => c.abort(outer.reason), { once: true });
  return { signal: c.signal, done: () => clearTimeout(t) };
};
async function getJson(url, signal, ms = 15000) {
  const tm = T(ms, signal);
  try { const r = await fetch(url, { signal: tm.signal, headers: { Accept: 'application/json' } }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); } finally { tm.done(); }
}
const clean = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
export const normDoi = (d) => String(d || '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '').trim().toLowerCase();

/** A short citation: «Pérez et al., Nature (2024)». */
export function shortRef(r) {
  const a = r.authors?.length ? `${r.authors[0].split(/[ ,]+/).filter(Boolean).pop()}${r.authors.length > 1 ? ' et al.' : ''}` : '';
  return [a, r.journal].filter(Boolean).join(', ') + (r.year ? ` (${r.year})` : '');
}
/** The line the reel keeps in its notes: authors, year, title, journal, DOI. */
export function fullRef(r) {
  const au = r.authors?.length ? `${r.authors.slice(0, 3).join(', ')}${r.authors.length > 3 ? ' et al.' : ''}` : 'Autor desconocido';
  return `${au} (${r.year || 's. f.'}). ${r.title}. ${r.journal || ''}${r.doi ? `. https://doi.org/${r.doi}` : r.url ? `. ${r.url}` : ''}`.replace(/\.\s*\./g, '.');
}

function abstractOf(inv) {
  if (!inv) return '';
  const words = [];
  for (const [w, pos] of Object.entries(inv)) for (const i of pos) words[i] = w;
  return words.filter(Boolean).join(' ');
}
export async function openAlex(q, { signal, n = 8 } = {}) {
  const u = `https://api.openalex.org/works?search=${encodeURIComponent(q)}&per-page=${n}&filter=has_doi:true,type:article|review|preprint&sort=relevance_score:desc${MAIL ? `&mailto=${MAIL}` : ''}`;
  const j = await getJson(u, signal);
  return (j.results || []).map((w) => ({
    src: 'OpenAlex', title: clean(w.title || w.display_name), year: w.publication_year,
    journal: clean(w.primary_location?.source?.display_name || ''), doi: normDoi(w.doi),
    authors: (w.authorships || []).map((a) => a.author?.display_name).filter(Boolean),
    cites: w.cited_by_count || 0, abstract: abstractOf(w.abstract_inverted_index).slice(0, 1200), oa: !!w.open_access?.is_oa,
    url: w.doi || w.id,
  })).filter((r) => r.title);
}
export async function pubmed(q, { signal, n = 6 } = {}) {
  const base = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
  const ids = (await getJson(`${base}/esearch.fcgi?db=pubmed&retmode=json&sort=relevance&retmax=${n}&term=${encodeURIComponent(q)}`, signal))?.esearchresult?.idlist || [];
  if (!ids.length) return [];
  const sum = (await getJson(`${base}/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(',')}`, signal))?.result || {};
  return ids.map((id) => sum[id]).filter(Boolean).map((d) => ({
    src: 'PubMed', title: clean(d.title).replace(/\.$/, ''), year: Number(String(d.pubdate || '').slice(0, 4)) || undefined,
    journal: clean(d.fulljournalname || d.source), authors: (d.authors || []).map((a) => a.name),
    doi: normDoi((d.articleids || []).find((x) => x.idtype === 'doi')?.value), pmid: d.uid, cites: 0, abstract: '',
    url: `https://pubmed.ncbi.nlm.nih.gov/${d.uid}/`,
  }));
}
export async function crossref(q, { signal, n = 6 } = {}) {
  const j = await getJson(`https://api.crossref.org/works?query=${encodeURIComponent(q)}&rows=${n}&select=DOI,title,author,issued,container-title,is-referenced-by-count,abstract,type`, signal);
  return (j.message?.items || []).filter((w) => /journal-article|proceedings|posted-content|book-chapter/.test(w.type || '')).map((w) => ({
    src: 'Crossref', title: clean(w.title?.[0]), year: w.issued?.['date-parts']?.[0]?.[0],
    journal: clean(w['container-title']?.[0]), doi: normDoi(w.DOI),
    authors: (w.author || []).map((a) => [a.given, a.family].filter(Boolean).join(' ')).filter(Boolean),
    cites: w['is-referenced-by-count'] || 0, abstract: clean(w.abstract).slice(0, 1200), url: `https://doi.org/${w.DOI}`,
  })).filter((r) => r.title);
}
/** Merges the three indexes, one entry per DOI (or title), most relevant and most cited first. */
export function merge(lists) {
  const by = new Map();
  lists.flat().forEach((r, i) => {
    const k = r.doi || r.title.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 80);
    const was = by.get(k);
    if (!was) by.set(k, { ...r, rank: i });
    else by.set(k, { ...was, abstract: was.abstract || r.abstract, pmid: was.pmid || r.pmid, cites: Math.max(was.cites, r.cites), src: was.src.includes(r.src) ? was.src : `${was.src} · ${r.src}` });
  });
  return [...by.values()].sort((a, b) => (a.rank - b.rank) - Math.log10(1 + b.cites) * 2 + Math.log10(1 + a.cites) * 2);
}

/** Search terms in English (the indexes are mostly English), from a question in any language. */
export async function terms(cfg, question, { log, signal } = {}) {
  if (!cfg?.baseUrl) return [question];
  try {
    const j = await askJson(solo(cfg), `Convierte esta petición de búsqueda bibliográfica en 1 a 3 consultas cortas en inglés para OpenAlex/PubMed (palabras clave científicas, sin comillas ni operadores). Responde solo JSON: {"q":["..."]}\n\nPetición: ${question}`, { log, signal, temperature: 0.2 });
    const q = (j.q || []).map((x) => String(x).trim()).filter(Boolean).slice(0, 3);
    return q.length ? q : [question];
  } catch (e) { if (signal?.aborted) throw e; return [question]; }
}
export async function search(cfg, question, { log = () => {}, signal, n = 10 } = {}) {
  log('Preparando la búsqueda…');
  const qs = await terms(cfg, question, { log, signal });
  log(`Buscando en OpenAlex, PubMed y Crossref: ${qs.join(' · ')}`);
  const jobs = qs.flatMap((q) => [openAlex(q, { signal }), pubmed(q, { signal }), crossref(q, { signal, n: 4 })]);
  const got = await Promise.allSettled(jobs);
  if (signal?.aborted) throw signal.reason || new Error('cancelado');
  const ok = got.filter((g) => g.status === 'fulfilled').map((g) => g.value);
  if (!ok.length) throw new Error('No pude consultar las bases de artículos. Revisa tu internet.');
  return { queries: qs, refs: merge(ok).slice(0, n) };
}
/** A short answer in Spanish that only cites the numbered papers it was given. */
export async function answer(cfg, question, refs, history = [], { log, signal } = {}) {
  if (!cfg?.baseUrl || !refs.length) return '';
  const list = refs.map((r, i) => `[${i + 1}] ${fullRef(r)}${r.abstract ? `\nResumen: ${r.abstract.slice(0, 700)}` : ''}`).join('\n\n');
  const past = history.slice(-4).map((m) => `${m.who === 'yo' ? 'Usuario' : 'Asistente'}: ${m.text}`).join('\n');
  return (await complete(cfg, `Eres un asistente de divulgación científica. Responde en español, en 4 a 7 frases, a la pregunta usando SOLO los artículos numerados de abajo. Cita con [n] cada afirmación. Si los artículos no responden la pregunta, dilo claramente. No inventes estudios, cifras, autores ni DOIs. Termina con una línea "Ideas para el reel:" con 2 datos concretos citados.\n\n${past ? `Conversación previa:\n${past}\n\n` : ''}Pregunta: ${question}\n\nArtículos encontrados:\n${list}`, { log, signal, temperature: 0.3 })).trim();
}

// Claude and ChatGPT without a server in between: the person's own API key goes from this device straight to
// Anthropic or OpenAI. The engine is recognised by the host of `baseUrl`, like every other engine.
export const DIRECT = {
  claude: {
    label: 'Claude', company: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1',
    keyUrl: 'https://platform.claude.com/settings/keys', billUrl: 'https://platform.claude.com/settings/billing', placeholder: 'sk-ant-…',
    models: [['claude-opus-5-5', 'Opus 5.5 · recomendado'], ['claude-sonnet-5-5', 'Sonnet 5.5 · más rápido'], ['claude-haiku-5-5', 'Haiku 5.5 · el más económico'], ['claude-fable-5-2', 'Fable 5.2 · el más potente y caro']],
  },
  chatgpt: {
    label: 'ChatGPT', company: 'OpenAI', baseUrl: 'https://api.openai.com/v1',
    keyUrl: 'https://platform.openai.com/api-keys', billUrl: 'https://platform.openai.com/settings/organization/billing/overview', placeholder: 'sk-…',
    models: [], // read from the account
  },
};

export function directOf(baseUrl) {
  let host; try { host = new URL(baseUrl).hostname; } catch { return ''; }
  return Object.keys(DIRECT).find((id) => new URL(DIRECT[id].baseUrl).hostname === host) || '';
}

// '' when the key looks right for that service; if not, what is wrong, in plain words.
export function keyProblem(id, key) {
  const k = String(key || '').trim();
  if (k.length < 20 || /\s/.test(k)) return 'Pega la clave completa.';
  if (/^sk-ant-(oat|ort|sid)/.test(k)) return 'Ese es un acceso de tu suscripción de Claude, no una clave API. Crea una clave en «Obtener clave».';
  if (id === 'claude' && !k.startsWith('sk-ant-')) return 'Las claves de Claude empiezan con sk-ant-.';
  if (id === 'chatgpt' && (!k.startsWith('sk-') || k.startsWith('sk-ant-') || k.startsWith('sk-or-'))) return 'Esa no es una clave de OpenAI: empiezan con sk- (y no con sk-ant- ni sk-or-).';
  return '';
}

// OpenAI publishes dozens of ids: keep the general chat models, newest first, the full size before mini/nano, «pro» last.
export function rankGpt(ids) {
  const ver = (id) => Number(id.match(/^gpt-(\d+(?:\.\d+)?)/)?.[1] || 0);
  const size = (id) => (/-pro\b/.test(id) ? 3 : /nano/.test(id) ? 2 : /mini/.test(id) ? 1 : 0);
  return [...new Set(ids)].filter((id) => /^gpt-\d/.test(id) && !/audio|realtime|image|tts|transcribe|search|codex|chat-latest|instruct|-\d{4}(-\d{2}-\d{2})?$/.test(id))
    .sort((a, b) => ver(b) - ver(a) || size(a) - size(b) || a.length - b.length);
}

const fatal = (msg) => Object.assign(new Error(msg), { fatal: true });
const ERR = {
  key: (d) => `La clave de ${d.label} no es válida. Revísala en Ajustes › Claude o ChatGPT.`,
  money: (d) => `Tu cuenta de ${d.company} no tiene saldo para la API. Agrégalo en ${new URL(d.billUrl).host} › Billing.`,
};

// ── Claude, with Anthropic's SDK (loaded only when it is used) ──
let sdk;
async function claude(cfg, timeoutMs) {
  sdk ??= (await import('@anthropic-ai/sdk')).default;
  return new sdk({
    apiKey: cfg.apiKey, maxRetries: 2, timeout: timeoutMs,
    dangerouslyAllowBrowser: true, // the key is the person's own and lives only on this device
    // In the app the native HTTP layer returns the answer in one piece; the WebView's own fetch streams it.
    fetch: (...a) => (globalThis.CapacitorWebFetch || globalThis.fetch)(...a),
  });
}
function claudeError(e) {
  const d = DIRECT.claude;
  if (e instanceof sdk.AuthenticationError || e instanceof sdk.PermissionDeniedError) return fatal(ERR.key(d));
  if (e instanceof sdk.BadRequestError) return fatal(/credit balance/i.test(e.message) ? ERR.money(d) : `Claude no aceptó la petición: ${e.message}`);
  if (e instanceof sdk.NotFoundError) return fatal('Ese modelo de Claude no está disponible en tu cuenta. Elige otro en Ajustes.');
  if (e instanceof sdk.RateLimitError) return new Error('Claude: límite de uso alcanzado');
  return e;
}

const EFFORT = { rapida: 'low', alta: 'medium', maxima: 'high' };
async function askClaude(cfg, model, prompt, signal, timeoutMs) {
  const client = await claude(cfg, timeoutMs);
  let m;
  try {
    m = await client.beta.messages.stream({
      model, max_tokens: 64000, output_config: { effort: EFFORT[cfg.power] || 'medium' },
      // If the model declines a harmless topic (health, biology…), Anthropic retries it with another Claude in the same call.
      ...(model.includes('haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
      messages: [{ role: 'user', content: prompt }],
    }, { signal }).finalMessage();
  } catch (e) { throw claudeError(e); }
  if (m.stop_reason === 'refusal') throw fatal('Claude prefirió no responder a este tema. Cambia el enfoque o usa otro motor.');
  if (m.stop_reason === 'max_tokens') throw fatal('La respuesta de Claude salió demasiado larga y se cortó. Acorta la fuente.');
  return m.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}

// ── ChatGPT ──
const bearer = (key) => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${key}` });
async function openaiJson(r) {
  const j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  const d = DIRECT.chatgpt, msg = j.error?.message || `respondió ${r.status}`;
  if (r.status === 401) throw fatal(ERR.key(d));
  if (/insufficient_quota|billing/.test(`${j.error?.code} ${j.error?.type}`)) throw fatal(ERR.money(d));
  if (r.status === 429 || r.status >= 500) throw new Error(`ChatGPT: ${r.status}`);
  throw fatal(`OpenAI no aceptó la petición: ${msg}`);
}
async function askGpt(cfg, model, prompt, signal) {
  const r = await fetch(`${DIRECT.chatgpt.baseUrl}/chat/completions`, {
    method: 'POST', headers: bearer(cfg.apiKey), signal, body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }] }),
  });
  const c = (await openaiJson(r)).choices?.[0];
  if (c?.message?.refusal) throw fatal('ChatGPT prefirió no responder a este tema. Cambia el enfoque o usa otro motor.');
  return c?.message?.content || '';
}

export const askDirect = (cfg, model, prompt, { signal, timeoutMs }) =>
  (directOf(cfg.baseUrl) === 'claude' ? askClaude(cfg, model, prompt, signal, timeoutMs) : askGpt(cfg, model, prompt, signal));

// Checks the key (free: it only lists the models) and returns the models to offer as [id, label].
export async function connectDirect(id, key) {
  const bad = keyProblem(id, key);
  if (bad) throw new Error(bad);
  if (id === 'claude') {
    const client = await claude({ apiKey: key }, 20000);
    const have = new Set();
    try { for await (const m of client.models.list({ limit: 100 })) have.add(m.id); } catch (e) { throw claudeError(e); }
    const list = DIRECT.claude.models.filter(([m]) => have.has(m));
    return list.length ? list : DIRECT.claude.models;
  }
  const r = await fetch(`${DIRECT.chatgpt.baseUrl}/models`, { headers: bearer(key), signal: AbortSignal.timeout(20000) });
  const list = rankGpt(((await openaiJson(r)).data || []).map((m) => m.id)).slice(0, 12);
  if (!list.length) throw new Error('Tu clave de OpenAI no tiene modelos de texto disponibles. Revisa sus permisos.');
  return list.map((m, i) => [m, i ? m : `${m} · recomendado`]);
}

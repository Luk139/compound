/**
 * macroAI.js
 * ------------------------------------------------------------------
 * Optional AI macro estimates for food notes: send the note's text to
 * Gemini, OpenAI (GPT) or a local Ollama and get back rough kcal /
 * protein / carbs / fat. Off until set up in Settings.
 *
 * The API key is stored ONLY on this device (localStorage), never in
 * the synced backup, so it doesn't end up in Firestore or in exported
 * backup files. Each device/browser is set up separately.
 *
 * No imports, so the exact same file runs on the phone (www/js/data)
 * and the website (website/js). GENERATED COPY in both places - edit
 * both together.
 * ------------------------------------------------------------------
 */

const KEY = 'compound_ai_settings';

export const PROVIDERS = {
  gemini: { label: 'Gemini (Google)', needsKey: true, defaultModel: 'gemini-3.8-flash', keyHelp: 'Free key at aistudio.google.com → Get API key' },
  openai: { label: 'GPT (OpenAI)', needsKey: true, defaultModel: 'gpt-5-mini', keyHelp: 'Key at platform.openai.com → API keys (paid, a few cents per hundred estimates)' },
  ollama: { label: 'Ollama (runs on your own PC)', needsKey: false, defaultModel: 'llama3.2', keyHelp: 'No key. Ollama must be running, started with OLLAMA_ORIGINS=* so the app may talk to it.' },
};

export function getAISettings() {
  try { return Object.assign({ provider: '', apiKey: '', model: '', ollamaUrl: 'http://localhost:11434' }, JSON.parse(localStorage.getItem(KEY) || '{}')); }
  catch (e) { return { provider: '', apiKey: '', model: '', ollamaUrl: 'http://localhost:11434' }; }
}
export function saveAISettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* private mode */ }
}
/** True when a provider is picked and (for Gemini/GPT) a key is filled in. */
export function aiReady(s = getAISettings()) {
  const p = PROVIDERS[s.provider];
  return !!p && (!p.needsKey || !!(s.apiKey || '').trim());
}
/**
 * How someone tracks food, chosen in Settings (per device):
 *   'text'   - just write what you ate, no macro fields at all
 *   'manual' - write it and type kcal/macros yourself
 *   'ai'     - write it, the Estimate button fills kcal/macros (editable)
 * Default: 'ai' if an AI provider is already set up, otherwise 'manual'.
 */
export const FOOD_MODES = { text: 'Just what I ate', manual: 'Enter macros myself', ai: 'Estimate macros with AI' };
export function getFoodMode(s = getAISettings()) { return FOOD_MODES[s.foodMode] ? s.foodMode : (aiReady(s) ? 'ai' : 'manual'); }

export function aiLabel(s = getAISettings()) { return PROVIDERS[s.provider] ? PROVIDERS[s.provider].label.split(' (')[0] : 'AI'; }

const PROMPT = `You estimate nutrition for a food diary. The user describes what they ate, in any language, possibly a whole day with several meals, brand names or vague amounts.
Estimate the TOTAL for everything described. Assume typical portion sizes when amounts are missing. Be realistic, not optimistic.
Answer with JSON only, no other text, exactly this shape:
{"calories": number, "protein": number, "carbs": number, "fat": number, "note": "one short sentence on the main assumptions, in the user's language"}
calories in kcal, the rest in grams, all whole numbers.`;

function withTimeout(ms) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  return { signal: c.signal, done: () => clearTimeout(t) };
}

async function postJSON(url, body, headers, timeoutMs = 45000) {
  const to = withTimeout(timeoutMs);
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: to.signal });
  } catch (e) {
    to.done();
    if (e.name === 'AbortError') throw new Error('No answer within 90 seconds. Try again, or try another model (e.g. one ending in -lite).');
    throw new Error('Could not reach the AI service. Check your internet' + (url.includes('11434') || url.startsWith('http://') ? ', that Ollama is running and that OLLAMA_ORIGINS is set.' : '.'));
  }
  to.done();
  const text = await res.text();
  let data = null; try { data = JSON.parse(text); } catch (e) { /* not JSON */ }
  if (!res.ok) {
    const msg = (data && (data.error && (data.error.message || data.error))) || text.slice(0, 200);
    if (res.status === 401 || res.status === 403) throw new Error('The API key was rejected. Check it in Settings.');
    if (res.status === 404) throw new Error(`Model not found. Check the model name in Settings. (${typeof msg === 'string' ? msg : ''})`);
    if (res.status === 429) throw new Error('Rate limit or quota reached. Wait a bit, or check your plan.');
    throw new Error(`AI error ${res.status}: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
  }
  return data;
}

/** Pulls the first {...} block out of a reply and turns it into clean numbers. */
function parseMacros(raw) {
  if (!raw) throw new Error('Empty answer from the AI.');
  const m = String(raw).match(/\{[\s\S]*\}/);
  if (!m) throw new Error('The AI answered, but not with numbers. Try again or describe the food a bit more.');
  let o; try { o = JSON.parse(m[0]); } catch (e) { throw new Error('Could not read the AI answer. Try again.'); }
  const n = v => { const x = Math.round(Number(String(v ?? '').replace(',', '.').replace(/[^\d.]/g, ''))); return Number.isFinite(x) ? x : null; };
  const out = { calories: n(o.calories ?? o.kcal), protein: n(o.protein), carbs: n(o.carbs ?? o.carbohydrates), fat: n(o.fat), note: typeof o.note === 'string' ? o.note.slice(0, 200) : '' };
  if (out.calories == null) throw new Error('The AI could not estimate this. Describe the food a bit more.');
  return out;
}

async function ask(s, system, user, json = true) {
  const model = (s.model || PROVIDERS[s.provider].defaultModel).trim();
  if (s.provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const body = (thinking) => ({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      // newer Gemini models "think" before answering by default, which can take a minute;
      // a calorie guess doesn't need that, so ask for the lowest thinking level
      generationConfig: { ...(json ? { responseMimeType: 'application/json' } : {}), ...(thinking ? { thinkingConfig: thinking } : {}) },
    });
    const headers = { 'x-goog-api-key': s.apiKey.trim() };
    let d;
    try { d = await postJSON(url, body({ thinkingLevel: 'low' }), headers, 90000); }
    catch (e) {
      // a model that doesn't know thinkingLevel: try the older thinkingBudget, then nothing
      if (!/thinking/i.test(e.message)) throw e;
      try { d = await postJSON(url, body({ thinkingBudget: 0 }), headers, 90000); }
      catch (e2) { if (!/thinking/i.test(e2.message)) throw e2; d = await postJSON(url, body(null), headers, 90000); }
    }
    const parts = (((d.candidates || [])[0] || {}).content || {}).parts || [];
    return parts.map(p => p.text || '').join('');
  }
  if (s.provider === 'openai') {
    const d = await postJSON('https://api.openai.com/v1/chat/completions', {
      model,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    }, { Authorization: `Bearer ${s.apiKey.trim()}` }, 90000);
    return (((d.choices || [])[0] || {}).message || {}).content || '';
  }
  if (s.provider === 'ollama') {
    const base = (s.ollamaUrl || 'http://localhost:11434').replace(/\/+$/, '');
    const d = await postJSON(`${base}/api/chat`, {
      model, stream: false, ...(json ? { format: 'json' } : {}),
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }, {}, 120000);
    return (d.message || {}).content || '';
  }
  throw new Error('Pick an AI provider in Settings first.');
}

/** { calories, protein, carbs, fat, note } for a free-text food description. */
export async function estimateMacros(text, s = getAISettings()) {
  if (!aiReady(s)) throw new Error('Set up AI estimates in Settings first.');
  const t = (text || '').trim();
  if (!t) throw new Error('Write what you ate first.');
  try {
    return parseMacros(await ask(s, PROMPT, t.slice(0, 4000)));
  } catch (e) {
    // Providers retire models. Google's error names the replacement ("use models/gemini-x-flash"):
    // switch to it once, remember it, and carry on, so an old default never breaks estimates.
    const m = /use models\/([\w.-]+)/i.exec(e.message || '');
    if (!m || m[1] === s.model) throw e;
    const next = { ...s, model: m[1] };
    const r = parseMacros(await ask(next, PROMPT, t.slice(0, 4000)));
    if (s === getAISettings() || s.apiKey === getAISettings().apiKey) saveAISettings({ ...getAISettings(), model: m[1] });
    return r;
  }
}

/** Quick check used by the Settings "Test" button. */
export async function testAI(s = getAISettings()) {
  const r = await estimateMacros('2 eggs and a slice of toast with butter', s);
  return `Works. "2 eggs and toast" ≈ ${r.calories} kcal, ${r.protein} g protein.`;
}

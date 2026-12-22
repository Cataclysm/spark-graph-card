// Fake Home Assistant page for the tests (jsdom), a fixed clock and a tiny test runner.
process.env.TZ = 'UTC';
import {JSDOM} from 'jsdom';

// "now" for every test: Wednesday, 17 March 2027, 10:00 UTC; move it with at()
let now = Date.UTC(2027, 2, 17, 10, 0, 0);
Date.now = () => now;
export const NOW = now, at = t => { now = t; };

const w = new JSDOM('<!doctype html><html><body></body></html>', {url: 'http://ha.test/lovelace/home', pretendToBeVisual: true}).window;
Object.assign(globalThis, {window: w, document: w.document, HTMLElement: w.HTMLElement, customElements: w.customElements, CustomEvent: w.CustomEvent,
  localStorage: w.localStorage, getComputedStyle: w.getComputedStyle.bind(w), innerWidth: 1000, requestAnimationFrame: f => setTimeout(f, 0)});
Object.defineProperty(globalThis, 'navigator', {configurable: true, value: {language: 'en'}});
console.info = () => {};

export const iso = minutesAgo => new Date(now - minutesAgo * 6e4).toISOString();
// states: {id: [state, unit, device_class, friendly_name, attributes]}
export function hassOf(states, {lang = 'en', entities = {}, devices = {}, areas = {}, ws, zone = 'UTC', locale = {}} = {}) {
  const S = {}, calls = [];
  for (const [id, [state, unit, dc, name, more = {}]] of Object.entries(states))
    S[id] = {entity_id: id, state: String(state), last_changed: iso(5), attributes: {unit_of_measurement: unit, device_class: dc, friendly_name: name ?? id, ...more}};
  return {states: S, entities, devices, areas, calls, config: {time_zone: zone}, locale: {language: lang, number_format: 'language', ...locale},
    formatEntityState: (s, v) => { const x = v ?? s.state, n = parseFloat(x); return isNaN(n) ? x : `${n.toLocaleString(lang, {minimumFractionDigits: (String(x).split('.')[1] || '').length})} ${s.attributes.unit_of_measurement}`; },
    callWS: async m => { calls.push(m); if (!ws) throw new Error('no recorder'); return ws(m); }};
}
export function card(tag, config, hass) {
  const c = document.createElement(tag);
  c.setConfig(config); document.body.append(c); c.hass = hass;
  return c;
}
export const $ = (c, sel) => c.shadowRoot.querySelector(sel), $$ = (c, sel) => [...c.shadowRoot.querySelectorAll(sel)];
export const text = e => e?.textContent.replace(/\s+/g, ' ').trim();
export const sleep = (ms = 45) => new Promise(r => setTimeout(r, ms));      // longer than the 30 ms in which requests are collected
export const event = (name, detail) => w.dispatchEvent(new w.CustomEvent(name, {detail}));
export const throws = f => { try { f(); return null; } catch (e) { return e.message; } };
export const clicked = (c, el) => { let id = null; const f = e => { id = e.detail.entityId; }; c.addEventListener('hass-more-info', f);
  el.dispatchEvent(new w.MouseEvent('click', {bubbles: true, composed: true})); c.removeEventListener('hass-more-info', f); return id; };
export const hover = (el, x = 0) => el.dispatchEvent(new w.MouseEvent('mousemove', {bubbles: true, composed: true, clientX: x}));

let failed = 0, passed = 0;
export function ok(cond, name, detail) {
  if (cond) { passed++; console.log('PASS ' + name); return; }
  failed++; process.exitCode = 1;
  console.log('FAIL ' + name + (detail === undefined ? '' : '\n     ' + JSON.stringify(detail)));
}
export function done(file) { console.log(`${file}: ${passed} passed, ${failed} failed`); process.exit(); }
await import(new URL('../spark-graph-card.js', import.meta.url));
export const X = w.SparkGraphCard;

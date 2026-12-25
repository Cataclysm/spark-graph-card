// Opens a card's visual editor in jsdom, with every panel unfolded, and checks what holds for all of them.
// The same file in all cards of https://github.com/Cataclysm. ha-form and the other elements of Home Assistant are plain elements here.
import {existsSync, readFileSync} from 'node:fs';

const tick = () => new Promise(r => setTimeout(r, 0));
const all = (root, q) => [...root.querySelectorAll('*')].flatMap(e => [...(e.matches(q) ? [e] : []), ...(e.shadowRoot ? all(e.shadowRoot, q) : [])]);
const sorted = v => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => [k, sorted(v[k])])) : v);
export const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const fieldsOf = form => form.schema.flatMap(s => s.schema || [s]);

export async function open(tag, config, hass) {
  const el = await customElements.get(tag).getConfigElement(), out = [];
  el.addEventListener('config-changed', ev => { ev.stopPropagation(); out.push(ev.detail.config); });
  el.setConfig(config); el.hass = hass; document.body.append(el);
  await tick(); await tick();
  const e = {el, out, get config() { return out.at(-1) ?? config; }, forms: () => all(el.shadowRoot, 'ha-form'), panels: () => all(el.shadowRoot, 'ha-expansion-panel'),
    unfold() { for (let n = 0; n < 12; n++) { const L = e.panels().filter(p => !p._seen); if (!L.length) return; for (const p of L) { p._seen = true; p.dispatchEvent(new CustomEvent('expanded-will-change', {detail: {expanded: true}})); } } },
    // the form with this field; `n` picks one of several
    form: (name, n = 0) => e.forms().filter(f => fieldsOf(f).some(s => s.name === name))[n],
    set(name, value, n = 0) { const f = e.form(name, n); if (!f) throw new Error(`no field ${name}`); f.dispatchEvent(new CustomEvent('value-changed', {detail: {value: {...f.data, [name]: value}}})); e.unfold(); return e.config; },
    names: () => [...new Set([...e.forms().flatMap(fieldsOf).map(s => s.name.replace(/[?@*]$|(?<=limits)\d$/, '')), ...all(el.shadowRoot, '[data-option]').map(x => x.dataset.option)])],
    list: key => all(el.shadowRoot, `.list[data-option="${key}"]`),
    add(key, n = 0) { all(e.list(key)[n], 'ha-button').at(-1).dispatchEvent(new CustomEvent('click')); e.unfold(); },
    remove(key, i, n = 0) { [...e.list(key)[n].querySelector('.rows').children][i].querySelector('ha-icon-button').dispatchEvent(new CustomEvent('click')); e.unfold(); },
    close() { el.remove(); }};
  e.unfold();
  return e;
}

// the option names in the first column of the README's tables; `skip`: names that are no options
export const documented = (skip = [], head = /^\| (\w+ )?[Oo]ption /) => {
  const names = []; let on = false;
  for (const l of readFileSync(new URL(existsSync(new URL('../README.md', import.meta.url)) ? '../README.md' : '../../README.md', import.meta.url), 'utf8').split('\n')) { if (!l.startsWith('|')) on = false; else if (head.test(l)) on = true; else if (on) names.push(...(l.split('|')[1].match(/`[a-z_]+`/g) || []).map(x => x.slice(1, -1))); }
  return [...new Set(names)].filter(n => !skip.includes(n));
};

// cases: [{tag, config, options?: names the editor must offer}], each config with every option in use
export async function check(ok, cases, hass, more = []) {
  const offered = new Set(more);
  for (const {tag, config} of cases) {
    const what = `${tag} ${JSON.stringify(Object.keys(config))}`.slice(0, 90);
    for (const lang of ['en', 'de']) {
      const h = {...hass, language: lang, locale: {...hass.locale, language: lang}}, e = await open(tag, config, h);
      e.names().forEach(n => offered.add(n));
      const bare = e.forms().flatMap(fieldsOf).filter(s => !s.label || s.label === s.name);
      ok(e.out.length === 0 && e.forms().length > 0, `${what}: opening the editor changes nothing (${lang})`, e.out);
      ok(!bare.length, `${what}: every field has a label (${lang})`, bare.map(s => s.name));
      e.close();
    }
    // a value typed in and taken back leaves the configuration as it was
    const probe = await open(tag, config, hass), bad = [];
    const todo = probe.forms().flatMap((f, i) => fieldsOf(f).filter(s => ((s.selector.text && !s.selector.text.multiple) || s.selector.number) && !f.data[`${s.name}@`]).map(s => [i, s]));
    probe.close();
    for (const [i, s] of todo) {
      const e = await open(tag, config, hass), f = e.forms()[i], was = f.data[s.name], value = s.selector.number ? (was === 3 ? 4 : 3) : `${was ?? ''}x`;
      const put = v => { const g = e.forms()[i]; g?.dispatchEvent(new CustomEvent('value-changed', {detail: {value: {...g.data, [s.name]: v}}})); };
      put(value); const changed = !same(e.config, config); put(was);
      // a list the card fills by itself is written down with the first change
      const now = Object.fromEntries(Object.entries(e.config).filter(([k, v]) => k in config || !Array.isArray(v)));
      if (!changed || !same(now, config)) bad.push([s.name, value, changed, Object.keys(config).filter(k => !same(now[k], config[k])).map(k => [k, now[k]])]);
      e.close();
    }
    ok(!bad.length, `${what}: typing into any field and taking it back changes nothing else`, bad.slice(0, 3));
  }
  for (const tag of new Set(cases.map(c => c.tag))) { const e = await open(tag, cases.find(c => c.tag === tag).config, hass), {en, de} = e.el.constructor.texts; e.close();
    ok(same(Object.keys(en).sort(), Object.keys(de).sort()), `${tag}: the editor has the same texts in both languages`, [Object.keys(en).filter(k => !(k in de)), Object.keys(de).filter(k => !(k in en))]); }
  return offered;
}

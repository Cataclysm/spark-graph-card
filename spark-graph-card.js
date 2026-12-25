/*! Spark Graph Card 1.1.0 | MIT License | https://github.com/Cataclysm/spark-graph-card */
// A small history graph for Home Assistant dashboards. Its line has the colour of the measured value: green at a
// comfortable temperature, blue when it is cold, red when it is hot; likewise for humidity, light, air, power and voltage.
// One file, no build step, no dependencies.
(() => {
  const VERSION = '1.1.0', TAG = 'spark-graph-card';
  const REPO = 'https://github.com/Cataclysm/spark-graph-card';

  // ---- texts: English and German built in, every other language uses English ---------------------------------
  const TEXT = {
    en: {
      avg: 'avg {v}', peak: 'peak {v}',
      cfgEntity: 'set "entity", or "entities" with at least one entity', cfgId: '"{v}" is not an entity id',
      cfgNum: '"{k}" must be a number from {a} to {b}', cfgLimits: '"limits" must have "min" and/or "max" as numbers',
      cfgScale: '"scale" must be auto, false, one of {names}, or a list of at least two {value, color}', cfgColor: '"{v}" is not a colour',
      cfgAction: '"tap_action" must be an action, for example {action: more-info}',
    },
    de: {
      avg: 'Ø {v}', peak: 'Spitze {v}',
      cfgEntity: '„entity“ fehlt, oder „entities“ mit mindestens einer Entität', cfgId: '„{v}“ ist keine Entitäts-ID',
      cfgNum: '„{k}“ muss eine Zahl von {a} bis {b} sein', cfgLimits: '„limits“ braucht „min“ und/oder „max“ als Zahlen',
      cfgScale: '„scale“ muss auto, false, eins von {names} oder eine Liste mit mindestens zwei {value, color} sein', cfgColor: '„{v}“ ist keine Farbe',
      cfgAction: '„tap_action“ muss eine Aktion sein, zum Beispiel {action: more-info}',
    },
  };
  const baseLang = l => String(l || 'en').toLowerCase().split(/[-_]/)[0];
  const tr = (lang, key, vars = {}) => (TEXT[baseLang(lang)] || TEXT.en)[key].replace(/\{(\w+)\}/g, (all, k) => vars[k] ?? all);
  const langOf = h => h?.locale?.language || h?.language || 'en';
  // config errors and the editor appear without a hass: use the page's language
  const uiLang = () => { const h = document.querySelector('home-assistant')?.hass; return h ? langOf(h) : navigator.language || 'en'; };

  // ---- helpers -----------------------------------------------------------------------------------------------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const isId = v => typeof v === 'string' && /^[a-z0-9_]+\.[a-z0-9_]+$/.test(v);
  // colours go into style attributes: allow colour syntax only (#hex, names, rgb()/hsl()/var(), color-mix ...)
  const safeColor = c => (typeof c === 'string' && /^[#\w\s(),.%+-]+$/.test(c) ? c : null);
  const toNum = x => { const v = parseFloat(x); return isFinite(v) ? v : null; };
  const unitOf = s => s?.attributes?.unit_of_measurement || '';

  // a websocket request that always settles: on a dead connection a call may never be answered
  const callWS = (h, msg, ms = 45e3) => { let t;
    const late = new Promise((_, no) => { t = setTimeout(() => no(new Error('timeout')), ms); });
    return Promise.race([h.callWS(msg), late]).finally(() => clearTimeout(t)); };

  // the last history stays in the browser, so a reloaded page draws at once
  const LS = 'spark-graph-card:';
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(LS + k) || 'null'); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } },
  };

  // bring the DOM below `a` in line with `b`, touching only what differs, so nothing blinks
  function morph(a, b) {
    const A = [...a.childNodes], B = [...b.childNodes];
    B.forEach((n, i) => {
      const o = A[i];
      if (!o) { a.appendChild(n); return; }
      if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) { a.replaceChild(n, o); return; }
      if (o.nodeType !== 1) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; return; }
      for (const {name} of [...o.attributes]) if (!n.hasAttribute(name)) o.removeAttribute(name);
      for (const {name, value} of [...n.attributes]) if (o.getAttribute(name) !== value) o.setAttribute(name, value);
      morph(o, n);
    });
    for (const o of A.slice(B.length)) o.remove();
  }

  // ---- colour scales: [value, [r, g, b]], blended in between ---------------------------------------------------
  const BLUE = [100, 160, 255], SKY = [79, 195, 247], CYAN = [77, 208, 225], TEAL = [38, 198, 170], GREEN = [102, 187, 106], YELLOW = [255, 202, 40],
    ORANGE = [255, 152, 0], RED = [255, 82, 82], VIOLET = [149, 117, 255], GREY = [120, 144, 156];
  const SCALES = {
    // °C, centred on 21: green from 20 to 22, cooler -> teal, cyan, blue, warmer -> yellow, orange, red
    temperature: [[-10, VIOLET], [0, BLUE], [10, SKY], [17, CYAN], [19, TEAL], [20, GREEN], [22, GREEN], [23.5, YELLOW], [25, ORANGE], [27, RED]],
    // % relative humidity indoors: green from 40 to 60, dry -> yellow, orange, damp (risk of mould) -> blue, violet
    humidity: [[20, [255, 112, 67]], [30, YELLOW], [40, GREEN], [60, GREEN], [70, SKY], [80, [100, 120, 255]], [90, VIOLET]],
    // log10(lux + 1): indigo in the dark, orange as lamp light, yellow, nearly white in daylight
    illuminance: [[0, [92, 107, 192]], [1, ORANGE], [2, YELLOW], [3, [255, 235, 59]], [4, [255, 249, 196]]],
    // mains voltage for 230 V: green within 3 %, yellow at 5 %, red at 10 % (the limits of EN 50160). 120 V mains are scaled to it
    voltage: [[207, RED], [218, YELLOW], [223, GREEN], [237, GREEN], [242, YELLOW], [253, RED]],
    // log10(watts + 1): grey when idle, 10 W teal, 100 W green, 300 W yellow, 800 W orange, 1.6 kW red
    power: [[0, GREY], [1, CYAN], [2, GREEN], [2.5, YELLOW], [2.9, ORANGE], [3.2, RED]],
    // volatile organic compounds in ppb, levels of the German Environment Agency (UBA)
    voc: [[0, GREEN], [220, GREEN], [660, YELLOW], [1000, ORANGE], [2200, RED]],
    // CO2 in ppm
    co2: [[400, GREEN], [800, GREEN], [1000, YELLOW], [1400, ORANGE], [2000, RED]],
  };
  const css = c => (Array.isArray(c) ? `rgb(${c.join(',')})` : c);
  const ramp = stops => x => {
    let k = stops.findIndex(s => x < s[0]);
    if (k < 0) k = stops.length;
    const a = stops[Math.max(0, k - 1)], b = stops[Math.min(stops.length - 1, k)];
    if (a === b || b[0] === a[0]) return css(a[1]);
    const q = (x - a[0]) / (b[0] - a[0]);
    if (Array.isArray(a[1]) && Array.isArray(b[1])) return css(a[1].map((v, i) => Math.round(v + (b[1][i] - v) * q)));
    return `color-mix(in srgb, ${css(a[1])}, ${css(b[1])} ${(q * 100).toFixed(1)}%)`;      // names, var() ...: the browser blends them
  };
  // on a light background: daylight is gold instead of nearly white, and bright colours are toned down until they can be read
  const readable = c => { const l = (.299 * c[0] + .587 * c[1] + .114 * c[2]) / 255; return l > .68 ? c.map(x => Math.round(x * .68 / l)) : c; };
  const LIGHT = {...SCALES, illuminance: [...SCALES.illuminance.slice(0, 3), [3, [236, 180, 0]], [4, [218, 155, 0]]]};
  const RAMP = Object.fromEntries(Object.entries(SCALES).map(([k, s]) => [k, ramp(s)])), log = x => Math.log10(Math.max(0, x) + 1);
  const RAMP_LIGHT = Object.fromEntries(Object.entries(LIGHT).map(([k, s]) => [k, ramp(s.map(([v, c]) => [v, readable(c)]))]));
  const WATTS = {mW: .001, W: 1, kW: 1e3, MW: 1e6, mA: .23, A: 230};      // a current as the load it means at 230 V
  // the scale that fits a sensor, by its device class and unit; null when none does
  function kindOf(s) {
    const a = s?.attributes || {}, u = unitOf(s), dc = a.device_class || '';
    if (dc === 'temperature' || /^°[CF]$/.test(u)) return 'temperature';
    if (dc === 'humidity' || (u === '%' && !dc && /humid|feucht/i.test(s.entity_id || ''))) return 'humidity';
    if (dc === 'carbon_dioxide') return 'co2';
    if (/^volatile_organic_compounds/.test(dc) || u === 'ppb') return 'voc';
    if (dc === 'illuminance' || u === 'lx') return 'illuminance';
    if (u in WATTS) return 'power';
    if (u === 'V') {                                        // mains only: a battery's voltage has no scale. Off (0 V) counts as mains
      const v = Math.abs(toNum(s.state) ?? 0);
      return v < 1 || (v >= 90 && v <= 150) || (v >= 180 && v <= 280) ? 'voltage' : null;
    }
    return null;
  }
  // a function value -> colour for a sensor. scale: 'auto', the name of a scale, or stops [[value, colour], ...]. dark: the theme's mode
  function colorOf(s, scale = 'auto', dark = true) {
    if (Array.isArray(scale)) return ramp(scale);
    const kind = scale === 'auto' ? kindOf(s) : scale, u = unitOf(s), f = (dark ? RAMP : RAMP_LIGHT)[kind];
    if (!f) return null;
    if (kind === 'temperature') return u === '°F' ? v => f((v - 32) / 1.8) : u === 'K' ? v => f(v - 273.15) : f;
    if (kind === 'illuminance') return v => f(log(v));
    if (kind === 'power') return v => f(log(Math.abs(v) * (WATTS[u] ?? 1)));
    if (kind === 'voc') { const q = {ppm: 1e3, 'µg/m³': .22, 'μg/m³': .22, 'mg/m³': 220}[u] ?? 1; return v => f(v * q); }     // 1 mg/m³ = 220 ppb, as in UBA's table
    if (kind === 'voltage') { const n = toNum(s?.state), q = n >= 90 && n <= 150 ? 230 / 120 : 1; return v => (v * q < 100 ? css(GREY) : f(v * q)); }   // switched off: grey
    return f;
  }

  // ---- history: one entry per entity and time span, shared by all cards ----------------------------------------
  // Points are [ms, value | null]; null marks "unavailable", drawn as a gap. After the first request only the new part is
  // fetched, and the requests of all cards that draw in the same moment go out as one
  const HIST = new Map(), QUEUE = new Map(), REFRESH = 6e5, RETRY = 6e4, THIN = 480;
  function thin(pts, span) {        // averages of THIN time slots (gaps kept); the newest point stays as it is
    if (pts.length <= THIN * 1.5) return pts;
    const w = span / THIN, out = [];
    let b = null, s = 0, n = 0;
    const flush = () => { if (n) out.push([(b + .5) * w, s / n]); s = n = 0; };     // slots on absolute time: thinning again changes nothing
    for (const [t, v] of pts.slice(0, -1)) {
      const k = Math.floor(t / w);
      if (k !== b) { flush(); b = k; }
      if (v === null) { flush(); out.push([t, null]); } else { s += v; n++; }
    }
    flush(); out.push(pts[pts.length - 1]);
    return out;
  }
  function trim(pts, t0) {          // drop what left the window, but keep the last point before it: its value still holds
    let a = 0;
    while (a + 1 < pts.length && pts[a + 1][0] <= t0) a++;
    return a ? pts.slice(a) : pts;
  }
  // W: the time window {key, from, now, span, past, fixed}. fixed: a given period instead of "the last hours"; past: it is over
  function history(h, id, W, card) {
    const key = `${id}:${W.key}`;
    let e = HIST.get(key);
    if (!e) {
      e = {t: 0, busy: false, until: 0, pts: null, done: false, left: 0, cards: new Set()};
      const old = W.fixed ? null : store.get(key);
      if (old && Array.isArray(old.pts) && old.until > W.from && old.until <= Date.now()) { e.pts = old.pts.map(([t, v]) => [t * 1e3, v]); e.until = old.until; }
      HIST.set(key, e);
    }
    e.cards.add(card);
    // nobody has added live values while no card showed this graph: ask for them
    if (e.left && Date.now() - e.left > 6e4) e.t = 0;
    e.left = 0;
    if (!e.busy && !e.done && Date.now() - e.t > REFRESH - 500 && h.callWS) {
      e.busy = true;
      const from = e.pts && e.until > W.from ? e.until - 6e4 : W.from;      // only the news, with a minute of overlap
      let q = QUEUE.get(W.key);
      if (!q) { q = {from: Infinity, list: new Map()}; QUEUE.set(W.key, q); setTimeout(() => fetchAll(h, W, q), 30); }
      q.from = Math.min(q.from, from); q.list.set(id, e);
    }
    const s = h.states[id];
    if (e.pts && s && !W.past) {    // the current value, without asking the recorder
      const last = e.pts[e.pts.length - 1], t = Date.parse(s.last_changed) || Date.now(), v = toNum(s.state);
      if (!last || (t > last[0] && v !== last[1])) e.pts.push([t, v]);
      if (!W.fixed && e.pts.length > THIN * 3) e.pts = thin(trim(e.pts, W.from), W.span);
    }
    return e.pts || [];
  }
  function fetchAll(h, W, {from, list}) {
    QUEUE.delete(W.key);
    const asked = Date.now(), cards = new Set();
    callWS(h, {type: 'history/history_during_period', start_time: new Date(from).toISOString(), entity_ids: [...list.keys()],
      ...(W.past ? {end_time: new Date(W.now + 6e4).toISOString()} : {}),
      minimal_response: true, no_attributes: true, significant_changes_only: false})
      .then(r => { for (const [id, e] of list) {
        const got = ((r && r[id]) || []).map(x => [(x.lu ?? x.lc) * 1e3, toNum(x.s)]);
        const keep = from > W.from && e.pts ? e.pts.filter(p => p[0] < from) : [], live = (e.pts || []).filter(p => p[0] > asked);
        const pts = trim([...keep, ...got.filter(p => !live.length || p[0] < live[0][0]), ...live].sort((x, y) => x[0] - y[0]), W.from);
        // a fixed period keeps its raw points: it is short, and its peak must not be averaged away
        e.pts = W.fixed ? pts : thin(pts, W.span);
        e.until = asked; e.t = Date.now(); e.done = W.past;
        if (!W.fixed) store.set(`${id}:${W.key}`, {until: e.until, pts: e.pts.map(([t, v]) => [Math.round(t / 1e3), v === null ? null : +v.toPrecision(5)])});
      } })
      .catch(() => { for (const e of list.values()) e.t = Date.now() - REFRESH + RETRY; })
      .finally(() => {
        for (const e of list.values()) { e.busy = false; for (const c of e.cards) cards.add(c); }
        for (const c of cards) c._render();
      });
  }
  const forget = card => { for (const [key, e] of HIST) if (e.cards.delete(card) && !e.cards.size) { if (/:p\d/.test(key) && !e.busy) HIST.delete(key); else e.left = Date.now(); } };

  // averages of N equal time slots, 3 looks into each. Slots sit on absolute time, not on "now": otherwise every redraw
  // would average a spiky curve differently. A fixed period starts with its first slot
  const N = 120, SUB = 3;
  function sample(pts, now, span, fixed) {
    const step = span / N, g0 = fixed ? now - span : Math.ceil(now / step) * step - span, ys = new Array(N);
    let j = 0, cur = null;
    for (let i = 0; i < N; i++) {
      let s = 0, n = 0;
      for (let q = 0; q < SUB; q++) {
        const t = g0 + step * (i + (q + .5) / SUB);
        if (t > now) break;
        while (j < pts.length && pts[j][0] <= t) cur = pts[j++][1];
        if (cur !== null) { s += cur; n++; }
      }
      ys[i] = n ? s / n : i === N - 1 ? cur : null;         // a slot that has just begun: the current value, so the line reaches the edge
    }
    return {ys, g0};
  }
  // round ends for the axis, so a small change of an extreme does not rescale the whole curve
  const nice = x => { const e = 10 ** Math.floor(Math.log10(x)), m = x / e; return e * ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(f => f >= m - 1e-9) || 10); };
  function axis(lo, hi, {min, max} = {}) {
    if (min != null) lo = Math.min(lo, min);
    if (max != null) hi = Math.max(hi, max);
    if (min != null && max != null) return hi > lo ? [lo, hi] : [lo, lo + 1];
    if (min != null) return [lo, hi > lo ? lo + nice((hi - lo) * 1.08) : lo + 1];
    if (max != null) return [hi > lo ? hi - nice((hi - lo) * 1.08) : hi - 1, hi];
    const pad = Math.max((hi - lo) * .15, Math.abs(hi) * .01, .2), q = nice((hi - lo + 2 * pad) / 8);
    return [Math.floor((lo - pad) / q) * q, Math.ceil((hi + pad) / q) * q];
  }

  // ---- one clock for all cards: the time axis moves on even when the value does not -----------------------------
  const ALIVE = new Set();
  let timer = 0;
  const arm = () => { if (!timer && ALIVE.size) timer = setTimeout(beat, 6e4 - Date.now() % 6e4 + 20); };
  const beat = () => { timer = 0; if (!document.hidden) for (const c of ALIVE) if (Date.now() >= c._due) c._render(); arm(); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { clearTimeout(timer); beat(); } });

  // ---- periods given by another card: a window event with {start, end} (see `period_event`) ----------------------
  const PERIODS = new Map();
  const ms = t => (typeof t === 'number' ? t : t ? Date.parse(t) : NaN);
  function follow(name) {
    if (PERIODS.has(name)) return;
    PERIODS.set(name, null);
    window.addEventListener(name, ev => {
      const from = ms(ev.detail?.start), to = ms(ev.detail?.end);
      PERIODS.set(name, isFinite(from) ? {from, to: isFinite(to) ? to : 0} : null);
      for (const c of ALIVE) if (c._cfg?.event === name) c._render();
    });
  }

  // ---- hover read-out: one for the page, in the top layer where the browser has one, so no card or dialog clips it -----
  const Tip = {
    parts: null, owner: null,
    mk(css) { const e = document.createElement('div');
      e.style.cssText = `position:fixed;inset:auto;margin:0;pointer-events:none;display:none;z-index:2147483647;${css}`;
      if ('popover' in e) e.popover = 'manual';
      document.body.appendChild(e); return e; },
    dot(i) { return this.parts.dots[i] ||= this.mk('width:9px;height:9px;padding:0;border:0;border-radius:50%;'); },
    // head: the time; rows: [{color, text, y}] with y on the page; r: the graph's rectangle, x: the position of the line
    show(card, {head, rows, r, x}) {
      if (!this.parts) {
        window.addEventListener('scroll', () => this.hide(), {capture: true, passive: true});
        this.parts = {line: this.mk('width:1px;padding:0;border:0;'), dots: [],
          box: this.mk('padding:6px 10px;border-radius:8px;box-shadow:0 6px 18px rgba(0,0,0,.45);font:12px/1.35 var(--ha-font-family-body, Roboto, sans-serif);white-space:nowrap;')};
      }
      const {box, line, dots} = this.parts, cs = getComputedStyle(card), v = (n, d) => cs.getPropertyValue(n).trim() || d;   // a view can have its own theme
      this.owner = card;
      const on = (e, css) => { Object.assign(e.style, css, {display: 'block'}); if (e.showPopover && !e.matches(':popover-open')) e.showPopover(); };
      const fg = v('--primary-text-color', '#fff'), bg = v('--card-background-color', '#1c1c1c');
      on(line, {left: `${x}px`, top: `${r.top}px`, height: `${r.height}px`, background: fg, opacity: '.35'});
      rows.forEach((w, i) => on(this.dot(i), {left: `${x - 4.5}px`, top: `${w.y - 4.5}px`, background: w.color, boxShadow: `0 0 0 2px ${bg}`}));
      dots.slice(rows.length).forEach(this.off);
      box.innerHTML = `<div style="opacity:.7;margin-bottom:2px">${esc(head)}</div>${rows.map(w =>
        `<div><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${w.color};margin-right:6px"></span>${esc(w.text)}</div>`).join('')}`;
      on(box, {background: bg, color: fg, border: `1px solid ${v('--divider-color', '#444')}`});
      const w = box.offsetWidth, h = box.offsetHeight;
      box.style.left = `${Math.min(innerWidth - w - 6, Math.max(6, x - w / 2))}px`;
      box.style.top = `${r.top - h - 8 >= 4 ? r.top - h - 8 : r.bottom + 8}px`;
    },
    off(e) { e.style.display = 'none'; if (e.hidePopover && e.matches(':popover-open')) e.hidePopover(); },
    hide(card) {
      if (!this.parts || (card && this.owner !== card)) return;
      this.owner = null;
      for (const e of [this.parts.box, this.parts.line, ...this.parts.dots]) this.off(e);
    },
  };

  // ==== visual editor: the kit ================================================================================
  // The same text in all cards of https://github.com/Cataclysm; change it in one, copy it to all.
  // It draws an option editor from a list of parts, with Home Assistant's own elements (ha-form and its selectors, ha-expansion-panel,
  // the card editors). A part is a field, {grid: fields}, {panel, icon, parts}, {list, …}, {object, parts}, {cards}, {badges} or {visibility}.
  const EditorKit = (() => {
    const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const blank = v => v == null || v === '' || (Array.isArray(v) ? !v.length : isMap(v) && !Object.values(v).some(x => x !== undefined));
    const node = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
    const without = (o, ...keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

    // ---- fields: an option, the form fields that edit it (`form`), and the way from one to the other (`read`, `write`)
    const field = (key, selector, o = {}) => ({key, keep: o.keep, form: () => [{name: key, selector, ...o}], read: v => ({[key]: v}), write: f => f[key]});
    const F = {
      field,
      text: (key, o) => field(key, {text: {}}, o),
      texts: (key, o) => F.list(field(key, {text: {multiple: true}}, o)),
      icon: (key = 'icon', o) => field(key, {icon: {}}, o),
      bool: (key, on = false, o) => field(key, {boolean: {}}, {default: on, ...o}),
      number: (key, min, max, o = {}) => field(key, {number: {min, max, mode: 'box', step: o.step ?? 1, ...(o.unit ? {unit_of_measurement: o.unit} : {})}}, o),
      entity: (key, filter, o = {}) => field(key, {entity: {...(filter ? {filter} : {}), ...(o.multiple ? {multiple: true, reorder: true} : {})}}, o),
      entities: (key, filter, o) => F.list(F.entity(key, filter, {multiple: true, ...o})),
      color: (key = 'color', o = {}) => field(key, {ui_color: {...(o.extra ? {extra_options: o.extra} : {})}}, o),
      select: (key, options, o = {}) => field(key, {select: {mode: 'dropdown', options, ...(o.multiple ? {multiple: true} : {}), ...(o.custom ? {custom_value: true} : {})}}, o),
      // states of the entity in the same form
      states: (key, o) => F.list(field(key, {state: {multiple: true}}, {context: {filter_entity: 'entity', filter_attribute: 'attribute'}, ...o})),
      // one switch for one value of an option
      only: (key, value, label = key) => ({key, form: () => [{name: key, label, selector: {boolean: {}}}], read: v => ({[key]: v === value}), write: x => (x[key] ? value : undefined)}),
      action: (key = 'tap_action', o = {}) => field(key, {ui_action: o.preset ? {default_action: o.preset} : {}}, o),
      // an entity that goes under one of several keys, by its domain: {entity: 'sensor', calendar: 'calendar'}
      source: (label, keys, o = {}) => ({key: null, form: () => [{name: 'source', label, selector: {entity: {filter: Object.values(keys).map(domain => ({domain}))}}, ...o}], read: (_, all) => ({source: Object.keys(keys).map(k => all[k]).find(Boolean)}),
        apply: (x, all) => { const k = Object.keys(keys).find(k => x.source?.startsWith(`${keys[k]}.`)); return {...(k ? {[k]: x.source} : {}), ...without(all, ...Object.keys(keys))}; }}),
      // the header options most cards share: `title: false` hides title and icon
      head: (c, ...more) => ({panel: 'header', icon: 'mdi:page-layout-header', parts: [F.off(F.text('title'), 'show_title'), ...(c.title === false ? [] : [F.icon()]), ...more]}),
      // the question before an action runs; Home Assistant's action selector has no field for it
      confirm: (key = 'tap_action') => { const id = `${key}?`; return {key, form: v => (isMap(v) && v.action && v.action !== 'none' ? [{name: id, label: 'confirm', helper: 'h_confirm', selector: {text: {}}}] : []),
        read: v => ({[id]: isMap(v?.confirmation) ? v.confirmation.text : undefined}), write: (x, old) => (x[id] ? {...old, confirmation: {...(isMap(old.confirmation) ? old.confirmation : {}), text: x[id]}} : without(old, 'confirmation'))}; },
      // an option that takes one value or a list
      list: f => ({...f, read: v => f.read(v == null ? undefined : [].concat(v)), write: (x, old) => { const v = f.write(x, old); return Array.isArray(v) && v.length === 1 && typeof old === 'string' ? v[0] : v; }}),
      // two numbers, [low, high]; the second one follows while only one is given
      pair: (key, labels, o = {}) => { const [a, b] = [0, 1].map(i => `${key}${i}`); return {key, form: () => [{grid: [a, b].map((name, i) => ({name, label: labels[i], selector: {number: {mode: 'box', step: 'any', ...o}}}))}],
        read: v => ({[a]: v?.[0], [b]: v?.[1]}), write: x => (x[a] == null && x[b] == null ? undefined : [x[a] ?? x[b], x[b] ?? x[a]])}; },
      // an option that `false` (or another value) turns off: a switch in front of it
      off: (f, label, none = false) => { const on = `${f.key}?`; return {...f,
        form: v => [{name: on, label, selector: {boolean: {}}}, ...(v === none ? [] : f.form(v))], read: v => ({...f.read(v === none ? undefined : v), [on]: v !== none}), write: (x, old) => (x[on] ? f.write(x, old) : {exact: none})}; },
      // true or false, where true is "as if not set"
      flag: (key, label) => ({key, form: () => [{name: key, label: label || key, selector: {boolean: {}}}], read: v => ({[key]: v !== false}), write: x => (x[key] ? undefined : false)}),
      // a number or an entity: two fields, the one filled last counts
      either: (key, number, filter) => { const id = `${key}@`; return {key,
        form: () => [{grid: [{name: key, selector: {number: {min: 0, mode: 'box', step: 'any', ...number}}}, {name: id, label: `${key}_entity`, selector: {entity: filter ? {filter} : {}}}]}],
        read: v => (typeof v === 'string' && isNaN(v) ? {[id]: v} : {[key]: v == null ? undefined : +v}), write: (x, old) => (x[id] && (x[key] == null || typeof old !== 'string') ? x[id] : x[key])}; },
      // entity ids and patterns (`sensor.*_battery`, `/…/`): a picker and a list of texts
      patterns: (key, filter, helper = 'h_patterns') => { const more = `${key}*`, id = /^[a-z_]+\.[a-z0-9_]+$/; return {key,
        form: () => [{name: key, selector: {entity: {multiple: true, ...(filter ? {filter} : {})}}}, {name: more, label: `${key}_patterns`, helper, selector: {text: {multiple: true}}}],
        read: v => { const L = [].concat(v ?? []).map(String); return {[key]: L.filter(x => id.test(x)), [more]: L.filter(x => !id.test(x))}; }, write: x => [...(x[key] || []), ...(x[more] || []).filter(Boolean)]}; },
      // what no other field covers, as YAML
      rest: (label, ...known) => ({key: null, form: () => [{name: '*', label, selector: {object: {}}}], read: (_, all) => ({'*': without(all, ...known)}),
        apply: (x, all) => ({...Object.fromEntries(Object.entries(all).filter(([k]) => known.includes(k))), ...(isMap(x['*']) ? x['*'] : {})})}),
    };
    const flat = fields => fields.flatMap(f => f.grid || [f]);

    // ---- views: each has an element, update(part, value, set), and passes on Home Assistant's state
    const VIEWS = {
      fields(ed) {
        let fields, value, data, set;
        const el = node('ha-form', {computeLabel: s => s.label ?? '', computeHelper: s => s.helper});
        const labelled = s => (s.grid ? {type: 'grid', name: '', schema: s.grid.map(labelled)} : {...s, label: ed.t(s.label || s.name), helper: s.helper ? ed.t(s.helper) : ed.has(`h_${s.label || s.name}`) ? ed.t(`h_${s.label || s.name}`) : undefined});
        const names = f => f.form(value[f.key]).flatMap(s => s.grid || [s]).map(s => s.name);
        el.addEventListener('value-changed', ev => {
          ev.stopPropagation();
          const now = ev.detail.value; let out = {...value};
          for (const f of flat(fields)) {
            if (names(f).every(n => same(now[n], data[n]))) continue;
            if (f.apply) { out = f.apply(now, out); continue; }
            const v = f.write(now, value[f.key]), s = f.form(value[f.key])[0];
            // a switch or choice back at its default needs no line in the configuration
            if (isMap(v) && 'exact' in v) out[f.key] = v.exact;
            else if ((blank(v) && !f.keep) || (typeof v !== 'number' && v === s.default)) delete out[f.key]; else out[f.key] = v;
          }
          set(out);
        });
        return {el, hass: h => { el.hass = h; }, update(part, v, s) {
          fields = part.fields; value = v; set = s;
          data = Object.assign({}, ...flat(fields).map(f => f.read(v[f.key], v)));
          el.schema = fields.flatMap(f => (f.grid ? [{type: 'grid', name: '', schema: f.grid.flatMap(g => g.form(v[g.key])).map(labelled)}] : f.form(v[f.key]).map(labelled)));
          el.data = data; el.hass = ed.hass;
        }};
      },
      // a panel to unfold; what is in it is made when it opens
      panel(ed) {
        const box = node('div', {className: 'in'}), icon = node('ha-icon', {slot: 'leading-icon'}), el = node('ha-expansion-panel', {outlined: true}, icon, box);
        let inner, args;
        const fill = () => { inner ||= group(ed, box); inner.update(...args); };
        el.addEventListener('expanded-will-change', ev => { if (ev.target === el && ev.detail.expanded) fill(); });
        return {el, icon, hass: h => inner?.hass(h), update(part, value, set) {
          el.header = part.title ?? ed.t(part.panel); el.secondary = part.secondary || ''; icon.icon = part.icon; icon.hidden = !part.icon;
          args = [part.parts, value, set];
          if (part.open && !inner) { el.expanded = true; fill(); } else if (inner) fill();
        }};
      },
      // an option that holds options of its own
      object(ed) { const el = node('div', {className: 'in'}), inner = group(ed, el);
        return {el, hass: inner.hass, update(part, value, set) { inner.update(part.parts, isMap(value[part.object]) ? value[part.object] : {}, v => set(blank(v) ? without(value, part.object) : {...value, [part.object]: v})); }}; },
      // a list of entries, each a panel; also for maps ({id: options}), where `id` names the field with the key.
      // A new entry that is not complete yet (`need`) stays here and out of the configuration; `found`: incomplete ones that were in it already stay
      list(ed) {
        const label = node('div', {className: 'label'}), help = node('div', {className: 'help'}), rows = node('div', {className: 'rows'}), adder = node('div');
        const sort = node('ha-sortable', {handleSelector: '.handle', draggableSelector: '.row'}, rows), el = node('div', {className: 'list'}, label, help, sort, adder);
        let part, value, set, items = null, sent, panels = [], open = -1, add, found = new WeakSet();
        const wide = x => (isMap(x) ? x : {[part.main]: x}), narrow = x => (part.main && !part.id && isMap(x) && Object.keys(x).length === 1 && x[part.main] !== undefined ? x[part.main] : x);
        const load = v => (v == null ? (part.preset?.() ?? []) : part.id ? Object.entries(v).map(([k, o]) => ({[part.id]: k, ...(part.scalar ? {[part.scalar]: o} : o)})) : [].concat(v)).map(wide);
        const save = () => { const done = items.filter(x => !part.need || part.need(x) || found.has(x));
          return !part.id ? done.map(narrow) : Object.fromEntries(done.filter(x => !blank(x[part.id])).map(x => [x[part.id], part.scalar ? x[part.scalar] : without(x, part.id)])); };
        const commit = () => { const all = save(), old = value[part.list], single = !part.id && all.length === 1 && old != null && !Array.isArray(old), v = blank(all) && !part.keep ? undefined : single ? all[0] : all; sent = JSON.stringify(v); draw();
          if (!same(v, value[part.list])) set(v === undefined ? without(value, part.list) : {...value, [part.list]: v}); };
        const insert = x => { items = [...items, x]; open = items.length - 1; panels.forEach(p => { p.el.expanded = false; }); commit(); };
        sort.addEventListener('item-moved', ev => { ev.stopPropagation(); const {oldIndex, newIndex} = ev.detail, L = [...items]; L.splice(newIndex, 0, ...L.splice(oldIndex, 1)); items = L; reset(); commit(); });
        const reset = () => { panels = []; rows.replaceChildren(); open = -1; };
        function draw() {
          while (panels.length > items.length) panels.pop().row.remove();
          items.forEach((x, i) => {
            let p = panels[i];
            if (!p) {
              p = VIEWS.panel(ed);
              const drop = node('ha-icon-button', {slot: 'icons', label: ed.t('remove')}, node('ha-icon', {icon: 'mdi:delete'}));
              drop.addEventListener('click', ev => { ev.stopPropagation(); items = items.filter((_, k) => k !== i); reset(); commit(); });
              p.el.prepend(node('ha-icon', {slot: 'leading-icon', className: 'handle', icon: 'mdi:drag', title: ed.t('move')})); p.el.append(drop);
              p.row = node('div', {className: 'row'}, p.el);
              panels.push(p); rows.append(p.row);
            }
            p.update({title: part.title(x, ed.hass) || ed.t('new_entry'), secondary: part.secondary?.(x, ed.hass), icon: part.icon?.(x, ed.hass), parts: part.parts, open: i === open}, x, v => { if (found.has(x) && !part.need(v)) found.add(v); items = items.map((y, k) => (k === i ? v : y)); commit(); });
          });
          sort.disabled = items.length < 2 || !!part.id;
          rows.classList.toggle('fixed', sort.disabled);
        }
        return {el, hass: h => { for (const p of panels) p.hass(h); add?.hass(h); }, update(p, v, s) {
          part = p; value = v; set = s;
          label.textContent = ed.t(p.label || p.list); help.textContent = p.help ? ed.t(p.help) : ''; help.hidden = !p.help;
          const now = JSON.stringify(v[p.list]);
          if (!items || now !== sent || (now === undefined && p.preset && !items.length)) { const L = load(v[p.list]); if (items?.length !== L.length) reset(); items = L; sent = now; for (const x of L) if (part.need && !part.need(x)) found.add(x); }
          draw();
          if (p.types) { add ||= VIEWS.fields(ed); if (!add.el.isConnected) adder.replaceChildren(add.el); const pick = () => add.update({fields: [F.select('add', part.types, {label: part.add || 'add'})]}, {}, x => { if (x.add) { insert(part.make(x.add)); pick(); } }); pick(); }
          else if (!adder.firstChild) { const b = node('ha-button', {appearance: 'filled', size: 's'}, node('ha-icon', {slot: 'start', icon: 'mdi:plus'}), ed.t(p.add || 'add')); b.addEventListener('click', () => insert(part.make?.() ?? {})); adder.append(b); }
        }};
      },
      // cards in this card: Home Assistant's editor of the vertical stack. `single`: one card, which becomes a row when a second is added
      cards(ed) {
        const label = node('div', {className: 'label'}), el = node('div', {className: 'list'}, label);
        let part, value, set, stack;
        const cards = () => { const c = value[part.cards]; return part.single ? (c ? [c] : []) : c || []; };
        const feed = () => { if (!stack) return; stack.hass = ed.hass; stack.lovelace = ed.lovelace; if (!same(cards(), stack._shown)) { stack._shown = cards(); if (stack._selectedCard >= cards().length) stack._selectedCard = 0; stack.setConfig({type: 'vertical-stack', cards: cards()}); } };
        haEditor('vertical-stack', {cards: []}).then(e => { if (!e) return;
          stack = e; stack._schema = [];                           // without the stack's own title
          stack.addEventListener('config-changed', ev => { ev.stopPropagation(); const L = ev.detail.config.cards || [];
            if (same(L, cards())) return;
            stack._shown = part.single && L.length > 1 ? null : L;
            const v = !part.single ? L : L.length > 1 ? {type: 'horizontal-stack', cards: L} : L[0];
            set(v === undefined ? without(value, part.cards) : {...value, [part.cards]: v}); });
          el.append(stack); feed(); });
        return {el, hass: () => feed(), update(p, v, s) { part = p; value = v; set = s; label.textContent = ed.t(p.label || p.cards); feed(); }};
      },
      // the badges of Home Assistant's heading card
      badges(ed) {
        const label = node('div', {className: 'label'}), list = node('hui-heading-badges-editor'), el = node('div', {className: 'list'}, label, list);
        let part, value, set;
        const put = L => set(L.length ? {...value, [part.badges]: L} : without(value, part.badges));
        list.addEventListener('heading-badges-changed', ev => { ev.stopPropagation(); put(ev.detail.badges); });
        list.addEventListener('edit-heading-badge', ev => { ev.stopPropagation(); const i = ev.detail.index;
          el.dispatchEvent(new CustomEvent('edit-sub-element', {bubbles: true, composed: true, detail: {type: 'heading-badge', config: value[part.badges][i], saveConfig: c => put(value[part.badges].map((b, k) => (k === i ? c : b)))}})); });
        return {el, hass: h => { list.hass = h; }, update(p, v, s) { part = p; value = v; set = s; label.textContent = ed.t(p.label || p.badges); list.hass = ed.hass; if (!same(list.badges, v[p.badges] || [])) list.badges = v[p.badges] || []; }};
      },
      // conditions, as on any card
      visibility(ed) {
        const v = node('hui-card-visibility-editor'), el = node('div', {}, v);
        let set;
        v.addEventListener('value-changed', ev => { ev.stopPropagation(); set(ev.detail.value); });
        return {el, hass: h => { v.hass = h; }, update(p, x, s) { set = s; v.hass = ed.hass; v.config = x; }};
      },
    };
    const kindOf = p => ['panel', 'object', 'list', 'cards', 'badges', 'visibility'].find(k => p[k] !== undefined) || 'fields';
    // several parts below each other; fields that follow each other share a form
    function group(ed, box) {
      let views = [];
      return {hass: h => { for (const v of views) v.hass(h); }, update(parts, value, set) {
        const runs = [];
        for (const p of (typeof parts === 'function' ? parts(value) : parts).filter(Boolean)) {
          const kind = kindOf(p), last = runs[runs.length - 1];
          if (kind !== 'fields') runs.push({kind, id: `${kind}:${p[kind]}`, part: p}); else if (last?.kind === 'fields') last.part.fields.push(p); else runs.push({kind, id: 'fields', part: {fields: [p]}});
        }
        views = runs.map((r, i) => (views[i]?.id === r.id ? views[i] : Object.assign(VIEWS[r.kind](ed), {id: r.id})));
        runs.forEach((r, i) => { if (r.kind !== 'fields' && r.kind !== 'panel') views[i].el.dataset.option = r.kind === 'visibility' ? r.kind : r.part[r.kind]; });
        views.forEach((v, i) => { if (box.children[i] !== v.el) box.insertBefore(v.el, box.children[i] || null); });
        while (box.children.length > views.length) box.lastElementChild.remove();
        views.forEach((v, i) => v.update(runs[i].part, value, set));
      }};
    }

    // Home Assistant loads its editors when they are needed: ask a card of its own for its editor
    async function haEditor(type, config) {
      try { const h = await window.loadCardHelpers(); h.createCardElement({type, ...config}); await customElements.whenDefined(`hui-${type}-card`);
        return await customElements.get(`hui-${type}-card`).getConfigElement(); } catch (e) { return null; }
    }
    let ready, loaded = false;
    const load = () => (ready ||= haEditor('heading', {heading: ''}).then(() => { loaded = true; }));

    const TEXT = {
      en: {add: 'Add', remove: 'Remove', move: 'Move', new_entry: 'New entry', name: 'Name', title: 'Title', icon: 'Icon', color: 'Colour', entity: 'Entity', entities: 'Entities', tap_action: 'Tap action', confirm: 'Ask first', h_confirm: 'The question shown before the action runs.', show_title: 'Show title', header: 'Header',
        h_patterns: '* stands for any text, /…/ is a regular expression.', h_wildcards: '* stands for any text.'},
      de: {add: 'Hinzufügen', remove: 'Entfernen', move: 'Verschieben', new_entry: 'Neuer Eintrag', name: 'Name', title: 'Titel', icon: 'Symbol', color: 'Farbe', entity: 'Entität', entities: 'Entitäten', tap_action: 'Aktion beim Tippen', confirm: 'Nachfrage', h_confirm: 'Diese Frage erscheint, bevor die Aktion ausgeführt wird.', show_title: 'Titel anzeigen', header: 'Kopf',
        h_patterns: '* steht für beliebigen Text, /…/ ist ein regulärer Ausdruck.', h_wildcards: '* steht für beliebigen Text.'},
    };
    const CSS = `:host, .in, .list { display:flex; flex-direction:column; } :host, .in { gap:24px; } .in { padding:12px 0; } .list { gap:8px; }
.label { font-size:14px; font-weight:500; color:var(--primary-text-color); } .help { font-size:12px; color:var(--secondary-text-color); } [hidden] { display:none !important; }
.rows { display:flex; flex-direction:column; gap:8px; } .handle { cursor:grab; color:var(--secondary-text-color); } .fixed .handle { display:none; } ha-icon[slot=leading-icon] { margin-inline-end:8px; color:var(--secondary-text-color); }
ha-expansion-panel { --expansion-panel-summary-padding:0 8px; --expansion-panel-content-padding:0 12px; } ha-icon-button { color:var(--secondary-text-color); } ha-icon-button ha-icon { display:flex; }`;

    // defines the editor element of a card. parts(config, t, hass) lists what it shows; texts: {en: {…}, de: {…}}
    function define(tag, parts, texts) {
      class CardEditor extends HTMLElement {
        static texts = {en: {...TEXT.en, ...texts.en}, de: {...TEXT.de, ...texts.de}};
        constructor() { super(); this.attachShadow({mode: 'open'}).append(node('style', {textContent: CSS})); this._box = this.shadowRoot; }
        has(k) { return k in texts.en || k in TEXT.en; }
        t(k) { const l = String(this._hass?.locale?.language || this._hass?.language || 'en').toLowerCase().split(/[-_]/)[0]; return texts[l]?.[k] ?? TEXT[l]?.[k] ?? texts.en[k] ?? TEXT.en[k] ?? k; }
        setConfig(c) { this._config = c; this._draw(); }
        set hass(h) { const first = !this._hass; this._hass = h; if (first) this._draw(); else this._group?.hass(h); }
        get hass() { return this._hass; }
        set lovelace(l) { this._lovelace = l; this._group?.hass(this._hass); }
        get lovelace() { return this._lovelace; }
        _draw() {
          if (!loaded) { load().then(() => this._draw()); return; }
          if (!this._config || !this._hass) return;
          if (!this._group) { const box = node('div', {className: 'in'}); box.style.padding = 0; this._box.append(box); this._group = group(this, box); }
          this._group.update(parts(this._config, k => this.t(k), this._hass), this._config, c => {
            this._config = c;
            this.dispatchEvent(new CustomEvent('config-changed', {bubbles: true, composed: true, detail: {config: c}}));
            this._draw();
          });
        }
      }
      if (!customElements.get(tag)) customElements.define(tag, CardEditor);
      return () => document.createElement(tag);
    }
    // a colour as Home Assistant's colour picker writes it ("deep-purple") or any CSS colour
    const NAMED = /^(primary|accent|red|pink|(deep-)?purple|indigo|(light-)?blue|cyan|teal|(light-)?green|lime|yellow|amber|(deep-)?orange|brown|(light-|dark-|blue-)?grey|black|white)$/;
    const color = c => (NAMED.test(c) ? `var(--${c}-color, ${c})` : c);
    return {F, define, color};
  })();
  const editor = (() => {
    const {F, define} = EditorKit, filter = {domain: ['sensor', 'number', 'input_number', 'counter']};
    const own = Array.isArray, first = e => (isMap(e) ? e.entity : e);
    const START = [{value: 0, color: 'blue'}, {value: 50, color: 'green'}, {value: 100, color: 'red'}];
    // colour by value: a scale by name, none, or stops of its own
    const scale = t => ({key: 'scale', form: () => [{name: 'scale', helper: 'h_scale', selector: {select: {mode: 'dropdown', options: ['auto', 'none', ...Object.keys(SCALES), 'own'].map(value => ({value, label: t(`s_${value}`)}))}}}],
      read: v => ({scale: own(v) ? 'own' : v === false ? 'none' : v === true ? 'auto' : v ?? undefined}), write: (x, v) => (x.scale === 'own' ? (own(v) ? v : START) : x.scale)});
    const stops = c => (own(c.scale) ? [{list: 'scale', label: 'stops', help: 'h_stops', add: 'add_stop', make: () => ({}), need: x => typeof x.value === 'number' && x.color, title: x => (x.value == null ? '' : String(x.value)), parts: [{grid: [F.number('value', undefined, undefined, {step: 'any'}), F.color()]}]}] : []);
    // one sensor or several lines
    const many = {key: null, form: () => [{name: 'many', selector: {boolean: {}}}], read: (_, c) => ({many: !!c.entities}),
      apply: (x, c) => { const {entity, entities, ...rest} = c; return x.many ? {...rest, entities: entity ? [entity] : []} : {...rest, ...(entities?.length ? {entity: first(entities[0])} : {})}; }};
    const parts = (c, t) => [many, ...(c.entities
      ? [{list: 'entities', main: 'entity', label: 'lines', add: 'add_line', keep: true, make: () => ({}), need: x => x.entity, title: (x, h) => x.name || h.states[x.entity]?.attributes?.friendly_name || x.entity, icon: () => 'mdi:chart-line',
        parts: x => [F.entity('entity', filter), {grid: [F.text('name'), F.color('color', {label: 'fixed'})]}, scale(t), ...stops(x)]}]
      : [F.entity('entity', filter, {required: true})]), F.text('name'),
      {grid: [F.number('hours_to_show', .5, 8760, {unit: 'h', default: 24, step: 'any'}), F.number('height', 10, 1000, {unit: 'px', default: 56})]}, {grid: [scale(t), F.color('color', {label: 'fixed'})]}, ...stops(c),
      {panel: 'axis', icon: 'mdi:arrow-expand-vertical', parts: [{object: 'limits', parts: [{grid: ['min', 'max'].map(k => F.number(k, undefined, undefined, {step: 'any'}))}]}]},
      {panel: 'behaviour', icon: 'mdi:gesture-tap', parts: [F.flag('header', 'show_header'), F.flag('frame'), F.action('tap_action', {preset: 'more-info'}), F.confirm(), F.text('period_event')]}];
    return define('spark-graph-card-editor', parts, {
      en: {many: 'Several lines', lines: 'Lines', add_line: 'Add line', hours_to_show: 'Period', height: 'Height', scale: 'Colour by value', h_scale: 'Automatic picks the scale by the kind of sensor.', fixed: 'Fixed colour', h_fixed: 'Without a scale.',
        s_auto: 'Automatic', s_none: 'Off', s_temperature: 'Temperature', s_humidity: 'Humidity', s_illuminance: 'Illuminance', s_voltage: 'Mains voltage', s_power: 'Power', s_voc: 'VOC', s_co2: 'CO₂', s_own: 'Own colours',
        stops: 'Colours by value', h_stops: 'At least two; blended in between.', add_stop: 'Add colour', value: 'Value', axis: 'Axis always includes', min: 'Minimum', max: 'Maximum', behaviour: 'Look and tap', show_header: 'Show name and value', frame: 'Show the card frame',
        period_event: 'Period from another card', h_period_event: 'Name of its event, for example bambu-print-job.'},
      de: {many: 'Mehrere Linien', lines: 'Linien', add_line: 'Linie hinzufügen', hours_to_show: 'Zeitraum', height: 'Höhe', scale: 'Farbe nach Messwert', h_scale: 'Automatisch wählt die Skala nach der Art des Sensors.', fixed: 'Feste Farbe', h_fixed: 'Ohne Skala.',
        s_auto: 'Automatisch', s_none: 'Aus', s_temperature: 'Temperatur', s_humidity: 'Luftfeuchtigkeit', s_illuminance: 'Helligkeit', s_voltage: 'Netzspannung', s_power: 'Leistung', s_voc: 'VOC', s_co2: 'CO₂', s_own: 'Eigene Farben',
        stops: 'Farben nach Messwert', h_stops: 'Mindestens zwei; dazwischen wird gemischt.', add_stop: 'Farbe hinzufügen', value: 'Wert', axis: 'Achse enthält immer', min: 'Minimum', max: 'Maximum', behaviour: 'Aussehen und Tippen', show_header: 'Name und Wert anzeigen', frame: 'Rahmen der Karte anzeigen',
        period_event: 'Zeitraum einer anderen Karte', h_period_event: 'Name ihres Ereignisses, zum Beispiel bambu-print-job.'},
    });
  })();

  // ---- configuration -----------------------------------------------------------------------------------------
  const fail = (key, vars) => { throw new Error(`${TAG}: ${tr(uiLang(), key, vars)}`); };
  const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
  const rgb = c => { let m = HEX.exec(c)?.[1]; if (!m) return c; if (m.length === 3) m = [...m].map(x => x + x).join(''); return [0, 2, 4].map(i => parseInt(m.slice(i, i + 2), 16)); };
  const color = c => { if (c == null || c === '') return null; return EditorKit.color(safeColor(c)) || fail('cfgColor', {v: String(c)}); };
  // auto, null (no scale), the name of a scale, or stops [[value, colour], ...]; undefined: not set
  function scaleOf(s) {
    if (s === undefined || s === null || s === '') return undefined;
    if (s === false || s === 'none') return null;
    if (s === 'auto' || s === true) return 'auto';
    if (typeof s === 'string' && s in SCALES) return s;
    if (Array.isArray(s) && s.length > 1 && s.every(x => isMap(x) && typeof x.value === 'number' && safeColor(x.color))) return s.map(x => [x.value, rgb(EditorKit.color(x.color))]).sort((a, b) => a[0] - b[0]);
    return fail('cfgScale', {names: Object.keys(SCALES).join(', ')});
  }
  // the first line has the theme's main colour, further ones the colours of Home Assistant's own graphs
  const PALETTE = ['#4269d0', '#f4bd4a', '#ff725c', '#6cc5b0', '#a463f2', '#ff8ab7', '#9c6b4e', '#97bbf5'];
  const lineColor = (i, n) => (n === 1 ? 'var(--spark-graph-color, var(--primary-color, #03a9f4))' : `var(--graph-color-${i + 1}, ${PALETTE[i % PALETTE.length]})`);
  function normalize(c) {
    const num = (k, d, a, b) => { const v = c[k] ?? d; if (typeof v !== 'number' || !(v >= a && v <= b)) fail('cfgNum', {k, a, b}); return v; };
    const list = c.entities ?? (c.entity ? [c.entity] : null);
    if (!Array.isArray(list) || !list.length) fail('cfgEntity');
    const own = scaleOf(c.scale), common = color(c.color);
    const ents = list.map((e, i) => {
      const o = isMap(e) ? e : {entity: e};
      if (!isId(o.entity)) fail('cfgId', {v: String(o.entity)});
      const col = color(o.color) ?? common, set = scaleOf(o.scale), scale = set !== undefined ? set : own;
      // a chosen colour is meant: colour by value only without one, or when a scale is asked for as well
      return {id: o.entity, name: o.name != null ? String(o.name) : null, color: col ?? lineColor(i, list.length), scale: scale !== undefined ? scale : col ? null : 'auto'};
    });
    const L = c.limits ?? {}, lim = k => (L[k] == null ? null : typeof L[k] === 'number' ? L[k] : fail('cfgLimits'));
    if (!isMap(L)) fail('cfgLimits');
    if (c.tap_action != null && (!isMap(c.tap_action) || typeof c.tap_action.action !== 'string')) fail('cfgAction');
    const tap = c.tap_action ?? {action: 'more-info'};
    return {ents, name: c.name != null ? String(c.name) : null, hours: num('hours_to_show', 24, .5, 8760), height: num('height', 56, 10, 1000), limits: {min: lim('min'), max: lim('max')},
      header: c.header !== false, frame: c.frame !== false, tap: tap.action === 'none' ? null : tap, event: typeof c.period_event === 'string' && c.period_event ? c.period_event : null,
      fill: typeof c.grid_options?.rows === 'number'};      // a fixed number of rows in a sections view: the graph takes the height that is left
  }

  // ---- the card ----------------------------------------------------------------------------------------------
  const CSS = `
:host { display:block; min-width:0; }
:host(.fill), :host(.fill) .card { height:100%; }
.card { display:flex; flex-direction:column; box-sizing:border-box; overflow:hidden; line-height:normal; }
ha-card.card { padding:12px 16px 10px; }
.tap { cursor:pointer; outline:none; }
.tap:focus-visible { box-shadow:inset 0 0 0 2px var(--primary-color, #03a9f4); }
.hd { display:flex; flex:none; justify-content:space-between; align-items:baseline; gap:8px; margin-bottom:6px; font-size:14px; }
.hd .n { min-width:0; color:var(--primary-text-color); }
.hd .v { text-align:right; font-variant-numeric:tabular-nums; color:var(--secondary-text-color); }
svg { display:block; flex:none; width:100%; height:var(--spark-graph-height, var(--sg-h)); overflow:visible; }
:host(.fill) svg { flex:1 1 0; min-height:16px; height:auto; }
path { fill:none; }
.l { stroke-width:2; stroke-linejoin:round; stroke-linecap:round; vector-effect:non-scaling-stroke; }
`;
  class SparkGraphCard extends HTMLElement {
    static getConfigElement() { return editor(); }
    constructor() {
      super();
      const root = this.attachShadow({mode: 'open'});
      this._due = 0;
      root.addEventListener('click', ev => this._tap(ev));
      root.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); this._tap(ev); } });
      // one read-out per frame, however often the mouse reports
      root.addEventListener('mousemove', ev => { this._x = ev.clientX; this._raf ||= requestAnimationFrame(() => { this._raf = 0; this._hover(); }); });
      this.addEventListener('mouseleave', () => { this._x = null; Tip.hide(this); });
      // inside another card, that card's touch handling may swallow the click a finger makes: keep the touch to ourselves
      for (const t of ['touchstart', 'touchend', 'touchcancel']) root.addEventListener(t, ev => { if (this._cfg && !this._cfg.frame && this._cfg.tap) ev.stopPropagation(); }, {passive: true});
    }

    setConfig(config) {
      const c = normalize(config || {});
      if (c.event) follow(c.event);
      if (this._cfg) forget(this);
      this._cfg = c; this._seen = null;
      this.shadowRoot.replaceChildren();
      this.classList.toggle('fill', c.fill);
      this._render();
    }
    // HA hands over a new hass with every state change of the house: draw only when something this card shows is new
    set hass(h) {
      this._hass = h;
      if (!this._cfg || !h) return;
      const seen = [h.locale, h.formatEntityState, h.themes?.darkMode, ...this._cfg.ents.map(e => h.states[e.id])], old = this._seen;
      this._seen = seen;
      if (!old || seen.some((v, i) => v !== old[i])) this._render();
    }
    get hass() { return this._hass; }
    connectedCallback() { ALIVE.add(this); arm(); this._render(); }
    disconnectedCallback() { ALIVE.delete(this); forget(this); this._x = null; Tip.hide(this); }

    // the time shown: the last hours, or the period another card has given; null while there is none yet
    _window() {
      const c = this._cfg, now = Date.now();
      if (!c.event) { const span = c.hours * 36e5; return {key: String(c.hours), from: now - span, now, span, past: false, fixed: false}; }
      const p = PERIODS.get(c.event);
      if (!p) return null;
      const past = !!p.to && p.to <= now, end = past ? p.to : now;
      return {key: `p${p.from}-${past ? p.to : 'now'}`, from: Math.min(p.from, end - 6e4), now: end, span: Math.max(6e4, end - p.from), past, fixed: true};
    }

    _render() {
      const c = this._cfg, h = this._hass;
      if (!c || !h || !this.isConnected) return;
      const W = this._window(), S = id => h.states[id];
      if (W && c.event && this._key !== W.key) { forget(this); this._key = W.key; }
      // draw again when the curve has moved by a third of a slot, and in time for the next request
      this._due = !W || W.past ? Date.now() + RETRY : Date.now() + Math.min(REFRESH, Math.max(6e4, W.span / N / SUB)) - 500;
      const curves = !W ? [] : c.ents.map(e => { const pts = history(h, e.id, W, this); return {...e, pts, ...sample(pts, W.now, W.span, W.fixed), paint: e.scale ? colorOf(S(e.id), e.scale, h.themes?.darkMode !== false) : null}; });
      const have = curves.flatMap(x => x.ys.filter(v => v !== null));
      const [lo, hi] = have.length ? axis(Math.min(...have), Math.max(...have), c.limits) : [0, 1];
      this._plot = have.length ? {curves, lo, hi, W} : null;

      const head = c.header ? this._header(W, curves) : '';
      const name = c.name ?? this._name(c.ents[0]);
      const tag = c.frame ? 'ha-card' : 'div', tap = c.tap ? ` role="button" tabindex="0" aria-label="${esc(name)}"` : '';
      const t = document.createElement('template');
      t.innerHTML = `<style>${CSS}</style><${tag} class="card${c.tap ? ' tap' : ''}"${tap}>${head}<svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true" style="--sg-h:${c.height}px">${curves.map((x, i) => draw(x, i, lo, hi)).join('')}</svg></${tag}>`;
      morph(this.shadowRoot, t.content);
      if (this._x != null) this._hover();
    }

    _name(e) { const s = this._hass.states[e.id]; return e.name ?? s?.attributes?.friendly_name ?? e.id; }
    _text(s, v) {                    // a value as Home Assistant writes this sensor's state
      const h = this._hass;
      if (!s) return '–';
      if (h.formatEntityState) return v === undefined ? h.formatEntityState(s) : h.formatEntityState(s, v);
      return `${v ?? s.state} ${unitOf(s)}`.trim();
    }
    // name and current value; for a given period its average and its peak (from the raw points: the drawn ones are averages)
    _header(W, curves) {
      const c = this._cfg, lang = langOf(this._hass), many = c.ents.length > 1;
      const values = c.ents.map((e, i) => {
        const s = this._hass.states[e.id], x = curves[i], tint = v => (v !== null && x?.paint ? x.paint(v) : e.color);
        let text, v;
        if (c.event) {
          const ys = x ? x.ys.filter(y => y !== null) : [], short = y => this._text(s, y.toFixed(Math.abs(y) >= 100 ? 0 : 1));
          v = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : null;
          const top = x ? x.pts.reduce((m, [t, y]) => (y !== null && t >= W.from && t <= W.now && y > m ? y : m), -Infinity) : -Infinity;
          text = v === null ? '–' : `${esc(tr(lang, 'avg', {v: short(v)}))}${isFinite(top) ? `<span style="color:var(--secondary-text-color)"> · ${esc(tr(lang, 'peak', {v: short(top)}))}</span>` : ''}`;
        } else { v = toNum(s?.state); text = esc(this._text(s)); }
        return `<span style="color:${tint(v)}">${many && (e.name || c.name) ? `${esc(this._name(e))} ` : ''}${text}</span>`;
      });
      const name = c.name ?? (many ? c.ents.map(e => this._name(e)).join(' · ') : this._name(c.ents[0]));
      return `<div class="hd"><span class="n">${esc(name)}</span><span class="v">${values.join(' · ')}</span></div>`;
    }

    _hover() {
      const d = this._plot, h = this._hass, svg = this.shadowRoot.querySelector('svg');
      if (!d || !svg || this._x == null) return Tip.hide(this);
      const r = svg.getBoundingClientRect(), i = Math.round(Math.min(1, Math.max(0, (this._x - r.left) / r.width)) * (N - 1));
      const paths = [...svg.querySelectorAll('.l')];
      const rows = d.curves.flatMap((x, k) => {
        const v = x.ys[i], s = h.states[x.id];
        if (v === null) return [];
        const dec = Math.min(3, Math.max(1, String(s?.state ?? '').split('.')[1]?.length ?? 0));
        // a colour from the theme is resolved on the line itself: the read-out hangs on the page, outside a view's theme
        const col = x.paint ? x.paint(v) : getComputedStyle(paths.find(p => p.dataset.i === String(k))).stroke || x.color;
        return [{color: col, text: `${d.curves.length > 1 ? `${this._name(x)}: ` : ''}${this._text(s, v.toFixed(dec))}`, y: r.top + (98 - (v - d.lo) * 96 / (d.hi - d.lo)) / 100 * r.height}];
      });
      if (!rows.length) return Tip.hide(this);
      const clock = {hour: '2-digit', minute: '2-digit'}, tf = h.locale?.time_format;
      if (tf === '12' || tf === '24') clock.hour12 = tf === '12';
      if (h.locale?.time_zone === 'server' && h.config?.time_zone) clock.timeZone = h.config.time_zone;
      const at = new Date(d.curves[0].g0 + d.W.span * (i + .5) / N);
      const head = new Intl.DateTimeFormat(langOf(h), d.W.span > 864e5 || d.W.fixed ? {weekday: 'short', day: '2-digit', month: '2-digit', ...clock} : clock).format(at);
      Tip.show(this, {head, rows, r, x: r.left + i / (N - 1) * r.width});
    }

    _tap(ev) {
      const c = this._cfg;
      if (!c?.tap) return;                                  // no action here: a card around this one gets the click
      ev.stopPropagation(); Tip.hide(); this._x = null;
      const entity = c.tap.entity || c.ents[0].id, fire = (type, detail) => this.dispatchEvent(new CustomEvent(type, {bubbles: true, composed: true, detail}));
      if (c.tap.action === 'more-info') fire('hass-more-info', {entityId: entity});
      else fire('hass-action', {action: 'tap', config: {entity, tap_action: c.tap}});
    }

    getCardSize() { return this._cfg ? Math.max(1, Math.round((this._cfg.height + (this._cfg.header ? 25 : 0) + (this._cfg.frame ? 24 : 0)) / 50)) : 2; }
    getGridOptions() { return {columns: 6, min_columns: 3, min_rows: 1}; }
    // the card picker: a temperature if there is one, else any sensor with a unit
    static getStubConfig(hass, unused = [], all = []) {
      const st = hass?.states || {}, ids = [...unused, ...all, ...Object.keys(st)].filter(id => id.startsWith('sensor.') && toNum(st[id]?.state) !== null);
      return {type: `custom:${TAG}`, entity: ids.find(id => st[id].attributes.device_class === 'temperature') || ids.find(id => unitOf(st[id])) || 'sensor.temperature'};
    }
    // the visual editor covers one sensor; "entities", own scales and "period_event" are for YAML
  }

  // the line and the soft area below it, one stretch per run of values: gaps stay empty
  function draw({ys, color: fixed, paint}, n, lo, hi) {
    const X = i => (i * 1000 / (N - 1)).toFixed(1), sy = 96 / (hi - lo);
    let line = '', area = '', run = -1;
    for (let i = 0; i <= N; i++) {
      const v = i < N ? ys[i] : null;
      if (v === null) { if (run >= 0) area += `L${X(i - 1)},100L${X(run)},100Z`; run = -1; continue; }
      const p = `${run < 0 ? 'M' : 'L'}${X(i)},${(98 - (v - lo) * sy).toFixed(2)}`;
      if (run < 0) run = i;
      line += p; area += p;
    }
    if (!line) return '';
    const stop = (at, col, o) => `<stop offset="${at}" style="stop-color:${col}${o === undefined ? '' : `;stop-opacity:${o}`}"/>`;
    const grad = (id, stops) => `<linearGradient id="${id}${n}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="100">${stops}</linearGradient>`;
    // coloured by value: a vertical gradient, because the height is the value. The area has the same colours, faint, and
    // fades out over the bottom fifth
    const at = [...Array(11).keys()], tint = k => paint(lo + (98 - k * 10) / sy);
    const defs = paint ? grad('l', at.map(k => stop(k / 10, tint(k))).join('')) + grad('a', at.map(k => stop(k / 10, tint(k), (.2 * Math.min(1, (10 - k) / 2)).toFixed(2))).join(''))
      : grad('a', stop('.8', fixed, '.2') + stop('1', fixed, '0'));
    return `<defs>${defs}</defs><path d="${area}" style="fill:url(#a${n})"/><path class="l" data-i="${n}" d="${line}" style="stroke:${paint ? `url(#l${n})` : fixed}"/>`;
  }

  if (!customElements.get(TAG)) customElements.define(TAG, SparkGraphCard);
  window.customCards = window.customCards || [];
  if (!window.customCards.some(c => c.type === TAG)) window.customCards.push({type: TAG, name: 'Spark Graph Card', preview: true, documentationURL: REPO,
    description: 'A small history graph that colours its line by the measured value.'});
  // for other cards: the same colours for their own numbers, and the history that a graph on the page has already loaded
  window.SparkGraphCard = {VERSION, SCALES, TEXT, colorOf, points: (id, hours = 24) => HIST.get(`${id}:${hours}`)?.pts?.slice() || [], thin, trim, sample, axis};
  console.info(`%c SPARK-GRAPH-CARD %c ${VERSION} `, 'background:#66bb6a;color:#000;font-weight:700', 'background:#333;color:#fff');
})();

/*! Spark Graph Card 1.0.0 | MIT License | https://github.com/Cataclysm/spark-graph-card */
// A small history graph for Home Assistant dashboards. Its line has the colour of the measured value: green at a
// comfortable temperature, blue when it is cold, red when it is hot; likewise for humidity, light, air, power and voltage.
// One file, no build step, no dependencies.
(() => {
  const VERSION = '1.0.0', TAG = 'spark-graph-card';
  const REPO = 'https://github.com/Cataclysm/spark-graph-card';

  // ---- texts: English and German built in, every other language uses English ---------------------------------
  const TEXT = {
    en: {
      avg: 'avg {v}', peak: 'peak {v}',
      cfgEntity: 'set "entity", or "entities" with at least one entity', cfgId: '"{v}" is not an entity id',
      cfgNum: '"{k}" must be a number from {a} to {b}', cfgLimits: '"limits" must have "min" and/or "max" as numbers',
      cfgScale: '"scale" must be auto, false, one of {names}, or a list of at least two {value, color}', cfgColor: '"{v}" is not a colour',
      cfgAction: '"tap_action" must be an action, for example {action: more-info}',
      f_entity: 'Entity', f_name: 'Name', f_hours_to_show: 'Hours to show', f_height: 'Height of the graph', f_scale: 'Colour by value', f_color: 'Fixed colour',
      f_header: 'Name and value', f_frame: 'Card frame', f_limits: 'Axis always includes', f_min: 'Minimum', f_max: 'Maximum', f_tap_action: 'Tap behaviour',
      h_scale: 'Automatic picks the scale by the kind of sensor.', h_color: 'Used when no scale applies. With a colour and no scale chosen, the line is not coloured by value.',
      s_auto: 'Automatic', s_none: 'Off', s_temperature: 'Temperature', s_humidity: 'Humidity', s_illuminance: 'Illuminance', s_voltage: 'Mains voltage', s_power: 'Power', s_voc: 'VOC', s_co2: 'CO₂',
    },
    de: {
      avg: 'Ø {v}', peak: 'Spitze {v}',
      cfgEntity: '„entity“ fehlt, oder „entities“ mit mindestens einer Entität', cfgId: '„{v}“ ist keine Entitäts-ID',
      cfgNum: '„{k}“ muss eine Zahl von {a} bis {b} sein', cfgLimits: '„limits“ braucht „min“ und/oder „max“ als Zahlen',
      cfgScale: '„scale“ muss auto, false, eins von {names} oder eine Liste mit mindestens zwei {value, color} sein', cfgColor: '„{v}“ ist keine Farbe',
      cfgAction: '„tap_action“ muss eine Aktion sein, zum Beispiel {action: more-info}',
      f_entity: 'Entität', f_name: 'Name', f_hours_to_show: 'Angezeigte Stunden', f_height: 'Höhe des Graphen', f_scale: 'Farbe nach Messwert', f_color: 'Feste Farbe',
      f_header: 'Name und Wert', f_frame: 'Kartenrahmen', f_limits: 'Achse enthält immer', f_min: 'Minimum', f_max: 'Maximum', f_tap_action: 'Verhalten beim Antippen',
      h_scale: 'Automatisch wählt die Skala nach der Art des Sensors.', h_color: 'Gilt, wenn keine Skala passt. Mit Farbe und ohne gewählte Skala wird die Linie nicht nach dem Messwert gefärbt.',
      s_auto: 'Automatisch', s_none: 'Aus', s_temperature: 'Temperatur', s_humidity: 'Luftfeuchtigkeit', s_illuminance: 'Helligkeit', s_voltage: 'Netzspannung', s_power: 'Leistung', s_voc: 'VOC', s_co2: 'CO₂',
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

  // ---- configuration -----------------------------------------------------------------------------------------
  const fail = (key, vars) => { throw new Error(`${TAG}: ${tr(uiLang(), key, vars)}`); };
  const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
  const rgb = c => { let m = HEX.exec(c)?.[1]; if (!m) return c; if (m.length === 3) m = [...m].map(x => x + x).join(''); return [0, 2, 4].map(i => parseInt(m.slice(i, i + 2), 16)); };
  const color = c => { if (c == null || c === '') return null; return safeColor(c) || fail('cfgColor', {v: String(c)}); };
  // auto, null (no scale), the name of a scale, or stops [[value, colour], ...]; undefined: not set
  function scaleOf(s) {
    if (s === undefined || s === null || s === '') return undefined;
    if (s === false || s === 'none') return null;
    if (s === 'auto' || s === true) return 'auto';
    if (typeof s === 'string' && s in SCALES) return s;
    if (Array.isArray(s) && s.length > 1 && s.every(x => isMap(x) && typeof x.value === 'number' && safeColor(x.color))) return s.map(x => [x.value, rgb(x.color)]).sort((a, b) => a[0] - b[0]);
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
    static getConfigForm() {
      const t = k => tr(uiLang(), k), number = (name, min, max, unit) => ({name, selector: {number: {min, max, mode: 'box', ...(unit ? {unit_of_measurement: unit} : {})}}});
      return {
        schema: [
          {name: 'entity', required: true, selector: {entity: {filter: [{domain: ['sensor', 'number', 'input_number', 'counter']}]}}},
          {name: 'name', selector: {text: {}}},
          {type: 'grid', name: '', schema: [number('hours_to_show', 1, 8760, 'h'), number('height', 10, 1000, 'px'),
            {name: 'scale', selector: {select: {mode: 'dropdown', options: ['auto', 'none', ...Object.keys(SCALES)].map(value => ({value, label: t(`s_${value}`)}))}}},
            {name: 'color', selector: {text: {}}}, {name: 'header', default: true, selector: {boolean: {}}}, {name: 'frame', default: true, selector: {boolean: {}}}]},
          {name: 'limits', type: 'expandable', title: t('f_limits'), schema: [{type: 'grid', name: '', schema: ['min', 'max'].map(name => ({name, selector: {number: {mode: 'box', step: 'any'}}}))}]},
          {name: 'tap_action', selector: {ui_action: {default_action: 'more-info'}}},
        ],
        computeLabel: s => t(`f_${s.name}`),
        computeHelper: s => (s.name === 'scale' || s.name === 'color' ? t(`h_${s.name}`) : undefined),
        assertConfig: c => { if (c.entities || Array.isArray(c.scale) || c.period_event) throw new Error('YAML only'); },
      };
    }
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

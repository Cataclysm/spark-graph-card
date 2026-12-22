import {X, NOW, at, iso, hassOf, card, $, $$, text, sleep, throws, clicked, hover, event, ok, done} from './setup.mjs';
const T = 'spark-graph-card', ID = 'sensor.room', DAY = 864e5;
const temp = (v = 21.5, more = {}) => ({[ID]: [v, '°C', 'temperature', 'Living room'], ...more});
const wave = (n = 300, span = DAY, gap = () => false) => Array.from({length: n}, (_, i) => ({lu: (NOW - span + i * span / n) / 1e3, s: gap(i / n) ? 'unavailable' : (20 + Math.sin(i / 20) * 2).toFixed(2)}));
const reply = rows => m => Object.fromEntries(m.entity_ids.map(id => [id, rows]));
const d = c => $(c, '.l')?.getAttribute('d') || '', runs = s => (s.match(/M/g) || []).length;
const svg = c => { const s = $(c, 'svg'); s.getBoundingClientRect = () => ({left: 100, top: 300, width: 200, height: 40, bottom: 340}); return s; };
const tip = () => [...document.body.children].filter(e => e.style.position === 'fixed' && e.style.display === 'block');

// --- history, drawing, gaps
const h = hassOf(temp(), {ws: reply(wave(300, DAY, q => q > .4 && q < .5))});
let c = card(T, {entity: ID}, h);
ok(!$(c, '.l') && text($(c, '.n')) === 'Living room' && text($(c, '.v')) === '21.5 °C', 'before the history arrives: name and value, no line');
await sleep();
ok(runs(d(c)) === 2, 'an unavailable stretch is a gap in the line', runs(d(c)));
ok(!/NaN|undefined|null/.test(c.shadowRoot.innerHTML), 'no NaN in the drawing');
ok($(c, '.l').style.stroke.includes('#l0') && $$(c, '#l0 stop').length === 11, 'a temperature is coloured by its value');
ok(h.calls.length === 1 && h.calls[0].minimal_response && h.calls[0].no_attributes, 'one small request');
ok(localStorage.getItem(`spark-graph-card:${ID}:24`), 'the history is kept in the browser');

// --- live values, no needless drawing
let n = 0; const real = c._render; c._render = function () { n++; return real.call(this); };
c.hass = {...h, states: {...h.states, 'light.x': {state: 'on'}}};
ok(n === 0, 'a change elsewhere in the house draws nothing');
at(NOW + 6e4);
c.hass = {...h, states: {...h.states, [ID]: {...h.states[ID], state: '24', last_changed: iso(0)}}};
ok(n === 1 && h.calls.length === 1 && X.points(ID).at(-1)[1] === 24, 'a new value is added without asking the recorder', [n, h.calls.length, X.points(ID).at(-1)]);
const path = $(c, '.l'); c._render();
ok($(c, '.l') === path, 'a redraw keeps the elements');

// --- shared and incremental requests
const h2 = hassOf({...temp(), 'sensor.a': [1, 'W', 'power'], 'sensor.b': [2, 'W', 'power']}, {ws: reply(wave())});
const a = card(T, {entity: 'sensor.a'}, h2), b = card(T, {entity: 'sensor.b'}, h2), a2 = card(T, {entity: 'sensor.a', color: '#f00'}, h2);
await sleep();
ok(h2.calls.length === 1 && h2.calls[0].entity_ids.join() === 'sensor.a,sensor.b', 'cards that draw together share one request', h2.calls.map(x => x.entity_ids));
at(NOW + 7e5); a._render(); await sleep();
ok(h2.calls.length === 2 && Date.now() - Date.parse(h2.calls[1].start_time) < 8e5, 'later only the news is fetched');
for (const x of [a, a2]) x.remove();
at(NOW + 9e5); document.body.append(a); await sleep();
ok(h2.calls.length === 3, 'a card that returns after a while asks for what it missed');
b.remove(); at(NOW + 91e4); document.body.append(b); await sleep();
ok(h2.calls.length === 3 + (h2.calls.at(-1).entity_ids.includes('sensor.b') ? 1 : 0), 'one that was away for seconds does not, unless it is due');
at(NOW);

// --- a failed request
let bad = true;
const hf = hassOf({'sensor.f': [1, 'W', 'power']}, {ws: m => { if (bad) throw new Error('recorder'); return reply(wave())(m); }});
const f = card(T, {entity: 'sensor.f'}, hf); await sleep(); f._render(); await sleep();
ok(hf.calls.length === 1 && !$(f, '.l'), 'after an error it does not ask again at once');
bad = false; at(NOW + 61e3); f._render(); await sleep();
ok(hf.calls.length === 2 && $(f, '.l'), 'but a minute later');
at(NOW);

// --- axis
const [lo, hi] = X.axis(3, 97, {min: 0});
ok(lo === 0 && hi === 120, 'limits.min is on the axis, the top is a round number', [lo, hi]);
ok(X.axis(-5, 10, {min: 0})[0] === -5, 'values beyond a limit are still shown');
ok(X.axis(10, 20, {min: 0, max: 100}).join() === '0,100', 'both limits');
ok(X.axis(5, 5).every(isFinite) && X.axis(0, 0, {min: 0}).join() === '0,1' && X.axis(0, 0, {max: 0}).join() === '-1,0', 'a flat line has an axis');
ok(X.axis(20.01, 22)[0] === X.axis(20.02, 22.01)[0], 'a small change leaves the axis alone');

// --- time slots
const flat = [[NOW - 2 * DAY, 5]];
ok([0, 1, 1e4, 1e5, 7e5].every(x => X.sample(flat, NOW + x, DAY).ys.every(v => v === 5)), 'the line always reaches the right edge');
ok(X.sample(flat, NOW, DAY, true).g0 === NOW - DAY, 'a fixed period starts at its start');
ok(X.sample([[NOW - 2 * DAY, 5], [NOW - 6e4, null]], NOW, DAY).ys.at(-1) !== 0, 'unavailable is never drawn as 0');

// --- look and options
c = card(T, {entity: ID, header: false, frame: false, height: 30}, h);
ok($(c, 'div.card') && !$(c, 'ha-card') && !$(c, '.hd') && $(c, 'svg').style.getPropertyValue('--sg-h') === '30px', 'header: false and frame: false leave only the graph');
let up = 0; document.body.addEventListener('touchend', () => up++);
const touch = x => $(x, 'svg').dispatchEvent(new window.Event('touchend', {bubbles: true, composed: true}));
touch(c); const framed = card(T, {entity: ID}, h); touch(framed);
ok(up === 1, 'without a frame a touch stays with the graph, so the card around it cannot swallow the tap', up);
ok(framed.shadowRoot.host.classList.contains('fill') === false && card(T, {entity: ID, grid_options: {rows: 3}}, h).classList.contains('fill'), 'a fixed number of rows: the graph fills them');
c = card(T, {entity: ID, color: '#123456'}, h);
ok($(c, '.l').style.stroke === '#123456', 'a colour of your own is used as it is', $(c, '.l').getAttribute('style'));
c = card(T, {entity: ID, color: '#123456', scale: 'auto'}, h);
ok($(c, '.l').style.stroke.includes('#l0'), 'with scale: auto it is only the fallback');
c = card(T, {entity: 'sensor.gone'}, h); await sleep();
ok(text($(c, '.v')) === '–' && text($(c, '.n')) === 'sensor.gone', 'a missing entity');
c = card(T, {entity: ID, name: '<img src=x onerror=1>'}, h);
ok(!$(c, 'img') && text($(c, '.n')).startsWith('<img'), 'a name is text, not HTML');

// --- several entities
c = card(T, {entities: [{entity: ID, name: 'In'}, {entity: 'sensor.out', name: 'Out', color: 'red'}]}, hassOf(temp(21, {'sensor.out': [7, '°C', 'temperature', 'Outside']}), {ws: reply(wave())}));
await sleep();
ok($$(c, '.l').length === 2 && text($(c, '.v')) === 'In 21 °C · Out 7 °C', 'two lines, both values', text($(c, '.v')));

// --- clicks
c = framed;
ok(clicked(c, $(c, 'svg')) === ID, 'a click opens the details');
let act = null, out = 0; document.body.addEventListener('hass-action', e => { act = e.detail; }); document.body.addEventListener('click', () => out++);
c = card(T, {entity: ID, tap_action: {action: 'navigate', navigation_path: '/x'}}, h);
$(c, 'svg').dispatchEvent(new window.MouseEvent('click', {bubbles: true, composed: true}));
ok(act?.action === 'tap' && act.config.tap_action.navigation_path === '/x' && out === 0, 'other actions go to Home Assistant');
c = card(T, {entity: ID, tap_action: {action: 'none'}}, h);
$(c, 'svg').dispatchEvent(new window.MouseEvent('click', {bubbles: true, composed: true}));
ok(out === 1 && !$(c, '.tap') && !$(c, '[role]'), 'none: the click passes through');

// --- hover
c = framed; svg(c); hover($(c, 'svg'), 150); hover($(c, 'svg'), 290); await sleep();
ok(tip().length === 3 && /\d\d:\d\d.*\d+\.\d+ °C/.test(tip().map(e => e.textContent).join(' ')), 'hovering shows time and value, a line and one dot', tip().map(e => e.textContent));
hover($(c, 'svg'), 100 + 200 * .45); await sleep();
ok(!tip().length, 'nothing over a gap');
hover($(c, 'svg'), 290); await sleep(); c.remove();
ok(!tip().length, 'a card that leaves takes its read-out along');
document.body.append(c);

// --- a period from another card
const from = NOW - 3 * 36e5, to = NOW - 36e5;
const hp = hassOf({'sensor.p': [5, 'W', 'power', 'Power']}, {lang: 'de', ws: m => ({'sensor.p': [{lu: from / 1e3, s: '100'}, {lu: from / 1e3 + 3600, s: '900'}, {lu: from / 1e3 + 3660, s: '100'}]})});
const p = card(T, {entity: 'sensor.p', period_event: 'job', limits: {min: 0}}, hp); await sleep();
ok(hp.calls.length === 0 && text($(p, '.v')) === '–', 'no period yet: no request');
event('job', {start: from, end: to}); await sleep();
ok(hp.calls.length === 1 && Date.parse(hp.calls[0].start_time) === from && Date.parse(hp.calls[0].end_time) === to + 6e4, 'the period is requested once');
ok(/^Ø 1\d\d W · Spitze 900 W$/.test(text($(p, '.v'))), 'the header has its average and its true peak', text($(p, '.v')));
at(NOW + 2e6); p._render(); await sleep();
ok(hp.calls.length === 1, 'a period that is over is not fetched again');
event('job', {start: new Date(from + 6e4).toISOString(), end: null}); await sleep();
ok(hp.calls.length === 2 && !hp.calls[1].end_time, 'a running period, given as text');
const late = card(T, {entity: 'sensor.p', period_event: 'job'}, hp);
ok($(late, '.l'), 'a card added later knows the period');
at(NOW);

// --- configuration errors, in the language of the page
for (const [cfg, re] of [[{}, /entity/], [{entity: 'nope'}, /nope/], [{entities: []}, /entity/], [{entity: ID, hours_to_show: 'x'}, /hours_to_show/], [{entity: ID, height: 5}, /height/],
  [{entity: ID, scale: 'foo'}, /temperature, humidity/], [{entity: ID, scale: [{value: 1, color: 'red'}]}, /scale/], [{entity: ID, color: 'red;}'}, /red/], [{entity: ID, limits: {min: '0'}}, /limits/], [{entity: ID, tap_action: 'x'}, /tap_action/]])
  ok(re.test(throws(() => document.createElement(T).setConfig(cfg)) || ''), `refused: ${JSON.stringify(cfg)}`);
const C = customElements.get(T), form = C.getConfigForm(), names = form.schema.flatMap(s => (s.schema ? [s, ...s.schema.flatMap(x => x.schema || [x])] : [s])).filter(s => s.name);
ok(names.every(s => form.computeLabel(s) && !/^f_/.test(form.computeLabel(s))), 'every field of the editor has a label');
ok(throws(() => form.assertConfig({entities: []})) && !throws(() => form.assertConfig({entity: ID})), 'the editor leaves YAML-only options alone');
ok(C.getStubConfig(h).entity === ID, 'the card picker offers a temperature');
ok(Object.keys(X.TEXT.en).sort().join() === Object.keys(X.TEXT.de).sort().join(), 'both languages have the same texts');
done('test-graph');

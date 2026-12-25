// The design rules of this family of cards (dash-popup, power-meter-cards, spark-graph-card, ...) that can be read off the source:
// one type scale, colours from the theme, clickable things that light up, nothing nudged into place by pixels.
// The same file in every repository; what one card does differently on purpose stands in EXCEPT below, with the reason.
import fs from 'fs';

const EXCEPT = {
  'dash-popup': {sizes: [20], figures: true, redraw: true},   // the title of a pop-up, as in Home Assistant's dialogs; it shows what others hand it
                                                          // and patches its parts one by one (tests/test-box.mjs)
  'weather-outlook-card': {sizes: [20]},                  // the large header
  'spark-graph-card': {hover: ['.tap']},                  // the pointer brings up the read-out instead
};
const ROOT = [new URL('../', import.meta.url), new URL('../../', import.meta.url)].find(u => fs.existsSync(new URL('package.json', u))), name = JSON.parse(fs.readFileSync(new URL('package.json', ROOT), 'utf8')).name;
const file = [`${name}.js`, 'custom_components/caldav_reminders/www/caldav-reminders-card.js'].map(f => new URL(f, ROOT)).find(f => fs.existsSync(f));
const src = fs.readFileSync(file, 'utf8').replace(/(^|\s)\/\/ .*$/gm, '$1').replace(/\/\*[\s\S]*?\*\//g, ''), except = EXCEPT[name] || {};
let failed = 0, passed = 0;
// seen: how many things were looked at; none is a failure, because then the check proves nothing
const rule = (what, seen, bad) => { const ok = seen > 0 && !bad.length; ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${what} (${seen} checked)${ok ? '' : `\n     ${seen ? [...new Set(bad)].join('\n     ') : 'nothing to look at'}`}`); };

// every CSS rule in the file: [selector, declarations]; ${...} counts as text
const css = [...src.replace(/\$\{[^{}]*\}/g, 'X').matchAll(/([^{}`;]+)\{(\s*(?:[a-z-]+|--[\w-]+)\s*:[^{}]*)\}/g)].map(m => [m[1].replace(/\s+/g, ' ').trim(), m[2]]).filter(([s]) => /^[.:#[*a-z]/i.test(s) && !/[=()]\s*$|=>|\bfunction\b|^(const|let|return)\b/.test(s));

{ const scale = [11, 12, 13, 14, 16, 18, 24, 30, 34, 40, 44, 56, ...(except.sizes || [])], F = [...src.matchAll(/font(?:-size:\s*|:[^;"'`{}]*?)(\d+(?:\.\d+)?)px/g)].map(m => +m[1]);
  rule('type scale: text 11 to 18 px, figures 24 to 56 px', F.length, F.filter(f => !scale.includes(f)).map(f => `${f} px`)); }

{ const ha = ['--primary-text-color', '--secondary-text-color', '--primary-color', '--card-background-color', '--divider-color'], V = [...src.matchAll(/var\((--[\w-]+)\)/g)].map(m => m[1]);
  rule("a variable that a theme may not have comes with a default", V.length, V.filter(v => !ha.includes(v) && !new RegExp(`${v}['"\`]?\\s*[:,]`).test(src))); }

{ const state = css.filter(([s, d]) => /\.(warn|warning|bad|error|err|crit|off|offline|ok|success)\b/.test(s) && /(^|[;\s])(color|background|background-color|border-color)\s*:/.test(d)), bare = d => { for (let last; last !== d;) { last = d; d = d.replace(/var\(--[\w-]+(?:,[^()]*)?\)/g, ''); } return d; };
  const says = [...src.matchAll(/\b(RED|AMBER|ORANGE|GREEN)\s*=\s*(['"`])(.*?)\2/g)].map(m => [m[1], m[3]]);
  rule('warnings, errors and "all right" take their colour from the theme', state.length + says.length + (src.match(/--(error|warning|success)-color/g) || []).length || 1, [...state.filter(([, d]) => /#[0-9a-f]{3,8}\b|rgba?\(\d/i.test(bare(d))).map(([s, d]) => `${s} { ${d.trim()} }`), ...says.filter(([, v]) => !v.startsWith('var(--')).map(([k, v]) => `${k} = ${v}`)]); }

rule('nothing is moved into place by pixels', css.length, css.flatMap(([s, d]) => (d.match(/vertical-align:\s*-?[\d.]+(px|em)|(?<![\w-])margin-top:\s*-[\d.]+(px|em)|translateY\(-?[\d.]+px\)/g) || []).concat(/position:\s*relative/.test(d) ? d.match(/(?<![\w-])top:\s*-?[\d.]+px/g) || [] : []).map(x => `${s}: ${x}`)));
rule('lines are borders, never boxes of 1 px (they get 1 or 2 px thick with zoom)', css.length, css.filter(([, d]) => /(?<![\w-])height:\s*1px/.test(d) && /background/.test(d)).map(x => x[0]));

{ const lit = css.filter(([s]) => s.includes(':hover')).map(x => x[0]).join(' '), hand = css.filter(([s, d]) => /cursor:\s*(pointer|zoom-in)/.test(d) && !s.includes(':hover')).flatMap(([s]) => s.split(',').map(x => x.trim())).filter(s => !(except.hover || []).includes(s));
  const known = s => (s.split(' ').at(-1).match(/\.[\w-]+|\[[\w-]+|^[a-z]+/g) || []).some(t => lit.includes(t));
  rule('what shows the hand lights up under the pointer', hand.length + (except.hover || []).length, hand.filter(s => !known(s))); }

{ const L = css.filter(([, d]) => /letter-spacing:/.test(d) && !/letter-spacing:\s*(0|normal)/.test(d)); if (L.length) rule('labels are one kind: capitals, bold, one spacing', L.length, [...L.filter(([, d]) => !/text-transform:\s*uppercase/.test(d)).map(([s]) => `${s}: no capitals`), ...(new Set(L.map(([, d]) => /letter-spacing:\s*([^;]+)/.exec(d)[1].trim())).size > 1 ? L.map(([s, d]) => `${s}: ${/letter-spacing:\s*([^;]+)/.exec(d)[1]}`) : [])]); }
if (!except.figures) rule('figures keep their width while they change', 1, /tabular-nums/.test(src) ? [] : ['no font-variant-numeric:tabular-nums']);
if (!except.redraw) rule('a redraw changes only what differs, so nothing blinks', 1, /\bmorph\(|\bpatch\(|same\(/.test(src) ? [] : ['the card builds itself anew']);

console.log(`test-design: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;

// The visual editor: every option of the README, both languages, and nothing changes that you did not change
import {hassOf, ok, done} from './setup.mjs';
import {open, check, documented, same} from './editor-check.mjs';
const A = 'sensor.a', B = 'sensor.b', tag = 'spark-graph-card', type = `custom:${tag}`, hass = hassOf({[A]: [21, '°C', 'temperature', 'A'], [B]: [50, '%', 'humidity', 'B']});
const names = await check(ok, [{tag, config: {type, entity: A, name: 'N', hours_to_show: 12, height: 40, scale: 'temperature', limits: {min: 0, max: 30}, header: false, frame: false, tap_action: {action: 'none'}, period_event: 'my-period'}},
  {tag, config: {type, entity: A, scale: [{value: 1, color: '#ff0000'}, {value: 5, color: 'green'}]}}, {tag, config: {type, entity: A, scale: false, color: 'red'}}, {tag, config: {type, entity: A, color: '#123456'}},
  {tag, config: {type, name: 'N', entities: [A, {entity: B, name: 'B', color: 'red', scale: 'humidity'}, {entity: B, scale: [{value: 1, color: 'red'}, {value: 2, color: 'blue'}]}]}}], hass);
ok(!documented().some(n => !names.has(n)), 'the editor has every option of the README', documented().filter(n => !names.has(n)));

let e = await open(tag, {type, entity: A, limits: {min: 0}}, hass);
ok(same(e.set('max', 30), {type, entity: A, limits: {min: 0, max: 30}}), 'an axis limit beside the other one');
e.close();
done('test-editor');

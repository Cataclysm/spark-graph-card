# Spark Graph Card

A small history graph for Home Assistant dashboards that colours its line by the measured value: green at a comfortable
temperature, blue when it is cold, red when it is hot. Humidity, CO₂, VOC, light, power and mains voltage have scales of
their own, chosen by the kind of sensor. No thresholds to set up.

<img src="images/graphs-dark.png" alt="Six graphs in a dark theme: two temperatures, humidity, CO₂ with the hover read-out, power and light, each line coloured by its value" width="800">

<details><summary>Light theme</summary>

<img src="images/graphs-light.png" alt="The same six graphs in a light theme" width="800">
</details>

<sub>The previews use made-up data.</sub>

- Always fills its box, also when the layout changes. Gaps in the data stay gaps.
- Hover the line for time and value, click it for the entity's details.
- Quiet: the axis has round ends and keeps still while values move a little.
- Light on the recorder: graphs that draw together share one request, later only the news is fetched, and a reloaded page
  draws at once from the browser's storage.
- Works as a card of its own or as a bare line inside another card.
- Visual editor for every option, your theme, your number and time format. English and German texts built in.
- One JavaScript file, no build step, no dependencies.

<!-- ha-marketplace:exclude-start -->
## Installation

[![Open your Home Assistant instance and open a repository in the Marketplace.](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=Cataclysm&repository=spark-graph-card&category=plugin)

### Marketplace (Home Assistant 2026.11 and later)

1. Click the button above, or go to **Settings** → **Marketplace** → **Add from link**, enter
   `Cataclysm/spark-graph-card` and select **Add**.
2. Install **Spark Graph Card**, then reload the browser.

The Marketplace adds the dashboard resource for you. On older Home Assistant versions with HACS, add the repository
under HACS → ⋮ → **Custom repositories** with type **Dashboard**.

### Manual

1. Copy `spark-graph-card.js` to `/config/www/spark-graph-card.js`.
2. Settings → Dashboards → ⋮ → **Resources** → add `/local/spark-graph-card.js` as **JavaScript module**.
3. Reload the browser.
<!-- ha-marketplace:exclude-end -->

## Use

```yaml
type: custom:spark-graph-card
entity: sensor.living_room_temperature
```

| Option | Default | Description |
| --- | --- | --- |
| `entity` | required | The sensor to draw. Any entity with a number as its state works. |
| `entities` | | Several lines in one graph, instead of `entity`. See below. |
| `name` | the entity's name | Text at the left of the header. |
| `hours_to_show` | `24` | Hours the graph covers (0.5 to 8760). It can't go back further than your recorder keeps history, 10 days by default. |
| `height` | `56` | Height of the graph in pixels, without the header. With a fixed number of rows in a sections view, the graph fills them instead. |
| `scale` | `auto` | How the line is coloured by value, see below. `false` turns it off. |
| `color` | the theme's primary colour | Colour of a line without a scale. If you set a colour and no `scale`, the line keeps that colour. |
| `limits` | | `min` and `max`: values the axis always includes. It still grows when a value goes beyond them. |
| `header` | `true` | `false` hides name and value. |
| `frame` | `true` | `false` removes background, border and padding, for a graph inside another card. |
| `tap_action` | `more-info` | Any [Home Assistant action](https://www.home-assistant.io/dashboards/actions/). With `none`, a click goes to the card around it. |
| `period_event` | | Show a period that another card announces, see below. |

### Colour scales

`auto` picks the scale by the sensor's device class and unit. You can also name one:

| `scale` | Used for | Green | Other colours |
| --- | --- | --- | --- |
| `temperature` | °C, °F, K | 20 to 22 °C | blue when colder, yellow to red when warmer |
| `humidity` | device class humidity | 40 to 60 % | orange when dry, blue to violet when damp |
| `co2` | device class carbon dioxide | up to 800 ppm | yellow at 1000, orange at 1400, red from 2000 ppm |
| `voc` | volatile organic compounds, ppb | up to 220 ppb | yellow at 660, orange at 1000, red from 2200 ppb |
| `illuminance` | lx | | indigo in the dark, orange, yellow, bright in daylight |
| `power` | mW, W, kW, MW, also mA and A | 100 W | grey when idle, yellow at 300, orange at 800, red from 1600 W |
| `voltage` | mains voltage, 230 V or 120 V | within 3 % | yellow at 5 %, red at 10 %, grey when switched off |

Room scales suit rooms. For a freezer or an oven, use a scale of your own (in the sensor's unit, blended in between):

```yaml
type: custom:spark-graph-card
entity: sensor.freezer_temperature
scale:
  - value: -20
    color: "#4fc3f7"
  - value: -15
    color: "#ffca28"
  - value: -10
    color: "#ff5252"
```

Currents are coloured as the load they mean at 230 V.

### Several lines

Each entry is an entity id, or has its own `name`, `color` and `scale`. The lines share one axis, so use sensors with the
same unit.

```yaml
type: custom:spark-graph-card
name: Temperature
entities:
  - entity: sensor.living_room_temperature
    name: Inside
    color: "#ffb74d"
  - entity: sensor.outside_temperature
    name: Outside
    color: "#4fc3f7"
```

### Inside another card

For cards that can hold others, such as button-card's custom fields:

```yaml
type: custom:spark-graph-card
entity: sensor.living_room_temperature
header: false
frame: false
height: 30
```

### A period from another card

With `period_event: <name>` the graph shows the period of the last window event with that name, whose `detail` has `start`
and `end` (milliseconds or ISO text; without `end` the period is still running). The header then shows the average and the
peak. This follows the print job that [Bambu Print Cards](https://github.com/Cataclysm/bambu-print-cards) has on show:

```yaml
type: custom:spark-graph-card
entity: sensor.printer_plug_power
period_event: bambu-print-job
limits:
  min: 0
```

## CSS variables

| Variable | Default | Description |
| --- | --- | --- |
| `--spark-graph-color` | `--primary-color` | Colour of a single line without a scale and without `color`. |
| `--spark-graph-height` | the option `height` | Height of the graphs, for a card that sizes the graphs inside it. |

Several lines without a `color` use Home Assistant's `--graph-color-1`, `--graph-color-2` and so on.

## For other cards

`window.SparkGraphCard` has two helpers:

- `colorOf(stateObj, scale = 'auto', dark = true)` returns a function that turns a value into its CSS colour, or `null` when
  no scale fits. Use it to show a number in the colour its graph has.
- `points(entityId, hours = 24)` returns the history a graph on the page has loaded, as `[ms, value]`; `null` marks a gap.

## Development

```sh
npm install
npm test
```

The tests run the card in [jsdom](https://github.com/jsdom/jsdom) with a fake Home Assistant and a fixed date.

`tests/test-design.mjs` checks the design rules these cards share with the other Cataclysm cards: one type scale, colours from
the theme with a default, clickable things that light up under the pointer, nothing nudged into place by pixels.

## Licence

[MIT](LICENSE)

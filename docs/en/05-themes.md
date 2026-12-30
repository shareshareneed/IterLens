# Themes and colors

In Appearance, choose a labeled sidebar, transparent header, expanding tabs, right rail or title rail. Icons reveal labels on hover and keyboard focus. Title rail moves the recent-run range or the chart window next to the heading. Below 960 pixels navigation adapts automatically. The desktop preference returns on wider screens.

Use the plus button to start a comparison with at least two runs. Confirm to replace the local selection or press Escape to cancel. Download exports the last 24 hours as a Markdown report. The navigation preference is local to this browser and independent of theme JSON.

## Choose a preset

Open Appearance in the header. Choose light or dark mode and select a chart thumbnail. The preview shows run colors, levels and status icons. All 14 presets support both modes. Aurora, Mono, Solar and High contrast are also available.

| Preset | Suggested mode | Colors | Config key |
| --- | --- | --- | --- |
| Grove | Dark / Light | Black and bright green / mist and forest green | `grove` |
| Flare | Dark / Light | Slate and orange / warm white and burnt orange | `flare` |
| Volt | Dark / Light | Charcoal and lime / light gray and fluorescent yellow | `volt` |
| Vector | Dark / Light | Ink green and lime / silver and multicolor highlights | `vector` |
| Alloy | Light | Cool white, silver and red | `alloy` |
| Frost | Light | Ice white, gray blue and lemon | `frost` |
| Tide | Dark | Navy, sky blue and lavender | `tide` |
| Clay | Light | Warm white, terracotta and teal | `clay` |
| Iris | Dark | Ink, violet and amber | `iris` |
| Glacier | Light | Ice gray, blue and pink | `glacier` |

On Overview, select a GPU to jump to its server. Average utilization only includes GPUs with readings from visible online servers. A dash indicates a missing reading. Low load does not guarantee availability.

Choosing a preset keeps the current mode. This browser remembers edits for each preset and mode separately. Resetting a preset keeps pinned run colors.

## Edit colors

Every interface color uses design tokens: surfaces, borders, text, accent, states, eight chart colors and tooltips. Color pickers preview immediately without reloading or downloading chart data.

Run IDs map to stable colors. Per-Run overrides apply across pages. The color-blind-friendly palette changes only the eight chart colors, not observations.

The curriculum page assigns distinct colors to LV0–LV9. Each level keeps its color across terrains and charts as new levels arrive. Custom chart colors 1–8 override LV0–LV7 respectively. Hover over a band to highlight its level and value in the tooltip. Click a legend item to hide or restore a band. Select “Show raw counts” to switch the history from percentages to sample counts. The bars always show counts from the latest snapshot.

## Import and export

Export the current theme as JSON and import it in another browser. Version, fields and hex colors are validated; arbitrary CSS is not accepted. Reset restores the current preset.

Contrast feedback checks a 4.5:1 text/background threshold without blocking customization. It is not a full accessibility certification and cannot guarantee AA for arbitrary custom colors.

## Configure defaults

```yaml
ui:
  default_theme:
    preset: aurora
    mode: dark
  language: en
```

Defaults apply only when no local browser preference exists. Saved theme and language choices take precedence.

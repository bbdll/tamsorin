# Tamsorin

Tamsorin is a local editor for flowcharts and simple diagrams. Shapes, arrows, and labels stay on your machine. Open `index.html` in a browser, or serve the folder.

## Run

Open `index.html` directly, or from this folder:

```bash
python3 -m http.server 47821
```

Then visit `http://127.0.0.1:47821/`. No install step. No network calls after the files load.

`?demo=1` loads the sample flowchart with one decision selected. `?selftest=1` runs geometry and document checks and sets the page title to `SELFTEST PASS` or `SELFTEST FAIL`.

## Features

- Infinite canvas, pan, zoom, fit, optional dot grid
- Shape palette: rectangle, rounded rectangle, diamond, ellipse, parallelogram, cylinder, document, note, text
- Select, marquee, Shift-click, move, resize
- Elbow and straight connectors that stay attached when shapes move
- Arrow heads, connector labels, reconnect endpoints
- Inline text, font size, bold, alignment
- Snap to grid, alignment guides, align and distribute
- Monochrome fill, stroke weight, dashed or solid
- Undo, redo, copy, paste, duplicate, delete, z-order, group
- Save and load JSON, autosave in localStorage
- Export PNG at 1x or 2x, and SVG
- Starter templates: flowchart, simple architecture, decision tree

The first visit opens a filled print-job flowchart so the canvas is not empty.

## Controls

| Action | Input |
| --- | --- |
| Pan | Space + drag, or middle mouse |
| Zoom | Wheel, pinch, ⌘/Ctrl + or − |
| Fit | ⌘/Ctrl 0 |
| Place | Drag from the palette, or click a shape then click the canvas |
| Connect | Drag from an edge dot to another shape |
| Edit text | Double-click, or Enter on a selected shape |
| Multi-select | Marquee, or Shift-click |
| Undo / redo | ⌘/Ctrl Z, Shift ⌘/Ctrl Z |
| Copy, paste, duplicate | ⌘/Ctrl C, V, D |
| Group | ⌘/Ctrl G, Shift ⌘/Ctrl G |
| Delete | Backspace or Delete |
| Shortcuts overlay | ? |

## Tech notes

Vanilla HTML, CSS, and JavaScript. Diagram data is JSON. Rendering uses SVG. Autosave writes `tamsorin-doc` in localStorage. System fonts only. Rotate and minimap are omitted.

## License

MIT. See [LICENSE](LICENSE).

Part of my [portfolio](https://github.com/bbdll/portfolio).

/* Tamsorin editor: canvas, tools, inspector, files. */
(function () {
  const G = window.TamsorinGeom;
  const D = window.TamsorinDoc;
  const STORE = "tamsorin-doc";
  const MIN_ZOOM = 0.2;
  const MAX_ZOOM = 4;
  const HANDLE = 8;

  const stage = document.getElementById("stage");
  const wrap = document.getElementById("canvas-wrap");
  const inspector = document.getElementById("inspector");
  const paletteEl = document.getElementById("palette");
  const editor = document.getElementById("text-editor");
  const fileOpen = document.getElementById("file-open");
  const measureCanvas = document.createElement("canvas");
  const measureCtx = measureCanvas.getContext("2d");

  const params = new URLSearchParams(location.search);
  const demo = params.get("demo") === "1";
  const selftest = params.get("selftest") === "1";

  const state = {
    doc: D.flowchart(),
    selection: new Set(),
    placeType: null,
    panX: 40,
    panY: 24,
    zoom: 1,
    grid: true,
    snap: true,
    space: false,
    guides: [],
    hoverShape: null,
    drag: null,
    clipboard: null,
    undo: [],
    redo: [],
    editing: null,
    demoGuides: false,
  };

  const PALETTE = [
    { type: "rect", label: "Rectangle" },
    { type: "round", label: "Rounded" },
    { type: "diamond", label: "Decision" },
    { type: "ellipse", label: "Ellipse" },
    { type: "parallelogram", label: "Input" },
    { type: "cylinder", label: "Database" },
    { type: "document", label: "Document" },
    { type: "note", label: "Note" },
    { type: "text", label: "Text" },
  ];

  function $(id) {
    return document.getElementById(id);
  }

  function measure(text, size, bold) {
    measureCtx.font = (bold ? "600 " : "400 ") + size + "px system-ui, sans-serif";
    return measureCtx.measureText(text).width;
  }

  function snapshot() {
    return D.serialize(state.doc);
  }

  function commit() {
    state.undo.push(snapshot());
    if (state.undo.length > 80) state.undo.shift();
    state.redo = [];
    autosave();
  }

  function restore(json) {
    state.doc = D.parse(json);
    pruneSelection();
    render();
    autosave();
  }

  function undo() {
    if (state.undo.length < 2) return;
    state.redo.push(state.undo.pop());
    restore(state.undo[state.undo.length - 1]);
  }

  function redo() {
    if (!state.redo.length) return;
    const json = state.redo.pop();
    state.undo.push(json);
    restore(json);
  }

  function autosave() {
    if (demo || selftest) return;
    try {
      localStorage.setItem(STORE, snapshot());
    } catch (err) {
      $("status-msg").textContent = "Autosave failed";
    }
  }

  function pruneSelection() {
    const ids = new Set(state.doc.shapes.map((s) => s.id).concat(state.doc.connectors.map((c) => c.id)));
    for (const id of Array.from(state.selection)) {
      if (!ids.has(id)) state.selection.delete(id);
    }
  }

  function selectedShapes() {
    return state.doc.shapes.filter((s) => state.selection.has(s.id));
  }

  function selectedConnectors() {
    return state.doc.connectors.filter((c) => state.selection.has(c.id));
  }

  function expandGroup(id) {
    const s = D.shapeById(state.doc, id);
    if (!s || !s.groupId) return [id];
    return state.doc.shapes.filter((x) => x.groupId === s.groupId).map((x) => x.id);
  }

  function screenToWorld(sx, sy) {
    const r = wrap.getBoundingClientRect();
    return {
      x: (sx - r.left - state.panX) / state.zoom,
      y: (sy - r.top - state.panY) / state.zoom,
    };
  }

  function worldToScreen(x, y) {
    return { x: x * state.zoom + state.panX, y: y * state.zoom + state.panY };
  }

  function setZoom(next, cx, cy) {
    const r = wrap.getBoundingClientRect();
    const px = cx == null ? r.width / 2 : cx - r.left;
    const py = cy == null ? r.height / 2 : cy - r.top;
    const world = { x: (px - state.panX) / state.zoom, y: (py - state.panY) / state.zoom };
    state.zoom = G.clamp(next, MIN_ZOOM, MAX_ZOOM);
    state.panX = px - world.x * state.zoom;
    state.panY = py - world.y * state.zoom;
    render();
  }

  function fit() {
    const r = wrap.getBoundingClientRect();
    const items = state.doc.shapes;
    const b = items.length ? G.unionBounds(items) : { x: 0, y: 0, w: 400, h: 300 };
    const pad = 48;
    const zx = (r.width - pad * 2) / Math.max(b.w, 1);
    const zy = (r.height - pad * 2) / Math.max(b.h, 1);
    state.zoom = G.clamp(Math.min(zx, zy), MIN_ZOOM, 1.4);
    state.panX = (r.width - b.w * state.zoom) / 2 - b.x * state.zoom;
    state.panY = (r.height - b.h * state.zoom) / 2 - b.y * state.zoom;
    render();
  }

  function svgEl(name, attrs) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", name);
    if (attrs) {
      for (const k of Object.keys(attrs)) el.setAttribute(k, attrs[k]);
    }
    return el;
  }

  function shapePath(s) {
    const { x, y, w, h } = s;
    if (s.type === "rect" || s.type === "text") {
      return { tag: "rect", attrs: { x, y, width: w, height: h } };
    }
    if (s.type === "round") {
      return { tag: "rect", attrs: { x, y, width: w, height: h, rx: 10, ry: 10 } };
    }
    if (s.type === "ellipse") {
      return { tag: "ellipse", attrs: { cx: x + w / 2, cy: y + h / 2, rx: w / 2, ry: h / 2 } };
    }
    if (s.type === "diamond") {
      return {
        tag: "polygon",
        attrs: { points: [x + w / 2, y, x + w, y + h / 2, x + w / 2, y + h, x, y + h / 2].join(" ") },
      };
    }
    if (s.type === "parallelogram") {
      const pts = G.parallelogramPts(s).map((p) => p.x + "," + p.y).join(" ");
      return { tag: "polygon", attrs: { points: pts } };
    }
    if (s.type === "cylinder") {
      const ry = Math.min(12, h * 0.18);
      const d =
        "M " + x + " " + (y + ry) +
        " A " + w / 2 + " " + ry + " 0 0 1 " + (x + w) + " " + (y + ry) +
        " L " + (x + w) + " " + (y + h - ry) +
        " A " + w / 2 + " " + ry + " 0 0 1 " + x + " " + (y + h - ry) +
        " Z M " + x + " " + (y + ry) +
        " A " + w / 2 + " " + ry + " 0 0 0 " + (x + w) + " " + (y + ry);
      return { tag: "path", attrs: { d } };
    }
    if (s.type === "document") {
      const d =
        "M " + x + " " + y +
        " H " + (x + w) +
        " V " + (y + h - 12) +
        " Q " + (x + w * 0.75) + " " + (y + h + 4) + " " + (x + w * 0.5) + " " + (y + h - 8) +
        " Q " + (x + w * 0.25) + " " + (y + h - 20) + " " + x + " " + (y + h - 10) +
        " Z";
      return { tag: "path", attrs: { d } };
    }
    if (s.type === "note") {
      const f = 14;
      const d =
        "M " + x + " " + y +
        " H " + (x + w - f) +
        " L " + (x + w) + " " + (y + f) +
        " V " + (y + h) +
        " H " + x +
        " Z M " + (x + w - f) + " " + y +
        " V " + (y + f) +
        " H " + (x + w);
      return { tag: "path", attrs: { d } };
    }
    return { tag: "rect", attrs: { x, y, width: w, height: h } };
  }

  function markerId(kind, color) {
    return "m-" + kind + "-" + color.replace("#", "");
  }

  function addMarkers(defs) {
    const colors = ["#ffffff", "#000000", "#8a8a8a"];
    for (const color of colors) {
      const arrow = svgEl("marker", {
        id: markerId("arrow", color),
        viewBox: "0 0 10 10",
        refX: "9",
        refY: "5",
        markerWidth: "8",
        markerHeight: "8",
        orient: "auto-start-reverse",
      });
      arrow.appendChild(svgEl("path", { d: "M 0 0 L 10 5 L 0 10 Z", fill: color }));
      defs.appendChild(arrow);

      const open = svgEl("marker", {
        id: markerId("open", color),
        viewBox: "0 0 10 10",
        refX: "9",
        refY: "5",
        markerWidth: "8",
        markerHeight: "8",
        orient: "auto-start-reverse",
      });
      open.appendChild(svgEl("path", { d: "M 0 0 L 10 5 L 0 10", fill: "none", stroke: color, "stroke-width": "1.4" }));
      defs.appendChild(open);

      const diamond = svgEl("marker", {
        id: markerId("diamond", color),
        viewBox: "0 0 12 12",
        refX: "11",
        refY: "6",
        markerWidth: "9",
        markerHeight: "9",
        orient: "auto-start-reverse",
      });
      diamond.appendChild(svgEl("path", { d: "M 1 6 L 6 1 L 11 6 L 6 11 Z", fill: color }));
      defs.appendChild(diamond);
    }
  }

  function drawShape(parent, s, selected) {
    const g = svgEl("g", { "data-id": s.id, class: "shape" });
    const spec = shapePath(s);
    const body = svgEl(spec.tag, spec.attrs);
    const fill = s.fill === "none" ? "none" : s.fill;
    body.setAttribute("fill", fill);
    body.setAttribute("stroke", s.stroke === "none" ? "none" : s.stroke);
    body.setAttribute("stroke-width", String(s.strokeWidth || 1.5));
    if (s.dashed) body.setAttribute("stroke-dasharray", "5 4");
    g.appendChild(body);

    if (s.text) {
      const pad = s.type === "diamond" ? s.w * 0.22 : 10;
      const maxW = Math.max(20, s.w - pad * 2);
      const lines = G.wrapLines(s.text, maxW, (t) => measure(t, s.fontSize, s.bold));
      const lh = s.fontSize * 1.25;
      const total = lines.length * lh;
      let ty = s.y + s.h / 2 - total / 2 + s.fontSize * 0.85;
      if (s.type === "cylinder") ty += 4;
      const text = svgEl("text", {
        fill: s.textColor || "#ffffff",
        "font-size": String(s.fontSize),
        "font-weight": s.bold ? "600" : "400",
        "font-family": "system-ui, sans-serif",
        "text-anchor": s.align === "left" ? "start" : s.align === "right" ? "end" : "middle",
      });
      const tx = s.align === "left" ? s.x + pad : s.align === "right" ? s.x + s.w - pad : s.x + s.w / 2;
      for (const line of lines) {
        const tspan = svgEl("tspan", { x: String(tx), y: String(ty) });
        tspan.textContent = line;
        text.appendChild(tspan);
        ty += lh;
      }
      g.appendChild(text);
    }

    if (selected) {
      const b = G.bounds(s);
      g.appendChild(
        svgEl("rect", {
          x: b.x - 3,
          y: b.y - 3,
          width: b.w + 6,
          height: b.h + 6,
          fill: "none",
          stroke: "#ffffff",
          "stroke-width": "1",
          "stroke-dasharray": "2 2",
          "pointer-events": "none",
        })
      );
    }
    parent.appendChild(g);
  }

  function drawConnector(parent, c, selected) {
    const pts = D.connectorPath(state.doc, c);
    const d = pts.map((p, i) => (i ? "L " : "M ") + p.x + " " + p.y).join(" ");
    const path = svgEl("path", {
      d,
      fill: "none",
      stroke: c.stroke || "#ffffff",
      "stroke-width": String(c.strokeWidth || 1.5),
      "data-id": c.id,
    });
    if (c.dashed) path.setAttribute("stroke-dasharray", "5 4");
    if (c.startHead && c.startHead !== "none") path.setAttribute("marker-start", "url(#" + markerId(c.startHead, c.stroke || "#ffffff") + ")");
    if (c.endHead && c.endHead !== "none") path.setAttribute("marker-end", "url(#" + markerId(c.endHead, c.stroke || "#ffffff") + ")");
    if (selected) path.setAttribute("stroke-width", String((c.strokeWidth || 1.5) + 0.8));
    parent.appendChild(path);

    const hit = svgEl("path", {
      d,
      fill: "none",
      stroke: "transparent",
      "stroke-width": "12",
      "data-id": c.id,
    });
    parent.appendChild(hit);

    if (c.label) {
      const mid = G.polylineMid(pts);
      const tw = measure(c.label, 11, false) + 10;
      parent.appendChild(
        svgEl("rect", {
          x: mid.x - tw / 2,
          y: mid.y - 9,
          width: tw,
          height: 16,
          fill: "#050505",
        })
      );
      const t = svgEl("text", {
        x: mid.x,
        y: mid.y + 3,
        fill: "#ffffff",
        "font-size": "11",
        "font-family": "system-ui, sans-serif",
        "text-anchor": "middle",
      });
      t.textContent = c.label;
      parent.appendChild(t);
    }
  }

  function drawOverlay(parent) {
    const shapes = selectedShapes();
    if (shapes.length === 1) {
      const s = shapes[0];
      const handles = handlePoints(s);
      for (const h of handles) {
        const p = worldToScreen(h.x, h.y);
        parent.appendChild(
          svgEl("rect", {
            x: p.x - HANDLE / 2,
            y: p.y - HANDLE / 2,
            width: HANDLE,
            height: HANDLE,
            fill: "#000000",
            stroke: "#ffffff",
            "stroke-width": "1",
            "data-handle": h.id,
          })
        );
      }
    }

    const hover = state.hoverShape && D.shapeById(state.doc, state.hoverShape);
    const showAnchors = hover || (shapes.length === 1 ? shapes[0] : null);
    if (showAnchors) {
      const a = G.anchors(showAnchors);
      for (const side of G.ANCHORS) {
        const p = worldToScreen(a[side].x, a[side].y);
        parent.appendChild(
          svgEl("circle", {
            cx: p.x,
            cy: p.y,
            r: 4,
            fill: "#000000",
            stroke: "#ffffff",
            "stroke-width": "1.2",
            "data-anchor": side,
            "data-shape": showAnchors.id,
          })
        );
      }
    }

    for (const c of selectedConnectors()) {
      for (const end of ["from", "to"]) {
        const pt = D.endpointPoint(state.doc, c[end]);
        const p = worldToScreen(pt.x, pt.y);
        parent.appendChild(
          svgEl("circle", {
            cx: p.x,
            cy: p.y,
            r: 5,
            fill: "#ffffff",
            "data-reconnect": c.id,
            "data-end": end,
          })
        );
      }
    }

    const guides = state.guides.slice();
    if (state.demoGuides && shapes.length === 1) {
      const extra = G.collectAlign(shapes, state.doc.shapes.filter((s) => s.id !== shapes[0].id), 1.2);
      guides.push.apply(guides, extra.guides);
    }
    for (const g of guides) {
      if (g.type === "v") {
        const a = worldToScreen(g.x, g.y1);
        const b = worldToScreen(g.x, g.y2);
        parent.appendChild(svgEl("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: "#ffffff", "stroke-width": "1" }));
      } else {
        const a = worldToScreen(g.x1, g.y);
        const b = worldToScreen(g.x2, g.y);
        parent.appendChild(svgEl("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: "#ffffff", "stroke-width": "1" }));
      }
    }

    if (state.drag && state.drag.kind === "marquee") {
      const a = worldToScreen(state.drag.x1, state.drag.y1);
      const b = worldToScreen(state.drag.x2, state.drag.y2);
      parent.appendChild(
        svgEl("rect", {
          x: Math.min(a.x, b.x),
          y: Math.min(a.y, b.y),
          width: Math.abs(b.x - a.x),
          height: Math.abs(b.y - a.y),
          fill: "rgb(255 255 255 / 0.06)",
          stroke: "#ffffff",
          "stroke-width": "1",
        })
      );
    }

    if (state.drag && state.drag.kind === "connect") {
      const pts = state.drag.preview;
      if (pts && pts.length) {
        const d = pts
          .map((p, i) => {
            const s = worldToScreen(p.x, p.y);
            return (i ? "L " : "M ") + s.x + " " + s.y;
          })
          .join(" ");
        parent.appendChild(svgEl("path", { d, fill: "none", stroke: "#ffffff", "stroke-width": "1.5" }));
      }
    }
  }

  function handlePoints(s) {
    const b = G.bounds(s);
    return [
      { id: "nw", x: b.x, y: b.y },
      { id: "n", x: b.cx, y: b.y },
      { id: "ne", x: b.r, y: b.y },
      { id: "e", x: b.r, y: b.cy },
      { id: "se", x: b.r, y: b.b },
      { id: "s", x: b.cx, y: b.b },
      { id: "sw", x: b.x, y: b.b },
      { id: "w", x: b.x, y: b.cy },
    ];
  }

  function renderGrid() {
    if (!state.grid) {
      wrap.style.backgroundImage = "none";
      return;
    }
    const size = 16 * state.zoom;
    wrap.style.backgroundImage = "radial-gradient(circle, #2a2a2a 1px, transparent 1px)";
    wrap.style.backgroundSize = size + "px " + size + "px";
    wrap.style.backgroundPosition = state.panX + "px " + state.panY + "px";
  }

  function render(opts) {
    const skipInspector = opts && opts.skipInspector;
    const r = wrap.getBoundingClientRect();
    stage.setAttribute("viewBox", "0 0 " + r.width + " " + r.height);
    stage.setAttribute("width", String(r.width));
    stage.setAttribute("height", String(r.height));
    while (stage.firstChild) stage.removeChild(stage.firstChild);

    const defs = svgEl("defs");
    addMarkers(defs);
    stage.appendChild(defs);

    const world = svgEl("g", {
      transform: "translate(" + state.panX + " " + state.panY + ") scale(" + state.zoom + ")",
    });
    const items = D.sortedItems(state.doc);
    for (const it of items) {
      if (it.kind === "connector") drawConnector(world, it.item, state.selection.has(it.item.id));
      else drawShape(world, it.item, state.selection.has(it.item.id));
    }
    stage.appendChild(world);

    const overlay = svgEl("g", { id: "overlay" });
    drawOverlay(overlay);
    stage.appendChild(overlay);

    renderGrid();
    $("zoom-readout").textContent = Math.round(state.zoom * 100) + "%";
    if (document.activeElement !== $("doc-name")) $("doc-name").value = state.doc.name || "Untitled";
    $("status-count").textContent = state.doc.shapes.length + " shapes, " + state.doc.connectors.length + " connectors";
    $("status-grid").textContent = state.grid ? "on" : "off";
    $("status-snap").textContent = state.snap ? "on" : "off";
    const n = state.selection.size;
    $("status-sel").textContent = n ? n + " selected" : "Nothing selected";
    if (!skipInspector) renderInspector();
    syncPalette();
    if (state.editing) positionEditor();
  }

  function syncPalette() {
    for (const btn of paletteEl.querySelectorAll(".palette-item")) {
      btn.setAttribute("aria-pressed", btn.dataset.type === state.placeType ? "true" : "false");
    }
  }

  function paletteIcon(type) {
    const common = 'fill="#141414" stroke="#ffffff" stroke-width="1.4"';
    if (type === "rect") return '<svg viewBox="0 0 36 24"><rect x="4" y="5" width="28" height="14" ' + common + "/></svg>";
    if (type === "round") return '<svg viewBox="0 0 36 24"><rect x="4" y="5" width="28" height="14" rx="4" ' + common + "/></svg>";
    if (type === "diamond") return '<svg viewBox="0 0 36 24"><polygon points="18,3 33,12 18,21 3,12" ' + common + "/></svg>";
    if (type === "ellipse") return '<svg viewBox="0 0 36 24"><ellipse cx="18" cy="12" rx="14" ry="8" ' + common + "/></svg>";
    if (type === "parallelogram") return '<svg viewBox="0 0 36 24"><polygon points="9,5 33,5 27,19 3,19" ' + common + "/></svg>";
    if (type === "cylinder") return '<svg viewBox="0 0 36 24"><path d="M6 7a12 3.5 0 0 1 24 0v10a12 3.5 0 0 1-24 0Z" ' + common + '/><path d="M6 7a12 3.5 0 0 0 24 0" fill="none" stroke="#ffffff" stroke-width="1.4"/></svg>';
    if (type === "document") return '<svg viewBox="0 0 36 24"><path d="M6 4h24v13c-4 3-8-2-12 1s-8-2-12 1Z" ' + common + "/></svg>";
    if (type === "note") return '<svg viewBox="0 0 36 24"><path d="M7 4h16l6 6v10H7Z" ' + common + '/><path d="M23 4v6h6" fill="none" stroke="#ffffff" stroke-width="1.4"/></svg>';
    return '<svg viewBox="0 0 36 24"><text x="18" y="16" text-anchor="middle" fill="#ffffff" font-size="11" font-family="system-ui">Aa</text></svg>';
  }

  function buildPalette() {
    paletteEl.innerHTML = "";
    for (const item of PALETTE) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "palette-item";
      btn.dataset.type = item.type;
      btn.setAttribute("aria-pressed", "false");
      btn.innerHTML = paletteIcon(item.type) + "<span>" + item.label + "</span>";
      btn.addEventListener("click", () => {
        state.placeType = state.placeType === item.type ? null : item.type;
        syncPalette();
      });
      btn.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/plain", item.type);
        e.dataTransfer.effectAllowed = "copy";
      });
      btn.draggable = true;
      paletteEl.appendChild(btn);
    }
  }

  function fillKey(fill) {
    if (fill === "none") return "none";
    if (fill === "#ffffff") return "white";
    if (fill === "#2a2a2a") return "grey";
    return "black";
  }

  function renderInspector() {
    const shapes = selectedShapes();
    const conns = selectedConnectors();
    inspector.innerHTML = "";
    const label = document.createElement("p");
    label.className = "panel-label";
    label.textContent = "Inspector";
    inspector.appendChild(label);

    if (!shapes.length && !conns.length) {
      const p = document.createElement("p");
      p.className = "empty-inspect";
      p.textContent = "Select a shape or connector. Double-click text to edit it.";
      inspector.appendChild(p);
      addToggleRow();
      return;
    }

    if (shapes.length) {
      const s = shapes[0];
      inspector.appendChild(fieldText("Text", s.text, (v) => applyShapes((x) => { x.text = v; })));
      inspector.appendChild(swatchField("Fill", fillKey(s.fill), (key) => {
        const fill = key === "none" ? "none" : key === "white" ? "#ffffff" : key === "grey" ? "#2a2a2a" : "#000000";
        applyShapes((x) => {
          x.fill = fill;
          if (fill === "#ffffff") x.textColor = "#000000";
          if (fill !== "#ffffff" && x.textColor === "#000000") x.textColor = "#ffffff";
        });
      }));
      inspector.appendChild(chipField("Stroke", String(s.strokeWidth), ["1", "1.5", "2", "3"], (v) => {
        applyShapes((x) => { x.strokeWidth = Number(v); });
      }));
      inspector.appendChild(chipField("Line", s.dashed ? "dashed" : "solid", ["solid", "dashed"], (v) => {
        applyShapes((x) => { x.dashed = v === "dashed"; });
      }));
      inspector.appendChild(chipField("Font", String(s.fontSize), ["12", "13", "16", "20"], (v) => {
        applyShapes((x) => { x.fontSize = Number(v); });
      }));
      inspector.appendChild(chipField("Weight", s.bold ? "bold" : "regular", ["regular", "bold"], (v) => {
        applyShapes((x) => { x.bold = v === "bold"; });
      }));
      inspector.appendChild(chipField("Align", s.align, ["left", "center", "right"], (v) => {
        applyShapes((x) => { x.align = v; });
      }));
      inspector.appendChild(swatchField("Text colour", s.textColor === "#000000" ? "black" : "white", (key) => {
        applyShapes((x) => { x.textColor = key === "black" ? "#000000" : "#ffffff"; });
      }, true));
    }

    if (conns.length) {
      const c = conns[0];
      inspector.appendChild(fieldText("Label", c.label, (v) => applyConns((x) => { x.label = v; })));
      inspector.appendChild(chipField("Route", c.routing, ["elbow", "straight"], (v) => {
        applyConns((x) => { x.routing = v; });
      }));
      inspector.appendChild(chipField("Start", c.startHead, ["none", "arrow", "open", "diamond"], (v) => {
        applyConns((x) => { x.startHead = v; });
      }));
      inspector.appendChild(chipField("End", c.endHead, ["none", "arrow", "open", "diamond"], (v) => {
        applyConns((x) => { x.endHead = v; });
      }));
      inspector.appendChild(chipField("Line", c.dashed ? "dashed" : "solid", ["solid", "dashed"], (v) => {
        applyConns((x) => { x.dashed = v === "dashed"; });
      }));
    }

    if (shapes.length >= 2) {
      const p = document.createElement("p");
      p.className = "panel-label";
      p.textContent = "Align";
      inspector.appendChild(p);
      const grid = document.createElement("div");
      grid.className = "align-grid";
      [["left", "Left"], ["center", "Centre"], ["right", "Right"], ["top", "Top"], ["middle", "Middle"], ["bottom", "Bottom"]].forEach(([mode, name]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = name;
        b.addEventListener("click", () => {
          G.alignShapes(selectedShapes(), mode);
          commit();
          render();
        });
        grid.appendChild(b);
      });
      inspector.appendChild(grid);
      const dist = document.createElement("div");
      dist.className = "stack-btns";
      dist.style.marginTop = "8px";
      [["h", "Distribute H"], ["v", "Distribute V"]].forEach(([axis, name]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = name;
        b.addEventListener("click", () => {
          G.distributeShapes(selectedShapes(), axis);
          commit();
          render();
        });
        dist.appendChild(b);
      });
      inspector.appendChild(dist);
    }

    const zlabel = document.createElement("p");
    zlabel.className = "panel-label";
    zlabel.style.marginTop = "12px";
    zlabel.textContent = "Order";
    inspector.appendChild(zlabel);
    const zrow = document.createElement("div");
    zrow.className = "stack-btns";
    [["front", "Front"], ["back", "Back"], ["forward", "Forward"], ["backward", "Back one"]].forEach(([mode, name]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = name;
      b.addEventListener("click", () => zOrder(mode));
      zrow.appendChild(b);
    });
    inspector.appendChild(zrow);
    addToggleRow();
  }

  function addToggleRow() {
    const p = document.createElement("p");
    p.className = "panel-label";
    p.style.marginTop = "12px";
    p.textContent = "Canvas";
    inspector.appendChild(p);
    const row = document.createElement("div");
    row.className = "chips";
    [["grid", "Dot grid", state.grid], ["snap", "Snap", state.snap]].forEach(([key, name, on]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.textContent = name;
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.addEventListener("click", () => {
        if (key === "grid") state.grid = !state.grid;
        else state.snap = !state.snap;
        render();
      });
      row.appendChild(b);
    });
    inspector.appendChild(row);
  }

  function fieldText(name, value, onChange) {
    const wrapEl = document.createElement("div");
    wrapEl.className = "field";
    const lab = document.createElement("label");
    lab.textContent = name;
    const input = document.createElement("textarea");
    input.value = value || "";
    input.addEventListener("change", () => onChange(input.value));
    wrapEl.appendChild(lab);
    wrapEl.appendChild(input);
    return wrapEl;
  }

  function swatchField(name, current, onPick, textMode) {
    const wrapEl = document.createElement("div");
    wrapEl.className = "field";
    const lab = document.createElement("label");
    lab.textContent = name;
    const row = document.createElement("div");
    row.className = "swatches";
    const keys = textMode ? ["white", "black"] : ["black", "grey", "white", "none"];
    for (const key of keys) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "swatch";
      b.dataset.fill = key;
      b.setAttribute("aria-label", key);
      b.setAttribute("aria-pressed", key === current ? "true" : "false");
      b.addEventListener("click", () => onPick(key));
      row.appendChild(b);
    }
    wrapEl.appendChild(lab);
    wrapEl.appendChild(row);
    return wrapEl;
  }

  function chipField(name, current, options, onPick) {
    const wrapEl = document.createElement("div");
    wrapEl.className = "field";
    const lab = document.createElement("label");
    lab.textContent = name;
    const row = document.createElement("div");
    row.className = "chips";
    for (const opt of options) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.textContent = opt;
      b.setAttribute("aria-pressed", opt === current ? "true" : "false");
      b.addEventListener("click", () => onPick(opt));
      row.appendChild(b);
    }
    wrapEl.appendChild(lab);
    wrapEl.appendChild(row);
    return wrapEl;
  }

  function applyShapes(fn) {
    selectedShapes().forEach(fn);
    commit();
    render();
  }

  function applyConns(fn) {
    selectedConnectors().forEach(fn);
    commit();
    render();
  }

  function hitHandle(sx, sy) {
    const shapes = selectedShapes();
    if (shapes.length !== 1) return null;
    for (const h of handlePoints(shapes[0])) {
      const p = worldToScreen(h.x, h.y);
      if (Math.abs(sx - p.x) <= 7 && Math.abs(sy - p.y) <= 7) return h.id;
    }
    return null;
  }

  function hitAnchor(sx, sy) {
    const shape = (state.hoverShape && D.shapeById(state.doc, state.hoverShape)) || (selectedShapes().length === 1 ? selectedShapes()[0] : null);
    if (!shape) return null;
    const a = G.anchors(shape);
    for (const side of G.ANCHORS) {
      const p = worldToScreen(a[side].x, a[side].y);
      if (Math.hypot(sx - p.x, sy - p.y) <= 8) return { shapeId: shape.id, anchor: side };
    }
    return null;
  }

  function hitReconnect(sx, sy) {
    for (const c of selectedConnectors()) {
      for (const end of ["from", "to"]) {
        const pt = D.endpointPoint(state.doc, c[end]);
        const p = worldToScreen(pt.x, pt.y);
        if (Math.hypot(sx - p.x, sy - p.y) <= 8) return { id: c.id, end };
      }
    }
    return null;
  }

  function hitTest(world) {
    const items = D.sortedItems(state.doc).slice().reverse();
    for (const it of items) {
      if (it.kind === "shape" && G.hitShape(it.item, world, 2)) return { kind: "shape", id: it.item.id };
      if (it.kind === "connector") {
        const pts = D.connectorPath(state.doc, it.item);
        if (G.hitPolyline(pts, world, 6 / state.zoom)) return { kind: "connector", id: it.item.id };
      }
    }
    return null;
  }

  function localPoint(e) {
    const r = wrap.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function onPointerDown(e) {
    if (e.button === 2) return;
    closeMenus();
    wrap.setPointerCapture(e.pointerId);
    const loc = localPoint(e);
    const world = screenToWorld(e.clientX, e.clientY);
    const pan = e.button === 1 || state.space;
    if (pan) {
      state.drag = { kind: "pan", x: e.clientX, y: e.clientY, panX: state.panX, panY: state.panY };
      wrap.classList.add("panning");
      return;
    }
    if (state.placeType) {
      placeShape(state.placeType, world.x, world.y);
      return;
    }
    const recon = hitReconnect(loc.x, loc.y);
    if (recon) {
      state.drag = { kind: "reconnect", id: recon.id, end: recon.end };
      return;
    }
    const handle = hitHandle(loc.x, loc.y);
    if (handle) {
      const s = selectedShapes()[0];
      state.drag = { kind: "resize", id: s.id, handle, start: { x: s.x, y: s.y, w: s.w, h: s.h }, origin: world };
      return;
    }
    const anchor = hitAnchor(loc.x, loc.y);
    if (anchor) {
      state.drag = { kind: "connect", from: anchor, preview: [] };
      return;
    }
    const hit = hitTest(world);
    if (hit) {
      if (e.shiftKey) {
        if (state.selection.has(hit.id)) state.selection.delete(hit.id);
        else state.selection.add(hit.id);
      } else if (!state.selection.has(hit.id)) {
        state.selection = new Set(hit.kind === "shape" ? expandGroup(hit.id) : [hit.id]);
      }
      if (hit.kind === "shape") {
        const moving = selectedShapes();
        state.drag = {
          kind: "move",
          origin: world,
          start: moving.map((s) => ({ id: s.id, x: s.x, y: s.y })),
        };
      }
      render();
      return;
    }
    if (!e.shiftKey) state.selection = new Set();
    state.drag = { kind: "marquee", x1: world.x, y1: world.y, x2: world.x, y2: world.y, additive: e.shiftKey };
    render();
  }

  function onPointerMove(e) {
    const world = screenToWorld(e.clientX, e.clientY);
    const loc = localPoint(e);
    if (!state.drag) {
      const hit = hitTest(world);
      state.hoverShape = hit && hit.kind === "shape" ? hit.id : null;
      const anchor = hitAnchor(loc.x, loc.y);
      wrap.style.cursor = state.space ? "grab" : anchor ? "crosshair" : hitHandle(loc.x, loc.y) ? "nwse-resize" : "default";
      render({ skipInspector: true });
      return;
    }
    const drag = state.drag;
    if (drag.kind === "pan") {
      state.panX = drag.panX + (e.clientX - drag.x);
      state.panY = drag.panY + (e.clientY - drag.y);
      render();
      return;
    }
    if (drag.kind === "move") {
      let dx = world.x - drag.origin.x;
      let dy = world.y - drag.origin.y;
      const moving = drag.start.map((st) => {
        const s = D.shapeById(state.doc, st.id);
        return Object.assign({}, s, { x: st.x + dx, y: st.y + dy });
      });
      if (state.snap) {
        const others = state.doc.shapes.filter((s) => !state.selection.has(s.id));
        const align = G.collectAlign(moving, others, G.SNAP);
        dx += align.dx;
        dy += align.dy;
        state.guides = align.guides;
        if (!align.dx) dx = G.snapValue(drag.start[0].x + dx, G.GRID) - drag.start[0].x;
        if (!align.dy) dy = G.snapValue(drag.start[0].y + dy, G.GRID) - drag.start[0].y;
        const moved = drag.start.map((st) => Object.assign({}, D.shapeById(state.doc, st.id), { x: st.x + dx, y: st.y + dy }));
        state.guides = G.collectAlign(moved, others, 0.6).guides;
      } else {
        state.guides = [];
      }
      for (const st of drag.start) {
        const s = D.shapeById(state.doc, st.id);
        s.x = st.x + dx;
        s.y = st.y + dy;
      }
      render();
      return;
    }
    if (drag.kind === "resize") {
      const s = D.shapeById(state.doc, drag.id);
      resizeShape(s, drag, world);
      render();
      return;
    }
    if (drag.kind === "connect" || drag.kind === "reconnect") {
      const from = drag.kind === "connect" ? drag.from : otherEnd(drag);
      const start = D.endpointPoint(state.doc, from);
      const targetHit = hitTest(world);
      let endPt = { x: world.x, y: world.y, side: "w" };
      if (targetHit && targetHit.kind === "shape") {
        const ts = D.shapeById(state.doc, targetHit.id);
        const side = G.nearestAnchor(ts, world);
        const a = G.anchors(ts)[side];
        endPt = { x: a.x, y: a.y, side };
      }
      drag.preview = G.routeElbow(start, start.side, endPt, endPt.side);
      render();
      return;
    }
    if (drag.kind === "marquee") {
      drag.x2 = world.x;
      drag.y2 = world.y;
      render();
    }
  }

  function otherEnd(drag) {
    const c = D.connectorById(state.doc, drag.id);
    return drag.end === "from" ? c.to : c.from;
  }

  function onPointerUp(e) {
    const drag = state.drag;
    wrap.classList.remove("panning");
    if (!drag) return;
    const world = screenToWorld(e.clientX, e.clientY);
    if (drag.kind === "move" || drag.kind === "resize") {
      state.guides = [];
      commit();
    } else if (drag.kind === "connect") {
      finishConnect(drag.from, world);
    } else if (drag.kind === "reconnect") {
      finishReconnect(drag, world);
    } else if (drag.kind === "marquee") {
      const x1 = Math.min(drag.x1, drag.x2);
      const y1 = Math.min(drag.y1, drag.y2);
      const x2 = Math.max(drag.x1, drag.x2);
      const y2 = Math.max(drag.y1, drag.y2);
      if (!drag.additive) state.selection = new Set();
      for (const s of state.doc.shapes) {
        if (s.x < x2 && s.x + s.w > x1 && s.y < y2 && s.y + s.h > y1) state.selection.add(s.id);
      }
    }
    state.drag = null;
    render();
  }

  function finishConnect(from, world) {
    const hit = hitTest(world);
    let to;
    if (hit && hit.kind === "shape") {
      const s = D.shapeById(state.doc, hit.id);
      to = { shapeId: s.id, anchor: G.nearestAnchor(s, world) };
    } else {
      to = { x: world.x, y: world.y, anchor: "w" };
    }
    const c = D.defaultConnector(from, to);
    c.z = D.nextZ(state.doc);
    state.doc.connectors.push(c);
    state.selection = new Set([c.id]);
    commit();
  }

  function finishReconnect(drag, world) {
    const c = D.connectorById(state.doc, drag.id);
    const hit = hitTest(world);
    if (hit && hit.kind === "shape") {
      const s = D.shapeById(state.doc, hit.id);
      c[drag.end] = { shapeId: s.id, anchor: G.nearestAnchor(s, world) };
    } else {
      c[drag.end] = { x: world.x, y: world.y, anchor: "e" };
    }
    commit();
  }

  function resizeShape(s, drag, world) {
    let { x, y, w, h } = drag.start;
    const dx = world.x - drag.origin.x;
    const dy = world.y - drag.origin.y;
    const hd = drag.handle;
    if (hd.includes("e")) w = drag.start.w + dx;
    if (hd.includes("s")) h = drag.start.h + dy;
    if (hd.includes("w")) {
      x = drag.start.x + dx;
      w = drag.start.w - dx;
    }
    if (hd.includes("n")) {
      y = drag.start.y + dy;
      h = drag.start.h - dy;
    }
    if (state.snap) {
      x = G.snapValue(x, G.GRID);
      y = G.snapValue(y, G.GRID);
      w = Math.max(G.GRID * 3, G.snapValue(w, G.GRID));
      h = Math.max(G.GRID * 3, G.snapValue(h, G.GRID));
    }
    if (w < 24) w = 24;
    if (h < 24) h = 24;
    s.x = x;
    s.y = y;
    s.w = w;
    s.h = h;
  }

  function placeShape(type, x, y) {
    const s = D.defaultShape(type, x, y);
    if (state.snap) {
      s.x = G.snapValue(s.x, G.GRID);
      s.y = G.snapValue(s.y, G.GRID);
    }
    s.z = D.nextZ(state.doc);
    state.doc.shapes.push(s);
    state.selection = new Set([s.id]);
    state.placeType = null;
    commit();
    render();
  }

  function onDblClick(e) {
    const world = screenToWorld(e.clientX, e.clientY);
    const hit = hitTest(world);
    if (!hit) return;
    if (hit.kind === "shape") startEdit(hit.id, "shape");
    if (hit.kind === "connector") startEdit(hit.id, "connector");
  }

  function startEdit(id, kind) {
    state.editing = { id, kind };
    const item = kind === "shape" ? D.shapeById(state.doc, id) : D.connectorById(state.doc, id);
    editor.hidden = false;
    editor.value = kind === "shape" ? item.text : item.label;
    editor.style.fontSize = (kind === "shape" ? item.fontSize : 12) + "px";
    editor.style.fontWeight = kind === "shape" && item.bold ? "600" : "400";
    editor.style.textAlign = kind === "shape" ? item.align : "center";
    editor.style.color = kind === "shape" ? item.textColor : "#ffffff";
    positionEditor();
    editor.focus();
    editor.select();
  }

  function positionEditor() {
    if (!state.editing) return;
    if (state.editing.kind === "shape") {
      const s = D.shapeById(state.doc, state.editing.id);
      if (!s) return;
      const p = worldToScreen(s.x, s.y);
      editor.style.left = p.x + "px";
      editor.style.top = p.y + "px";
      editor.style.width = s.w * state.zoom + "px";
      editor.style.height = s.h * state.zoom + "px";
    } else {
      const c = D.connectorById(state.doc, state.editing.id);
      const mid = G.polylineMid(D.connectorPath(state.doc, c));
      const p = worldToScreen(mid.x, mid.y);
      editor.style.left = p.x - 50 + "px";
      editor.style.top = p.y - 12 + "px";
      editor.style.width = "100px";
      editor.style.height = "24px";
    }
  }

  function finishEdit(save) {
    if (!state.editing) return;
    if (save) {
      if (state.editing.kind === "shape") {
        const s = D.shapeById(state.doc, state.editing.id);
        if (s) s.text = editor.value;
      } else {
        const c = D.connectorById(state.doc, state.editing.id);
        if (c) c.label = editor.value;
      }
      commit();
    }
    state.editing = null;
    editor.hidden = true;
    render();
  }

  function deleteSelection() {
    if (!state.selection.size) return;
    const ids = state.selection;
    state.doc.shapes = state.doc.shapes.filter((s) => !ids.has(s.id));
    state.doc.connectors = state.doc.connectors.filter((c) => {
      if (ids.has(c.id)) return false;
      if (c.from.shapeId && ids.has(c.from.shapeId)) return false;
      if (c.to.shapeId && ids.has(c.to.shapeId)) return false;
      return true;
    });
    state.selection = new Set();
    commit();
    render();
  }

  function copySelection() {
    const shapes = selectedShapes();
    const ids = new Set(shapes.map((s) => s.id));
    const connectors = state.doc.connectors.filter(
      (c) => ids.has(c.from.shapeId) && ids.has(c.to.shapeId)
    );
    state.clipboard = D.clone({ version: 1, name: "clip", shapes, connectors });
  }

  function pasteClipboard() {
    if (!state.clipboard) return;
    const map = {};
    const shapes = [];
    for (const s of state.clipboard.shapes) {
      const n = D.clone({ version: 1, name: "", shapes: [s], connectors: [] }).shapes[0];
      const nid = D.uid("s");
      map[s.id] = nid;
      n.id = nid;
      n.x += 16;
      n.y += 16;
      n.z = D.nextZ(state.doc);
      shapes.push(n);
      state.doc.shapes.push(n);
    }
    const newIds = [];
    for (const c of state.clipboard.connectors) {
      const n = D.clone({ version: 1, name: "", shapes: [], connectors: [c] }).connectors[0];
      n.id = D.uid("c");
      n.from = { shapeId: map[c.from.shapeId], anchor: c.from.anchor };
      n.to = { shapeId: map[c.to.shapeId], anchor: c.to.anchor };
      n.z = D.nextZ(state.doc);
      state.doc.connectors.push(n);
      newIds.push(n.id);
    }
    state.selection = new Set(shapes.map((s) => s.id).concat(newIds));
    commit();
    render();
  }

  function duplicate() {
    copySelection();
    pasteClipboard();
  }

  function groupSelection() {
    const shapes = selectedShapes();
    if (shapes.length < 2) return;
    const gid = D.uid("g");
    shapes.forEach((s) => { s.groupId = gid; });
    commit();
    render();
  }

  function ungroupSelection() {
    selectedShapes().forEach((s) => { s.groupId = null; });
    commit();
    render();
  }

  function zOrder(mode) {
    const ids = state.selection;
    const all = state.doc.shapes.concat(state.doc.connectors);
    const selected = all.filter((x) => ids.has(x.id));
    if (!selected.length) return;
    if (mode === "front") {
      let z = D.nextZ(state.doc);
      selected.forEach((x) => { x.z = z++; });
    } else if (mode === "back") {
      let z = Math.min.apply(null, all.map((x) => x.z || 0)) - selected.length;
      selected.forEach((x) => { x.z = z++; });
    } else if (mode === "forward") {
      selected.forEach((x) => { x.z = (x.z || 0) + 1; });
    } else {
      selected.forEach((x) => { x.z = (x.z || 0) - 1; });
    }
    commit();
    render();
  }

  function nudge(dx, dy) {
    const step = state.snap ? G.GRID : 1;
    selectedShapes().forEach((s) => {
      s.x += dx * step;
      s.y += dy * step;
    });
    if (selectedShapes().length) {
      commit();
      render();
    }
  }

  function download(name, blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 500);
  }

  function saveJson() {
    download((state.doc.name || "diagram") + ".json", new Blob([D.serialize(state.doc)], { type: "application/json" }));
  }

  function exportBounds() {
    const b = state.doc.shapes.length ? G.unionBounds(state.doc.shapes) : { x: 0, y: 0, w: 400, h: 300 };
    const pad = 32;
    return { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 };
  }

  function buildExportSvg() {
    const b = exportBounds();
    const svg = svgEl("svg", {
      xmlns: "http://www.w3.org/2000/svg",
      width: String(b.w),
      height: String(b.h),
      viewBox: b.x + " " + b.y + " " + b.w + " " + b.h,
    });
    const defs = svgEl("defs");
    addMarkers(defs);
    svg.appendChild(defs);
    svg.appendChild(svgEl("rect", { x: b.x, y: b.y, width: b.w, height: b.h, fill: "#050505" }));
    const world = svgEl("g");
    for (const it of D.sortedItems(state.doc)) {
      if (it.kind === "connector") drawConnector(world, it.item, false);
      else drawShape(world, it.item, false);
    }
    svg.appendChild(world);
    return new XMLSerializer().serializeToString(svg);
  }

  function exportSvg() {
    download((state.doc.name || "diagram") + ".svg", new Blob([buildExportSvg()], { type: "image/svg+xml" }));
  }

  function exportPng(scale) {
    const b = exportBounds();
    const svg = buildExportSvg();
    const img = new Image();
    img.onload = function () {
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(b.w * scale);
      canvas.height = Math.round(b.h * scale);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#050505";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => download((state.doc.name || "diagram") + (scale === 2 ? "@2x" : "") + ".png", blob));
    };
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }

  function loadDoc(doc, record) {
    state.doc = doc;
    state.selection = new Set();
    if (record !== false) {
      state.undo = [snapshot()];
      state.redo = [];
    }
    fit();
    autosave();
  }

  function newDoc() {
    loadDoc(D.emptyDoc("Untitled"));
  }

  function applyTemplate(name) {
    const make = D.TEMPLATES[name];
    if (make) loadDoc(make());
  }

  function closeMenus() {
    document.querySelectorAll(".menu.open").forEach((m) => m.classList.remove("open"));
  }

  function onAction(act) {
    closeMenus();
    if (act === "new") newDoc();
    if (act === "open") fileOpen.click();
    if (act === "save") saveJson();
    if (act === "export-svg") exportSvg();
    if (act === "export-png1") exportPng(1);
    if (act === "export-png2") exportPng(2);
    if (act === "undo") undo();
    if (act === "redo") redo();
    if (act === "copy") copySelection();
    if (act === "paste") pasteClipboard();
    if (act === "dup") duplicate();
    if (act === "delete") deleteSelection();
    if (act === "group") groupSelection();
    if (act === "ungroup") ungroupSelection();
    if (act === "fit") fit();
    if (act === "zoom-in") setZoom(state.zoom * 1.15);
    if (act === "zoom-out") setZoom(state.zoom / 1.15);
    if (act === "toggle-grid") { state.grid = !state.grid; render(); }
    if (act === "toggle-snap") { state.snap = !state.snap; render(); }
    if (act === "tpl-flowchart") applyTemplate("flowchart");
    if (act === "tpl-architecture") applyTemplate("architecture");
    if (act === "tpl-decision") applyTemplate("decision");
    if (act === "shortcuts") $("shortcuts").classList.add("open");
    if (act === "close-shortcuts") $("shortcuts").classList.remove("open");
  }

  function onKey(e) {
    const meta = e.metaKey || e.ctrlKey;
    const tag = (e.target && e.target.tagName) || "";
    const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    if (e.key === " " && !typing) {
      state.space = true;
      wrap.classList.add("space");
      e.preventDefault();
    }
    if (e.key === "Escape") {
      if (state.editing) finishEdit(false);
      state.placeType = null;
      $("shortcuts").classList.remove("open");
      closeMenus();
      render();
    }
    if (typing) {
      if (e.key === "Enter" && e.target === editor && !e.shiftKey) {
        e.preventDefault();
        finishEdit(true);
      }
      return;
    }
    if (e.key === "?" || (e.shiftKey && e.key === "/")) {
      $("shortcuts").classList.toggle("open");
      e.preventDefault();
    }
    if (meta && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    }
    if (meta && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
    }
    if (meta && e.key.toLowerCase() === "c") { e.preventDefault(); copySelection(); }
    if (meta && e.key.toLowerCase() === "v") { e.preventDefault(); pasteClipboard(); }
    if (meta && e.key.toLowerCase() === "d") { e.preventDefault(); duplicate(); }
    if (meta && e.key.toLowerCase() === "a") {
      e.preventDefault();
      state.selection = new Set(state.doc.shapes.map((s) => s.id));
      render();
    }
    if (meta && e.key.toLowerCase() === "s") { e.preventDefault(); saveJson(); }
    if (meta && e.key.toLowerCase() === "o") { e.preventDefault(); fileOpen.click(); }
    if (meta && e.key.toLowerCase() === "n") { e.preventDefault(); newDoc(); }
    if (meta && e.key.toLowerCase() === "g") {
      e.preventDefault();
      if (e.shiftKey) ungroupSelection();
      else groupSelection();
    }
    if (meta && e.key === "0") { e.preventDefault(); fit(); }
    if (meta && (e.key === "=" || e.key === "+")) { e.preventDefault(); setZoom(state.zoom * 1.15); }
    if (meta && e.key === "-") { e.preventDefault(); setZoom(state.zoom / 1.15); }
    if (meta && e.key === "]") { e.preventDefault(); zOrder("forward"); }
    if (meta && e.key === "[") { e.preventDefault(); zOrder("backward"); }
    if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); deleteSelection(); }
    if (e.key === "Enter" && selectedShapes().length === 1) startEdit(selectedShapes()[0].id, "shape");
    if (e.key === "ArrowLeft") { e.preventDefault(); nudge(-1, 0); }
    if (e.key === "ArrowRight") { e.preventDefault(); nudge(1, 0); }
    if (e.key === "ArrowUp") { e.preventDefault(); nudge(0, -1); }
    if (e.key === "ArrowDown") { e.preventDefault(); nudge(0, 1); }
  }

  function onKeyUp(e) {
    if (e.key === " ") {
      state.space = false;
      wrap.classList.remove("space");
    }
  }

  function bind() {
    buildPalette();
    wrap.addEventListener("pointerdown", onPointerDown);
    wrap.addEventListener("pointermove", onPointerMove);
    wrap.addEventListener("pointerup", onPointerUp);
    wrap.addEventListener("pointercancel", onPointerUp);
    wrap.addEventListener("dblclick", onDblClick);
    wrap.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) >= 40 || e.deltaMode !== 0) {
        const factor = e.deltaY > 0 ? 0.92 : 1.08;
        setZoom(state.zoom * factor, e.clientX, e.clientY);
      } else {
        state.panX -= e.deltaX;
        state.panY -= e.deltaY;
        render();
      }
    }, { passive: false });
    wrap.addEventListener("dragover", (e) => { e.preventDefault(); });
    wrap.addEventListener("drop", (e) => {
      e.preventDefault();
      const type = e.dataTransfer.getData("text/plain");
      if (!type) return;
      const world = screenToWorld(e.clientX, e.clientY);
      placeShape(type, world.x, world.y);
    });
    editor.addEventListener("blur", () => finishEdit(true));
    document.addEventListener("keydown", onKey);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("resize", () => render());
    $("doc-name").addEventListener("change", () => {
      state.doc.name = $("doc-name").value.trim() || "Untitled";
      commit();
    });
    document.querySelectorAll("[data-act]").forEach((btn) => {
      btn.addEventListener("click", () => onAction(btn.getAttribute("data-act")));
    });
    document.querySelectorAll(".menu > button").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const menu = btn.parentElement;
        const open = menu.classList.contains("open");
        closeMenus();
        if (!open) menu.classList.add("open");
      });
    });
    document.addEventListener("click", closeMenus);
    $("inspect-toggle").addEventListener("click", () => {
      inspector.classList.toggle("open");
      $("inspect-toggle").setAttribute("aria-pressed", inspector.classList.contains("open") ? "true" : "false");
    });
    $("shortcuts").addEventListener("click", (e) => {
      if (e.target.id === "shortcuts") $("shortcuts").classList.remove("open");
    });
    fileOpen.addEventListener("change", () => {
      const file = fileOpen.files && fileOpen.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        try {
          loadDoc(D.parse(String(reader.result)));
        } catch (err) {
          $("status-msg").textContent = "Could not read that file";
        }
      };
      reader.readAsText(file);
      fileOpen.value = "";
    });
  }

  function boot() {
    bind();
    if (demo) {
      state.doc = D.flowchart();
      state.selection = new Set(["s-paper"]);
      state.demoGuides = true;
      state.undo = [snapshot()];
      fit();
      render();
      requestAnimationFrame(() => {
        fit();
        render();
        document.documentElement.setAttribute("data-errors", JSON.stringify(window.__tamsorinErrors || []));
      });
      return;
    }
    if (selftest) {
      state.doc = D.flowchart();
      state.undo = [snapshot()];
      fit();
      document.documentElement.setAttribute("data-errors", JSON.stringify(window.__tamsorinErrors || []));
      return;
    }
    try {
      const saved = localStorage.getItem(STORE);
      if (saved) state.doc = D.parse(saved);
    } catch (err) {
      state.doc = D.flowchart();
    }
    state.undo = [snapshot()];
    fit();
    requestAnimationFrame(() => fit());
    document.documentElement.setAttribute("data-errors", JSON.stringify(window.__tamsorinErrors || []));
  }

  window.__tamsorinErrors = [];
  window.addEventListener("error", function (e) {
    window.__tamsorinErrors.push(String(e.message || e.error || "error"));
  });

  window.TamsorinApp = {
    state,
    render,
    fit,
    commit,
    undo,
    redo,
    loadDoc,
    snapshot,
    buildExportSvg,
    placeShape,
    G,
    D,
  };

  boot();
})();

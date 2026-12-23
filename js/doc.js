/* Document model, templates, serialize. */
(function (global) {
  const G = global.TamsorinGeom;

  const FILLS = {
    black: "#000000",
    grey: "#2a2a2a",
    white: "#ffffff",
    none: "none",
  };

  function uid(prefix) {
    return prefix + "-" + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
  }

  function defaultShape(type, x, y) {
    const sizes = {
      rect: [160, 52],
      round: [160, 52],
      diamond: [168, 96],
      ellipse: [148, 72],
      parallelogram: [168, 52],
      cylinder: [132, 80],
      document: [148, 72],
      note: [140, 88],
      text: [140, 36],
    };
    const [w, h] = sizes[type] || [160, 52];
    const labels = {
      rect: "Process",
      round: "Start",
      diamond: "Decision",
      ellipse: "State",
      parallelogram: "Input",
      cylinder: "Store",
      document: "Document",
      note: "Note",
      text: "Label",
    };
    return {
      id: uid("s"),
      type,
      x: x - w / 2,
      y: y - h / 2,
      w,
      h,
      text: labels[type] || "",
      fontSize: type === "text" ? 14 : 13,
      bold: type === "round",
      align: "center",
      fill: type === "text" ? "none" : "#141414",
      stroke: type === "text" ? "none" : "#ffffff",
      strokeWidth: 1.5,
      dashed: false,
      textColor: "#ffffff",
      z: 0,
      groupId: null,
    };
  }

  function defaultConnector(from, to) {
    return {
      id: uid("c"),
      from,
      to,
      routing: "elbow",
      startHead: "none",
      endHead: "arrow",
      label: "",
      stroke: "#ffffff",
      strokeWidth: 1.5,
      dashed: false,
      z: 0,
    };
  }

  function emptyDoc(name) {
    return { version: 1, name: name || "Untitled", shapes: [], connectors: [] };
  }

  function clone(doc) {
    return JSON.parse(JSON.stringify(doc));
  }

  function shapeById(doc, id) {
    return doc.shapes.find((s) => s.id === id) || null;
  }

  function connectorById(doc, id) {
    return doc.connectors.find((c) => c.id === id) || null;
  }

  function endpointPoint(doc, end) {
    if (end.shapeId) {
      const s = shapeById(doc, end.shapeId);
      if (!s) return { x: end.x || 0, y: end.y || 0, side: end.anchor || "e" };
      const a = G.anchors(s)[end.anchor] || G.anchors(s).e;
      return { x: a.x, y: a.y, side: a.side };
    }
    return { x: end.x, y: end.y, side: end.anchor || "e" };
  }

  function connectorPath(doc, c) {
    const a = endpointPoint(doc, c.from);
    const b = endpointPoint(doc, c.to);
    if (c.routing === "straight") return G.routeStraight(a, b);
    return G.routeElbow(a, a.side, b, b.side);
  }

  function nextZ(doc) {
    let z = 0;
    for (const s of doc.shapes) z = Math.max(z, s.z || 0);
    for (const c of doc.connectors) z = Math.max(z, c.z || 0);
    return z + 1;
  }

  function sortedItems(doc) {
    const items = [];
    for (const s of doc.shapes) items.push({ kind: "shape", z: s.z || 0, item: s });
    for (const c of doc.connectors) items.push({ kind: "connector", z: c.z || 0, item: c });
    items.sort((a, b) => a.z - b.z);
    return items;
  }

  function serialize(doc) {
    return JSON.stringify(doc, null, 2);
  }

  function parse(text) {
    const data = JSON.parse(text);
    if (!data || data.version !== 1 || !Array.isArray(data.shapes) || !Array.isArray(data.connectors)) {
      throw new Error("Not a Tamsorin diagram file.");
    }
    return data;
  }

  function base(partial) {
    return Object.assign(
      {
        fontSize: 13,
        bold: false,
        align: "center",
        fill: "#141414",
        stroke: "#ffffff",
        strokeWidth: 1.5,
        dashed: false,
        textColor: "#ffffff",
        z: 0,
        groupId: null,
      },
      partial
    );
  }

  function conn(partial) {
    return Object.assign(
      {
        routing: "elbow",
        startHead: "none",
        endHead: "arrow",
        label: "",
        stroke: "#ffffff",
        strokeWidth: 1.5,
        dashed: false,
        z: 0,
      },
      partial
    );
  }

  function flowchart() {
    const shapes = [
      base({ id: "s-receive", type: "round", x: 292, y: 36, w: 168, h: 48, text: "Receive job", bold: true, z: 1 }),
      base({ id: "s-check", type: "rect", x: 292, y: 124, w: 168, h: 48, text: "Check tray", z: 2 }),
      base({ id: "s-paper", type: "diamond", x: 276, y: 212, w: 200, h: 104, text: "Paper loaded?", z: 3 }),
      base({ id: "s-print", type: "rect", x: 292, y: 360, w: 168, h: 48, text: "Print pages", z: 4 }),
      base({ id: "s-load", type: "parallelogram", x: 548, y: 240, w: 176, h: 52, text: "Load paper", z: 5 }),
      base({ id: "s-ink", type: "diamond", x: 276, y: 452, w: 200, h: 104, text: "Ink ok?", z: 6 }),
      base({ id: "s-done", type: "round", x: 292, y: 600, w: 168, h: 48, text: "Job done", bold: true, z: 7 }),
      base({ id: "s-replace", type: "rect", x: 48, y: 480, w: 168, h: 48, text: "Replace ink", z: 8 }),
      base({
        id: "s-note",
        type: "note",
        x: 548,
        y: 36,
        w: 156,
        h: 92,
        text: "Keep the tray closed while the job runs.",
        fill: "#2a2a2a",
        z: 9,
      }),
      base({
        id: "s-store",
        type: "cylinder",
        x: 560,
        y: 456,
        w: 140,
        h: 84,
        text: "Job log",
        z: 10,
      }),
    ];
    const connectors = [
      conn({ id: "c1", from: { shapeId: "s-receive", anchor: "s" }, to: { shapeId: "s-check", anchor: "n" }, z: 11 }),
      conn({ id: "c2", from: { shapeId: "s-check", anchor: "s" }, to: { shapeId: "s-paper", anchor: "n" }, z: 12 }),
      conn({
        id: "c3",
        from: { shapeId: "s-paper", anchor: "s" },
        to: { shapeId: "s-print", anchor: "n" },
        label: "yes",
        z: 13,
      }),
      conn({
        id: "c4",
        from: { shapeId: "s-paper", anchor: "e" },
        to: { shapeId: "s-load", anchor: "w" },
        label: "no",
        z: 14,
      }),
      conn({ id: "c5", from: { shapeId: "s-load", anchor: "w" }, to: { shapeId: "s-check", anchor: "e" }, z: 15 }),
      conn({ id: "c6", from: { shapeId: "s-print", anchor: "s" }, to: { shapeId: "s-ink", anchor: "n" }, z: 16 }),
      conn({
        id: "c7",
        from: { shapeId: "s-ink", anchor: "s" },
        to: { shapeId: "s-done", anchor: "n" },
        label: "yes",
        z: 17,
      }),
      conn({
        id: "c8",
        from: { shapeId: "s-ink", anchor: "w" },
        to: { shapeId: "s-replace", anchor: "e" },
        label: "no",
        z: 18,
      }),
      conn({ id: "c9", from: { shapeId: "s-replace", anchor: "n" }, to: { shapeId: "s-print", anchor: "w" }, z: 19 }),
      conn({
        id: "c10",
        from: { shapeId: "s-print", anchor: "e" },
        to: { shapeId: "s-store", anchor: "n" },
        dashed: true,
        endHead: "open",
        z: 20,
      }),
    ];
    return { version: 1, name: "Print job", shapes, connectors };
  }

  function architecture() {
    const shapes = [
      base({ id: "a-client", type: "rect", x: 80, y: 160, w: 150, h: 56, text: "Browser", z: 1 }),
      base({ id: "a-api", type: "rect", x: 310, y: 160, w: 150, h: 56, text: "API", z: 2 }),
      base({ id: "a-queue", type: "parallelogram", x: 310, y: 280, w: 160, h: 56, text: "Job queue", z: 3 }),
      base({ id: "a-worker", type: "rect", x: 540, y: 280, w: 150, h: 56, text: "Worker", z: 4 }),
      base({ id: "a-db", type: "cylinder", x: 548, y: 140, w: 136, h: 88, text: "Store", z: 5 }),
      base({ id: "a-doc", type: "document", x: 80, y: 280, w: 150, h: 72, text: "Upload", z: 6 }),
    ];
    const connectors = [
      conn({ id: "ac1", from: { shapeId: "a-client", anchor: "e" }, to: { shapeId: "a-api", anchor: "w" }, z: 7 }),
      conn({ id: "ac2", from: { shapeId: "a-api", anchor: "e" }, to: { shapeId: "a-db", anchor: "w" }, z: 8 }),
      conn({ id: "ac3", from: { shapeId: "a-api", anchor: "s" }, to: { shapeId: "a-queue", anchor: "n" }, z: 9 }),
      conn({ id: "ac4", from: { shapeId: "a-queue", anchor: "e" }, to: { shapeId: "a-worker", anchor: "w" }, z: 10 }),
      conn({
        id: "ac5",
        from: { shapeId: "a-worker", anchor: "n" },
        to: { shapeId: "a-db", anchor: "s" },
        dashed: true,
        z: 11,
      }),
      conn({ id: "ac6", from: { shapeId: "a-doc", anchor: "n" }, to: { shapeId: "a-client", anchor: "s" }, z: 12 }),
    ];
    return { version: 1, name: "Simple architecture", shapes, connectors };
  }

  function decisionTree() {
    const shapes = [
      base({ id: "d-root", type: "diamond", x: 280, y: 40, w: 200, h: 100, text: "Ship today?", z: 1 }),
      base({ id: "d-tests", type: "diamond", x: 80, y: 200, w: 200, h: 100, text: "Tests green?", z: 2 }),
      base({ id: "d-cut", type: "rect", x: 500, y: 224, w: 160, h: 52, text: "Cut scope", z: 3 }),
      base({ id: "d-ship", type: "round", x: 40, y: 372, w: 150, h: 48, text: "Ship", bold: true, z: 4 }),
      base({ id: "d-fix", type: "rect", x: 230, y: 372, w: 150, h: 48, text: "Fix first", z: 5 }),
      base({ id: "d-note", type: "note", x: 500, y: 40, w: 150, h: 88, text: "Write the no branch before the yes branch.", fill: "#2a2a2a", z: 6 }),
    ];
    const connectors = [
      conn({ id: "dc1", from: { shapeId: "d-root", anchor: "w" }, to: { shapeId: "d-tests", anchor: "n" }, label: "yes", z: 7 }),
      conn({ id: "dc2", from: { shapeId: "d-root", anchor: "e" }, to: { shapeId: "d-cut", anchor: "n" }, label: "no", z: 8 }),
      conn({ id: "dc3", from: { shapeId: "d-tests", anchor: "s" }, to: { shapeId: "d-ship", anchor: "n" }, label: "yes", z: 9 }),
      conn({ id: "dc4", from: { shapeId: "d-tests", anchor: "e" }, to: { shapeId: "d-fix", anchor: "n" }, label: "no", z: 10 }),
    ];
    return { version: 1, name: "Decision tree", shapes, connectors };
  }

  const TEMPLATES = {
    flowchart,
    architecture,
    decision: decisionTree,
  };

  global.TamsorinDoc = {
    FILLS,
    uid,
    defaultShape,
    defaultConnector,
    emptyDoc,
    clone,
    shapeById,
    connectorById,
    endpointPoint,
    connectorPath,
    nextZ,
    sortedItems,
    serialize,
    parse,
    flowchart,
    architecture,
    decisionTree,
    TEMPLATES,
  };
})(window);

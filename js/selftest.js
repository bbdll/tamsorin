/* Logic checks for ?selftest=1 and for Node when geom/doc are loaded. */
(function () {
  function assert(cond, msg) {
    if (!cond) throw new Error(msg);
  }

  function run(G, D) {
    const results = [];
    function check(name, fn) {
      try {
        fn();
        results.push({ name: name, ok: true });
      } catch (err) {
        results.push({ name: name, ok: false, error: String(err.message || err) });
      }
    }

    check("snap rounds to grid", function () {
      assert(G.snapValue(13, 8) === 16, "13 should snap to 16");
      assert(G.snapValue(12, 8) === 16, "12 should snap to 16");
      assert(G.snapValue(11, 8) === 8, "11 should snap to 8");
    });

    check("diamond hit test", function () {
      const s = { type: "diamond", x: 0, y: 0, w: 100, h: 60 };
      assert(G.hitShape(s, { x: 50, y: 30 }), "centre should hit");
      assert(!G.hitShape(s, { x: 2, y: 2 }), "corner should miss");
    });

    check("elbow path is orthogonal", function () {
      const pts = G.routeElbow({ x: 0, y: 0 }, "s", { x: 80, y: 90 }, "n");
      assert(G.isOrthogonal(pts), "elbow segments must be axis-aligned");
      assert(pts[0].x === 0 && pts[0].y === 0, "path starts at source");
      const last = pts[pts.length - 1];
      assert(last.x === 80 && last.y === 90, "path ends at target");
    });

    check("connector follows moved shape", function () {
      const doc = D.flowchart();
      const before = D.connectorPath(doc, doc.connectors[0]);
      const shape = D.shapeById(doc, "s-receive");
      shape.y += 40;
      const after = D.connectorPath(doc, doc.connectors[0]);
      assert(after[0].y === before[0].y + 40, "start y should follow the shape");
    });

    check("serialize roundtrip", function () {
      const doc = D.flowchart();
      const again = D.parse(D.serialize(doc));
      assert(again.shapes.length === doc.shapes.length, "shape count");
      assert(again.connectors.length === doc.connectors.length, "connector count");
    });

    check("align left", function () {
      const shapes = [
        { x: 10, y: 0, w: 20, h: 10 },
        { x: 40, y: 20, w: 20, h: 10 },
      ];
      G.alignShapes(shapes, "left");
      assert(shapes[0].x === 10 && shapes[1].x === 10, "both left edges at 10");
    });

    check("wrap lines", function () {
      const lines = G.wrapLines("Keep the tray closed", 40, function (t) {
        return t.length * 6;
      });
      assert(lines.length >= 2, "long label should wrap");
    });

    check("undo stack restore", function () {
      const a = D.flowchart();
      const json = D.serialize(a);
      a.shapes[0].x = 0;
      const restored = D.parse(json);
      assert(restored.shapes[0].x === 292, "snapshot should keep original x");
    });

    check("guide spans merge", function () {
      const moving = [{ x: 100, y: 80, w: 40, h: 20 }];
      const others = [
        { x: 100, y: 0, w: 40, h: 20 },
        { x: 100, y: 160, w: 40, h: 20 },
      ];
      const result = G.collectAlign(moving, others, 1);
      const vertical = result.guides.filter(function (g) { return g.type === "v" && Math.abs(g.x - 120) < 0.1; });
      assert(vertical.length === 1, "one centre guide");
      assert(vertical[0].y1 < 0 && vertical[0].y2 > 180, "centre guide should span all three shapes");
    });

    check("templates exist", function () {
      assert(D.architecture().shapes.length >= 4, "architecture shapes");
      assert(D.decisionTree().connectors.length >= 3, "decision connectors");
    });

    return results;
  }

  function report(results) {
    const failed = results.filter(function (r) { return !r.ok; });
    const text = results
      .map(function (r) { return (r.ok ? "PASS " : "FAIL ") + r.name + (r.error ? " :: " + r.error : ""); })
      .join("\n");
    const out = document.getElementById("selftest-out");
    if (out) out.textContent = text;
    document.title = failed.length ? "SELFTEST FAIL" : "SELFTEST PASS";
    if (failed.length) console.error(text);
    else console.log(text);
    return failed.length === 0;
  }

  window.TamsorinSelftest = { run: run, report: report };

  if (typeof document !== "undefined" && new URLSearchParams(location.search).get("selftest") === "1") {
    window.addEventListener("load", function () {
      const results = run(window.TamsorinGeom, window.TamsorinDoc);
      if (window.TamsorinApp) {
        try {
          const svg = window.TamsorinApp.buildExportSvg();
          if (!svg || svg.indexOf("<svg") === -1) throw new Error("export svg empty");
          results.push({ name: "export svg", ok: true });
        } catch (err) {
          results.push({ name: "export svg", ok: false, error: String(err.message || err) });
        }
        const shapes = document.querySelectorAll("#stage .shape");
        if (shapes.length < 8) results.push({ name: "sample rendered", ok: false, error: "expected sample shapes" });
        else results.push({ name: "sample rendered", ok: true });
      }
      report(results);
    });
  }
})();

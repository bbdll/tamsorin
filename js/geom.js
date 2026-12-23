/* Geometry, hit tests, snap, connector routing. No DOM. */
(function (global) {
  const GRID = 8;
  const SNAP = 6;
  const ANCHORS = ["n", "e", "s", "w"];

  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }

  function dist(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return Math.hypot(dx, dy);
  }

  function bounds(s) {
    return {
      x: s.x,
      y: s.y,
      w: s.w,
      h: s.h,
      r: s.x + s.w,
      b: s.y + s.h,
      cx: s.x + s.w / 2,
      cy: s.y + s.h / 2,
    };
  }

  function unionBounds(list) {
    if (!list.length) return { x: 0, y: 0, w: 400, h: 300, r: 400, b: 300, cx: 200, cy: 150 };
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const s of list) {
      x1 = Math.min(x1, s.x);
      y1 = Math.min(y1, s.y);
      x2 = Math.max(x2, s.x + s.w);
      y2 = Math.max(y2, s.y + s.h);
    }
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1, r: x2, b: y2, cx: (x1 + x2) / 2, cy: (y1 + y2) / 2 };
  }

  function anchors(s) {
    const b = bounds(s);
    return {
      n: { x: b.cx, y: b.y, side: "n" },
      e: { x: b.r, y: b.cy, side: "e" },
      s: { x: b.cx, y: b.b, side: "s" },
      w: { x: b.x, y: b.cy, side: "w" },
    };
  }

  function nearestAnchor(s, p) {
    const a = anchors(s);
    let best = "e";
    let bestD = Infinity;
    for (const side of ANCHORS) {
      const d = dist(a[side], p);
      if (d < bestD) {
        bestD = d;
        best = side;
      }
    }
    return best;
  }

  function pointInPoly(p, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x, yi = pts[i].y;
      const xj = pts[j].x, yj = pts[j].y;
      const hit = yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 0.0) + xi;
      if (hit) inside = !inside;
    }
    return inside;
  }

  function parallelogramPts(s) {
    const k = Math.min(18, s.w * 0.18);
    return [
      { x: s.x + k, y: s.y },
      { x: s.x + s.w, y: s.y },
      { x: s.x + s.w - k, y: s.y + s.h },
      { x: s.x, y: s.y + s.h },
    ];
  }

  function hitShape(s, p, pad) {
    pad = pad || 0;
    const b = bounds(s);
    if (p.x < b.x - pad || p.x > b.r + pad || p.y < b.y - pad || p.y > b.b + pad) return false;
    if (s.type === "ellipse") {
      const rx = s.w / 2 + pad;
      const ry = s.h / 2 + pad;
      if (rx <= 0 || ry <= 0) return false;
      const nx = (p.x - b.cx) / rx;
      const ny = (p.y - b.cy) / ry;
      return nx * nx + ny * ny <= 1;
    }
    if (s.type === "diamond") {
      const nx = Math.abs(p.x - b.cx) / (s.w / 2 + pad);
      const ny = Math.abs(p.y - b.cy) / (s.h / 2 + pad);
      return nx + ny <= 1;
    }
    if (s.type === "parallelogram") {
      return pointInPoly(p, parallelogramPts(s)) || pad > 0;
    }
    return true;
  }

  function distToSeg(p, a, b) {
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const len2 = vx * vx + vy * vy;
    if (len2 === 0) return dist(p, a);
    let t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2;
    t = clamp(t, 0, 1);
    return dist(p, { x: a.x + vx * t, y: a.y + vy * t });
  }

  function hitPolyline(pts, p, tol) {
    for (let i = 1; i < pts.length; i++) {
      if (distToSeg(p, pts[i - 1], pts[i]) <= tol) return true;
    }
    return false;
  }

  function snapValue(v, grid) {
    return Math.round(v / grid) * grid;
  }

  function sideVec(side) {
    if (side === "n") return { x: 0, y: -1 };
    if (side === "s") return { x: 0, y: 1 };
    if (side === "e") return { x: 1, y: 0 };
    return { x: -1, y: 0 };
  }

  function isHoriz(side) {
    return side === "e" || side === "w";
  }

  function simplify(pts) {
    const out = [];
    for (const p of pts) {
      const last = out[out.length - 1];
      if (last && last.x === p.x && last.y === p.y) continue;
      if (out.length >= 2) {
        const a = out[out.length - 2];
        const b = out[out.length - 1];
        if ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y)) {
          out[out.length - 1] = p;
          continue;
        }
      }
      out.push({ x: p.x, y: p.y });
    }
    return out;
  }

  function routeStraight(p1, p2) {
    return [{ x: p1.x, y: p1.y }, { x: p2.x, y: p2.y }];
  }

  function routeElbow(p1, s1, p2, s2) {
    const stub = 18;
    const v1 = sideVec(s1);
    const v2 = sideVec(s2);
    const a = { x: p1.x + v1.x * stub, y: p1.y + v1.y * stub };
    const b = { x: p2.x + v2.x * stub, y: p2.y + v2.y * stub };
    const pts = [{ x: p1.x, y: p1.y }, a];
    const h1 = isHoriz(s1);
    const h2 = isHoriz(s2);
    if (h1 && h2) {
      const midX = (a.x + b.x) / 2;
      pts.push({ x: midX, y: a.y }, { x: midX, y: b.y });
    } else if (!h1 && !h2) {
      const midY = (a.y + b.y) / 2;
      pts.push({ x: a.x, y: midY }, { x: b.x, y: midY });
    } else if (h1 && !h2) {
      pts.push({ x: b.x, y: a.y });
    } else {
      pts.push({ x: a.x, y: b.y });
    }
    pts.push(b, { x: p2.x, y: p2.y });
    return simplify(pts);
  }

  function polylineMid(pts) {
    let total = 0;
    const lens = [];
    for (let i = 1; i < pts.length; i++) {
      const L = dist(pts[i - 1], pts[i]);
      lens.push(L);
      total += L;
    }
    let remain = total / 2;
    for (let i = 1; i < pts.length; i++) {
      if (remain <= lens[i - 1] || i === pts.length - 1) {
        const t = lens[i - 1] ? remain / lens[i - 1] : 0;
        return {
          x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t,
          y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t,
        };
      }
      remain -= lens[i - 1];
    }
    return pts[0];
  }

  function isOrthogonal(pts) {
    for (let i = 1; i < pts.length; i++) {
      if (pts[i].x !== pts[i - 1].x && pts[i].y !== pts[i - 1].y) return false;
    }
    return pts.length >= 2;
  }

  function collectAlign(moving, others, threshold) {
    const mb = unionBounds(moving);
    const guides = [];
    let dx = 0;
    let dy = 0;
    let bestX = threshold + 1;
    let bestY = threshold + 1;
    const mXs = [
      { v: mb.x, k: "l" },
      { v: mb.cx, k: "c" },
      { v: mb.r, k: "r" },
    ];
    const mYs = [
      { v: mb.y, k: "t" },
      { v: mb.cy, k: "m" },
      { v: mb.b, k: "b" },
    ];
    for (const o of others) {
      const ob = bounds(o);
      const oXs = [ob.x, ob.cx, ob.r];
      const oYs = [ob.y, ob.cy, ob.b];
      for (const mx of mXs) {
        for (const ox of oXs) {
          const d = ox - mx.v;
          if (Math.abs(d) < Math.abs(bestX) && Math.abs(d) <= threshold) {
            bestX = d;
            dx = d;
          }
        }
      }
      for (const my of mYs) {
        for (const oy of oYs) {
          const d = oy - my.v;
          if (Math.abs(d) < Math.abs(bestY) && Math.abs(d) <= threshold) {
            bestY = d;
            dy = d;
          }
        }
      }
    }
    const snapped = {
      x: mb.x + (Math.abs(bestX) <= threshold ? dx : 0),
      y: mb.y + (Math.abs(bestY) <= threshold ? dy : 0),
      w: mb.w,
      h: mb.h,
    };
    snapped.r = snapped.x + snapped.w;
    snapped.b = snapped.y + snapped.h;
    snapped.cx = snapped.x + snapped.w / 2;
    snapped.cy = snapped.y + snapped.h / 2;
    for (const o of others) {
      const ob = bounds(o);
      for (const ox of [ob.x, ob.cx, ob.r]) {
        if (Math.abs(ox - snapped.x) < 0.51 || Math.abs(ox - snapped.cx) < 0.51 || Math.abs(ox - snapped.r) < 0.51) {
          guides.push({
            type: "v",
            x: ox,
            y1: Math.min(snapped.y, ob.y) - 12,
            y2: Math.max(snapped.b, ob.b) + 12,
          });
        }
      }
      for (const oy of [ob.y, ob.cy, ob.b]) {
        if (Math.abs(oy - snapped.y) < 0.51 || Math.abs(oy - snapped.cy) < 0.51 || Math.abs(oy - snapped.b) < 0.51) {
          guides.push({
            type: "h",
            y: oy,
            x1: Math.min(snapped.x, ob.x) - 12,
            x2: Math.max(snapped.r, ob.r) + 12,
          });
        }
      }
    }
    return {
      dx: Math.abs(bestX) <= threshold ? dx : 0,
      dy: Math.abs(bestY) <= threshold ? dy : 0,
      guides: dedupeGuides(guides),
    };
  }

  function dedupeGuides(guides) {
    const map = new Map();
    for (const g of guides) {
      const key = g.type === "v" ? "v:" + g.x.toFixed(2) : "h:" + g.y.toFixed(2);
      const prev = map.get(key);
      if (!prev) {
        map.set(key, { type: g.type, x: g.x, y: g.y, x1: g.x1, x2: g.x2, y1: g.y1, y2: g.y2 });
        continue;
      }
      if (g.type === "v") {
        prev.y1 = Math.min(prev.y1, g.y1);
        prev.y2 = Math.max(prev.y2, g.y2);
      } else {
        prev.x1 = Math.min(prev.x1, g.x1);
        prev.x2 = Math.max(prev.x2, g.x2);
      }
    }
    return Array.from(map.values());
  }

  function alignShapes(shapes, mode) {
    if (shapes.length < 2) return;
    const u = unionBounds(shapes);
    for (const s of shapes) {
      if (mode === "left") s.x = u.x;
      if (mode === "right") s.x = u.r - s.w;
      if (mode === "center") s.x = u.cx - s.w / 2;
      if (mode === "top") s.y = u.y;
      if (mode === "bottom") s.y = u.b - s.h;
      if (mode === "middle") s.y = u.cy - s.h / 2;
    }
  }

  function distributeShapes(shapes, axis) {
    if (shapes.length < 3) return;
    const sorted = shapes.slice().sort((a, b) => (axis === "h" ? a.x - b.x : a.y - b.y));
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    if (axis === "h") {
      const span = last.x + last.w - first.x;
      const totalW = sorted.reduce((n, s) => n + s.w, 0);
      const gap = (span - totalW) / (sorted.length - 1);
      let x = first.x;
      for (const s of sorted) {
        s.x = x;
        x += s.w + gap;
      }
    } else {
      const span = last.y + last.h - first.y;
      const totalH = sorted.reduce((n, s) => n + s.h, 0);
      const gap = (span - totalH) / (sorted.length - 1);
      let y = first.y;
      for (const s of sorted) {
        s.y = y;
        y += s.h + gap;
      }
    }
  }

  function wrapLines(text, maxWidth, measure) {
    const raw = String(text || "");
    if (!raw) return [""];
    const paragraphs = raw.split("\n");
    const lines = [];
    for (const para of paragraphs) {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) {
        lines.push("");
        continue;
      }
      let line = words[0];
      for (let i = 1; i < words.length; i++) {
        const next = line + " " + words[i];
        if (measure(next) <= maxWidth) line = next;
        else {
          lines.push(line);
          line = words[i];
        }
      }
      lines.push(line);
    }
    return lines;
  }

  global.TamsorinGeom = {
    GRID,
    SNAP,
    ANCHORS,
    clamp,
    dist,
    bounds,
    unionBounds,
    anchors,
    nearestAnchor,
    parallelogramPts,
    hitShape,
    hitPolyline,
    snapValue,
    routeStraight,
    routeElbow,
    polylineMid,
    isOrthogonal,
    collectAlign,
    alignShapes,
    distributeShapes,
    wrapLines,
    distToSeg,
  };
})(window);

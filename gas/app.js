
(function () {
  'use strict';

  var DATA_URL = 'data.json';
  var VBW = 1000, VBH = 820;

  var TYPES = [
    { key: '气瓶柜', color: '#d9822b' },
    { key: '用气端', color: '#3b74a8' },
    { key: '通风柜', color: '#5f8fbf' },
    { key: '手套箱', color: '#4a6fa5' },
    { key: '配气盘', color: '#c2784a' },
    { key: '走廊',   color: '#aab3bd' },
    { key: '区域',   color: '#e0b48c' },
    { key: '实验台', color: '#10b981' },
    { key: '水槽',   color: '#06b6d4' },
    { key: '门',     color: '#a3a3a3' },
    { key: '其他',   color: '#94a3b8' }
  ];
  function shade(hex, k) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return hex;
    var n = parseInt(m[1], 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.round(r * k); g = Math.round(g * k); b = Math.round(b * k);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }
  function isNearWhite(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return true;
    var n = parseInt(m[1], 16);
    return ((n >> 16) & 255) > 240 && ((n >> 8) & 255) > 240 && (n & 255) > 240;
  }

  /* 颜色向白色混合（f 越大越浅），给新元素做柔和的默认填充 */
  function lighten(hex, f) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return '#ffffff';
    var n = parseInt(m[1], 16);
    function mix(c) { return Math.min(255, Math.round(c + (255 - c) * f)); }
    return '#' + ((1 << 24) + (mix((n >> 16) & 255) << 16) + (mix((n >> 8) & 255) << 8) + mix(n & 255)).toString(16).slice(1);
  }

  /* 规范成 input[type=color] 需要的 #rrggbb 小写格式 */
  function normColor(hex) {
    var m = /^#?([0-9a-fA-F]{6})$/.exec(String(hex || ''));
    return m ? '#' + m[1].toLowerCase() : '';
  }

  function typeColor(t) {
    for (var i = 0; i < TYPES.length; i++) if (TYPES[i].key === t) return TYPES[i].color;
    return '#94a3b8';
  }

  var S = {
    lines: [], elements: [], plan: {}, planRects: [],
    selLine: null, selEl: null,
    editing: false, q: '', typeFilter: '',
    placing: null, newType: '其他',
    elEditId: null, elNew: null, lineEditId: null, level: 'high',
    drag: null, lastDrag: 0, draftRect: null
  };

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(msg, ms) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('show'); }, ms || 2200);
  }
  function px(x) { return (x * VBW).toFixed(1); }
  function py(y) { return (y * VBH).toFixed(1); }
  function svgEl(tag, attrs) {
    var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs || {}).forEach(function (k) { if (attrs[k] !== '') el.setAttribute(k, attrs[k]); });
    return el;
  }
  function r3(v) { return Math.round(v * 1000) / 1000; }
  function findEl(id) { for (var i = 0; i < S.elements.length; i++) if (S.elements[i].id === id) return S.elements[i]; return null; }
  function findLine(id) { for (var i = 0; i < S.lines.length; i++) if (S.lines[i].id === id) return S.lines[i]; return null; }
  function elCenter(e) { return { x: r3(e.x + e.w / 2), y: r3(e.y + e.h / 2) }; }

  async function loadData() {
    try {
      var r = await fetch(DATA_URL + '?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var j = await r.json();
      S.lines = Array.isArray(j.lines) ? j.lines : [];
      S.elements = Array.isArray(j.elements) ? j.elements : [];
      S.plan = j.plan || {};
      S.document = j; S.updatedAt = j.updatedAt || ''; S.loaded = true;
      try {
        var pr = await fetch('plan.json?t=' + Date.now(), { cache: 'no-store' });
        if (pr.ok) { var pj = await pr.json(); S.planRects = Array.isArray(pj.rects) ? pj.rects : []; }
      } catch (e) { S.planRects = []; }
      setStatus('已加载 ' + S.lines.length + ' 条气路 · ' + S.elements.length + ' 个元素', 'ok');
    } catch (e) {
      setStatus('读取失败：' + e.message, 'warn');
    }
    if (S.loaded) initWorkspace();
    renderAll();
  }

  function setStatus(txt, cls) {
    var el = $('#status'); el.textContent = txt;
    el.className = 'pill' + (cls ? ' ' + cls : '');
  }

  /* ================= 画布 ================= */
  function drawBase() {
    var g = $('#base');
    if (!g) return;
    g.innerHTML = '';
    (S.planRects || []).forEach(function (r) {
      /* 线稿本身只有 1 个单位粗，向外扩 0.7 让墙看起来更实 */
      var pad = 0.7;
      g.appendChild(svgEl('rect', {
        x: (r[0] - pad).toFixed(2), y: (r[1] - pad).toFixed(2),
        width: (r[2] + pad * 2).toFixed(2), height: (r[3] + pad * 2).toFixed(2),
        fill: '#3f4c5c', 'shape-rendering': 'crispEdges'
      }));
    });
  }

  function drawFurniture() {
    var g = $('#furn');
    if (!g) return;
    g.innerHTML = '';

    /* 搜索词：元素自身文字匹配，或所在气路的文字匹配 → 不淡化 */
    var q = S.q.trim().toLowerCase();
    var selLine = S.selLine ? findLine(S.selLine) : null;

    function elMatches(e) { return elementMatches(e); }

    /* 背景（走廊 → 区域）先画，普通元素后画 */
    function zRank(e) { return e.type === '走廊' ? 0 : (e.type === '区域' ? 1 : 2); }
    var ordered = S.elements.slice().sort(function (a, b) { return zRank(a) - zRank(b); });

    ordered.forEach(function (e) {
      if (!showElementOnMap(e)) return;
      var c = typeColor(e.type);
      var sel = S.selEl === e.id;
      var dim = (q || S.typeFilter || S.gasFilter) ? !elMatches(e) : false;
      /* 选中气路时，高亮它的气源端 / 用气端元素 */
      var isEnd = relatedElementIds().indexOf(e.id) >= 0 && !sel;

      if (e.type === '走廊') {
        var cb = svgEl('rect', {
          x: px(e.x), y: py(e.y), width: px(e.w), height: py(e.h),
          fill: '#bfbfbf', stroke: 'none'
        });
        cb.setAttribute('data-eid', e.id);
        g.appendChild(cb);
        if (e.name && e.name.length <= 3) {
          var zt = svgEl('text', {
            x: (parseFloat(px(e.x)) + parseFloat(px(e.w)) / 2).toFixed(1),
            y: (parseFloat(py(e.y)) + parseFloat(py(e.h)) / 2 + 4).toFixed(1),
            'text-anchor': 'middle', 'font-size': 16, 'font-weight': 700,
            fill: '#5b6472', 'pointer-events': 'none'
          });
          zt.textContent = e.name;
          g.appendChild(zt);
        }
        return;
      }

      var ec = e.color || null;
      var fillC = ec || '#ffffff';
      var strokeC = sel ? '#1d6fb8' : (isEnd ? '#f59e0b' : (ec && !isNearWhite(ec) ? shade(ec, 0.62) : c));
      var box = svgEl('rect', {
        x: px(e.x), y: py(e.y), width: px(e.w), height: py(e.h),
        rx: 3, fill: fillC, 'fill-opacity': dim ? '0.15' : '1',
        stroke: strokeC, 'stroke-width': (sel || isEnd) ? 3 : 1.8
      });
      box.setAttribute('data-eid', e.id);
      box.setAttribute('role', 'button'); box.setAttribute('tabindex', '0');
      box.setAttribute('aria-label', e.name + ' · ' + e.id);
      box.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); selectElement(e.id, true); } });
      /* 悬停提示（原生 title） */
      var ti = svgEl('title', {});
      ti.textContent = (e.name || e.id) + (e.type ? '（' + e.type + '）' : '');
      box.appendChild(ti);
      g.appendChild(box);

      /* 类型色细条，保留分类识别 */
      if (parseFloat(px(e.w)) > 14) {
        g.appendChild(svgEl('rect', {
          x: px(e.x), y: py(e.y), width: 3.2, height: py(e.h),
          rx: 1.5, fill: c, 'fill-opacity': dim ? '0.15' : '0.85'
        }));
      }

      var bw = parseFloat(px(e.w)), bh = parseFloat(py(e.h));
      var name = e.name || '';
      if (!name) return;

      function emWidth(txt, size) {
        var wsum = 0;
        for (var i = 0; i < txt.length; i++) {
          wsum += (/[\u4e00-\u9fa5]/.test(txt.charAt(i))) ? 1 : 0.56;
        }
        return wsum * size;
      }

      var inside = bw >= 26 && bh >= 9;
      var fs = inside ? Math.min(10.5, Math.max(6, bh - 3.2)) : 8.5;
      var shown = name;

      if (inside) {
        while (fs > 5.5 && emWidth(name, fs) > bw - 8) fs -= 0.4;
        if (emWidth(name, fs) > bw - 8) {
          while (shown.length > 1 && emWidth(shown + '…', fs) > bw - 8) shown = shown.slice(0, -1);
          shown = shown + '…';
        }
      }

      var tx = bw / 2;
      var ty = inside ? (bh / 2 + fs * 0.35) : -3.5;

      var tEl = svgEl('text', {
        x: (parseFloat(px(e.x)) + tx).toFixed(1),
        y: (parseFloat(py(e.y)) + ty).toFixed(1),
        'text-anchor': 'middle', 'font-size': fs,
        fill: sel ? '#0f3f66' : '#1f2d3d', 'font-weight': 650,
        stroke: '#ffffff', 'stroke-width': inside ? 2 : 3,
        opacity: dim ? '0.18' : '1',
        'paint-order': 'stroke', 'pointer-events': 'none'
      });
      tEl.textContent = shown;
      g.appendChild(tEl);

      /* 选中时画尺寸线（参考图的标注风格） */
      if (sel && S.editing) drawDims(g, e);
    });

    var host = $('#markers');
    host.innerHTML = '';
    if (!S.editing) return;

    S.elements.forEach(function (e) {
      if ((e.type === '走廊' || e.type === '区域') && S.selEl !== e.id) return;
      var hit = document.createElement('div');
      hit.className = 'el-hit';
      hit.setAttribute('data-eid', e.id);
      hit.style.cssText = 'left:' + (e.x * 100) + '%;top:' + (e.y * 100) + '%;' +
        'width:' + (e.w * 100) + '%;height:' + (e.h * 100) + '%;';
      hit.addEventListener('pointerdown', function (ev) { onElDown(ev, e.id, 'move'); });
      hit.addEventListener('click', function (ev) { ev.stopPropagation(); });
      host.appendChild(hit);
    });

    /* 选中元素的缩放手柄 */
    if (S.selEl) {
      var e2 = findEl(S.selEl);
      if (e2) {
        var h = document.createElement('div');
        h.className = 'el-handle'; h.style.pointerEvents = 'auto';
        h.style.left = ((e2.x + e2.w) * 100) + '%';
        h.style.top = ((e2.y + e2.h) * 100) + '%';
        h.addEventListener('pointerdown', function (ev) { onElDown(ev, e2.id, 'resize'); });
        host.appendChild(h);
      }
    }
  }

  /* 每单位对应的毫米数（由 CAD 上 9600mm 房间宽度反推） */
  var MM_PER_UNIT = 12.1;

  function fmtM(unitsVal) {
    var m = unitsVal * MM_PER_UNIT / 1000;
    return (m >= 1 ? m.toFixed(2) : (m * 100).toFixed(0) + ' cm');
  }

  /* 在元素下方画宽度尺寸线，右侧画高度尺寸线 */
  function drawDims(g, e) {
    var x = parseFloat(px(e.x)), y = parseFloat(py(e.y));
    var w = parseFloat(px(e.w)), h = parseFloat(py(e.h));
    var col = '#3b82f6';
    var off = 14;

    /* 宽度（下方） */
    var yb = y + h + off;
    g.appendChild(svgEl('line', { x1: x, y1: yb, x2: x + w, y2: yb, stroke: col, 'stroke-width': 1.1 }));
    g.appendChild(svgEl('line', { x1: x, y1: yb - 4, x2: x, y2: yb + 4, stroke: col, 'stroke-width': 1.1 }));
    g.appendChild(svgEl('line', { x1: x + w, y1: yb - 4, x2: x + w, y2: yb + 4, stroke: col, 'stroke-width': 1.1 }));
    var t1 = svgEl('text', {
      x: (x + w / 2).toFixed(1), y: (yb + 12).toFixed(1),
      'text-anchor': 'middle', 'font-size': 10.5, fill: col, 'font-weight': 700,
      stroke: '#ffffff', 'stroke-width': 3, 'paint-order': 'stroke'
    });
    t1.textContent = (e.w * 100).toFixed(1) + '%';
    g.appendChild(t1);

    /* 高度（右侧） */
    var xr = x + w + off;
    g.appendChild(svgEl('line', { x1: xr, y1: y, x2: xr, y2: y + h, stroke: col, 'stroke-width': 1.1 }));
    g.appendChild(svgEl('line', { x1: xr - 4, y1: y, x2: xr + 4, y2: y, stroke: col, 'stroke-width': 1.1 }));
    g.appendChild(svgEl('line', { x1: xr - 4, y1: y + h, x2: xr + 4, y2: y + h, stroke: col, 'stroke-width': 1.1 }));
    var t2 = svgEl('text', {
      x: (xr + 5).toFixed(1), y: (y + h / 2 + 3.5).toFixed(1),
      'font-size': 10.5, fill: col, 'font-weight': 700,
      stroke: '#ffffff', 'stroke-width': 3, 'paint-order': 'stroke'
    });
    t2.textContent = (e.h * 100).toFixed(1) + '%';
    g.appendChild(t2);
  }

  function lineColor(l) {
    if (l.kind === 'reserved') return '#94a3b8';
    return l.level === 'low' ? '#2563eb' : '#dc2626';
  }
  function routeD(l) {
    var sx = l.source.x, sy = l.source.y, ex = l.user.x, ey = l.user.y;
    if (Math.abs(ey - sy) >= Math.abs(ex - sx) * 0.35) {
      var my = (sy + ey) / 2;
      return 'M' + px(sx) + ',' + py(sy) + ' L' + px(sx) + ',' + py(my) +
             ' L' + px(ex) + ',' + py(my) + ' L' + px(ex) + ',' + py(ey);
    }
    var mx = (sx + ex) / 2;
    return 'M' + px(sx) + ',' + py(sy) + ' L' + px(mx) + ',' + py(sy) +
           ' L' + px(mx) + ',' + py(ey) + ' L' + px(ex) + ',' + py(ey);
  }

  function drawLines() {
    /* 按需求：画布上不画气路连线，只保留元素方框。
       气路关系仍然保存在数据里，可在右侧详情与左侧清单中查看/编辑。 */
    var g = $('#lines'), hl = $('#hl');
    if (g) g.innerHTML = '';
    if (hl) hl.innerHTML = '';
  }

  /* ================= 元素拖动/缩放 ================= */
  function onElDown(ev, id, mode) {
    if (!S.editing) return;
    ev.preventDefault(); ev.stopPropagation();
    var wrap = $('#mapWrap'), rect = wrap.getBoundingClientRect();
    var e = findEl(id);
    if (!e) return;
    S.drag = { id: id, mode: mode, x0: ev.clientX, y0: ev.clientY,
               orig: { x: e.x, y: e.y, w: e.w, h: e.h }, moved: false };
    S.selEl = id; S.selLine = null;
    /* 点击（未拖动）也要立即呈现选中高亮与详情 */
    drawFurniture(); renderElementList(); renderDetail();

    var move = function (ev2) {
      if (!S.drag) return;
      var dx = (ev2.clientX - S.drag.x0) / rect.width;
      var dy = (ev2.clientY - S.drag.y0) / rect.height;
      if (Math.abs(dx) > 0.002 || Math.abs(dy) > 0.002) S.drag.moved = true;
      var o = S.drag.orig;
      if (mode === 'move') {
        e.x = r3(Math.max(0, Math.min(1 - o.w, o.x + dx)));
        e.y = r3(Math.max(0, Math.min(1 - o.h, o.y + dy)));
      } else {
        e.w = r3(Math.max(0.02, Math.min(1 - e.x, o.w + dx)));
        e.h = r3(Math.max(0.02, Math.min(1 - e.y, o.h + dy)));
      }
      syncLineEnds(e.id);
      drawFurniture(); drawLines();
    };
    var up = function () {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      if (S.drag && S.drag.moved) {
        S.lastDrag = Date.now();
        renderElementList(); renderDetail();
        saveData('调整元素：' + e.name);
      }
      setTimeout(function () { S.drag = null; }, 0);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
  }

  function syncLineEnds(changedId, geometryChanged) {
    S.lines.forEach(function (l) {
      if (l.source.elementId && (!changedId || l.source.elementId === changedId)) {
        var se = findEl(l.source.elementId);
        if (se) { var c1 = elCenter(se); if (geometryChanged !== false) { l.source.x = c1.x; l.source.y = c1.y; } l.source.name = se.name; }
      }
      if (l.user.elementId && (!changedId || l.user.elementId === changedId)) {
        var ue = findEl(l.user.elementId);
        if (ue) { var c2 = elCenter(ue); if (geometryChanged !== false) { l.user.x = c2.x; l.user.y = c2.y; } l.user.name = ue.name; }
      }
    });
  }

  /* ================= 放置元素（按住拖拽，实时预览） ================= */
  function clamp01(v) { return Math.max(0, Math.min(1, v)); }
  function pointOf(ev) {
    var rect = $('#mapWrap').getBoundingClientRect();
    return {
      x: clamp01((ev.clientX - rect.left) / rect.width),
      y: clamp01((ev.clientY - rect.top) / rect.height)
    };
  }

  /* 拖动中的虚线预览框 */
  function drawDraft() {
    var g = $('#draft');
    if (!g) return;
    g.innerHTML = '';
    var d = S.draftRect;
    if (!d) return;
    var x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1);
    var w = Math.abs(d.x1 - d.x0), h = Math.abs(d.y1 - d.y0);
    var c = typeColor(S.newType);

    g.appendChild(svgEl('rect', {
      x: px(x), y: py(y), width: px(w), height: py(h),
      rx: 5, fill: c, 'fill-opacity': '0.18',
      stroke: c, 'stroke-width': 1.8, 'stroke-dasharray': '6 4'
    }));

    /* 尺寸标签 */
    var label = (w * 100).toFixed(0) + '% × ' + (h * 100).toFixed(0) + '%';
    var ty = py(y) - 4;
    if (ty < 12) ty = py(y + h) + 12;
    var tx = px(x);
    var txt = svgEl('text', {
      x: tx, y: ty, 'font-size': 10.5, fill: c, 'font-weight': 700,
      stroke: '#ffffff', 'stroke-width': 3, 'paint-order': 'stroke'
    });
    txt.textContent = label;
    g.appendChild(txt);
  }

  function bindPlacing() {
    var wrap = $('#mapWrap');

    wrap.addEventListener('pointerdown', function (ev) {
      if (!S.editing || S.placing !== 'element') return;
      if (ev.target.closest && ev.target.closest('[data-eid]')) return;
      if (ev.button !== undefined && ev.button !== 0) return;
      ev.preventDefault();

      var p = pointOf(ev);
      S.draftRect = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, moved: false };
      drawDraft();
      showTip('拖出方框大小，松手后命名（也可以直接单击放一个小方框）');
      try { wrap.setPointerCapture(ev.pointerId); } catch (e) { /* 忽略 */ }
    });

    wrap.addEventListener('pointermove', function (ev) {
      if (!S.draftRect) return;
      ev.preventDefault();
      var p = pointOf(ev);
      if (Math.abs(p.x - S.draftRect.x0) > 0.004 || Math.abs(p.y - S.draftRect.y0) > 0.004) {
        S.draftRect.moved = true;
      }
      S.draftRect.x1 = p.x;
      S.draftRect.y1 = p.y;
      drawDraft();
    });

    var finish = function (ev) {
      if (!S.draftRect) return;
      var d = S.draftRect;
      S.draftRect = null;
      drawDraft();

      var x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1);
      var w = Math.abs(d.x1 - d.x0), h = Math.abs(d.y1 - d.y0);

      /* 只是点了一下（几乎没拖动）→ 用默认尺寸居中 */
      if (w < 0.015 || h < 0.015) {
        w = 0.10; h = 0.05;
        x = clamp01(x - w / 2);
        y = clamp01(y - h / 2);
      }
      if (x + w > 1) x = 1 - w;
      if (y + h > 1) y = 1 - h;

      var e = {
        id: uniqueId('E'), type: S.newType, name: '',
        x: r3(x), y: r3(y), w: r3(Math.max(0.02, w)), h: r3(Math.max(0.02, h)), note: '',
        color: lighten(typeColor(S.newType), 0.72)
      };
      S.elements.push(e);
      S.selEl = e.id;
      S.elNew = e.id;   /* 尚未命名：取消弹窗时移除，避免残留「未命名」元素 */
      stopPlacing();
      drawFurniture();
      renderElementList(); renderDetail();
      openElModal(e.id);
    };

    wrap.addEventListener('pointerup', finish);
    wrap.addEventListener('pointercancel', function () { S.draftRect = null; drawDraft(); });
  }

  function showTip(msg) {
    var t = $('#tip');
    if (!msg) { t.classList.remove('show'); t.textContent = ''; return; }
    t.textContent = msg; t.classList.add('show');
  }
  function startPlacing() {
    var bg = ['走廊', '区域'];
    S.newType = (S.typeFilter && bg.indexOf(S.typeFilter) < 0) ? S.typeFilter : '其他';
    S.placing = 'element';
    S.draftRect = null;
    drawDraft();
    $('#mapWrap').classList.add('armed');
    showTip('按住鼠标拖出「' + S.newType + '」的大小，松手后命名');
    setStatus('拖拽绘制中…', 'warn');
  }
  function stopPlacing() {
    S.placing = null;
    S.draftRect = null;
    drawDraft();
    $('#mapWrap').classList.remove('armed');
    showTip('');
    setStatus(S.editing ? '编辑模式' : '浏览模式', S.editing ? 'warn' : '');
  }

  /* ================= 元素弹窗 ================= */
  function openElModal(id) {
    var e = findEl(id);
    if (!e) return;
    S.elEditId = id;
    $('#elTitle').textContent = '元素：' + (e.name || '未命名');
    $('#elHint').textContent = e.id + ' · 可拖动位置或输入精确尺寸；修改仅存为草稿。';
    $('#elName').value = e.name || '';
    $('#elType').value = e.type || '其他';
    $('#elNote').value = e.note || '';
    $('#elZone').value = e.zone || '';
    $('#elIsCabinet').checked = isCabinet(e);
    $('#elOwner').innerHTML = '<option value="">不归属气瓶柜</option>' + S.elements.filter(function (parent) { return parent.id !== e.id && isCabinet(parent); }).map(function (parent) { return '<option value="' + esc(parent.id) + '">' + esc(parent.name) + ' · ' + esc(parent.id) + '</option>'; }).join('');
    $('#elOwner').value = e.ownerId || '';
    updateOwnerField();
    $('#elX').value = (e.x * 100).toFixed(1);
    $('#elY').value = (e.y * 100).toFixed(1);
    $('#elW').value = (e.w * 100).toFixed(1);
    $('#elH').value = (e.h * 100).toFixed(1);
    $('#elColor').value = normColor(e.color) || normColor(typeColor(e.type)) || '#ffffff';
    ['elX','elY','elW','elH','elColor'].forEach(function (id) { $('#' + id)._initial = $('#' + id).value; });
    $('#elModal').classList.add('open');
    $('#elName').focus();
  }

  /* 关闭弹窗；若是刚放置、尚未命名的元素则一并移除，不留残件 */
  function closeElModal() {
    $('#elModal').classList.remove('open');
    if (S.elNew) {
      var nid = S.elNew;
      S.elNew = null;
      S.elements = S.elements.filter(function (x) { return x.id !== nid; });
      if (S.selEl === nid) S.selEl = null;
      drawFurniture(); renderTypeChips(); renderElementList(); renderDetail();
    }
  }

  function bindElModal() {
    $('#elCancel').addEventListener('click', closeElModal);
    $('#elColorReset').addEventListener('click', function () {
      $('#elColor').value = normColor(typeColor($('#elType').value)) || '#ffffff';
    });
    $('#elType').addEventListener('change', function () {
      $('#elColor').value = normColor(typeColor(this.value)) || '#ffffff';
      updateOwnerField();
    });
    $('#elIsCabinet').addEventListener('change', updateOwnerField);
    /* 回车保存 */
    $('#elModal').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && ev.target.tagName === 'INPUT') {
        ev.preventDefault();
        $('#elSave').click();
      }
    });
    $('#elSave').addEventListener('click', function () {
      var e = findEl(S.elEditId);
      if (!e) return;
      if (!$('#elName').value.trim()) { toast('请填写名称'); return; }
      var owner = !$('#ownerField').hidden ? $('#elOwner').value : '';
      if (owner && (!isCabinet(findEl(owner)) || owner === e.id)) { toast('请选择有效的所属气瓶柜'); return; }
      if (ownedGases(e.id).length && !$('#elIsCabinet').checked) { toast('请先调整柜内气体的归属，再取消气瓶柜用途'); return; }
      var values = ['elX','elY','elW','elH'].map(function (id) { return Number($('#' + id).value); });
      if (values.some(function (v, i) { return !isFinite(v) || (i < 2 ? v < 0 || v >= 100 : v < 1 || v > 100); }) || values[0] + values[2] > 100.01 || values[1] + values[3] > 100.01) { toast('位置与尺寸需在画布内，宽高至少 1%'); return; }
      var oldName = e.name;
      e.name = $('#elName').value.trim() || '未命名';
      e.type = $('#elType').value;
      e.note = $('#elNote').value.trim();
      if (e.zone !== undefined || $('#elZone').value.trim()) e.zone = $('#elZone').value.trim();
      if ($('#elIsCabinet').checked) e.role = 'cabinet'; else if (e.role === 'cabinet') delete e.role;
      if (owner) e.ownerId = owner; else delete e.ownerId;
      /* 几何：百分比 → 0~1，夹紧在画布内，宽高至少 1% */
      var gx = clamp01((parseFloat($('#elX').value) || 0) / 100);
      var gy = clamp01((parseFloat($('#elY').value) || 0) / 100);
      var gw = (parseFloat($('#elW').value) || e.w * 100) / 100;
      var gh = (parseFloat($('#elH').value) || e.h * 100) / 100;
      var geometryChanged = false;
      ['elX','elY','elW','elH'].forEach(function (id, index) { if ($('#' + id).value !== $('#' + id)._initial) { e[['x','y','w','h'][index]] = Number($('#' + id).value) / 100; geometryChanged = true; } });
      if ($('#elColor').value !== $('#elColor')._initial) e.color = $('#elColor').value || typeColor(e.type);
      /* 气源端改名时同步其气路的气体标签（约定 gas == 气源元素名） */
      var renamed = 0;
      S.lines.forEach(function (l) {
        if (l.source.elementId === e.id && l.gas !== e.name) { l.gas = e.name; renamed++; }
      });
      S.elNew = null;
      $('#elModal').classList.remove('open');
      syncLineEnds(e.id, geometryChanged);
      renderAll();
      saveData('元素：' + e.name);
      if (renamed) toast('已同步 ' + renamed + ' 条气路的气体标签' + (oldName ? '（' + oldName + ' → ' + e.name + '）' : ''));
    });
    $('#elDel').addEventListener('click', function () {
      var id = S.elEditId;
      var used = S.lines.filter(function (l) { return l.source.elementId === id || l.user.elementId === id; });
      var contents = ownedGases(id);
      if ((used.length || contents.length) && !window.confirm('删除该元素会移除 ' + used.length + ' 条直接关联气路；' + contents.length + ' 个柜内标签将解除归属并保留。确定？')) return;
      S.elNew = null;
      contents.forEach(function (child) { delete child.ownerId; });
      S.elements = S.elements.filter(function (x) { return x.id !== id; });
      S.lines = S.lines.filter(function (l) { return l.source.elementId !== id && l.user.elementId !== id; });
      if (S.selEl === id) S.selEl = null;
      $('#elModal').classList.remove('open');
      renderAll();
      saveData('删除元素');
    });
  }

  /* ================= 气路弹窗 ================= */
  function setLevel(v) {
    S.level = v;
    $$('#edLevelSeg button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-v') === v); });
  }
  function fillElSelect(sel, value, kind) {
    /* 按类型分组；气源端列表把气瓶柜/配气盘排前面，用气端列表把设备类排前面 */
    var ORDER = (kind === 'src'
      ? ['气瓶柜', '配气盘', '用气端', '通风柜', '手套箱', '实验台', '水槽', '门', '其他', '走廊', '区域']
      : ['用气端', '通风柜', '手套箱', '配气盘', '实验台', '其他', '气瓶柜', '水槽', '门', '走廊', '区域']);
    var groups = {};
    S.elements.forEach(function (e) {
      var t = e.type || '其他';
      (groups[t] = groups[t] || []).push(e);
    });
    var html = '<option value="">— 选择 —</option>';
    ORDER.concat(Object.keys(groups)).forEach(function (t) {
      var list = groups[t];
      if (!list) return;
      groups[t] = null; /* 已输出，避免重复 */
      html += '<optgroup label="' + esc(t) + ' · ' + list.length + '">' + list.map(function (e) {
        return '<option value="' + esc(e.id) + '">' + esc(e.name || e.id) + ' · ' + esc(e.id) + (e.zone ? '（' + esc(e.zone) + '）' : '') + '</option>';
      }).join('') + '</optgroup>';
    });
    sel.innerHTML = html;
    sel.value = value || '';
  }

  function openLineModal(id) {
    var l = id ? findLine(id) : null;
    S.lineEditId = id || null;
    setLevel(l ? l.level : 'unknown');
    $('#edTitle').textContent = l ? '编辑气路：' + l.gas : '新建气路';
    $('#edHint').textContent = '用编号区分同名位置。气体标签跟随气源名称；调整后先存草稿。';
    $('#edGas').value = l ? l.gas : '';
    $('#edName').value = l ? (l.name || '') : '';
    $('#edKind').value = l ? (l.kind || 'unknown') : 'unknown';
    fillElSelect($('#edSrc'), l ? (l.source.elementId || '') : '', 'src');
    fillElSelect($('#edUser'), l ? (l.user.elementId || '') : '', 'user');
    $('#edInlet').value = l ? (l.inlet || '') : '';
    $('#edOutlet').value = l ? (l.outlet || '') : '';
    $('#edPurity').value = l ? (l.purity || '') : '';
    $('#edConn').value = l ? (l.connector || '') : '';
    $('#edTube').value = l ? (l.tube || '') : '';
    $('#edNote').value = l ? (l.note || '') : '';
    $('#edVerified').checked = !!(l && l.verified);
    $('#edSrc').onchange = function () { var source = findEl(this.value); $('#edGas').value = source ? source.name : ''; };
    $('#edDel').style.display = l ? '' : 'none';
    $('#edDup').style.display = l ? '' : 'none';
    $('#lineModal').classList.add('open');
    $('#edGas').focus();
  }

  function bindLineModal() {
    $('#edCancel').addEventListener('click', function () { $('#lineModal').classList.remove('open'); });
    /* 回车保存 */
    $('#lineModal').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && ev.target.tagName === 'INPUT') {
        ev.preventDefault();
        $('#edSave').click();
      }
    });
    $$('#edLevelSeg button').forEach(function (b) {
      b.addEventListener('click', function () { setLevel(b.getAttribute('data-v')); });
    });

    $('#edSave').addEventListener('click', function () {
      var gas = $('#edGas').value.trim();
      var sid = $('#edSrc').value, uid = $('#edUser').value;
      if (!sid || !uid) { toast('请选择气源端与用气端'); return; }
      if (sid === uid) { toast('气源端与用气端不能是同一个元素'); return; }
      var se = findEl(sid), ue = findEl(uid);
      if (!se || !ue) { toast('元素不存在'); return; }
      gas = se.name;
      var c1 = elCenter(se), c2 = elCenter(ue);
      var rec = {
        id: S.lineEditId || uniqueId('L'),
        gas: gas, name: $('#edName').value.trim(),
        level: S.level, kind: $('#edKind').value, verified: $('#edVerified').checked,
        source: { elementId: sid, name: se.name, x: c1.x, y: c1.y },
        user: { elementId: uid, name: ue.name, x: c2.x, y: c2.y },
        inlet: $('#edInlet').value.trim(), outlet: $('#edOutlet').value.trim(),
        purity: $('#edPurity').value.trim(), connector: $('#edConn').value.trim(),
        tube: $('#edTube').value.trim(),
        note: $('#edNote').value.trim()
      };
      if (rec.verified && (rec.level === 'unknown' || rec.kind === 'unknown')) { toast('核实后请明确选择压力与状态'); return; }
      if (S.lineEditId) rec = Object.assign({},findLine(S.lineEditId),rec);
      var i = -1;
      for (var k = 0; k < S.lines.length; k++) if (S.lines[k].id === rec.id) { i = k; break; }
      if (i >= 0) S.lines[i] = rec; else S.lines.push(rec);
      $('#lineModal').classList.remove('open');
      S.selLine = rec.id; S.selEl = null;
      renderAll();
      saveData('更新气路：' + rec.gas);
    });

    $('#edDup').addEventListener('click', function () {
      var l = findLine(S.lineEditId);
      if (!l) return;
      var copy = JSON.parse(JSON.stringify(l));
      copy.id = uniqueId('L'); copy.verified = false;
      copy.level = l.level === 'low' ? 'high' : 'low';
      copy.note = (l.note ? l.note + ' ' : '') + '（同源另一压力支路）';
      S.lines.push(copy);
      $('#lineModal').classList.remove('open');
      S.selLine = copy.id; S.selEl = null;
      renderAll();
      saveData('同源新增' + (copy.level === 'low' ? '低压' : '高压') + '：' + copy.gas);
      toast('已复制为' + (copy.level === 'low' ? '低压' : '高压') + '支路');
    });

    $('#edDel').addEventListener('click', function () {
      var id = S.lineEditId;
      if (!id) return;
      if (!window.confirm('确定删除这条气路吗？')) return;
      S.lines = S.lines.filter(function (x) { return x.id !== id; });
      $('#lineModal').classList.remove('open');
      S.selLine = null;
      renderAll();
      saveData('删除气路');
    });
  }

  /* ================= 清单 ================= */
  function renderList() {
    var rows = filteredLines();
    $('#cnt').textContent = rows.length + ' / ' + S.lines.length;
    $('#list').innerHTML = rows.length ? rows.map(function (l) {
      return '<button class="li' + (S.selLine === l.id ? ' active' : '') + '" data-id="' + esc(l.id) + '"><span class="nm">' + esc(l.gas) + '</span><span class="to">' + esc(l.user.name) + '</span><small>' + esc(l.source.elementId) + ' → ' + esc(l.user.elementId) + '</small></button>';
    }).join('') : '<div class="empty">没有匹配的气路，试试设备名称或其他气体。</div>';
    $$('#list [data-id]').forEach(function (el) { el.onclick = function () { selectLine(el.getAttribute('data-id')); }; });
  }

  function renderTypeChips() {
    var counts = {}; S.elements.forEach(function (e) { counts[e.type] = (counts[e.type] || 0) + 1; });
    $('#typeChips').innerHTML = [{key:'',label:'全部'}].concat(TYPES.filter(function (t) { return counts[t.key]; }).map(function (t) { return {key:t.key,label:t.key + ' ' + counts[t.key]}; })).map(function (t) { return '<button class="chip' + (S.typeFilter === t.key ? ' on' : '') + '" data-type="' + esc(t.key) + '">' + esc(t.label) + '</button>'; }).join('');
    $$('#typeChips button').forEach(function (b) { b.onclick = function () { S.typeFilter = b.dataset.type; clearSelection(); renderAll(); }; });
  }

  function elementsOfType() {
    return S.elements.filter(function (e) { return !S.typeFilter || e.type === S.typeFilter; })
      .sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'zh'); });
  }
  function gasesOf(elId) {
    var children = ownedGases(elId).map(function (e) { return e.id; });
    return S.lines.filter(function (l) { return l.source.elementId === elId || l.user.elementId === elId || children.indexOf(l.source.elementId) >= 0; });
  }

  /* 当前筛选类型下：有哪些元素、合计涉及哪些气体 */
  function renderTypeSummary() { $('#typeSummary').style.display = 'none'; }

  function renderElementList() {
    var rows = S.elements.filter(function (e) { return (S.queryMode === 'all' || isDevice(e)) && (!S.typeFilter || e.type === S.typeFilter) && elementMatches(e); }).sort(function (a,b) { return a.name.localeCompare(b.name, 'zh'); });
    $('#elCount').textContent = rows.length + ' 项';
    $('#elList').innerHTML = rows.length ? rows.map(function (e) {
      return '<button class="el-row' + (S.selEl === e.id ? ' active' : '') + '" data-eid="' + esc(e.id) + '"><span class="tag" style="background:' + typeColor(e.type) + '">' + esc(isCabinet(e) ? '气瓶柜' : (e.type === '用气端' ? '设备' : e.type)) + '</span><span class="n">' + esc(e.name) + '<small>' + esc(e.id) + (e.zone ? ' · ' + esc(e.zone) : '') + '</small></span><span class="c">' + (isCabinet(e) ? ownedGases(e.id).length + ' 类气体' : gasesOf(e.id).length + ' 路') + '</span></button>';
    }).join('') : '<div class="empty">没有匹配的' + (S.queryMode === 'all' ? '元素' : '设备') + '，可清除筛选后重试。</div>';
    $$('#elList [data-eid]').forEach(function (b) { b.onclick = function () { selectElement(b.dataset.eid); }; });
  }

  /* ================= 详情 ================= */
  function renderDetail() {
    var host = $('#detail'), e = findEl(S.selEl), l = findLine(S.selLine);
    $('#detailCard').classList.toggle('selected', !!(e || l));
    $('#closeDetail').hidden = !(e || l);
    if (e) {
      var gs = gasesOf(e.id), contents = ownedGases(e.id), owner = findEl(e.ownerId);
      host.innerHTML = '<div class="dt"><div class="detail-eyebrow">' + esc(isCabinet(e) ? '气瓶柜' : e.type) + ' · ' + esc(e.id) + '</div><h3>' + esc(e.name) + '</h3><p class="detail-sub">' + (e.zone ? esc(e.zone) + ' · ' : '') + (isCabinet(e) ? contents.length + ' 类柜内气体 · ' + gs.length + ' 条已记录供气' : gs.length + ' 条气路') + (e.note ? ' · ' + esc(e.note) : '') + '</p>' +
        (owner ? '<p class="owner-note">所属气瓶柜：<button class="text-button" id="viewOwner">' + esc(owner.name) + '</button></p>' : '') +
        ((!S.editing && isDevice(e)) || isCabinet(e) ? '<button class="gas-menu-trigger" id="openGasMenu" aria-expanded="' + (S.gasPopup === e.id ? 'true' : 'false') + '"><span>' + (isCabinet(e) ? '柜内气体 · ' + contents.length + ' 类' : '关联气体 · ' + gs.length + ' 条气路') + '</span><span>展开 ↗</span></button>' : (gs.length ? '<div class="relation-cards">' + gs.map(function (r) { var other = findEl(r.source.elementId === e.id ? r.user.elementId : r.source.elementId); return '<button class="relation-card" data-line="' + esc(r.id) + '"><strong>' + esc(r.gas) + '</strong><span>' + esc(other ? other.name : '未绑定') + ' · ' + esc(other ? other.id : '') + '</span><small>查看对应位置 ↗</small></button>'; }).join('') + '</div>' : '<p class="empty">尚未录入关联气路</p>')) +
        '<div class="foot"><button class="sm" id="locateSelection">定位放大</button><button class="sm" id="shareSelection">复制直达链接</button>' + (S.editing ? '<button class="primary sm" id="dtElEdit">修改设备 / 标签</button><button class="sm" id="duplicateEl">复制元素</button><button class="sm" id="connectEl">新增关联气路</button>' : '') + '</div></div>';
      $$('#detail [data-line]').forEach(function (b) { b.onclick = function () { selectLine(b.dataset.line); }; });
      if ($('#openGasMenu')) $('#openGasMenu').onclick = function () { S.gasPopup = e.id; renderGasPopover(true); };
      if ($('#viewOwner')) $('#viewOwner').onclick = function () { selectElement(owner.id); };
      if ($('#dtElEdit')) $('#dtElEdit').onclick = function () { openElModal(e.id); };
      if ($('#duplicateEl')) $('#duplicateEl').onclick = duplicateElement;
      if ($('#connectEl')) $('#connectEl').onclick = function () { openLineModal(null); var isSource = e.type === '气瓶柜'; $('#' + (isSource ? 'edSrc' : 'edUser')).value = e.id; if (isSource) $('#edGas').value = e.name; };
    } else if (l) {
      host.innerHTML = '<div class="dt"><div class="detail-eyebrow">气路 ' + esc(l.id) + '</div><h3>' + esc(l.gas) + '</h3><div class="endpoint-pair"><button class="endpoint" data-el="' + esc(l.source.elementId) + '"><small>气源标签</small><strong>' + esc(l.source.name) + '</strong><span>' + esc(l.source.elementId) + '</span></button><span>→</span><button class="endpoint" data-el="' + esc(l.user.elementId) + '"><small>用气端</small><strong>' + esc(l.user.name) + '</strong><span>' + esc(l.user.elementId) + '</span></button></div><p class="state-note">' + statusText(l) + '</p>' +
        '<details class="parameters"><summary>压力、纯度与管路参数</summary><div class="kv">' + [['进气',l.inlet],['输出',l.outlet],['纯度',l.purity],['接头',l.connector],['管路',l.tube],['备注',l.note]].map(function (p) { return '<div class="k">' + p[0] + '</div><div>' + esc(p[1] || '未录入') + '</div>'; }).join('') + '</div></details><div class="foot"><button class="sm" id="locateSelection">定位两端</button><button class="sm" id="shareSelection">复制直达链接</button>' + (S.editing ? '<button class="primary sm" id="dtLineEdit">修改气路</button>' : '') + '</div></div>';
      $$('#detail [data-el]').forEach(function (b) { b.onclick = function () { selectElement(b.dataset.el); }; });
      if ($('#dtLineEdit')) $('#dtLineEdit').onclick = function () { openLineModal(l.id); };
    } else {
      host.innerHTML = '<div class="welcome"><span class="welcome-mark">⌖</span><h3>从一台设备开始</h3><p>点地图上的设备，查看它涉及的气体和对应标签位置。</p><p>也可搜索 H2、氢气、Ar 或设备名称。</p></div>';
    }
    if ($('#locateSelection')) $('#locateSelection').onclick = locateSelection;
    if ($('#shareSelection')) $('#shareSelection').onclick = shareSelection;
  }

  function selectElement(id, clearUnrelatedFilters) {
    var e = findEl(id);
    if (clearUnrelatedFilters && e && (!isDevice(e) || !elementMatches(e))) {
      S.q = ''; S.gasFilter = ''; S.typeFilter = ''; $('#q').value = '';
    }
    S.gasPopup = e && isDevice(e) && !S.editing ? id : null;
    S.selEl = id; S.selLine = null; updateLink(); renderAll();
  }
  function selectLine(id) {
    S.gasPopup = null;
    S.selLine = id; S.selEl = null; updateLink(); renderAll();
  }

  /* ================= 编辑开关 ================= */




  function bindEdit() {
    $('#btnEdit').onclick = function () {
      if (!S.loaded) return;
      closeElModal(); $('#lineModal').classList.remove('open'); stopPlacing();
      S.editing = !S.editing; S.typeFilter = ''; S.queryMode = S.editing ? 'all' : 'devices';
      S.gasPopup = null;
      $('#btnEdit').textContent = S.editing ? '完成编辑' : '调整布置';
      renderAll();
    };
    $('#btnAddEl').onclick = startPlacing;
    $('#btnAddLine').onclick = function () { if (!S.elements.length) { toast('请先添加元素'); return; } openLineModal(null); };
  }

  function startEdit() { if (!S.editing) $('#btnEdit').click(); }

  /* ================= 保存 ================= */



  async function saveData(msg) { checkpoint(msg); return true; }

  function bindExport() { $('#btnExport').onclick = exportData; }

  function renderAll() {
    drawBase(); drawFurniture(); drawLines(); renderList(); renderTypeChips(); renderElementList(); renderTypeSummary(); renderDetail(); renderWorkspace(); renderGasPopover();
  }

  function boot() {
    bindEdit(); bindElModal(); bindLineModal(); bindExport(); bindWorkspace();
    $('#elType').innerHTML = TYPES.map(function (t) { return '<option>' + t.key + '</option>'; }).join('');
    $('#q').addEventListener('input', function () {
      S.q = this.value; S.gasFilter = ''; clearSelection(); updateLink(); renderAll();
    });
    bindPlacing();
    bindCanvas();
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        /* 搜索框聚焦时 Esc 先清空搜索词 */
        var qEl = $('#q');
        if (document.activeElement === qEl && qEl.value) {
          setQuery('');
          return;
        }
        if (!publishBusy) { $('#publishModal').classList.remove('open'); $('#publishToken').value = ''; }
        closeElModal();
        $('#lineModal').classList.remove('open');
        stopPlacing();
      }
    });
    loadData();
  }

  /* 画布点击：选元素 / 点空白清除选择（浏览模式主要入口） */
  function anyModalOpen() { return !!document.querySelector('.modal.open'); }
  function bindCanvas() {
    $('#canvas').addEventListener('click', function (ev) {
      if (S.drag || S.placing || anyModalOpen() || Date.now() - S.lastDrag < 250) return;
      var t = ev.target.closest ? ev.target.closest('[data-eid]') : null;
      if (t) { selectElement(t.getAttribute('data-eid'), true); return; }
      if (S.selEl || S.selLine) {
        clearSelection(); updateLink(); renderAll();
      }
    });
  }

  // Queries use one index; source labels remain separate physical elements.
  function normalized(value) {
    return String(value || '').toLowerCase().replace(/[₀₁₂₃₄₅₆₇₈₉]/g, function (s) { return '₀₁₂₃₄₅₆₇₈₉'.indexOf(s); })
      .replace(/通风橱/g, '通风柜').replace(/氢气/g, 'h2').replace(/氮气/g, 'n2').replace(/氩气/g, 'ar').replace(/氧气/g, 'o2').replace(/氦气/g, 'he').replace(/二氧化碳/g, 'co2').replace(/一氧化碳/g, 'co').replace(/甲烷/g, 'ch4').replace(/\s+/g, '');
  }
  function isCabinet(e) { return !!e && e.role === 'cabinet'; }
  function ownedGases(id) { return S.elements.filter(function (e) { return e.ownerId === id; }); }
  function isDevice(e) { return isCabinet(e) || ['走廊','区域','气瓶柜','门','水槽'].indexOf(e.type) < 0; }
  function updateOwnerField() { $('#ownerField').hidden = $('#elType').value !== '气瓶柜' || $('#elIsCabinet').checked; }
  function showElementOnMap(e) {
    if (S.editing || e.type !== '气瓶柜' || isCabinet(e)) return true;
    var linked = !!e.ownerId || S.lines.some(function (l) { return l.source.elementId === e.id; });
    if (!linked) return true;
    var selected = findLine(S.selLine);
    return S.selEl === e.id || (selected && selected.source.elementId === e.id) || ((S.q || S.typeFilter || S.gasFilter) && elementMatches(e));
  }
  function lineMatches(l) {
    var se = findEl(l.source.elementId) || {}, ue = findEl(l.user.elementId) || {};
    if (S.typeFilter && se.type !== S.typeFilter && ue.type !== S.typeFilter) return false;
    if (S.gasFilter) return l.gas === S.gasFilter;
    var owner = findEl(se.ownerId) || {};
    return !S.q || normalized([l.id,l.gas,l.name,l.source.name,l.user.name,l.source.elementId,l.user.elementId,l.connector,l.purity,l.tube,l.inlet,l.outlet,l.note,se.type,se.zone,se.note,ue.type,ue.zone,ue.note,owner.name,owner.id].join(' ')).indexOf(normalized(S.q)) >= 0;
  }
  function filteredLines() { return S.lines.filter(lineMatches); }
  function elementMatches(e) {
    if (isCabinet(e) && ownedGases(e.id).some(function (child) { return (!S.gasFilter && S.q && normalized(child.name).indexOf(normalized(S.q)) >= 0) || (S.gasFilter && child.name === S.gasFilter); })) return true;
    if (!S.q && !S.gasFilter) return !S.typeFilter || e.type === S.typeFilter || gasesOf(e.id).some(lineMatches);
    if (!S.gasFilter && (!S.typeFilter || e.type === S.typeFilter) && normalized([e.id,e.name,e.type,e.zone,e.note].join(' ')).indexOf(normalized(S.q)) >= 0) return true;
    return gasesOf(e.id).some(lineMatches);
  }
  function relatedElementIds() {
    var lines = S.selEl ? gasesOf(S.selEl) : (S.selLine && findLine(S.selLine) ? [findLine(S.selLine)] : []);
    var ids = []; lines.forEach(function (l) { ids.push(l.source.elementId, l.user.elementId); }); return ids;
  }
  function clearSelection() { S.selEl = null; S.selLine = null; S.gasPopup = null; }
  function positionGasPopover() {
    var popup = $('#gasPopover'); if (popup.hidden) return;
    if (matchMedia('(max-width:760px)').matches) { popup.style.left = ''; popup.style.top = ''; return; }
    var rect = $('#canvas [data-eid="' + CSS.escape(S.gasPopup || '') + '"]');
    if (!rect) return;
    var box = rect.getBoundingClientRect(), bounds = $('#mapViewport').getBoundingClientRect();
    var width = popup.offsetWidth, height = popup.offsetHeight;
    var x = box.right + 12;
    if (x + width > Math.min(bounds.right,innerWidth) - 10) x = box.left - width - 12;
    x = Math.max(10,Math.min(innerWidth - width - 10,x));
    var y = Math.max(10,Math.min(innerHeight - height - 10,box.top + box.height / 2 - height / 2));
    popup.style.left = x + 'px'; popup.style.top = y + 'px';
  }
  function closeGasPopover(restoreFocus) {
    var id = S.gasPopup; S.gasPopup = null;
    var popup = $('#gasPopover'); popup.hidden = true; popup.classList.remove('open');
    document.body.classList.remove('gas-popover-open');
    if ($('#openGasMenu')) $('#openGasMenu').setAttribute('aria-expanded','false');
    if (restoreFocus && id) { var target = $('#canvas [data-eid="' + CSS.escape(id) + '"]'); if (target) target.focus({preventScroll:true}); }
  }
  function renderGasPopover(focus) {
    var e = findEl(S.gasPopup), popup = $('#gasPopover');
    if (!e || anyModalOpen() || S.placing) { closeGasPopover(); return; }
    var contents = ownedGases(e.id), gs = gasesOf(e.id);
    $('#gasPopoverKind').textContent = isCabinet(e) ? '柜内气体 · ' + contents.length + ' 类' : '设备供气 · ' + gs.length + ' 条气路';
    $('#gasPopoverTitle').textContent = e.name;
    var markup = '';
    if (isCabinet(e)) {
      markup = contents.map(function (child) {
        var users = gasesOf(child.id).filter(function (l) { return l.source.elementId === child.id; }).map(function (l) { return l.user.name; });
        return '<button class="relation-card inventory-card" data-el="' + esc(child.id) + '"><strong>' + esc(child.name) + '</strong><span>标签 ' + esc(child.id) + '</span><small>' + (users.length ? '已记录供气：' + esc(users.join('、')) : '尚未录入供气设备') + '</small></button>';
      }).join('') || '<p class="empty">尚未设置柜内气体。编辑气体标签可指定所属气瓶柜。</p>';
    } else {
      markup = gs.map(function (l) {
        return '<button class="relation-card" data-line="' + esc(l.id) + '"><strong>' + esc(l.gas) + '</strong><span>气源标签 ' + esc(l.source.elementId) + '</span><small>查看详情与原位置 ↗</small></button>';
      }).join('') || '<p class="empty">尚未录入关联气路</p>';
    }
    $('#gasPopoverBody').innerHTML = '<div class="relation-cards">' + markup + '</div>';
    $$('#gasPopoverBody [data-line]').forEach(function (b) { b.onclick = function () { selectLine(b.dataset.line); }; });
    $$('#gasPopoverBody [data-el]').forEach(function (b) { b.onclick = function () { selectElement(b.dataset.el); }; });
    document.body.classList.add('gas-popover-open');
    popup.hidden = false; popup.classList.add('open');
    positionGasPopover(); requestAnimationFrame(positionGasPopover);
    if (focus) $('#closeGasPopover').focus({preventScroll:true});
  }
  function setQuery(q, exact) {
    S.q = q || ''; S.gasFilter = exact ? q : ''; $('#q').value = S.q; clearSelection(); updateLink(); renderAll();
  }
  function statusText(l) {
    if (!l.verified) return '压力 / 在用状态待现场核实';
    var level = {high:'高压',low:'低压',unknown:'压力待核实'}[l.level] || '压力待核实';
    return level + ' · ' + ({gas:'在用',reserved:'备用',unknown:'状态待核实'}[l.kind] || '状态待核实') + ' · 已核实';
  }
  function formatWhen(iso) {
    if (!iso) return '未记录更新时间';
    var d = new Date(iso); return isNaN(d) ? '未记录更新时间' : d.toLocaleString('zh-CN', {timeZone:'Asia/Hong_Kong',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
  }
  function renderGases() {
    var groups = Object.create(null);
    filteredLines().forEach(function (l) { (groups[l.gas] || (groups[l.gas] = [])).push(l); });
    $('#gasList').innerHTML = Object.keys(groups).sort(function (a,b) { return a.localeCompare(b,'zh'); }).map(function (gas) {
      var rows = groups[gas], users = Object.create(null);
      rows.forEach(function (l) { users[l.user.elementId] = 1; });
      return '<button class="gas-row" data-gas="' + esc(gas) + '"><strong>' + esc(gas) + '</strong><span>' + rows.length + ' 条关系 · ' + Object.keys(users).length + ' 个用气端</span><small>查看所有位置 ↗</small></button>';
    }).join('') || '<div class="empty">没有匹配的气体标签</div>';
    $$('#gasList [data-gas]').forEach(function (b) { b.onclick = function () { setQuery(b.dataset.gas, true); S.queryMode = 'lines'; renderAll(); }; });
  }
  function renderWorkspace() {
    document.body.classList.toggle('editing', S.editing);
    $('#editbar').hidden = !S.editing;
    $('#allTab').hidden = !S.editing;
    $('#typeChips').hidden = !(S.editing && S.queryMode === 'all');
    $('#elList').hidden = S.queryMode !== 'devices' && S.queryMode !== 'all';
    $('#gasList').hidden = S.queryMode !== 'gases'; $('#linePane').hidden = S.queryMode !== 'lines';
    $$('.query-tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.mode === S.queryMode); b.setAttribute('aria-pressed', b.dataset.mode === S.queryMode ? 'true' : 'false'); });
    renderGases();
    var matching = S.elements.filter(function (e) { return isDevice(e) && elementMatches(e); }).length;
    $('#resultSummary').textContent = (S.q || S.typeFilter) ? '匹配 ' + matching + ' 个设备 · ' + filteredLines().length + ' 条气路' + (S.gasFilter ? ' · 精确标签' : '') : (S.editing ? '编辑模式显示全部气体标签 · 可拖动或修改归属' : '关联气体已收起 · 点设备或气瓶柜展开');
    $('#resetFilters').hidden = !(S.q || S.typeFilter); $('#clearSearch').hidden = !S.q;
    $('#inventory').textContent = S.elements.filter(isDevice).length + ' 个设备 / 气瓶柜 · ' + S.lines.length + ' 条气路';
    $('#dataTime').textContent = S.loaded ? '数据更新 ' + formatWhen(S.updatedAt) : '数据加载中';
    $('#elCount').textContent = S.queryMode === 'gases' ? $$('#gasList .gas-row').length + ' 类标签' : (S.queryMode === 'lines' ? filteredLines().length + ' 条' : $$('#elList .el-row').length + ' 项');
    $('#btnEdit').disabled = !S.loaded;
    updateDraftUI();
  }

  // Keep document metadata and exact loaded geometry until a user edits it.
  var DRAFT_KEY = 'gas:layout-draft:v2:' + location.pathname.replace(/index\.html$/, '');
  var baseline = '', sharedSnapshot = '', staleBase = false, undoStack = [], historyIndex = 0, pendingDraft = null, pendingImport = null;
  var zoom = 1, storageFailed = false, publishBusy = false, activeToken = '';
  S.queryMode = 'devices'; S.gasFilter = ''; S.loaded = false;
  function snapshot() { return JSON.stringify({elements:S.elements,lines:S.lines}); }
  function canonical(value) {
    if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
    if (value && typeof value === 'object') return '{' + Object.keys(value).sort().filter(function (k) { return value[k] !== undefined; }).map(function (k) { return JSON.stringify(k) + ':' + canonical(value[k]); }).join(',') + '}';
    return JSON.stringify(value);
  }
  function equalLayout(a,b) { return canonical({elements:a.elements,lines:a.lines}) === canonical({elements:b.elements,lines:b.lines}); }
  function dirty() { return !!baseline && snapshot() !== baseline; }
  function applySnapshot(text) {
    var doc = JSON.parse(text); S.elements = doc.elements; S.lines = doc.lines;
    if (!findEl(S.selEl)) S.selEl = null; if (!findLine(S.selLine)) S.selLine = null;
    stopPlacing(); renderAll();
  }
  function initWorkspace() {
    baseline = snapshot(); sharedSnapshot = baseline; undoStack = [{data:baseline,label:'当前共享版本'}]; historyIndex = 0;
    try {
      var saved = localStorage.getItem(DRAFT_KEY);
      if (saved) {
        pendingDraft = JSON.parse(saved); validateDocument(pendingDraft.data); validateDocument(pendingDraft.base);
        if (equalLayout(pendingDraft.data, JSON.parse(baseline))) { localStorage.removeItem(DRAFT_KEY); pendingDraft = null; }
        else { $('#draftBanner').hidden = false; $('#draftMessage').textContent = '发现 ' + formatWhen(pendingDraft.savedAt) + ' 的未发布草稿。'; }
      }
    } catch (err) { pendingDraft = null; $('#storageWarning').hidden = false; }
    var params = new URLSearchParams(location.search);
    if (params.get('element') && findEl(params.get('element'))) S.selEl = params.get('element');
    else if (params.get('line') && findLine(params.get('line'))) S.selLine = params.get('line');
    else if (params.get('gas')) { S.q = params.get('gas'); $('#q').value = S.q; S.gasFilter = S.q; S.queryMode = 'lines'; }
    else if (params.get('q')) { S.q = params.get('q'); $('#q').value = S.q; S.queryMode = 'lines'; }
    if (S.selEl && isDevice(findEl(S.selEl))) S.gasPopup = S.selEl;
    if (matchMedia('(max-width:760px)').matches) $('#queryPanel').open = false;
  }
  function persistDraft() {
    // Do not silently overwrite an older, unreviewed local draft.
    if (pendingDraft) return false;
    try {
      if (dirty()) localStorage.setItem(DRAFT_KEY, JSON.stringify({version:2,base:JSON.parse(baseline),data:JSON.parse(snapshot()),savedAt:new Date().toISOString()}));
      else localStorage.removeItem(DRAFT_KEY);
      storageFailed = false; $('#storageWarning').hidden = true; return true;
    } catch (err) { storageFailed = true; $('#storageWarning').hidden = false; return false; }
  }
  function checkpoint(label) {
    var data = snapshot();
    if (undoStack[historyIndex] && data === undoStack[historyIndex].data) return;
    undoStack = undoStack.slice(0,historyIndex + 1); undoStack.push({data:data,label:label || '修改布置'});
    if (undoStack.length > 81) undoStack.splice(1,1);
    historyIndex = undoStack.length - 1; persistDraft(); updateDraftUI(); renderWorkspace();
  }
  function updateDraftUI() {
    $('#undo').disabled = historyIndex <= 0 || publishBusy; $('#redo').disabled = historyIndex >= undoStack.length - 1 || publishBusy;
    $('#reviewChanges').disabled = !dirty() || publishBusy; $('#discardDraft').disabled = !dirty() || publishBusy;
    $('#draftState').textContent = staleBase ? '草稿基于旧版本 · 发布前需对照合并' : (dirty() ? (storageFailed ? '未备份，请下载 JSON' : '已暂存本机 · 尚未发布') : '与共享版本一致');
    if (S.loaded && !S.placing) setStatus(dirty() ? '本机草稿 · 未发布' : (S.editing ? '编辑草稿' : '浏览共享版本'), dirty() ? 'warn' : 'ok');
  }
  function undo() { if (historyIndex > 0 && !anyModalOpen()) { historyIndex--; applySnapshot(undoStack[historyIndex].data); persistDraft(); updateDraftUI(); } }
  function redo() { if (historyIndex < undoStack.length - 1 && !anyModalOpen()) { historyIndex++; applySnapshot(undoStack[historyIndex].data); persistDraft(); updateDraftUI(); } }
  function uniqueId(prefix) { return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,7); }
  function duplicateElement() {
    var e = findEl(S.selEl); if (!e || !S.editing) return;
    var copy = JSON.parse(JSON.stringify(e)); copy.id = uniqueId('E'); copy.name += '（副本）';
    copy.x = r3(Math.max(0, Math.min(1-copy.w, copy.x + 0.025))); copy.y = r3(Math.max(0, Math.min(1-copy.h, copy.y + 0.025)));
    S.elements.push(copy); S.selEl = copy.id; S.selLine = null;
    checkpoint('复制元素：' + e.name); renderAll(); openElModal(copy.id);
  }
  function changes(from, to) {
    var rows = [], fields = {name:'名称',type:'类型',role:'实际气瓶柜用途',ownerId:'所属气瓶柜',x:'位置 X',y:'位置 Y',w:'宽度',h:'高度',zone:'分区',color:'颜色',note:'备注',gas:'气体',source:'气源端',user:'用气端',level:'压力类型',kind:'状态',verified:'核实状态',inlet:'进气压力',outlet:'输出压力',purity:'纯度',connector:'接头',tube:'管路'};
    ['elements','lines'].forEach(function (kind) {
      var old = Object.create(null), next = Object.create(null); from[kind].forEach(function (e) { old[e.id] = e; }); to[kind].forEach(function (e) { next[e.id] = e; });
      Object.keys(next).forEach(function (id) {
        var e = next[id], label = (kind === 'elements' ? e.name : e.gas) + ' · ' + id;
        if (!old[id]) rows.push({action:'新增',label:label,fields:''});
        else if (canonical(old[id]) !== canonical(e)) rows.push({action:'修改',label:label,fields:Object.keys(Object.assign({},old[id],e)).filter(function (k) { return canonical(old[id][k]) !== canonical(e[k]); }).map(function (k) { return fields[k] || k; }).join('、')});
      });
      Object.keys(old).forEach(function (id) { if (!next[id]) rows.push({action:'删除',label:(old[id].name || old[id].gas) + ' · ' + id,fields:''}); });
    });
    return rows;
  }
  function changeMarkup(rows) { return rows.map(function (r) { return '<div class="change-row"><span class="change-action">' + esc(r.action) + '</span><span><strong>' + esc(r.label) + '</strong><small>' + esc(r.fields) + '</small></span></div>'; }).join(''); }
  function exportData() {
    if (!S.loaded) return;
    var payload = Object.assign({},S.document,{updatedAt:new Date().toISOString(),elements:S.elements,lines:S.lines});
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'}));
    a.download = '607-gas-draft-' + new Date().toISOString().slice(0,10) + '.json'; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); },2000); toast('已下载备份；共享页面尚未更新');
  }
  function validateDocument(doc) {
    if (!doc || !Array.isArray(doc.elements) || !Array.isArray(doc.lines)) throw new Error('需要包含 elements 和 lines 数组');
    if (doc.elements.length > 3000 || doc.lines.length > 10000) throw new Error('数据超出支持规模');
    var ids = Object.create(null), lineIds = Object.create(null);
    doc.elements.forEach(function (e) {
      if (!e || typeof e.id !== 'string' || !e.id.trim() || ids[e.id]) throw new Error('元素编号缺失或重复');
      if (typeof e.name !== 'string' || !e.name.trim() || !TYPES.some(function (t) { return t.key === e.type; })) throw new Error('元素名称或类型无效：' + e.id);
      if (['x','y','w','h'].some(function (k) { return typeof e[k] !== 'number' || !isFinite(e[k]); }) || e.x < 0 || e.y < 0 || e.w <= 0 || e.h <= 0 || e.x + e.w > 1.001 || e.y + e.h > 1.001) throw new Error('元素超出画布或尺寸无效：' + e.id);
      if (e.color && !/^#[0-9a-f]{6}$/i.test(e.color)) throw new Error('颜色无效：' + e.id);
      ids[e.id] = e;
    });
    doc.elements.forEach(function (e) {
      if (e.role !== undefined && e.role !== 'cabinet') throw new Error('元素用途无效：' + e.id);
      if (e.ownerId && (e.type !== '气瓶柜' || e.role === 'cabinet' || e.ownerId === e.id || !ids[e.ownerId] || ids[e.ownerId].role !== 'cabinet')) throw new Error('所属气瓶柜无效：' + e.id);
    });
    doc.lines.forEach(function (l) {
      if (!l || typeof l.id !== 'string' || !l.id || lineIds[l.id] || typeof l.gas !== 'string' || !l.gas.trim()) throw new Error('气路编号重复或气体标签无效');
      if (!l.source || !l.user || !ids[l.source.elementId] || !ids[l.user.elementId] || l.source.elementId === l.user.elementId) throw new Error('气路端点缺失或无效：' + l.id);
      if (l.gas !== ids[l.source.elementId].name) throw new Error('气体标签需与气源元素名称一致：' + l.id);
      if (['high','low','unknown'].indexOf(l.level) < 0 || ['gas','reserved','unknown'].indexOf(l.kind) < 0) throw new Error('气路压力或状态无效：' + l.id);
      if (l.verified !== undefined && typeof l.verified !== 'boolean') throw new Error('核实状态无效：' + l.id);
      ['source','user'].forEach(function (key) { var end = l[key]; if (typeof end.name !== 'string' || ['x','y'].some(function (k) { return typeof end[k] !== 'number' || !isFinite(end[k]) || end[k] < 0 || end[k] > 1; })) throw new Error('端点坐标或名称无效：' + l.id); });
      lineIds[l.id] = 1;
    });
    return doc;
  }
  function reviewChanges() {
    if (!dirty()) return;
    var rows = changes(JSON.parse(baseline),JSON.parse(snapshot()));
    $('#changeSummary').textContent = rows.length + ' 项变更 · ' + S.elements.length + ' 个元素 · ' + S.lines.length + ' 条气路';
    $('#changeList').innerHTML = changeMarkup(rows); $('#publishError').textContent = ''; $('#publishToken').value = ''; $('#publishOptions').open = false;
    $('#publishModal').classList.add('open');
  }
  function decodeGithub(content) {
    var bin = atob(content.replace(/\s/g,'')); return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin,function (c) { return c.charCodeAt(0); })));
  }
  async function publish() {
    if (publishBusy || !dirty()) return;
    activeToken = $('#publishToken').value.trim(); $('#publishToken').value = '';
    if (!activeToken) { $('#publishError').textContent = '请填写本次发布用的写入令牌，或下载 JSON 备份。'; return; }
    publishBusy = true; $('#publishConfirm').disabled = true; $('#publishCancel').disabled = true; $('#publishError').textContent = '正在检查共享版本…';
    try {
      var doc = validateDocument(JSON.parse(snapshot()));
      var api = 'https://api.github.com/repos/ZJU-ICED-DATA/ZJU-ICED-DATA.github.io/contents/gas/data.json';
      var headers = {Authorization:'Bearer ' + activeToken, Accept:'application/vnd.github+json','Content-Type':'application/json'};
      var current = await fetch(api + '?ref=main&t=' + Date.now(),{headers:headers,cache:'no-store',signal:AbortSignal.timeout(20000)});
      if (!current.ok) throw new Error('读取共享版本失败（HTTP ' + current.status + '），草稿已保留。');
      var remote = await current.json(), currentDoc = decodeGithub(remote.content);
      if (!equalLayout(currentDoc,JSON.parse(baseline))) throw new Error('共享布置已被其他人修改，已停止发布。请先下载草稿备份，再刷新并对照合并。');
      var payload = Object.assign({},currentDoc,{updatedAt:new Date().toISOString(),elements:doc.elements,lines:doc.lines});
      var bytes = new TextEncoder().encode(JSON.stringify(payload,null,2)), bin = ''; bytes.forEach(function (b) { bin += String.fromCharCode(b); });
      $('#publishError').textContent = '正在提交本次变更…';
      var response = await fetch(api,{method:'PUT',headers:headers,signal:AbortSignal.timeout(25000),body:JSON.stringify({message:'更新 607 气路布置（网页草稿确认发布）',content:btoa(bin),sha:remote.sha,branch:'main'})});
      if (!response.ok) throw new Error(response.status === 409 ? '发布时出现版本冲突，已停止。草稿仍在本机，请下载后对照合并。' : '发布失败（HTTP ' + response.status + '），请检查令牌权限或网络；草稿已保留。');
      baseline = snapshot(); sharedSnapshot = baseline; staleBase = false; S.document = payload; S.updatedAt = payload.updatedAt;
      undoStack = [{data:baseline,label:'已发布版本'}]; historyIndex = 0; persistDraft();
      $('#publishModal').classList.remove('open'); renderAll(); toast('发布成功，共享页面约 1 分钟后更新',5000);
    } catch (err) { $('#publishError').textContent = err.message; }
    finally { activeToken = ''; publishBusy = false; $('#publishConfirm').disabled = false; $('#publishCancel').disabled = false; updateDraftUI(); }
  }

  function updateLink() {
    var url = new URL(location.href); url.search = '';
    if (S.selEl) url.searchParams.set('element',S.selEl);
    else if (S.selLine) url.searchParams.set('line',S.selLine);
    else if (S.q) url.searchParams.set(S.gasFilter ? 'gas' : 'q',S.q);
    history.replaceState(null,'',url);
  }
  async function shareSelection() {
    updateLink();
    try { await navigator.clipboard.writeText(location.href); toast('已复制直达链接'); }
    catch (err) { toast('可复制浏览器地址栏中的直达链接'); }
  }
  function setZoom(value) {
    var viewport = $('#mapViewport'), old = zoom;
    zoom = Math.max(1,Math.min(4,value));
    var cx = viewport.scrollLeft + viewport.clientWidth / 2, cy = viewport.scrollTop + viewport.clientHeight / 2;
    var fit = Math.min(viewport.clientWidth,viewport.clientHeight * VBW / VBH);
    $('#mapWrap').style.width = (fit * zoom) + 'px'; $('#zoomLabel').textContent = Math.round(zoom * 100) + '%';
    viewport.scrollLeft = cx * zoom / old - viewport.clientWidth / 2; viewport.scrollTop = cy * zoom / old - viewport.clientHeight / 2;
    $('#zoomOut').disabled = zoom === 1; $('#zoomIn').disabled = zoom === 4;
  }
  function locateSelection() {
    var ids = S.selEl ? [S.selEl] : relatedElementIds();
    var els = ids.map(findEl).filter(Boolean); if (!els.length) return;
    var x1 = Math.min.apply(null,els.map(function (e) { return e.x; })), y1 = Math.min.apply(null,els.map(function (e) { return e.y; }));
    var x2 = Math.max.apply(null,els.map(function (e) { return e.x + e.w; })), y2 = Math.max.apply(null,els.map(function (e) { return e.y + e.h; }));
    setZoom(Math.min(4,Math.max(1,0.65 / Math.max(x2-x1,y2-y1))));
    var viewport = $('#mapViewport'), wrap = $('#mapWrap');
    viewport.scrollLeft = (x1+x2) / 2 * wrap.clientWidth - viewport.clientWidth / 2; viewport.scrollTop = (y1+y2) / 2 * wrap.clientHeight - viewport.clientHeight / 2;
  }
  function bindWorkspace() {
    $('#closeGasPopover').onclick = function () { closeGasPopover(true); };
    $('#mapViewport').addEventListener('scroll',positionGasPopover);
    window.addEventListener('scroll',positionGasPopover,true);
    document.addEventListener('pointerdown',function (ev) {
      if (!S.gasPopup || ev.target.closest('#gasPopover,#openGasMenu,[data-eid]')) return;
      closeGasPopover();
    });
    $$('.modal').forEach(function (modal) { modal.setAttribute('role','dialog'); modal.setAttribute('aria-modal','true'); });
    $('#clearSearch').onclick = function () { setQuery(''); $('#q').focus(); };
    $('#resetFilters').onclick = function () { S.typeFilter = ''; setQuery(''); };
    $('#closeDetail').onclick = function () { clearSelection(); updateLink(); renderAll(); };
    $$('.query-tabs button').forEach(function (b) { b.onclick = function () { S.queryMode = b.dataset.mode; S.typeFilter = ''; renderAll(); }; });
    $('#zoomIn').onclick = function () { setZoom(zoom + 0.5); }; $('#zoomOut').onclick = function () { setZoom(zoom - 0.5); };
    $('#zoomReset').onclick = function () { setZoom(1); $('#mapViewport').scrollTo(0,0); };
    $('#fullscreen').onclick = async function () { try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch (err) { toast('浏览器不支持全屏，可使用放大按钮'); } };
    document.addEventListener('fullscreenchange',function () { $('#fullscreen').textContent = document.fullscreenElement ? '退出全屏' : '全屏'; setZoom(zoom); });
    $('#undo').onclick = undo; $('#redo').onclick = redo;
    $('#discardDraft').onclick = function () { if (confirm('放弃本次所有未发布修改，恢复本次加载的共享版本？')) { baseline = sharedSnapshot; staleBase = false; applySnapshot(baseline); undoStack = [{data:baseline,label:'共享版本'}]; historyIndex = 0; persistDraft(); renderAll(); } };
    $('#reviewChanges').onclick = reviewChanges;
    $('#publishCancel').onclick = function () { if (!publishBusy) { $('#publishModal').classList.remove('open'); $('#publishToken').value = ''; } };
    $('#publishConfirm').onclick = publish; $('#backupFromReview').onclick = exportData;
    $('#restoreDraft').onclick = function () {
      if (!pendingDraft) return;
      var saved = pendingDraft; pendingDraft = null;
      staleBase = !equalLayout(saved.base,JSON.parse(sharedSnapshot));
      baseline = JSON.stringify({elements:saved.base.elements,lines:saved.base.lines});
      undoStack = [{data:baseline,label:'草稿起始版本'}]; historyIndex = 0;
      applySnapshot(JSON.stringify({elements:saved.data.elements,lines:saved.data.lines})); checkpoint('恢复上次草稿');
      $('#draftBanner').hidden = true; startEdit(); toast('已恢复草稿，发布时会再次检查共享版本');
    };
    $('#ignoreDraft').onclick = function () { if (confirm('删除本机保存的这份草稿？')) { pendingDraft = null; $('#draftBanner').hidden = true; persistDraft(); } };
    $('#btnImport').onclick = function () { $('#importFile').click(); };
    $('#importFile').onchange = async function () {
      var file = this.files[0]; this.value = ''; if (!file) return;
      try {
        if (file.size > 5 * 1024 * 1024) throw new Error('文件超过 5 MB');
        pendingImport = validateDocument(JSON.parse(await file.text()));
        var rows = changes(JSON.parse(snapshot()),pendingImport);
        $('#importSummary').innerHTML = '<p>' + pendingImport.elements.length + ' 个元素 · ' + pendingImport.lines.length + ' 条气路 · ' + rows.length + ' 项差异</p>' + changeMarkup(rows);
        $('#importModal').classList.add('open');
      } catch (err) { pendingImport = null; toast('导入未应用：' + err.message,5000); }
    };
    $('#importConfirm').onclick = function () {
      if (!pendingImport) return;
      var next = JSON.stringify({elements:pendingImport.elements,lines:pendingImport.lines}); pendingImport = null;
      $('#importModal').classList.remove('open'); clearSelection(); applySnapshot(next); checkpoint('导入布置备份'); renderAll();
    };
    $('#importCancel').onclick = function () { pendingImport = null; $('#importModal').classList.remove('open'); };
    // Resolve a discovered draft before allowing another editing session to overwrite it.
    $('#btnEdit').addEventListener('click', function (ev) {
      if (pendingDraft) { ev.stopImmediatePropagation(); toast('请先恢复或删除上方的旧草稿'); }
    },true);
    document.addEventListener('keydown',function (ev) {
      if (ev.key === 'Escape') { closeGasPopover(true); if (!publishBusy) { $('#publishModal').classList.remove('open'); $('#publishToken').value = ''; } $('#importModal').classList.remove('open'); pendingImport = null; }
      if (!S.editing || /INPUT|TEXTAREA|SELECT/.test(ev.target.tagName) || anyModalOpen()) return;
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.shiftKey ? redo() : undo(); }
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') { ev.preventDefault(); exportData(); }
    });
    window.addEventListener('beforeunload',function (ev) { if (publishBusy || (dirty() && storageFailed)) { ev.preventDefault(); ev.returnValue = ''; } });
    // A keyboard-accessible modal keeps focus within its controls.
    document.addEventListener('keydown',function (ev) {
      if (ev.key !== 'Tab') return;
      var modal = document.querySelector('.modal.open'); if (!modal) return;
      var controls = Array.prototype.filter.call(modal.querySelectorAll('button,input,select,summary,textarea'),function (el) { return !el.disabled && el.getClientRects().length; });
      var first = controls[0], last = controls[controls.length-1];
      if (!modal.contains(document.activeElement) || (ev.shiftKey && document.activeElement === first)) { ev.preventDefault(); (ev.shiftKey ? last : first).focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    });
    window.addEventListener('resize',function () { setZoom(zoom); positionGasPopover(); });
    setZoom(1);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

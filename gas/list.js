(function () {
  'use strict';
  var data, elements = Object.create(null), group = 'user';
  function $(sel) { return document.querySelector(sel); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g,function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function norm(value) { return String(value || '').toLowerCase().replace(/[₀₁₂₃₄₅₆₇₈₉]/g,function (s) { return '₀₁₂₃₄₅₆₇₈₉'.indexOf(s); }).replace(/通风橱/g,'通风柜').replace(/氢气/g,'h2').replace(/氮气/g,'n2').replace(/氩气/g,'ar').replace(/氧气/g,'o2').replace(/氦气/g,'he').replace(/二氧化碳/g,'co2').replace(/一氧化碳/g,'co').replace(/甲烷/g,'ch4').replace(/\s+/g,''); }
  function time(iso) { var d = new Date(iso); return isNaN(d) ? '未记录' : d.toLocaleString('zh-CN',{timeZone:'Asia/Hong_Kong',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}); }
  function link(end) { var e = elements[end.elementId] || {}, owner = elements[e.ownerId]; return '<a href="index.html?element=' + encodeURIComponent(end.elementId) + '">' + esc(end.name) + '</a><small>' + esc(end.elementId) + (e.zone ? ' · ' + esc(e.zone) : '') + '</small>' + (owner ? '<small>柜内归属：<a href="index.html?element=' + encodeURIComponent(owner.id) + '">' + esc(owner.name) + '</a></small>' : ''); }
  function render() {
    if (!data) return;
    var q = norm($('#q').value), full = $('#fullParameters').checked;
    var rows = data.lines.filter(function (l) { var se=elements[l.source.elementId] || {},ue=elements[l.user.elementId] || {},owner=elements[se.ownerId] || {};if(group==='owner' && !owner.id)return false;return !q || norm([l.id,l.gas,l.name,l.source.name,l.user.name,l.source.elementId,l.user.elementId,l.connector,l.purity,l.tube,l.inlet,l.outlet,l.note,se.type,se.zone,se.note,ue.type,ue.zone,ue.note,owner.name,owner.id].join(' ')).indexOf(q) >= 0; });
    var gases = new Set(rows.map(function (l) { return l.gas; })),users=new Set(rows.map(function (l) { return l.user.elementId; }));
    var verified = rows.filter(function (l) { return l.verified; }).length;
    $('#clearSearch').hidden = !q;
    $('#summary').innerHTML = '<div><b>' + rows.length + '</b>条气路</div><div><b>' + users.size + '</b>个用气端</div><div><b>' + gases.size + '</b>类标签</div><div><b>' + (rows.length - verified) + '</b>条状态待核实</div>';
    $('#dataTime').textContent = '数据更新 ' + time(data.updatedAt);
    $('#printMeta').textContent = '数据更新 ' + time(data.updatedAt) + ' · 打印于 ' + time(new Date().toISOString()) + ' · ' + rows.length + ' 条气路';
    var groups = Object.create(null);
    rows.forEach(function (l) { var key = group === 'owner' ? elements[l.source.elementId].ownerId : (group === 'gas' ? l.gas : l[group].elementId);(groups[key] || (groups[key]=[])).push(l); });
    $('#table').classList.toggle('full-parameters',full);
    $('#table').innerHTML = Object.keys(groups).sort(function (a,b) { var la=groups[a][0],lb=groups[b][0];return (group==='owner'?elements[a].name:(group==='gas'?a:la[group].name)).localeCompare(group==='owner'?elements[b].name:(group==='gas'?b:lb[group].name),'zh'); }).map(function (key) {
      var list=groups[key],first=list[0],title=group==='owner'?elements[key].name:(group==='gas'?key:first[group].name),query=group==='gas'?'gas='+encodeURIComponent(key):'element='+encodeURIComponent(key);
      return '<section class="directory-group"><div class="group-heading"><h2>' + esc(title) + '</h2><span>' + (group==='gas'?'':esc(key)+' · ') + list.length + ' 条</span><a href="index.html?' + query + '">地图定位 ↗</a></div><div class="table-scroll"><table><thead><tr><th>气体标签 / 气路</th><th>气源标签位置</th><th>用气端</th><th>压力 / 状态</th>' + (full?'<th>分区</th><th>进气</th><th>输出</th><th>纯度</th><th>接头</th><th>管路</th><th>备注</th>':'') + '</tr></thead><tbody>' + list.map(function (l) {
        var status = !l.verified ? '待核实' : ({high:'高压',low:'低压',unknown:'待核实'}[l.level] || '待核实')+' · '+({gas:'在用',reserved:'备用',unknown:'待核实'}[l.kind] || '待核实');
        return '<tr><td><a href="index.html?line=' + encodeURIComponent(l.id) + '">' + esc(l.gas) + '</a><small>' + esc(l.id) + '</small></td><td>' + link(l.source) + '</td><td>' + link(l.user) + '</td><td><span class="status-tag' + (l.verified?' verified':'') + '">' + esc(status) + '</span></td>' + (full?[elements[l.user.elementId].zone || elements[l.source.elementId].zone,l.inlet,l.outlet,l.purity,l.connector,l.tube,l.note].map(function (s) { return '<td>'+esc(s || '—')+'</td>'; }).join(''):'') + '</tr>';
      }).join('') + '</tbody></table></div></section>';
    }).join('') || '<div class="empty">没有匹配的记录，可清除搜索后重试。</div>';
  }
  $('#q').oninput = render; $('#clearSearch').onclick=function () { $('#q').value='';render(); };
  $('#fullParameters').onchange=render; $('#btnPrint').onclick=function () { window.print(); };
  document.querySelectorAll('[data-group]').forEach(function (b) { b.onclick=function () { group=b.dataset.group;document.querySelectorAll('[data-group]').forEach(function (t) { t.classList.toggle('on',t===b); });render(); }; });
  fetch('data.json?t='+Date.now(),{cache:'no-store'}).then(function (r) { if(!r.ok)throw new Error('HTTP '+r.status);return r.json(); }).then(function (j) { data=j;data.elements.forEach(function (e) { elements[e.id]=e; });render(); }).catch(function (e) { $('#table').textContent='数据加载失败：'+e.message+'。请刷新重试。'; });
})();

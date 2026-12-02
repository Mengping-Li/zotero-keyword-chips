var KeywordCore;
var KeywordPicker;
var columnID;
var sourceColumnID;
var notifierID;
var live = false;
var windows = new Map();
var ID = 'keyword-chips@personal-research.local';
var COLOR_PREF = 'extensions.zotero.keyword-chips.colors';
var SOURCE_COLOR_PREF = 'extensions.zotero.keyword-chips.sourceFamilyColors';
var XHTML = 'http://www.w3.org/1999/xhtml';

function install() {}
function uninstall() {}
function report(win, error) {
  Zotero.logError(error);
  Services.prompt.alert(win, '关键词列', String(error.message || error));
}
function colors(pref = COLOR_PREF) {
  try {
    const value = JSON.parse(Zotero.Prefs.get(pref, true) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch (_) { return {}; }
}
function button(doc, text, action, title) {
  const b = doc.createElementNS(XHTML, 'button');
  b.type = 'button';
  b.textContent = text;
  b.title = title || text;
  b.setAttribute('aria-label', title || text);
  b.addEventListener('mousedown', e => e.stopPropagation());
  b.addEventListener('dblclick', e => { e.preventDefault(); e.stopPropagation(); });
  b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); });
  b.addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    Promise.resolve().then(() => action(e)).catch(err => report(doc.defaultView, err));
  });
  return b;
}
function selectedTags(win) {
  const pane = win.ZoteroPane;
  return pane?.tagSelector?.getTagSelection?.() || windows.get(win)?.fallback || new Set();
}
async function applyFilter(win, tag, clear = false) {
  const state = windows.get(win);
  if (!state || !win.ZoteroPane?.itemsView) return;
  const selected = selectedTags(win);
  if (clear) {
    for (const t of [...selected]) if (t.startsWith(KeywordCore.PREFIX)) selected.delete(t);
    state.owned.clear();
  } else if (selected.has(tag)) {
    selected.delete(tag); state.owned.delete(tag);
  } else {
    selected.add(tag); state.owned.add(tag);
  }
  state.fallback = selected;
  await win.ZoteroPane.itemsView.setFilter('tags', selected);
  refreshWindow(win);
}
function chip(doc, label, win, sourceItemID) {
  const tag = KeywordCore.PREFIX + label;
  const b = sourceItemID ? button(doc, label, () => editSource(win, sourceItemID), `发表来源：${label}；点击编辑；右键改色`)
    : button(doc, label, () => applyFilter(win, tag), `筛选关键词：${label}；再次点击取消；右键改色`);
  const source = sourceItemID ? KeywordCore.sourceStyle(label, colors(SOURCE_COLOR_PREF)) : null;
  const palette = source || KeywordCore.keywordStyle(label, colors());
  const color = palette.background;
  const active = !sourceItemID && selectedTags(win).has(tag);
  b.setAttribute('aria-pressed', String(active));
  b.style.cssText = `flex:0 0 auto;border:1px solid transparent;border-radius:9px;padding:1px 7px;line-height:1.4;font:inherit;cursor:pointer;background:${color};color:${KeywordCore.contrast(color)};max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;`;
  {
    b.style.color = palette.foreground;
    b.style.borderColor = palette.border;
    b.style.borderRadius = '5px';
    b.style.fontWeight = '500';
  }
  if (active) { b.style.outline = '2px solid currentColor'; b.style.outlineOffset = '-3px'; }
  b.addEventListener('contextmenu', async e => {
    e.preventDefault(); e.stopPropagation();
    const pref = source ? SOURCE_COLOR_PREF : COLOR_PREF;
    const key = source ? source.family : label;
    let value;
    if (!source) {
      value = await KeywordPicker.chooseColor(win, KeywordCore, label, colors()[label]);
      if (value === null) return;
    } else {
      const out = { value: colors(pref)[key] || source.base };
      if (!Services.prompt.prompt(win, '发表来源颜色', `“${source.family}”色系的基色（#RRGGBB）。同会议各年份和 Findings 自动生成相近的浅色。留空恢复默认。`, out, null, {})) return;
      value = out.value.trim();
      if (value && !/^#[0-9a-f]{6}$/i.test(value)) return report(win, new Error('请输入六位十六进制颜色，例如 #739B7F。'));
    }
    const map = colors(pref);
    if (value) Object.defineProperty(map, key, { value, enumerable: true, configurable: true, writable: true });
    else delete map[key];
    Zotero.Prefs.set(pref, JSON.stringify(map), true);
    refreshAll();
  });
  return b;
}
async function editItem(win, id) {
  const item = Zotero.Items.get(id);
  if (!item?.isRegularItem() || item.deleted) return;
  if (!Zotero.Libraries.get(item.libraryID)?.editable) throw new Error('这个文库为只读，不能修改关键词。');
  const original = KeywordCore.labels(item.getTags());
  const available = KeywordCore.labels(await Zotero.Tags.getAll(item.libraryID));
  const next = await KeywordPicker.choose(win, KeywordCore, original, available, item.getField('title'), colors());
  if (next === null) return;
  if (item.deleted || !Zotero.Libraries.get(item.libraryID)?.editable) throw new Error('条目已删除或文库已变为只读，未保存关键词。');
  // Re-read immediately before saving so non-keyword edits are preserved.
  const change = KeywordCore.changes(item.getTags(), next);
  if (!change.add.length && !change.remove.length) return;
  await Zotero.DB.executeTransaction(async () => {
    change.remove.forEach(t => item.removeTag(t));
    change.add.forEach(t => item.addTag(t, 0));
    await item.save();
  });
  refreshAll();
}
async function editSource(win, id) {
  const item = Zotero.Items.get(id);
  if (!item?.isRegularItem() || item.deleted) return;
  if (!Zotero.Libraries.get(item.libraryID)?.editable) throw new Error('这个文库为只读。');
  const out = { value: KeywordCore.sourceLabels(item.getTags(), item.getField('extra')).join('；') };
  if (!Services.prompt.prompt(win, '编辑发表来源', '填写简称与年份，例如 ICLR 2025、EMNLP 2025 Findings、arXiv 2026。多项用分号分隔。留空保存可隐藏此条目的来源，不会改动原始“其他”字段。', out, null, {})) return;
  const change = KeywordCore.sourceChanges(item.getTags(), out.value);
  if (!change.add.length && !change.remove.length) return;
  await Zotero.DB.executeTransaction(async () => {
    change.remove.forEach(t => item.removeTag(t));
    change.add.forEach(t => item.addTag(t, 0));
    await item.save();
  });
  refreshAll();
}
function editSelected(win) {
  const items = win.ZoteroPane.getSelectedItems().filter(i => i.isRegularItem());
  if (items.length !== 1) throw new Error('请先选中一篇论文，再编辑关键词。');
  return editItem(win, items[0].id);
}
function refreshWindow(win) {
  const state = windows.get(win);
  if (!state) return;
  const tags = [...selectedTags(win)].filter(t => t.startsWith(KeywordCore.PREFIX));
  state.filterBox.replaceChildren();
  for (const tag of tags) state.filterBox.appendChild(chip(win.document, tag.slice(KeywordCore.PREFIX.length), win));
  state.clear.hidden = !tags.length;
  const pending = win.ZoteroPane?.itemsView?.refreshAndMaintainSelection?.();
  pending?.catch?.(error => Zotero.logError(error));
}
function refreshAll() { for (const win of windows.keys()) refreshWindow(win); }
function addWindow(win) {
  if (!live || windows.has(win) || !win.ZoteroPane) return;
  const doc = win.document;
  const pane = doc.getElementById('zotero-items-pane');
  if (!pane) return;
  const bar = doc.createElementNS(XHTML, 'div');
  bar.id = 'keyword-chips-controls';
  bar.style.cssText = 'display:flex;align-items:center;gap:7px;min-height:28px;padding:3px 8px;flex-wrap:wrap;border-bottom:1px solid var(--material-border,#8885);font-size:12px;';
  const filterBox = doc.createElementNS(XHTML, 'span');
  filterBox.style.cssText = 'display:flex;gap:5px;flex-wrap:wrap;align-items:center';
  const clear = button(doc, '清除关键词筛选', () => applyFilter(win, null, true));
  const edit = button(doc, '编辑关键词…', () => editSelected(win));
  const help = button(doc, '使用说明', () => Services.prompt.alert(win, '独立关键词列',
    '选中论文后点击 + 或“编辑关键词…”：从文库已有关键词与常用候选中勾选，支持搜索、新增、取消和保存。右键关键词可直接选择八套柔和配色。\n\n表头右键勾选“关键词 · 彩色”。单击关键词筛选，再点取消；多个关键词按“同时包含”筛选。右键关键词可以改色。\n\n关键词保存为“关键词/…”原生标签，支持标签检索和同步。颜色保存在本机。\n\n保留原有 #标签列时，在 Style 的列设置 → Match 中使用：\n/^(?!#?关键词\\/)(?:#?(.+))$/\n注意：Style 同时将此规则用于嵌套标签区域，关键词也会从该区域隐藏；仍可在 Zotero 原生标签面板编辑。\n\n关键词列不改写“其他”；发表来源列会读取其中的来源。之前的文字关键词不会自动迁移。'));
  bar.append(edit, filterBox, clear, help);
  pane.parentNode.insertBefore(bar, pane);
  const state = { bar, clear, filterBox, fallback: new Set(), owned: new Set(), refresh: null };
  windows.set(win, state);
  state.refresh = () => {
    // Refresh callback only updates controls; never recursively refresh the tree.
    const tags = [...selectedTags(win)].filter(t => t.startsWith(KeywordCore.PREFIX));
    filterBox.replaceChildren(...tags.map(t => chip(doc, t.slice(KeywordCore.PREFIX.length), win)));
    clear.hidden = !tags.length;
  };
  win.ZoteroPane.itemsView?.onRefresh?.addListener(state.refresh);
  state.refresh();
}
async function removeWindow(win, clearFilters = true) {
  KeywordPicker?.close(win);
  const state = windows.get(win);
  if (!state) return;
  win.ZoteroPane?.itemsView?.onRefresh?.removeListener(state.refresh);
  state.bar.remove();
  if (clearFilters && state.owned.size && !win.closed) {
    const selected = selectedTags(win);
    for (const tag of state.owned) selected.delete(tag);
    await win.ZoteroPane?.itemsView?.setFilter('tags', selected);
  }
  windows.delete(win);
}
async function startup({ rootURI, resourceURI }) {
  await Zotero.initializationPromise;
  const ctx = {};
  Services.scriptloader.loadSubScript((rootURI || resourceURI.spec) + 'core.js', ctx);
  Services.scriptloader.loadSubScript((rootURI || resourceURI.spec) + 'picker.js', ctx);
  KeywordCore = ctx.KeywordCore;
  KeywordPicker = ctx.KeywordPicker;
  if (!KeywordCore?.labels) throw new Error('关键词核心模块加载失败');
  live = true;
  columnID = Zotero.ItemTreeManager.registerColumn({
    dataKey: 'keywordChips', label: '关键词 · 彩色', pluginID: ID,
    enabledTreeIDs: ['main'], width: '280', minWidth: 100,
    zoteroPersist: ['width', 'hidden', 'sortDirection'],
    dataProvider: item => item.isRegularItem() ? JSON.stringify({ labels: KeywordCore.labels(item.getTags()), id: item.id }) : '',
    renderCell(index, data, column, isFirst, doc) {
      const cell = doc.createElementNS(XHTML, 'span');
      cell.className = `cell ${column.className || ''}`;
      cell.style.cssText = 'display:flex;gap:4px;align-items:center;overflow:hidden;';
      if (!data) return cell;
      let value;
      try { value = JSON.parse(data); } catch (_) { return cell; }
      const win = doc.defaultView;
      if (!windows.has(win)) addWindow(win);
      const plus = button(doc, '+', () => editItem(win, value.id), '编辑这篇论文的关键词');
      plus.style.cssText = 'flex:0 0 auto;cursor:pointer;padding:0 4px;border:0;background:transparent;color:inherit;font:inherit;';
      cell.appendChild(plus);
      cell.title = value.labels.join('；');
      for (const label of value.labels) cell.appendChild(chip(doc, label, win));
      return cell;
    }
  });
  if (!columnID) throw new Error('关键词列注册失败，请查看 Zotero 错误控制台。');
  sourceColumnID = Zotero.ItemTreeManager.registerColumn({
    dataKey: 'publicationSource', label: '发表来源', pluginID: ID,
    enabledTreeIDs: ['main'], width: '240', minWidth: 100,
    zoteroPersist: ['width', 'hidden', 'sortDirection'],
    dataProvider: item => item.isRegularItem() ? JSON.stringify({ labels: KeywordCore.sourceLabels(item.getTags(), item.getField('extra')), id: item.id }) : '',
    renderCell(index, data, column, isFirst, doc) {
      const cell = doc.createElementNS(XHTML, 'span');
      cell.className = `cell ${column.className || ''}`;
      cell.style.cssText = 'display:flex;gap:4px;align-items:center;overflow:hidden;';
      if (!data) return cell;
      let value; try { value = JSON.parse(data); } catch (_) { return cell; }
      const win = doc.defaultView;
      if (!windows.has(win)) addWindow(win);
      cell.title = value.labels.join('；');
      const edit = button(doc, '+', () => editSource(win, value.id), '编辑这篇论文的发表来源');
      edit.style.cssText = 'flex:0 0 auto;cursor:pointer;padding:0 4px;border:0;background:transparent;color:inherit;font:inherit;';
      cell.appendChild(edit);
      for (const label of value.labels) cell.appendChild(chip(doc, label, win, value.id));
      return cell;
    }
  });
  if (!sourceColumnID) throw new Error('发表来源列注册失败');
  notifierID = Zotero.Notifier.registerObserver({ notify() { if (live) refreshAll(); } }, ['item', 'item-tag', 'tag'], 'keyword-chips');
  for (const win of Zotero.getMainWindows()) addWindow(win);
}
async function onMainWindowLoad({ window }) { addWindow(window); }
async function onMainWindowUnload({ window }) { await removeWindow(window, false); }
async function shutdown(data, reason) {
  live = false;
  if (reason === APP_SHUTDOWN) return;
  if (notifierID) Zotero.Notifier.unregisterObserver(notifierID);
  for (const win of [...windows.keys()]) await removeWindow(win);
  if (columnID) Zotero.ItemTreeManager.unregisterColumn(columnID);
  if (sourceColumnID) Zotero.ItemTreeManager.unregisterColumn(sourceColumnID);
}

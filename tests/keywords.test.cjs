const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const C = require('../src/core.js');

test('Zotero installation manifest contains mandatory fields and supported version', () => {
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/manifest.json'), 'utf8'));
  const a = m.applications.zotero;
  for (const key of ['id', 'update_url', 'strict_max_version']) assert.ok(a[key], `Missing required applications.zotero.${key}`);
  assert.equal(m.manifest_version, 2);
  assert.match(a.id, /^[a-z0-9._-]+@[a-z0-9._-]+$/i);
  assert.equal(new URL(a.update_url).protocol, 'https:');
  assert.equal(a.strict_min_version, '10.0');
  assert.equal(a.strict_max_version, '10.0.*');
});

test('only keyword namespace appears; classifications and status are preserved', () => {
  const tags = ['关键词/提示注入', '主题/安全', '/在读', '#Benchmark', '关键词/'];
  assert.deepEqual(C.labels(tags), ['提示注入']);
  assert.deepEqual(C.changes(tags, ['长期记忆']), {
    remove: ['关键词/提示注入', '关键词/'], add: ['关键词/长期记忆']
  });
});
test('semicolon/newline input, duplicate labels, Unicode normalization', () => {
  assert.deepEqual(C.parse('提示注入；关键词/记忆\n提示注入; e\u0301'), ['提示注入', '记忆', 'é']);
  assert.deepEqual(C.parse(''), []);
  assert.deepEqual(C.parse('Smith, Jones'), ['Smith, Jones']);
  assert.throws(() => C.parse('关键词/'));
  assert.throws(() => C.parse('a'.repeat(101)));
  assert.throws(() => C.parse('hello\0world'));
});
test('clearing keywords cannot remove unrelated tags', () => {
  assert.deepEqual(C.changes([{ tag: '分类' }, { tag: '/已读' }, { tag: '关键词/测试' }], []), { remove: ['关键词/测试'], add: [] });
});
test('colors deterministic, overrides validated, contrast readable', () => {
  assert.equal(C.color('记忆'), C.color('记忆'));
  assert.equal(C.color('记忆', { '记忆': '#123456' }), '#123456');
  assert.notEqual(C.color('记忆', { '记忆': 'url(bad)' }), 'url(bad)');
  assert.equal(C.contrast('#ffffff'), '#000000');
  assert.equal(C.contrast('#000000'), '#ffffff');
  assert.match(C.color('__proto__'), /^#[0-9a-f]{6}$/);
});
test('Style separation expression excludes keyword tags without changing displayed classifications', () => {
  const r = /^(?!#?关键词\/)(?:#?(.+))$/;
  assert.equal(r.test('关键词/提示注入'), false);
  assert.equal(r.test('#关键词/提示注入'), false);
  assert.equal(r.exec('#03 通用Agent安全基准')[1], '03 通用Agent安全基准');
  assert.equal(r.exec('/在读')[1], '/在读');
});

function fixture() {
  const elements = new Map();
  class Element {
    constructor(tag) { this.tagName = tag; this.children = []; this.style = {}; this.attrs = {}; this.events = {}; this.hidden = false; }
    append(...els) { this.children.push(...els); }
    appendChild(el) { this.append(el); return el; }
    replaceChildren(...els) { this.children = els; }
    setAttribute(k,v) { this.attrs[k] = v; }
    addEventListener(k,f) { this.events[k] = f; }
    remove() { this.removed = true; }
  }
  const listeners = new Set(), selection = new Set(['主题/安全']);
  const view = { filters: [], refreshCount: 0, onRefresh: { addListener: f => listeners.add(f), removeListener: f => listeners.delete(f) },
    async setFilter(type, tags) { this.filters.push([type, new Set(tags)]); },
    async refreshAndMaintainSelection() { this.refreshCount++; listeners.forEach(f => f()); }
  };
  const win = { closed: false, ZoteroPane: { itemsView: view, tagSelector: { getTagSelection: () => selection }, getSelectedItems: () => [item] } };
  const doc = { defaultView: win, createElementNS: (ns, name) => new Element(name), getElementById: id => elements.get(id) };
  win.document = doc;
  const pane = new Element('hbox'); pane.parentNode = { insertBefore(el) { elements.set(el.id, el); } }; elements.set('zotero-items-pane', pane);
  const tags = new Set(['主题/安全', '/在读', '关键词/原关键词']);
  let saves = 0, editable = true, answer = null, registered, sourceRegistered, unregistered;
  const item = { id: 7, libraryID: 1, isRegularItem: () => true, getTags: () => [...tags].map(tag => ({tag})),
    addTag: t => tags.add(t), removeTag: t => tags.delete(t), async save() { saves++; }, getField: field => field === 'extra' ? 'ICLR 2025\n关键词: 测试' : '' };
  const prefs = new Map();
  const z = { initializationPromise: Promise.resolve(), getMainWindows: () => [win], logError: e => { throw e; },
    Tags: { getAll: async () => [...tags].map(tag=>({tag})) }, Items: { get: () => item }, Libraries: { get: () => ({editable}) }, DB: { executeTransaction: async f => f() },
    Prefs: { get: k => prefs.get(k), set: (k,v) => prefs.set(k,v) },
    Notifier: { registerObserver: () => 'observer', unregisterObserver: () => {} },
    ItemTreeManager: { registerColumn: opt => { assert.equal(typeof opt.width, 'string', 'Zotero column width must be a string'); if (opt.dataKey === 'keywordChips') registered = opt; else sourceRegistered = opt; return opt.dataKey; }, unregisterColumn: key => { if(key === 'keywordChips') unregistered = key; } }
  };
  const ctx = vm.createContext({ Zotero: z, APP_SHUTDOWN: 2, Services: { scriptloader: { loadSubScript: (url, target) => { if(url.endsWith('core.js')) vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/core.js'), 'utf8'), target); else target.KeywordPicker={ choose: async () => answer === null ? null : C.parse(answer), close(){} }; } },
    prompt: { alert() {}, prompt: (w,t,message,out) => { if (answer === null) return false; out.value = answer; return true; } } } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/bootstrap.js'), 'utf8'), ctx);
  return { ctx, win, doc, selection, view, tags, item, listeners, elements,
    column: () => registered, sourceColumn: () => sourceRegistered, unregistered: () => unregistered, saves: () => saves,
    answer: value => answer = value, editable: value => editable = value };
}
test('lifecycle registers and unregisters column, listeners, controls', async () => {
  const f = fixture(); await f.ctx.startup({rootURI:'file:///fixture/'});
  assert.equal(f.column().label, '关键词 · 彩色');
  assert.equal(f.listeners.size, 1);
  await f.ctx.shutdown({}, 4);
  assert.equal(f.unregistered(), 'keywordChips'); assert.equal(f.listeners.size, 0);
  assert.equal(f.elements.get('keyword-chips-controls').removed, true);
});
test('filter toggles and clear preserve non-keyword constraints', async () => {
  const f = fixture(); await f.ctx.startup({rootURI:'file:///fixture/'});
  await f.ctx.applyFilter(f.win, '关键词/提示注入');
  assert.deepEqual([...f.selection], ['主题/安全', '关键词/提示注入']);
  await f.ctx.applyFilter(f.win, '关键词/提示注入');
  assert.deepEqual([...f.selection], ['主题/安全']);
  await f.ctx.applyFilter(f.win, '关键词/记忆');
  await f.ctx.applyFilter(f.win, '关键词/隐私');
  await f.ctx.applyFilter(f.win, null, true);
  assert.deepEqual([...f.selection], ['主题/安全']);
  assert.ok(f.view.refreshCount < 10, 'no refresh recursion');
});
test('unload clears only filters activated by the plugin', async () => {
  const f = fixture(); f.selection.add('关键词/原有筛选');
  await f.ctx.startup({rootURI:'file:///fixture/'});
  await f.ctx.applyFilter(f.win, '关键词/新增筛选');
  await f.ctx.shutdown({}, 4);
  assert.deepEqual([...f.selection], ['主题/安全', '关键词/原有筛选']);
});
test('save only keyword tags; cancel and read-only libraries do not write', async () => {
  const f = fixture(); await f.ctx.startup({rootURI:'file:///fixture/'});
  await f.ctx.editItem(f.win,7); assert.equal(f.saves(), 0);
  f.answer('新关键词；第二词'); await f.ctx.editItem(f.win,7);
  assert.deepEqual([...f.tags], ['主题/安全', '/在读', '关键词/新关键词', '关键词/第二词']);
  f.answer(''); await f.ctx.editItem(f.win,7);
  assert.deepEqual([...f.tags], ['主题/安全', '/在读']);
  f.editable(false); f.answer('不应保存');
  await assert.rejects(f.ctx.editItem(f.win,7), /只读/);
  assert.equal(f.saves(), 2);
});
test('renders inert text chips, edit control and actionable filter buttons', async () => {
  const f = fixture(); await f.ctx.startup({rootURI:'file:///fixture/'});
  f.tags.add('关键词/<script>alert(1)</script>');
  const col = f.column(); const cell = col.renderCell(0,col.dataProvider(f.item),{className:'test'},false,f.doc);
  assert.equal(cell.children[0].textContent, '+');
  const chip = cell.children.find(c => c.textContent.startsWith('<script>'));
  assert.ok(chip); assert.equal(chip.innerHTML, undefined);
  chip.events.click({preventDefault(){},stopPropagation(){}});
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(f.selection.has('关键词/<script>alert(1)</script>'));
});

test('publication sources recognize existing curated values without inventing dates or treating identifiers as venues', () => {
  assert.equal(C.sourceFromExtra('ICLR 2025'), 'ICLR 2025');
  assert.equal(C.sourceFromExtra('EMNLP 2025 Findings'), 'EMNLP 2025 Findings');
  assert.equal(C.sourceFromExtra('arXiv 2026（预印本）关键词: 长程数据'), 'arXiv 2026');
  assert.equal(C.sourceFromExtra('arXiv:2611.32085 [cs.AI]'), 'arXiv 2026');
  assert.equal(C.sourceFromExtra('AAAI 2026 Workshop · Trustworthy Agentic AI\n关键词: 注入'), 'AAAI 2026 Workshop · Trustworthy Agentic AI');
  for (const text of ['remark: FinSafe', 'Anonymous ACL submission', 'DOI: 10.2026/example', '关键词: 测试', '']) assert.equal(C.sourceFromExtra(text), '');
});
test('source overrides and clear preserve all other tags and override inherited Extra', () => {
  const tags = ['关键词/注入', '/已读', '发表来源/ICLR 2025'];
  assert.deepEqual(C.sourceLabels(tags, 'arXiv 2024'), ['ICLR 2025']);
  assert.deepEqual(C.sourceChanges(tags, ''), {remove:['发表来源/ICLR 2025'],add:['发表来源/']});
  assert.deepEqual(C.sourceLabels(['发表来源/'], 'ICLR 2025'), []);
  assert.deepEqual(C.sourceChanges(tags, 'EMNLP 2025 Findings'), {remove:['发表来源/ICLR 2025'],add:['发表来源/EMNLP 2025 Findings']});
});
test('source edits save overrides while keywords remain intact; source column renders badges', async () => {
  const f = fixture(); await f.ctx.startup({rootURI:'file:///fixture/'});
  const col = f.sourceColumn(); assert.equal(col.label,'发表来源');
  const cell = col.renderCell(0,col.dataProvider(f.item),{},false,f.doc);
  assert.equal(cell.children[1].textContent,'ICLR 2025');
  f.answer('EMNLP 2025 Findings'); await f.ctx.editSource(f.win,7);
  assert.ok(f.tags.has('关键词/原关键词')); assert.ok(f.tags.has('发表来源/EMNLP 2025 Findings'));
  f.answer(''); await f.ctx.editSource(f.win,7);
  assert.ok(f.tags.has('发表来源/')); assert.ok(f.tags.has('/在读'));
});

test('venue families retain hue across years and Findings without confusing ACL and NAACL', () => {
  for (const s of ['ACL 2025','ACL 2026','ACL 2026 finding','Findings of ACL 2026']) assert.equal(C.sourceFamily(s),'ACL');
  assert.equal(C.sourceFamily('NAACL 2026'),'NAACL');
  const a=C.sourceStyle('ACL 2025'),b=C.sourceStyle('ACL 2026'),c=C.sourceStyle('ACL 2026 Findings');
  assert.equal(a.base,b.base); assert.equal(b.base,c.base);
  assert.notEqual(a.background,b.background); assert.notEqual(b.background,c.background);
  assert.equal(C.sourceStyle('ICLR 2025').base,C.sourceStyle('ICLR 2026').base);
  assert.equal(C.sourceStyle('ACL 2025',{ACL:'#669B7C'}).base,'#669B7C');
});
test('source palettes maintain readable contrast for each year and variant', () => {
  const luminance = hex => {
    const a=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
    return a[0]*.2126+a[1]*.7152+a[2]*.0722;
  };
  for(const family of ['ACL','EMNLP','NAACL','ICLR','ICML','NeurIPS','AAAI','KDD','TMLR','arXiv','Unknown'])
    for(let year=2024;year<=2029;year++) for(const suffix of ['',' Findings',' Workshop']) {
      const s=C.sourceStyle(`${family} ${year}${suffix}`);
      assert.ok((luminance(s.background)+.05)/(luminance(s.foreground)+.05)>=4.5,`${family} ${year}${suffix}`);
    }
});

test('keyword palettes are soft and manual colors keep the same hue with readable text', () => {
  const a=C.keywordStyle('提示注入'),b=C.keywordStyle('提示注入');
  assert.deepEqual(a,b); assert.notEqual(a.base,a.background);
  assert.equal(C.keywordStyle('提示注入',{'提示注入':'#739B7F'}).base,'#739B7F');
  assert.equal(C.KEYWORD_PALETTES.length,8);
});
function pickerFixture() {
  const doc={activeElement:null};
  class E {
    constructor(tag){this.tagName=tag;this.children=[];this.style={};this.events={};this.attrs={};this.value='';}
    append(...n){n.forEach(x=>{x.parent=this;this.children.push(x);});}
    appendChild(n){this.append(n);return n;}
    replaceChildren(...n){this.children=[];this.append(...n);}
    setAttribute(k,v){this.attrs[k]=v;}
    addEventListener(k,f){this.events[k]=f;}
    remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);}
    focus(){doc.activeElement=this;}
    getClientRects(){return [1];}
    querySelectorAll(q){let out=[];for(const c of this.children){if(q.split(',').includes(c.tagName))out.push(c);out.push(...c.querySelectorAll(q));}return out;}
    querySelector(q){return this.querySelectorAll(q)[0];}
  }
  doc.createElementNS=(ns,tag)=>new E(tag);doc.documentElement=new E('root');
  const win={document:doc,addEventListener(){},removeEventListener(){}};
  const ctx=vm.createContext({});vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/picker.js'),'utf8'),ctx);
  const nodes=()=>{const out=[];const go=n=>{out.push(n);n.children.forEach(go);};go(doc.documentElement);return out;};
  const button=text=>nodes().find(n=>n.tagName==='button'&&n.textContent===text);
  const field=name=>nodes().find(n=>n.tagName==='input'&&n.attrs['aria-label']===name);
  return {doc,win,picker:ctx.KeywordPicker,nodes,button,field};
}
test('picker searches without losing selection; saves existing choices and newly typed keywords', async () => {
  const f=pickerFixture();const pending=f.picker.choose(f.win,C,['长期记忆'],['长期记忆','提示注入'],'Paper',{});
  const search=f.field('搜索关键词');search.value='提示';search.events.input();
  const check=f.field('提示注入');check.checked=true;check.events.change();
  const newField=f.field('新增关键词');newField.value='自定义词';
  f.button('保存关键词').events.click();
  assert.deepEqual(Array.from(await pending),['长期记忆','提示注入','自定义词']);
  assert.equal(f.doc.documentElement.children.length,0);
});
test('picker cancel discards selection and custom additions; closing plugin also cancels', async () => {
  const f=pickerFixture();const pending=f.picker.choose(f.win,C,['长期记忆'],['长期记忆'],'Paper',{});
  f.button('清空选择').events.click();f.field('新增关键词').value='不保存';f.button('添加').events.click();
  f.button('取消').events.click();assert.equal(await pending,null);
  const second=f.picker.choose(f.win,C,[],[],'Paper',{});f.picker.closeAll();assert.equal(await second,null);
});
test('color picker supports a palette swatch, reset, and cancel without hex entry', async () => {
  const f=pickerFixture();let pending=f.picker.chooseColor(f.win,C,'提示注入',null);
  f.button('鼠尾草绿').events.click();assert.equal(await pending,'#739B7F');
  pending=f.picker.chooseColor(f.win,C,'提示注入',null);f.button('恢复自动配色').events.click();assert.equal(await pending,'');
  pending=f.picker.chooseColor(f.win,C,'提示注入',null);f.button('取消').events.click();assert.equal(await pending,null);
});


test('semantic colors group related concepts and bilingual synonyms', () => {
  const groups=[['提示注入','记忆污染','Prompt-Injection'],['隐私保护','授权边界','contextual integrity'],
    ['长期记忆','长程任务','persistent memory'],['安全评测','轨迹分析','benchmark'],
    ['谄媚','隐藏行为','sycophancy'],['工具调用','多智能体','multi-agent'],
    ['动态环境','具身智能','dynamic environment'],['金融智能体','金融安全','financial agent']];
  const families=new Set();
  for(const group of groups){const base=C.keywordStyle(group[0]).base;families.add(base);for(const word of group)assert.equal(C.keywordStyle(word).base,base,word);}
  assert.equal(families.size,groups.length);
  assert.equal(C.keywordStyle('提示注入').background,C.keywordStyle('prompt injection').background);
  assert.notEqual(C.keywordStyle('隐私保护').background,C.keywordStyle('授权边界').background);
});
test('specific attack concepts beat generic memory; unknown words stay neutral with word boundaries', () => {
  for(const word of ['长期记忆污染','memory poisoning','记忆投毒']) assert.equal(C.keywordTopic(word).id,'attack');
  for(const word of ['PA','auditory processing','新研究方向']) assert.equal(C.keywordTopic(word).id,'other');
  assert.equal(C.keywordTopic('隐私保护评测').id,'privacy');
});
test('manual color overrides semantics and removing it restores the semantic default', () => {
  const plain=C.keywordStyle('授权边界');
  const custom=C.keywordStyle('授权边界',{'授权边界':'#9B88B5'});
  assert.equal(custom.base,'#9B88B5');assert.equal(custom.manual,true);
  assert.equal(custom.topic,'privacy');assert.notEqual(custom.base,plain.base);
  assert.deepEqual(C.keywordStyle('授权边界',{'其他词':'#9B88B5'}),plain);
  assert.deepEqual(C.keywordStyle('授权边界',{'授权边界':'invalid'}),plain);
});
test('all semantic topics and shade variants maintain readable text contrast', () => {
  const luminance=hex=>{const c=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;};
  for(const topic of C.KEYWORD_TOPICS)for(const aliases of topic.concepts)for(const word of aliases){
    const s=C.keywordStyle(word);assert.ok((luminance(s.background)+.05)/(luminance(s.foreground)+.05)>=4.5,word);
  }
});

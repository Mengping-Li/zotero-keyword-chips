var KeywordPicker = (function () {
  const NS = 'http://www.w3.org/1999/xhtml';
  const active = new Map();
  function el(doc, tag, text, css) {
    const node = doc.createElementNS(NS, tag);
    if (text !== undefined) node.textContent = text;
    if (css) node.style.cssText = css;
    return node;
  }
  function modal(win, title, subtitle, build) {
    active.get(win)?.();
    return new Promise(resolve => {
      const doc = win.document, previous = doc.activeElement;
      const shade = el(doc, 'div', undefined, 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;box-sizing:border-box;padding:16px;background:#182b3240;font:14px -apple-system,BlinkMacSystemFont,sans-serif;color:#263a35;');
      const panel = el(doc, 'section', undefined, 'box-sizing:border-box;background:#fcfdfc;border:1px solid #dce5df;border-radius:15px;box-shadow:0 18px 60px #10261d30;width:650px;max-width:100%;max-height:calc(100vh - 32px);display:flex;flex-direction:column;overflow:hidden;');
      panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', title);
      const h = el(doc, 'h2', title, 'font-size:19px;margin:0;font-weight:600;');
      const sub = el(doc, 'div', subtitle, 'font-size:12px;color:#64746c;line-height:1.6;');
      const content = el(doc, 'div', undefined, 'display:flex;flex-direction:column;gap:13px;min-height:0;min-width:0;overflow-y:auto;overflow-x:hidden;padding:22px;');
      const footer = el(doc, 'div', undefined, 'display:flex;align-items:center;flex-wrap:wrap;gap:10px;flex:0 0 auto;border-top:1px solid #e3ebe5;padding:16px 22px;background:#fcfdfc;');
      content.append(h, sub); panel.append(content, footer); shade.append(panel);
      let closed = false;
      const done = value => {
        if (closed) return; closed = true;
        shade.remove(); win.removeEventListener('unload', cancel);
        if (active.get(win) === cancel) active.delete(win);
        previous?.focus?.(); resolve(value);
      };
      const cancel = () => done(null);
      active.set(win, cancel); win.addEventListener('unload', cancel, {once:true});
      shade.addEventListener('mousedown', e => e.stopPropagation());
      shade.addEventListener('click', e => e.stopPropagation());
      panel.addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
        if (e.key === 'Tab') {
          const nodes = [...panel.querySelectorAll('input,button')].filter(n => !n.disabled && n.getClientRects().length);
          if (!nodes.length) return;
          const first = nodes[0], last = nodes[nodes.length-1];
          if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
          e.stopPropagation();
        }
      });
      doc.documentElement.appendChild(shade);
      try { build({doc,panel:content,footer,done,cancel}); for (const child of content.children) child.style.flexShrink = '0'; } catch(e) { cancel(); throw e; }
    });
  }
  function action(doc, text, fn, primary = false) {
    const b = el(doc, 'button', text, `all:unset;border:1px solid ${primary?'#557b66':'#d6dfd9'};background:${primary?'#416a54':'#f5f8f5'};color:${primary?'#ffffff':'#354e41'};padding:7px 14px;border-radius:7px;font:inherit;cursor:pointer;appearance:none;display:inline-flex;align-items:center;justify-content:center;white-space:nowrap;box-sizing:border-box;min-height:38px;max-height:none;height:auto;line-height:22px;flex-shrink:0;margin:0;`);
    b.type = 'button'; b.addEventListener('click',fn); return b;
  }
  const inputStyle = 'box-sizing:border-box;width:100%;font:inherit;background:#fff;color:#263a35;border:1px solid #cfdcd3;border-radius:8px;padding:9px 11px;';
  function choose(win, core, original, available, paperTitle, overrides) {
    return modal(win, '选择关键词', paperTitle || '勾选关键词后保存，仅应用到当前论文。', ({doc,panel,footer,done,cancel}) => {
      const selected = new Set(original);
      const known = new Set([...available,...original]);
      const search = el(doc,'input'); search.type='search'; search.placeholder='搜索已有关键词或常用候选'; search.setAttribute('aria-label','搜索关键词'); search.style.cssText=inputStyle;
      const summary=el(doc,'div','', 'font-size:12px;color:#53685c;line-height:1.7;max-height:60px;overflow:auto;'); summary.setAttribute('aria-live','polite');
      const list=el(doc,'div',undefined,'overflow-y:auto;min-height:140px;max-height:280px;padding:2px 3px;');
      
      const updateSummary=()=>{ summary.textContent=`已选 ${selected.size} 个${selected.size?'：'+[...selected].join('、'):' · 可以直接保存为空'}`; };
      const render=()=>{
        list.replaceChildren();
        const q=search.value.trim().toLocaleLowerCase();
        let total=0;
        for(const [title,values] of [['文库已有关键词',[...known]],['常用候选（按需选择）',core.KEYWORD_SUGGESTIONS.filter(t=>!known.has(t))]]) {
          const matched=values.filter(t=>t.toLocaleLowerCase().includes(q)).sort((a,b)=>a.localeCompare(b,'zh-CN'));
          if(!matched.length) continue;
          list.append(el(doc,'div',title,'font-size:12px;color:#7a897f;margin:9px 0 7px;'));
          const grid=el(doc,'div',undefined,'display:flex;flex-wrap:wrap;gap:8px;');
          for(const name of matched) {
            const style=core.keywordStyle(name,overrides);
            const label=el(doc,'label',undefined,`display:inline-flex;align-items:center;gap:6px;cursor:pointer;background:${style.background};color:${style.foreground};border:1px solid ${style.border};padding:7px 10px;border-radius:7px;`);
            label.setAttribute('title',`${style.manual?'手动配色':'默认主题：'+style.topicName}`);
            const check=el(doc,'input'); check.type='checkbox'; check.checked=selected.has(name); check.setAttribute('aria-label',name); check.style.cssText='margin:0;accent-color:#527e61;';
            check.addEventListener('change',()=>{ if(check.checked)selected.add(name);else selected.delete(name);updateSummary(); });
            label.append(check,el(doc,'span',name));grid.append(label);total++;
          }
          list.append(grid);
        }
        if(!total)list.append(el(doc,'p','没有匹配项，可以在下方新增。','color:#738478;font-size:13px;'));
        updateSummary();
      };
      search.addEventListener('input',render);
      const create=el(doc,'div',undefined,'display:flex;gap:8px;align-items:center;');
      const text=el(doc,'input');text.type='text';text.placeholder='新增关键词，多个用分号分隔';text.setAttribute('aria-label','新增关键词');text.style.cssText=inputStyle+'min-width:0;flex:1;';
      const error=el(doc,'div','','font-size:12px;color:#9a493c;');error.setAttribute('role','alert');
      const add=()=>{
        try { for(const name of core.parse(text.value)) {known.add(name);selected.add(name);} text.value='';search.value='';error.textContent='';render(); }
        catch(e){error.textContent=e.message;}
      };
      text.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();add();}});
      create.append(text,action(doc,'添加',add));
      const clear=action(doc,'清空选择',()=>{selected.clear();render();});
      const actions=el(doc,'div',undefined,'display:flex;align-items:center;gap:9px;margin-left:auto;');
      footer.append(clear,actions);
      actions.append(action(doc,'取消',cancel),action(doc,'保存关键词',()=>{
        try {
          const next=core.parse([...selected,...core.parse(text.value)].join('；'));
          done(next);
        } catch(e) {error.textContent=e.message;}
      },true));
      panel.append(search,summary,list,create,error);render();search.focus();
    });
  }
  function chooseColor(win, core, label, current) {
    return modal(win,'关键词配色',`“${label}” · 默认主题：${core.keywordTopic(label).name}。手动选色优先，应用于所有同名关键词。`,({doc,panel,footer,done,cancel})=>{
      const grid=el(doc,'div',undefined,'display:grid;grid-template-columns:repeat(4,1fr);gap:10px;');
      for(const p of core.KEYWORD_PALETTES) {
        const s=core.keywordStyle(label,{[label]:p.base});
        const b=action(doc,p.name,()=>done(p.base));
        b.style.cssText=`appearance:none;display:flex;align-items:center;justify-content:center;white-space:nowrap;box-sizing:border-box;min-height:60px;height:auto;line-height:20px;margin:0;font:inherit;padding:18px 10px;border:1px solid ${s.border};border-radius:9px;background:${s.background};color:${s.foreground};cursor:pointer;`;
        if(current?.toLowerCase()===p.base.toLowerCase())b.style.outline='2px solid #698877';
        grid.append(b);
      }
      const row=el(doc,'div',undefined,'display:flex;gap:9px;justify-content:flex-end;margin-left:auto;');
      row.append(action(doc,'恢复自动配色',()=>done('')),action(doc,'取消',cancel));panel.append(grid);footer.append(row);
      grid.querySelector('button').focus();
    });
  }
  function close(win) { active.get(win)?.(); }
  function closeAll() { for(const fn of [...active.values()])fn(); }
  return {choose,chooseColor,close,closeAll};
})();

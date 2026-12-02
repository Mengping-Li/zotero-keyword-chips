/* Pure keyword operations, shared by the add-on and tests. */
var KeywordCore = (function () {
  const PREFIX = '关键词/';
  const PALETTE = ['#2563eb', '#15803d', '#7e22ce', '#c2410c', '#be185d', '#0e7490', '#a16207', '#475569'];
  function labels(tags) {
    return [...new Set(tags.map(t => typeof t === 'string' ? t : t.tag)
      .filter(t => t.startsWith(PREFIX) && t.length > PREFIX.length)
      .map(t => t.slice(PREFIX.length)))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }
  function parse(text) {
    const values = text.split(/[;；\r\n]+/).map(s => s.trim().normalize('NFC'))
      .filter(Boolean).map(s => s.startsWith(PREFIX) ? s.slice(PREFIX.length).trim() : s);
    if (values.some(s => !s || s.length > 100 || /[\u0000-\u001f\u007f]/.test(s))) {
      throw new Error('每个关键词应为 1–100 个字符，且不能包含控制字符。');
    }
    if (values.length > 100) throw new Error('每篇论文最多填写 100 个关键词。');
    return [...new Set(values)];
  }
  function changes(tags, next) {
    const wanted = new Set(next.map(t => PREFIX + t));
    const existing = new Set(tags.map(t => typeof t === 'string' ? t : t.tag));
    return {
      remove: [...existing].filter(t => t.startsWith(PREFIX) && !wanted.has(t)),
      add: [...wanted].filter(t => !existing.has(t))
    };
  }
  function color(label, overrides = {}) {
    if (Object.hasOwn(overrides, label) && /^#[0-9a-f]{6}$/i.test(overrides[label])) return overrides[label];
    let h = 2166136261;
    for (const c of label) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0;
    return PALETTE[h % PALETTE.length];
  }
  function contrast(hex) {
    const rgb = hex.slice(1).match(/../g).map(x => parseInt(x, 16) / 255)
      .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
    const y = .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
    return (y + .05) / .05 > 1.05 / (y + .05) ? '#000000' : '#ffffff';
  }
  const KEYWORD_PALETTES = [
    {name:'鼠尾草绿',base:'#739B7F'}, {name:'雾蓝',base:'#7899B8'},
    {name:'薰衣草紫',base:'#9B88B5'}, {name:'灰粉',base:'#B68D9C'},
    {name:'青瓷',base:'#719F9A'}, {name:'燕麦金',base:'#B29F73'},
    {name:'陶土',base:'#B48E7E'}, {name:'石板灰',base:'#929DA9'}
  ];
  const KEYWORD_SUGGESTIONS = ['提示注入','长期记忆','授权边界','隐私保护','工具调用','多智能体',
    '安全评测','动态环境','主动性','个性化','记忆污染','长程任务','隐藏行为','长程数据','金融智能体','上下文完整性'];
  // Local bilingual semantic vocabulary. Specific concepts win over broad matches;
  // unknown/ambiguous words stay neutral instead of getting an arbitrary hue.
  const KEYWORD_TOPICS = [
    {id:'attack',name:'攻击与注入',base:'#9B88B5',concepts:[
      ['提示注入','间接提示注入','prompt injection','indirect prompt injection'],
      ['记忆污染','记忆投毒','知识库投毒','数据投毒','memory poisoning','memory injection','data poisoning','agent poisoning'],
      ['越狱','jailbreak','jailbreaking'],['对抗攻击','攻击','注入','投毒','attack','attacks','injection','poisoning']]},
    {id:'privacy',name:'隐私与授权',base:'#739B7F',concepts:[
      ['隐私保护','隐私泄露','隐私','privacy','privacy protection','data leakage'],
      ['授权边界','权限控制','访问控制','授权','权限','authorization','access control','permission','permissions'],
      ['上下文完整性','情境完整性','contextual integrity']]},
    {id:'memory',name:'记忆与长程任务',base:'#7899B8',concepts:[
      ['长期记忆','持久记忆','长时记忆','long term memory','persistent memory'],
      ['记忆','memory','memories'],['长程任务','长期任务','长程数据','长期规划','long horizon','long term planning'],
      ['时间感知','时序推理','时间推理','temporal reasoning','temporal awareness']]},
    {id:'evaluation',name:'评测与审计',base:'#719F9A',concepts:[
      ['安全评测','安全评估','安全基准','safety evaluation','safety benchmark'],
      ['轨迹分析','轨迹审计','行为审计','trajectory analysis','trajectory audit'],
      ['评测','评估','基准','审计','benchmark','benchmarks','evaluation','assessment','audit','auditing']]},
    {id:'alignment',name:'行为与对齐',base:'#B68D9C',concepts:[
      ['谄媚','迎合','sycophancy','sycophantic'],['隐藏行为','欺骗','欺骗性对齐','hidden behavior','hidden behaviours','deception','deceptive alignment'],
      ['对齐','alignment'],['个性化','用户偏好','personalization','personalisation','user preference'],
      ['主动性','主动智能体','proactivity','proactive agent']]},
    {id:'tools',name:'工具与协作',base:'#B48E7E',concepts:[
      ['工具调用','工具使用','tool use','tool calling','function calling'],
      ['多智能体','智能体协作','multi agent','multiagent','agent collaboration'],
      ['工作流','workflow','workflows'],['网页浏览','浏览器智能体','web browsing','browser agent']]},
    {id:'environment',name:'环境与交互',base:'#8199A3',concepts:[
      ['动态环境','动态适应','环境适应','dynamic environment','dynamic adaptation'],
      ['具身智能','具身智能体','embodied agent','embodied intelligence'],
      ['移动端','移动智能体','mobile agent'],['交互环境','沙箱','interactive environment','sandbox']]},
    {id:'finance',name:'金融与专业应用',base:'#B29F73',concepts:[
      ['金融智能体','金融安全','金融','financial agent','financial safety','finance','financial'],
      ['交易','投资','trading','investment'],['专业应用','专业领域','domain specific']]}
  ];
  function keywordHash(text) {
    let h=2166136261;
    for(const c of text) h=Math.imul(h^c.codePointAt(0),16777619)>>>0;
    return h;
  }
  function semanticText(text) {
    return String(text).normalize('NFKC').toLowerCase().replace(/[-_‐‑–—/]+/g,' ').replace(/\s+/g,' ').trim();
  }
  function keywordTopic(label) {
    const value=semanticText(label);
    let best=null,score=0,concept='';
    for(const topic of KEYWORD_TOPICS) for(const aliases of topic.concepts) for(const alias of aliases) {
      const term=semanticText(alias);
      // English words require boundaries (e.g. "audit" must not match "auditory").
      const hit=/^[a-z0-9 ]+$/.test(term)
        ?new RegExp('(?:^|[^a-z0-9])'+term+'(?:$|[^a-z0-9])').test(value):value.includes(term);
      if(!hit)continue;
      const weight=(value===term?1000:0)+term.length;
      if(weight>score){score=weight;best=topic;concept=aliases[0];}
    }
    return best?{id:best.id,name:best.name,base:best.base,concept}
      :{id:'other',name:'未归类',base:'#929DA9',concept:value};
  }
  function keywordStyle(label, overrides = {}) {
    const topic=keywordTopic(label);
    const manual=Object.hasOwn(overrides,label)&&/^#[0-9a-f]{6}$/i.test(overrides[label]);
    const base=manual?overrides[label]:topic.base;
    // Synonyms share a shade; different concepts in the same topic vary subtly.
    const tint=manual ? .24 : .21+(keywordHash(topic.concept)%5)*.014;
    return {base,topic:topic.id,topicName:topic.name,manual,
      background:mixHex('#ffffff',base,tint),foreground:mixHex('#24352b',base,.30),border:mixHex('#ffffff',base,tint+.15)};
  }
  const SOURCE_PALETTES = {
    ACL: ['#669B7C', '#2D5940'], EMNLP: ['#639C94', '#285951'],
    NAACL: ['#8A9D66', '#485A2D'], EACL: ['#78A08A', '#365B46'],
    ICLR: ['#7399BE', '#345776'], ICML: ['#9582B6', '#574571'],
    NeurIPS: ['#B48A78', '#714C3B'], AAAI: ['#B59B65', '#68552C'],
    IJCAI: ['#B59070', '#6D5034'], KDD: ['#AD829C', '#69455C'],
    CVPR: ['#809EAC', '#3C5967'], TMLR: ['#8792A7', '#454F65'],
    JMLR: ['#8C8CAB', '#494961'], arXiv: ['#9CA3AC', '#505963']
  };
  function sourceFamily(label) {
    for (const name of Object.keys(SOURCE_PALETTES)) {
      if (new RegExp('\\b' + name + '\\b', 'i').test(label)) return name;
    }
    return label.replace(/\b(?:19|20)\d{2}\b/g, '').replace(/\b(?:findings?|workshops?)\b/gi, '')
      .replace(/[·:：()（）]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase() || '其他';
  }
  function mixHex(a, b, weight) {
    return '#' + [1,3,5].map(i => Math.round(parseInt(a.slice(i,i+2),16)*(1-weight)
      + parseInt(b.slice(i,i+2),16)*weight).toString(16).padStart(2,'0')).join('');
  }
  function sourceStyle(label, overrides = {}) {
    const family = sourceFamily(label);
    const palette = SOURCE_PALETTES[family] || ['#889FA0', '#435A5B'];
    const override = Object.hasOwn(overrides,family) && /^#[0-9a-f]{6}$/i.test(overrides[family]) ? overrides[family] : null;
    const base = override || palette[0];
    const year = Number(label.match(/\b(?:19|20)\d{2}\b/)?.[0] || 2024);
    const finding = /\bfindings?\b/i.test(label);
    const workshop = /\bworkshops?\b/i.test(label);
    const weight = .19 + (((year-2024)%5+5)%5)*.026 + (finding ? .06 : 0) - (workshop ? .025 : 0);
    return { family, base, background: mixHex('#ffffff',base,weight),
      foreground: override ? mixHex('#18221d',base,.28) : palette[1],
      border: mixHex('#ffffff',base,weight+.14) };
  }
  const SOURCE_PREFIX = '发表来源/';
  function sourceFromExtra(extra) {
    const line = String(extra || '').split(/\r?\n/)[0].trim()
      .split(/\s*(?:关键词|remark)\s*[:：]/i)[0].trim();
    if (/^arxiv\s*:\s*\d{4}\.\d+/i.test(line)) {
      return 'arXiv 20' + line.match(/:\s*(\d{2})/)[1];
    }
    // Existing curated venue/year entries only; never interpret arbitrary Extra metadata.
    if (!/^[A-Za-z][A-Za-z0-9& .’'()/-]*\b(?:19|20)\d{2}\b/.test(line)) return '';
    if (/^(?:DOI|ISBN|ISSN|URL|Citation Key|arXiv ID)\s*:/i.test(line)) return '';
    return line.replace(/\s*[（(](?:预印本|网页)[）)]\s*$/, '').trim();
  }
  function sourceLabels(tags, extra) {
    const raw = tags.map(t => typeof t === 'string' ? t : t.tag);
    if (raw.some(t => t.startsWith(SOURCE_PREFIX))) {
      return [...new Set(raw.filter(t => t.startsWith(SOURCE_PREFIX))
        .map(t => t.slice(SOURCE_PREFIX.length)).filter(Boolean))];
    }
    const source = sourceFromExtra(extra);
    return source ? [source] : [];
  }
  function sourceChanges(tags, text) {
    const values = parse(text).map(t => t.startsWith(SOURCE_PREFIX) ? t.slice(SOURCE_PREFIX.length) : t);
    const desired = new Set(values.length ? values.map(t => SOURCE_PREFIX + t) : [SOURCE_PREFIX]);
    const raw = tags.map(t => typeof t === 'string' ? t : t.tag);
    return { remove: raw.filter(t => t.startsWith(SOURCE_PREFIX) && !desired.has(t)),
      add: [...desired].filter(t => !raw.includes(t)) };
  }
  return { PREFIX, labels, parse, changes, color, contrast, KEYWORD_PALETTES, KEYWORD_SUGGESTIONS, KEYWORD_TOPICS, keywordTopic, keywordStyle, sourceFamily, sourceStyle, SOURCE_PREFIX, sourceFromExtra, sourceLabels, sourceChanges };
})();
if (typeof module !== 'undefined') module.exports = KeywordCore;

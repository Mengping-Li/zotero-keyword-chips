# 开发、测试与发布

[返回首页](../README.md)

## 代码结构

```text
src/
  manifest.json     Zotero 扩展清单
  bootstrap.js      生命周期、列注册、筛选、保存、偏好与通知刷新
  core.js           纯函数：标签、主题匹配、颜色、发表来源解析
  picker.js         关键词选择器、配色面板及焦点处理
tests/
  keywords.test.cjs  Node 测试与轻量 Zotero/DOM 模拟
docs/               用户、设计、数据及开发文档
build.py            将 src/ 打包为 XPI 并生成 SHA-256
```

扩展 ID 为 `keyword-chips@personal-research.local`。它是已发布插件的稳定身份；升级时不要随意改动，否则可能被视为另一个插件。独立分发的 fork 应使用自己的 ID 并检查数据前缀与偏好键是否会与原版冲突。

`bootstrap.js` 通过 `Services.scriptloader.loadSubScript()` 将核心模块加载到指定作用域。模块以顶层 `var KeywordCore` / `var KeywordPicker` 暴露，不能未经验证改为只挂在 `globalThis` 上。

## 环境与运行

建议 Node.js 22+、Python 3.9+，无需 npm 安装。测试使用 Node 内置 `node:test`，打包使用 Python 标准库。

```sh
git clone https://github.com/Mengping-Li/zotero-keyword-chips.git
cd zotero-keyword-chips
node --test tests/keywords.test.cjs
python3 build.py
```

输出：

```text
dist/keyword-chips-<manifest version>.xpi
dist/SHA256SUMS.txt
```

XPI 本质上是 ZIP，清单及脚本必须位于归档根部。构建只遍历 `src/`，不把测试、文档、文库或本机配置打进去。当前 ZIP 包含文件时间戳，因此相同源码的两次重建不保证逐字节一致；发布的 SHA-256 应取自实际上传的包。

## 自动测试覆盖

0.4.1 共 24 项检查，覆盖：

- 清单必填项与版本约束；关键词前缀隔离、去重、输入校验。
- 保存／取消／只读保护，非关键词标签保留。
- 注册与卸载、筛选组合、卸载清理及惰性文本渲染。
- 来源解析、覆盖、空标记与会议家族识别。
- 默认配色、中英文同义词、未知词回退、手动覆盖及对比度。
- 真实 `picker.js` 在轻量 DOM 模拟中的搜索、选择、新增、取消和颜色选择。

模拟不实现浏览器排版，也不运行真实 Zotero 数据库和同步。自动测试通过不代表所有操作系统、缩放设置、其他插件组合都兼容。

## 实机检查清单

使用测试文库，记录系统和 Zotero 版本：

1. 从 XPI 安装并确认版本和启用状态；主列表可见两列。
2. 打开关键词面板，检查目标标题、已有词、搜索、勾选和底部按钮。
3. 新增一个测试词并保存；重新打开检查；取消临时修改应不写入。
4. 点击关键词筛选，叠加筛选，再清除；其他筛选条件应保留。
5. 检查同主题默认色、手动覆盖、重置；重启后手动色仍在。
6. 来源继承 Extra、手动覆盖、留空和移除覆盖后的恢复行为。
7. 窄窗口、长标题、长关键词、大量候选、不同缩放与深色模式。
8. 禁用／卸载后列、工具栏和弹窗清理，原生标签保留。

目前发布记录中完成过 macOS / Zotero 10.0.9 的核心交互验证；本清单中的全部平台与边界场景并未都完成实机验证。不要将计划检查项写成已验证结论。

## 修改规则时的约束

- 颜色变更只影响外观，不重命名标签、不批量更改论文元数据。
- 同义词配色相同，不意味着标签数据被合并。
- 不用 `innerHTML` 插入用户输入。
- 非关键词标签要在保存时保留；Zotero 数据修改走事务及 Item API。
- 面板取消、插件卸载和窗口关闭都应结束未完成选择。
- 默认色不能伪装成精确语义推理；新增词表规则应有正反测试。

## 发布流程

1. 更新 `src/manifest.json` 版本、CHANGELOG 和涉及的文档。
2. 跑测试并构建，检查归档仅包含预期脚本与清单。
3. 按需完成实机验证，在 release notes 中注明范围和限制。
4. 提交并创建对应 `vX.Y.Z` Git tag。
5. 创建 GitHub Release，上传 `.xpi` 和对应 `SHA256SUMS.txt`。
6. 从公开下载页检查文件、版本与校验和，再宣布发布。

CI 对 push / pull request 执行测试和构建并保存构建产物；不会自动创建公开 Release。当前 `update_url` 是 `.invalid` 占位，没有自动更新端点；因此不要宣传自动升级能力。

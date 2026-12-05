# Albumark 智能体工作参考

> 本文件供 AI 智能体快速了解项目现状与工作约定，只写「当前功能介绍 +
> 架构 + 约定」，不写变更历史（变更看 CHANGELOG.md，面向用户的功能
> 详情看 README.md）。

## 项目概览

**Albumark**——轻量、本地优先的图像批量水印与快速辑录工具。当前版本
**2.0.0**（2026-12-05）。

- 前端：Vue 3 + TypeScript + Vite（Composition API + Pinia）
- 桌面端：Tauri 2（Rust，`src-tauri/`）
- 安卓端：Capacitor（`android/`）
- 纯本地运行：无后端服务，数据全部落盘在用户自己的工作目录

## 目录结构速查

| 路径 | 职责 |
| --- | --- |
| `src/core/` | 平台无关纯逻辑：`fs`（文件系统抽象，桌面 plugin-fs / 安卓 Capacitor / 浏览器无能力三态；含 `dirSize` 递归体积统计）、`platform`（平台判定 / 窗口背景与 reveal）、`archive`（ZIP 流式打包与解包，fflate）、`imageFormat`（按魔数识别 JPG/PNG）、`bg`（背景水印四处同源）、`layout`（水印锚点 / 包围盒 / 命中测试 / 选中框手柄的唯一几何入口）、`wmUnits`（水印数值的长边 1000px 基准与换算）、`viewport`（移动端横竖屏 / 桌面窄窗的唯一判定，驱动 `.panels-bottom`；`mobileLandscape` = 移动端横屏形态）、`cropFactor`（35mm 等效焦距换算：相机直写值 → 机身画幅表 → 焦平面尺寸）、`systemBars`（安卓系统栏**图标明暗**随主题，Capacitor 8 内置 SystemBars 插件；状态栏显隐在原生 `MainActivity.applyImmersiveBars`，见「移动端横屏形态」）、`assetData`（水印素材的入库形态：超预算的 dataUrl 逐级降采样，localStorage 写不下时明确提示而不是静默丢配置）、`bgFx/`（工作区背景三种 canvas 动效：`ripple` / `photos` / `mark`，含 `dirty` 局部重绘与 `color` 配色缓存）、`dockdrag`（悬浮面板的拖动 + 动量投影 + 弹簧吸附手势，操作面板与侧边照片栏共用）、`aspect`（画幅比短标签 3:2 / 4:3，照片列表栏标注用）、`thumbImage`（把用户选的图片压成长边 480px 的 JPEG 封面）、`storageReport`（数据目录占用扫描）、`watermarkStorage`（水印占用统计：各项目水印配置 + 模板库 + 内嵌素材）、`watermarkKeys`（水印 / 模板库的 localStorage 键，持久化与统计共用）、`watermarkFile`（水印模板 zip 打包 / 解析）、`brandMark`（品牌图形的 canvas 路径与周长，动效背景用）、`updater`（更新检查/下载/暂停续传）、`storage` / `format` / `viewmotion` / `longpress` / `rubberband`（框选手势的唯一实现）等工具 |
| `src/i18n/` | 界面国际化：`types`（Locale / 语言注册表 / `isLocale` 白名单 / 系统语言探测）、`index`（`useI18n` / `t`，键=中文原文，8 语字典）、`messages/{zh-TW,en,fr,de,es,ja,ko}/<域>.ts`（按域拆分的词条） |
| `src/stores/` | Pinia 状态：`workspace`（目录/项目/两级页导航/多选批量/照片墙抽样 `wallPhotos`）、`watermark`（图层与模板）、`images`、`settings`（主题/更新渠道）、`updater`（全局更新状态机：检查/下载/暂停/读秒安装/弹窗开合）、`history`（撤销重做）、`export`、`templates`、`ctxMenu`、`toast` 等 |
| `src/components/` | 页面与业务组件：`WorkspacePage`（工作目录⇄工作项目两级页）、`PreviewCanvas`、`WatermarkPanel`、`LibraryStrip`（照片列表栏：底部横条 / 侧边悬浮卡片双形态，布局浮层入口在栏内）、`LibraryLayoutPanel`（照片列表栏布局，设置页与栏内浮层共用）、`SettingsPage`、`TemplateInfoDialog`（模板名称 / 署名 / 说明 / 封面编辑，模板库与工作室共用）、`UpdateDialog`（软件更新 / 版本回退弹窗）、`VersionListDialog`（全部版本列表、类型筛选与升降级确认）、`AppTitleBar`（自绘窗控）、`StorageReport` / `WatermarkStorage`（数据目录 / 水印的占用报告）· `WorkspaceBackground` / `WorkspaceBackgroundPanel`（工作区背景渲染色与设置面板）、`ProjectCardLayoutPanel`（卡片布局，设置页与页头浮层共用）；`ui/` 通用件（AppButton / AppDialog / AppSlider / AppDropdown / AppPopover / EmojiPicker / ReleaseNotes…） |
| `src/workers/` | `render.worker.ts`：底图解码 + 调节的 Worker 合成 |
| `src-tauri/src/` | Rust 侧：`update.rs` / `relaunch.rs`（下载后退出替换安装包）、`move_to_trash` 回收站命令 |
| `scripts/` | 构建期辅助脚本：`release-notes.mjs`（从 CHANGELOG 提取某版本发布说明并把手工折行重排成单行，CI 与 `npm run notes` 共用）、`flatten-logo.mjs`（品牌图形拉平）、`修复已损坏提示.command`（随 DMG 分发） |
| `android/` | Capacitor 工程；版本号在 `android/app/build.gradle` |

## 功能模块一句话索引

1. **工作目录与工作项目**：两级页结构（目录页 ⇄ 项目页，推入/弹出过渡、
   容器高度平滑渐变）；多目录、目录/项目 emoji 图标与简介（编辑信息，
   **`ui/EmojiPicker.vue` 常用清单 + 自定义输入**：自定义按字形簇计数，
   `🧑‍🚀` 这类组合算一个字符，上限 50 字符且必须恰好 1 个才可用）；
   多选批量操作（点选 + 桌面框选，复制/移动/导出/删除）；项目导入导出
   （ZIP 流式，不整包驻留内存）；删除：桌面移入系统回收站，安卓**直接删除、
   不可撤销**（确认框警示）；两页各带**搜索过滤**，目录行与项目卡支持**桌面右键菜单**
   （与 ⋯ 下拉同源）；**占用体积显示**（`refreshStats` 异步扫描，设置可关）；
   工作项目卡片支持**缩略图 / 纯净**两种样式与**布局（固定列数 / 自适应）/
   列数 / 卡片最小宽度 / 高度 / 圆角**设置；**框选可在页面任意位置起框**
   （卡片外的整页留白也算）；多选选中的卡片带**置顶强调色描边**
2. **批量导入**：拖入/整文件夹递归/图片链接导入；JPG/PNG 按文件头魔数
   识别；EXIF 摘要提取；「复制 / 链接」两种入库方式可在同一项目共存
   （链接方式带 SHA-256 识别码；失联重定位支持单张选文件与按文件夹
   同名匹配批量确认——`RelinkDialog.vue`，识别码预校验三态展示）
3. **水印工作室**：独立页面，图层式（文本/图像/EXIF 令牌），锚点三种参照
   （当前图片九宫格 / 其他水印联动 / 自由百分比坐标，可在预览点选），
   **有背景水印时锚点坐标系是照片矩形，随外扩 / 画幅比例贴住照片**；
   偏移 / 边框宽度 / 背景照片位移与圆角都是**长边 1000px 基准的设计像素**，
   界面数字不随照片变、渲染按照片长边等比换算（见「水印数值基准」）；
   原地复制图层，平铺整图，**测试画幅 16:9 / 9:16 / 1:1 / 4:5 /
   3:2 / 自定义长宽**（cover 裁切样张），**可载入自己的测试图片**并按当前
   画幅 cover 裁切（可恢复内置样张），按工作项目隔离，内置模板 7 个，
   面板与工作室均可保存自制模板；模板库支持 **zip 单文件导入 / 导出**
   （描述文件 `albumark-watermark.json` + 水印数据 `watermark.json` + `assets/`），
   卡片右下角常驻导出按钮、编辑页头也有显式入口；**模板库可建文件夹分类**
   （内置模板也能归类，只记归属），**多选 / 框选后可批量移到文件夹或删除**
   （内置不可删，框选在整片模板库里都能起框，选中卡片带置顶描边）；
   **自建模板可编辑署名 / 说明并替换卡片封面**（封面压成长边 480px 的 JPEG，
   可恢复自动生成；三项随模板保存与 zip 导出导入一起走，内置模板只读），
   入口有两处——模板库卡片菜单与**工作室编辑页头「编辑信息」**，共用
   `TemplateInfoDialog.vue`；**水印面板「应用模板」弹窗顶部带文件夹筛选条**
   （全部 / 未分类 / 各文件夹，附数量；模板库无文件夹时整条隐藏）；
   **文本水印的 EXIF 令牌含「等效焦距」**（`{FocalLength35}`，按机型画幅把物理
   焦距换算成 35mm 等效值；全画幅上与焦距相同，内容区直接提示两个令牌输出一致，
   画幅判断不出时说明原因并留空）；图层顺序**只用手柄拖拽调整**
   （行内不再有上移 / 下移箭头）；
   选中水印显示**四角缩放 / 顶部旋转手柄**
4. **快速辑录 + 预览画布**：Worker 分层渲染、切图保持缩放、方向键切图、
   自定义右键菜单（`core/longpress.ts` + `stores/ctxMenu.ts`，选中水印时顶部
   带水印快捷指令组）、性能档位；左下角**缩放药丸左右带加减按钮**（按
   `ZOOM_STEPS` 档位逐级缩放，到达上下限禁用对应一侧），中间数值弹预设菜单
   （数值平时居中，悬停时左移半个箭头位宽给箭头让位，药丸总宽不变）；
   **左键框选水印 / 整组拖动 / 空格+左键平移**（见下方「画布手势」）；
   **照片列表栏**可选底部横条或侧边悬浮卡片，栏内自带布局浮层
   （见下方「照片列表栏」）；**移动端竖屏固定底部形态、横屏才允许侧边**
   （见「移动端布局」）；
   水印 / 边框 / 背景照片几何按「长边 1000px 基准」等比换算，缩放补渲
   不改变构图（见「水印数值基准」）；**预览加载态覆盖「原文件读入中 → 首帧
   合成中」两段**，合成完成后画面淡入，够快时不出动画直接替换（见「预览上屏
   状态机」）；加载动画居中于 `avail`（可用区域）——竖屏让开底部面板、横屏
   让开左右两块面板，不是整个画框；缩略图呼吸占位（安卓走本地文件 URL 流式
   读取，见「移动端图片装载」）；**裁剪页不渲染任何水印**（文字 / 图片 / 边框 / 背景一概不画，只剩
   照片与裁剪框，退出后恢复）；进出裁剪页保持缩放与位置；失联照片渲染区占位
   （`PreviewCanvas.vue` 的 missing-view，relink 事件由 App.vue 的
   relinkOne 处理）
5. **操作面板与导出**：水印/调节/裁剪/导出四页签；导出范围自选（全部
   选择/取消全选/框选弹窗 `ExportPickDialog.vue`——拖框相交 + Shift 连续
   选段）、预计大小实算、JPG 保留 EXIF；**导出并发按像素数限流**
   （`core/exporter.ts` 的 `safeClients`，单张峰值约 17 B/px、预算 1GB，
   24MP 最多 2 路），调色中间缓冲一律 8 位
6. **设置与通用**：**语言**（侧边栏第一位；简体中文 / 繁體中文 / English /
   Français / Deutsch / Español / 日本語 / 한국어 八种，首次按系统语言，
   繁体地区优先繁體中文）· 九款主题（含跟随系统，**当前主题的色卡以强调色
   描边高亮**）· 启动动画 · 显示字体 ·
   **默认缩放**（首次打开项目时的显示大小，100% = 适应窗口；只决定初次停在
   哪一档，不参与最小缩放、也不被其钳制）·
   **平移安全区**（0–200 px，任何缩放下都可把照片拖离原位这么远，0 为最多贴边）·
   **最小缩放**（滚轮 / 双指能缩到的最小比例，30–100%）· 预览质量 ·
   **照片列表栏**（底部 / 侧边二选一；侧边为可拖动换边、可收起的悬浮卡片，
   与操作面板永不同侧，同侧时自动互换；缩略图大小两种形态共用、列数仅侧边；
   **按原画幅显示** / **标注画幅比** / **状态图标大小**；列表栏内与设置页共用
   同一布局面板）·
   **工作区背景**（跟随主题 / 纯色 / 渐变 / 三种 canvas 动效 + 不透明度 + 帧率）·
   **工作项目卡片**（缩略图 / 纯净样式；布局固定列数 / 自适应；列数 /
   卡片最小宽度 / 高度 / 圆角；同一面板也挂在工作项目页头）·
   **显示文件大小**（工作区体积扫描开关）·
   **数据存储分析**（桌面：总量 / 分类 / 逐目录逐项目占用，只扫含
   albumark.json 的项目文件夹）·
   **水印占用空间**（各项目水印配置 / 模板库 / 内嵌图片素材的合计与分段占比，
   可展开逐项目明细，显示本地存储已用量与配额）·
   **重新运行引导**（先经确认对话框，再保存并关闭当前项目、回到目录页、打开
   引导页）· 自动更新（stable/beta 渠道，GitHub Releases
   检查 + 下载 + 暂停续传 + 速度显示 + 代理线路切换测速；检查到新版本自动弹出
   更新弹窗，集中展示更新日志与下载进度，下载中切走设置页在后台继续）；
   **版本列表**（`VersionListDialog.vue`）列出全部 Release（含预发布），
   可按**全部 / 正式版 / 测试版**筛选，就地更新或降级，降级在行内二次确认并
   强警告不可回滚；关于页的入口单独一行（「历史版本」）。侧边栏「水印」分组
   （原「水印与导入」）管理水印吸附与 EXIF 缺失提醒。**移动端布局**：横屏时
   安卓状态栏默认折叠、顶栏贴顶、预览铺满左右，竖屏为底部抽屉 + 圆形展开按钮
   （见「移动端布局」）

## 工作约定（重要）

- **版本号同步 6 处**：`package.json`、`src/core/version.ts`、
  `src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、
  `src-tauri/Cargo.lock`（仅 albumark 包一行）、`android/app/build.gradle`
  （versionName + versionCode；2.0.0 = versionCode 36，每版 +1）。
  版本声明升到 X 后，本对话内所有改动都归属该版本
- **不本地构建**：vite build / cargo / gradle 都不做；静态验证用
  `npm run typecheck`（vue-tsc）；调试/验证可启动 dev 服务器
  （如 `npx vite --port 5201`），浏览器端无文件系统能力时可在 index.html
  临时注入 `window.Capacitor` mock 验证沙箱分支（验证后删除，勿提交）
- **更新链路命名对齐四项**（动 updater/relaunch/release.yml 前必查）：
  1. 打包名 `Albumark_{版本}_{平台架构}.zip` 对应前端 `templateAssetName()`
     兜底；
  2. 预发布判定「tag 含 `-`」前端过滤与 CI 一致；
  3. zip 内文件名固定 Albumark.exe/.dmg/.apk；beta2 及更早是裸 dmg / exe / apk，
     `downloadUpdate` 按 zip 魔数分流，不要改回一律解压；
  4. 客户端认领以 Release 实际产物名为准（抓 expanded_assets 片段解析），
     不要退回硬拼模板
- **发布说明由脚本生成（动 release.yml 或改 CHANGELOG 书写格式前必读）**：
  `scripts/release-notes.mjs --version <x.y.z>` 取 CHANGELOG 对应版本段，并把
  **手工折行重排成一条一行**——GitHub Release 按硬换行渲染，原样折行会让每条
  说明碎成几行还带缩进。prepare job 用它校验版本段存在且有内容，release job
  用它写 `release-notes.md`（失败才回退 `--generate-notes`），重发已有 Release
  时说明一并重写。本地预览：`npm run notes -- --version 2.0.0`
- **水印数值基准（动水印几何前必读）**：图层 `offsetX/Y`、边框四边宽度、
  背景层 `offsetX/Y` 与 `radius` 都是**长边 1000px 参考画布上的设计像素**
  （`core/wmUnits.ts` 的 `WM_REF_LONG`），不是原图像素。渲染时统一乘
  `wmUnit(照片宽, 照片高) = max(w,h) / 1000`，所以同一套水印在 1000px 样张与
  6000px 原图上的比例完全一致；界面数字永远不随照片变化（`LayerEditor` 的
  文字大小也按 1000 基准显示）。`layout.ts` / `drawLayers` 内部自己按传入的
  画布长边求系数，**不要再引入 pxScale / sourceScale / renderScale**——
  预览降采样、导出全分辨率、缩略图各自按自己的画布长边算，结果天然一致。
  拖动写回必须除以同一个 `wmUnit`：预览/工作室用 `wmRect`（有背景时是照片
  矩形），背景照片拖动用 `resultPhoto.size`（photoScale 之前），缩略图与
  工作室的边框扩张同样按照片长边折算。旧值原样沿用（40 仍是 40）。
- **等效焦距换算（动 EXIF 令牌前必读）**：`ExifSummary.focalLength35` 由
  `readExif` 调 `core/cropFactor.ts` 的 `equivalentFocalLength` 得出，三级来源
  取到即止——① 相机直写的 `FocalLengthIn35mmFormat`（同一机身换镜头、开数码
  变焦时系数各不相同，只有它准）；② **机身画幅表** `BODY_RULES`（厂商标称倍率，
  输出与相机宣传口径一致，不受照片被缩放过的干扰）；③ 焦平面分辨率 + EXIF
  像素尺寸反推传感器尺寸（只给表里没有的机身用）。**有机型可查时不采信焦平面
  数据**：第三方工具缩放照片常不同步改写它。画幅表只收画幅明确、型号规律清楚的
  机身，**手机与小巧 DC 不收**（多镜头系数不同，只能靠直写值）；新增机型保持
  「全画幅 / 特例在前，宽泛规则在后」的顺序，并注意厂商的 Model 写法——佳能、
  尼康带 `Canon EOS …` / `NIKON D…` 前缀，徕卡 M8 是 1.33 的特例，索尼
  `RX1` 与 `RX100` 只差一个 0。exifr 把枚举值翻译成字符串（单位是 `"Inch"` /
  `"Centimeter"`），mm 单位则留在原始数字 `4`，`unitMm` 两种都认。令牌键是
  `{FocalLength35}`（`core/tokens.ts` 的 `TOKENS`，文件名模板同样可用）；
  `eqFocalSame` 判「与物理焦距输出一致」，`eqFocalNote` 返回 `same` / `unknown`
  供 `LayerEditor` 显示提示，`unknown` 时该令牌不再重复列进「缺少」警告。
  **`SAMPLE_EXIF` 按真实 iPhone 写法**：物理 6.765mm、等效 24mm——工作室里
  `{焦距}` 显示 7mm、`{等效焦距}` 显示 24mm，与真机输出一致，内置「EXIF
  参数条」缩略图也随之显示 7mm；不要改回两者都是 24（会触发「相同」提示）。
- **水印令牌缺数据一律留空**：`core/tokens.ts` 的 `resolveTokens` 只替换已知
  令牌（`TOKENS` 的全部键 + `Make`），取不到值时输出空串——界面文案「对应令牌
  会留空」与导出结果必须一致，不要退回「把 `{Model}` 原文印在照片上」；拼错的
  未知令牌仍原样保留，方便发现笔误。`missingTokens()` 列出某张照片缺哪些令牌，
  供面板常驻提示（`FocalLength35` 判不出画幅时由 `eqFocalNote` 单独说明，不重复列）
- **版本号比较用自然序（动 `isNewer` / 版本列表前必读）**：`compareIdentifier`
  把预发布标识符按字母 / 数字自然切段，数字段按数值比较，`beta10 > beta9`；
  不要再写整段字典序比较（会判反）。版本列表排序、`isNewer` 与降级判定共用
  这一份实现
- **版本列表数据源**：`listReleases()` 优先 GitHub REST（一次取全，含资产），
  失败退回 `releases.atom`（仅最近十条）；选中版本用 `releaseToUpdateInfo()`
  解析资产，下载安装仍走 `downloadUpdate` / `installStagedUpdate`——降级
  只是多一层确认与警告，不要另写安装链路。版本列表的「全部 / 正式版 / 测试版」
  三段筛选按 `entry.prerelease` 过滤（正式版 = 非预发布），关闭弹窗时重置为「全部」
- **UI 改动调用 kill-ai-slop 与 apple-design 两个 skill**：项目是克制的
  单强调色系统（品牌橙 #FFA72F），新 UI 沿用现有 token（`--dur-hover` /
  `--ease-soft` 等，见 `src/styles/tokens.css`，CSS 变量 43 个全在用）；
  kill-ai-slop 基线为 src 范围 5 组 31 hits（2026-12-02 复测，用 --json 取完整命中，文字报告会截断），复扫不新增即通过（文档里作为功能示例的 emoji 不计入；`ReleaseNotes` 的列表圆点与行内代码等宽已按 id 钉住）；
  圆形控件沿用 `deslop-ignore-next-line 19` 钉住
- **自定义锚点几何（动水印定位前必读）**：`core/layout.ts` 的 `layerAnchor`
  是锚点解析的唯一入口；`measureLayer` / `layerPivot` 多了一个 `layers` 参数，
  用于解析「绑定其他水印」的父级包围盒。父级按自身旋转后的包围盒九宫格点
  定位，子级随父级移动 / 旋转；父级缺失或链接成环时退回自身九宫格。
  **有背景水印时水印坐标系是照片矩形**（`photoX/Y/W/H`），不是整幅画布：
  `paintComposed` / 导出 Worker 都在 translate 到照片矩形后 `drawLayers`；
  预览叠加层、工作室（`wmSpace`）与命中 / 拖动 / 吸附都换算到照片坐标，
  背景外扩不应改变水印锚点。预览必须传 `resolvedLayers()` 的令牌解析副本，
  否则父级文字尺寸与绘制不一致；自由坐标存 `anchorX/Y` 百分比，像素偏移
  仍是长边 1000px 基准的设计像素（见「水印数值基准」）。**拖动钳制基准是整幅合成画布**（`-region.x .. resultMap.w -
  region.x`），有背景时水印允许拖到照片之外；**选中框手柄**统一由
  `layerHandles(box, rotateDist)` 生成，预览用 DOM 手柄、工作室画在样张上，
  缩放按到框中心距离比、旋转按角度差，松手取整
- **切换查看照片不自动选中水印**：`setEditContext()` 只切换编辑上下文并把
  `selectedId` 置空；自动选中第一个图层只发生在显式操作（启用独立水印、
  应用模板、切项目等）
- **水印多选模型**：`stores/watermark.ts` 的内部状态是 **`selectedIds: string[]`**
  （有序，末位为「主」选中项）。`selectedId` 是它的**可写 computed**——读取得
  主项、写入即单选，组件里原有的 `wm.selectedId = x` 因此无需改动；查询用
  `wm.selection`（Set，读时剔除已消失的 id）。新增选择相关逻辑请走
  `selectOnly / toggleSelect / selectMany / clearSelection`；批量动作
  `updateMany / removeMany / duplicateMany / moveManyToEdge` 都作用于传入的
  id 列表。**整组拖动的成员起点用 `groupStarts()` 收集**，且必须跳过
  `anchorMode === 'layer'` 且父级也在组内的子图层（否则父子各动一次＝位移翻倍）。
  **图层顺序只留拖拽手柄**：行内不再有上移 / 下移箭头按钮（`wm.move` 仍保留给
  程序调用），排序统一走 `wm.moveTo(from, to)`；图层行右侧只剩重命名 / 复制 /
  显隐 / 删除四个图标
- **画布手势（预览与工作室同构）**：左键在空白处 = **框选**（4px 阈值，越过阈值
  才成框；未成框松手视为空白点击 → 清空选中），左键命中**已在选中集合里的层**
  = 整组拖动、命中未选中的层 = 单选并拖动；**平移 = 中键 / 空格 + 左键 /
  触控板**（`spaceHeld`，输入框内按空格不触发，按下时 preventDefault 阻止滚动）。
  框选命中用**旋转后包围盒**做粗判；边框 / 背景层没有独立位置，不参与框选与
  整组拖动。水印的右键指令组在 `App.vue` 的 `watermarkCtxItems()`，
  「水平 / 垂直居中」走 `PreviewCanvas` 暴露的 `centerSelected(axis)`
- **裁剪模式不渲染任何水印**：`drawOverlay` 在 `adjust.cropMode` 下直接
  `drawCropChrome` 后返回，不调用 `drawLayers`；边框 / 背景层则在 `renderBase`
  的 `baseLayers` 与 `drawBase` 的 `bgList` 里被排除（裁剪编辑渲染「变换后全图」，
  两者都不加）。不要再把水印画进裁剪框坐标系——取景时水印只会遮挡画面
- **水印模板 zip 文件**：`core/watermarkFile.ts`——单个普通 `.zip`，内含
  `albumark-watermark.json`（描述文件，导入识别的唯一依据：format / version /
  name / createdAt / author / description / thumbnail / data / assets）、
  `watermark.json`（水印数据 layers）、`assets/` 原始图片 / SVG，以及可选的
  `thumbnail.jpg`（自选封面，有才带）。打包 / 解析必须经 `sanitize` 类校验（路径不以
  assets/ 开头、含 ..、解压总量上限）；导入只认描述文件，**不再读取 `.amwm`
  或裸 manifest.json**。`author` / `description` / `thumbnail` 是后加的**可选字段、
  不提版本号**：旧版 App 导入会忽略，新版导入旧模板按缺省处理；封面路径过
  `isSafeDataFile`、单文件超 4MB 或缺失时**静默忽略**（封面不能拖累整个导入）。
  导入走 `templates.importTemplate`，会重映射素材 id
  （全局素材表按 id 共用，同名不同内容会互相顶掉），卡片体积直接用打包字节数
- **模板库文件夹与多选**：存档是 `albumark.templates.v3 =
  { templates, folders, builtinFolder }`（v2 数组自动迁移；**v3 写成功后才删
  v2**，避免写失败丢档）。内置模板**只读**，归类时只在 `builtinFolder`
  里记 `模板 id → 文件夹 id`；判断是否内置用 **id 前缀 `builtin-`**
  （`folderOf` 不重建整份内置清单）。删文件夹只清归属，模板回根目录。
  `TemplateManager.vue` 的多选 / 框选复用 `core/rubberband.ts`
  （卡片带 `data-tpl-id`，**宿主是 `.tmanage` 根节点**——工具条旁的留白也能起框）；
  批量删除只处理非内置模板，全为内置时删除按钮禁用。
  **模板元信息（署名 / 说明 / 封面）走 `templates.setInfo(id, {...})`**：
  名称与元信息一次写回、空串不落盘（`undefined`），封面传 `null` 即恢复自动生成；
  写前过 `overLimit`，超限返回 false 由调用方提示。编辑表单只有一份——
  **`TemplateInfoDialog.vue`**，模板库卡片菜单与工作室编辑页头都复用它，
  不要再各写一份。卡片有 `thumbnail` 时用 `<img>` 取代 `<canvas>`，
  `renderAll` 只画没有封面的卡片。
  **水印面板的「应用模板」弹窗**（`LayerEditor.vue`）顶部按
  `templates.folders` 渲染筛选条（全部 / 未分类 / 各文件夹 + 数量），
  只为可见模板建 canvas；切筛选后 watch 重新渲染，渲染仍走
  `renderTemplateThumb` 的串行约束
- **界面国际化**：文案以中文原文为键，缺翻译自动回落，绝不出现裸键名。
  组件里 `import { useI18n } from '@/i18n'; const { t } = useI18n()`，模板
  `{{ t('中文') }}`；store/core 用 `import { t } from '@/i18n'`。带变量写成
  `t('…{0}…', x)` 并把同样的键补进 **8 套** `messages/{zh-TW,en,fr,de,es,ja,ko}/<域>.ts`
  （目录结构、键序与 `en` 完全一致；键本身不翻译，只翻译值）。新增文案
  必须先接线再补全部语种；语言偏好存 `settings.locale`，读档用
  `src/i18n/types.ts` 的 **`isLocale()`** 校验（新增语言只改注册表，不要再手写
  白名单数组），实际值是 `src/i18n/locale.ts` 的共享 `currentLocale` ref
  （settings 写入、i18n/core 只读，避免 settings → platform → i18n → settings
  的循环依赖），`applyLocale` 同步 `<html lang>`。`detectLocale` 按系统语言
  首匹配，`zh-TW/HK/MO` 进繁體中文、其余 `zh` 进简体。主题 / 启动款式 /
  画质 / 更新通道等常量里的 label 保持中文，渲染处再 `t(label)`
- **两级页过渡的实现要点**（`WorkspacePage.vue` 的 `wsp-push`/`wsp-pop`）：
  离场页 absolute 化依赖 `.card.grow.subpage.wsp-*-leave-active` 的
  高优先级选择器——卡片自身的 `relative` 优先级更高，勿删（框选覆盖层已改挂
  页面根节点，`relative` 是为这条提权选择器保留的）；
  容器高度过渡钩子挂在 `enter`（Vue Transition 先卸后插，`before-leave`
  时新页还不在 DOM）；位移幅度不得超过 `.ws-page` 的 24px padding
  （transform 溢出会计入滚动区域）；**切换工作目录必须先 `await ws.useDir`
  （项目扫描完成）再 `gotoSubPage('projects')`**——否则新页用上一目录的
  项目数撑高度，扫描结果随后突变，正好砸在高度过渡收尾上（项目数不同时
  那一下卡顿的根因）；扫描期间忽略重复点击并只在被点行显示转圈
- **更新链路实现要点**：更新弹窗与版本列表的说明统一用 `ui/ReleaseNotes`
  （小节 / 条目 / 加粗 / 行内代码，先转义再渲染）；更新状态机在 `stores/updater.ts` 全局常驻（设置页
  是 v-if 覆盖页，局部状态会让下载与读秒安装随切页丢失）；更新弹窗
  `UpdateDialog.vue` 与版本列表 `VersionListDialog.vue` 都挂在 App.vue 全局层；
  检查到新版本自动弹出更新弹窗，动作（下载/暂停/继续/取消/安装）收敛在弹窗内，
  设置页只留检查入口、状态摘要、「版本列表…」与「查看更新…」重开入口；
  列表选中目标版本后由 `selectRelease` 关列表、开更新弹窗（先中止旧下载并
  丢弃断点），降级只改变标题 / 文案与警告，不复用另一套执行路径
- **性能红线**：全屏页（设置页等）卡片禁止大面积 `backdrop-filter`——
  卡片底下只有纯色背景，毛玻璃没有内容可透却要全量采样合成，叠加入场
  动画每帧重采样，WebView2 上就是切页瞬间的掉帧来源（设置页卡片已改
  `--surface-solid` 实色）；小面积悬浮胶囊（如水印工作室顶栏）不受限；
  持久化写盘一律走 `core/storage.ts` 的防抖保存器，禁止在 watch /
  watchEffect 里直接同步 localStorage
- **平台判定**：`isCapacitor` 必须用 `Capacitor.isNativePlatform()`
  （`core/platform.ts`），不能只看 `window.Capacitor` 是否存在——`@capacitor/core`
  在浏览器里也会注册该全局（platform = web），误判会让更新链路认领 APK、
  导出 / 设置出现安卓专属入口
- **安全基线**：更新资产下载域白名单见 `core/updater.ts` 的
  TRUSTED_ASSET_HOSTS（github.com / objects.githubusercontent.com），
  新增检查源时同步维护；zip 解包必须过 sanitizeEntry（zip-slip 防御）；
  CSP 当前为 null——发版前建议收紧（需真机回归验证）
- **设置页是分栏结构**：左侧 nav 页面列表 + 右侧各组 v-show 内容
  （SettingsPage.vue 的 navSections / activeSection）；分组顺序为
  **语言 → 外观 → 预览 → 水印 → 数据（仅桌面）→ 关于**。新增设置分组时
  同步更新 navSections 与模板 v-show；选中语言用 --accent-soft + accent
  文字（与 AppTabs 一致），窄屏 ≤640px 折叠为顶部横滑页签。
  **分组切换转场**：各 section 挂 `:class="['group', groupCls]"`，切换后带
  `sec-in`（沿导航方向 translateY 8px + 淡入，280ms --ease-soft），靠
  v-show 重新显示由浏览器重放，不依赖 JS 过渡钩子；首次打开设置页不启用
  （避免与 view-page 入场叠加）。主题色卡的选中态靠 `.theme.on`——模板里
  必须绑 `:class="{ on: settings.theme === th.id }"`
- **重新运行引导**：SettingsPage 只弹确认对话框并 `emit('oobe')`，执行在
  App.vue 的 `runOobe`——`closeProjectGracefully()`（提交裁剪草稿并关闭
  项目）→ `ws.gotoSubPage('dirs')` → `oobeDone = false` → 回主界面。
  引导页挂在工作区页面上，项目还开着时会被项目页盖住，所以必须先关项目
- **设置项说明用 ui/SettingInfo**：ⓘ 图标放主标题右侧，**默认不透明度 100**
  （不再靠悬停浮现），标题行用 inline-flex 与文字垂直居中；悬停图标弹说明
  气泡，触屏常显点击切换。只有「说明」类文案收进按钮——动态值（数据路径 /
  版本号 / 项目主页）与状态（测速 desc-ok/err）保留常显 desc
- **字体清单先铺后扫**：设置页 / 水印面板挂载时调用 `fonts.ensureFallback()`，
  下拉首次打开就有常用字体；系统字体扫描仍由聚焦时 `ensureFonts()` 触发。
  已选字体不在清单时，下拉补一个「当前字体：…」选项，避免值匹配不到显示空白
- **启动背景的早期主题**：`index.html` 顶部内联脚本按 `albumark.settings.v1`
  的 theme（auto 按系统）把 `--bg` 写到 `<html>` 上，防首帧白闪；但窗口创建
  与 WebView 绘制前的白底只能由原生层挡：桌面 `tauri.conf` / `tauri.macos.conf`
  的窗口以 `visible:false` + `backgroundColor` 创建，`main.ts` 在 mount 后调
  `revealMainWindow()`（先 `setBackgroundColor(--bg)` 再 `show()`）；主题切换
  `applyTheme` 同步 `syncWindowBackground`。安卓 `values-night` 启动主题使用
  纯黑 splash / windowBackground。改主题底色时同步 index.html 的 BG 映射表、
  tokens.css 与桌面窗口默认底色
- **平移安全区**：`settings.panMargin`（0–200 px）传给 `clampPanAxis`
  的 margin；max = max(0, 溢出) + margin（**任何缩放下都生效**：放大时是
  「溢出 + margin」，适应窗口 / 缩小时就是 margin 本身），数值越大照片能被
  推得越远，0 为最多贴边。工作区体积扫描在 `workspace.refreshStats` 里按需
  触发，设置关闭后不再碰磁盘
- **工作项目卡片布局**：`settings` 的 `projectCardStyle` / `projectCardFlow`
  （fixed / auto）/ `projectCardColumns` / `projectCardMinWidth` /
  `projectCardHeight` / `projectCardRadius` 由
  `ProjectCardLayoutPanel.vue` 统一渲染——**设置页「外观」与工作项目页头的
  布局浮层（`ui/AppPopover`）共用这一份面板**，改一处两处同步。auto 时列数
  为 `repeat(auto-fill, minmax(min(100%, Npx), 1fr))`，且项目页容器放宽到
  1240px（`.projects-wrap.wide`）——容器原封顶 860px，不放宽则窗口变大列数
  不变。卡片是 `minHeight` 不是固定高度（文字贴左下后内容多时整行一起变高）；
  **`.prj-wash` 是轴对齐的单层「自底向上」渐变**（底边整条实色、约 150px 处渐隐），
  照片保持原亮度——不要再叠横向或对角渐变（横图会被压暗、对角等值线恒为 45°
  还会盖住底边）。**封面 `.prj-cover` 四边各溢出 1px** 并由卡片圆角裁切：
  合成层边界按设备像素取整后会与布局差出零点几像素，不溢出的话「返回目录页
  再进入」时底边露缝（`.prj-wash` 同理向底边溢出 1px）；封面稳定态不带 `scale`。
  首图是 `<img>` + `@load` 打 `loaded` 类后播 `cover-in` 淡入。
  **选中描边必须画在最上层**（`.prj-card::after` + `opacity`），不能再用
  `inset box-shadow`——封面与压暗层会把它整层盖住；模板库 `.tcard::after` 同构
- **工作区背景**：`settings` 的 `bgPreset`（theme / solid / gradient / canvas）+
  `bgSolidColor` / `bgGradientFrom` / `bgGradientTo` / `bgGradientAngle` /
  `bgCanvasEffect`（ripple / photos / mark）/ `bgCanvasOpacity` / `bgCanvasFps`。
  `WorkspaceBackground.vue` 只负责帧循环（按 `bgCanvasFps` 节流，空闲即停）、
  画布尺寸与生命周期；每帧画什么在 `core/bgFx/` 的三个独立模块里。
  页面结构是 `.ws-page`（固定、`overflow:hidden`）→ 背景层 +
  `.ws-scroll`（内容滚动层）——**背景不能挂在滚动容器里**，否则会随内容滚走。
  **动效模块三条约束**：① 能局部重绘的（波纹、标志）只清除「上一帧 ∪ 这一帧」
  的包围盒（`bgFx/dirty.ts`），不整屏清屏；② 主题色只在尺寸 / 主题变化时解析
  一次（`bgFx/color.ts` 的 withAlpha 按颜色字符串缓存，禁止每帧 new canvas）；
  ③ 切换动效款式时必须**整屏清一次**（`sync()` 里 `clearAll()`）——局部重绘
  的动效不会自己清掉上一款的像素。页面隐藏 / 离开工作区 / reduced-motion 停帧；
  **动效背景下 `.card` 换 `--surface-solid` 并去掉 backdrop-filter**。
- **照片墙的数据来源**：不再用 `workspace.projectThumbs`（那是卡片首图）。
  `workspace.refreshWall()` 从 `projects[].photoRefs`（扫描时带出的全部照片引用）
  抽样：每个项目各一张，不足 `WALL_MIN = 8` 时从各项目其余照片轮流补，
  上限 `WALL_MAX = 24`；按「项目 id + 照片数」签名缓存，一次运行内不重抽。
  结果写 `workspace.wallPhotos`（对象 URL），`WorkspaceBackground` 监听它并
  `photosFx.setPhotos()`；条带重建是「标记过期 → 下一帧后台重建」。**抽片必须
  整批发布**：缩略图全部生成完才 `setWallPhotos(urls)` 一次，禁止逐张 `push` +
  发布——每发布一次都会重建条带并重新淡入，正是随机刷新时闪烁跳动的来源
  （历史 beta16 的「逐张到位增量重建」已废弃）。**纯净卡片样式下也要走
  refreshWall**（`refreshStats` 里 `wantThumb` 只管首图缩略图）。
  **替换条带必须交叉淡入**：`photos.ts` 的 `fade` / `fading` 状态机——新条带
  就绪时把旧条带留在 `fading` 里，按 `dt` 推进 0.6 秒（`smooth` 缓动），
  旧条带画 `1 − t`、新条带画 `t`，走完才丢弃旧的；没有旧条带（首次从空到有）
  同样从 0 淡入。`setPhotos` 按 URL 串内容比对，同一批照片重复发布不重建；
  条带偏移按行沿用旧值，换批时不跳位
- **照片列表栏**：`settings.libraryBar`（bottom / side）二选一，
  `libraryThumbSize`（44–140，两形态共用）、`libraryColumns`（1–6，仅 side），
  外加 `libraryNativeRatio`（按原画幅显示）/ `libraryRatioLabel`（标注画幅比）/
  `libraryBadgeSize`（角标边长 12–22）。**布局面板只有一份**
  （`LibraryLayoutPanel.vue`，仿 `ProjectCardLayoutPanel`），设置页「预览」与
  列表栏自带的 `AppPopover` 共用——栏内入口底部形态在底栏、侧边形态在标题栏
  （标题栏的按钮外层 `@pointerdown.stop`，否则一点开浮层就开始跟拖动手势）。
  **移动端竖屏一律底部、横屏才允许侧边**（`core/viewport.ts` 的
  `sideLibraryUsable`；竖屏选侧边由 `LibraryLayoutPanel` 提示并回到底部）。
  **DOM 结构**：`LibraryStrip`
  是 `.view-main` 的列子元素（`.workspace` 的兄弟），侧边形态靠 `position:
  absolute` + 内联 `width` / `transform`（来自 App 的 `libraryStyle`）浮在工作区
  一侧——不要再用 Teleport：目标元素在 v-show 下虽是 display:none，但 Teleport
  在挂载期解析不到会原地渲染，`height:100%` 会把 `.workspace` 挤成 0 高。
  **卡片外框与收起动画在内层 `.card`**，根节点只承担定位与拖动位移（两者都用
  transform，必须分层，否则拖动与收起互相覆盖）。
  **缩略图角标全部由 `--badge`（CSS 变量）驱动**：图标组件的 `size` 只接受数字
  （写 `size="1em"` 会 ts 报错），实际尺寸用 `.pick svg` 等选择器覆盖成 `1em`，
  跟随各角标自己的字号；`.flag` 的横排位置按 `calc(3px + i * (var(--badge) + 2px))`。
  原画幅只改 `object-fit: contain`，格子尺寸不变（底部横条高度不能随照片比例变）；
  比例标注用 `core/aspect.ts` 的 `aspectLabel(croppedSize(...))`（含裁剪与旋转）。
  侧边栏 `container-type: inline-size` + `@container (max-width: 150px)` 隐藏标题文字
- **一块面板拖到另一侧就互换**：`core/dockdrag.ts` 的 `useDockDrag` 是唯一
  实现（操作面板与侧边照片栏各一份）。`App.vue` 的 `onSettle` 维护不变量：
  **两块面板永不同侧**，谁被拖到对方那一侧，对方 `relocate(other(side))` 平滑
  让开。预览的可用区域由 `insetLeft` / `insetRight` 分别给出（合计最多让到
  只剩 160px，按比例各让一步）；左下角药丸与渲染提示用 `cornerStyle` 让开
  左侧面板。拖动规则：按住点偏移 1:1 跟手、松手用最近 90ms 速度做动量投影
  选边、弹簧带释放速度衔接、可被下一次按下随时接管。
- **底部形态的层级与展开按钮（`.app.panels-bottom`）**：层级固定为
  **照片 < 操作面板 < 照片列表底栏**——`.workspace` 挂 `z-index: 0` 自成一层，
  面板的 `z-index: 20` 只在这一层里排；`LibraryStrip` 的 `.strip.bottom` 是
  `position: relative; z-index: 1`（两处缺一不可，否则面板从底栏上面盖过去）。
  折叠动画因此是「沉到底栏后面」，透过磨砂底栏能看到它滑走。面板收起后的把手是
  **圆形浮钮** `.panel-tab.fab`（44px，底栏上方 12px、靠右），箭头朝上，面板
  头部的收起箭头在底部形态下朝下——与面板实际去向一致；浮钮延后 160ms 进场，
  不与面板滑出的动画叠在一起。`border-radius: 50%` 用
  `deslop-ignore-next-line 19` 钉住，减弱动效下取消进场动画与过渡
- **默认缩放 / 最小缩放 / 平移安全区（三者各管各的）**：
  `resetView()` 只读 `settings.defaultZoom`——它**不受最小缩放钳制**（否则默认
  50% 会被最小 100% 顶回适应窗口），之后任何缩放操作才受 `minZoom` 限制；
  `minZoom` 只由 `settings.minZoom` 计算（30%–100%）。双击复位目标是
  **1（适应窗口）**，不是 `minZoom`（最小缩放低于 100% 时会把「放大」做反）。
  `clampPanAxis` 的 margin = `settings.panMargin`，**max = max(0, overflow) +
  margin**：任何缩放下都能推 margin 这么远；margin 为 0 且未超出视口时才锁定。
- **框选（rubber band）**：唯一实现在 `core/rubberband.ts` 的 `useRubberBand`
  ——工作区两页与模板库共用。**宿主是整页 / 整片模板库**（`WorkspacePage` 传
  `host: () => pageEl`，模板库传 `rootEl`），选框与 `@pointerdown` 都挂在根节点上
  ——挂在卡片容器里时，卡片外的留白起不了框。位移超过 4px 才成框，未成框则 click
  原样放行（保证原地按下仍是点选），成框后在 capture 阶段吞掉随后的 click。
  按钮 / 输入框由 `INTERACTIVE` 排除；对话框与下拉都 Teleport 到 body，不会冒泡到宿主。
  触屏不框选（拖动是滚动）。手势中途滚动、切页、退出多选都会作废
- **工作室测试画幅**：`WatermarkStudio` 的 `testW/H` 决定样张与 `wmSpace`
  （照片区域）；源样张按横 / 竖选择后用 cover 裁切，缓存按尺寸保留最近 5 份
- **默认缩放**：`settings.defaultZoom` 为百分比，100 = 适应窗口（与缩放
  档位同一语义）；只在「首次进入项目」时应用——`PreviewCanvas` 的
  `resetView`，由 `lastActiveId` 守卫且 watch 带 `immediate`（组件挂载时
  已有当前照片同样生效），浏览切图保持当前缩放。**默认缩放不受最小缩放钳制**
  （50% 就是 50%，不会被 100% 的最小缩放顶回）；`minZoom` 只由
  `settings.minZoom` 计算，双击复位目标是 1（适应窗口），不是 minZoom。
  药丸加减按 `ZOOM_STEPS`（0.3 / 0.5 / 0.75 / 1 / 1.25 / 1.5 / 2 / 2.5 /
  3 / 4 / 6 / 8 / 12）取相邻档，以视图中心为锚。**药丸的箭头不占布局位**：
  `.zoom-caret` 绝对定位在徽章右侧，徽章 `min-width` 补回 `--caret-w`（箭头自身 +
  间距）使药丸总宽恒定；数值默认居中（`justify-content: center`），悬停 / 展开时
  `translateX(calc(var(--caret-w) / -2))` 左移半个箭头宽让位
- **设置持久化**：`persist` 在防抖定时器里执行，读不到响应式依赖——
  `stores/settings.ts` 把待落盘字段收进 `persisted` computed，`watchEffect`
  同步读它一次来建立依赖。**新增设置字段必须同时加进 `persisted`**，
  否则它改了不会落盘（曾因此丢失除语言 / 主题 / 字体 / 字号外的全部设置）。
  beta15 的 `bgCanvasFps` / `libraryBar` / `libraryThumbSize` / `libraryColumns`
  与 beta16 的 `libraryNativeRatio` / `libraryRatioLabel` / `libraryBadgeSize` 已加入
- **模板缩略图的并发约束**：`core/sample.ts` 的 `renderTemplateThumb` 必须
  **先把异步资源（样张位图、素材位图）全部备齐**，再量画布、`setTransform`
  → `translate` → `scale` → 绘制（中间不能再有 await）。否则同一画布上的
  并发调用会在彼此已设的变换上再叠一层——表现为「进文件夹后第一张模板
  缩略图被画小一圈」。调用侧同理：`TemplateManager` 的 `renderAll` 只由
  一个 watch 驱动，进入 / 退出文件夹、新建 / 删除文件夹都只改状态，不要再
  显式调一遍（两条调用链并发正是旧 bug 的触发条件）
- **数据存储分析**：`core/storageReport.ts` 只递归含 `albumark.json` 的项目
  文件夹，工作目录里的其他子目录一律跳过（防止把用户自己的资料算进占用）；
  软件数据根只统计顶层文件；`StorageReport.vue` 进入数据分组才扫描，
  可重新统计。并发 16 个目录、单文件 stat，超过 40000 文件标记 partial
- **水印占用空间**：`core/watermarkStorage.ts` 只读 localStorage，按
  UTF-16（键 + 值各 2 字节）估算——`albumark.watermark.v4:*` 分片、模板库键、
  旧版遗留键；素材字节从 data URL 长度折算。分片只按项目 id 存键，项目名
  由 `collectProjectNames` 回磁盘读各目录清单对回，对不上的显示「其他项目」。
  `WatermarkStorage.vue` 进入水印分组才统计，先出快速版再补全名称。
  键前缀统一在 `core/watermarkKeys.ts`，store 与统计共用，不要各写各的
- **移动端布局（`core/viewport.ts`）**：`isLandscape` / `isNarrow` 由
  matchMedia 驱动并兜底监听 resize / orientationchange；`bottomPanels`
  = 移动端竖屏或桌面窄窗，`sideLibraryUsable` = 非移动端或横屏，
  `mobileLandscape` = 移动端横屏。App.vue 只在根节点挂 `.panels-bottom`，
  **底部形态的样式全部写成 `.app.panels-bottom …`，不要再加
  `@media (max-width: 900px)`**——媒体查询与 JS 各判一套时，旋转后会出现面板
  形态与样式不一致。横屏短屏（`orientation: landscape and max-height: 520px`）
  只收上下留白，左右留白必须与 `PANEL_EDGE` / `LIBRARY_EDGE = 12` 保持一致，
  否则吸附错位
- **移动端横屏形态（`mobileLandscape`）**：三件事都挂在同一个判定上，改一处
  要同步看另外两处——① **状态栏沉浸式**：显隐在原生
  `MainActivity.applyImmersiveBars()`，`onCreate` / `onConfigurationChanged` /
  `onResume` 三处调用，横屏 `hide(statusBars())`、竖屏 `show`，并设
  `BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`——下滑唤出的是**临时浮层**，掠过即隐、
  不重新布局（页面尺寸不变）。**不要再改回前端调 `SystemBars.hide/show`**：
  旋转时 Activity 不重建、原生已按新方向布局，经 WebView 桥下发的显隐会晚一拍，
  页面先按「状态栏还在」的安全区排版；插件默认行为则是下滑后常驻展开并重新
  布局，正是「下滑一下页面就变矮」的来源。`core/systemBars.ts` 现在只负责
  **图标明暗**（`setStyle`，主题没变不过桥，回前台强制重发）。原生主题
  `AppTheme.NoActionBar`（values 与 values-night 两份）声明了
  `windowLayoutInDisplayCutoutMode = shortEdges`，否则状态栏收起后系统会把窗口
  整体让出一条黑边。② **顶栏贴边**：
  `AppTitleBar` 的 `.titlebar.mobile-landscape` 左内边距固定 12px（与悬浮面板
  同宽），不再叠加 `--safe-left`；右侧仍保留 `--safe-right`（可能是导航栏）。
  ③ **预览铺满**：`PreviewCanvas` 的 `.frame.edge-to-edge` 去掉左右安全区，
  左下角浮层同理——横屏时挖孔在屏幕左缘或右缘的**中段**，顶栏角落与照片两侧
  不必为它让位。竖屏一律按完整安全区处理
- **移动端图片装载**：`core/fs.ts` 的 `readImageBlob` 在安卓端优先用
  `Filesystem.getUri` + `Capacitor.convertFileSrc` 走本地 URL 流式 fetch，
  失败回落到 base64 桥；返回 `{ blob, head }`，格式按 head 魔数识别后再
  `blob.slice` 补 MIME（不复制数据）。`stores/workspace.ts` 的 `hydrateRef`
  负责**同一张照片的并发读取去重**（`inflight` Map），后台补齐队列与
  `ensureImageLoaded` 必须都走它。后台补齐队列在安卓并发为 2（桌面 3）——
  每张都要解码整图做缩略图，并发高了会和预览渲染抢 CPU。缩略图占位：
  `LibraryStrip.thumbLoading` 呼吸占位，只在「blob 还没读入」时显示
- **预览上屏状态机（`PreviewCanvas` 的 `paint`）**：`loading`（原文件读入中）→
  `rendering`（首帧合成中）→ `ready`；解码 / 渲染失败进 `failed`（画面留空、
  不再转圈），没有照片为 `idle`。换照片一律回到加载 / 渲染态，
  `renderBase` 成功画出第一帧后才置 `ready`。**加载动画有 140ms 宽限期**
  （`loaderVisible`）：合成够快时不出动画、画布直接替换，否则淡入动画并隐藏
  `.canvas-stack`，就绪后画布 260ms 淡入、动画同步淡出——不要改成每次都淡入，
  桌面切小图会每张闪一下。`<Transition name="fade">` 的过渡类**只在
  PreviewCanvas 的 scoped 样式里定义**，别的组件用同名 Transition 是硬切。
  **精修渲染统一走 `runFinal`**：同一时刻只保留一趟在途，在途期间的新请求
  等它结束后补一趟（切图未完成又缩放、旋转未完成又改参数，叠在一起会把同一张
  大图并发解码两次）；**安卓换图只走一趟精修**（`scheduleBase` 里屏上还没有
  这张照片的结果时直接 `runFinal(0)`），已有结果在屏上时仍走低清即时刷新。
  **安卓底图不带投影**（`drawBase` 的 `shadowBlur` 要逐帧模糊整张位图，是平移 /
  缩放掉帧的直接来源），桌面保留。已被取代的渲染结果（`seq !== baseSeq` 或照片
  已切走）一律作废并释放位图，不得再动画面或改 `paint`
- **更新日志渲染**：`ui/ReleaseNotes.vue` 把 Release 说明（CHANGELOG 版本段）
  解析成 `###` 小节 / `-` 条目 / `**加粗**` / 行内代码四种，先 `escapeHtml`
  再拼标记（**禁止直接 v-html 原始文本**）。小节是**大号粗体标题**
  （15px / 650，正文 13px），条目是 `<ol>` 语义的**编号列表**（视觉编号 1.
  2. 3. 由组件输出，每小节各自从 1 开始），编号列与内容列分栏、折行对齐到
  文字。更新弹窗与版本列表共用这一份，`compact` 只收紧字号行距。
  **上游 `core/updater.ts` 的 `sanitizeReleaseNotes` 必须保留结构**：它只去掉
  HTML / 图片 / 链接 / 分隔线 / Full Changelog 行，把标题归一成 `###`、列表
  标记归一成 `- `；不要改回「抹平标记」的纯文本化——那样前端拿到的是一整段
  没有小节的文字。CHANGELOG 的版本段继续用 `### 新增 / 改进 / 修复` 与
  `- **重点**：说明` 的写法，两端就能直接排版
- **渲染 Worker 的素材顺序（改 `render.worker.ts` 前必读）**：每个任务的
  `assetCache` 同步（清理 + 解码）必须发生在**任何绘制之前**。背景水印导出
  路径（`composeBg`）先画背景与图片水印、再合成照片，素材表若在绘制之后才
  更新，用的是上一个任务的素材——每批前几张（每个并行 Worker 各一张）会整层
  缺图。素材按任务做并集清理，同一 Worker 连续处理多张只解码一次
- **导出内存预算**：`core/adjust.ts` 的模糊 / 降噪中间缓冲一律用
  `Uint8ClampedArray`（8 位，量化误差 < 1 级），不要改回 Float32——24MP 单张
  峰值会从 0.22GB 涨回 0.9GB。`runExport` 的路数由 `safeClients()` 按照片像素
  数反推（约 17 B/px，预算 1GB），不要再写死 4 路
- **悬停反馈**：`--dur-hover` 是 110ms（颜色 / 边框 / 底色），形状变化另给
  160–420ms；**悬停里不要改 width / height / filter 等触发布局或整层重采样的
  属性**——面板展开把手已从宽度过渡改成位移。项目封面放大 420ms、logo 200ms，
  再长就会明显拖在指针后面
- **commit 规范**：中文，`feat|fix: 描述（版本号）` 格式，正文分点；
  完成任务即 commit、**暂不推送**（推送由用户决定）
- **验收边界**：Tauri WebView 的 UI 用 computer-use 抓不到，真机效果
  （安卓侧滑返回、更新安装流程、release.yml 实发）由用户真机验收；
  GitHub Actions runner 标签会退役（macos-14 曾整体退役，现用 macos-15）。
  **浏览器验证的模块级测试**：IAB 的 `playwright.evaluate` 里没有动态
  `import`（`importModule is not defined`）——要直接测 `src/` 下的模块，
  用 evaluate 往页面注入 `<script type="module">`，脚本里原生
  `import('/src/core/xxx.ts')` 后把结果写 `window.__probe`，再轮询读取；
  dev server 会把 TS 模块编译好供浏览器加载

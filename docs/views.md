# 智能视图：一个查询，一棵可编辑的投影树

## 设计原则

**用少量基础组件和递归组合表达界面，不为每种资料重写一个浏览器。** 一个智能视图是一份可重放的查询，加上对其投影的呈现方式。它不是一批结果的快照，也不是一段接管页面的程序。「智能」指按声明和实际类型确定性地组合，不需要 AI 猜测字段或生成内容。

| 层次 | 它决定什么 | 它不决定什么 |
| --- | --- | --- |
| Model | 类型、继承、字段、关系和允许的操作 | 页面样式。插件不复制另一份业务模型 |
| Query | 查看哪些对象，如何筛选、分组、排序和分页 | 消息是否画成气泡、照片是否排成网格 |
| Select | 要取哪些字段、引用展开到哪一层、各自的页边界 | 如何排版。它属于查询，也是组件和数据之间的契约 |
| Layout | 多个结果如何排列 | 单项必须长什么样。列表可以逐条放卡片 |
| Renderer | 如何呈现一个值、对象或关联页，怎样组合子组件 | 查询范围、成员资格、顺序、导航和授权 |

1. **宿主管浏览，插件管呈现。** 宿主统一处理请求、下钻、选中、历史、详情与错误。插件提供可复用能力，组合后的组件仍能被别的组件使用。常用组合保存为标准查询，侧栏只列出 `/api/saved` 返回的条目。
2. **从数据出发或从组件出发，最终只有一份字段选择。** 用户可以先选列再排版，也可以选卡片让它把所需字段递归加入草稿。需求和已有选择合并，用户能看见、取消，按「应用」才查询。切换布局、翻页、重放或安装插件不应悄悄增选字段。未选字段时只有类型和 ID。
3. **递归组合不等于递归取数。** `Link` 可仅显示编号，也可显式展开成摘要或嵌入项。展开的树受模型与资源预算约束；循环依赖必须终止。`Auto` 根据已返回的实际类型和可用字段分发，不为每行补一次详情。多态展示不要求新的多态查询语法。
4. **忠实呈现查询语义。** 分组键和记录分别有自己的字段、排序和展示。下钻回放完整的组条件，不用组名或封面推导条件。保留有序列表的重复项和次序；不把集合顺序、预览下标或分页截断当作原始事实。字段未选、值为空、集合为空和还有下一页不是一回事。
5. **重放保存的定义，不重新推断需求。** URL 和书签保存已解析的选择、布局和按别名绑定的组件 ID，不保存结果、脚本、授权或临时资源。插件缺失、版本不匹配或字段不足时，降级到原字段或引用；查询失效则明确报错，不能丢弃筛选扩大范围。表格和结构化详情始终可用于核对。
6. **资源访问是单独的宿主能力。** 展示一个文件引用不等于获准读取文件。普通列表、分组、重放和滚动不应触发原件读取。只有明确启用缩略图的视图可请求衍生图，浏览器不为了缩略图获取原件。宿主负责授权与验证，查看器只消费交付的内容。关闭、切换对象或访问失效要停止读取、释放临时资源。预览失败不阻塞查询。
7. **开发者定义基础能力，用户决定组合，系统推导字段。** 组件按类型匹配输入，布局只负责排列。设计组合时，从每个叶节点的字段绑定反推 `select`，兼容的需求可共享，不为展示另建业务实体。例如一个文件画廊就是 `Grid(Preview(File.blob), Text(Content.title))`，切换成列表、缩略图或文件图标不必改筛选和排序。当前编辑器可选组件并继续编辑草稿；任意容器的自由编排与自定义组件保存仍属后续设计。

### 原生优先

做新功能或修改旧功能时，按 **HTML → CSS → JavaScript** 的顺序选择最小实现。评审时逐项问：

- **能否作为地址打开？** 分组下钻、整页翻页、对象和保存项应提供可重放的 `a[href]`。保留复制、长按、中键和带修饰键的点击。只拦截需要保留当前页面状态的普通点击。浏览器历史是唯一的返回路径；不另造父级查询或面包屑栈。提交、重试、编辑草稿和原地追加内容才是按钮。
- **只是折叠、选择或弹出吗？** 先用 `details/summary`、表单控件、`popover` 和 `dialog.showModal()`。区分非模态菜单与需隔离焦点的弹层。用 CSS 处理断点、系统主题、换行与截断。避免另存与 DOM 完全相同的状态。
- **浏览器能直接请求吗？** 有受保护的标准资源地址时，用 `img loading="lazy"`、`audio/video controls` 和指向附件响应的 `a[href]`。用 HTTP 的类型、长度和范围语义；不要仅为显示媒体将整份内容复制到脚本内存。缩略图必须是明确启用的衍生资源，失败不得自动改取原件。
- **哪些不是浏览器的职责？** 数据库执行查询，宿主逐请求授权、核实归属及内容完整性，应用负责业务校验。不能让查询数据指定任意请求地址。保留无损大整数、非完整日期、离线选件验证、受限文档渲染等必要例外；说明原因与移除条件，不用前端补筛或为浏览器差异创设第二套业务规则。
- **怎么验收？** 使用合成库在 WebKit 与 Chromium 检查链接新开、刷新重放、后退、触屏、键盘焦点与 Esc。检查资源的实际请求方法、权限失效、超限、取消和失败状态。不要只验证标签存在或只在一个内核里通过截图判断。

### 用一个组合检验设计

例如按会话浏览：查 `ChatMessage`，按 `group` 分组，以消息数排列会话；进入一个会话后按组内 `position` 排消息。集合展示身份摘要和计数，记录用 `List(MessageBubble)`。气泡内再组合 `IdentityLabel`、时间和 `List(Auto)`。若内容是「文字 A → 文件 B → 文字 A」，显示两次 A，中间是 B 的文件卡片。点 B 才预览；换成表格仍是相同的消息、相同的顺序。换掉气泡组件不应改变任何筛选条件。

判断一项新能力放在哪里：改变命中对象或排序的，放进标准查询；改变需要读取的字段的，放进可编辑的投影；只改变排列或显示的，放进布局或组件；需要读取额外资源的，交给独立授权的宿主。不要通过一个新页面把四件事重新绑在一起。

### 下钻只改变查询范围，不另建一层视图

一份视图保存一条平坦查询，只有 `presentation.group`（集合）和 `presentation.record`（记录）。**看当前的分组键，不从筛选条件或一行数据猜测哪些字段已确定。** 点击组时沿用 SB 的下钻操作：完整追加该组返回的筛选条件，移除离散维度，只保留连续维度。与消失维度绑定的组件、关联字段、空容器和无效的集合排序随之裁掉。原先选中的 `$count` 可以保留。时间范围仍由同一集合模板显示，无须 Range View、层级路由或递归 Query。

**查询没有父子层级。** 同一查询无论来自下钻、手动筛选、书签还是直接链接，都呈现相同的界面。浏览轨迹只交给浏览器的后退和前进；不能从当前筛选反推上一次分组。「完全展开」保留当前筛选、移除分组，不是返回操作。

只要服务端返回 `grouped:false`，就使用记录展示、记录 `select` 和记录排序；即使查询中还有连续分组键也一样。保存下钻后的状态不会覆盖原视图。当前维度的值为 `null` 时仍显示空值，数量为零也保留。用户主动取消仍在分组中的必需字段，沿用缺字段回退，不擅自补查。

## 插件入口

`createExplorer({renderers})` 接收可信的本地 ES 模块导出的描述符数组。没有插件也可以使用 `sb.stack`（纵排）、`sb.row`（横排）、`sb.auto`（按实际类型）、`sb.badge`（标签）和 `sb.code`（等宽文本）。组件不接管筛选、分组下钻、排序、分页、选中、导航或历史。原有 `createViews` 继续负责默认展示、字段文本和结构化详情。

## 注册一个可复用组件

以下采用车间样例模型。在自己的入口里静态导入，不从 URL、数据库或书签加载脚本。

```js
import { createExplorer } from './explorer.js';

const person = {
  id:'demo.name', title:'姓名', target:'Technician', auto:true,
  select:{ name:{ field:'Technician.name', valueRenderer:'sb.badge' } },
  render:({ field }) => field('name'),
};
const asset = {
  id:'demo.asset', title:'资产和负责人', target:'Asset',
  select:{ code:'Asset.serial', owner:{ field:'Asset.owner', renderer:'demo.name' } },
  render({ el, field }) {
    const row = el('span','view-row');
    row.append(field('code'),field('owner'));
    return row;
  },
};
createExplorer({ renderers:[person,asset] });
```

选择 `demo.asset` 后草稿包含 `code:'Asset.serial'` 和 `owner:{field:'Asset.owner',select:{name:'Technician.name'}}`。展开 `owner` 可改展示或字段。组件可以复用已选的相容别名；遇到占用且不相容的别名会提示，不覆盖原选择。显示用别名不作为查询路径。组件所需字段被取消时退回通用显示，不在背后补查。

## 声明式集合模板

组件可以声明 `tree` 代替手写 `select` 和 `render`。例如下面的模板使用上文注册的 `demo.name`，按负责人和接收时间分组时显示负责人、范围、数量。下钻后只剩时间和数量，原来只包裹负责人的 `stack` 一起消失：

```js
const summary = {
  id:'demo.summary', title:'负责人 · 时间 · 数量', group:true,
  tree:{ use:'row', children:[
    { use:'stack', children:[
      { field:'Asset.owner', as:'owner', renderer:'demo.name' },
    ] },
    { field:'Asset.received', as:'received' },
    { field:'$count', as:'count', valueRenderer:'sb.badge' },
  ] },
};
```

`row` 和 `stack` 容器可递归组合。叶节点用 `field` 指定分组字段，`as` 是组件内唯一的槽名（默认用字段路径）。`renderer` 展开关联，`valueRenderer` 格式化标量。编译只展开仍可用的维度，不把拼错的路径当作已消失字段。已有 JS 集合组件可用 `ctx.has('owner')` 判断槽是否存在，而不是用 `if (ctx.raw('owner'))` 判断值是否为真。`axis` 限制首次选择组件的范围，下钻时不会因为该轴消失而丢掉其他可用槽。模板随插件注册；书签只保存其 ID、实际字段选择和展示绑定，不执行书签中的代码。

## 编译与重放

- 组件 ID 匹配 `^[a-z][a-z0-9._-]{0,63}$`，一个浏览器实例内唯一。`target` 匹配声明类型和其子类，`'*'` 匹配任意记录；`group:true` 允许作为集合组件，`axis` 可要求一个已选分组键。标量组件用 `kind:['Text', ...]`，可用 `field` 限定字段路径。`auto:true` 用于 `sb.auto`，仅从实际类型和现有字段匹配，不请求子类数据。
- 记录/集合组件的 `select` 是别名到需求的映射。值为标准标量路径、`{field,valueRenderer}` 或 `{field,renderer,class?,limit?}` 的直接引用。引用递归展开目标组件；只用模型支持的路径、类型、深度和页大小，拒绝循环依赖。集合只可选分组键和 `$count`。同一列表的不同子类可各有显式的带 `class` 展开。
- `createPresentation(model,renderers).compile(id,{type,group?},existingSelect?)` 返回 `{select,node}`，`group` 为分组轴数组。用户选择组件时，编辑器将 `select` 放进记录或集合投影草稿，`node` 放进对应的 `presentation.record` 或 `.group`。宿主负责校验整个查询和重放链接。
- 保存时 `presentation` 与 `query`、`layout` 平级。每个节点仅保存 `renderer` ID、按投影别名绑定的 `fields` 子节点，以及关联页可选的 `layout:'grid'`。未设置时使用原顺序列表。记录和集合共享根布局；表格始终用原始列。仅在选组件时编译，重放时直接采用已保存的两份投影。修改类型会清除展示绑定；分组下钻移除失效的集合设置，保留记录展示。

## 呈现边界

`render({el,id,type,field,fields,raw,entity,preview})` 同步返回 DOM 元素。`el(tag,cssClass,text)` 安全写入文本，`field(slot)` 按绑定递归显示一个字段，`fields()` 按当前选择顺序返回元素，`raw(slot)` 读取已选值。明确选择的额外字段会追加在模板之后。`entity(id,label)` 走宿主导航。标量组件接收 `{el,id,value,text,entity,preview}`；`detail(item,{el,id,entity,preview})` 可在详情的原始字段与反链之前加一段阅读内容。`id` 属于当前对象，嵌套展开后不是根对象的 ID；扁平路径不提供目标对象 ID，不能猜测。不要执行资料中的 HTML、脚本或远程资源。分组行本身是链接，内部必须无交互。

混合引用列表可调用 `field('parts',['text','files'])`，其中 `parts` 为 `sb.auto` 展开的有序页，后两个别名是相同 Link 上按子类收窄的辅助投影。仅按 ID 查找已返回的内容，始终遍历 `parts`，不拼接、不去重、不跨页猜测；缺少匹配项时回到原引用。每个展开独立受 `limit`、`offset` 等限制，缩略页不等于完整实体。组件没有额外查询权，也不会替你执行每行一次的 `get`。插件属于受信任的前端代码，并非安全沙箱。

## 可选能力：文件预览

预览是一次短暂的用户操作，不是新查询，也不写入保存视图。`preview` 未配置时为 `undefined`，分组链接内也不提供。领域组件识别真正的资源字段，不能拿任意字符串冒充原件。在记录、标量、详情里可以复用同一段操作：

```js
if (preview) {
  const open = el('button', '', '预览');
  open.type = 'button';
  open.onclick = () => preview([{ key, extension: 'png', title: '封面' }]);
  card.append(open);
}
```

宿主静态引入 `preview.css`，按需要注册原生模块。下面的 `readVerified` 由应用提供，不是 Stuffbase API：

```js
import { createPreview } from './preview.js';
import { imageViewer, textViewer, audioViewer, videoViewer } from './media.js';

const preview = createPreview({
  read: readVerified,
  viewers: [imageViewer, textViewer, audioViewer, videoViewer],
});
createExplorer({ renderers, preview });
```

- `preview(entries, index = 0)` 只打开当前项，按数组顺序翻项；可另外传 `position` 展示原位置。`extension` 为小写不带点的格式标识，未注册格式不会发起读取。`key` 对查看器不透明，决不能当作 URL 拼接。
- `read(entry, {signal, maxBytes, chooseFile, fail, deny})` 由宿主核实访问范围、大小与完整性后返回 `Uint8Array`。`chooseFile(prompt)` 可让用户在对话框里选择一个本地文件，不上传。用 `fail('安全的错误说明')` 停止；其他异常显示通用错误，不展示私有路径或上游诊断。会话失效时调用 `deny()` 撤销整页访问。传输方也必须限制字节和时间、响应取消；浏览器最终检查不能代替源端限制。
- 查看器声明 `extensions`、可选的 `maxBytes` 和 `render({bytes, extension, title, signal, el, button, objectURL, tools, stage, report})`。只在本次的 `tools` 和 `stage` 中渲染，异步失败用 `report`。`objectURL(mime)` 只用于已验证可安全解码的格式。宿主在关闭、切项、离开页面与所属请求失效时发出取消信号并撤销临时 URL，插件也必须停止播放器、计时器和后台任务。
- 默认总上限 32 MiB，UTF-8 纯文本 1 MiB。图片、音视频先检查文件头，实际播放取决于浏览器编解码能力。不把 HTML、SVG 或其他活动文档当页面打开。
- PDF 是可选的独立 `pdfViewer`，不在默认入口加载。若启用，需在 `pdf.js` 旁提供已核验的 `pdfjs-dist@6.5.438` 的 `legacy/build/pdf.mjs`、`pdf.worker.mjs` 和许可证。只按页绘制画布，不执行 PDF 脚本，不展示交互表单。保留同源模块和 Worker 权限即可，不需要第三方 CDN。没有附加字体、CMap 和专用解码资源时，部分 PDF 可能显示不全。

### 同源原生资源（可选）

有独立认证网关时，可在 `createPreview` 传入可信宿主提供的 `nativeMedia`，并从 `media.js` 用 `nativeThumbnails(nativeMedia)` 创建 `thumbnail`。提供者的 `url(entry, action)` 返回受控的同源地址，`action` 为 `thumbnail`、`view` 或 `download`；没有对应资源时返回空值。**不得将原始查询值直接用作地址。** 仅声明 `native:true` 的图片、音视频查看器在默认大小预算下使用 `src`；其余查看器仍使用 `read`。未注册查看器时也只在用户点附件链接时才下载。

服务器逐请求验证权限、归属、大小、摘要和可内联的格式，返回正确的 MIME、私有缓存策略及附件响应头。`img` 等元素不暴露 HTTP 状态；错误时可用 `checkAccess({signal,deny})` 复核访问，不把普通解码失败当作登出，也不切换为另一路径重复读取。原生懒加载可能提前请求视口附近的小图；不保证精确可见性或并发数。只允许严格可见时取图的宿主应保留下面的字节提供者。

### 内嵌缩略图与完整查看器

`Icon` 只读元数据，`Thumbnail` 消费提供者返回的小图，`Viewer` 在点击后才打开完整内容。三个操作相互独立。**衍生缓存归应用宿主（如 YapSB），不归 SB 数据库或浏览器。** 宿主可在首次请求时读取并验证原件生成小图；这可能产生远端流量，必须另行选择启用。失败时不能改为下载原件来制图。

```js
import { createThumbnails } from './thumbnail.js'; // 同时提供 thumbnail.css
const thumbnail = createThumbnails({ read: readThumbnail, concurrency: 2 });
createExplorer({ renderers, thumbnail, preview });
```

组件用 `ctx.thumbnail({ id, key, extension, title, kind })` 得到一个可点击元素；`kind` 为 `image`、`video`、`audio` 或 `pdf`。第二参数可传可选的点击回调（例如按完整成员顺序打开集合）。原件键及其所属实体由领域适配器提供，不能把任意文本当作资源。分组不提供该能力。`ctx.format(slot)` 可供组合组件查询字段绑定的展示 ID。

组件首次进入视口才调用 `read(entry,{signal,deny})`，要求返回 `image/jpeg` 的 `Blob`。相同页面、实体和键同时可见时共享一次请求。最后一个副本离屏、页面隐藏或所属查询结束时，取消请求并释放本页临时 URL。重新进入由宿主重新核验；不使用浏览器持久缓存。不支持可见性观察、格式不支持或请求失败时保留手动入口。音视频不自动播放。

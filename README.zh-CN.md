# stuffbase-web

原生 ES 模块的只读数据浏览器，无运行时框架依赖。可以复制整个 `public/` 目录作为独立站点，或只引用库模块和样式。通用入口只需一行 `createExplorer()`；页面骨架、类型和条件选择、候选、分组、排序、范围导航、分页、默认列表、卡片与详情都由库提供。一个文档挂载一次，库使用该文档的 URL 片段和浏览器历史。宿主负责访问控制。

## 查询就是当前视图

手机上先看到列表。左上角打开整页查询，把搜索、已保存的查询、类型、筛选与分组放在一起；右上角「⋯」调整字段、排序与布局。整行和卡片都能打开详情；已选择的关联链接仍可单独访问。要按值快捷筛选请用表格。宽屏复用相同控件，左侧查询面板可以收起。

**未选字段时只显示类型和 ID。** 支持投影的服务会收到 `select: {}`。切换布局、筛选、排序都不自动选列；分组样本和反向引用预览也不从具体子类猜字段。字段按当前查询类型的模型校验。例如 `Asset` 可选 `Asset.serial`，要选 `Tool.enabled` 必须进入 `Tool` 范围。点击某条记录才单独获取其完整详情。旧服务不能裁剪响应，默认视图仍只显示类型和 ID。这是显示规则，不是访问控制。

![手机列表、查询和详情](docs/mobile.png)

左侧从「筛选 → 类型」选择类型，不再重复列出所有类型作为导航；分组下钻会改变查询，使用浏览器前进、后退即可重放。右侧「字段」支持勾选普通值、数量、引用 ID，或「展开」正反引用继续选字段、限制来源子类与每项预览条数。「路径」可把单值引用中的字段直接作为一列。表格支持点击列头排序和点击值筛选。切换类型按声明路径保留兼容项，全部失效时仅显示编号和类型，不自动请求完整数据。

点击标题旁的 ☆，命名保存整条查询；左侧点击名称重新执行，点 ⋯ 可重命名或移除。保存内容包括类型、搜索、筛选、分组、递归字段和顺序、排序、页码、布局，不保存结果对象。更改条件后不会覆盖已保存项。保存需要宿主显式启用 `savedQueries` 和 `/api/saved`，默认只读挂载不显示星标。

无论是否保存，都可以复制 `#?type=...` 地址直接重放，详情还包含对象编号、关联路径和已展开的反向预览。链接不会授予访问权限，但浏览器历史和复制的 URL 可能包含敏感条件。部署时请同步整个 `public/`，包括新增的 `select`、`table` 和 `saved` 模块和样式。

![递归选择](docs/select.png)

## API 边界

在详情的「反向引用」中展开一个字段，按需查看引用方。可限定来源类和子类、选择摘要字段、调整排序和翻页；点击「查看全部」进入普通筛选列表。以车间示例为例，打开 `Technician #5`，展开 `Asset · owner`，先看到三件资产，把来源类型换成 `Tool` 就只剩两件工具。列表筛选和分组也可以点「反向引用」，再「展开」继续选择字段。字段本身与关联对象数量分开，排序可选数量。

兼容没有 `reverse` 元数据的旧模型，届时不显示反向入口。部署须包含 `fields.js`、`relations.js`，如有静态文件白名单需同时更新。

- `GET /api/model`：`definitions` 是所有值、抽象类和实体的声明图。每个字段的 `shape` 包含 `kind`，容器用 `inner`，引用、父类和内联对象用 `target`，命名值还有 `base`。`classes[].fields` 则是可查字段及 `ops`、`scopes`、`choices`、排序和分组能力。两者不要混用。
- `POST /api/query`：提交 `class`、`filters`、`groups`、`sort`、`offset`、`limit` 等。`choices` 模式取候选。`cards:true` 时，默认视图把 `cards[id]`、`groups[].samples[]` 当作 `{id,type,data}`。可用自定义视图消费更小的应用投影。点击分组必须回放完整 `filters`；样本只作封面。
- `POST /api/get`：十进制 ID 字符串数组，保序返回 `{id,type,data}` 数组。链接只在点击时打开，不沿环自动取数。列表可以是数组或稀疏 `positioned` 表示，集合按需展开。旧模型缺少 `definitions` 时，宿主必须提供相应的专用展示方式。

## 在应用中注册覆盖

使用自己的 HTML 入口，按 [index.html](public/index.html) 的顺序加载全部样式表，改为加载自己的模块而非 `start.js`。下面是额外的显示策略，不是另一份字段定义：

```js
import { createExplorer } from './public/explorer.js';
import { createViews } from './public/render.js';

const views = createViews({
  values: { Serial: { format: value => `编号 ${value}` } },
  fields: { 'Location.room': { format: value => `工位 ${value}` } },
  types: {
    Asset: {
      face(item, { el }) {
        return el('span', 'cover-copy', item.data.asset.serial);
      },
    },
  },
});
createExplorer({ brand: '器材管理', views, names: { Asset: '资产' } });
```

`types` 可以只覆盖 `face`、`list`、`card`、`detail`、`object` 其中一项。按具体类型、父类型、宿主 `defaults`、库默认实现依次回退。`fields` 按声明类型限定字段，内联对象复用该声明；命名标量在 `values` 注册一次。`format` 返回纯文本，`render(value,ctx,info)` 返回 DOM 元素。同一个 `face` 也用于分组拼图，不要在其中放交互控件。自定义渲染器须把数据作为文本，不把数据作为 HTML 执行。

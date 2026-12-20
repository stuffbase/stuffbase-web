# stuffbase-web

原生 ES 模块的只读数据浏览器，无运行时框架依赖。可以复制整个 `public/` 目录作为独立站点，或只引用库模块和样式。通用入口只需一行 `createExplorer()`；页面骨架、类型和条件选择、候选、分组、排序、范围导航、分页、默认列表、卡片与详情都由库提供。一个文档挂载一次，库使用该文档的 URL 片段和浏览器历史。宿主负责访问控制。

## API 边界

- `GET /api/model`：`definitions` 是所有值、抽象类和实体的声明图。每个字段的 `shape` 包含 `kind`，容器用 `inner`，引用、父类和内联对象用 `target`，命名值还有 `base`。`classes[].fields` 则是可查字段及 `ops`、`scopes`、`choices`、排序和分组能力。两者不要混用。
- `POST /api/query`：提交 `class`、`filters`、`groups`、`sort`、`offset`、`limit` 等。`choices` 模式取候选。`cards:true` 时，默认视图把 `cards[id]`、`groups[].samples[]` 当作 `{id,type,data}`。可用自定义视图消费更小的应用投影。点击分组必须回放完整 `filters`；样本只作封面。
- `POST /api/get`：十进制 ID 字符串数组，保序返回 `{id,type,data}` 数组。链接只在点击时打开，不沿环自动取数。列表可以是数组或稀疏 `positioned` 表示，集合按需展开。旧模型缺少 `definitions` 时，宿主必须提供相应的专用展示方式。

## 在应用中注册覆盖

使用自己的 HTML 入口，按 [index.html](public/index.html) 的顺序加载四个样式表，改为加载自己的模块而非 `start.js`。下面是额外的显示策略，不是另一份字段定义：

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

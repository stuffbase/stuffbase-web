# Stuffbase Web

**A browser for your stuff.** · [中文](README.zh-CN.md) · [Rust library](https://github.com/stuffbase/stuffbase)

Serve the [public directory](public/) alongside three read-only endpoints. The browser discovers the available types, fields, links and operations at runtime. You can filter, group, sort and open objects without writing a page for each type. Plain ES modules; no build step or runtime dependencies. The current interface is in Chinese.

## Native first

Use HTML for semantics and interaction, CSS for layout and preferences, and JavaScript for what the browser cannot express. Give destinations real links and actions real buttons. Leave history, focus, media loading and downloads to the browser when possible. The host still enforces access and integrity; the query engine still owns filtering, grouping and ordering. Document the constraint before adding a replacement for a platform feature. See the [review checklist](docs/views.md#原生优先).

## Run the workshop

```sh
git clone https://github.com/stuffbase/stuffbase-web.git
git clone https://github.com/stuffbase/stuffbase.git
cd stuffbase
cargo run --locked --features http --example workshop
```

Open the printed URL. The [example](https://github.com/stuffbase/stuffbase/tree/main/examples/workshop) uses synthetic in-memory data. Select **Tool**, expand a list, follow a link, or group tools by room. Stop the server with Ctrl+C.

![Grouping tools by room](docs/workshop.png)

## One query, several views

**Compose views, not separate browsers.** Query operations determine membership and ordering; layouts arrange results and renderers display them. The editable `select` tree is their shared contract. Recursive presentation is not permission to recursively fetch data. See the [view design principles](docs/views.md#设计原则).

With `groupProjection` enabled, **字段** and **排序** have two contexts: **集合** selects and orders group keys and counts; **记录** selects and orders the original records. Open a group to refine the filters, or use **完全展开** to remove all grouping within the current filters. Both configurations share the layout and are saved in the URL. See [collection queries](https://github.com/stuffbase/stuffbase/blob/main/docs/collections.md).

The explorer requests `select: {}` by default on projection-capable hosts. Lists, grids, tables and group samples show type and ID without inferring fields from concrete subtypes. Choose fields explicitly; changing layout never adds them. Opening a record fetches its full detail separately. Older hosts may send full records, but the default identity view ignores their fields. Selection is not access control.

On phones the list opens first. The left button opens a full-screen query pane with search, saved queries, filters and groups. The right **⋯** button holds display options. Tap anywhere on a row or card to open the full record; projected links still open their own targets. Use the table for cell-level filtering. On wider screens the same query pane becomes a collapsible sidebar.

Choose a type in **筛选 → 类型**. In **字段** (display fields), select scalars, link IDs or counts, or expand a link in either direction to pick related fields. **路径** follows a single link without returning the object. The table view offers clickable sort headers and value filters. Switching type removes incompatible paths; if no chosen fields survive, only identity remains. Use browser Back to undo a drill. A shared URL that no longer validates fails rather than silently dropping filters.

**Match any suffix.** On a `Text` or `Token` field whose model `ops` includes `suffixAny`, choose **后缀为任一** and enter e.g. `.abc,.xyz`. The filter uses `op: "suffixAny"` and a single `value` string (no `end`). Separate 1–16 distinct, nonempty literal suffixes with ASCII commas. Each suffix is case-sensitive, at most 128 UTF-8 bytes, with no control characters or leading/trailing whitespace. Wildcards have no special meaning. `Token` still defaults to `eq` with suggestions where available. On older models the operation is unavailable; URLs and saved queries requiring it cannot run.

![Saved query with a nested table](docs/saved.png)

When the server advertises `savedQueries`, the title star saves the query to the host's [separate query store](https://github.com/stuffbase/stuffbase/blob/main/docs/saved.md). The sidebar's **已保存的查询** list comes only from `/api/saved`. Select a name to run that query again. Changes are not autosaved. A filled star manages the existing query. Without this capability the list and star stay hidden. Search, filters, groups, ordered nested selection, sorting, page and layout are encoded in the URL fragment regardless of whether the query is saved. Never share a link containing sensitive values with an untrusted recipient.

## Follow incoming links

Open **Technician #5**, then **反向引用 → Asset · owner**. Pick **Tool** to exclude cabinets, choose what to preview and sort the related records. Expand only the relationships you need. **查看全部** takes you to a regular filtered list. Filters and groups use the same direction and source-type controls, and you can sort by reverse counts. Servers without reverse metadata keep the classic field list.

![Viewing only the tools owned by a technician](docs/relations.png)

The explorer uses the existing read routes and the [structured selection protocol](https://github.com/stuffbase/stuffbase/blob/main/docs/relations.md). Deploy the complete `public/` directory, including the `fields`, `relations`, `table`, `saved` and `select` modules and stylesheets referenced by the HTML. A server with an older explicit asset allowlist must be updated before installing this frontend.

## Use it with another application

Use **字段** to compose record and group renderers, nested grids and scalar formats. Choosing a renderer adds its requirements to the editable projection draft, not the wire query until Apply. A view replays the saved selection without recompiling; the table remains the raw-column view. Serve `presentation.js` with the other modules. See [smart views and the renderer API (Chinese)](docs/views.md). The optional `savedPresentation` capability enables persistence alongside a saved query; older hosts still support URL replay.

Host `public/` at your application root. The default [entry point](public/start.js) needs no field names. The browser calls `GET /api/model`, `POST /api/query`, and `POST /api/get` on the same origin. Your server handles authentication and authorization. Query settings and selected IDs can appear in browser history.

For custom rendering, replace the entry point with your own module:

```js
import { createExplorer } from './explorer.js';
import { createViews } from './render.js';

createExplorer({
  brand: 'Workshop',
  views: createViews({
    values: { Serial: { format: value => `S/N ${value}` } },
    fields: { 'Location.room': { format: value => `Room: ${value}` } },
  }),
});
```

Fields are keyed by the declaring type, so one formatter works in every embedding. Register `types` to customize `face`, `card`, `list`, `detail` or `object`. Missing methods fall back to the parent and then the defaults. A face is also used inside group links: keep it non-interactive. Render untrusted values as text.

Pass `icons` to `createExplorer` to supply SVG path data by type. Each saved link uses `icons[item.query.class]` or a bookmark if no type icon was supplied. Renaming a query does not change its icon.

## Test

Run `node --test tests/*.test.mjs` with Node 22+. For end-to-end testing, build the Rust example, install `playwright-core` locally and set the paths to the executable and Chromium:

```sh
npm install --no-save --ignore-scripts playwright-core@1.56.1
STUFFBASE_EXAMPLE=../stuffbase/target/debug/examples/workshop \
BROWSER_EXE=/path/to/chromium node tests/workshop.mjs
```

[MIT](LICENSE)

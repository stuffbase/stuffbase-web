# Stuffbase Web

**A browser for your stuff.** · [中文](README.zh-CN.md) · [Rust library](https://github.com/stuffbase/stuffbase)

Serve the [public directory](public/) alongside three read-only endpoints. The browser discovers the available types, fields, links and operations at runtime. You can filter, group, sort and open objects without writing a page for each type. Plain ES modules; no build step or runtime dependencies. The current interface is in Chinese.

## Run the workshop

```sh
git clone https://github.com/stuffbase/stuffbase-web.git
git clone https://github.com/stuffbase/stuffbase.git
cd stuffbase
cargo run --locked --features http --example workshop
```

Open the printed URL. The [example](https://github.com/stuffbase/stuffbase/tree/main/examples/workshop) uses synthetic in-memory data. Select **Tool**, expand a list, follow a link, or group tools by room. Stop the server with Ctrl+C.

![Grouping tools by room](docs/workshop.png)

## Use it with another application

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

Fields are keyed by the declaring type, so one formatter works in every embedding. Register `types` to customize `face`, `card`, `list`, `detail` or `object`. Missing methods fall back to the parent and then the defaults. A face is also used inside group buttons: keep it non-interactive. Render untrusted values as text.

## Test

Run `node --test tests/*.test.mjs` with Node 22+. For end-to-end testing, build the Rust example, install `playwright-core` locally and set the paths to the executable and Chromium:

```sh
npm install --no-save --ignore-scripts playwright-core@1.56.1
STUFFBASE_EXAMPLE=../stuffbase/target/debug/examples/workshop \
BROWSER_EXE=/path/to/chromium node tests/workshop.mjs
```

[MIT](LICENSE)

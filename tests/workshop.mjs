// No schema fixture in JS. An independent Rust application supplies the model,
// data, query capabilities, and samples over the three generic read routes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const example = process.env.STUFFBASE_EXAMPLE;
assert.ok(example, 'Set STUFFBASE_EXAMPLE to the compiled workshop example');
const processes = [];
async function start(command, args = [], env = {}) {
  const proc = spawn(command, args, { env: { PATH: process.env.PATH, ...env }, stdio: ['ignore','pipe','inherit'] });
  processes.push(proc);
  const [line] = await Promise.race([
    once(proc.stdout, 'data'),
    once(proc, 'exit').then(() => { throw Error('process ended during startup'); }),
    new Promise((_, reject) => setTimeout(() => reject(Error('startup timed out')), 8000).unref()),
  ]);
  const url = new URL(line.toString().trim());
  assert.equal(url.hostname, '127.0.0.1');
  return url;
}
let browser;
try {
  const url = await start(example, [fileURLToPath(new URL('../public/', import.meta.url))]);
  for (const path of ['package.json','README.md','Cargo.toml','not-found.js'])
    assert.equal((await fetch(new URL(path,url), { headers: { connection: 'close' } })).status,404);
  browser = await chromium.launch({ executablePath: process.env.BROWSER_EXE, args: ['--disable-gpu'] });
  const page = await browser.newPage({ viewport: {width:1280,height:850}, locale:'zh-CN' });
  page.setDefaultTimeout(6000);
  const errors = [], routes = new Set();
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith('/api/')) routes.add(path);
    if (!r.ok()) errors.push(`${path}: ${r.status()}`);
  });
  const shot = async name => {
    if (process.env.SCREEN_DIR) await page.screenshot({path:resolve(process.env.SCREEN_DIR,`workshop-${name}.png`)});
  };
  const untilQuery = async action => {
    const [res] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/api/query') && !r.request().postDataJSON().choices), action(),
    ]);
    assert.equal(res.status(),200);
    return res.json();
  };
  const menu = name => page.getByRole('link',{name,exact:true});
  const rows = page.locator('.schema-row');
  const initial = await untilQuery(() => page.goto(url.href));
  assert.equal(initial.total,3);
  await rows.nth(2).waitFor();
  assert.deepEqual(await page.locator('.rail-link').allTextContents(), ['Asset','Tool','Cabinet','Loan']);
  await shot('list');
  await untilQuery(() => menu('Tool').click());
  await page.locator('.record[data-id="2"] .record-open').click();
  await page.locator('article.schema-detail[data-id="2"]').waitFor();
  const details = page.locator('#detail');
  await details.getByText('T-02',{exact:true}).waitFor();
  await details.locator('summary').first().click();
  await details.getByText('北区',{exact:true}).waitFor();
  await shot('detail');
  await details.locator('a[data-id="1"]').first().click();
  await details.getByText('T-01',{exact:true}).waitFor();
  await page.click('#back-list');
  await rows.nth(1).waitFor();
  await page.click('#filter');
  await page.click('#field-list [value="Tool.inspections[].station.room"]');
  const filtered = await untilQuery(() => page.click('#choices [value="南区"]'));
  assert.deepEqual(filtered.items.map(item => item.data.asset.serial),['T-01']);
  await untilQuery(() => page.click('#unfilter'));
  await page.click('#sort');
  await untilQuery(() => page.click('#sort-add'));
  if (await page.inputValue('.sort-field') !== 'Asset.serial')
    await untilQuery(() => page.selectOption('.sort-field','Asset.serial'));
  const sorted = await untilQuery(() => page.selectOption('.sort-dir','desc'));
  assert.deepEqual(sorted.items.map(item => item.data.asset.serial),['T-02','T-01']);
  await page.keyboard.press('Escape');
  await untilQuery(() => page.click('#grid'));
  await page.click('#group');
  const groups = await untilQuery(() => page.click('#group-fields [value="Asset.location.room"]'));
  assert.equal(groups.groups.length,2);
  await page.keyboard.press('Escape');
  await page.locator('.bucket .schema-face').first().waitFor();
  await shot('groups');
  const subset = await untilQuery(() => page.locator('.bucket').first().click());
  assert.equal(subset.total,1);
  await page.setViewportSize({width:320,height:800});
  await rows.first().waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await untilQuery(() => page.locator('#ranges button').first().click());
  await page.locator('.bucket').nth(1).waitFor();
  assert.deepEqual([...routes].sort(),['/api/get','/api/model','/api/query']);
  assert.deepEqual(errors,[]);
  console.log('PASS: independent Rust schema → standalone explorer, inheritance, values, lists, links, choices, sort, groups, drill, mobile');
} finally {
  await browser?.close();
  for (const proc of processes.reverse()) {
    if (!proc.pid || proc.exitCode !== null || proc.signalCode !== null) continue;
    const closed = once(proc,'close');
    proc.kill();
    await closed;
  }
}

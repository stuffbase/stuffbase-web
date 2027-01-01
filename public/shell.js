// Static markup only. Never interpolate server data or application options here.
export function mountShell(brand, icon) {
  const template = document.createElement('template');
  template.innerHTML = `
    <main id="connect">
      <div class="brand"><span data-brand></span></div>
      <p id="connection-status" role="status">正在读取资料库…</p>
      <button id="retry" class="primary" hidden>重新加载</button>
    </main>
    <div id="shell" hidden>
      <aside id="sidebar" aria-label="查询">
        <div class="brand">
          <button id="close-menu" class="icon-only mobile" aria-label="返回结果"></button>
          <span data-brand></span><strong class="mobile">查询</strong>
          <button id="theme" class="icon-only" aria-label="切换深浅外观" title="切换深浅外观"></button>
        </div>
        <div id="rail">
          <form id="search-form" role="search">
            <button type="submit" id="search-go" class="icon-only" aria-label="搜索"></button>
            <input type="search" id="search" aria-label="搜索资料" placeholder="搜索资料" enterkeyhint="search" autocomplete="off" />
            <kbd aria-hidden="true">/</kbd>
            <button type="button" id="clear-search" class="icon-only" aria-label="清空搜索" hidden></button>
          </form>
          <section id="view-links" aria-label="快捷视图">
            <div class="rail-head"><span class="rail-label">快捷视图</span></div>
            <div id="main-links"></div>
            <div id="presets"></div>
          </section>
          <section id="saved-section" hidden aria-label="已保存的查询"></section>
          <section id="filter-section" class="rail-section" aria-label="筛选">
            <div class="rail-head">
              <span class="rail-label">筛选条件</span>
              <button id="unfilter" class="link" hidden>清除</button>
              <button id="filter" class="icon-only" aria-label="添加筛选" title="添加筛选" aria-expanded="false" aria-controls="filter-panel"></button>
            </div>
            <button id="type" aria-expanded="false" aria-controls="type-panel">类型<strong id="type-name"></strong></button>
            <div id="type-panel" class="flyout" role="dialog" aria-label="选择类型" hidden>
              <div class="editor-head">选择类型</div>
              <input id="type-search" type="search" placeholder="搜索类型…" aria-label="搜索类型" />
              <nav id="tree" aria-label="类型树"></nav>
            </div>
            <div id="chips"></div>
            <form id="filter-panel" class="flyout" role="dialog" aria-label="筛选条件" hidden>
              <div class="editor-head"><button id="field-back" type="button" class="link" hidden>‹ 字段</button><strong id="filter-caption">添加筛选</strong></div>
              <div id="field-picker">
                <div class="field-tools">
                  <input id="field-search" type="search" placeholder="搜索字段或类型…" aria-label="搜索字段" />
                  <select id="field-direction" aria-label="筛选字段方向"></select>
                </div>
                <div id="field-path" class="field-path" aria-label="筛选路径"></div>
                <div id="field-list"></div>
              </div>
              <select id="field" aria-label="字段" hidden></select>
              <div id="condition" hidden>
              <div id="member-scopes"></div>
              <label>条件<select id="operator"></select></label>
              <label id="bool-row" hidden>值<select id="bool"><option value="true">是</option><option value="false">否</option></select></label>
              <label id="unit-row" hidden>单位<select id="unit"></select></label>
              <small id="member-hint" role="status"></small>
              <div id="choice-panel" hidden>
                <div class="choice-head">
                  <input id="choice-search" type="search" autocomplete="off" aria-label="搜索候选" placeholder="搜索候选" />
                </div>
                <div class="choice-info">
                  <span id="choice-status" role="status"></span>
                  <div id="choice-pages">
                    <button id="choice-prev" type="button" class="icon-only" aria-label="上一页候选"></button>
                    <button id="choice-next" type="button" class="icon-only" aria-label="下一页候选"></button>
                  </div>
                </div>
                <div id="choices" role="group" aria-label="点选即筛选"></div>
              </div>
              <button id="manual" type="button" class="link" hidden>手动输入精确值</button>
              <label id="value-row"><span id="value-label">值</span><input id="value" autocomplete="off" required /></label>
              <label id="end-row" hidden>上限<input id="end" autocomplete="off" /></label>
              <button id="apply-filter" type="submit" class="primary">添加筛选</button>
              </div>
            </form>
          </section>
          <section id="group-section" class="rail-section" aria-label="分组">
            <div class="rail-head">
              <span class="rail-label">分组依据</span>
              <button id="ungroup" class="link" hidden>清除</button>
              <button id="group" class="icon-only" title="添加分组" aria-label="添加分组" aria-expanded="false" aria-controls="group-panel"></button>
            </div>
            <div id="active-groups"></div>
            <div id="group-panel" class="flyout" role="dialog" aria-label="选择分组" hidden>
              <div class="editor-head">分组依据</div>
              <div class="field-tools">
                <input id="group-search" type="search" placeholder="搜索分组字段或类型…" aria-label="搜索分组字段" />
                <select id="group-direction" aria-label="分组字段方向"></select>
              </div>
              <div id="group-path" class="field-path" aria-label="分组路径"></div>
              <div id="group-fields"></div>
            </div>
          </section>
        </div>
        <button class="mobile primary" id="show-results">查看结果</button>
      </aside>
      <button id="scrim" tabindex="-1" aria-label="收起侧栏"></button>
      <nav id="peers" aria-label="当前页记录" hidden>
        <div id="peers-head"></div>
        <div id="peer-list"></div>
      </nav>
      <main id="content">
        <header id="topbar">
          <button id="menu" class="icon-only" aria-label="搜索、已保存的查询与筛选" aria-controls="sidebar" aria-expanded="false"></button>
          <div class="heading">
            <div class="title-row">
              <h1 id="heading"></h1>
              <button id="save-query" class="icon-only" hidden aria-label="保存当前查询"></button>
            </div>
            <div id="context-line"><span id="query-class" hidden></span><span id="count" role="status"></span></div>
          </div>
          <button id="more-actions" class="icon-only" aria-label="显示选项" aria-expanded="false" aria-controls="view-actions"></button>
          <div class="actions" id="view-actions" role="group" aria-label="显示选项">
            <button id="select" hidden aria-label="显示字段" aria-expanded="false" aria-controls="select-panel"><span>字段</span></button>
            <button id="sort" class="icon-only" aria-label="排序" aria-expanded="false" aria-controls="sort-panel"><span>排序</span></button>
            <div id="layouts" role="group" aria-label="展示方式">
              <button class="icon-only" id="list" title="列表视图" aria-label="列表视图"><span>列表</span></button>
              <button class="icon-only" id="grid" title="卡片视图" aria-label="卡片视图"><span>卡片</span></button>
              <button class="icon-only" id="table" hidden title="表格视图" aria-label="表格视图"><span>表格</span></button>
            </div>
            <button id="refresh" class="icon-only" aria-label="刷新" title="从服务重新查询"><span>刷新</span></button>
          </div>
          <div id="dismiss-actions" aria-hidden="true"></div>
          <div id="detail-actions" hidden>
            <button id="prev-item" class="icon-only" aria-label="上一条" title="上一条（←）" hidden></button>
            <span id="item-position"></span>
            <button id="next-item" class="icon-only" aria-label="下一条" title="下一条（→）" hidden></button>
          </div>
        </header>
        <div id="panels">
          <div id="select-panel" class="flyout" role="dialog" aria-label="显示字段" hidden>
            <div class="editor-head">字段与展示</div>
            <div id="select-editor"></div>
          </div>
          <div id="sort-panel" class="flyout" role="dialog" aria-label="排序" hidden>
            <div class="group-heading editor-head">
              <strong id="sort-heading"></strong>
              <button id="unsort" class="link">清空排序</button>
            </div>
            <div id="sort-tabs"></div>
            <div id="sort-rows"></div>
            <div class="sort-foot">
              <button id="sort-add">添加排序</button>
              <small id="sort-hint"></small>
            </div>
          </div>
        </div>
        <div id="notice-bar" role="status" hidden></div>
        <div id="reader" hidden>
          <div id="detail-notice" role="status"></div>
          <div id="detail"></div>
        </div>
        <div id="summary"><span id="dimension"></span></div>
        <div id="result"></div>
        <div id="paginator"></div>
        <button id="to-top" class="icon-only" hidden aria-label="回到顶部"></button>
      </main>
      <div id="feedback" role="status" hidden></div>
    </div>
`;
  for (const slot of template.content.querySelectorAll('[data-brand]')) {
    slot.textContent = brand;
    if (icon) {
      const img = document.createElement('img');
      img.src = icon;
      img.alt = '';
      img.width = img.height = 32;
      slot.before(img);
    }
  }
  document.body.append(template.content);
}

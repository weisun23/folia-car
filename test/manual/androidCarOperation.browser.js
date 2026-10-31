// 隔离 AVD 的实际车机操作探针；需已导入三首 Folia 测试曲，由 androidCompatibility.mjs 显式调用。
(async function () {
    var wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    var assert = (ok, message) => { if (!ok) throw Error(message); };
    var bounds = element => { var r = element.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; };
    var nav = id => document.querySelector('[data-car-action="' + id + '"]');
    var report = { viewport: { width: innerWidth, height: innerHeight }, navigation: [] };
    var close = document.querySelector('.st-window button[aria-label="Close"]'); if (close) { close.click(); await wait(400); }
    nav('local').click(); await wait(700);
    report.shell = bounds(document.querySelector('#root > .fixed.inset-0'));
    assert(Math.abs(report.shell.x - (innerWidth <= 720 ? 0 : 88)) < 2, '主界面没有给导航预留空间');
    report.navigation = Array.from(document.querySelectorAll('[data-car-action]')).map(e => ({ id: e.dataset.carAction, bounds: bounds(e), front: e.contains(document.elementFromPoint(e.getBoundingClientRect().x + e.clientWidth / 2, e.getBoundingClientRect().y + e.clientHeight / 2)) }));
    assert(report.navigation.length === 5, '必须有五个固定入口');
    assert(report.navigation.every(n => n.front && n.bounds.width >= 48 && n.bounds.height >= 48 && n.bounds.x >= 0 && n.bounds.y >= 0 && n.bounds.right <= innerWidth + 1 && n.bounds.bottom <= innerHeight + 1), '入口越界、被覆盖或触控框过小');
    nav('favorites').click(); await wait(450); report.favoritesActive = nav('favorites').getAttribute('aria-current') === 'page';
    assert(report.favoritesActive, '收藏入口未导航');
    nav('local').click(); await wait(500);
    var card = document.querySelector('[data-grid3d-index="0"]'); assert(card, '本地全部歌曲入口不存在'); card.click(); await wait(1100);
    var list = document.querySelector('[data-testid="side-panel-list"]'); assert(list, '车机歌曲集合必须默认打开列表');
    report.collection = bounds(document.querySelector('[data-library-surface="collection"]'));
    assert(Math.abs(report.collection.x - (innerWidth <= 720 ? 0 : 88)) < 2, '独立歌曲集合没有为导航留白');
    report.collectionNavigationFront = Array.from(document.querySelectorAll('[data-car-action]')).every(e => { var r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); });
    assert(report.collectionNavigationFront, '打开歌曲集合后导航被盖住');
    report.list = { bounds: bounds(list), rows: Array.from(list.querySelectorAll('[data-car-track-row]')).map(e => ({ bounds: bounds(e), titleSize: getComputedStyle(e.querySelector('[data-car-track-title]')).fontSize })) };
    assert(report.list.rows.length === 3, '隔离曲库应有三首测试歌曲');
    assert(report.list.rows.every(r => r.bounds.height >= 48 && parseFloat(r.titleSize) >= (innerWidth <= 720 ? 18 : 20)), '歌曲触控行或字号过小');
    assert(report.list.bounds.width >= innerWidth - (innerWidth <= 720 ? 40 : 128), '歌曲列表仍被旧窄栏样式覆盖');
    var listPlay = document.querySelector('[data-player-control="play-pause"]'); assert(listPlay, '列表上播放栏消失');
    var lpr = listPlay.getBoundingClientRect(); assert(listPlay.contains(document.elementFromPoint(lpr.x + lpr.width / 2, lpr.y + lpr.height / 2)), '集合浮层盖住播放按钮');
    report.listPlayer = bounds(document.querySelector('[data-car-player-controls]'));
    assert(report.list.bounds.bottom <= report.listPlayer.y + 1, '歌曲列表侵入播放栏');
    report.firstTrack = bounds(list.querySelector('[data-car-track-row]'));
    list.querySelector('[data-car-list-heading]').nextElementSibling.lastElementChild.click();
    for (var attempt = 0; attempt < 20 && document.querySelector('[data-testid="side-panel-list"]'); attempt++) await wait(100);
    assert(!document.querySelector('[data-testid="side-panel-list"]'), '关闭列表应切回网格');
    var reopen = document.querySelector('[data-testid="grid-list-search-button"] button[aria-label="View tracks"]'); assert(reopen, '重新打开列表的按钮不存在');
    var rb = reopen.getBoundingClientRect(); assert(reopen.contains(document.elementFromPoint(rb.x + rb.width / 2, rb.y + rb.height / 2)), '列表切换被播放栏或导航遮挡');
    report.gridButton = bounds(reopen);
    assert(report.gridButton.bottom <= document.querySelector('[data-car-player-controls]').getBoundingClientRect().y + 1, '列表切换按钮与播放栏重叠');
    reopen.click(); await wait(450); report.gridRoundTrip = !!document.querySelector('[data-testid="side-panel-list"]'); assert(report.gridRoundTrip, '网格不能切回列表');
    nav('search').click(); await wait(500);
    var workspace = document.querySelector('[data-car-search-workspace]');
    var input = workspace && workspace.querySelector('input'); assert(input, '固定搜索入口未打开输入框');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Folia'); input.dispatchEvent(new Event('input', { bubbles: true })); await wait(100);
    input.closest('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await wait(900);
    report.search = { bounds: bounds(workspace), resultCount: workspace.querySelectorAll('[data-car-track-title]').length, text: workspace.innerText.slice(0, 350) };
    assert(report.search.resultCount >= 3, '本地搜索应有三条实际结果');
    assert(Math.abs(report.search.bounds.x - (innerWidth <= 720 ? 0 : 88)) < 2, '搜索层没有给导航预留空间');
    nav('player').click(); await wait(600);
    report.searchClosedByPlayer = !document.querySelector('[data-car-search-workspace]'); assert(report.searchClosedByPlayer, '播放入口未关闭搜索');
    var bar = document.querySelector('[data-car-player-controls]'); assert(bar, '车机常驻播放栏不存在');
    // 转场末尾存在小于一像素的投影误差；等待结束后仍严格校验实际64px，不放宽尺寸要求。
    for (var settle = 0; settle < 20; settle++) {
        var playBounds = bar.querySelector('[data-player-control="play-pause"]').getBoundingClientRect();
        if (playBounds.width >= 64 && playBounds.height >= 64) break;
        await wait(100);
    }
    report.player = { bounds: bounds(bar), buttons: Array.from(bar.querySelectorAll('button')).map(e => ({ control: e.dataset.playerControl, label: e.getAttribute('aria-label'), disabled: e.disabled, bounds: bounds(e) })) };
    assert(report.player.bounds.x >= 0 && report.player.bounds.right <= innerWidth + 1 && report.player.bounds.bottom <= innerHeight + 1, '播放栏越界');
    if (innerWidth <= 720) { var gap = document.querySelector('[data-car-navigation]').getBoundingClientRect().top - report.player.bounds.bottom; assert(gap >= 8 && gap <= 32, '播放栏应在底部导航上方保留适量间距'); }
    var primary = report.player.buttons.find(b => b.control === 'play-pause'); assert(primary && primary.bounds.width >= 64 && primary.bounds.height >= 64, '主播放按钮应为64');
    nav('settings').click(); await wait(650);
    var settings = document.querySelector('.st-window'); assert(settings, '固定设置入口未打开');
    report.settings = Array.from(settings.querySelectorAll('aside nav button')).map(e => e.innerText.trim());
    assert(report.settings.length === 6, '应为五类设置和帮助入口');
    var display = Array.from(settings.querySelectorAll('aside nav button'))[2]; display.click(); await wait(500);
    report.advancedPresent = /Advanced|高级/.test(settings.innerText); assert(report.advancedPresent, '显示高级分组不存在');
    settings.querySelector('button[aria-label="Close"]').click(); await wait(500);
    nav('local').click(); await wait(500); document.querySelector('[data-grid3d-index="0"]').click(); await wait(900);
    report.passed = true; return report;
})()

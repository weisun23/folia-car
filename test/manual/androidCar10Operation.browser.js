// car.10隔离AVD实包验收；需保留三首Folia测试曲，数据只读和UI操作不触及个人凭据。
(async function () {
    var wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    var assert = (ok, message) => { if (!ok) throw Error(message); };
    var rect = e => { var r = e.getBoundingClientRect(); return { x:r.x, y:r.y, width:r.width, height:r.height, right:r.right, bottom:r.bottom }; };
    var prepare = async e => {
        e.scrollIntoView({ block:'center', behavior:'auto' });
        var lastY = null, stable = 0;
        for (var scrollFrame = 0; scrollFrame < 25 && stable < 3; scrollFrame++) {
            var y = rect(e).y; stable = lastY !== null && Math.abs(y - lastY) < 0.1 ? stable + 1 : 0; lastY = y; await wait(50);
        }
        e.focus({ preventScroll:true });
    };
    // 车机触摸走pointer激活；HTMLElement.click的detail=0会走键盘滚动高亮分支。
    var pointerClick = e => e.dispatchEvent(new MouseEvent('click', { bubbles:true, cancelable:true, detail:1 }));
    var nav = id => document.querySelector('[data-car-navigation] [data-car-action="' + id + '"]');
    var report = { viewport:{ width:innerWidth, height:innerHeight } };
    window.__car10LastReport = report;
    var settings = document.querySelector('.st-window[role="dialog"]');
    if (settings) { settings.querySelector('button[aria-label="Close"]').click(); await wait(400); }
    nav('local').click(); await wait(800);
    var navButtons = Array.from(document.querySelectorAll('[data-car-navigation] button'));
    report.navigation = navButtons.map(e => ({ bounds:rect(e), label:e.getAttribute('aria-label') }));
    assert(navButtons.length === 6, '应有顶部平台和五个导航入口');
    assert(report.navigation.every(e => e.bounds.width >= 48 && e.bounds.height >= 48 && e.bounds.y >= 0 && e.bounds.bottom <= innerHeight + 1), '导航触控框越界或过小');
    var home = document.querySelector('[data-car-home-gallery-content]'); assert(home, '首页纵向图库不存在');
    report.homeGallery = rect(home);
    assert(report.homeGallery.y >= 40 && report.homeGallery.height > 40, '首页图库被向上平移或高度归零');
    var first = home.querySelector('[data-car-cover-index="0"] button'); assert(first, '全部歌曲封面入口不存在');
    first.click(); await wait(900);
    var gallery = document.querySelector('[data-library-surface="collection"] [data-car-gallery-content]');
    assert(gallery && !document.querySelector('[data-testid="side-panel-list"]'), '歌曲集合默认应为封面平铺');
    report.gallery = rect(gallery);
    report.cards = gallery.querySelectorAll('[data-car-cover-card]').length;
    assert(report.cards === 3 && report.gallery.height > 40, '三首测试曲应在非零高的图库中');
    var bar = document.querySelector('[data-car-player-controls]'); assert(bar, '保留曲目应显示播放栏');
    report.bar = rect(bar);
    assert(report.gallery.bottom <= report.bar.y + 1, '图库侵入下方播放栏');
    document.querySelector('[data-car-gallery-fullscreen-toggle]').click(); await wait(350);
    assert(document.documentElement.dataset.carGalleryFullscreen === 'true' && getComputedStyle(document.querySelector('[data-car-navigation]')).visibility === 'hidden', '展开铺满没有释放导航空间');
    assert(window.__foliaCarHandleBack() === true, '返回应先退出铺满'); await wait(350);
    assert(document.documentElement.dataset.carGalleryFullscreen !== 'true', '返回未退出图库铺满');
    document.querySelector('[data-car-gallery-view-toggle]').click(); await wait(500);
    var list = document.querySelector('[data-testid="side-panel-list"]'); assert(list, '仍需保留列表模式');
    report.list = rect(list); assert(report.list.bottom <= rect(bar).y + 1, '列表侵入播放栏');
    document.querySelector('[data-car-gallery-view-toggle]').click(); await wait(500);
    for (var leaving = 0; leaving < 15 && document.querySelector('[data-testid="side-panel-list"]'); leaving++) await wait(100);
    assert(!document.querySelector('[data-testid="side-panel-list"]'), '不能切回平铺');
    nav('search').click(); await wait(400);
    var search = document.querySelector('[data-car-search-workspace] input'); assert(search, '搜索入口不存在');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search, 'Folia'); search.dispatchEvent(new Event('input', { bubbles:true })); await wait(100);
    search.closest('form').dispatchEvent(new Event('submit', { bubbles:true, cancelable:true })); await wait(900);
    report.searchResults = document.querySelectorAll('[data-car-search-workspace] [data-car-track-title]').length;
    assert(report.searchResults >= 3, '本地搜索应有三条结果');
    nav('player').click(); await wait(400); window.dispatchEvent(new Event('pointerup'));
    var primary = document.querySelector('[data-player-control="play-pause"]');
    report.play = rect(primary); assert(report.play.width >= 64 && report.play.height >= 64, '播放触控框不足64');
    var transport = document.querySelector('[data-car-player-transport]');
    report.transport = Array.from(transport.querySelectorAll('button')).map(rect);
    assert(report.transport.length === 3 && report.transport.every(r => r.width >= 48 && r.height >= 48), '切歌与播放必须集中并可触控');
    var subtitle = document.querySelector('[data-car-action="subtitle"]'); var before = subtitle.getAttribute('aria-pressed'); subtitle.click(); await wait(80);
    assert(subtitle.getAttribute('aria-pressed') !== before, '字幕开关未生效'); subtitle.click();
    assert(!document.querySelector('button[aria-label="Lyrics timeline"]'), '时间线入口未删除');
    nav('settings').click();
    // 设置窗口用deferred render构建，等到真实窗口出现，不把选中状态先更新误当窗口失效。
    settings = null; for (var openingSettings = 0; openingSettings < 35 && !settings; openingSettings++) { await wait(100); settings = document.querySelector('.st-window[role="dialog"]'); }
    assert(settings, '设置未打开'); await wait(250);
    var sections = Array.from(settings.querySelectorAll('aside nav button')); assert(sections.length === 6, '设置应有五类和帮助');
    sections[2].click(); await wait(400);
    report.settingsNavCount = settings.querySelectorAll('nav').length; assert(report.settingsNavCount === 1, '设置仍有重复顶部分组导航');
    var aiGroup = settings.querySelector('[data-settings-anchor="electronSettings"]'); assert(aiGroup, 'AI配置分组不存在');
    var aiFold = aiGroup.querySelector('[data-settings-fold] > button');
    if (aiFold && aiFold.getAttribute('aria-expanded') === 'false') { aiFold.click(); await wait(300); }
    // 固定供应商隐藏地址编辑；选择自定义兼容服务后再验证可填写的文本字段。
    if (!/Custom|自定义/.test(aiGroup.querySelector('[role="combobox"]').textContent)) {
        var providerCombo = aiGroup.querySelector('[role="combobox"]'); await prepare(providerCombo); pointerClick(providerCombo); await wait(250);
        var custom = Array.from(document.querySelectorAll('[role="option"]')).find(e => /Custom|自定义/.test(e.textContent));
        assert(custom, '缺少自定义兼容预设'); custom.click(); await wait(350);
    }
    report.aiFields = { key:aiGroup.querySelectorAll('input[type="password"]').length, endpoint:aiGroup.querySelectorAll('input[type="text"]').length };
    assert(report.aiFields.key > 0 && report.aiFields.endpoint > 0, 'AI密钥或地址配置缺失');
    var toggle = settings.querySelector('[role="switch"]'); assert(toggle, '设置开关不存在');
    var knob = toggle.querySelector('[data-toggle-knob]'); var track = knob.parentElement;
    report.toggle = { outer:rect(toggle), track:rect(track), knob:rect(knob) };
    assert(parseFloat(getComputedStyle(toggle).height) >= 48 && parseFloat(getComputedStyle(knob).width) === 18 && Math.abs(report.toggle.knob.width - 18) < 0.5 && Math.abs(report.toggle.knob.height - 18) < 0.5, '开关轨道／旋钮仍被全局样式撑坏');
    assert(report.toggle.knob.x >= report.toggle.track.x && report.toggle.knob.right <= report.toggle.track.right + 1, '旋钮越出轨道');
    var combo = settings.querySelector('[role="combobox"]'); assert(combo, '设置下拉不存在'); await prepare(combo);
    report.settingColors = { track:getComputedStyle(track).backgroundColor, select:getComputedStyle(combo).backgroundColor };
    assert(report.settingColors.track !== 'rgba(0, 0, 0, 0)' && report.settingColors.select !== 'rgba(0, 0, 0, 0)', '旧内核设置控件背景透明，检查内联颜色兼容');
    // 由宿主发送真实ADB触摸后继续，避免无障碍激活分支与车机触摸语义混用。
    window.__car10FinishOperation = async function () {
    await wait(350);
    var options = Array.from(document.querySelectorAll('[role="option"]')); assert(options.length > 0, '下拉没有选项');
    for (var menuSettling = 0; menuSettling < 20 && options.some(e => rect(e).height < 48); menuSettling++) await wait(100);
    report.optionHeights = options.map(e => rect(e).height);
    assert(options.every(e => parseFloat(getComputedStyle(e).height) >= 48 && rect(e).height >= 47.5), '下拉虚拟行高与触控框不一致');
    assert(window.__foliaCarHandleBack() === true, '返回未关闭下拉'); await wait(350);
    for (var closingMenu = 0; closingMenu < 15 && document.querySelector('[role="listbox"]'); closingMenu++) await wait(100);
    assert(document.querySelector('.st-window[role="dialog"]') && !document.querySelector('[role="listbox"]'), '下拉返回越层关闭设置');
    var numeric = aiGroup.querySelector('.st-number-field');
    if (numeric) {
        report.numeric = { outer:rect(numeric), input:rect(numeric.querySelector('input')), buttons:Array.from(numeric.querySelectorAll('button')).map(rect) };
        assert(report.numeric.outer.width >= 172 && report.numeric.outer.height >= 48 && report.numeric.buttons.every(r => r.width >= 48), '数值输入框被步进按钮挤坏');
        assert(report.numeric.input.right <= report.numeric.outer.right + 1, '数值输入越出外框');
    }
    var adjust = Array.from(settings.querySelectorAll('.st-row')).find(e => /Lyrics Animation Adjust|歌词动画调整/.test(e.textContent));
    assert(adjust, '歌词预览入口不存在'); (adjust.matches('button') ? adjust : adjust.querySelector('button') || adjust).click(); await wait(900);
    var preview = document.querySelector('[data-visualizer-preview-box]'); assert(preview, '预览未挂载');
    report.preview = rect(preview); assert(report.preview.width > 80 && report.preview.height > 40, '旧内核预览尺寸归零');
    assert(window.__foliaCarHandleBack() === true, '返回未关闭预览'); await wait(500);
    assert(document.querySelector('.st-window[role="dialog"]'), '关闭预览时越层关闭设置');
    report.passed = true; return report;
    };
    var point = rect(combo);
    return { pendingTap:{ x:point.x + point.width / 2, y:point.y + point.height / 2, viewportWidth:innerWidth, viewportHeight:innerHeight } };
})()

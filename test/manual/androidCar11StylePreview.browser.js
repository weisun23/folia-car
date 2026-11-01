(async function () {
    var wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    for(var i=0;i<5&&!document.querySelector('[data-car-navigation]');i++)await wait(500);
    var current=document.querySelector('[data-visualizer-preview-box]');
    if(!current){
        var settings=document.querySelector('.st-window[role="dialog"]');
        if(!settings){document.querySelector('[data-car-navigation] [data-car-action="settings"]').click();for(var i=0;i<40&&!settings;i++){await wait(100);settings=document.querySelector('.st-window[role="dialog"]');}}
        if(!settings)throw Error('设置没有挂载');
        var section=Array.from(settings.querySelectorAll('aside nav button')).find(e=>/Display|显示/.test(e.textContent));
        section.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));
        var adjust=null;for(var i=0;i<35&&!adjust;i++){await wait(100);adjust=Array.from(settings.querySelectorAll('.st-row')).find(e=>/Lyrics Animation Adjust|歌词动画调整/.test(e.textContent));}
        if(!adjust)throw Error('没有歌词样式入口');
        (adjust.matches('button')?adjust:adjust.querySelector('button')||adjust).click();await wait(1500);
    }
    var box=document.querySelector('[data-visualizer-preview-box]');
    if(!box)throw Error('预览没有挂载');
    return {viewport:{width:innerWidth,height:innerHeight},preview:box.getBoundingClientRect().toJSON(),groups:Array.from(document.querySelectorAll('[role="radiogroup"]')).map(e=>({label:e.getAttribute('aria-label'),values:Array.from(e.querySelectorAll('[data-value]')).map(e=>({id:e.dataset.value,label:e.textContent,checked:e.getAttribute('aria-checked')}))})),tabs:Array.from(document.querySelectorAll('[role="tab"]')).map(e=>({label:e.textContent,selected:e.getAttribute('aria-selected')})),buttons:Array.from(box.querySelectorAll('button')).map(e=>({text:e.textContent,label:e.getAttribute('aria-label')}))};
})()

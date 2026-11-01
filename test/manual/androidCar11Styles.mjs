import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import path from 'node:path';
// 在隔离AVD逐项运行官方动态示例，用可信触摸验证选择，保留不支持效果的明确回退状态。
const root=process.cwd();
if(!process.env.ANDROID_HOME)throw Error('需要ANDROID_HOME');
if(!/^[a-f0-9]{40}$/.test(process.env.FOLIA_QA_SOURCE??''))throw Error('需要提供已安装APK的完整FOLIA_QA_SOURCE，不能猜测源码身份');
const {transformSync}=createRequire(root+'/package.json')('esbuild');
const serial=process.argv[2]??'emulator-5570';
const orientation=process.argv[3]??'landscape';
const stage=process.argv[4]??'initial';
if(!/^[a-z-]+$/.test(stage))throw Error('记录名异常');
const avd=serial==='emulator-5570'?'FoliaCarE2E_API34':serial==='emulator-5568'?'FoliaCarE2E_API29':null;
if(!avd||!['landscape','portrait'].includes(orientation))throw Error('仅限本项目隔离AVD及两种方向');
const run=(args,options={})=>execFileSync(path.join(process.env.ANDROID_HOME,'platform-tools/adb.exe'),['-s',serial,...args],{encoding:'utf8',timeout:40000,maxBuffer:8*1024*1024,...options});
if(run(['emu','avd','name']).split(/\r?\n/)[0].trim()!==avd)throw Error('AVD不符');
const output=root+'/release/qa/car11/styles/'+serial+'/'+orientation+(stage==='initial'?'':'-'+stage);
fs.mkdirSync(output,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const report={serial,avd,orientation,stage,source:process.env.FOLIA_QA_SOURCE,fixture:'应用内置动态示例；不代表真实歌曲、完整参数组合或实车GPU验收',cases:[],startupErrors:[]};
let ws,seq=0,active=null;
const pending=new Map();
const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP超时 '+method));},30000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression:transformSync(expression,{target:'chrome74',loader:'js'}).code,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);return r.result.value;};
try{
    const pid=run(['shell','pidof','io.github.weisun23.foliacar']).trim();
    run(['forward','tcp:19229','localabstract:webview_devtools_remote_'+pid]);
    const targets=await(await fetch('http://127.0.0.1:19229/json')).json();
    const target=targets.find(t=>t.type==='page'&&t.url.startsWith('https://localhost'));
    if(!target)throw Error('没有本项目WebView');
    ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
    ws.onmessage=event=>{const m=JSON.parse(event.data);const p=pending.get(m.id);if(p){clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);return;}if(m.method==='Runtime.exceptionThrown'){(active?.errors??report.startupErrors).push(m.params.exceptionDetails.exception?.description??m.params.exceptionDetails.text);}if(m.method==='Runtime.consoleAPICalled'&&['error','warning','warn'].includes(m.params.type)){(active?.logs??report.startupErrors).push({type:m.params.type,text:m.params.args.map(a=>a.description??a.value??'').join(' ')});}};
    await call('Runtime.enable');
    await call('Performance.enable');
    report.initial=await evaluate(fs.readFileSync(new URL('./androidCar11StylePreview.browser.js',import.meta.url),'utf8'));
    await evaluate(`(function(){window.__car11StyleTouches=[];if(window.__car11StyleTouchHandler)document.removeEventListener('click',window.__car11StyleTouchHandler,true);window.__car11StyleTouchHandler=function(e){var target=e.target.closest('[data-car11-style-target]');window.__car11StyleTouches.push({target:target?target.dataset.car11StyleTarget:null,trusted:e.isTrusted,x:e.clientX,y:e.clientY,label:e.target.closest('button')?.textContent.slice(0,60)});if(window.__car11StyleTouches.length>100)window.__car11StyleTouches.shift();};document.addEventListener('click',window.__car11StyleTouchHandler,true);})()`);
    report.features=await evaluate(`({userAgent:navigator.userAgent,replaceChildren:typeof Element.prototype.replaceChildren,roundRect:typeof CanvasRenderingContext2D.prototype.roundRect,offscreenCanvas:typeof OffscreenCanvas,webgl2:typeof WebGL2RenderingContext})`);
    try{report.webviewFlags=run(['shell','cat','/data/local/tmp/webview-command-line']).trim();}catch{report.webviewFlags='';}
    let webview;
    for(let i=0;i<3&&!webview;i++){
        const file=process.env.FOLIA_QA_BOUNDS_XML??('/sdcard/car10-style-audit-'+Date.now()+'.xml');
        if(!process.env.FOLIA_QA_BOUNDS_XML){const dumped=run(['shell','uiautomator','dump',file]);if(!/dumped to:/.test(dumped)){await wait(700);continue;}}
        const xml=run(['shell','cat',file]);
        if(/Quickstep keeps stopping/.test(xml)){
            const close=[...xml.matchAll(/<node\b[^>]*>/g)].map(m=>m[0]).find(node=>/text="Close app"/.test(node));
            const rect=close&&/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(close);
            if(rect){report.environmentEvents??=[];report.environmentEvents.push('已关闭经核实的Quickstep桌面崩溃提示，Folia未被关闭');run(['shell','input','tap',String(Math.round((+rect[1]+ +rect[3])/2)),String(Math.round((+rect[2]+ +rect[4])/2))]);await wait(600);continue;}
        }
        const match=[...xml.matchAll(/<node\b[^>]*\bclass="android\.webkit\.WebView"[^>]*>/g)].map(m=>/\bbounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(m[0])).find(m=>m&&+m[3]>+m[1]&&+m[4]>+m[2]);
        if(match)webview={x:+match[1],y:+match[2],width:+match[3]-+match[1],height:+match[4]-+match[2]};
    }
    if(!webview)throw Error('没有前台WebView，不能注入真实触摸');
    if(webview.width!==report.initial.viewport.width||webview.height!==report.initial.viewport.height)throw Error('真实窗口边界与当前网页尺寸不符');
    report.webviewBounds=webview;
    const click=async expression=>{
        const target='style-'+(++seq);
        const p=await evaluate(`(async function(){var e=${expression};if(!e)throw Error('目标控件缺失');e.scrollIntoView({block:'nearest',behavior:'auto'});var stable=0,last=null,started=performance.now();for(var n=0;n<90&&stable<3;n++){await new Promise(r=>requestAnimationFrame(r));var a=e.getBoundingClientRect(),dialog=e.closest('[role="dialog"]'),opaque=!dialog||Number(getComputedStyle(dialog).opacity)>.995,key=a.x+','+a.y;stable=key===last&&opaque&&performance.now()-started>500?stable+1:0;last=key;}var r=e.getBoundingClientRect();var x=r.x+r.width/2,y=r.y+r.height/2;e.dataset.car11StyleTarget=${JSON.stringify(target)};return {x,y,w:innerWidth,h:innerHeight,visible:stable>=3&&r.width>0&&r.height>0&&e.contains(document.elementFromPoint(x,y))};})()`);
        if(!p.visible)throw Error('控件被遮挡：'+expression);
        run(['shell','input','tap',String(Math.round(webview.x+p.x*webview.width/p.w)),String(Math.round(webview.y+p.y*webview.height/p.h))]);
        const sentAt=Date.now();let touch;
        do{await wait(100);touch=await evaluate(`window.__car11StyleTouches.filter(e=>e.target===${JSON.stringify(target)}).at(-1)`);}while(!touch&&Date.now()-sentAt<2000);
        if(active){active.actions??=[];active.actions.push({point:p,touch,deliveryMs:Date.now()-sentAt});}
        if(!touch?.trusted){if(active)active.recentTouches=await evaluate(`window.__car11StyleTouches.slice(-4)`);throw Error('没有目标上的可信触摸');}
    };
    const inspect=async()=>evaluate(`(async function(){var box=document.querySelector('[data-visualizer-preview-box]');var r=box.getBoundingClientRect();var frames=[];var start=performance.now(),last=start;await new Promise(resolve=>{function next(t){frames.push(t-last);last=t;if(t-start<1200)requestAnimationFrame(next);else resolve();}requestAnimationFrame(next)});frames=frames.filter(t=>t>0).sort((a,b)=>a-b);return {viewport:{width:innerWidth,height:innerHeight},box:r.toJSON(),text:box.textContent.slice(0,1200),fallback:!!box.querySelector('[data-visualizer-style-fallback]'),canvases:Array.from(box.querySelectorAll('canvas')).map(e=>({width:e.width,height:e.height})),radios:Array.from(document.querySelectorAll('[role="radio"][aria-checked="true"][data-value]')).map(e=>e.dataset.value),raf:{samples:frames.length,p50:frames[Math.floor(frames.length*.5)],p95:frames[Math.floor(frames.length*.95)],max:frames.at(-1)},bodyOverflow:document.documentElement.scrollWidth>innerWidth+1,brokenImages:Array.from(box.querySelectorAll('img')).filter(i=>i.complete&&!i.naturalWidth).map(i=>({alt:i.alt})),smallButtons:Array.from(document.querySelector('[data-visualizer-preview-room]').closest('[role="dialog"]').querySelectorAll('button')).map(e=>{var r=e.getBoundingClientRect();return {label:e.getAttribute('aria-label')||e.textContent.slice(0,55),width:r.width,height:r.height}}).filter(r=>r.width>0&&r.height>0&&(r.width<47.5||r.height<47.5)).slice(0,18)};})()`);
    const settle=async(mode)=>{
        if(stage==='initial'){await wait(1300);return {fixedWait:1300};}
        await evaluate(`document.querySelector('[data-visualizer-preview-box]').scrollIntoView({block:'center',behavior:'auto'});`);
        const start=Date.now();let state;
        do{await wait(400);state=await evaluate(`(function(){var b=document.querySelector('[data-visualizer-preview-box]'),all=b.querySelectorAll('[data-visualizer-style]'),unsupported=!!b.querySelector('[data-car-visualizer-unavailable="${mode}"]'),e=b.querySelector('[data-visualizer-style="'+(unsupported?'classic':'${mode}')+'"]');return {count:all.length,unsupported,opacity:e?getComputedStyle(e).opacity:null,animating:e&&typeof e.getAnimations==='function'?e.getAnimations().some(a=>a.playState==='running'||a.playState==='paused'):false};})()`);if(state.count===1&&+state.opacity>=.99&&!state.animating)break;}while(Date.now()-start<15000);
        await wait(2500);return {elapsed:Date.now()-start,state};
    };
    await click(`Array.from(document.querySelectorAll('[role="tab"]')).find(e=>/^(Background|背景)$/.test(e.textContent.trim()))`);await wait(500);
    await click(`Array.from(document.querySelectorAll('[role="radiogroup"]')).find(e=>e.querySelector('[data-value="common"]')).querySelector('[data-value="common"]')`);await wait(600);
    await click(`Array.from(document.querySelectorAll('[role="tab"]')).find(e=>/^(Lyrics|歌词)$/.test(e.textContent.trim()))`);
    const modes=process.env.FOLIA_QA_MODES?process.env.FOLIA_QA_MODES.split(','):['classic','still','cadenza','cappella','claddagh','diorama','fume','hanabi','lumiere','monet','partita','pendolo','sonnet','tempera','tilt'];
    for(const mode of modes){
        active={kind:'lyrics',mode,errors:[],logs:[],startedAt:new Date().toISOString()};report.cases.push(active);
        try{
            const started=Date.now();await click(`Array.from(document.querySelectorAll('[role="radiogroup"]')).find(e=>e.querySelector('[data-value="classic"]')).querySelector('[data-value="${mode}"]')`);
            active.settle=await settle(mode);active.measurement=await inspect();active.elapsedMs=Date.now()-started;
            if(!active.measurement.radios.includes(mode))throw Error('样式选择未生效');
            if(active.settle.state&&(active.settle.state.count!==1||Number(active.settle.state.opacity)<.99))throw Error('样式转场未到达可见完成状态');
            active.renderOutcome=active.settle.state?.unsupported?'lightweight-fallback':'original';
            active.heap=(await call('Runtime.getHeapUsage')).usedSize;
            fs.writeFileSync(output+'/lyrics-'+mode+'.png',run(['exec-out','screencap','-p'],{encoding:null}));
            active.captured=true;
        }catch(error){active.failure=error.message;try{fs.writeFileSync(output+'/lyrics-'+mode+'-failed.png',run(['exec-out','screencap','-p'],{encoding:null}));}catch{}}
        fs.writeFileSync(output+'/report.json',JSON.stringify(report,null,2));console.log(JSON.stringify({serial,orientation,kind:active.kind,mode,captured:active.captured,errors:active.errors.length,logs:active.logs.length,failure:active.failure}));
    }
    await click(`Array.from(document.querySelectorAll('[role="radiogroup"]')).find(e=>e.querySelector('[data-value="classic"]')).querySelector('[data-value="classic"]')`);await settle('classic');
    await click(`Array.from(document.querySelectorAll('[role="tab"]')).find(e=>/^(Background|背景)$/.test(e.textContent.trim()))`);await wait(600);
    for(const mode of ['common','cover','latent','monet','nomand','sora','url']){
        active={kind:'background',mode,errors:[],logs:[],startedAt:new Date().toISOString()};report.cases.push(active);
        try{
            const started=Date.now();await click(`Array.from(document.querySelectorAll('[role="radiogroup"]')).find(e=>e.querySelector('[data-value="common"]')).querySelector('[data-value="${mode}"]')`);
            await evaluate(`document.querySelector('[data-visualizer-preview-box]').scrollIntoView({block:'center',behavior:'auto'});`);
            const began=Date.now();let layers;
            do{await wait(400);layers=await evaluate(`Array.from(document.querySelector('[data-visualizer-preview-box]').querySelectorAll('[data-visualizer-background]')).map(e=>({mode:e.dataset.visualizerBackground,opacity:getComputedStyle(e).opacity}))`);if(layers.length===1&&layers[0].mode===mode)break;}while(Date.now()-began<10000);
            await wait(stage==='initial'?1600:4000);active.backgroundLayers=layers;active.measurement=await inspect();active.elapsedMs=Date.now()-started;
            if(!active.measurement.radios.includes(mode))throw Error('背景选择未生效');
            active.renderOutcome=await evaluate(`!!document.querySelector('[data-visualizer-preview-box] [data-car-background-unavailable="${mode}"]')`)?'static-fallback':'original';
            active.heap=(await call('Runtime.getHeapUsage')).usedSize;
            fs.writeFileSync(output+'/background-'+mode+'.png',run(['exec-out','screencap','-p'],{encoding:null}));active.captured=true;
        }catch(error){active.failure=error.message;}
        fs.writeFileSync(output+'/report.json',JSON.stringify(report,null,2));console.log(JSON.stringify({serial,orientation,kind:active.kind,mode,captured:active.captured,errors:active.errors.length,logs:active.logs.length,failure:active.failure}));
    }
    active=null;
    await click(`Array.from(document.querySelectorAll('[role="radiogroup"]')).find(e=>e.querySelector('[data-value="common"]')).querySelector('[data-value="common"]')`);
    await wait(1200);
    report.restoredBackground='common';
    report.finishedAt=new Date().toISOString();
    report.passed=report.cases.every(item=>item.captured&&!item.failure&&item.errors.length===0&&!item.logs.some(log=>log.type==='error'));
}finally{
    fs.writeFileSync(output+'/report.json',JSON.stringify(report,null,2));
    ws?.close();run(['forward','--remove','tcp:19229']);
}
if(!report.passed)process.exitCode=1;

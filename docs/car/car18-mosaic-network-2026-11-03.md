# car.18 随机卡片墙与音源检查

本轮按用户要求保留汽水车机协议，不继续普通客户端协议或REA实验。增加可选随机卡片墙，并检查其他音源是否有car.17中QQ原生播放明文地址被Android拒绝的同类遗漏。

## 随机墙

设置路径为“显示 → 高级显示设置 → 主页与歌单 → 默认浏览方式”，新增“随机卡片墙”。默认四向墙和已保存的纵向网格选择不变，沿用本机`android_library_view`存储键。切换即时生效，首页歌单和集合歌曲都支持；原列表、搜索和返回仍由同一曲库宿主处理。

静态12×8拼贴模板及镜像来自官方基线`7a5f975e337e5ba13f55d72b5bc68983bf41c379`的`src/components/wall/blockTemplates.ts`。只复用多尺寸矩形、封面渐变文字和编号，不恢复整套Bravais／Lattice及其翻牌、重排和桌面功能。模板按块坐标稳定选择，曲目数组保持原顺序；补页不让已有卡片重新随机排布。

只挂载视口与96px缓冲内的卡片，用Motion值直接移动画布；不扫描整库封面。继续共用现有缓存、两路补图队列和运动门控，拖动及惯性期间暂停新补图。列表／页面隐藏保留已加载图片和镜头，恢复不靠重新挂载整墙。

## 逐源检查

| 来源 | 本轮证据与处理 |
| --- | --- |
| QQ | 保留car.17的三个已核验CDN精确HTTP→HTTPS修复，当前曲和原生下一首均覆盖，保留签名、音质和试听身份。此前正式包API29／WebView74已验证89.5秒完整来源及65秒后的播放；本轮不重复索取登录。 |
| 酷狗 | 发现原生下一首直接返回Omni原URL，漏过主播放已有的`toPlayableAudioUrl`。补上同一正规化函数；本地／Navidrome提前返回。回归核对standard、preview及7000ms试听片段身份未丢。旧样例CDN的HTTPS证书主机不匹配仍会失败，没有关闭证书校验，不能宣称酷狗实播已通过。 |
| 网易云 | 请求带https=true，provider输出也已有协议正规化；本轮未发现同类遗漏。代码检查不代表全部曲目实播。 |
| 波点 | SDK优先HTTPS、允许HTTP后备。新建匿名内存设备搜索3首，1首实际返回`https://bd-er.kuwo.cn`且preview=false，另2首返回not-playable；没有账号材料或签名地址输出。尚无HTTP音频实样，未猜测新增域名规则。 |
| 汽水 | SDK要求mediaUrl为HTTPS，保留现有车机扫码和权益逻辑。普通VIP被车机接口限制试听的原有边界仍存在，本轮不改变。 |
| YouTube Music | Android使用官方前台播放器控制标识，不把普通HTTP音频交给Media3；实播验收的原有限制保留。 |
| Spotify | Android尚未开放授权播放，仍缺项目Client ID；没有已开放的Native音频交付链可作本轮实播验证。 |
| 本地／Navidrome | 保持原来源处理，不把用户私人HTTP服务器强改HTTPS；仍受原Android网络策略约束。 |

另查阅了上游当前[QQ部署排错文档](https://github.com/chthollyphile/folia-major/blob/main/docs/qq-music-deployment.md#serverless-部署的网络)：官方记录Vercel／Cloudflare出口网络可能导致搜索空页或部分歌曲拿不到链接。这与car.17已复现的`ERROR_CODE_IO_CLEARTEXT_NOT_PERMITTED`是不同失败阶段；不据相同“无法连接”提示推断同一原因，也不将其直接套到本地Android适配器。

## 验证与发行

实现阶段7个聚焦文件43项通过，覆盖模板完整覆盖／零交叠、3000项可见索引有界、懒数据访问、追加不跳镜头、拖动不误点、隐藏释放自己的运动门控、两宿主远镜头筛选、歌单显隐与旧设置。只读审查发现的两项接入遗漏均先红复现后修复，复审未发现新的确定问题。

root独立重跑原生下一首、真实Omni元数据、拼贴布局与组件共4个文件91项通过，最终类型检查及diff检查通过。额外扩大的`libraryGridOnlySettings`首次导入整个设置／命令注册表超过30秒超时，单独重跑也未完成，未修改断言或将其写成通过。

Chromium真实触摸3个用例通过，尺寸1280×720、412×915、740×300，均覆盖上下左右拖动、可见节点少于100、触控尺寸至少48px、矩形零交叠、多种卡片形状、打开列表后原图片节点仍在、列表退出完成后相机坐标不变。截图逐张查看，长文本已截断且不越卡边界。开发探针首屏需等待Vite编译依赖，测试显式等待卡片就绪及惯性真正停止，不把开发冷启动或仍在减速的1px位移当作产品布局结论。

最终APK覆盖安装到API29／Chrome74.0.3729.185。安装前保存的grid未被覆盖，实际设置中“随机卡片墙”按钮92.9×48px；选择后首页和本地“全部歌曲”均显示拼贴。系统触摸滑动后可见集合相机由253.877／30.5507移动至-34.5905／-55.9895，可见3张本地卡片零交叠、无小于48px的卡片。统计只取当前可见墙，不把后台保留的目录误算为前台交叠。强制停止再打开后仍保存mosaic；实际设置依次切grid、wall、mosaic，三者对应渲染器均挂载并保存。

Vite／Capacitor构建及Android`assembleDebug testDebugUnitTest lintDebug`成功。包名`io.github.weisun23.foliacar`、versionCode18、版本`0.7.23-car.18`、minSDK24／targetSDK36；v2测试证书SHA256仍为`c43707afef73a728587ae48aed05a1ace79ee20c0e4493e4d316527aca921aac`，可覆盖旧测试包。应用源码为`21518ca460c727cfde9bbe17a9379e1fb95ec207`。

合成3000项数据及模拟器用于布局、可见节点和交互检查，不能代替用户车机流畅度或全部平台会员实播验收。本轮未改汽水协议，也未将VIP试听限制写成已解决。

已发布[car.18私有测试版](https://github.com/weisun23/folia-car/releases/tag/v0.7.23-car.18)，Release ID432223344，draft=false、prerelease=true、不设latest；远程标签指向实际应用源码`21518ca460c727cfde9bbe17a9379e1fb95ec207`。发布前后核对两个附件的长度及服务器摘要，保留car.17及既有对照包。测试后模拟器已停止，未上传测试用户数据或任何登录材料。

| 附件 | 字节 | GitHub SHA256 |
| --- | ---: | --- |
| Folia-Car-0.7.23-car.18-debug.apk | 21,096,256 | 5da74f2667718cabaeb009fe9a9c9815164e2f8e03b05d10835aaf44c576e624 |
| Folia-Car-0.7.23-car.18-debug.apk.sha256 | 100 | dfc7b7a9cb963dae8ae42f1f38a1ebf16bc822cc6c3163299a9bebc20e3cef0a |

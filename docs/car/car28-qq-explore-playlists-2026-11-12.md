# car.28：补充QQ探索歌单

本轮补充实际歌单栏目，未修改榜单顺序，也未升级SDK或绕开Omni。

| 新增到探索的栏目 | 来源与准确范围 | 登录要求 |
| --- | --- | --- |
| 推荐歌单 | `/recommend/playlists`原本已在电台使用，本次增加探索入口，不把它说成全应用首次接入 | 可匿名；有有效登录时沿用会话 |
| 收录《某首歌》的歌单 | 新接入`/song/related-playlists`，优先按本平台已听歌曲、不足时沿用已有日推种子，发现包含这首歌的歌单 | 必须有效登录；匿名不发请求 |

关系栏目复用同次相似歌曲已经取得的种子，不重复请求日推；一次只为第一首有效种子多发一个关系请求，刷新时随既有种子轮转。推荐栏目最多取SDK允许的60张，归一化并按ID去重后首批12张；关系栏目也首批12张，余下通过原HELD游标展开，不伪称接口存在offset分页。旧读取的游标在刷新后失效，单源失败或空结果不影响其他栏目。没有缓存／登录材料的搬运或额外实时预览。

同一歌单可能出现在推荐、相关或分类栏目中，未承诺彼此完全不重合；用户没有可用种子或该歌曲无关系数据时，不伪造相关歌单。集合仍经QQ normalizer和Omni打开，播放权限继续由平台决定。

## 公开核验及限制

固定SDK3.3.3的`/recommend/playlists?limit=12`匿名实际返回200与12张歌单；相关歌单用无Token、随机临时密钥的sealed实例实测401／auth-missing，没有读取真实账号。相关接口的正向响应和字段由固定版本源码及实际Android协议产物的网络替身测试确认，尚未使用用户账号验收个性化结果。来源：[推荐歌单](https://github.com/yakult-green-tea/qq-music-api/blob/v3.3.3/src/services/recommend/recommendPlaylists.ts)、[歌曲关系](https://github.com/yakult-green-tea/qq-music-api/blob/v3.3.3/src/services/recommend/songRelations.ts)。

当前`/recommend/categories`只返回热门推荐一组15类，原分类歌单分页仍可用（经典分类前两页各12张、total986、ID不重合）。SDK旧Node分类大全／排序路由在现有车机sealed实例中返回501；没有据此编造驾车、心情等分类ID，也没有把展开所有groups说成当前增加了内容。完整场景／心情分类本轮未新增。来源：[分类实现](https://github.com/yakult-green-tea/qq-music-api/blob/v3.3.3/src/services/recommend/catalog.ts)、[旧Node路由](https://github.com/yakult-green-tea/qq-music-api/blob/v3.3.3/src/routes/router.ts)。

## 验证

- 新增栏目、匿名权限、种子复用、部分失败、归一化去重、更多与旧游标等回归先红后绿。
- QQ探索／transport／provider／实际Android协议构建4文件231项通过；补充新operation的URL映射后transport单文件79项通过，完整TypeScript检查通过。
- 实际APK使用的SDK产物验证匿名推荐通过原生HTTP，关系请求无会话401、有虚构封存会话时按数字歌曲ID调用`GetRelatedPlaylist`并正确归一化。虚构材料仅用于网络边界替身，不是真实账号登录验收。
- 独立源码审查未发现本轮critical／important问题。页面布局与播放业务未改，不重复全项目截图或真实播放测试；car.27的既有恢复测试基线失败、旧安卓入口实测未验收边界保持，见[记录](car27-settings-interactions-2026-11-12.md)。

版本`0.7.23-car.28`／versionCode28，[私有Release](https://github.com/weisun23/folia-car/releases/tag/v0.7.23-car.28)提供同签名覆盖安装包及SHA256。旧版本保留，汽水手机版研究继续暂停。

- 构建源码：`a9fa13b515a36d97fd3fc852aaebeca9b364d2b7`，网页／Capacitor同步／APK构建通过；内嵌源码与版本标识已核对。
- APK：21,406,668字节；SHA256 `15f9e3975f12a973f427d7253cc47c0835ff8be2e6bd3eef15dc25375588d378`。
- v2签名校验通过，证书SHA256 `c43707afef73a728587ae48aed05a1ace79ee20c0e4493e4d316527aca921aac`与旧版一致。

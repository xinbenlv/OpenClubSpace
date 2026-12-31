# OpenClubSpace 搜索与分享策略

[中文资料库](https://openclubspace.org/zh/resources/) · [English resources](https://openclubspace.org/resources/) · [分享图原件](https://openclubspace.org/zh/resources/#open-graph) · [技术文章](https://openclubspace.org/zh/how-it-works/)

## 哪些人会通过搜索找到我们？

下表列出内容方向。搜索词是待验证的假设，没有搜索量或排名承诺。

| 读者的任务与示例搜索词 | 首选页面 | 页面给出的下一步 |
| --- | --- | --- |
| 开发者为社区加入语音房。开源 Clubhouse 替代品、open source X Spaces alternative、serverless WebRTC audio | [.org 中文](https://openclubspace.org/zh/) · [English](https://openclubspace.org/) | 启动应用，查看代码或部署自己的版本。明确 MIT 或 Apache 2.0 许可。 |
| 朋友想马上聊天。免安装语音房、voice chat without signup | [.app](https://openclubspace.app/) | 加入公共厅或创建邀请房。一个公共网址，按浏览器语言和本地偏好显示中英文。 |
| 工程师排查延迟或评估扩容。WebRTC 语音延迟、peer-to-peer audio relay | [中文技术文章](https://openclubspace.org/zh/how-it-works/) · [English](https://openclubspace.org/how-it-works/) | 比较 5 秒与 10 秒期限下的仿真结果，核对源码，复现实验。 |
| 贡献者查找部署、实验和分享素材。OpenClubSpace docs、OpenClubSpace Open Graph | [中文资料库](https://openclubspace.org/zh/resources/) · [English](https://openclubspace.org/resources/) | 阅读技术文章，打开开发文档，下载分享图。 |

## 哪些结论可以发布？

- 浏览器用 WebRTC 传音和混音，无需中心音频服务器。自建时仍须托管网页并运行信令服务。连接依赖网络条件和 STUN。引用[实现说明](README.md)时保留这些边界。
- 公共厅最多十人。邀请房最多十六人，台上最多十席。万人数字来自[离线仿真](lab/README.md)。写明假设、分母、时间窗和失败情况，保留数据链接。
- 标题、描述、结构化数据和分享图只描述公开产品。房间主题、昵称、邀请、调试信息和音频都不进入搜索内容、站点地图或分析参数。

## 如何维护页面？

1. 官网、技术文章和资料库使用[启动时渲染](project-pages.mjs)与[元数据模板](public/metadata.html)。维护[首页](public/project.html)、[资料库](public/resources.html)及[中](public/story-zh.html)[英](public/story-en.html)正文。每个页面使用自身绝对网址作为 canonical，双向标记 en、zh-Hans 和默认英文。参考 [Google 多语言页面指南](https://developers.google.com/search/docs/specialty/international/localized-versions)。
2. 应用在[入口 HTML](public/index.html)提供静态说明和 WebApplication 数据。开发者页介绍开源与自建，应用首页突出浏览器直接使用。服务器统一处理[域名与路径](server.mjs)。.com 指向 .org，避免生成第三套内容。
3. 每篇新增文章都从同语言首页或资料库链接，并加入[官网站点地图](public/sitemap.xml)。[应用站点地图](https://openclubspace.app/sitemap.xml)只包含应用首页。两站分别声明抓取规则。[Google 站点地图指南](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)说明了提交方法。
4. 更改标题或插画时，同步[分享图模板](tests/share-images.cjs)与图片描述。检查 [Open Graph](https://ogp.me/) 和 X 大图标签是否指向正确的绝对地址。资料库列出八张 1200 × 630 PNG 和两张 800 × 800 JPEG。主页面不加载分享图。
5. 应用和官网的中英文首屏都直接链接到 [GitHub 仓库](https://github.com/xinbenlv/OpenClubSpace)。全部分享图和图片描述都要标明开源和完整仓库地址。

应用分享链接用 `lang=zh` 或 `lang=en` 指定预览语言，用 `card=square` 或 `card=wide` 指定比例。中文界面的分享按钮默认附带方图参数。无显式参数时，服务器对能识别的微信或 QQ 请求优先使用中文方图，其余按 Accept-Language 选择横图。X 始终使用横图。收件人界面沿用本地语言偏好。房间凭证只留在 # 后。抓取器可能缺少平台标识，已生成的预览可能有缓存。

## 每次发布前后检查什么？

- 本地安装 Bun、Node.js、Playwright 和 Chromium。可通过环境变量 PLAYWRIGHT_PATH 指向已有 Playwright。修改分享图时先运行 `node tests/share-images.cjs`，检查中英文断行和图文边距。
- 执行 `bun test tests/server.test.mjs tests/seo.test.mjs`。运行 `bun server.mjs` 后另开终端执行 `node tests/landing.cjs` 和 `node tests/language.cjs`。检查 320、390 和 1440 像素宽度的页面与语言切换。
- 上线后关闭 JavaScript，沿首页、文章、资料库和应用链接逐一访问。检查 HTTP 状态、正文、语言、JSON-LD、图片尺寸和分享预览。核对 [.org 抓取规则](https://openclubspace.org/robots.txt)与 [.app 抓取规则](https://openclubspace.app/robots.txt)。
- 在相同网络、同一视口用新浏览器上下文冷启动三次。记录页面请求数、压缩传输量、首次内容绘制和进房按钮可用时间的中位数。新增字体、脚本或首屏图片要说明收益。

## 如何判断下一篇文章写什么？

- 首先写社区接入实操，演示如何从论坛链接到语音房、如何自建及如何更换邀请流程。其次写同一 Wi-Fi 下的手机延迟排查，区分起音估算和实际扬声器延迟。之后用可复现的实验讨论备用中继、签收和网络限制。
- 维护者在取得相应站点权限后，分别在 [Search Console](https://search.google.com/search-console) 查看站点地图、网址检查和索引结果。上线、提交、抓取、收录分别记录，不能互相替代。
- 每 28 天按域名、语言和查询主题比较展示、点击、点击率与上一周期的差异。先修复抓取和索引错误。若有展示但点击少，检查标题与搜索问题是否一致。若读者反复询问同一操作，优先补充示例。只使用汇总数据，避免记录个人房间活动。

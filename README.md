# OpenClubSpace

[资料库](https://openclubspace.org/zh/resources/) · [Resources](https://openclubspace.org/resources/) · [SEO 策略和发布检查](SEO.md) · [Open Graph 分享图](https://openclubspace.org/zh/resources/#open-graph) · [中文技术文章](https://openclubspace.org/zh/how-it-works/) · [WebRTC deep dive](https://openclubspace.org/how-it-works/)

OpenClubSpace is an open-source alternative to Clubhouse and X Spaces. Browsers send and mix voice over WebRTC without an audio server. A small Bun server serves the site and handles signaling. Choose the [MIT or Apache 2.0 license](LICENSE).

Share a room link with your community, or fork this repository and adapt the interface and invite flow. Run `bun server.mjs` and open [localhost](http://127.0.0.1:36789). The [public lounge](https://openclubspace.app/#lobby) has ten seats and no host.

[English](https://openclubspace.org/) · [中文主页](https://openclubspace.org/zh/) · [启动应用](https://openclubspace.app/) · [初版视觉稿（原名 Earshot）](Earshot.html) · [离线仿真](lab/README.md)

## 和朋友试一次语音房

页面首次打开时，浏览器语言为中文的用户看到中文，其他用户看到英文。点击右上角的地球图标旁的语言名称可以切换。浏览器会记住选择。切换语言不会打断通话，也不会翻译昵称和主题。

点击「直接进公共厅」或打开[公共语音厅](https://openclubspace.app/#lobby)。无需创建房间、邀请或房主。昵称可留空。十人均直接上台，默认静音。点别人的头像可在本机静音。公共厅采用临时身份，所有人离开后，同一链接仍可用。公开链接允许陌生人加入。对等连接可能向其他人暴露 IP 地址。

邀请房按以下步骤使用。

1. 用 Safari、Chrome 或 Firefox 打开网页。输入昵称与主题，创建房间。开麦需要单独点击并授权。手机请保持网页在前台。
2. 点右上角「分享房间」，私发邀请给朋友。朋友点链接填昵称即可听。每间房最多 16 人，台上共 10 席，含房主与联席主持。建议先用 3 至 5 台设备，佩戴耳机。
3. 听众可举手。房主和联席主持可点头像或「举手申请」邀请。听众点接受后仍保持静音，须自己开麦。房主可将嘉宾设为联席主持。房主掉线，在线联席主持依次接替。所有主持都离线时，在线嘉宾继续通话、混音，房间暂停新邀请。
4. 点「收听设置」允许转发，或在无声时恢复播放。点头像可关注。各角色内部本人优先。嘉宾按房主、联席主持关注排序，听众再考虑嘉宾关注。同级按加入顺序。关注关系只在站内生效。台上成员会向房间同步对在场成员的关注。
5. 请保存邀请链接。原浏览器用同一链接重新进房可以恢复身份。清除网站数据、无痕窗口关闭或换设备可能丢失身份。掉线保留席位，普通嘉宾可主动下台。原房主不在线时，联席主持不会自动获得所有权。

## 查看语音延迟

双方上台并打开「调试」。调试浮层显示 Ping 和语音延迟。「详情」可查看音频路径、缓冲和丢包。安静一两秒，再轮流说短句。接收方在说话人头像右上角看到延迟，发送方看「对方听到我」。双方自动校时，用各自网页检测到的起音做配对。「预计出声」加上浏览器报告的输出延迟。设备不支持时只显示「到达网页」。数字不含麦克风采集前的延迟。背景声、回声和重叠说话可能影响配对。

Ping 表示往返时间。路径估算取半程往返加接收缓冲。两者都不会替代头像读数。听众只收到一路混音，调试面板单列混音成包至预计播放的时间。调试通过 WebRTC 交换测时数据。邀请房嘉宾可另选「向房主共享延迟读数」。关闭调试即停止共享。站点不收集读数或录音。

## 音频与权限

- 单个 Bun 进程提供网站和短期 WebSocket 信令。浏览器自己持有私钥，签署邀请、台上变动、混音包和收件回执。站点不保存音频或房间数据库。角色变更在本地缓存，重连时合并。分区期间可能短时不一致，签名不能证明历史完整。
- 台上通过原生 WebRTC 双向传音。混音者把台上音频合为 16 kHz 单声道，每 100 毫秒签发一包，听众留约 300 毫秒缓冲。音频经 DataChannel 传送，试用编码每路约 171 kbps，另有签名和协议开销。
- 混音者优先发给最多两个自愿转发的听众。缺少转发或回执时，混音者补发。接收者去重后为首份可播包签收，局部评分限制同分支影响。听众可能向混音者披露转发关系。签名不排除串通。试用版只用一层听众转发，控制连接数量仍随房间人数平方增长。
- 链接可转发，持有人可进入。只邀请可信朋友。参与者可能看到彼此的 IP 地址，任何听众都可能另行录音。站点限制连接数、消息大小和频率，无法抵挡所有恶意流量。WebRTC 使用 Cloudflare、Google 的 STUN，未提供 TURN。网络限制可能导致部分用户连不上。网页版没有对万人规模、跨境延迟、锁屏持续播放作出保证。

## 开发与复测

Bun 1.3.12 可直接运行，无需安装运行依赖。使用 `bun server.mjs`，打开 http://127.0.0.1:36789 。部署时设置 PORT，并在外层终止 HTTPS，保留原 Host、Origin 和 WebSocket 升级。使用单副本，Dockerfile 只打包 server.mjs、project-pages.mjs 与 public/。线上 .com 永久跳转到 .org，.app 提供语音应用。

官网在启动时渲染英文 `/` 和中文 `/zh/`。本地用 `/project.html` 和 `/project-zh.html` 预览。官网与应用共用 [base.css](public/base.css)、本地像素字库和 [唱片店插画](public/lounge.webp)。[头像图集](public/faces.webp)按 7 列 4 行排列，头像编号从左上角的 0 开始。更新页面插图或文案后，用 `node tests/share-images.cjs` 重新生成七张 1200 × 630 的分享图。资料库位于 `/resources/` 和 `/zh/resources/`，技术文章位于 `/how-it-works/` 和 `/zh/how-it-works/`。容器构建时使用 Bun 合并浏览器入口，独立保留音频工作线程。

```sh
node --test tests/{audio,broadcast,control,diagnostics,rtc-stats,score,ticket}.test.mjs
bun test tests/server.test.mjs tests/seo.test.mjs
node tests/landing.cjs http://127.0.0.1:36789
node tests/lobby.cjs http://127.0.0.1:36789
node tests/debug.cjs http://127.0.0.1:36789
node tests/onset.cjs http://127.0.0.1:36789
node tests/language.cjs http://127.0.0.1:36789
node tests/friends.cjs http://127.0.0.1:36789
node tests/friends.cjs http://127.0.0.1:36789 indirect
node tests/friends.cjs http://127.0.0.1:36789 full
node tests/friends.cjs http://127.0.0.1:36789 hot
```

浏览器测试需已安装 Playwright 与 Chromium，也可用 PLAYWRIGHT_PATH 指向安装目录。测试使用合成麦克风。默认四个浏览器会话，indirect 隔断听众与房主的直接协商，full 在十人同时开麦之后让九人静音，再接入一名听众。hot 在全部十路麦克风开启时接入听众，对本机资源要求高。仿真与网页版的编码和转发策略不同，不能混用结果。

## 开源许可 / License

使用者可以任选 [MIT 许可证](LICENSE-MIT) 或 [Apache 许可证 2.0](LICENSE-APACHE)。[许可声明](LICENSE)采用 SPDX 表达式 `MIT OR Apache-2.0`。

OpenClubSpace is dual-licensed under the [MIT License](LICENSE-MIT) or the [Apache License, Version 2.0](LICENSE-APACHE), at your option.

The [Clubhouse waving hand](https://static-assets.clubhouseapi.com/static/img/img_hand_wave.3454a59f2b06.svg) identifies Clubhouse in the comparison. The project licenses exclude that third-party mark.

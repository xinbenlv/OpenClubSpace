# OpenClubSpace

[资料库](https://openclubspace.org/zh/resources/) · [Resources](https://openclubspace.org/resources/) · [SEO 策略和发布检查](SEO.md) · [Open Graph 分享图](https://openclubspace.org/zh/resources/#open-graph) · [中文技术文章](https://openclubspace.org/zh/how-it-works/) · [WebRTC deep dive](https://openclubspace.org/how-it-works/)

OpenClubSpace is an open-source alternative to Clubhouse and X Spaces. Browsers send and mix voice over WebRTC without an audio server. A small Bun server serves the site and handles signaling. Choose the [MIT or Apache 2.0 license](LICENSE).

Share a room link with your community, or fork this repository and adapt the interface and invite flow. Run `bun server.mjs` and open [localhost](http://127.0.0.1:36789). The [public lounge](https://openclubspace.app/#lobby) has ten seats and no host.

[English](https://openclubspace.org/) · [中文主页](https://openclubspace.org/zh/) · [启动应用](https://openclubspace.app/) · [初版视觉稿（原名 Earshot）](Earshot.html) · [离线仿真](lab/README.md)

## 和朋友试一次语音房

页面初次跟随浏览器语言和明暗偏好。右上角可切换中文、英文和深浅色，通话不会中断。点自己的头像可改昵称或从 28 张漫画头像中选择，无需上传。底栏笑脸给自己发表情，点台上头像可给发言人送表情。多人发言时，每位发言人的头像旁都会出现小忍者。系统开启减少动态效果后改为静态提示。

点「直接进公共厅」或打开[公共语音厅](https://openclubspace.app/#lobby)。十席，无房主，昵称可留空，默认静音。点头像可在本机静音或关注。公开厅允许陌生人加入，其他人可认出回访者。公开厅的关注列表只在本机可见。

邀请房按以下步骤使用。

1. 用 Safari、Chrome 或 Firefox 打开网页。输入昵称与主题，创建房间。开麦需要单独点击并授权。手机请保持网页在前台。
2. 点右上角「分享房间」，私发邀请给朋友。朋友点链接填昵称即可听。每间房最多 16 人，台上共 10 席，含房主与联席主持。建议先用 3 至 5 台设备，佩戴耳机。
3. 听众可举手。房主和联席主持可点头像或「举手申请」邀请。听众点接受后仍保持静音，须自己开麦。房主可将嘉宾设为联席主持。房主掉线，在线联席主持依次接替。所有主持都离线时，在线嘉宾继续通话、混音，房间暂停新邀请。
4. 点「收听设置」允许转发或恢复播放。点头像可关注。邀请房内，台上成员会向房间同步对在场成员的关注，用于同角色内的排序。关注不授予上台或管理权限。
5. 请保存邀请链接。原浏览器可凭链接重返房间。掉线保留席位，普通嘉宾可主动下台。联席主持不会自动获得所有权。

浏览器先查本机 IndexedDB，首次使用时才由 Web Crypto 生成不可导出的 ECDSA P-256 签名私钥。公开厅与邀请房使用不同密钥。浏览器在本机签名，向对方提供公钥和签名。名片显示简短公钥指纹，关注按完整公钥匹配，同名或改名不影响判断。指纹无法证明真实姓名。清除网站数据、关闭无痕窗口或换设备可能丢失身份与房主权限。无法保存时页面会提示临时身份。

## 手机上已有身份，怎样在电脑上使用？

1. 在新设备打开 [OpenClubSpace](https://openclubspace.app/)，点「关联设备」。用原设备扫码，在存有身份的浏览器里打开。二维码五分钟有效。两端也可以直接传递关联链接。
2. 只扫描自己面前的设备。两端的六位数字一致时，在原设备点「授权」。核对邀请房身份指纹后，在新设备确认。网络不通时，原设备可复制授权凭证，新设备可在「无法扫码或自动连接？」里粘贴。配对页不申请麦克风或摄像头权限。
3. 关联后两台设备可独立进房。进入同一间房时后加入的设备接替原连接，麦克风默认关闭。新设备可以点「已关联」切回本机身份。切换保留两份身份，不能撤销授权。

每台设备独立生成两把不可导出的签名私钥。原设备分别签署新设备的两把公钥。房间按原身份验证授权和操作签名。自动配对沿用临时信令和 WebRTC 数据通道。手动配对不依赖信令。配对时复制昵称、头像编号，之后的资料和关注列表各自在本机保存。其他人对原身份的关注仍有效。

每个浏览器保留一个关联身份。只有原设备可授予新设备长期权限，包括主持权限。当前不支持撤销或丢失恢复。旧版网页需要刷新才能识别关联设备的签名。

## 查看语音延迟

双方上台并打开「调试」。调试浮层显示 Ping 和语音延迟。「详情」可查看音频路径、缓冲和丢包。安静一两秒，再轮流说短句。接收方在说话人头像右上角看到延迟，发送方看「对方听到我」。双方自动校时，用各自网页检测到的起音做配对。「预计出声」加上浏览器报告的输出延迟。设备不支持时只显示「到达网页」。数字不含麦克风采集前的延迟。背景声、回声和重叠说话可能影响配对。

Ping 表示往返时间。路径估算取半程往返加接收缓冲。两者都不会替代头像读数。听众只收到一路混音，调试面板单列混音成包至预计播放的时间。调试通过 WebRTC 交换测时数据。邀请房嘉宾可另选「向房主共享延迟读数」。关闭调试即停止共享。站点不收集读数或录音。

## 音频与权限

- 单个 Bun 进程提供网站和短期 WebSocket 信令。浏览器签署邀请、台上变动、混音包和收件回执。站点不保存音频或房间数据库。角色变更在本地缓存，重连时合并。分区期间可能短时不一致，签名不能证明历史完整。
- 台上通过原生 WebRTC 双向传音，关闭本机监听。上台时取消排队的听众混音，下台时跳过标有自己的混音包。外放声音仍可能经对方麦克风传回，建议使用耳机。混音者把台上音频合为 16 kHz 单声道，每 100 毫秒签发一包，听众留约 300 毫秒缓冲。音频经 DataChannel 传送，试用编码每路约 171 kbps，另有签名和协议开销。
- 混音者优先发给最多两个自愿转发的听众。缺少转发或回执时，混音者补发。接收者按混音来源、流和序号去重，为首份可播包签收，局部评分限制同分支影响。听众可能向混音者披露转发关系。签名不排除串通。试用版只用一层听众转发，控制连接数量仍随房间人数平方增长。
- 链接可转发，持有人可进入。只邀请可信朋友。参与者可能看到彼此的 IP 地址，任何听众都可能另行录音。站点限制连接数、消息大小和频率，无法抵挡所有恶意流量。WebRTC 使用 Cloudflare、Google 的 STUN，未提供 TURN。网络限制可能导致部分用户连不上。网页版没有对万人规模、跨境延迟、锁屏持续播放作出保证。

## 开发与复测

Bun 1.3.12 可直接运行，无需安装运行依赖。使用 `bun server.mjs`，打开 http://127.0.0.1:36789 。部署时设置 PORT，并在外层终止 HTTPS，保留原 Host、Origin 和 WebSocket 升级。使用单副本，Dockerfile 只打包 server.mjs、project-pages.mjs 与 public/。线上 .com 永久跳转到 .org，.app 提供语音应用。

官网在启动时渲染英文 `/` 和中文 `/zh/`。本地用 `/project.html` 和 `/project-zh.html` 预览。官网与应用共用 [base.css](public/base.css)、[忍者标志](public/icon.svg) 和[屋顶插画](public/lounge.webp)。[头像图集](public/faces.webp)按 7 列 4 行排列，头像编号从左上角的 0 开始。入口只加载选中头像所在行的预览图（avatars-0 至 avatars-3）。更新页面插图或文案后，用 `node tests/share-images.cjs` 重新生成八张 1200 × 630 横图和两张 800 × 800 聊天方图。资料库位于 `/resources/` 和 `/zh/resources/`，技术文章位于 `/how-it-works/` 和 `/zh/how-it-works/`。容器构建时使用 Bun 合并浏览器入口，独立保留音频工作线程。

```sh
node --test tests/{audio,broadcast,control,delegation,diagnostics,pairing,rtc-stats,score,ticket,social}.test.mjs
bun test tests/server.test.mjs tests/seo.test.mjs
node tests/landing.cjs http://127.0.0.1:36789
node tests/lobby.cjs http://127.0.0.1:36789
node tests/identity.cjs http://127.0.0.1:36789
node tests/pair.cjs http://127.0.0.1:36789
node tests/pair-manual.cjs http://127.0.0.1:36789
node tests/social.cjs http://127.0.0.1:36789
node tests/playback.cjs http://127.0.0.1:36789
node tests/debug.cjs http://127.0.0.1:36789
node tests/onset.cjs http://127.0.0.1:36789
node tests/language.cjs http://127.0.0.1:36789
node tests/friends.cjs http://127.0.0.1:36789
node tests/friends.cjs http://127.0.0.1:36789 indirect
node tests/friends.cjs http://127.0.0.1:36789 full
node tests/friends.cjs http://127.0.0.1:36789 hot
```

浏览器测试需已安装 Playwright 与 Chromium，也可用 PLAYWRIGHT_PATH 指向安装目录。配对测试另用 jsQR 1.4.0 解码浏览器实际画布，可通过 JSQR_PATH 指定。页面只在生成二维码时加载本地 [qr 0.6.0](public/qr.mjs)，文件含许可及生成步骤。请在本机空房测试。playback 用合成麦克风测量实际音频输出，检查自声和重复播放。friends 默认四个浏览器会话，indirect 隔断听众与房主的直接协商，full 在十人同时开麦之后让九人静音，再接入一名听众。hot 在全部十路麦克风开启时接入听众，对本机资源要求高。仿真与网页版的编码和转发策略不同，不能混用结果。

## 开源许可 / License

使用者可以任选 [MIT 许可证](LICENSE-MIT) 或 [Apache 许可证 2.0](LICENSE-APACHE)。[许可声明](LICENSE)采用 SPDX 表达式 `MIT OR Apache-2.0`。

OpenClubSpace is dual-licensed under the [MIT License](LICENSE-MIT) or the [Apache License, Version 2.0](LICENSE-APACHE), at your option.

The [Clubhouse waving hand](https://static-assets.clubhouseapi.com/static/img/img_hand_wave.3454a59f2b06.svg) identifies Clubhouse in the comparison. The project licenses exclude that third-party mark.

# 公开证据能支持哪些结论？

**十人音频全互连已有原型。** [MIT GroupLoop 第 3 页](https://resenv.media.mit.edu/pubs/papers/GroupLoop_NIME_2015.pdf#page=3)报告十名用户全互连时没有观察到性能下降。作者没有给出跨运营商手机的十人口到耳延迟分布。[KTH 的早期实验](https://www.kth.se/social/files/56143db5f2765422ae79942c/WebRTC.pdf#page=11)使用两台电脑、多标签和低配笔记本，七个参与者时 CPU 满载。两项测试不能给出现代手机的容量保证。

**十人连麦的两秒限制适合做警戒线。** [ITU-T G.114](https://www.itu.int/dms_pubrec/itu-t/rec/g/T-REC-G.114-200305-P%21%21SUM-HTM-E.htm)对一般网络规划建议单向延迟不超过 400 ms，交互任务对更短延迟也可能敏感。仿真比较 400 ms 和两秒两档截止时间。[Opus RTP 规范](https://www.rfc-editor.org/rfc/rfc7587.html#section-3.1.1)给出 20 ms 帧时的语音码率参考区间。仿真只借用码率，不运行编解码器。

**多树转发和交叉补包有现场先例。** [Stanford SPPM 机制](https://web.stanford.edu/~bgirod/pdfs/BaccichetPacketVideo2007.pdf#page=3)用互补分发树交替传包。[现场报告](https://web.stanford.edu/~bgirod/pdfs/Noh_PV2009.pdf#page=3)采用八棵树，作者报告传输延迟低于五秒。系统还用了浏览器插件、会话管理器和专用超级节点。论文无法证明纯网页、无专用转发者时万人达标。

**浏览器协作分发已有生产实践。** [PeerTube 官方压测](https://joinpeertube.org/news/stress-test-2023)用 1,000 个 Chrome 和独立公网 IPv6，常规直播约 30 秒延迟，HTTP 源继续供流。[Microsoft eCDN](https://learn.microsoft.com/en-us/ecdn/technical-documentation/technical-overview)利用 WebRTC 数据通道交换资源，并结合后端发现与 HTTP。两者都保留了外部服务。

**不同网络的实证有边界。** [印度 fybrrStream 论文第 7 页](https://arxiv.org/pdf/2105.07558#page=7)记录 56 名参与者和一个源，覆盖 3G、4G、Wi-Fi 与有线网络，直连失败时使用校方 TURN。加入到收流的时间与口到耳时间不同。没有证据可据此标定中国或印度的直连率。

**应用中继和网络中继职责不同。** 一位参与者可以通过已经可达的两条连接转发数据。若某人无法连接任何参与者，就需要更换可用传输或借助能触达双方的节点。[WebRTC 传输规范](https://www.rfc-editor.org/rfc/rfc8835.html#section-3.4)描述了 ICE、TURN、不同地址族及 UDP 受限时的选择。TURN 会承载音频流量。交换信令、STUN 地址发现和媒体转发应分别计量。

这些来源给出机制、实验先例和限制。仿真的丢包、上传、网络分布、志愿比例、故障时长均为假设值。实验没有复现任何论文的全部协议。

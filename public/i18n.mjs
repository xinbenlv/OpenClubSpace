// Only interface text belongs here. People choose their own names and room topics.
const copy = {
  language: ['语言','Language'],
  home: ['网页语音房','Voice rooms'],
  help: ['如何加入房间？','How to join'],
  helpLink: ['请朋友在房间里点击「分享房间」，把邀请链接私发给你。打开链接，填好昵称，就能进入收听。','Ask a friend to select “Share room” and send you the link privately. Open the link and enter a nickname to listen.'],
  helpMic: ['收听无需登录。上台后，你可以自行打开麦克风。','No account needed. If you join the stage, you decide when to turn on your mic.'],
  invitation: ['语音房邀请','Room invitation'],
  welcome: ['开个房间，聊聊吧。','Start a conversation.'],
  invited: ['朋友邀请你来听听','You’re invited'],
  description: ['把链接发给朋友，打开网页就能一起说话。','Share a link and talk with friends right in your browser.'],
  joinHint: ['无需登录，收听时不会打开麦克风。','No sign-in needed. Your mic stays off while you listen.'],
  create: ['创建房间','Create room'],
  join: ['加入房间','Join room'],
  listen: ['进入收听','Join as listener'],
  chooseAvatar: ['选择头像','Choose an avatar'],
  nickname: ['昵称','Nickname'],
  nicknameHint: ['怎么称呼？','Your name'],
  shuffle: ['换头像','Shuffle'],
  avatar: ['头像','Avatar'],
  topic: ['房间主题','Room topic'],
  topicHint: ['今天聊点什么？','What’s on your mind?'],
  privacy: ['对等连接可能向其他参与者暴露 IP 地址。请勿公开邀请链接。','Other participants may see your IP address. Keep the invite link private.'],
  required: ['请填写内容','Please fill in this field.'],
  stageInvite: ['主持人邀请你上台','You’re invited to speak'],
  decline: ['暂不上台','Not now'],
  accept: ['接受邀请','Accept'],
  stage: ['台上','On stage'],
  listeners: ['听众','Listeners'],
  search: ['查找听众','Find a listener'],
  searchHint: ['搜索昵称','Search by name'],
  searchLabel: ['搜索听众昵称','Search listeners by name'],
  viewAll: ['查看全部听众','View all listeners'],
  noListeners: ['还没有听众','No listeners yet'],
  inviteFriends: ['邀请朋友','Invite friends'],
  exit: ['离开','Leave'],
  close: ['关闭','Close'],
  owner: ['房主','Host'],
  cohost: ['联席主持','Co-host'],
  speaker: ['嘉宾','Speaker'],
  listener: ['听众','Listener'],
  self: ['我','You'],
  speaking: ['正在说话','Speaking'],
  muted: ['已静音','Muted'],
  raised: ['已举手','Hand raised'],
  mixing: ['正在混音','Mixing audio'],
  stepDown: ['回到听众席','Step down'],
  network: ['连接与播放','Audio & connection'],
  following: ['已关注','Following'],
  follow: ['关注','Follow'],
  grant: ['设为联席主持','Make co-host'],
  revoke: ['取消联席主持','Remove as co-host'],
  remove: ['请回听众席','Move to audience'],
  sent: ['已邀请','Invited'],
  fullStage: ['台上已满','Stage full'],
  invite: ['邀请上台','Invite to speak'],
  relayHint: ['转发可帮助其他听众收听，会使用额外的上传流量和电量。','Relaying helps others hear the room. It uses extra upload bandwidth and battery.'],
  relayOff: ['停止转发','Stop relaying'],
  relayOn: ['允许转发音频','Relay audio'],
  left: ['对方已离开房间','This person has left the room.'],
  profile: ['个人名片','Profile'],
  resume: ['恢复播放','Resume audio'],
  connectionHint: ['每房最多 16 人，台上共 10 席。手机请保持网页在前台。通话不畅时可切换网络。','Up to 16 people can join, with 10 on stage. On mobile, keep this tab open. If audio cuts out, try another network.'],
  hands: ['举手申请','Requests'],
  noHands: ['还没有人举手。','No hands raised yet.'],
  more: ['显示更多','Show more'],
  noResults: ['没有找到听众。','No listeners found.'],
  share: ['分享房间','Share room'],
  myProfile: ['我的名片','My profile'],
  relaying: ['允许转发','Relaying'],
  settings: ['收听设置','Audio'],
  micOff: ['麦克风已关闭','Mic off'],
  micOn: ['麦克风已打开','Mic on'],
  lower: ['取消举手','Lower hand'],
  raise: ['举手发言','Raise hand'],
  unmute: ['打开麦克风','Unmute'],
  mute: ['静音','Mute'],
  badLink: ['邀请链接不完整或签名无效，请朋友重新分享。','This invite link is invalid. Ask your friend to share it again.'],
  noStorage: ['浏览器无法保存身份。刷新页面将失去当前身份。','Your browser can’t save your identity. Reloading will reset it.'],
  unsupported: ['请用新版 Safari、Chrome 或 Firefox 打开 HTTPS 链接。','Open the HTTPS link in a recent version of Safari, Chrome, or Firefox.'],
  invalidTitle: ['请输入 1 至 40 个字符的房间标题','Enter a room topic of 1 to 40 characters.'],
  joinFailed: ['无法进入房间，请用新版浏览器重试。','Couldn’t join. Try again in an up-to-date browser.'],
  copied: ['邀请链接已复制，请私发给朋友。','Invite link copied. Share it privately.'],
  copyLink: ['复制邀请链接，私发给朋友','Copy this invite link and share it privately'],
  connecting: ['正在连接','Connecting…'],
  micLost: ['麦克风已断开。','Your microphone disconnected.'],
  micUnavailable: ['无法打开麦克风。请检查浏览器权限和输入设备后重试。','Couldn’t turn on your mic. Check your browser permissions and input device.'],
  indirect: ['正在通过听众转发收听','Listening via relay'],
  signaling: ['正在连接信令','Connecting…'],
  partial: ['部分直连失败 · 可尝试切换网络','Some connections failed. Try another network.'],
  connectingPeers: ['正在连接朋友','Connecting to peers…'],
  waitingHost: ['等候主持人加入','Waiting for host'],
  hostAway: ['主持人暂离 · 暂停上台','Host away · Invites paused'],
  waitingAudio: ['正在等待音频','Waiting for audio'],
  live: ['房间进行中','Live'],
  resuming: ['已请求恢复播放。','Resuming audio…'],
  hostOffline: ['主持人已离线，请等候主持人回来。','Please wait for the host to return.'],
  onStage: ['已上台。准备好后请打开麦克风。','You’re on stage. Unmute when ready.'],
  inviteSent: ['已发送上台邀请。','Invitation sent.'],
  changed: ['房间状态已变化，请检查权限或剩余麦位后重试。','The room changed. Check your permissions and available seats, then try again.'],
  duplicate: ['同一身份已在另一个页面加入。','You joined this room in another tab.'],
  roomFull: ['房间人数已达 16 人。','This room is full (16 people).']
}

const key = 'earshot.language'
function initialLanguage() {
  try {
    const saved = localStorage.getItem(key)
    if (saved === 'zh' || saved === 'en') return saved
  } catch {}
  return /^zh\b/i.test(navigator.language) ? 'zh' : 'en'
}
export let language = initialLanguage()
export function setLanguage(next) {
  if (next !== 'zh' && next !== 'en') return
  language = next
  try { localStorage.setItem(key, next) } catch {}
}
export const t = key => copy[key][language === 'zh' ? 0 : 1]
export const connectionsLabel = n => language === 'zh' ? '直连 '+n+' 人' : n+(n===1 ? ' direct link' : ' direct links')
export const speakingLabel = names => language === 'zh'
  ? names.join('、')+' 正在说话'
  : names.join(', ')+(names.length === 1 ? ' is speaking' : ' are speaking')

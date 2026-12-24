export const KeyAudienceEnabled = 'audienceEnabled'
export const KeyAudienceRevision = 'audienceRevision'
export const KeyRewindEnabled = 'rewindEnabled'
export const KeyRewindNav = 'rewindNav'
export const KeyRewindOcr = 'rewindOcr'
export const KeyRewindFilter = 'rewindFilter'
export const KeyRewindRevision = 'rewindRevision'
export const KeyRewindOcrState = 'rewindOcrState'
// Individual key exports (matching original storage-keys.js)
export const KeyExtensionStatus = 'extensionStatus'
export const KeyUiLanguage = 'uiLanguage' // 界面语言：auto（跟随浏览器）/ zh-CN / en
export const KeyListsButton = 'listsButton'
export const KeyCommunitiesButton = 'communitiesButton'
export const KeyTopicsButton = 'topicsButton'
export const KeyXPremiumButton = 'xPremiumButton'
export const KeyVerifiedOrgsButton = 'verifiedOrgsButton'

export const KeyGrokButton = 'grokButton'

export const KeyTimelineWidth = 'timelineWidth'
export const KeyHomeButton = 'homeButton'
export const KeyExploreButton = 'exploreButton'
export const KeyNotificationsButton = 'notificationsButton'
export const KeyMessagesButton = 'messagesButton'
export const KeyCallsButton = 'callsButton'
export const KeyBookmarksButton = 'bookmarksButton'
export const KeyJobsButton = 'jobsButton'
export const KeyArticlesButton = 'articles'
export const KeyProfileButton = 'profileButton'
// 新版 X（x-web）已把创作者工作室放回左侧主导航栏
export const KeyCreatorStudioButton = 'creatorStudioButton'
export const KeyChatMoneyButton = 'chatMoneyButton'
export const KeyMoreMenuButton = 'moreMenuButton'
// X 没放进左侧导航栏的两个页面，入口由插件添加：Radar（/i/radar）和创作者工作室里的「灵感」
export const KeyRadarButton = 'radarButton'
export const KeyInspirationButton = 'inspirationButton'
export const KeyNavigationButtonsLabels = 'navigationButtonsLabels'
export const KeyNavigationWidth = 'navigationWidth' // 左侧导航栏宽度（px），显示导航文字时生效
export const KeyTweetButton = 'tweetButton'
export const KeySidebarColumn = 'sidebarColumn'
export const KeyHighlightNonFollowers = 'highlightNonFollowers'
export const KeyArticleToc = 'articleToc'
export const KeyArticleTopStats = 'articleTopStats'
export const KeySearchDefaultLatest = 'searchDefaultLatest' // 新搜索打开「最新」标签
export const KeySearchFilterBar = 'searchFilterBar' // 搜索结果页标签下的筛选条
export const KeySearchAskGrok = 'searchAskGrok' // 搜索框下拉里的「问 Grok」
export const KeySearchEnterGrok = 'searchEnterGrok' // 在搜索框按回车时问 Grok
export const KeySearchAiQuery = 'searchAiQuery' // 搜索框下拉里的「用 AI 转成搜索语法」
export const KeyOwnPostAutoSync = 'ownPostAutoSync'
export const KeyComposerMediaGrid = 'composerMediaGrid' // 发帖框多图两列排版 + 拖动排序
export const KeyMentionByName = 'mentionByName' // 发帖框 @ 后输入名字，查出账号后换成 @用户名
export const KeySelectionDraft = 'selectionDraft' // 网页上选中文字后，右键菜单「存为 X 草稿」
export const KeyCreateDraftQueryId = 'createDraftQueryId' // X 新建草稿的接口编号，X 页面里抓到的
export const KeyScheduledPanorama = 'scheduledPanorama'
export const KeyScheduledSidebar = 'scheduledSidebar' // 右侧栏搜索框下的排期面板
export const KeyScheduledSidebarCollapsed = 'scheduledSidebarCollapsed' // 右侧栏排期面板是否收起（'on' = 收起），属于数据，不是设置项
export const KeyRadarWidth = 'radarWidth'
export const KeyUserFollowerCount = 'userFollowerCount' // 'all' | 'list' | 'off'
export const KeyViewCount = 'viewCount' // 推文底部补回曝光数显示
export const KeyBookmarkCount = 'bookmarkCount' // 书签按钮旁显示收藏数
export const KeyMediaDownload = 'mediaDownload' // 分享菜单中的媒体下载选项

// Reply assistant storage keys
export const KeyJumpToReplies = 'jumpToReplies'
export const KeyJumpRepliesPosition = 'jumpRepliesPosition' // 直达回复胶囊被拖动后的位置 { right, bottom }，属于数据，不是设置项
export const KeySortRepliesByTime = 'sortRepliesByTime'
export const KeyRepliesSortOrder = 'repliesSortOrder' // 'default' | 'newest' | 'oldest'
export const KeyAutoLikeOnReply = 'autoLikeOnReply'

// Quick interaction storage keys
export const KeyNotificationCardsEnabled = 'notificationCardsEnabled'
export const KeyNotificationCardsView = 'notificationCardsView'
export const KeyNotificationCardsOnlyReplies = 'notificationCardsOnlyReplies'
export const KeyNotificationCardsOnlyUnread = 'notificationCardsOnlyUnread'

export const KeyQuickInteraction = 'quickInteraction'
export const KeyQuickInteractionDock = 'quickInteractionDock'

// Favorite bloggers
export const KeyFavoriteBloggersEnabled = 'favoriteBloggersEnabled'
export const KeyFavoriteBloggersNavEnabled = 'favoriteBloggersNavEnabled'
export const KeyFavoriteBloggers = 'favoriteBloggers'

// Quick List storage keys
export const KeyQuickListAdderEnabled = 'quickListAdderEnabled'
export const KeyQuickListNavEnabled = 'quickListNavEnabled'
export const KeyQuickListNavPosition = 'quickListNavPosition' // 'top' | 'sidebar'
export const KeyQuickLists = 'quickLists'

// Spam filter storage keys
export const KeySpamFilterEnabled = 'spamFilterEnabled'
export const KeySpamThreshold = 'spamThreshold'
export const KeySpamDebugMode = 'spamDebugMode'
export const KeySpamRulesEnabled = 'spamRulesEnabled' // per-rule toggles
export const KeySpamKeywordList = 'spamKeywordList' // user-defined marketing keywords
export const KeySpamWhitelist = 'spamWhitelist' // @user
export const KeySpamBlacklist = 'spamBlacklist' // @user
export const KeySpamLog = 'spamLog' // recent intercepts
export const KeySpamStats = 'spamStats' // aggregated daily stats
// 回复区 AI 打分（方案见 docs/plans/ai-reply-scoring.md）
export const KeySpamAiEnabled = 'spamAiEnabled'
export const KeySpamAiAutoScope = 'spamAiAutoScope' // 自动判断范围：own（只我的帖子）/ all（所有对话页）/ off（不自动）
export const KeySpamAiThreshold = 'spamAiThreshold' // AI 嫌疑分达到这个值折叠（0–100）
export const KeySpamAiModel = 'spamAiModel' // 打分用的模型；留空用公共默认模型
export const KeySpamAiDailyLimit = 'spamAiDailyLimit' // 每天自动判断的条数上限
export const KeySpamAiUsage = 'spamAiUsage' // 当天的判断条数统计（后台写）
export const KeySpamAiBotAccounts = 'spamAiBotAccounts' // 标过「机器人」的账号（小写用户名数组，后台写），这些账号的回复直接折叠
export const KeyPopupActiveTab = 'popupActiveTab' // last active tab

// Stat ratio storage keys
export const KeyCreatorRewardsStats = 'creatorRewardsStats'
export const KeyCreatorRewardsPageState = 'creatorRewardsPageState' // 进度页 / 申请页，与真实曝光读数分开保存
export const KeyCreatorRewardsPayoutHistory = 'creatorRewardsPayoutHistory' // 按 X 账号保存累计发放金额的变化
export const KeyCreatorRewardsHistory = 'creatorRewardsHistory' // 奖励计划 90 天累计曝光的每日记录
export const KeyImpressionsDaily = 'impressionsDaily' // 账号分析的每日整体 / 蓝 V 曝光
export const KeyAccountOverviewQueryId = 'accountOverviewQueryId' // 账号分析接口编号，X 页面里抓到的
export const KeyCreatorRewardsCollapsed = 'creatorRewardsCollapsed' // 弹窗里奖励计划看板是否收起（'on' = 收起），属于数据，不是设置项
export const KeyStatRatioTargetHandle = 'statRatioTargetHandle'
export const KeyStatRatioEnabled = 'statRatioEnabled'
export const KeyProfileActivityStats = 'profileActivityStats'
export const KeyScheduledPostsCache = 'scheduledPostsCache'

// Viral Tweet Radar storage keys
export const KeyViralRadarEnabled = 'viralRadarEnabled'
export const KeyViralPotentialThreshold = 'viralPotentialThreshold'
export const KeyViralViralThreshold = 'viralViralThreshold'
export const KeyViralShowNormalBadge = 'viralShowNormalBadge'
export const KeyViralEnableHighlight = 'viralEnableHighlight'
export const KeyViralHighlightStyle = 'viralHighlightStyle' // 'border' | 'background' | 'both' | 'none'
export const KeyViralShowLevels = 'viralShowLevels' // comma-separated: normal,potential,viral
export const KeyViralShowBadge = 'viralShowBadge' // 'on' | 'off'：是否展示标签

// Tweet filter storage keys
export const KeyTweetFilterEnabled = 'tweetFilterEnabled'
export const KeyTweetFilterAction = 'tweetFilterAction' // 'collapse' | 'hide'
export const KeyTweetFilterKeywords = 'tweetFilterKeywords'

// Shared AI service (legacy repost URL/key are retained only for migration)
export const KeyAiServiceBaseUrl = 'aiServiceBaseUrl'
export const KeyAiServiceApiKey = 'aiServiceApiKey'
export const KeyAiServiceModel = 'aiServiceModel'
export const KeyAiServiceProfiles = 'aiServiceProfiles' // 各 AI 服务独立保存的 API Key 与模型映射，JSON 字符串

// AI Repost summary storage keys
export const KeyAiRepostEnabled = 'aiRepostEnabled'
export const KeyAiRepostBaseUrl = 'aiRepostBaseUrl'
export const KeyAiRepostApiKey = 'aiRepostApiKey'
export const KeyAiRepostModel = 'aiRepostModel'
export const KeyAiRepostCustomPrompt = 'aiRepostCustomPrompt'
export const KeyAiRepostStylePrompt = 'aiRepostStylePrompt' // 转发风格描述；留空用默认风格
export const KeyAiRepostOptionA = 'aiRepostOptionA' // 第一条草稿类型
export const KeyAiRepostStyles = 'aiRepostStyles' // 自定义风格列表，JSON 字符串
export const KeyAiRepostOptionB = 'aiRepostOptionB' // 第二条草稿类型
export const KeyAiRepostStyleSamples = 'aiRepostStyleSamples' // 自己写过的转发样本，每条之间用单独一行 --- 隔开（单段样本也可只空一行）

// 沉浸式翻译（推文 / 段落 / X 长文双栏对照）
export const KeyTranslateTweetEnabled = 'translateTweetEnabled' // 推文正文下方显示翻译按钮
export const KeyTranslateTweetAuto = 'translateTweetAuto' // 自动翻译外文推文
export const KeyTranslateTweetMode = 'translateTweetMode' // 'bilingual' | 'target-only'
export const KeyTranslateParagraphEnabled = 'translateParagraphEnabled' // 启用页面段落翻译悬浮球
export const KeyTranslateParagraphAuto = 'translateParagraphAuto' // 自动翻译页面外文长段
export const KeyTranslateArticleStudioEnabled = 'translateArticleStudioEnabled' // X 长文顶部显示左右对照入口
export const KeyTranslateTargetLang = 'translateTargetLang' // 'zh-CN' | 'zh-TW' | 'en' | 'ja' | 'ko' | 'es' | 'fr' | 'de'
export const KeyTranslateNativeLang = 'translateNativeLang' // X 长文左右对照母语：'auto'（跟随目标语言）| 'zh-CN' | 'zh-TW' | 'en' | 'ja' | 'ko' | 'es' | 'fr' | 'de'
export const KeyTranslateModel = 'translateModel' // 翻译与字幕分句专用模型；留空跟随公共默认模型

// X 视频双语字幕
export const KeySubtitleEnabled = 'subtitleEnabled' // 启用 X 视频双语字幕
export const KeySubtitleDisplayMode = 'subtitleDisplayMode' // 'bilingual' | 'target-only' | 'source-only'
export const KeySubtitleAutoTranslate = 'subtitleAutoTranslate' // 识别后自动翻译字幕
export const KeySubtitlePreparationMode = 'subtitlePreparationMode' // 'complete' | 'realtime'
export const KeySubtitleFontSize = 'subtitleFontSize' // 14 - 28 (px)
export const KeySubtitleBgOpacity = 'subtitleBgOpacity' // 20 - 100 (%)
export const KeySubtitleSourceLang = 'subtitleSourceLang' // 'auto' | 'en' | 'zh' | 'ja' | 'ko'

// 语音识别服务（ASR）
export const KeyAsrEnabled = 'asrEnabled' // 启用 AI 语音识别
export const KeyAsrProvider = 'asrProvider' // 'groq' | 'openai' | 'openrouter'
export const KeyAsrApiKey = 'asrApiKey' // 语音识别 API Key
export const KeyAsrApiKeyProvider = 'asrApiKeyProvider' // 记录已填写 Key 归属的服务商，切换服务商防误用
export const KeyAsrApiHost = 'asrApiHost' // 自定义 ASR 接口地址（可选）
export const KeyAsrModel = 'asrModel' // 语音识别模型
export const KeyAsrChunkSeconds = 'asrChunkSeconds' // 分块录音时长（秒）

export const allSettingsKeys = [
  KeyAudienceEnabled,
  KeyNotificationCardsEnabled,
  KeyRewindEnabled, KeyRewindNav, KeyRewindOcr,
  KeyExtensionStatus,
  KeyUiLanguage,
  KeyTimelineWidth,
  KeyNavigationButtonsLabels,
  KeyNavigationWidth,
  KeyTweetButton,
  KeyHomeButton,
  KeyExploreButton,
  KeyNotificationsButton,
  KeyMessagesButton,
  KeyCallsButton,
  KeyGrokButton,
  KeyXPremiumButton,
  KeyListsButton,
  KeyBookmarksButton,
  KeyJobsButton,
  KeyCommunitiesButton,
  KeyArticlesButton,
  KeyTopicsButton,
  KeyVerifiedOrgsButton,
  KeyProfileButton,
  KeyCreatorStudioButton,
  KeyChatMoneyButton,
  KeyMoreMenuButton,
  KeyRadarButton,
  KeyInspirationButton,
  KeySpamFilterEnabled,
  KeySpamThreshold,
  KeySpamDebugMode,
  KeySpamRulesEnabled,
  KeySpamKeywordList,
  KeySpamWhitelist,
  KeySpamBlacklist,
  KeySpamAiEnabled,
  KeySpamAiAutoScope,
  KeySpamAiThreshold,
  KeySpamAiModel,
  KeySpamAiDailyLimit,
  KeySidebarColumn,
  KeyStatRatioTargetHandle,
  KeyStatRatioEnabled,
  KeyHighlightNonFollowers,
  KeyViralRadarEnabled,
  KeyViralPotentialThreshold,
  KeyViralViralThreshold,
  KeyViralShowNormalBadge,
  KeyViralEnableHighlight,
  KeyViralHighlightStyle,
  KeyViralShowLevels,
  KeyViralShowBadge,
  KeyArticleToc,
  KeyArticleTopStats,
  KeySearchDefaultLatest,
  KeySearchFilterBar,
  KeySearchAskGrok,
  KeySearchEnterGrok,
  KeySearchAiQuery,
  KeyScheduledPanorama,
  KeyScheduledSidebar,
  KeyOwnPostAutoSync,
  KeyComposerMediaGrid,
  KeyMentionByName,
  KeySelectionDraft,
  KeyRadarWidth,
  KeyTweetFilterEnabled,
  KeyTweetFilterAction,
  KeyTweetFilterKeywords,
  KeyFavoriteBloggersEnabled,
  KeyFavoriteBloggersNavEnabled,
  KeyQuickListAdderEnabled,
  KeyQuickListNavEnabled,
  KeyQuickListNavPosition,
  KeyJumpToReplies,
  KeySortRepliesByTime,
  KeyRepliesSortOrder,
  KeyAutoLikeOnReply,
  KeyQuickInteraction,
  KeyQuickInteractionDock,
  KeyUserFollowerCount,
  KeyViewCount,
  KeyBookmarkCount,
  KeyMediaDownload,
  KeyAiRepostEnabled,
  KeyAiServiceBaseUrl,
  KeyAiServiceApiKey,
  KeyAiServiceModel,
  KeyAiServiceProfiles,
  KeyAiRepostModel,
  KeyAiRepostCustomPrompt,
  KeyAiRepostStylePrompt,
  KeyAiRepostStyleSamples,
  KeyAiRepostOptionA,
  KeyAiRepostOptionB,
  KeyAiRepostStyles,
  KeyTranslateTweetEnabled,
  KeyTranslateTweetAuto,
  KeyTranslateTweetMode,
  KeyTranslateParagraphEnabled,
  KeyTranslateParagraphAuto,
  KeyTranslateArticleStudioEnabled,
  KeyTranslateTargetLang,
  KeyTranslateNativeLang,
  KeyTranslateModel,
  KeySubtitleEnabled,
  KeySubtitleDisplayMode,
  KeySubtitleAutoTranslate,
  KeySubtitlePreparationMode,
  KeySubtitleFontSize,
  KeySubtitleBgOpacity,
  KeySubtitleSourceLang,
  KeyAsrEnabled,
  KeyAsrProvider,
  KeyAsrApiKey,
  KeyAsrApiKeyProvider,
  KeyAsrApiHost,
  KeyAsrModel,
  KeyAsrChunkSeconds,
] as const

export type SettingKey = (typeof allSettingsKeys)[number]

// 触发 tweet filter 重扫的 key 集合
export const TWEET_FILTER_RELEVANT_KEYS = new Set<string>([
  KeyTweetFilterEnabled,
  KeyTweetFilterAction,
  KeyTweetFilterKeywords,
])

// 触发 spam filter 重扫的 key 集合
export const SPAM_RELEVANT_KEYS = new Set<string>([
  KeySpamDebugMode,
  KeySpamFilterEnabled,
  KeySpamThreshold,
  KeySpamKeywordList,
  KeySpamRulesEnabled,
  KeySpamWhitelist,
  KeySpamBlacklist,
  KeySpamAiEnabled,
  KeySpamAiAutoScope,
  KeySpamAiThreshold,
  KeySpamAiModel,
  KeySpamAiDailyLimit,
  KeySpamAiBotAccounts,
  // AI 连接改了以后，因为没配置而暂停的 AI 打分要重新开始
  KeyAiServiceBaseUrl,
  KeyAiServiceApiKey,
  KeyAiServiceModel,
  KeyAiServiceProfiles,
])

// 触发 爆款雷达 重新处理的 key 集合
export const VIRAL_RELEVANT_KEYS = new Set<string>([
  KeyViralRadarEnabled,
  KeyViralPotentialThreshold,
  KeyViralViralThreshold,
  KeyViralShowNormalBadge,
  KeyViralEnableHighlight,
  KeyViralHighlightStyle,
  KeyViralShowLevels,
  KeyViralShowBadge,
])

// 触发沉浸式翻译 / 视频字幕 / X 长文对照配置热重载的 key 集合
export const TRANSLATE_RELEVANT_KEYS = new Set<string>([
  KeyAiServiceBaseUrl,
  KeyAiServiceApiKey,
  KeyAiServiceModel,
  KeyAiServiceProfiles,
  KeyTranslateTweetEnabled,
  KeyTranslateTweetAuto,
  KeyTranslateTweetMode,
  KeyTranslateParagraphEnabled,
  KeyTranslateParagraphAuto,
  KeyTranslateArticleStudioEnabled,
  KeyTranslateTargetLang,
  KeyTranslateNativeLang,
  KeyTranslateModel,
  KeySubtitleEnabled,
  KeySubtitleDisplayMode,
  KeySubtitleAutoTranslate,
  KeySubtitlePreparationMode,
  KeySubtitleFontSize,
  KeySubtitleBgOpacity,
  KeySubtitleSourceLang,
  KeyAsrEnabled,
  KeyAsrProvider,
  KeyAsrApiKey,
  KeyAsrApiKeyProvider,
  KeyAsrApiHost,
  KeyAsrModel,
  KeyAsrChunkSeconds,
])

// 默认关键词（用户可在 options 页面增删）
export const defaultSpamKeywords = [
  '点击主页',
  '主页见',
  '主页有惊喜',
  '查看主页',
  '个人主页',
  '主页获取',
  '主页领取',
  '私信',
  '私信我',
  '联系我',
  '加我',
  '找我',
  '约会',
  '同城',
  '空降',
  '福利',
  '兼职',
  '固炮',
  '寻固炮',
  '打✈️',
  '打飞机',
  '打胶',
  '主页能打',
  '能打✈️',
  '看她主页',
  '看我主页',
  '看主页',
  '比她骚',
  '没她骚',
  '比我骚',
  '没我骚',
  '玩的开',
  '玩得开',
  '不信你看',
  '福不黑',
  '粉不黑',
  '微密圈',
  '反差',
  '无门槛',
  '低门槛',
  '吃瓜',
  '无偿约',
  '选妃',
  '线下选妃',
  '同城上门',
  '同城约',
  'sao货',
  '没人比她sao',
  '没人比我sao',
  '太涩了',
  '真顶不住',
]

// 默认推文过滤关键词（第一阶段重点过滤"说个暴论"及相关表达）
export const defaultTweetFilterKeywords = [
  '说个暴论',
  '发个暴论',
  '提个暴论',
  '分享个暴论',
  '来个暴论',
  '一个暴论',
  '暴论：',
  '暴论:',
  '暴论一下',
]

// 英文界面的默认垃圾词：英文引流号常用的说法。词会先去掉空格和标点再匹配，
// 所以不收太短或去掉标点后会变成纯数字的词（如 18+ 会变成 18）
export const defaultSpamKeywordsEn = [
  'check my bio',
  'link in bio',
  'link in my bio',
  'in my bio',
  'check my profile',
  'see my profile',
  'visit my profile',
  'click my profile',
  'my pinned post',
  'dm me',
  'dm for',
  'send me a dm',
  'message me on',
  'add me on',
  'whatsapp me',
  'telegram me',
  'onlyfans',
  'only fans',
  'nudes',
  'sexting',
  'hookup',
  'hook up tonight',
  'lonely tonight',
  'horny',
  '🔞',
  'free crypto',
  'crypto signals',
  'trading signals',
  'forex signals',
  'claim your reward',
  'claim your airdrop',
  'earn daily',
  'guaranteed profit',
]

// 英文界面的默认推文屏蔽词，对应中文的「说个暴论」
export const defaultTweetFilterKeywordsEn = [
  'hot take',
  'unpopular opinion',
  'controversial take',
  'spicy take',
]

/** 按插件界面语言取默认垃圾词库；locale 由调用方传（本文件不能引用 shared/i18n，会循环引用） */
export function getDefaultSpamKeywords(locale: string): string[] {
  return locale === 'en' ? defaultSpamKeywordsEn : defaultSpamKeywords
}

/** 按插件界面语言取默认推文屏蔽词 */
export function getDefaultTweetFilterKeywords(locale: string): string[] {
  return locale === 'en' ? defaultTweetFilterKeywordsEn : defaultTweetFilterKeywords
}

// 存储里还没有词库时的兜底值是中文；英文界面的新用户在安装时由 shared/spam-migration.ts 写入英文词库
export const defaultPreferences: Record<string, string | number | boolean> = {
  [KeyAudienceEnabled]: 'off',
  [KeyNotificationCardsEnabled]: 'off',
  [KeyRewindEnabled]: 'off',
  [KeyRewindNav]: 'off',
  [KeyRewindOcr]: 'off',
  [KeyExtensionStatus]: 'on',
  [KeyUiLanguage]: 'auto',
  [KeyTimelineWidth]: 700,
  [KeyNavigationButtonsLabels]: 'always',
  [KeyNavigationWidth]: 275,
  [KeyTweetButton]: 'on',
  [KeyHomeButton]: 'on',
  [KeyExploreButton]: 'on',
  [KeyNotificationsButton]: 'on',
  [KeyMessagesButton]: 'on',
  [KeyCallsButton]: 'on',
  [KeyGrokButton]: 'on',
  [KeyXPremiumButton]: 'on',
  [KeyListsButton]: 'off',
  [KeyBookmarksButton]: 'on',
  [KeyJobsButton]: 'on',
  [KeyCommunitiesButton]: 'on',
  [KeyArticlesButton]: 'on',
  [KeyTopicsButton]: 'on',
  [KeyVerifiedOrgsButton]: 'on',
  [KeyProfileButton]: 'on',
  [KeyCreatorStudioButton]: 'on',
  [KeyChatMoneyButton]: 'on',
  [KeyMoreMenuButton]: 'on',
  [KeyRadarButton]: 'off',
  [KeyInspirationButton]: 'off',
  [KeySpamFilterEnabled]: 'on',
  [KeySpamThreshold]: 55,
  [KeySpamDebugMode]: 'off',
  [KeySpamRulesEnabled]: 'marketing_nickname:on,emoji_ratio:on,short_text:on,random_username:on,marketing_keyword:on,pure_emoji:on,decorated_nickname:on,repeated_chars:on,mention_referral:on',
  [KeySpamKeywordList]: defaultSpamKeywords.join('\n'),
  [KeySpamWhitelist]: '',
  [KeySpamBlacklist]: '',
  [KeySpamAiEnabled]: 'off',
  [KeySpamAiAutoScope]: 'own',
  [KeySpamAiThreshold]: 70,
  [KeySpamAiModel]: '',
  [KeySpamAiDailyLimit]: 300,
  [KeySidebarColumn]: 'off',
  [KeyStatRatioTargetHandle]: '*',
  [KeyStatRatioEnabled]: 'on',
  [KeyHighlightNonFollowers]: 'on',
  [KeyViralRadarEnabled]: 'on',
  [KeyViralPotentialThreshold]: 1000,
  [KeyViralViralThreshold]: 10000,
  [KeyViralShowNormalBadge]: 'off',
  [KeyViralEnableHighlight]: 'on',
  [KeyViralHighlightStyle]: 'both',
  [KeyViralShowLevels]: 'potential,viral',
  [KeyViralShowBadge]: 'on',
  [KeyArticleToc]: 'on',
  [KeyArticleTopStats]: 'on',
  [KeySearchDefaultLatest]: 'on',
  [KeySearchFilterBar]: 'on',
  [KeySearchAskGrok]: 'on',
  [KeySearchEnterGrok]: 'off',
  [KeySearchAiQuery]: 'on',
  [KeyScheduledPanorama]: 'on',
  [KeyScheduledSidebar]: 'on',
  [KeyOwnPostAutoSync]: 'on',
  [KeyComposerMediaGrid]: 'on',
  [KeyMentionByName]: 'on',
  [KeySelectionDraft]: 'on',
  [KeyRadarWidth]: 'wide',
  [KeyTweetFilterEnabled]: 'on',
  [KeyTweetFilterAction]: 'collapse',
  [KeyTweetFilterKeywords]: defaultTweetFilterKeywords.join('\n'),
  [KeyFavoriteBloggersEnabled]: 'on',
  [KeyFavoriteBloggersNavEnabled]: 'on',
  [KeyQuickListAdderEnabled]: 'on',
  [KeyQuickListNavEnabled]: 'on',
  [KeyQuickListNavPosition]: 'top',
  [KeyJumpToReplies]: 'on',
  [KeySortRepliesByTime]: 'on',
  [KeyRepliesSortOrder]: 'newest',
  [KeyAutoLikeOnReply]: 'on',
  [KeyQuickInteraction]: 'on',
  [KeyQuickInteractionDock]: 'on',
  [KeyUserFollowerCount]: 'all',
  [KeyViewCount]: 'on',
  [KeyBookmarkCount]: 'on',
  [KeyMediaDownload]: 'on',
  [KeyAiRepostEnabled]: 'on',
  [KeyAiServiceBaseUrl]: 'https://api.openai.com/v1',
  [KeyAiServiceApiKey]: '',
  [KeyAiServiceModel]: 'gpt-4o-mini',
  [KeyAiServiceProfiles]: '{}',
  [KeyAiRepostModel]: '',
  [KeyAiRepostCustomPrompt]: '',
  [KeyAiRepostStylePrompt]: '',
  [KeyAiRepostStyleSamples]: '',
  [KeyAiRepostOptionA]: 'summary',
  [KeyAiRepostOptionB]: 'summary-short',
  [KeyAiRepostStyles]: '[]',
  [KeyTranslateTweetEnabled]: 'on',
  [KeyTranslateTweetAuto]: 'off',
  [KeyTranslateTweetMode]: 'bilingual',
  [KeyTranslateParagraphEnabled]: 'off',
  [KeyTranslateParagraphAuto]: 'off',
  [KeyTranslateArticleStudioEnabled]: 'on',
  [KeyTranslateTargetLang]: 'zh-CN',
  [KeyTranslateNativeLang]: 'auto',
  [KeyTranslateModel]: '',
  [KeySubtitleEnabled]: 'on',
  [KeySubtitleDisplayMode]: 'bilingual',
  [KeySubtitleAutoTranslate]: 'on',
  [KeySubtitlePreparationMode]: 'complete',
  [KeySubtitleFontSize]: 18,
  [KeySubtitleBgOpacity]: 85,
  [KeySubtitleSourceLang]: 'en',
  [KeyAsrEnabled]: 'on',
  [KeyAsrProvider]: 'groq',
  [KeyAsrApiKey]: '',
  [KeyAsrApiKeyProvider]: '',
  [KeyAsrApiHost]: '',
  [KeyAsrModel]: 'whisper-large-v3-turbo',
  [KeyAsrChunkSeconds]: 12,
}

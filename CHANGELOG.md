# Changelog

## Unreleased

## 3.6.0 - 2026-12-24

### Features

- **Full X Web (`x-web`) redesign compatibility**: Add a unified DOM layer (`shared/x-dom.ts`) supporting X's new `[data-app-frame]` layout alongside legacy X across timelines, detail pages, composers, XChat Quote my posts, hover cards, profile actions, notification cards, view/bookmark/follower counters, viral radar, reply/interaction helpers, Rewind, spam scanner, translation, and `abs.twimg.com/x-web/` GraphQL query ID and profile Fiber metric extraction; add toggles for new navigation items (Calls, Creator Studio, Favorites, My Lists).
- **Article top stats bar**: Show replies, reposts, likes, bookmarks, views, and viral velocity badges below the title and reading time on new X Article pages, synced with bottom controls while ignoring embedded quoted posts.
- **AI service & ASR enhancements**: Add the **Gemini** preset (`generativelanguage.googleapis.com/v1beta/openai`, default `gemini-2.5-flash`) with JSON-mode and error-array support; save per-provider API keys and models independently (`aiServiceProfiles`); add one-click **Fetch models** with searchable picker; add **Test connection** to ASR settings using a locally generated silent WAV probe.
- **Immersive translation & video subtitle upgrades**: Add a **Native language** setting for X Article side-by-side studio (8-language detection including Spanish, French, and German) so the entry only appears on non-native articles; prefer native HLS WebVTT subtitle renditions before falling back to local audio extraction + ASR; improve batch translation resilience with `<think>`/code-fence stripping and isolated retries for untranslated items.

### Fixes & Improvements

- Throttle video and tweet translation DOM observers, refine subtitle overlay responsive layout and idle fade behavior, and annotate HLS video sources from page state.
- Improve XChat composer mounting, bookmark counter alignment on x-web action pills, profile header follower badges, and add x-web fixtures, unit tests, and extension integration tests.

### Permissions

- No new extension or host permissions compared with 3.5.0. Updated `PRIVACY.md` to document per-provider AI profiles, model list fetches, ASR connection testing, and cookie-free HLS native WebVTT subtitle reading.

## 3.5.0 - 2026-12-16

### Features

- **Original Content Rewards pay-period estimates & actuals**: Decode per-payout records directly from X's rewards response and group daily verified impressions by X's 14-day UTC pay periods (Wed–Tue). Estimate the pending/current period and yesterday's value from the previous paid period's rate per 1K verified impressions, flag totals below the $30 minimum payout, and freeze estimate snapshots once paid to track actual vs. estimated differences. The dashboard provides a desktop comparison table, mobile stacked cards, and a clean `$0.00` first-period empty state.
- **Immersive translation & bilingual video subtitles**: Add bilingual translation for X posts, article paragraphs, and an X Article bilingual studio. Add bilingual video subtitles that prefer native text tracks and can optionally extract audio locally for transcription via your configured ASR service (Groq, OpenAI, OpenRouter, or custom OpenAI-compatible host) and AI translation.
- **View counts**: Restore native-style view counts next to Like on timeline cards when X hides them, reading data already loaded by X with no extra network requests and sharing it with Viral radar and ratio badges.
- **Visual search date picker**: Add a calendar date-range popover to the X search filter bar (`since:` / `until:` operators).
- **AI preset & license**: Add xAI (Grok) preset to AI service configuration and add the MIT License.

### Fixes & Improvements

- Prevent X's sticky reply composer toolbar from overlapping the text input in inline composers and reply dialogs, scrolling smoothly to keep the toolbar in view.
- Restrict tweet and user metrics interceptor URL exclusion checks to the URL path so `badge` query flags no longer drop valid GraphQL responses.
- Track daily impressions coverage start (`coveredFrom`) so zero-impression days on new accounts do not trigger repeated 91-day fetches or false missing-day warnings, and persist page state before updating payout snapshots.

### Permissions

- Add required host permission `https://cdn.syndication.twimg.com/*` to fetch public tweet video metadata without cookies for video subtitle transcription; update `PRIVACY.md`.

## 3.4.2 - 2026-11-25

### Fixes

- Rewind image recognition loads its worker, engine and WebAssembly only from the extension package. Only language data may be downloaded on first use. No new permissions.

## 3.4.1 - 2026-11-23

### Improvements and fixes

- When Audience Insights is enabled, sync the signed-in account's followers, verified followers, and following in the background. Resume from saved progress and fill missing follower counts in batches.
- Show views per hour in the X Article reader. Recalculate when X updates its view count and keep statistics from quoted posts separate.
- Show saving, saved, and error states when editing custom AI repost styles.
- Close the Rewind panel when clicking outside it.

## 3.4.0 - 2026-11-23

### Voice replies

- Record up to 30 seconds from the microphone in X's inline reply box or reply dialog. Preview or discard the recording before adding it.
- The extension creates a video with a still image on your device. “Add to reply” hands the file to X for upload. Use X's Reply button to publish. Anyone who can view the reply can listen with X's player.
- Microphone access is requested only when you start recording. No new extension permissions or recording storage.

## 3.3.0 - 2026-11-19

### Creator rewards

- Preserve the last recorded impression count and history when X switches from eligibility progress to application or review. Show the milestone message once the goal is reached.
- After approval, show the total paid, the next payout date reported by X, and the latest payout changes. Open payout history by default and keep impression history available separately.
- Record changes in the total paid locally for each X account. The first reading sets the baseline. If multiple payouts occur between readings, the record shows the combined change.
- Schedule the daily check for 10:30 Beijing time while retaining retries for delayed analytics.

## 3.2.1 - 2026-11-18

### Features

- Add an Articles only filter to Quote my posts. Use it with keyword search to find X Articles in the local cache.

## 3.2.0 - 2026-11-17

### Features

- Add an Articles only toggle to X search filters. It works alongside the existing filters and can be cleared from the filter bar or edited in the search box.

### Fixes and improvements

- Use the current article's bookmark count on first open. The count appears when matching data arrives, and the extension removes its copy if X displays a native number.

## 3.1.0 - 2026-11-13

### Features

- Extend image reordering to 2–20 images. Keep the two-column layout for up to four images; default to an overview for 5–20 images with an optional two-column detail view.
- Move a selected image to the start or end by its number, and auto-scroll near the edges while dragging in detail view. Match X fonts and theme colors.

### Fixes and improvements

- Support nested carousel attachment wrappers and hide native carousel arrows while the grid is active. Reject duplicate media IDs before updating the order.
- Restrict editor controls to actual post composers, avoiding extra buttons in image-cropping and nested media dialogs.
- Use fractional widths for notification-card column calculations at browser zoom boundaries. Restore avatar positions and clear stale status when another tab switches to the original list.

### Permissions and limitations

- No new extension permissions compared with 3.0.0. X still determines how many images an account can upload; the extension arranges images already attached.
- Preserve the native layout for incomplete media data, videos, or GIFs. No automatic posting. Ordering after publishing, scheduling, or saving drafts has not been fully verified on live X.

## 3.0.0 - 2026-11-12

Compared with 2.9.0, including the 2.10.0 changes released on GitHub but not published in the Chrome Web Store.

### Features

- Add opt-in audience insights for ordinary followers, verified followers, and following lists already loaded by X: follower-count bins, search, sorting, relationship filters, and complete filtered CSV export. List types and accounts remain separate, and saved lists remain accessible after capture is disabled.
- Add a dedicated Creator Rewards history dashboard with calendar weeks, months, the last 90 days, custom ranges, daily/weekly trends, complete-period comparisons, and daily details. Export the current view as a local PNG with optional attribution.
- Configure each AI repost draft independently with detailed or short summaries/extensions, or saved custom styles with instructions and samples. Defaults are a detailed summary and a short summary.
- Add bullet and numbered list controls to post, quote, and reply composers while preserving selection, bold, italic, and links. Button colors follow the X theme.
- Add unviewed/replies-only notification filters, mark-all-read for the current filter, direct reply navigation, native profile previews, and separate new-post alerts.
- Display saved-blogger avatars and fill missing avatars for existing favorites.

### Fixes and improvements

- Preserve viewing receipts across grouped notifications, native-list clicks, tabs, and delayed responses. Restore filter preferences and navigate replies to the in-page composer in the current tab.
- Improve notification hierarchy, narrow layouts, expanded details, and row heights during view switches. Viewed new-post alerts remain hidden until a newer alert arrives.
- Avoid restoring removed favorites or overwriting newer data when avatar lookups finish late.
- Authorize audience capture against the current browser-tab URL after X navigates within the page. Place the entry below the full navigation to avoid clipping and inherit X fonts and accent colors.
- Distinguish unfinished dates, missing records, and zero values in rewards history. Show observed totals with coverage counts and support negative changes. Retain up to 120 daily account-analytics records and request 90-day history on demand.
- Clarify that daily differences in the rolling 90-day rewards total are net changes, including expirations and platform adjustments, rather than newly eligible daily impressions. Statistics retain UTC date boundaries.
- Prevent malformed language-file requests during image-recognition initialization by disabling implicit sublanguage loading before the worker initializes. Explicitly selected languages are unchanged.
- Keep promotional demos in their own TypeScript project so clean extension builds do not require demo-only dependencies.
- Expand unit, layout, extension integration, and real OCR regression checks, and update bilingual guides, privacy disclosures, design files, store images, and promotional deliverables.

### Permissions and data

- No new extension permissions compared with 2.9.0. Audience capture is opt-in, observes already-loaded data, and does not scroll, make extra list requests, or send lists to AI services or the developer.
- Daily rewards history depends on locally recorded totals and cannot be reconstructed from the current cumulative value. Image export stays on the device and does not publish anything.
- Document the existing offscreen permission, local audience lists, favorite avatars, and notification preferences.

## 2.10.0 - 2026-11-12

### Features

- Add opt-in audience insights for ordinary Followers and Following lists already loaded by X: follower-count bins, search, sorting, relationship filters, and complete filtered CSV export. Lists stay on the device and can be viewed or cleared after capture is disabled.
- Configure each AI repost draft independently with detailed or short summaries, detailed or short extensions, or saved custom styles with instructions and samples. Defaults are a detailed summary and a short summary.
- Add bullet and numbered list controls to post, quote, and reply composers while preserving selection, bold, italic, and links. Button colors follow the X theme.

### Fixes and improvements

- Add unviewed/replies-only notification filters, mark-all-read for the current filter, reply navigation, native profile previews, and separate new-post alerts.
- Preserve viewing receipts across grouped notifications, native-list clicks, tabs, and delayed responses. Restore filter preferences and navigate replies to the in-page composer in the current tab.
- Improve notification hierarchy, narrow layouts, expanded details, and row heights during view switches.
- Display saved-blogger avatars and fill missing avatars without restoring removed entries or overwriting newer data.
- Add regression coverage, audience design files, store images, and promotional demo sources and deliverables.
- Keep promotional demos in their own TypeScript project so clean extension builds do not require demo-only dependencies.

### Permissions and privacy

- No new permissions compared with 2.9.0. Audience insights does not scroll automatically, make extra list API requests, or send lists to AI services or the developer.
- Update bilingual documentation and the privacy policy for the existing offscreen permission, local audience lists, favorite avatars, and notification preferences.

## 2.9.0 - 2026-11-10

### 新增

- 回看：首页可见推文按账号保存在本地，支持正文、作者、引用搜索及媒体类型筛选，每账号最多 3000 条、约 20 MB；自动记录默认关闭。
- 可选本地图片文字识别，支持图片、视频封面及链接缩略图，中英文混排搜索与筛选记忆；识别引擎随扩展打包。
- 通知用户卡片：将已加载通知按用户整理，展开查看互动，保留原始列表切换；本地查看标记按账号隔离，不改变 X 官方已读状态。

### 修复与权限

- 扩展重载后清理失效回看任务与界面；处理 OCR 单张图片失败、账号暂未就绪及语言数据兼容性。
- 新增 offscreen 权限供本地 OCR 使用；首次启用 OCR 时申请图片和语言数据来源访问权限。回看正文与识别结果不上传。
- 补充第三方许可证与隐私说明。

## 2.8.0 - 2026-11-09

### Features

- Find bloggers by Chinese or English display name in Favorites using the existing Mention by Name X lookup. Candidates show avatars, names, usernames, and follow status; click a result or use arrow keys and Enter to save.
- Keep direct entry of @usernames and profile links. Unprefixed English input shows candidates plus an explicit Save by username option, avoiding accidental saves of a handle that happens to match a display name.

### Fixes and improvements

- Use compact, softly filled Add to List and Save buttons beside profile and hover-card names; size to the text and close gaps when either feature is disabled.
- Read fonts from X's native text for profile actions, navigation entries, and Lists/Favorites panels instead of inheriting an unrelated body font.
- Align Favorites and My Lists dismissal: outside click, toggling the entry, or Escape. Remove the separate Favorites close button and restore entry focus on Escape.
- Preserve localized native Premium navigation entries and remove duplicate extension entries.
- Update the account daily analytics query ID and include the required include_previous variable to avoid HTTP 422 responses.

### Permissions and privacy

- No additional extension permissions. Name lookup uses the existing X session and endpoint; favorites remain local and do not change X follows or Lists.

## 2.7.0 - 2026-11-09

### Features

- Add a Quote my posts icon to XChat. Press `/` in an empty message to search and select your own posts and articles.
- Insert the selected link at the cursor while preserving surrounding text; send the message using XChat's normal controls.

### Fixes and validation

- Support XChat's Shadow DOM, delayed mounting, and replacement inputs; dispose stale bindings when conversations change.
- Open the picker as a centered native dialog so the composer's CSS translation cannot push it outside the viewport.
- Cover IME input, selection replacement, closing and reopening, with a browser layout fixture for regression checks.

### Permissions and privacy

- Reuse the local post library without adding extension permissions or automatically sending messages.

## 2.6.0 - 2026-11-06

Compared with v2.5.1:

### Features

- Save bloggers beside their names on profiles and hover cards. Search, open, remove, and reorder favorites from the navigation panel; order is saved locally.
- Export post GIFs or short videos as GIF files locally, with preview, cancellation, download, and copy/paste into X’s composer.
- Show ratio and velocity badges on the main post in detail views.

### Fixes and improvements

- Align Add to List and Save buttons on profiles and hover cards, without leaving space for disabled features.
- Keep Favorites aligned with native navigation when labels expand or collapse.
- Use the original post’s timestamp for quoted-post velocity and improve detail-view impression parsing.
- Remove the extension-imposed timeout for repost generation while keeping cancellation and timeouts for other AI requests.
- Avoid assigning early rewards updates to the wrong day; retry missing daily data at ten-minute intervals.
- Report media download failures correctly and allow GIF media detected as video to download.
- Consolidate tweet parsing, keyword parsing, and log cleanup, with additional regression coverage.

### Permissions and privacy

- Add `video.twimg.com` host access solely to fetch media for local GIF conversion.
- Favorites and their order stay on the device. GIF copying needs no clipboard-read permission and never publishes a post automatically.

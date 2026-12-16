import { describe, it, expect } from 'vitest'
import {
  extractViewMetrics,
  formatViewCount,
  getTweetAnalyticsHref,
  getTweetViewOwnerIds,
  parseViewCountValue,
  readViewCountFromTweetNode,
} from '../../shared/view-interceptor'

describe('view-interceptor', () => {
  describe('parseViewCountValue', () => {
    it('解析数字和纯数字/千分位字符串', () => {
      expect(parseViewCountValue(0)).toBe(0)
      expect(parseViewCountValue(41018)).toBe(41018)
      expect(parseViewCountValue('71')).toBe(71)
      expect(parseViewCountValue(' 1,234,567 ')).toBe(1234567)
    })

    it('拒绝非法值、负数和状态字符串', () => {
      expect(parseViewCountValue(-1)).toBeNull()
      expect(parseViewCountValue(NaN)).toBeNull()
      expect(parseViewCountValue('')).toBeNull()
      expect(parseViewCountValue('Enabled')).toBeNull()
      expect(parseViewCountValue('1.2k')).toBeNull()
      expect(parseViewCountValue(null)).toBeNull()
      expect(parseViewCountValue(undefined)).toBeNull()
    })
  })

  describe('readViewCountFromTweetNode', () => {
    it('兼容 GraphQL 与 React Fiber 的多种字段路径', () => {
      expect(readViewCountFromTweetNode({ views: { count: '41018', state: 'EnabledWithCount' } })).toBe(41018)
      expect(readViewCountFromTweetNode({ views: { count: 82, state: 'EnabledWithCount' } })).toBe(82)
      expect(readViewCountFromTweetNode({ views: { state: 'Enabled' } })).toBeNull()
      expect(readViewCountFromTweetNode({ legacy: { views: { count: '900' } } })).toBe(900)
      expect(readViewCountFromTweetNode({ view_count: 150 })).toBe(150)
      expect(readViewCountFromTweetNode({ viewCount: '320' })).toBe(320)
    })
  })

  describe('extractViewMetrics', () => {
    it('从时间线 GraphQL 提取普通帖、转发原帖、引用帖及长文关联 ID', () => {
      const payload = {
        data: {
          home: {
            home_timeline_urt: {
              instructions: [
                {
                  entries: [
                    {
                      content: {
                        itemContent: {
                          tweet_results: {
                            result: {
                              rest_id: '1001',
                              views: { count: '82', state: 'EnabledWithCount' },
                              article: {
                                article_results: {
                                  result: { rest_id: '2001' },
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                    {
                      content: {
                        itemContent: {
                          tweet_results: {
                            result: {
                              __typename: 'TweetWithVisibilityResults',
                              tweet: {
                                rest_id: '1002',
                                views: { count: '14', state: 'EnabledWithCount' },
                                quoted_status_result: {
                                  result: {
                                    rest_id: '1003',
                                    views: { count: '4220474', state: 'EnabledWithCount' },
                                  },
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                    {
                      content: {
                        itemContent: {
                          tweet_results: {
                            result: {
                              rest_id: '1004',
                              views: { state: 'Enabled' },
                              legacy: {
                                retweeted_status_result: {
                                  result: {
                                    rest_id: '1005',
                                    views: { count: '9800', state: 'EnabledWithCount' },
                                  },
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  ],
                },
              ],
            },
          },
        },
      }

      const metrics = extractViewMetrics(payload)
      expect(metrics['1001']).toBe(82)
      expect(metrics['2001']).toBe(82)
      expect(metrics['1002']).toBe(14)
      expect(metrics['1003']).toBe(4220474)
      expect(metrics['1004']).toBeUndefined()
      expect(metrics['1005']).toBe(9800)
    })
  })

  describe('getTweetViewOwnerIds & getTweetAnalyticsHref', () => {
    it('只提取当前推文自己的 ID 和分析链接，跳过引用推文和正文内链接', () => {
      const article = document.createElement('article')
      article.setAttribute('data-testid', 'tweet')
      article.innerHTML = `
        <div>
          <a href="/outer_user/status/111111111"><time datetime="2026-12-15T03:00:00Z">5分钟</time></a>
        </div>
        <div data-testid="tweetText">
          <a href="/mentioned/status/222222222">链接</a>
        </div>
        <div role="link">
          <a href="/quoted_user/status/333333333"><time datetime="2026-12-14T00:00:00Z">1天</time></a>
        </div>
      `

      expect(getTweetViewOwnerIds(article)).toEqual(['111111111'])
      expect(getTweetAnalyticsHref(article)).toBe('/outer_user/status/111111111/analytics')
    })

    it('找不到完整 handle 路径时按 fallbackStatusId 生成 /i/status/<id>/analytics', () => {
      const article = document.createElement('article')
      article.setAttribute('data-testid', 'tweet')
      expect(getTweetAnalyticsHref(article, '987654321')).toBe('/i/status/987654321/analytics')
    })
  })

  describe('formatViewCount', () => {
    it('中文按千分位 / 万 / 亿格式化，0 不显数字', () => {
      expect(formatViewCount(0, 'zh-CN')).toBe('')
      expect(formatViewCount(71, 'zh-CN')).toBe('71')
      expect(formatViewCount(4820, 'zh-CN')).toBe('4,820')
      expect(formatViewCount(41018, 'zh-CN')).toBe('4.1万')
      expect(formatViewCount(100000, 'zh-CN')).toBe('10万')
      expect(formatViewCount(125000000, 'zh-CN')).toBe('1.3亿')
    })

    it('英文按原值 / K / M / B 格式化', () => {
      expect(formatViewCount(0, 'en')).toBe('')
      expect(formatViewCount(999, 'en')).toBe('999')
      expect(formatViewCount(1240, 'en')).toBe('1.2K')
      expect(formatViewCount(41018, 'en')).toBe('41K')
      expect(formatViewCount(2500000, 'en')).toBe('2.5M')
    })
  })
})

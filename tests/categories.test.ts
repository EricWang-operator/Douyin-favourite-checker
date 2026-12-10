import { describe, expect, it } from 'vitest'
import {
  classifyWorkCategory,
  extractHashtagsFromText,
  normalizeVideoTag,
  UNCATEGORIZED_LABEL
} from '../src/shared/categories'

describe('video category classifier', () => {
  it('prioritizes official Douyin video_tag over title keywords', () => {
    const res = classifyWorkCategory({
      categoryL1: '美食展示',
      title: '今天去旅行拍的vlog'
    })
    expect(res).toEqual({ category: '美食', source: 'video_tag' })
  })

  it('normalizes known Douyin tags and preserves unknown official tags', () => {
    expect(normalizeVideoTag('人工智能')).toBe('科技数码')
    expect(normalizeVideoTag('普通美食展示')).toBe('美食')
    expect(normalizeVideoTag('非遗传承')).toBe('非遗传承')
  })

  it('extracts hashtags and infers category when video_tag is absent', () => {
    const tags = extractHashtagsFromText('周末去露营 #旅行攻略 #航拍大片 风景太美了')
    expect(tags).toEqual(['旅行攻略', '航拍大片'])

    const classified = classifyWorkCategory({
      hashtags: tags,
      title: '周末去露营 #旅行攻略 #航拍大片'
    })
    expect(classified).toEqual({ category: '旅行风景', source: 'inferred' })
  })

  it('returns honest uncategorized label when no cues exist', () => {
    const classified = classifyWorkCategory({ title: '20240501' })
    expect(classified).toEqual({ category: UNCATEGORIZED_LABEL, source: 'uncategorized' })
  })
})

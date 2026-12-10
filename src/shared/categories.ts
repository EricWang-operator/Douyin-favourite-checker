export interface CategoryClassification {
  category: string
  source: 'video_tag' | 'inferred' | 'uncategorized'
}

export const UNCATEGORIZED_LABEL = '其他 / 未分类'

interface CategoryRule {
  label: string
  /** Official Douyin video_tag substrings that map into this canonical category */
  tagPatterns: string[]
  /** Hashtag / title keyword patterns for fallback classification */
  keywordRegex: RegExp
}

const CATEGORY_RULES: CategoryRule[] = [
  {
    label: '美食',
    tagPatterns: ['美食', '餐饮', '探店', '烘焙', '料理', '吃播', '厨艺', '饮品'],
    keywordRegex:
      /美食|吃播|探店|食谱|做饭|家常菜|料理|烘焙|甜品|奶茶|咖啡|火锅|烧烤|小吃|餐厅|早餐|夜宵|下饭|馋|好吃|干饭|厨艺|菜谱/i
  },
  {
    label: '搞笑娱乐',
    tagPatterns: ['搞笑', '娱乐', '段子', '幽默', '明星', '综艺', '喜剧', '沙雕', '整活'],
    keywordRegex:
      /搞笑|段子|沙雕|整活|幽默|爆笑|笑死|反转|喜剧|脱口秀|相声|小品|明星|综艺|八卦|娱乐|整蛊|恶搞|名场面/i
  },
  {
    label: '影视剪辑',
    tagPatterns: ['影视', '电影', '电视剧', '短剧', '解说', '剧集', '影评', '纪录片'],
    keywordRegex:
      /电影|影视|电视剧|短剧|影评|解说|混剪|剪辑|剧情|科幻片|港片|美剧|韩剧|日剧|好剧|高分电影|纪录片|票房|导演|影单/gi
  },
  {
    label: '二次元动漫',
    tagPatterns: ['二次元', '动漫', '动画', '漫画', '番剧', 'cos', '国漫', '日漫'],
    keywordRegex:
      /二次元|动漫|番剧|国漫|日漫|动画|漫画|cosplay|coser|手办|漫展|宅舞|声优|海贼王|火影|原神|崩坏|星穹铁道|鬼灭|咒术/i
  },
  {
    label: '音乐舞蹈',
    tagPatterns: ['音乐', '舞蹈', '翻唱', '演奏', '乐器', '歌曲', '说唱', '街舞', '唱跳'],
    keywordRegex:
      /音乐|唱歌|翻唱|演奏|吉他|钢琴|歌单|单曲|说唱|rap|bgm|旋律|live|演唱会|舞蹈|跳舞|街舞|爵士舞|民族舞|宅舞|手势舞/i
  },
  {
    label: '游戏电竞',
    tagPatterns: ['游戏', '电竞', '手游', '端游', '主机游戏', '单机'],
    keywordRegex:
      /游戏|电竞|王者荣耀|英雄联盟|lol|和平精英|吃鸡|绝地求生|csgo|cs2|瓦罗兰特|valorant|steam|主机|switch|ps5|minecraft|我的世界|黑神话|上分|五杀|开黑/i
  },
  {
    label: '科技数码',
    tagPatterns: ['科技', '数码', '互联网', '手机', '电脑', '软件', '硬件', 'AI', '人工智能', '编程'],
    keywordRegex:
      /科技|数码|评测|iphone|苹果|华为|小米|电脑|显卡|macbook|ipad|相机|软件|app|效率|ai|人工智能|大模型|chatgpt|编程|代码|程序员|开发|极客|开源|装机|键盘/i
  },
  {
    label: '知识科普',
    tagPatterns: ['知识', '科普', '教育', '校园', '历史', '人文', '财经', '商业', '职场', '心理', '读书', '英语', '法律'],
    keywordRegex:
      /科普|知识|涨知识|冷知识|历史|地理|物理|化学|生物|科学|读书|书单|学习|考研|考公|英语|职场|干货|教程|技巧|思维|心理|哲学|财经|理财|商业|经济学|法律|普法/i
  },
  {
    label: '生活日常',
    tagPatterns: ['生活', '随拍', '日常', 'vlog', '家居', '收纳', '情感', '亲子', '家庭', '手工', 'diy'],
    keywordRegex:
      /vlog|日常|生活|记录生活|随拍|家居|装修|收纳|好物|种草|开箱|情感|恋爱|婚姻|亲子|萌娃|带娃|手工|diy|日常记录|打工人|租房/i
  },
  {
    label: '旅行风景',
    tagPatterns: ['旅行', '旅游', '风景', '户外', '摄影', '航拍', '自驾', '露营', '自然'],
    keywordRegex:
      /旅行|旅游|风景|自驾|露营|徒步|登山|户外|攻略|打卡|景点|航拍|摄影|大片|日落|日出|星空|大海|雪山|新疆|西藏|川西|云南|治愈风景/i
  },
  {
    label: '萌宠动物',
    tagPatterns: ['萌宠', '宠物', '动物', '猫', '狗', '猫咪', '狗狗'],
    keywordRegex:
      /萌宠|宠物|猫咪|小猫|修勾|狗狗|小狗|汪星人|喵星人|柴犬|金毛|柯基|布偶|橘猫|哈士奇|动物|猛兽|猫猫|吸猫/i
  },
  {
    label: '运动健身',
    tagPatterns: ['运动', '体育', '健身', '篮球', '足球', '跑步', '羽毛球', '乒乓球', '滑雪', '骑行'],
    keywordRegex:
      /健身|运动|减脂|增肌|塑形|瑜伽|帕梅拉|跑步|马拉松|篮球|nba|足球|羽毛球|乒乓球|网球|游泳|滑雪|骑行|徒手训练|腹肌|体育/i
  },
  {
    label: '时尚美妆',
    tagPatterns: ['时尚', '穿搭', '美妆', '护肤', '发型', '造型', '颜值', '街拍'],
    keywordRegex:
      /穿搭|ootd|时尚|美妆|化妆|妆容|护肤|发型|编发|美甲|显瘦|显高|街拍|模特|造型|口红|粉底|变美/i
  },
  {
    label: '汽车出行',
    tagPatterns: ['汽车', '摩托', '机车', '房车', '新能源', '改装'],
    keywordRegex:
      /汽车|试驾|提车|新能源|电车|特斯拉|比亚迪|小米su7|保时捷|宝马|奔驰|奥迪|改装|机车|摩托|越野|房车|车展|老司机/i
  },
  {
    label: '新闻资讯',
    tagPatterns: ['新闻', '资讯', '社会', '政务', '军事', '时事', '热点'],
    keywordRegex: /新闻|资讯|热点|通报|官方|社会|时事|军事|国际|现场|报道/i
  }
]

export function normalizeVideoTag(rawTag: string): string {
  const trimmed = rawTag.trim()
  if (!trimmed) return ''
  for (const rule of CATEGORY_RULES) {
    if (rule.tagPatterns.some((p) => trimmed.toLowerCase().includes(p.toLowerCase()))) {
      return rule.label
    }
  }
  return trimmed.slice(0, 16)
}

export function extractHashtagsFromText(text: string): string[] {
  if (!text) return []
  const matches = text.match(/#([^\s#@#.,!?;:，。！？；：、/\\()[\]{}【】]{1,32})/g)
  if (!matches) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of matches) {
    const tag = raw.slice(1).trim()
    if (tag && !seen.has(tag)) {
      seen.add(tag)
      out.push(tag)
      if (out.length >= 20) break
    }
  }
  return out
}

export function classifyWorkCategory(input: {
  categoryL1?: string | null
  categoryL2?: string | null
  hashtags?: string[] | null
  title?: string | null
}): CategoryClassification {
  const l1 = (input.categoryL1 ?? '').trim()
  if (l1) {
    return {
      category: normalizeVideoTag(l1),
      source: 'video_tag'
    }
  }

  const l2 = (input.categoryL2 ?? '').trim()
  if (l2) {
    return {
      category: normalizeVideoTag(l2),
      source: 'video_tag'
    }
  }

  const hashtagText = Array.isArray(input.hashtags) ? input.hashtags.join(' ') : ''
  const titleText = input.title ?? ''
  const combined = `${hashtagText} ${titleText}`.trim()

  if (combined) {
    // Score rules by distinct match hits, weighting hashtags higher than incidental title words
    let bestLabel: string | null = null
    let bestScore = 0
    for (const rule of CATEGORY_RULES) {
      const globalRe = new RegExp(
        rule.keywordRegex.source,
        rule.keywordRegex.flags.includes('g') ? rule.keywordRegex.flags : rule.keywordRegex.flags + 'g'
      )
      const hashtagHits = hashtagText ? (hashtagText.match(globalRe)?.length ?? 0) : 0
      const titleHits = titleText ? (titleText.match(globalRe)?.length ?? 0) : 0
      const score = hashtagHits * 3 + titleHits
      if (score > bestScore) {
        bestScore = score
        bestLabel = rule.label
      }
    }
    if (bestLabel) {
      return {
        category: bestLabel,
        source: 'inferred'
      }
    }
  }

  return {
    category: UNCATEGORIZED_LABEL,
    source: 'uncategorized'
  }
}

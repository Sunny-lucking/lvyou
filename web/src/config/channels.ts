export type ChannelGroup = 'game' | 'info' | 'tool';

export interface ChannelItem {
  /** 唯一标识 */
  id: string;
  /** 宫格显示名 */
  label: string;
  /** 简短副标题 */
  desc: string;
  /** AppIcon 名称 */
  icon: string;
  /** 跳转地址；disabled 时可为空 */
  to?: string;
  /** 独立应用（如 /wodi/）需整页跳转，不走前端路由 */
  external?: boolean;
  /** 分组，未来格子超过 6 个时按此分组展示 */
  group: ChannelGroup;
  /** 角标文案，如 'NEW' 或数字 */
  badge?: string;
  /** 未开放的功能置灰，点击只提示 */
  disabled?: boolean;
}

/**
 * 探索面板的宫格配置。
 * 新增入口只加一条数据，不需要改组件或导航。
 */
export const channels: ChannelItem[] = [
  {
    id: 'undercover',
    label: '谁是卧底',
    desc: '推理社交',
    icon: 'smile',
    to: '/wodi/',
    external: true,
    group: 'game',
    badge: 'NEW',
  },
  {
    id: 'zhaocha',
    label: '来找茬',
    desc: '眼力挑战',
    icon: 'eye',
    to: '/zhaocha/',
    external: true,
    group: 'game',
    badge: 'NEW',
  },
  {
    id: 'gold',
    label: '黄金矿工',
    desc: '经典街机',
    icon: 'play',
    to: '/gold/',
    external: true,
    group: 'game',
    badge: 'NEW',
  },
  {
    id: 'news',
    label: '旅行资讯',
    desc: '攻略与动态',
    icon: 'edit',
    to: '/news',
    group: 'info',
  },
  {
    id: 'guides',
    label: '旅游攻略',
    desc: '攻略 · 景点 · 足迹',
    icon: 'compass',
    to: '/',
    external: true,
    group: 'info',
    badge: 'NEW',
  },
  {
    id: 'events',
    label: '活动',
    desc: '即将上线',
    icon: 'sparkles',
    group: 'info',
    disabled: true,
  },
  {
    id: 'jz',
    label: '小账本',
    desc: '随手记一笔',
    icon: 'wallet',
    to: '/jz/',
    external: true,
    group: 'tool',
    badge: 'NEW',
  },
  {
    id: 'meow',
    label: '喵语翻译官',
    desc: '听懂猫的话',
    icon: 'volume',
    to: 'https://123.249.108.2/meow/',
    external: true,
    group: 'tool',
    badge: 'NEW',
  },
  {
    id: 'fitness',
    label: '每日健身打卡',
    desc: '每天动一动',
    icon: 'flame',
    to: 'https://123.249.108.2/fit/',
    external: true,
    group: 'tool',
    badge: 'NEW',
  },
  {
    id: 'tingwen',
    label: '听文',
    desc: '文章读给你听',
    icon: 'listen',
    to: 'https://123.249.108.2/tw/',
    external: true,
    group: 'tool',
    badge: 'NEW',
  },
  {
    id: 'tools',
    label: '工具箱',
    desc: '即将上线',
    icon: 'route',
    group: 'tool',
    disabled: true,
  },
  {
    id: 'vote',
    label: '投票',
    desc: '即将上线',
    icon: 'heart',
    group: 'tool',
    disabled: true,
  },
];

export const groupLabels: Record<ChannelGroup, string> = {
  game: '玩游戏',
  info: '看资讯',
  tool: '用工具',
};

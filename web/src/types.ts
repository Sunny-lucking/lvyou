export type TravelMode = 'driving' | 'transit' | 'walking' | 'bicycling';

export type Scene = 'city' | 'lake' | 'sea' | 'mountain' | 'desert';

export interface Stop {
  name: string;
  lng: number;
  lat: number;
  note?: string;
  city?: string;
}

export interface Author {
  id: string;
  name: string;
  avatarColor: string;
  avatar?: string | null;
  bio?: string;
}

export interface Stats {
  likes: number;
  collects: number;
  views: number;
}

export interface AuthUser {
  id: string;
  email: string | null;
  phone?: string | null;
  name: string;
  avatarColor: string;
  avatar?: string | null;
  bio?: string;
  favorites: string[];
  following?: string[];
}

export interface UserCard {
  id: string;
  name: string;
  avatarColor: string;
  avatar?: string | null;
  bio?: string;
  isFollowing: boolean;
  isMe: boolean;
}

export interface UserProfile extends UserCard {
  system?: boolean;
  email?: string;
  stats: { guides: number; likes: number; followers: number; following: number };
}

export interface AudioClip {
  url: string;
  duration: number;
}

export interface ImageClip {
  url: string;
  width?: number | null;
  height?: number | null;
}

export interface Message {
  id: string;
  text: string;
  audio?: AudioClip | null;
  image?: ImageClip | null;
  sticker?: string | null;
  senderId: string;
  mine: boolean;
  createdAt: string;
}

export interface ConversationSummary {
  id: string;
  other: UserCard | null;
  lastText: string;
  lastKind?: 'text' | 'voice' | 'image' | 'sticker';
  lastSenderId: string | null;
  lastAt: string;
  unread: number;
}

export interface ChatSource {
  id: string;
  title: string;
  city: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  sources?: ChatSource[];
  thinking?: string;
}

export interface ChatSummary {
  id: string;
  title: string;
  count: number;
  preview: string;
  updatedAt: string;
}

export interface ChatRecord extends ChatSummary {
  messages: ChatMessage[];
  createdAt?: string;
}

export interface GuideSummary {
  id: string;
  title: string;
  excerpt: string;
  city: string;
  scene: Scene;
  cover: string | null;
  imageCount?: number;
  tags: string[];
  author: Author;
  stats: Stats;
  duration?: string;
  budget?: string;
  bestSeason?: string;
  route: { mode: TravelMode; modes?: TravelMode[] | null; stopCount: number } | null;
  createdAt: string;
  /** 推荐流里的推荐理由；热门/最新排序下为空 */
  reason?: string;
}

/** 浏览记录条目：攻略摘要 + 最近浏览时间 */
export interface ViewedGuide extends Omit<GuideSummary, 'reason'> {
  viewedAt: string;
}

/** 我的足迹：城市下关联的攻略 */
export interface FootprintGuide {
  id: string;
  title: string;
  cover: string | null;
  scene: Scene;
  relation: 'published' | 'favorite' | 'viewed' | 'attraction';
  kind?: 'attraction';
  at: string;
}

/** 我的足迹：一座点亮的城市 */
export interface FootprintCity {
  name: string;
  province: string;
  lng: number | null;
  lat: number | null;
  count: number;
  latestAt: string;
  guides: FootprintGuide[];
}

export interface Footprint {
  total: number;
  guideCount: number;
  provinceCount: number;
  provinces: { name: string; count: number }[];
  cities: FootprintCity[];
}

export interface Guide extends Omit<GuideSummary, 'route'> {
  content: string;
  images?: string[];
  route: { mode: TravelMode; modes?: TravelMode[] | null; stops: Stop[] } | null;
  updatedAt?: string;
}

export interface GuideComment {
  id: string;
  text: string;
  images: string[];
  author: Author;
  createdAt: string;
  /** 主评论为 null；回复时为主评论 id */
  parentId?: string | null;
  /** 回复某条回复时的被回复人；回复主评论为 null */
  replyTo?: { id: string; name: string } | null;
  /** 仅主评论携带：其下回复（按时间正序） */
  replies?: GuideComment[];
}

export interface GeoPoint {
  lng: number;
  lat: number;
}

export interface RouteStep {
  index: number;
  kind: 'walk' | 'transit' | 'drive' | 'ride' | 'stop' | string;
  instruction: string;
  lineName?: string;
  stopCount?: number;
  distance: number;
  duration: number;
  mode?: TravelMode;
  legIndex?: number;
}

/** 一段路：两个相邻地点之间的交通 */
export interface RouteLeg {
  index: number;
  mode: TravelMode;
  modeLabel: string;
  color: string;
  from: Stop;
  to: Stop;
  distance: number;
  duration: number;
  polyline: GeoPoint[];
  steps: RouteStep[];
  /** 该段没有对应交通方案时（如无公交），按打车估算 */
  fallback?: boolean;
}

export interface RouteResult {
  source: 'amap' | 'mock';
  mode: TravelMode | 'mixed';
  mixed: boolean;
  modeLabel: string;
  color: string;
  distance: number;
  duration: number;
  polyline: GeoPoint[];
  legs: RouteLeg[];
  steps: RouteStep[];
  origin: Stop;
  destination: Stop;
}

export interface AppConfig {
  amapEnabled: boolean;
  amapServerEnabled: boolean;
  jsKeyConfigured?: boolean;
  jsKeyTypeOk?: boolean;
  aiMock: boolean;
  mailEnabled?: boolean;
  phoneLoginEnabled?: boolean;
  phoneOneClickEnabled?: boolean;
  modes: { key: TravelMode; label: string; color: string }[];
}

export interface PlaceItem {
  name: string;
  city?: string;
  district?: string;
  address?: string;
  type?: string;
  lng: number;
  lat: number;
}

/** 国内旅游景点 */
export interface Attraction {
  id: string;
  name: string;
  alias?: string | null;
  province: string;
  city: string;
  district: string;
  address?: string | null;
  lng: number | null;
  lat: number | null;
  category: string;
  categoryLabel: string;
  level: string;
  rating: number | null;
  tags: string[];
  intro?: string | null;
  cover?: string | null;
  images: string[];
  ticket?: string | null;
  openHours?: string | null;
  bestSeason?: string | null;
  duration?: string | null;
  heatScore: number;
  guideCount: number;
  source: string;
  online?: boolean;
}

export interface AttractionFacets {
  total: number;
  categories: { key: string; label: string; count: number }[];
  provinces: { name: string; count: number }[];
  levels: { key: string; count: number }[];
  cities: { province: string; name: string; prefecture?: string; count: number }[];
  prefectures: { province: string; name: string; count: number }[];
}

/** 景点地区树：省 → 地级市 → 景点数量 */
export interface AttractionRegionPref {
  name: string;
  count: number;
  cities: { name: string; count: number }[];
  /** 仅在筛选结果总量 ≤ 300 且请求 include=items 时返回 */
  items?: Attraction[];
}

export interface AttractionRegionProvince {
  name: string;
  count: number;
  prefectures: AttractionRegionPref[];
}

export interface AttractionRegions {
  total: number;
  provinces: AttractionRegionProvince[];
}

export interface AttractionMark {
  status: 'want' | 'visited';
  note?: string | null;
  visitedAt?: string | null;
}

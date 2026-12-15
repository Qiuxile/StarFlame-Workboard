export interface ApiResponse<T = unknown> {
  code: number
  message: string
  data: T
}

export interface PageResult<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

export type UserRole = 'owner' | 'admin' | 'teacher'

export interface UserInfo {
  id: string
  username: string
  name: string
  role: UserRole
  avatarUrl: string | null
  /** 是否已绑定星焰通行证（旧账号密码登录后需绑定才能继续使用后台） */
  passportBound?: boolean
}

export interface ClassInfo {
  id: string
  name: string
  grade: string | null
  school: string | null
  status: 'active' | 'archived'
}

export interface SubjectInfo {
  id: string
  code: string
  name: string
  color: string | null
  icon: string | null
  sortIndex: number
  enabled: boolean
}

export interface HomeworkItem {
  id: string
  subjectId: string
  content: string
  dueDate: string
  status: 'draft' | 'published'
  version: number
  updatedAt: string
}

export interface StudentItem {
  id: string
  name: string
  studentNo: string | null
  status: 'active' | 'left'
  sortIndex: number
}

/** 一体机对通知的文字回复 */
export interface NoticeReplyItem {
  id: string
  noticeId: string
  /** 回复设备 ID；设备删除后为 null */
  deviceId: string | null
  /** 设备名称（后台展示用） */
  deviceName?: string | null
  /** 回复人署名（选填） */
  authorName: string | null
  content: string
  createdAt: string
}

export interface NoticeItem {
  id: string
  title: string
  content: string
  level: 'info' | 'urgent'
  pinned: boolean
  /** 发布时是否在大屏弹窗提醒 */
  popup: boolean
  /** 是否在桌面端（一体机）全屏展示，需同时开启弹窗提醒 */
  fullscreen?: boolean
  /** 发送时是否让一体机自动朗读该通知内容 */
  speak?: boolean
  publishAt: string
  expireAt: string | null
  /** 当前设备已读时间（未读为 null） */
  readAt?: string | null
  /** 已读设备数 */
  readCount?: number
  /** 回复总数 */
  replyCount?: number
  /** 当前设备已提交的回复 */
  myReplies?: NoticeReplyItem[]
}

export interface ExamSubjectItem {
  id: string
  subjectId: string
  /** 科目名快照（服务端保存时的冗余名），科目被删除或跨班级时用它兜底显示 */
  name?: string | null
  startAt: string
  endAt: string
  room: string | null
  note: string | null
}

export interface ExamItem {
  id: string
  title: string
  note: string | null
  status: 'planned' | 'finished'
  /** 是否展示在前端作业板上；缺省视为展示 */
  showOnBoard?: boolean
  subjects: ExamSubjectItem[]
}

export interface AttendanceRecordItem {
  studentId: string
  status: 'present' | 'absent' | 'late' | 'excluded'
  note: string | null
}

export interface DeviceInfo {
  id: string
  name: string
  isReadOnly: boolean
}

/** 反馈分类：问题报障 / 功能建议 / 使用求助 / 其他 */
export type FeedbackCategory = 'bug' | 'feature' | 'help' | 'other'

/** 反馈处理状态：待处理 / 处理中 / 已回复 / 已关闭 */
export type FeedbackStatus = 'open' | 'processing' | 'replied' | 'closed'

export interface FeedbackItem {
  id: string
  category: FeedbackCategory
  content: string
  /** 是否附带诊断日志（列表里只给标记，正文只在后台详情里取） */
  hasLogs?: boolean
  /** 联系方式（选填，微信/QQ/邮箱等） */
  contact: string | null
  /** 提交时所在页面，便于定位问题 */
  page: string | null
  appVersion: string | null
  /** 提交者类型与名称快照（后台展示用） */
  source: 'app' | 'admin'
  authorName: string | null
  className?: string | null
  status: FeedbackStatus
  /** 后台回复内容，未回复为 null */
  reply: string | null
  repliedAt: string | null
  createdAt: string
  updatedAt: string
}

export const FEEDBACK_CATEGORY_LABELS: Record<FeedbackCategory, string> = {
  bug: '问题报障',
  feature: '功能建议',
  help: '使用求助',
  other: '其他',
}

export const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = {
  open: '待处理',
  processing: '处理中',
  replied: '已回复',
  closed: '已关闭',
}

/** 投票墙条目的类型：新功能 / 体验优化 */
export type FeatureIdeaType = 'feature' | 'improvement'

/** 投票墙条目的进度：开发中 / 已规划 / 规划中 */
export type FeatureIdeaStatus = 'developing' | 'planned' | 'planning'

/** 条目来源：后台添加 or 班级提交的建议 */
export type FeatureIdeaSource = 'admin' | 'app'

export interface FeatureIdeaItem {
  id: string
  title: string
  description: string | null
  type: FeatureIdeaType
  status: FeatureIdeaStatus
  /** 预计上线的版本号，例如 1.4.0；未定则为 null */
  targetVersion: string | null
  /** 是否在网页端投票墙展示 */
  visible: boolean
  /** admin = 后台添加；app = 班级提交的建议 */
  source: FeatureIdeaSource
  /** 建议提交者（班级名或设备名），后台添加的为 null */
  submitterName: string | null
  /** 班级提交且尚未上架：只有提交者自己看得到 */
  pendingReview: boolean
  votes: number
  /** 当前班级是否已投票 */
  voted: boolean
  createdAt: string
  updatedAt: string
}

export const FEATURE_IDEA_TYPE_LABELS: Record<FeatureIdeaType, string> = {
  feature: '新功能',
  improvement: '体验优化',
}

export const FEATURE_IDEA_STATUS_LABELS: Record<FeatureIdeaStatus, string> = {
  developing: '开发中',
  planned: '已规划',
  planning: '规划中',
}

export interface BoardBootstrap {
  class: ClassInfo
  settings: Record<string, unknown>
  date: string
  subjects: SubjectInfo[]
  homework: HomeworkItem[]
  exams: ExamItem[]
  notices: NoticeItem[]
  students: StudentItem[]
  stats: { studentCount: number; homeworkCount: number; hasAttendanceToday: boolean }
}

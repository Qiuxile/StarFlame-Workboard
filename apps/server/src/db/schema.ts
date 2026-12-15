import {
  boolean,
  char,
  date,
  datetime,
  index,
  timestamp,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core'
import { sql } from 'drizzle-orm'

const id = () => char('id', { length: 26 }).primaryKey()
const currentTimestamp = () => sql.raw('CURRENT_TIMESTAMP(3)')

const createdAt = () => timestamp('created_at', { fsp: 3 }).notNull().default(currentTimestamp())
const updatedAt = () => timestamp('updated_at', { fsp: 3 }).notNull().default(currentTimestamp()).$onUpdate(() => new Date())

export const users = mysqlTable(
  'users',
  {
    id: id(),
    username: varchar('username', { length: 32 }).notNull(),
    email: varchar('email', { length: 128 }),
    /** 星焰通行证用户 ID（uuid v4）；为空时按 email 匹配通行证 */
    passportUserId: varchar('passport_user_id', { length: 64 }),
    passwordHash: varchar('password_hash', { length: 100 }).notNull(),
    name: varchar('name', { length: 32 }).notNull(),
    role: mysqlEnum('role', ['owner', 'admin', 'teacher']).notNull().default('teacher'),
    avatarUrl: varchar('avatar_url', { length: 255 }),
    status: mysqlEnum('status', ['active', 'disabled']).notNull().default('active'),
    lastLoginAt: datetime('last_login_at', { fsp: 3 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('uk_users_username').on(t.username),
    uniqueIndex('uk_users_email').on(t.email),
    uniqueIndex('uk_users_passport').on(t.passportUserId),
  ],
)

export const refreshTokens = mysqlTable(
  'refresh_tokens',
  {
    id: id(),
    subjectType: mysqlEnum('subject_type', ['user', 'device']).notNull(),
    subjectId: char('subject_id', { length: 26 }).notNull(),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    expiresAt: datetime('expires_at', { fsp: 3 }).notNull(),
    revokedAt: datetime('revoked_at', { fsp: 3 }),
    userAgent: varchar('user_agent', { length: 255 }),
    ip: varchar('ip', { length: 64 }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('uk_rt_hash').on(t.tokenHash), index('idx_rt_subject').on(t.subjectType, t.subjectId)],
)

export const classes = mysqlTable(
  'classes',
  {
    id: id(),
    name: varchar('name', { length: 64 }).notNull(),
    grade: varchar('grade', { length: 16 }),
    school: varchar('school', { length: 128 }),
    /** 班级码：前端登录用 */
    classCode: varchar('class_code', { length: 32 }).notNull(),
    /** 班级ID：后台「添加班级」用，需谨慎保存 */
    classUid: varchar('class_uid', { length: 32 }).notNull(),
    /** 旧版绑定码，已弃用 */
    joinCode: varchar('join_code', { length: 12 }),
    /** 旧版班级密码，已弃用 */
    passwordHash: varchar('password_hash', { length: 100 }),
    ownerId: char('owner_id', { length: 26 })
      .notNull()
      .references(() => users.id),
    settings: json('settings'),
    status: mysqlEnum('status', ['active', 'archived']).notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('uk_classes_class_code').on(t.classCode),
    uniqueIndex('uk_classes_class_uid').on(t.classUid),
    uniqueIndex('uk_classes_join_code').on(t.joinCode),
    index('idx_classes_owner').on(t.ownerId),
  ],
)

export const subjects = mysqlTable(
  'subjects',
  {
    id: id(),
    classId: char('class_id', { length: 26 })
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 32 }).notNull(),
    name: varchar('name', { length: 32 }).notNull(),
    color: varchar('color', { length: 16 }),
    icon: varchar('icon', { length: 64 }),
    sortIndex: int('sort_index').notNull().default(0),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('uk_subjects_class_code').on(t.classId, t.code)],
)

export const teachers = mysqlTable(
  'teachers',
  {
    id: id(),
    classId: char('class_id', { length: 26 })
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 32 }).notNull(),
    subject: varchar('subject', { length: 32 }),
    isHeadTeacher: boolean('is_head_teacher').notNull().default(false),
    sortIndex: int('sort_index').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('idx_teachers_class').on(t.classId, t.sortIndex)],
)

export const studentLists = mysqlTable(
  'student_lists',
  {
    id: id(),
    classId: char('class_id', { length: 26 })
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 32 }).notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    sortIndex: int('sort_index').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('idx_lists_class').on(t.classId, t.sortIndex)],
)

export const students = mysqlTable(
  'students',
  {
    id: id(),
    classId: char('class_id', { length: 26 })
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    listId: char('list_id', { length: 26 }),
    name: varchar('name', { length: 32 }).notNull(),
    pinyin: varchar('pinyin', { length: 64 }),
    studentNo: varchar('student_no', { length: 16 }),
    status: mysqlEnum('status', ['active', 'left']).notNull().default('active'),
    sortIndex: int('sort_index').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('idx_students_class').on(t.classId, t.status, t.sortIndex)],
)

export const homework = mysqlTable(
  'homework',
  {
    id: id(),
    classId: char('class_id', { length: 26 })
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    subjectId: char('subject_id', { length: 26 })
      .notNull()
      .references(() => subjects.id, { onDelete: 'cascade' }),
    content: text('content'),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    status: mysqlEnum('status', ['draft', 'published']).notNull().default('published'),
    pinned: boolean('pinned').notNull().default(false),
    version: int('version').notNull().default(1),
    updatedBy: char('updated_by', { length: 26 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('uk_homework').on(t.classId, t.subjectId, t.dueDate),
    index('idx_homework_class_date').on(t.classId, t.dueDate),
  ],
)

export const exams = mysqlTable(
  'exams',
  {
    id: id(),
    classId: char('class_id', { length: 26 })
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 64 }).notNull(),
    note: varchar('note', { length: 255 }),
    room: varchar('room', { length: 64 }),
    status: mysqlEnum('status', ['planned', 'finished']).notNull().default('planned'),
    /** 是否展示在前端作业板的考试区域（后台仍保留管理） */
    showOnBoard: boolean('show_on_board').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('idx_exams_class').on(t.classId, t.status)],
)

export const examSubjects = mysqlTable(
  'exam_subjects',
  {
    id: id(),
    examId: char('exam_id', { length: 26 })
      .notNull()
      .references(() => exams.id, { onDelete: 'cascade' }),
    subjectId: char('subject_id', { length: 26 }),
    name: varchar('name', { length: 32 }),
    startAt: datetime('start_at', { fsp: 3 }).notNull(),
    endAt: datetime('end_at', { fsp: 3 }).notNull(),
    room: varchar('room', { length: 64 }),
    note: varchar('note', { length: 255 }),
    sortIndex: int('sort_index').notNull().default(0),
  },
  (t) => [index('idx_es_exam').on(t.examId, t.startAt)],
)

export const customCards = mysqlTable(
  'custom_cards',
  {
    id: id(),
    classId: char('class_id', { length: 26 })
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 32 }).notNull(),
    content: text('content'),
    sortIndex: int('sort_index').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('idx_custom_class').on(t.classId, t.sortIndex)],
)

export const attendanceRecords = mysqlTable(
  'attendance_records',
  {
    id: id(),
    classId: char('class_id', { length: 26 })
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    studentId: char('student_id', { length: 26 }).notNull(),
    status: mysqlEnum('status', ['present', 'absent', 'late', 'excluded']).notNull().default('present'),
    note: varchar('note', { length: 255 }),
    updatedBy: char('updated_by', { length: 26 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('uk_attendance').on(t.classId, t.date, t.studentId),
    index('idx_attendance_class_date').on(t.classId, t.date),
  ],
)

export const notices = mysqlTable(
  'notices',
  {
    id: id(),
    classId: char('class_id', { length: 26 })
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 64 }).notNull(),
    content: text('content'),
    level: mysqlEnum('level', ['info', 'urgent']).notNull().default('info'),
    pinned: boolean('pinned').notNull().default(false),
    /** 发布时是否在大屏弹窗提醒（与 pinned 至少开启一项） */
    popup: boolean('popup').notNull().default(true),
    /** 是否在桌面端（一体机）全屏展示通知，需同时开启弹窗提醒 */
    fullscreen: boolean('fullscreen').notNull().default(false),
    /** 发送时是否让一体机自动朗读该通知内容 */
    speak: boolean('speak').notNull().default(false),
    /** 发送状态：scheduled=定时待发送，sent=已发送；到期由服务端调度器切换为 sent */
    status: mysqlEnum('status', ['scheduled', 'sent']).notNull().default('sent'),
    publishAt: timestamp('publish_at', { fsp: 3 }).notNull().default(currentTimestamp()),
    expireAt: datetime('expire_at', { fsp: 3 }),
    createdBy: char('created_by', { length: 26 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_notices_class').on(t.classId, t.pinned, t.publishAt),
    index('idx_notices_status').on(t.status, t.publishAt),
  ],
)

export const noticeReads = mysqlTable(
  'notice_reads',
  {
    noticeId: char('notice_id', { length: 26 })
      .notNull()
      .references(() => notices.id, { onDelete: 'cascade' }),
    deviceId: char('device_id', { length: 26 })
      .notNull()
      .references(() => devices.id, { onDelete: 'cascade' }),
    readAt: datetime('read_at', { fsp: 3 }).notNull().default(currentTimestamp()),
  },
  (t) => [primaryKey({ columns: [t.noticeId, t.deviceId] }), index('idx_notice_reads_device').on(t.deviceId)],
)

export const noticeReplies = mysqlTable(
  'notice_replies',
  {
    id: id(),
    noticeId: char('notice_id', { length: 26 })
      .notNull()
      .references(() => notices.id, { onDelete: 'cascade' }),
    /** 回复的一体机设备；设备删除后置空以保留回复内容 */
    deviceId: char('device_id', { length: 26 }).references(() => devices.id, { onDelete: 'set null' }),
    /** 回复人署名（选填） */
    authorName: varchar('author_name', { length: 32 }),
    content: varchar('content', { length: 200 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('idx_notice_replies_notice').on(t.noticeId, t.createdAt)],
)

export const classAccessCodes = mysqlTable(
  'class_access_codes',
  {
    id: id(),
    classId: char('class_id', { length: 26 })
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 32 }).notNull(),
    role: mysqlEnum('role', ['terminal', 'teacher', 'student', 'parent']).notNull().default('terminal'),
    permission: mysqlEnum('permission', ['read', 'write']).notNull().default('read'),
    label: varchar('label', { length: 64 }),
    enabled: boolean('enabled').notNull().default(true),
    expiresAt: datetime('expires_at', { fsp: 3 }),
    lastUsedAt: datetime('last_used_at', { fsp: 3 }),
    createdBy: char('created_by', { length: 26 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('uk_access_class_code').on(t.classId, t.code),
    index('idx_access_class').on(t.classId, t.createdAt),
  ],
)

export const classMembers = mysqlTable(
  'class_members',
  {
    classId: char('class_id', { length: 26 })
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    userId: char('user_id', { length: 26 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: mysqlEnum('role', ['owner', 'teacher']).notNull().default('teacher'),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.classId, t.userId] }), index('idx_members_user').on(t.userId)],
)

export const devices = mysqlTable(
  'devices',
  {
    id: id(),
    classId: char('class_id', { length: 26 })
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 64 }).notNull(),
    uuid: char('uuid', { length: 36 }).notNull(),
    tokenHash: char('token_hash', { length: 64 }),
    accessCodeId: char('access_code_id', { length: 26 }),
    role: mysqlEnum('role', ['terminal', 'teacher', 'student', 'parent', 'guest']).notNull().default('terminal'),
    permission: mysqlEnum('permission', ['read', 'write']).notNull().default('write'),
    isReadOnly: boolean('is_read_only').notNull().default(false),
    /** 设备级基础设置（仅 role=terminal 参与云端同步）；作息安排不存这里 */
    settings: json('settings'),
    userAgent: varchar('user_agent', { length: 255 }),
    lastIp: varchar('last_ip', { length: 64 }),
    lastSeenAt: datetime('last_seen_at', { fsp: 3 }),
    status: mysqlEnum('status', ['active', 'revoked']).notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('uk_devices_uuid').on(t.uuid), index('idx_devices_class').on(t.classId, t.status)],
)

export const uploadAssets = mysqlTable(
  'upload_assets',
  {
    id: id(),
    classId: char('class_id', { length: 26 }),
    ownerType: mysqlEnum('owner_type', ['user', 'device']).notNull(),
    ownerId: char('owner_id', { length: 26 }).notNull(),
    objectKey: varchar('object_key', { length: 255 }).notNull(),
    url: varchar('url', { length: 512 }).notNull(),
    size: int('size').notNull().default(0),
    mime: varchar('mime', { length: 64 }),
    createdAt: createdAt(),
  },
  (t) => [index('idx_upload_class').on(t.classId, t.createdAt)],
)

export const auditLogs = mysqlTable(
  'audit_logs',
  {
    id: id(),
    actorType: mysqlEnum('actor_type', ['user', 'device', 'system']).notNull(),
    actorId: char('actor_id', { length: 26 }),
    classId: char('class_id', { length: 26 }),
    action: varchar('action', { length: 64 }).notNull(),
    target: varchar('target', { length: 128 }),
    detail: json('detail'),
    ip: varchar('ip', { length: 64 }),
    createdAt: createdAt(),
  },
  (t) => [index('idx_audit_time').on(t.createdAt), index('idx_audit_class').on(t.classId, t.createdAt)],
)

export const systemSettings = mysqlTable('system_settings', {
  skey: varchar('skey', { length: 64 }).primaryKey(),
  value: json('value'),
  updatedAt: updatedAt(),
})

/**
 * 帮助与反馈：一体机/网页端提交的问题反馈，后台在此回复。
 * 归属用 classId + 提交者（设备或用户）双轨记录：设备换绑后仍能按 classId 聚合，
 * 同一台设备的历史反馈通过 deviceId 也能继续看到自己的进度。
 */
export const feedback = mysqlTable(
  'feedback',
  {
    id: id(),
    classId: char('class_id', { length: 26 }),
    /** 提交者：一体机设备 ID 或网页端登录用户 ID（二选一） */
    deviceId: char('device_id', { length: 26 }),
    userId: char('user_id', { length: 26 }),
    source: mysqlEnum('source', ['app', 'admin']).notNull().default('app'),
    category: mysqlEnum('category', ['bug', 'feature', 'help', 'other']).notNull().default('bug'),
    content: text('content').notNull(),
    contact: varchar('contact', { length: 64 }),
    /** 提交时所在页面与版本，后台定位问题用 */
    page: varchar('page', { length: 64 }),
    appVersion: varchar('app_version', { length: 32 }),
    /** 用户勾选后附带的诊断日志（纯文本，最长 40k，落库 TEXT） */
    logs: text('logs'),
    /** 提交时班级名与设备名的快照，删班删设备后后台仍看得懂 */
    className: varchar('class_name', { length: 64 }),
    authorName: varchar('author_name', { length: 64 }),
    status: mysqlEnum('status', ['open', 'processing', 'replied', 'closed']).notNull().default('open'),
    reply: text('reply'),
    repliedBy: char('replied_by', { length: 26 }),
    repliedAt: datetime('replied_at', { fsp: 3 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_feedback_status').on(t.status, t.createdAt),
    index('idx_feedback_device').on(t.deviceId, t.createdAt),
    index('idx_feedback_class').on(t.classId, t.createdAt),
  ],
)

/**
 * 功能投票墙：超级管理员维护「即将上线」的功能条目，各班级对每项最多投一票。
 * 票数不落冗余列，列表按 feature_votes 聚合实时排序（条目量级很小，避免计数漂移）。
 */
export const featureIdeas = mysqlTable(
  'feature_ideas',
  {
    id: id(),
    title: varchar('title', { length: 120 }).notNull(),
    description: text('description'),
    type: mysqlEnum('type', ['feature', 'improvement']).notNull().default('feature'),
    status: mysqlEnum('status', ['developing', 'planned', 'planning']).notNull().default('planning'),
    /** 预计上线的版本号（例如 1.4.0），可以不填 */
    targetVersion: varchar('target_version', { length: 32 }),
    /** 下架后网页端不展示，但票数保留，重新上架后立刻恢复 */
    visible: boolean('visible').notNull().default(true),
    /** 来源：admin = 后台添加；app = 班级（用户或一体机）提交的建议 */
    source: mysqlEnum('source', ['admin', 'app']).notNull().default('admin'),
    /** 建议提交者展示名（设备名或用户名）；后台添加的为 null */
    submitterName: varchar('submitter_name', { length: 64 }),
    submitterDeviceId: char('submitter_device_id', { length: 26 }),
    submitterUserId: char('submitter_user_id', { length: 26 }),
    submitterClassId: char('submitter_class_id', { length: 26 }),
    sortIndex: int('sort_index').notNull().default(0),
    createdBy: char('created_by', { length: 26 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_feature_ideas_visible').on(t.visible, t.sortIndex),
    index('idx_feature_ideas_source').on(t.source, t.visible, t.createdAt),
    index('idx_feature_ideas_submitter_class').on(t.submitterClassId, t.visible),
  ],
)

/**
 * 班级投票：唯一键 (idea_id, class_id) 保证「每个班级每项只能投一票」，
 * 重复投票走幂等返回而不是报错。
 */
export const featureVotes = mysqlTable(
  'feature_votes',
  {
    id: id(),
    ideaId: char('idea_id', { length: 26 }).notNull(),
    classId: char('class_id', { length: 26 }).notNull(),
    voterDeviceId: char('voter_device_id', { length: 26 }),
    voterUserId: char('voter_user_id', { length: 26 }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('uk_feature_votes_idea_class').on(t.ideaId, t.classId),
    index('idx_feature_votes_idea').on(t.ideaId),
    index('idx_feature_votes_class').on(t.classId),
  ],
)

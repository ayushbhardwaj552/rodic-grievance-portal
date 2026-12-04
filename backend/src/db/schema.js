import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  smallint,
  numeric,
  date,
  jsonb,
  bigserial,
  primaryKey
} from 'drizzle-orm/pg-core';

export const companies = pgTable('companies', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  code: text('code').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  fullName: text('full_name').notNull(),
  role: text('role').notNull(),
  companyId: integer('company_id').references(() => companies.id),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const packages = pgTable('packages', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  location: text('location').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const packageContractors = pgTable(
  'package_contractors',
  {
    packageId: integer('package_id')
      .notNull()
      .references(() => packages.id),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id)
  },
  (t) => [primaryKey({ columns: [t.packageId, t.companyId] })]
);

export const categories = pgTable('categories', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  active: boolean('active').notNull().default(true)
});

export const routingRules = pgTable('routing_rules', {
  id: serial('id').primaryKey(),
  categoryId: integer('category_id')
    .notNull()
    .references(() => categories.id),
  packageId: integer('package_id')
    .notNull()
    .references(() => packages.id),
  level: smallint('level').notNull(),
  officerId: integer('officer_id')
    .notNull()
    .references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const grievances = pgTable('grievances', {
  id: serial('id').primaryKey(),
  grievanceNumber: text('grievance_number').notNull().unique(),
  companyId: integer('company_id')
    .notNull()
    .references(() => companies.id),
  createdByUserId: integer('created_by_user_id')
    .notNull()
    .references(() => users.id),
  packageId: integer('package_id')
    .notNull()
    .references(() => packages.id),
  categoryId: integer('category_id')
    .notNull()
    .references(() => categories.id),
  subject: text('subject').notNull(),
  description: text('description').notNull(),
  amount: numeric('amount', { precision: 14, scale: 2 }),
  referenceNo: text('reference_no'),
  linkedGrievanceId: integer('linked_grievance_id'),
  l1OfficerId: integer('l1_officer_id').notNull(),
  l2OfficerId: integer('l2_officer_id').notNull(),
  l3OfficerId: integer('l3_officer_id').notNull(),
  currentOfficerId: integer('current_officer_id').notNull(),
  currentLevel: smallint('current_level').notNull(),
  status: text('status').notNull(),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull(),
  slaStartAt: timestamp('sla_start_at', { withTimezone: true }).notNull(),
  ackDue: timestamp('ack_due', { withTimezone: true }).notNull(),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
  deadlineOriginal: timestamp('deadline_original', { withTimezone: true }).notNull(),
  deadlineCurrent: timestamp('deadline_current', { withTimezone: true }).notNull(),
  pausedAt: timestamp('paused_at', { withTimezone: true }),
  pausedWorkingDays: integer('paused_working_days').notNull().default(0),
  pausedWorkingMinutes: integer('paused_working_minutes').notNull().default(0),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  reopenCount: integer('reopen_count').notNull().default(0),
  breached: boolean('breached').notNull().default(false),
  breachedAt: timestamp('breached_at', { withTimezone: true }),
  resolutionSummary: text('resolution_summary'),
  slaMode: text('sla_mode').notNull().default('days'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const holidays = pgTable('holidays', {
  id: serial('id').primaryKey(),
  holidayDate: date('holiday_date').notNull().unique(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const systemClock = pgTable('system_clock', {
  id: integer('id').primaryKey(),
  mode: text('mode').notNull().default('realtime'),
  fixedTime: timestamp('fixed_time', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: integer('updated_by')
});

export const auditLog = pgTable('audit_log', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  whoUserId: integer('who_user_id'),
  whoEmail: text('who_email'),
  role: text('role'),
  entity: text('entity').notNull(),
  entityId: text('entity_id').notNull(),
  action: text('action').notNull(),
  field: text('field'),
  oldValue: text('old_value'),
  newValue: text('new_value'),
  at: timestamp('at', { withTimezone: true }).notNull(),
  requestId: text('request_id'),
  prevHash: text('prev_hash'),
  rowHash: text('row_hash')
});

export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

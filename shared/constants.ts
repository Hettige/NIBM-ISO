export const ROLES = {
  admin: 'System Administrator',
  management: 'Management Head',
  academic: 'Academic Staff',
  non_academic: 'Non-Academic Staff',
  it_supervisor: 'IT Supervisor',
} as const;
export type Role = keyof typeof ROLES;

/** Operative clauses of ISO 9001:2015. */
export const CLAUSES = {
  '4': 'Context of the organisation',
  '5': 'Leadership',
  '6': 'Planning',
  '7': 'Support',
  '8': 'Operation',
  '9': 'Performance evaluation',
  '10': 'Improvement',
} as const;
export type Clause = keyof typeof CLAUSES;

export const PRIORITIES = ['Critical', 'Important', 'Normal', 'Low'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const STATUSES = {
  assigned: 'Assigned',
  in_progress: 'In progress',
  submitted: 'Awaiting confirmation',
  completed: 'Completed',
  declined: 'Declined',
  cancelled: 'Cancelled',
} as const;
export type Status = keyof typeof STATUSES;

export const TITLES = ['Mr', 'Mrs', 'Ms', 'Miss', 'Dr'] as const;
export const GRADES = ['A', 'B', 'C', 'D'] as const;

export type TaskAction = 'accept' | 'decline' | 'submit' | 'confirm' | 'return' | 'cancel';

export interface User {
  id: number; username: string; title: string; firstName: string; lastName: string;
  grade: string; email: string; emailNotifications: boolean; role: Role; active: boolean; mustChange: boolean;
}

/** Which departments a role may issue tasks to. */
export function assignableRoles(role: Role): Role[] {
  if (role === 'admin' || role === 'management') return ['management', 'academic', 'non_academic', 'it_supervisor'];
  if (role === 'academic') return ['academic'];
  return [];
}

/** Which roles a user may create or edit. */
export function manageableRoles(role: Role): Role[] {
  if (role === 'admin') return Object.keys(ROLES) as Role[];
  if (role === 'management') return ['academic', 'non_academic', 'it_supervisor'];
  return [];
}

export const isLeader = (role: Role) => role === 'admin' || role === 'management';

export const passwordProblem = (p: string) =>
  p.length >= 8 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p)
    ? null
    : 'Use at least 8 characters with an upper-case letter, a lower-case letter and a number.';

export const REPORTS = {
  summary: 'Compliance summary',
  register: 'Task register',
  overdue: 'Overdue tasks',
  staff: 'Staff performance',
  audit: 'Audit trail',
} as const;
export type ReportType = keyof typeof REPORTS;
export const reportsFor = (role: Role) => (Object.keys(REPORTS) as ReportType[]).filter((r) => r !== 'audit' || role === 'admin');

export const EVENT_TYPES = ['Meeting', 'Audit', 'Training', 'Deadline', 'Other'] as const;

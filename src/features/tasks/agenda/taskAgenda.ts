import type { ReminderRuntimeStateMap } from '../../reminders/reminderModel'
import type { Task } from '../taskModel'
import { scheduleWindow, snoozedTime, startOfLocalDay } from '../filters/taskFilters'
import type { TaskListEntry } from '../list/taskHierarchy'
import type { ChecklistRow } from '../../checklists/checklistDraft'

type AgendaTiming = { time: number; overdue: boolean; previousPlan?: boolean; dateOnly?: string | null }
type AgendaRow = AgendaTiming & { key: string } & ({ task: Task } | { check: ChecklistRow })

type TimedEntry = TaskListEntry & Partial<AgendaTiming>

function groupOrder(row: AgendaTiming) {
  if (row.previousPlan) return 1
  return row.overdue ? 0 : 2
}

export function compareAgendaTiming(a: AgendaTiming, b: AgendaTiming) {
  return groupOrder(a) - groupOrder(b) || a.time - b.time || (a.dateOnly ?? '').localeCompare(b.dateOnly ?? '')
}

/** Only the live timeline supplies list times computed for this same filter, clock and reminder state. */
export function buildAgenda(entries: readonly TimedEntry[], checks: readonly ChecklistRow[], filter: 'today' | 'upcoming', now: Date, runtime: ReminderRuntimeStateMap, useListTimes = false): AgendaRow[] {
  const rows: AgendaRow[] = []
  const window = scheduleWindow(filter, now, runtime)
  for (const entry of entries) {
    const { task } = entry
    const timing = useListTimes && entry.time !== undefined && entry.overdue !== undefined
      ? { time: entry.time, overdue: entry.overdue, previousPlan: entry.previousPlan, dateOnly: entry.dateOnly }
      : window.timing(task)
    if (timing) rows.push({ key: 'task:' + task.id, task, ...timing })
  }
  for (const check of checks) {
    if (!check.remindAt) continue
    const time = snoozedTime(runtime, 'checklist', check.id) ?? Date.parse(check.remindAt)
    if (Number.isFinite(time)) rows.push({ key: 'checklist:' + check.id, check, time, overdue: false })
  }
  return rows.sort((a, b) => compareAgendaTiming(a, b) || a.key.localeCompare(b.key))
}

export type GroupedAgendaRow = AgendaRow & { group: string }

export function formatAgendaText(rows: readonly GroupedAgendaRow[], locale: string, labels: { task: string; checklist: string }) {
  const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })
  const dateAndTime = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' })
  const lines: string[] = []
  let previousGroup: string | undefined
  for (const row of rows) {
    if (row.group !== previousGroup) {
      if (lines.length) lines.push('')
      lines.push(row.group)
      previousGroup = row.group
    }
    const time = row.dateOnly ?? (row.overdue ? dateAndTime : clock).format(row.time)
    const label = 'task' in row ? labels.task : labels.checklist
    const title = ('task' in row ? row.task.title : row.check.title).replace(/[\r\n\u2028\u2029]+/g, ' ')
    lines.push(`- [ ] ${time} ${label} ${title}`)
  }
  return lines.join('\n')
}

export type AgendaDay = { date: Date; count: number; firstKey: string | null; firstIndex: number }

export function countAgendaDays(rows: readonly AgendaRow[], now: Date): AgendaDay[] {
  const days = Array.from({ length: 7 }, (_, index): AgendaDay => ({
    date: startOfLocalDay(now, index + 1), count: 0, firstKey: null, firstIndex: -1,
  }))
  const byDate = new Map(days.map(day => [day.date.getTime(), day]))
  rows.forEach((row, index) => {
    const day = byDate.get(startOfLocalDay(new Date(row.time)).getTime())
    if (!day) return
    if (!day.count) {
      day.firstKey = row.key
      day.firstIndex = index
    }
    day.count++
  })
  return days
}

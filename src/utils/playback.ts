import type { DeviceScreen, ScheduleEvent, TargetType } from '../types/signage.ts';

export function matchesTarget(screen: DeviceScreen, type: TargetType, targets: string[]) {
  switch (type) {
    case 'all': return true;
    case 'screen': return targets.includes(screen.id);
    case 'group': return targets.includes(screen.group);
    case 'tag': return screen.tags.some(tag => targets.includes(tag));
  }
}

const priority = { emergency: 4, high_yield: 3, standard: 2, remnant_fill: 1 };

export function localDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function activeSchedule(screen: DeviceScreen, schedules: ScheduleEvent[], now: Date) {
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return schedules.filter(schedule => {
    if (!schedule.isActive || !matchesTarget(screen, schedule.targetType, schedule.targets)) return false;
    const overnight = schedule.endTime < schedule.startTime;
    if (overnight ? time >= schedule.endTime && time < schedule.startTime
      : time < schedule.startTime || time >= schedule.endTime) return false;
    const startDay = new Date(now);
    if (overnight && time < schedule.endTime) startDay.setDate(startDay.getDate() - 1);
    const date = localDate(startDay);
    return date >= schedule.startDate && date <= schedule.endDate && schedule.daysOfWeek.includes(startDay.getDay());
  }).sort((a, b) => priority[b.priority] - priority[a.priority] || b.startTime.localeCompare(a.startTime))[0];
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduleWeekGreedy } from '../js/scheduler.js';

test('scheduleWeekGreedy avoids fixed commitments and places tasks by priority', () => {
  const result = scheduleWeekGreedy(
    {
      commitments: [
        { id: 'c1', title: 'Morning Standup', day: 'Mon', startMin: 420, endMin: 540 },
      ],
      tasks: [
        { id: 't1', title: 'Low Priority', durationMin: 60, priority: 1, allowedDays: ['Mon'] },
        { id: 't2', title: 'High Priority', durationMin: 60, priority: 5, allowedDays: ['Mon'] },
      ],
    },
    { dayStartMin: 420, dayEndMin: 660, stepMin: 30 }
  );

  assert.equal(result.unplaced.length, 0);
  const mon = result.blocksByDay.Mon;
  assert.equal(mon.length, 3);
  assert.equal(mon[0].id, 'c1');
  assert.equal(mon[1].id, 't2');
  assert.equal(mon[1].startMin, 540);
  assert.equal(mon[2].id, 't1');
  assert.equal(mon[2].startMin, 600);
});

test('scheduleWeekGreedy reports unplaced tasks when day window is full', () => {
  const result = scheduleWeekGreedy(
    {
      commitments: [
        { id: 'c1', title: 'All Day Workshop', day: 'Tue', startMin: 420, endMin: 600 },
      ],
      tasks: [
        { id: 't1', title: 'Overflow Task', durationMin: 60, priority: 3, allowedDays: ['Tue'] },
      ],
    },
    { dayStartMin: 420, dayEndMin: 600, stepMin: 30 }
  );

  assert.equal(result.unplaced.length, 1);
  assert.equal(result.unplaced[0].id, 't1');
});

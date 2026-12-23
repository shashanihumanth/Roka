import type { Settings, SettingsPatch } from '@roka/core';
import type { Db } from './db.js';

interface SettingsRow {
  display_timezone: string | null;
  week_start: string;
  time_format: string;
  default_view: string;
}

const SELECT_SETTINGS = `
SELECT display_timezone, week_start, time_format, default_view
FROM settings
WHERE id = 1`;

export function getSettings(db: Db): Settings {
  const row = db.prepare<[], SettingsRow>(SELECT_SETTINGS).get();
  if (row === undefined) {
    throw new Error('The settings row is missing. Restart Roka so migrations can seed it.');
  }

  return {
    displayTimezone: row.display_timezone,
    weekStart: row.week_start as Settings['weekStart'],
    timeFormat: row.time_format as Settings['timeFormat'],
    defaultView: row.default_view as Settings['defaultView'],
  };
}

export function updateSettings(db: Db, patch: SettingsPatch): Settings {
  const assignments: string[] = [];
  const values: (string | null)[] = [];

  if (patch.displayTimezone !== undefined) {
    assignments.push('display_timezone = ?');
    values.push(patch.displayTimezone);
  }
  if (patch.weekStart !== undefined) {
    assignments.push('week_start = ?');
    values.push(patch.weekStart);
  }
  if (patch.timeFormat !== undefined) {
    assignments.push('time_format = ?');
    values.push(patch.timeFormat);
  }
  if (patch.defaultView !== undefined) {
    assignments.push('default_view = ?');
    values.push(patch.defaultView);
  }

  if (assignments.length > 0) {
    db.prepare(`UPDATE settings SET ${assignments.join(', ')} WHERE id = 1`).run(...values);
  }

  return getSettings(db);
}

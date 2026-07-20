const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const path = require('path');

const db = new DatabaseSync(path.join(__dirname, 'tracker.db'));

// Fixed team roster. Edit this list to match your actual team.
const TEAM_MEMBERS = [
  { name: 'Sarah', role: 'QA Engineer' },
  { name: 'James', role: 'Frontend Dev' },
  { name: 'Priya', role: 'Backend Dev' },
  { name: 'Miguel', role: 'Product Manager' },
  { name: 'Aisha', role: 'Designer' },
];

const COMMON_ACTIVITIES = [
  'Development',
  'Code Review',
  'Testing',
  'Bug Fixing',
  'Meeting',
  'Design',
  'Documentation',
  'Deployment',
  'Research',
  'Other',
];

const STATUSES = ['Not Started', 'In Progress', 'Completed'];

db.exec(`
  CREATE TABLE IF NOT EXISTS activities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    person_name TEXT NOT NULL,
    person_role TEXT NOT NULL,
    activity_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Not Started',
    date TEXT NOT NULL,
    status_changed_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )
`);

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function today() {
  return new Date().toISOString().slice(0, 10);
}

function findMember(name) {
  return TEAM_MEMBERS.find((m) => m.name === name);
}

// Identifies the caller from the X-User-Name header. This is a lightweight,
// self-reported identity (no password) meant to stop accidental cross-edits
// on a trusted team, not to provide real authentication.
function getActor(req) {
  return findMember(req.get('X-User-Name') || '');
}

// Static config the frontend needs to render its dropdowns
app.get('/api/config', (req, res) => {
  res.json({ teamMembers: TEAM_MEMBERS, activityOptions: COMMON_ACTIVITIES, statuses: STATUSES });
});

// List activities, optionally filtered by date (defaults to today)
app.get('/api/activities', (req, res) => {
  const date = req.query.date || today();
  const rows = db
    .prepare('SELECT * FROM activities WHERE date = ? ORDER BY person_name, created_at')
    .all(date);
  res.json(rows);
});

// Add a new activity for the signed-in caller
app.post('/api/activities', (req, res) => {
  const actor = getActor(req);
  if (!actor) {
    return res.status(400).json({ error: 'a valid X-User-Name identity is required' });
  }

  const { activity_name } = req.body;
  if (!activity_name || !activity_name.trim()) {
    return res.status(400).json({ error: 'activity_name is required' });
  }

  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO activities (person_name, person_role, activity_name, status, date, status_changed_at, created_at, updated_at)
       VALUES (?, ?, ?, 'Not Started', ?, ?, ?, ?)`
    )
    .run(actor.name, actor.role, activity_name.trim(), today(), now, now, now);

  const row = db.prepare('SELECT * FROM activities WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(row);
});

// Update an activity's status — only the person who owns it may do so
app.patch('/api/activities/:id', (req, res) => {
  const actor = getActor(req);
  if (!actor) {
    return res.status(400).json({ error: 'a valid X-User-Name identity is required' });
  }

  const { id } = req.params;
  const { status } = req.body;

  const existing = db.prepare('SELECT * FROM activities WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'activity not found' });
  }
  if (existing.person_name !== actor.name) {
    return res.status(403).json({ error: 'you can only update your own activities' });
  }
  if (status === undefined || !STATUSES.includes(status)) {
    return res.status(400).json({ error: `status must be one of: ${STATUSES.join(', ')}` });
  }

  const now = new Date().toISOString();
  const statusChangedAt = status !== existing.status ? now : existing.status_changed_at;

  db.prepare('UPDATE activities SET status = ?, status_changed_at = ?, updated_at = ? WHERE id = ?').run(
    status,
    statusChangedAt,
    now,
    id
  );

  const row = db.prepare('SELECT * FROM activities WHERE id = ?').get(id);
  res.json(row);
});

const PORT = process.env.PORT || 3210;
app.listen(PORT, () => {
  console.log(`Team tracker running at http://localhost:${PORT}`);
});

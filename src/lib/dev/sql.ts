// SQL lessons on a real SQLite database (sql.js: SQLite compiled to WebAssembly, downloaded once).
// A query is checked by running the model answer on a fresh copy of the same database and
// comparing the rows, so any correct query passes, not just one spelling of it.

export const SQLJS_VERSION = "1.13.0";
export const SQLJS_BASE = `https://cdn.jsdelivr.net/npm/sql.js@${SQLJS_VERSION}/dist/`;

export const SAMPLE_DB = `
CREATE TABLE students (id INTEGER PRIMARY KEY, name TEXT NOT NULL, grade INTEGER, school TEXT);
CREATE TABLE sensors (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, location TEXT, owner_id INTEGER REFERENCES students(id));
CREATE TABLE readings (id INTEGER PRIMARY KEY, sensor_id INTEGER REFERENCES sensors(id), taken_at TEXT, value REAL);
CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT UNIQUE, password_hash TEXT, is_admin INTEGER DEFAULT 0);
INSERT INTO students VALUES (1,'Chanda',10,'Kabulonga'),(2,'Mutale',11,'Kabulonga'),(3,'Thandiwe',10,'Munali'),(4,'Bwalya',12,'Munali'),(5,'Natasha',11,'Chongwe'),(6,'Kondwani',12,'Chongwe');
INSERT INTO sensors VALUES (1,'temperature','greenhouse',1),(2,'soil moisture','greenhouse',1),(3,'temperature','classroom',3),(4,'light','field',4),(5,'soil moisture','field',5),(6,'humidity','classroom',NULL);
INSERT INTO readings VALUES
 (1,1,'2026-03-01 08:00',21.5),(2,1,'2026-03-01 12:00',29.0),(3,1,'2026-03-01 16:00',26.5),
 (4,2,'2026-03-01 08:00',41.0),(5,2,'2026-03-01 12:00',33.0),(6,2,'2026-03-01 16:00',27.0),
 (7,3,'2026-03-01 08:00',19.0),(8,3,'2026-03-01 12:00',24.0),
 (9,4,'2026-03-01 12:00',830.0),(10,5,'2026-03-01 08:00',18.0),(11,5,'2026-03-01 16:00',12.0);
INSERT INTO users VALUES (1,'admin','5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8',1),(2,'chanda','ef92b778bafe771e89245b89ecbc08a44a4e166c06659911881f383d4473e94f',0);
`;

export type SqlExercise = {
  id: string; title: string; level: "Beginner" | "Intermediate" | "Advanced"; brief: string;
  starter: string; answer: string; ordered: boolean; why: string;
};

export const SQL_EXERCISES: SqlExercise[] = [
  { id: "select-all", title: "See a whole table", level: "Beginner", brief: "Show every column of every student.", starter: "SELECT ", answer: "SELECT * FROM students;", ordered: false, why: "SELECT * is how you first look at an unfamiliar table." },
  { id: "where", title: "Filter rows", level: "Beginner", brief: "Show the name and grade of students in grade 10.", starter: "SELECT name, grade FROM students\nWHERE ", answer: "SELECT name, grade FROM students WHERE grade = 10;", ordered: false, why: "WHERE runs on the database, so only the rows you need travel over the network." },
  { id: "order", title: "Sort results", level: "Beginner", brief: "List all readings' values from highest to lowest (just the value column).", starter: "SELECT value FROM readings\n", answer: "SELECT value FROM readings ORDER BY value DESC;", ordered: true, why: "Without ORDER BY, a database may return rows in any order it likes." },
  { id: "count", title: "Count and group", level: "Intermediate", brief: "How many sensors of each kind are there? Return kind and the count (name the column n).", starter: "SELECT kind, COUNT(*) AS n\nFROM sensors\n", answer: "SELECT kind, COUNT(*) AS n FROM sensors GROUP BY kind;", ordered: false, why: "GROUP BY turns thousands of rows into a summary, the basis of every dashboard." },
  { id: "avg", title: "Average per sensor", level: "Intermediate", brief: "For each sensor_id in readings, show sensor_id and the average value (name it avg_value), only for sensors with an average above 25.", starter: "SELECT sensor_id, AVG(value) AS avg_value\nFROM readings\n", answer: "SELECT sensor_id, AVG(value) AS avg_value FROM readings GROUP BY sensor_id HAVING AVG(value) > 25;", ordered: false, why: "HAVING filters groups after they are summarised; WHERE filters rows before." },
  { id: "join", title: "Join two tables", level: "Intermediate", brief: "Show each sensor's kind and location with its owner's name (column name). Only sensors that have an owner.", starter: "SELECT sensors.kind, sensors.location, students.name\nFROM sensors\n", answer: "SELECT sensors.kind, sensors.location, students.name FROM sensors JOIN students ON students.id = sensors.owner_id;", ordered: false, why: "Data is split across tables to avoid repeating it; JOIN puts it back together." },
  { id: "left-join", title: "Find what is missing", level: "Advanced", brief: "List the names of students who own no sensors (use LEFT JOIN … WHERE … IS NULL).", starter: "SELECT students.name\nFROM students\nLEFT JOIN sensors ON ", answer: "SELECT students.name FROM students LEFT JOIN sensors ON sensors.owner_id = students.id WHERE sensors.id IS NULL;", ordered: false, why: "LEFT JOIN keeps rows with no match, which is how you find gaps in data." },
  { id: "subquery", title: "Readings above average", level: "Advanced", brief: "Show the id and value of every reading higher than the average of all readings of the same sensor.", starter: "SELECT r.id, r.value\nFROM readings r\nWHERE r.value > (\n  \n)", answer: "SELECT r.id, r.value FROM readings r WHERE r.value > (SELECT AVG(value) FROM readings WHERE sensor_id = r.sensor_id);", ordered: false, why: "A correlated subquery is re-run for each row: powerful, and worth knowing when it is slow." },
  { id: "insert", title: "Change data safely", level: "Intermediate", brief: "Add a student named Mwila in grade 9 at Munali (id 7), then select every student in grade 9.", starter: "INSERT INTO students (id, name, grade, school) VALUES (7, 'Mwila', 9, 'Munali');\nSELECT ", answer: "INSERT INTO students (id, name, grade, school) VALUES (7, 'Mwila', 9, 'Munali'); SELECT * FROM students WHERE grade = 9;", ordered: false, why: "Always name the columns in an INSERT, so adding a column later does not break it." },
];

/**
 * SQL injection lesson: a login form whose query is built by pasting text into SQL. Part 1: log in
 * as admin without the password. Part 2: rewrite the query with ? placeholders (parameters).
 */
export const INJECTION = {
  vulnerable: (user: string, hash: string) => `SELECT id, username, is_admin FROM users WHERE username = '${user}' AND password_hash = '${hash}'`,
  starter: "SELECT id, username, is_admin FROM users\nWHERE username = '\" + username + \"' AND password_hash = '\" + hash + \"'",
  fixed: "SELECT id, username, is_admin FROM users WHERE username = ? AND password_hash = ?",
  attack: "admin' --",
};

export type SqlResult = { columns: string[]; values: unknown[][] };

/** Compares two results: the same columns (by count) and the same rows, in order if `ordered`. */
export function sameRows(got: SqlResult | undefined, want: SqlResult | undefined, ordered: boolean): { ok: boolean; why?: string } {
  if (!want) return { ok: !got || got.values.length === 0 };
  if (!got) return { ok: false, why: "Your query returned no result table." };
  if (got.columns.length !== want.columns.length) return { ok: false, why: `Expected ${want.columns.length} column${want.columns.length === 1 ? "" : "s"} (${want.columns.join(", ")}), got ${got.columns.length} (${got.columns.join(", ")}).` };
  if (got.values.length !== want.values.length) return { ok: false, why: `Expected ${want.values.length} row${want.values.length === 1 ? "" : "s"}, got ${got.values.length}.` };
  const norm = (row: unknown[]) => JSON.stringify(row.map((v) => (typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v)));
  const a = got.values.map(norm), b = want.values.map(norm);
  if (ordered) { const i = a.findIndex((r, k) => r !== b[k]); return i < 0 ? { ok: true } : { ok: false, why: `Row ${i + 1} is ${a[i]} but should be ${b[i]} (check ORDER BY).` }; }
  const sa = [...a].sort(), sb = [...b].sort();
  const i = sa.findIndex((r, k) => r !== sb[k]);
  return i < 0 ? { ok: true } : { ok: false, why: `The rows are different: for example ${sb[i]} is expected.` };
}

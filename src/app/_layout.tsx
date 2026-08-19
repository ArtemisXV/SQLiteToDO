import { Stack } from "expo-router";
import { SQLiteDatabase, SQLiteProvider } from "expo-sqlite";
import { SafeAreaProvider, initialWindowMetrics } from "react-native-safe-area-context";

export default function RootLayout() {
  const createTable = async (db: SQLiteDatabase) => {
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS todos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        completed INTEGER NOT NULL DEFAULT 0,
        description TEXT NOT NULL DEFAULT '',
        due_date TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'Personal',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        due_time TEXT NOT NULL DEFAULT '',
        priority TEXT NOT NULL DEFAULT 'Medium',
        repeat_rule TEXT NOT NULL DEFAULT 'None',
        notification_id TEXT NOT NULL DEFAULT '',
        completed_at TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS subtasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        todo_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        completed INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (todo_id) REFERENCES todos(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS profile (
        id INTEGER PRIMARY KEY NOT NULL DEFAULT 1,
        name TEXT NOT NULL DEFAULT 'Artemis',
        email TEXT NOT NULL DEFAULT 'artemis@example.com',
        bio TEXT NOT NULL DEFAULT 'Making every day count.'
      );
      INSERT OR IGNORE INTO profile (id) VALUES (1);
    `);

    const columns = await db.getAllAsync<{ name: string }>("PRAGMA table_info(todos)");
    const names = new Set(columns.map((column) => column.name));
    const migrations = [
      ["description", "ALTER TABLE todos ADD COLUMN description TEXT NOT NULL DEFAULT ''"],
      ["due_date", "ALTER TABLE todos ADD COLUMN due_date TEXT NOT NULL DEFAULT ''"],
      ["category", "ALTER TABLE todos ADD COLUMN category TEXT NOT NULL DEFAULT 'Personal'"],
      ["created_at", "ALTER TABLE todos ADD COLUMN created_at TEXT NOT NULL DEFAULT ''"],
      ["due_time", "ALTER TABLE todos ADD COLUMN due_time TEXT NOT NULL DEFAULT ''"],
      ["priority", "ALTER TABLE todos ADD COLUMN priority TEXT NOT NULL DEFAULT 'Medium'"],
      ["repeat_rule", "ALTER TABLE todos ADD COLUMN repeat_rule TEXT NOT NULL DEFAULT 'None'"],
      ["notification_id", "ALTER TABLE todos ADD COLUMN notification_id TEXT NOT NULL DEFAULT ''"],
      ["completed_at", "ALTER TABLE todos ADD COLUMN completed_at TEXT NOT NULL DEFAULT ''"],
    ] as const;

    for (const [column, sql] of migrations) {
      if (!names.has(column)) await db.execAsync(sql);
    }
  };

  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <SQLiteProvider
        databaseName="todos.db"
        onInit={createTable}
        options={{ useNewConnection: false }}
      >
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" />
        </Stack>
      </SQLiteProvider>
    </SafeAreaProvider>
  );
}

import FontAwesome from "@expo/vector-icons/FontAwesome";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { StatusBar } from "expo-status-bar";
import { useSQLiteContext } from "expo-sqlite";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export type Todo = {
  id: number;
  title: string;
  completed: number;
  description: string;
  due_date: string;
  category: string;
  created_at: string;
  due_time: string;
  priority: "High" | "Medium" | "Low";
  repeat_rule: "None" | "Daily" | "Weekdays" | "Weekly" | "Monthly";
  notification_id: string;
  completed_at: string;
};

type Subtask = { id: number; todo_id: number; title: string; completed: number };

type Profile = { name: string; email: string; bio: string };
type Tab = "today" | "calendar" | "summary" | "profile";

const COLORS = {
  ink: "#12131A",
  muted: "#858997",
  line: "#ECEEF3",
  blue: "#246BFD",
  cyan: "#11C5E8",
  purple: "#713BFF",
  pink: "#FF4D8D",
  surface: "#F6F7FA",
};

const getNotifications = () => {
  if (Platform.OS === "android" && Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return null;
  return require("expo-notifications") as typeof import("expo-notifications");
};

const toDateKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const todayKey = () => toDateKey(new Date());
const tomorrowKey = () => {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return toDateKey(date);
};
const nextRepeatDate = (key: string, rule: Todo["repeat_rule"]) => {
  const date = new Date(`${key}T12:00:00`);
  if (rule === "Daily") date.setDate(date.getDate() + 1);
  if (rule === "Weekdays") {
    do date.setDate(date.getDate() + 1); while (date.getDay() === 0 || date.getDay() === 6);
  }
  if (rule === "Weekly") date.setDate(date.getDate() + 7);
  if (rule === "Monthly") date.setMonth(date.getMonth() + 1);
  return toDateKey(date);
};
const scheduleTaskReminder = async (title: string, date: string, time: string) => {
  if (!date || !time) return "";
  const scheduledAt = new Date(`${date}T${time}:00`);
  if (scheduledAt.getTime() <= Date.now()) return "";
  const Notifications = getNotifications();
  if (!Notifications) return "";
  const permission = await Notifications.getPermissionsAsync();
  if (permission.status !== "granted") return "";
  return Notifications.scheduleNotificationAsync({
    content: { title: "Task reminder", body: title, sound: "default" },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: scheduledAt,
      channelId: "task-reminders",
    },
  });
};
const formatDate = (key: string) => {
  if (!key) return "No date";
  return new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short" }).format(
    new Date(`${key}T12:00:00`),
  );
};

export default function Index() {
  const db = useSQLiteContext();
  const [tab, setTab] = useState<Tab>("today");
  const [todos, setTodos] = useState<Todo[]>([]);
  const [profile, setProfile] = useState<Profile>({ name: "Artemis", email: "", bio: "" });
  const [selectedDate, setSelectedDate] = useState(todayKey());
  const [taskModal, setTaskModal] = useState(false);
  const [profileModal, setProfileModal] = useState(false);
  const [editingTodo, setEditingTodo] = useState<Todo | null>(null);

  const refresh = useCallback(async () => {
    const [items, user] = await Promise.all([
      db.getAllAsync<Todo>("SELECT * FROM todos ORDER BY completed ASC, due_date ASC, id DESC"),
      db.getFirstAsync<Profile>("SELECT name, email, bio FROM profile WHERE id = 1"),
    ]);
    setTodos(items);
    if (user) setProfile(user);
  }, [db]);

  useEffect(() => {
    void refresh().catch(() => Alert.alert("Unable to load your data"));
  }, [refresh]);

  useEffect(() => {
    void (async () => {
      const Notifications = getNotifications();
      if (!Notifications) return;
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldPlaySound: true,
          shouldSetBadge: false,
          shouldShowBanner: true,
          shouldShowList: true,
        }),
      });
      if (Platform.OS === "android") {
        await Notifications.setNotificationChannelAsync("task-reminders", {
          name: "Task reminders",
          importance: Notifications.AndroidImportance.HIGH,
        });
      }
      const permission = await Notifications.getPermissionsAsync();
      if (permission.status !== "granted") await Notifications.requestPermissionsAsync();
    })();
  }, []);

  const selectedTodos = todos.filter((todo) => todo.due_date === selectedDate);
  const completed = todos.filter((todo) => todo.completed).length;

  const toggleTodo = async (todo: Todo) => {
    const isCompleting = !todo.completed;
    if (isCompleting && todo.notification_id) {
      await getNotifications()?.cancelScheduledNotificationAsync(todo.notification_id).catch(() => undefined);
    }
    await db.runAsync("UPDATE todos SET completed = ?, completed_at = ? WHERE id = ?", [
      isCompleting ? 1 : 0,
      isCompleting ? new Date().toISOString() : "",
      todo.id,
    ]);
    if (isCompleting && todo.repeat_rule !== "None" && todo.due_date) {
      const next = nextRepeatDate(todo.due_date, todo.repeat_rule);
      const result = await db.runAsync(
        "INSERT INTO todos (title, description, due_date, due_time, category, priority, repeat_rule) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [todo.title, todo.description, next, todo.due_time, todo.category, todo.priority, todo.repeat_rule],
      );
      const notificationId = await scheduleTaskReminder(todo.title, next, todo.due_time);
      if (notificationId) await db.runAsync("UPDATE todos SET notification_id = ? WHERE id = ?", [notificationId, result.lastInsertRowId]);
    }
    await refresh();
  };

  const removeTodo = (todo: Todo) => {
    Alert.alert("Delete this task?", todo.title, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          if (todo.notification_id) await getNotifications()?.cancelScheduledNotificationAsync(todo.notification_id).catch(() => undefined);
          await db.runAsync("DELETE FROM todos WHERE id = ?", [todo.id]);
          await refresh();
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "right", "bottom", "left"]}>
      <StatusBar style="dark" />
      <View style={styles.app}>
        {tab === "today" && (
          <TodayScreen
            profile={profile}
            todos={todos}
            completed={completed}
            total={todos.length}
            onToggle={toggleTodo}
            onDelete={removeTodo}
            onOpen={setEditingTodo}
            onAdd={() => setTaskModal(true)}
          />
        )}
        {tab === "calendar" && (
          <CalendarScreen
            selected={selectedDate}
            onSelect={setSelectedDate}
            todos={selectedTodos}
            allTodos={todos}
            onToggle={toggleTodo}
            onDelete={removeTodo}
            onOpen={setEditingTodo}
            onAdd={() => setTaskModal(true)}
          />
        )}
        {tab === "summary" && <SummaryScreen todos={todos} />}
        {tab === "profile" && (
          <ProfileScreen profile={profile} todos={todos} onEdit={() => setProfileModal(true)} />
        )}
        <BottomNav active={tab} onChange={setTab} />
      </View>
      <TaskModal
        visible={taskModal}
        initialDate={tab === "calendar" ? selectedDate : todayKey()}
        onClose={() => setTaskModal(false)}
        onSave={async (title, description, dueDate, dueTime, category, priority, repeatRule) => {
          const result = await db.runAsync(
            "INSERT INTO todos (title, description, due_date, due_time, category, priority, repeat_rule, completed) VALUES (?, ?, ?, ?, ?, ?, ?, 0)",
            [title, description, dueDate, dueTime, category, priority, repeatRule],
          );
          const notificationId = await scheduleTaskReminder(title, dueDate, dueTime);
          if (notificationId) await db.runAsync("UPDATE todos SET notification_id = ? WHERE id = ?", [notificationId, result.lastInsertRowId]);
          setTaskModal(false);
          await refresh();
        }}
      />
      <ProfileModal
        visible={profileModal}
        profile={profile}
        onClose={() => setProfileModal(false)}
        onSave={async (value) => {
          await db.runAsync("UPDATE profile SET name = ?, email = ?, bio = ? WHERE id = 1", [
            value.name,
            value.email,
            value.bio,
          ]);
          setProfileModal(false);
          await refresh();
        }}
      />
      <TaskDetailModal
        todo={editingTodo}
        onClose={() => setEditingTodo(null)}
        onSaved={async () => {
          setEditingTodo(null);
          await refresh();
        }}
      />
    </SafeAreaView>
  );
}

function Header({ eyebrow, title, right }: { eyebrow: string; title: string; right?: React.ReactNode }) {
  return (
    <View style={styles.header}>
      <View>
        <Text style={styles.eyebrow}>{eyebrow}</Text>
        <Text style={styles.pageTitle}>{title}</Text>
      </View>
      {right}
    </View>
  );
}

function TodayScreen({ profile, todos, completed, total, onToggle, onDelete, onOpen, onAdd }: {
  profile: Profile; todos: Todo[]; completed: number; total: number;
  onToggle: (todo: Todo) => void; onDelete: (todo: Todo) => void; onOpen: (todo: Todo) => void; onAdd: () => void;
}) {
  const [filter, setFilter] = useState<"today" | "tomorrow" | "upcoming" | "overdue">("today");
  const [search, setSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<"All" | Todo["priority"]>("All");
  const progress = total ? Math.round((completed / total) * 100) : 0;
  const visibleTodos = todos.filter((todo) => {
    if (filter === "today") return todo.due_date === todayKey() || !todo.due_date;
    if (filter === "tomorrow") return todo.due_date === tomorrowKey();
    if (filter === "overdue") return !!todo.due_date && todo.due_date < todayKey() && !todo.completed;
    return todo.due_date > tomorrowKey();
  }).filter((todo) => todo.title.toLowerCase().includes(search.trim().toLowerCase()))
    .filter((todo) => priorityFilter === "All" || todo.priority === priorityFilter);
  const filterTitle = filter === "today" ? "Today’s tasks" : filter === "tomorrow" ? "Tomorrow’s tasks" : filter === "overdue" ? "Overdue tasks" : "Upcoming tasks";
  return (
    <ScrollView contentContainerStyle={styles.screen} showsVerticalScrollIndicator={false}>
      <Header
        eyebrow={`Hello, ${profile.name}`}
        title="Your day"
        right={<View style={styles.avatar}><Text style={styles.avatarText}>{profile.name.charAt(0).toUpperCase()}</Text></View>}
      />
      <View style={styles.hero}>
        <View style={styles.orbOne} /><View style={styles.orbTwo} />
        <Text style={styles.heroLabel}>DAILY FOCUS</Text>
        <Text style={styles.heroTitle}>Make today count</Text>
        <Text style={styles.heroCount}>{completed}/{total} tasks completed</Text>
        <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${progress}%` }]} /></View>
        <Text style={styles.progressText}>{progress}%</Text>
      </View>
      <View style={styles.searchBox}>
        <FontAwesome name="search" size={15} color={COLORS.muted} />
        <TextInput value={search} onChangeText={setSearch} placeholder="Search tasks" style={styles.searchInput} />
      </View>
      <View style={styles.taskFilters}>
        {(["today", "tomorrow", "upcoming", "overdue"] as const).map((item) => (
          <TouchableOpacity
            key={item}
            style={[styles.taskFilter, filter === item && styles.taskFilterActive]}
            onPress={() => setFilter(item)}
          >
            <Text style={[styles.taskFilterText, filter === item && styles.taskFilterTextActive]}>
              {item === "today" ? "Today" : item === "tomorrow" ? "Tomorrow" : item === "overdue" ? "Overdue" : "Upcoming"}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.priorityFilters}>
        {(["All", "High", "Medium", "Low"] as const).map((item) => (
          <TouchableOpacity key={item} style={[styles.priorityFilter, priorityFilter === item && styles.priorityFilterActive]} onPress={() => setPriorityFilter(item)}>
            <Text style={[styles.priorityFilterText, priorityFilter === item && styles.priorityFilterTextActive]}>{item}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
      <SectionTitle title={filterTitle} count={visibleTodos.length} />
      {visibleTodos.length ? visibleTodos.map((todo) => (
        <TaskRow key={todo.id} todo={todo} onToggle={onToggle} onDelete={onDelete} onOpen={onOpen} />
      )) : <EmptyState text={`No ${filter} tasks. Tap + to start planning.`} />}
      <View style={{ height: 100 }} />
      <FloatingAdd onPress={onAdd} />
    </ScrollView>
  );
}

function CalendarScreen({ selected, onSelect, todos, allTodos, onToggle, onDelete, onOpen, onAdd }: {
  selected: string; onSelect: (date: string) => void; todos: Todo[]; allTodos: Todo[];
  onToggle: (todo: Todo) => void; onDelete: (todo: Todo) => void; onOpen: (todo: Todo) => void; onAdd: () => void;
}) {
  const [cursor, setCursor] = useState(() => new Date());
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const cells = [...Array(firstDay).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const taskDates = new Set(allTodos.map((todo) => todo.due_date));
  const monthName = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(cursor);
  return (
    <ScrollView contentContainerStyle={styles.screen} showsVerticalScrollIndicator={false}>
      <Header eyebrow="Plan ahead" title="Calendar" />
      <View style={styles.calendarCard}>
        <View style={styles.monthHeader}>
          <TouchableOpacity onPress={() => setCursor(new Date(year, month - 1, 1))}><FontAwesome name="chevron-left" size={16} /></TouchableOpacity>
          <Text style={styles.monthTitle}>{monthName}</Text>
          <TouchableOpacity onPress={() => setCursor(new Date(year, month + 1, 1))}><FontAwesome name="chevron-right" size={16} /></TouchableOpacity>
        </View>
        <View style={styles.weekRow}>{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <Text key={d} style={styles.weekText}>{d}</Text>)}</View>
        <View style={styles.daysGrid}>
          {cells.map((day, index) => {
            if (!day) return <View key={`blank-${index}`} style={styles.dayCell} />;
            const key = toDateKey(new Date(year, month, day));
            const active = key === selected;
            return (
              <TouchableOpacity key={key} style={[styles.dayCell, active && styles.dayActive]} onPress={() => onSelect(key)}>
                <Text style={[styles.dayText, active && styles.dayTextActive]}>{day}</Text>
                {taskDates.has(key) && <View style={[styles.dateDot, active && { backgroundColor: "white" }]} />}
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
      <SectionTitle title={formatDate(selected)} count={todos.length} />
      {todos.length ? todos.map((todo) => <TaskRow key={todo.id} todo={todo} onToggle={onToggle} onDelete={onDelete} onOpen={onOpen} />) : <EmptyState text="No tasks scheduled for this day." />}
      <View style={{ height: 100 }} /><FloatingAdd onPress={onAdd} />
    </ScrollView>
  );
}

function SummaryScreen({ todos }: { todos: Todo[] }) {
  const completed = todos.filter((todo) => todo.completed).length;
  const today = todos.filter((todo) => todo.due_date === todayKey());
  const categories = ["Personal", "Work", "Study"].map((name) => ({ name, count: todos.filter((t) => t.category === name).length }));
  const percent = todos.length ? Math.round((completed / todos.length) * 100) : 0;
  const week = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(); date.setDate(date.getDate() - (6 - index));
    const key = toDateKey(date);
    return {
      key,
      label: new Intl.DateTimeFormat("en-US", { weekday: "narrow" }).format(date),
      count: todos.filter((todo) => todo.completed_at.startsWith(key)).length,
    };
  });
  const maxWeek = Math.max(1, ...week.map((day) => day.count));
  return (
    <ScrollView contentContainerStyle={styles.screen} showsVerticalScrollIndicator={false}>
      <Header eyebrow="Your progress at a glance" title="Daily summary" />
      <View style={styles.summaryHero}>
        <View style={styles.scoreCircle}><Text style={styles.score}>{percent}%</Text></View>
        <View style={{ flex: 1 }}><Text style={styles.summaryTitle}>Great work!</Text><Text style={styles.summaryCopy}>You completed {completed} of {todos.length} total tasks.</Text></View>
      </View>
      <View style={styles.metricRow}>
        <Metric icon="check" value={`${today.filter((t) => t.completed).length}`} label="Done today" color={COLORS.blue} />
        <Metric icon="clock-o" value={`${today.filter((t) => !t.completed).length}`} label="Pending" color={COLORS.pink} />
      </View>
      <SectionTitle title="Last 7 days" count={week.reduce((sum, day) => sum + day.count, 0)} />
      <View style={styles.weekChart}>
        {week.map((day) => <View key={day.key} style={styles.weekBarColumn}><Text style={styles.weekValue}>{day.count}</Text><View style={styles.weekBarTrack}><View style={[styles.weekBar, { height: `${Math.max(8, (day.count / maxWeek) * 100)}%` }]} /></View><Text style={styles.weekLabel}>{day.label}</Text></View>)}
      </View>
      <SectionTitle title="Categories" count={todos.length} />
      <View style={styles.categoryCard}>
        {categories.map((category, index) => (
          <View key={category.name} style={styles.categoryRow}>
            <View style={[styles.categoryIcon, { backgroundColor: ["#E9F2FF", "#F3EBFF", "#FFF0E5"][index] }]}><FontAwesome name={["user", "briefcase", "book"][index] as "user"} size={16} color={[COLORS.blue, COLORS.purple, "#FF8B38"][index]} /></View>
            <Text style={styles.categoryName}>{category.name}</Text><Text style={styles.categoryCount}>{category.count} tasks</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function ProfileScreen({ profile, todos, onEdit }: { profile: Profile; todos: Todo[]; onEdit: () => void }) {
  return (
    <ScrollView contentContainerStyle={styles.screen} showsVerticalScrollIndicator={false}>
      <Header eyebrow="My account" title="Profile" />
      <View style={styles.profileCard}>
        <View style={styles.bigAvatar}><Text style={styles.bigAvatarText}>{profile.name.charAt(0).toUpperCase()}</Text></View>
        <Text style={styles.profileName}>{profile.name}</Text><Text style={styles.profileEmail}>{profile.email}</Text>
        <Text style={styles.profileBio}>{profile.bio}</Text>
        <TouchableOpacity style={styles.editButton} onPress={onEdit}><FontAwesome name="pencil" color="white" /><Text style={styles.editButtonText}>Edit profile</Text></TouchableOpacity>
      </View>
      <View style={styles.profileStats}>
        <View><Text style={styles.profileStatValue}>{todos.length}</Text><Text style={styles.profileStatLabel}>All tasks</Text></View>
        <View style={styles.divider} />
        <View><Text style={styles.profileStatValue}>{todos.filter((t) => t.completed).length}</Text><Text style={styles.profileStatLabel}>Completed</Text></View>
        <View style={styles.divider} />
        <View><Text style={styles.profileStatValue}>{todos.filter((t) => !t.completed).length}</Text><Text style={styles.profileStatLabel}>In progress</Text></View>
      </View>
    </ScrollView>
  );
}

function TaskRow({ todo, onToggle, onDelete, onOpen }: { todo: Todo; onToggle: (todo: Todo) => void; onDelete: (todo: Todo) => void; onOpen: (todo: Todo) => void }) {
  return (
    <Pressable style={styles.taskRow} onPress={() => onOpen(todo)} onLongPress={() => onDelete(todo)}>
      <TouchableOpacity style={[styles.check, !!todo.completed && styles.checked]} onPress={(event) => { event.stopPropagation(); onToggle(todo); }}>
        {!!todo.completed && <FontAwesome name="check" size={12} color="white" />}
      </TouchableOpacity>
      <View style={{ flex: 1 }}><Text style={[styles.taskTitle, !!todo.completed && styles.strike]}>{todo.title}</Text><Text style={styles.taskMeta}>{todo.priority}  •  {todo.category}  •  {formatDate(todo.due_date)}{todo.due_time ? ` at ${todo.due_time}` : ""}</Text>{!!todo.description && <Text numberOfLines={1} style={styles.taskDescription}>{todo.description}</Text>}</View>
      <TouchableOpacity onPress={(event) => { event.stopPropagation(); onDelete(todo); }} style={styles.more}><FontAwesome name="ellipsis-h" size={18} color={COLORS.muted} /></TouchableOpacity>
    </Pressable>
  );
}

function TaskModal({ visible, initialDate, onClose, onSave }: { visible: boolean; initialDate: string; onClose: () => void; onSave: (title: string, description: string, date: string, time: string, category: string, priority: Todo["priority"], repeatRule: Todo["repeat_rule"]) => Promise<void> }) {
  const [title, setTitle] = useState(""); const [description, setDescription] = useState(""); const [date, setDate] = useState(initialDate); const [time, setTime] = useState(""); const [category, setCategory] = useState("Personal"); const [priority, setPriority] = useState<Todo["priority"]>("Medium"); const [repeatRule, setRepeatRule] = useState<Todo["repeat_rule"]>("None");
  useEffect(() => { if (visible) setDate(initialDate); }, [visible, initialDate]);
  const quickDates = useMemo(() => [0, 1, 2].map((offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return toDateKey(d); }), []);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.modalBackdrop} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={[styles.modalSheet, styles.detailSheet]}>
          <View style={styles.modalHandle} /><View style={styles.modalHeader}><Text style={styles.modalTitle}>New task</Text><TouchableOpacity onPress={onClose}><FontAwesome name="times" size={20} /></TouchableOpacity></View>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <Text style={styles.fieldLabel}>DUE DATE</Text><View style={styles.chips}>{quickDates.map((key, i) => <TouchableOpacity key={key} style={[styles.chip, date === key && styles.chipActive]} onPress={() => setDate(key)}><Text style={[styles.chipText, date === key && styles.chipTextActive]}>{["Today", "Tomorrow", "In 2 days"][i]}</Text></TouchableOpacity>)}</View>
          <Text style={styles.fieldLabel}>CUSTOM DATE (YYYY-MM-DD)</Text><TextInput style={styles.input} value={date} onChangeText={setDate} placeholder="2026-08-13" />
          <Text style={styles.fieldLabel}>REMINDER TIME (HH:MM)</Text><TextInput style={styles.input} value={time} onChangeText={setTime} placeholder="09:00" keyboardType="numbers-and-punctuation" />
          <Text style={styles.fieldLabel}>CATEGORY</Text><View style={styles.chips}>{["Personal", "Work", "Study"].map((item) => <TouchableOpacity key={item} style={[styles.chip, category === item && styles.chipActive]} onPress={() => setCategory(item)}><Text style={[styles.chipText, category === item && styles.chipTextActive]}>{item}</Text></TouchableOpacity>)}</View>
          <Text style={styles.fieldLabel}>PRIORITY</Text><View style={styles.chips}>{(["High", "Medium", "Low"] as const).map((item) => <TouchableOpacity key={item} style={[styles.chip, priority === item && styles.chipActive]} onPress={() => setPriority(item)}><Text style={[styles.chipText, priority === item && styles.chipTextActive]}>{item}</Text></TouchableOpacity>)}</View>
          <Text style={styles.fieldLabel}>REPEAT</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>{(["None", "Daily", "Weekdays", "Weekly", "Monthly"] as const).map((item) => <TouchableOpacity key={item} style={[styles.chip, repeatRule === item && styles.chipActive]} onPress={() => setRepeatRule(item)}><Text style={[styles.chipText, repeatRule === item && styles.chipTextActive]}>{item}</Text></TouchableOpacity>)}</ScrollView>
          <Text style={styles.fieldLabel}>TITLE</Text><TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="e.g. Send the weekly report" />
          <Text style={styles.fieldLabel}>DESCRIPTION</Text><TextInput style={[styles.input, styles.textArea]} value={description} onChangeText={setDescription} multiline placeholder="Additional details (optional)" />
          <TouchableOpacity style={styles.primaryButton} onPress={async () => { if (!title.trim()) return Alert.alert("Please enter a task title"); await onSave(title.trim(), description.trim(), date, time, category, priority, repeatRule); setTitle(""); setDescription(""); setTime(""); }}><Text style={styles.primaryButtonText}>Create task</Text></TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function TaskDetailModal({ todo, onClose, onSaved }: { todo: Todo | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const db = useSQLiteContext();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [category, setCategory] = useState("Personal");
  const [priority, setPriority] = useState<Todo["priority"]>("Medium");
  const [repeatRule, setRepeatRule] = useState<Todo["repeat_rule"]>("None");
  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [newSubtask, setNewSubtask] = useState("");

  const loadSubtasks = useCallback(async (todoId: number) => {
    setSubtasks(await db.getAllAsync<Subtask>("SELECT * FROM subtasks WHERE todo_id = ? ORDER BY id", [todoId]));
  }, [db]);

  useEffect(() => {
    if (!todo) return;
    setTitle(todo.title); setDescription(todo.description); setDate(todo.due_date); setTime(todo.due_time);
    setCategory(todo.category); setPriority(todo.priority); setRepeatRule(todo.repeat_rule);
    void loadSubtasks(todo.id);
  }, [todo, loadSubtasks]);

  if (!todo) return null;

  const save = async () => {
    if (!title.trim()) return Alert.alert("Please enter a task title");
    if (todo.notification_id) await getNotifications()?.cancelScheduledNotificationAsync(todo.notification_id).catch(() => undefined);
    const notificationId = await scheduleTaskReminder(title.trim(), date, time);
    await db.runAsync(
      "UPDATE todos SET title = ?, description = ?, due_date = ?, due_time = ?, category = ?, priority = ?, repeat_rule = ?, notification_id = ? WHERE id = ?",
      [title.trim(), description.trim(), date, time, category, priority, repeatRule, notificationId, todo.id],
    );
    await onSaved();
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.modalBackdrop} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={[styles.modalSheet, styles.detailSheet]}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}><Text style={styles.modalTitle}>Task details</Text><TouchableOpacity onPress={onClose}><FontAwesome name="times" size={20} /></TouchableOpacity></View>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <Text style={styles.fieldLabel}>TITLE</Text><TextInput style={styles.input} value={title} onChangeText={setTitle} />
            <Text style={styles.fieldLabel}>DESCRIPTION</Text><TextInput style={[styles.input, styles.textArea]} value={description} onChangeText={setDescription} multiline />
            <View style={styles.twoColumns}><View style={{ flex: 1 }}><Text style={styles.fieldLabel}>DUE DATE</Text><TextInput style={styles.input} value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" /></View><View style={{ width: 105 }}><Text style={styles.fieldLabel}>TIME</Text><TextInput style={styles.input} value={time} onChangeText={setTime} placeholder="09:00" /></View></View>
            <Text style={styles.fieldLabel}>PRIORITY</Text><View style={styles.chips}>{(["High", "Medium", "Low"] as const).map((item) => <TouchableOpacity key={item} style={[styles.chip, priority === item && styles.chipActive]} onPress={() => setPriority(item)}><Text style={[styles.chipText, priority === item && styles.chipTextActive]}>{item}</Text></TouchableOpacity>)}</View>
            <Text style={styles.fieldLabel}>CATEGORY</Text><View style={styles.chips}>{["Personal", "Work", "Study"].map((item) => <TouchableOpacity key={item} style={[styles.chip, category === item && styles.chipActive]} onPress={() => setCategory(item)}><Text style={[styles.chipText, category === item && styles.chipTextActive]}>{item}</Text></TouchableOpacity>)}</View>
            <Text style={styles.fieldLabel}>REPEAT</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>{(["None", "Daily", "Weekdays", "Weekly", "Monthly"] as const).map((item) => <TouchableOpacity key={item} style={[styles.chip, repeatRule === item && styles.chipActive]} onPress={() => setRepeatRule(item)}><Text style={[styles.chipText, repeatRule === item && styles.chipTextActive]}>{item}</Text></TouchableOpacity>)}</ScrollView>
            <Text style={styles.fieldLabel}>CHECKLIST ({subtasks.filter((item) => item.completed).length}/{subtasks.length})</Text>
            {subtasks.map((item) => <TouchableOpacity key={item.id} style={styles.subtaskRow} onPress={async () => { await db.runAsync("UPDATE subtasks SET completed = ? WHERE id = ?", [item.completed ? 0 : 1, item.id]); await loadSubtasks(todo.id); }}><View style={[styles.subtaskCheck, !!item.completed && styles.checked]}>{!!item.completed && <FontAwesome name="check" size={10} color="white" />}</View><Text style={[styles.subtaskText, !!item.completed && styles.strike]}>{item.title}</Text><TouchableOpacity onPress={async () => { await db.runAsync("DELETE FROM subtasks WHERE id = ?", [item.id]); await loadSubtasks(todo.id); }}><FontAwesome name="trash-o" size={17} color={COLORS.muted} /></TouchableOpacity></TouchableOpacity>)}
            <View style={styles.addSubtask}><TextInput style={[styles.input, { flex: 1 }]} value={newSubtask} onChangeText={setNewSubtask} placeholder="Add a checklist item" /><TouchableOpacity style={styles.smallAdd} onPress={async () => { if (!newSubtask.trim()) return; await db.runAsync("INSERT INTO subtasks (todo_id, title) VALUES (?, ?)", [todo.id, newSubtask.trim()]); setNewSubtask(""); await loadSubtasks(todo.id); }}><FontAwesome name="plus" color="white" /></TouchableOpacity></View>
            <TouchableOpacity style={styles.primaryButton} onPress={save}><Text style={styles.primaryButtonText}>Save task</Text></TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function ProfileModal({ visible, profile, onClose, onSave }: { visible: boolean; profile: Profile; onClose: () => void; onSave: (profile: Profile) => Promise<void> }) {
  const [value, setValue] = useState(profile); useEffect(() => setValue(profile), [profile, visible]);
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}><KeyboardAvoidingView style={styles.modalBackdrop} behavior={Platform.OS === "ios" ? "padding" : undefined}><View style={styles.modalSheet}><View style={styles.modalHandle} /><View style={styles.modalHeader}><Text style={styles.modalTitle}>Edit profile</Text><TouchableOpacity onPress={onClose}><FontAwesome name="times" size={20} /></TouchableOpacity></View>{(["name", "email", "bio"] as const).map((field) => <View key={field}><Text style={styles.fieldLabel}>{field === "name" ? "NAME" : field === "email" ? "EMAIL" : "BIO"}</Text><TextInput style={[styles.input, field === "bio" && styles.textArea]} value={value[field]} multiline={field === "bio"} onChangeText={(text) => setValue({ ...value, [field]: text })} /></View>)}<TouchableOpacity style={styles.primaryButton} onPress={() => onSave(value)}><Text style={styles.primaryButtonText}>Save changes</Text></TouchableOpacity></View></KeyboardAvoidingView></Modal>;
}

function BottomNav({ active, onChange }: { active: Tab; onChange: (tab: Tab) => void }) {
  const items: { key: Tab; icon: "home" | "calendar" | "bar-chart" | "user"; label: string }[] = [{ key: "today", icon: "home", label: "Today" }, { key: "calendar", icon: "calendar", label: "Calendar" }, { key: "summary", icon: "bar-chart", label: "Summary" }, { key: "profile", icon: "user", label: "Profile" }];
  return <View style={styles.bottomNav}>{items.map((item) => <TouchableOpacity key={item.key} style={styles.navItem} onPress={() => onChange(item.key)}><View style={styles.navIcon}><FontAwesome name={item.icon} size={20} color={active === item.key ? COLORS.blue : "#78A3FF"} /></View><Text style={[styles.navLabel, active === item.key && styles.navLabelActive]}>{item.label}</Text></TouchableOpacity>)}</View>;
}

function SectionTitle({ title, count }: { title: string; count: number }) { return <View style={styles.sectionHeader}><Text style={styles.sectionTitle}>{title}</Text><Text style={styles.sectionCount}>{count} tasks</Text></View>; }
function EmptyState({ text }: { text: string }) { return <View style={styles.empty}><FontAwesome name="check-circle-o" size={32} color="#BFC4D0" /><Text style={styles.emptyText}>{text}</Text></View>; }
function FloatingAdd({ onPress }: { onPress: () => void }) { return <TouchableOpacity style={styles.fab} onPress={onPress}><FontAwesome name="plus" size={24} color="white" /></TouchableOpacity>; }
function Metric({ icon, value, label, color }: { icon: "check" | "clock-o"; value: string; label: string; color: string }) { return <View style={styles.metric}><View style={[styles.metricIcon, { backgroundColor: color }]}><FontAwesome name={icon} size={18} color="white" /></View><Text style={styles.metricValue}>{value}</Text><Text style={styles.metricLabel}>{label}</Text></View>; }

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "white" }, app: { flex: 1, backgroundColor: "white" }, screen: { paddingHorizontal: 22, paddingTop: 20, paddingBottom: 124 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 22 }, eyebrow: { fontSize: 13, color: COLORS.muted, marginBottom: 3 }, pageTitle: { fontSize: 32, lineHeight: 36, fontWeight: "900", color: COLORS.ink },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: COLORS.ink, alignItems: "center", justifyContent: "center" }, avatarText: { color: "white", fontWeight: "800", fontSize: 18 },
  hero: { height: 225, borderRadius: 32, backgroundColor: COLORS.cyan, padding: 24, overflow: "hidden", marginBottom: 26 }, orbOne: { position: "absolute", width: 210, height: 210, borderRadius: 105, backgroundColor: COLORS.purple, right: -55, top: 10, opacity: 0.85 }, orbTwo: { position: "absolute", width: 150, height: 150, borderRadius: 75, backgroundColor: COLORS.pink, right: 25, bottom: -75, opacity: 0.65 }, heroLabel: { color: "white", fontSize: 11, letterSpacing: 2, fontWeight: "800" }, heroTitle: { color: "white", fontSize: 28, lineHeight: 32, fontWeight: "900", width: "75%", marginTop: 14 }, heroCount: { color: "white", fontSize: 14, marginTop: 28 }, progressTrack: { height: 7, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.35)", marginTop: 12, width: "82%", overflow: "hidden" }, progressFill: { height: "100%", backgroundColor: "white", borderRadius: 4 }, progressText: { color: "white", fontWeight: "800", position: "absolute", right: 22, bottom: 20 },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 4, marginBottom: 12 }, sectionTitle: { fontSize: 21, fontWeight: "900", color: COLORS.ink }, sectionCount: { fontSize: 12, color: COLORS.muted },
  searchBox: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 18, backgroundColor: COLORS.surface, paddingHorizontal: 14, marginBottom: 12 }, searchInput: { flex: 1, paddingVertical: 12, color: COLORS.ink },
  taskFilters: { flexDirection: "row", gap: 8, marginBottom: 18 }, taskFilter: { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: 18, backgroundColor: "#EEF4FF" }, taskFilterActive: { backgroundColor: COLORS.blue }, taskFilterText: { color: COLORS.blue, fontSize: 12, fontWeight: "700" }, taskFilterTextActive: { color: "white" },
  priorityFilters: { gap: 8, paddingBottom: 16 }, priorityFilter: { paddingHorizontal: 15, paddingVertical: 8, borderRadius: 16, borderWidth: 1, borderColor: "#DCE7FF" }, priorityFilterActive: { backgroundColor: "#E7F0FF", borderColor: COLORS.blue }, priorityFilterText: { color: "#78A3FF", fontSize: 11, fontWeight: "700" }, priorityFilterTextActive: { color: COLORS.blue },
  taskRow: { minHeight: 76, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: COLORS.line, paddingVertical: 12 }, check: { width: 27, height: 27, borderRadius: 14, borderWidth: 1.5, borderColor: "#CDD1DA", alignItems: "center", justifyContent: "center", marginRight: 13 }, checked: { backgroundColor: COLORS.blue, borderColor: COLORS.blue }, taskTitle: { fontSize: 16, fontWeight: "700", color: COLORS.ink }, strike: { color: "#A9ACB5", textDecorationLine: "line-through" }, taskMeta: { fontSize: 11, color: COLORS.blue, marginTop: 5, fontWeight: "600" }, taskDescription: { fontSize: 12, color: COLORS.muted, marginTop: 3 }, more: { padding: 10 },
  empty: { alignItems: "center", padding: 30, borderRadius: 22, backgroundColor: COLORS.surface }, emptyText: { color: COLORS.muted, marginTop: 8, textAlign: "center" }, fab: { position: "absolute", right: 23, bottom: 105, width: 58, height: 58, borderRadius: 29, backgroundColor: COLORS.ink, alignItems: "center", justifyContent: "center", shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 12, elevation: 6 },
  calendarCard: { borderRadius: 28, backgroundColor: COLORS.surface, padding: 18, marginBottom: 24 }, monthHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }, monthTitle: { fontSize: 18, fontWeight: "800" }, weekRow: { flexDirection: "row" }, weekText: { width: "14.285%", textAlign: "center", fontSize: 11, color: COLORS.muted, fontWeight: "700" }, daysGrid: { flexDirection: "row", flexWrap: "wrap", marginTop: 9 }, dayCell: { width: "14.285%", aspectRatio: 1, alignItems: "center", justifyContent: "center", borderRadius: 20 }, dayActive: { backgroundColor: COLORS.ink }, dayText: { fontSize: 14, fontWeight: "600" }, dayTextActive: { color: "white" }, dateDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: COLORS.pink, marginTop: 2 },
  summaryHero: { flexDirection: "row", alignItems: "center", padding: 22, borderRadius: 28, backgroundColor: COLORS.purple, marginBottom: 16 }, scoreCircle: { width: 88, height: 88, borderRadius: 44, borderWidth: 8, borderColor: "rgba(255,255,255,0.4)", backgroundColor: "rgba(255,255,255,0.14)", alignItems: "center", justifyContent: "center", marginRight: 18 }, score: { color: "white", fontSize: 22, fontWeight: "900" }, summaryTitle: { color: "white", fontSize: 21, fontWeight: "900" }, summaryCopy: { color: "rgba(255,255,255,0.78)", marginTop: 6, lineHeight: 19 }, metricRow: { flexDirection: "row", gap: 12, marginBottom: 24 }, metric: { flex: 1, padding: 18, borderRadius: 24, backgroundColor: COLORS.surface }, metricIcon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" }, metricValue: { fontSize: 27, fontWeight: "900", marginTop: 14 }, metricLabel: { color: COLORS.muted, fontSize: 12 }, categoryCard: { borderRadius: 24, borderWidth: 1, borderColor: COLORS.line, paddingHorizontal: 16 }, categoryRow: { flexDirection: "row", alignItems: "center", paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: COLORS.line }, categoryIcon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", marginRight: 12 }, categoryName: { flex: 1, fontWeight: "700" }, categoryCount: { color: COLORS.muted, fontSize: 12 },
  weekChart: { height: 180, flexDirection: "row", alignItems: "flex-end", justifyContent: "space-around", padding: 16, borderRadius: 24, backgroundColor: COLORS.surface, marginBottom: 24 }, weekBarColumn: { flex: 1, height: "100%", alignItems: "center", justifyContent: "flex-end" }, weekValue: { fontSize: 10, color: COLORS.muted, marginBottom: 5 }, weekBarTrack: { height: 110, width: 16, borderRadius: 8, backgroundColor: "#DFE9FF", justifyContent: "flex-end", overflow: "hidden" }, weekBar: { width: "100%", borderRadius: 8, backgroundColor: COLORS.blue }, weekLabel: { fontSize: 11, color: COLORS.muted, marginTop: 7 },
  profileCard: { alignItems: "center", padding: 26, borderRadius: 30, backgroundColor: COLORS.surface }, bigAvatar: { width: 92, height: 92, borderRadius: 46, backgroundColor: COLORS.blue, alignItems: "center", justifyContent: "center" }, bigAvatarText: { color: "white", fontSize: 38, fontWeight: "900" }, profileName: { fontSize: 25, fontWeight: "900", marginTop: 14 }, profileEmail: { color: COLORS.muted, marginTop: 3 }, profileBio: { color: "#5D6170", marginTop: 14, textAlign: "center" }, editButton: { flexDirection: "row", gap: 8, backgroundColor: COLORS.ink, borderRadius: 18, paddingHorizontal: 20, paddingVertical: 12, marginTop: 18 }, editButtonText: { color: "white", fontWeight: "700" }, profileStats: { flexDirection: "row", justifyContent: "space-around", alignItems: "center", padding: 22, marginTop: 18, borderRadius: 24, borderWidth: 1, borderColor: COLORS.line }, profileStatValue: { textAlign: "center", fontSize: 22, fontWeight: "900" }, profileStatLabel: { color: COLORS.muted, fontSize: 11, marginTop: 4 }, divider: { width: 1, height: 35, backgroundColor: COLORS.line },
  bottomNav: { position: "absolute", left: 22, right: 22, bottom: 10, height: 84, borderRadius: 42, backgroundColor: "white", flexDirection: "row", alignItems: "center", justifyContent: "space-around", paddingHorizontal: 8, shadowColor: "#10121A", shadowOpacity: 0.14, shadowRadius: 22, elevation: 12, borderWidth: 1, borderColor: "#F0F1F5" }, navItem: { alignItems: "center", justifyContent: "center", width: 72 }, navIcon: { height: 32, alignItems: "center", justifyContent: "center" }, navLabel: { fontSize: 10, color: "#78A3FF", marginTop: 2 }, navLabelActive: { color: COLORS.blue, fontWeight: "800" },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(16,18,26,0.45)" }, modalSheet: { backgroundColor: "white", borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 24, paddingBottom: 30 }, detailSheet: { maxHeight: "92%" }, modalHandle: { width: 44, height: 5, borderRadius: 3, backgroundColor: "#D9DCE3", alignSelf: "center", marginBottom: 18 }, modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }, modalTitle: { fontSize: 27, fontWeight: "900" }, fieldLabel: { fontSize: 11, color: COLORS.muted, fontWeight: "700", marginTop: 12, marginBottom: 7 }, chips: { flexDirection: "row", gap: 8 }, chip: { borderWidth: 1, borderColor: "#D9DCE3", paddingHorizontal: 15, paddingVertical: 9, borderRadius: 18 }, chipActive: { backgroundColor: COLORS.ink, borderColor: COLORS.ink }, chipText: { fontSize: 12, fontWeight: "600" }, chipTextActive: { color: "white" }, input: { borderWidth: 1, borderColor: "#DFE2E8", borderRadius: 16, paddingHorizontal: 15, paddingVertical: 12, fontSize: 14, backgroundColor: "white" }, textArea: { minHeight: 70, textAlignVertical: "top" }, twoColumns: { flexDirection: "row", gap: 10 }, subtaskRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.line }, subtaskCheck: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: "#CDD1DA", alignItems: "center", justifyContent: "center" }, subtaskText: { flex: 1, color: COLORS.ink }, addSubtask: { flexDirection: "row", gap: 8, marginTop: 10 }, smallAdd: { width: 46, borderRadius: 15, backgroundColor: COLORS.blue, alignItems: "center", justifyContent: "center" }, primaryButton: { backgroundColor: COLORS.ink, alignItems: "center", paddingVertical: 16, borderRadius: 18, marginTop: 20 }, primaryButtonText: { color: "white", fontWeight: "800", fontSize: 15 },
});

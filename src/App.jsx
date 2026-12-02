import { useEffect, useMemo, useState } from "react";
import { Plus, ChevronDown, ListFilter, CheckCircle2, Clock3, CircleAlert, ClipboardList, ArrowUpRight, ArrowRight, CalendarDays } from "lucide-react";
import AuthForm from "./components/AuthForm.jsx";
import SystemBanner from "./components/SystemBanner.jsx";
import Navbar from "./components/Navbar.jsx";
import Sidebar from "./components/Sidebar.jsx";
import TaskCard from "./components/TaskCard.jsx";
import TaskForm from "./components/TaskForm.jsx";
import { createTask as createTaskRequest, getTasks, updateTask as updateTaskRequest, uploadTaskAttachment } from "./api.js";
import "./App.css";

const filters = ["All tasks", "To Do", "In Progress", "Completed"];
const apiStatus = { "To Do": "todo", "In Progress": "in-progress", Completed: "completed" };
const displayStatus = { todo: "To Do", "in-progress": "In Progress", completed: "Completed" };

function readSession() {
  try {
    const token = sessionStorage.getItem("pulseworks_token");
    if (!token) return null;
    return {
      token,
      user: JSON.parse(sessionStorage.getItem("pulseworks_user") || "null"),
    };
  } catch {
    return null;
  }
}

function toViewTask(task) {
  const assignee = task.assignedTo && typeof task.assignedTo === "object" ? task.assignedTo.name : "";
  const due = task.dueDate ? new Date(task.dueDate) : null;
  return {
    id: task._id,
    title: task.title,
    description: task.description || "",
    priority: task.priority ? task.priority[0].toUpperCase() + task.priority.slice(1) : "Medium",
    status: displayStatus[task.status] || "To Do",
    assignee: assignee || "",
    initials: assignee ? assignee.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase() : "",
    dueDate: due && !Number.isNaN(due.getTime()) ? due.toISOString().slice(0, 10) : "",
    attachments: Array.isArray(task.attachments) ? task.attachments : [],
  };
}

function replaceTask(current, id, taskDocument) {
  const updated = toViewTask(taskDocument);
  return current.map((task) => task.id === id
    ? { ...task, ...updated, assignee: updated.assignee || task.assignee, initials: updated.initials || task.initials }
    : task);
}

export default function App() {
  const [auth, setAuth] = useState(readSession);
  const [tasks, setTasks] = useState([]);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [pageError, setPageError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All tasks");
  const [activePage, setActivePage] = useState("Dashboard");
  const [formOpen, setFormOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    if (!auth?.token) {
      setTasks([]);
      return undefined;
    }

    let active = true;
    setTasksLoading(true);
    setPageError("");
    getTasks(auth.token)
      .then((result) => {
        if (active) setTasks((result.tasks || []).map(toViewTask));
      })
      .catch((error) => {
        if (active) setPageError(`Could not load tasks: ${error.message}`);
      })
      .finally(() => {
        if (active) setTasksLoading(false);
      });

    return () => {
      active = false;
    };
  }, [auth?.token]);

  const filteredTasks = useMemo(() => tasks.filter((task) => {
    const attachmentNames = task.attachments.map((attachment) => attachment.originalName || "").join(" ");
    const matchesSearch = `${task.title} ${task.description} ${task.assignee} ${attachmentNames}`.toLowerCase().includes(search.toLowerCase());
    const matchesFilter = filter === "All tasks" || task.status === filter;
    return matchesSearch && matchesFilter;
  }), [tasks, search, filter]);

  const completed = tasks.filter((task) => task.status === "Completed").length;
  const inProgress = tasks.filter((task) => task.status === "In Progress").length;
  const today = new Date().toISOString().slice(0, 10);
  const overdue = tasks.filter((task) => task.status !== "Completed" && task.dueDate && task.dueDate < today).length;

  function handleAuthenticated(result) {
    const nextAuth = { token: result.token, user: result.user || null };
    sessionStorage.setItem("pulseworks_token", nextAuth.token);
    sessionStorage.setItem("pulseworks_user", JSON.stringify(nextAuth.user));
    setAuth(nextAuth);
    setPageError("");
  }

  function handleLogout() {
    sessionStorage.removeItem("pulseworks_token");
    sessionStorage.removeItem("pulseworks_user");
    setAuth(null);
    setTasks([]);
    setPageError("");
  }

  async function createTask(data) {
    setPageError("");
    const response = await createTaskRequest(auth.token, {
      title: data.title,
      description: data.description,
      priority: data.priority.toLowerCase(),
      status: apiStatus[data.status],
      ...(data.dueDate ? { dueDate: data.dueDate } : {}),
    });
    if (!response.task) throw new Error("The server did not return the saved task.");
    const created = toViewTask(response.task);
    setTasks((current) => [created, ...current]);
    setFilter("All tasks");
    setSearch("");
  }

  async function changeStatus(id, status) {
    setPageError("");
    try {
      const response = await updateTaskRequest(auth.token, id, { status: apiStatus[status] });
      if (!response.task) throw new Error("The server did not return the updated task.");
      setTasks((current) => replaceTask(current, id, response.task));
    } catch (error) {
      setPageError(`Could not update task: ${error.message}`);
    }
  }

  async function attachImage(id, file) {
    const response = await uploadTaskAttachment(auth.token, id, file);
    if (!response.task) throw new Error("The server did not return the task after upload.");
    setTasks((current) => replaceTask(current, id, response.task));
  }

  if (!auth?.token) return <AuthForm onAuthenticated={handleAuthenticated} />;

  const dateLabel = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const firstName = auth.user?.name?.split(/\s+/)[0] || "there";

  return (
    <div className="app-shell">
      <SystemBanner />
      <Navbar onMenuClick={() => setSidebarOpen(true)} search={search} onSearchChange={setSearch} user={auth.user} onLogout={handleLogout} />
      <div className="workspace-layout">
        <Sidebar active={activePage} onNavigate={setActivePage} open={sidebarOpen} onClose={() => setSidebarOpen(false)} taskCount={tasks.length} />
        <main className="main-content">
          <div className="page-topline"><div className="breadcrumb">Workspace <span>/</span> <strong>{activePage}</strong></div><div className="date-label"><CalendarDays size={15} /> {dateLabel}</div></div>
          <section className="welcome-row"><div><div className="welcome-kicker"><span className="welcome-dot" /> YOUR WORKSPACE</div><h1>Welcome back, {firstName} <span className="wave">✦</span></h1><p>Your tasks are synced with your PulseWorks account.</p></div><button className="button button-primary create-button" onClick={() => setFormOpen(true)}><Plus size={18} /> Create task</button></section>
          {pageError && <p className="app-error" role="alert">{pageError}</p>}
          <section className="stats-grid" aria-label="Task summary">
            <StatCard label="Total tasks" value={tasks.length} note="From your account" icon={<ClipboardList size={18} />} tone="purple" />
            <StatCard label="In progress" value={inProgress} note="Currently being worked on" icon={<Clock3 size={18} />} tone="blue" />
            <StatCard label="Completed" value={completed} note="Tasks finished" icon={<CheckCircle2 size={18} />} tone="green" />
            <StatCard label="Overdue" value={overdue} note="Need your attention" icon={<CircleAlert size={18} />} tone="orange" />
          </section>
          <section className="tasks-section">
            <div className="section-heading"><div><h2>My tasks <span className="task-total">{tasks.length}</span></h2><p>Stay on top of your priorities.</p></div><button className="text-button" onClick={() => { setFilter("All tasks"); setSearch(""); }}>View all tasks <ArrowRight size={15} /></button></div>
            <div className="task-toolbar"><div className="filter-tabs" role="tablist" aria-label="Filter tasks">{filters.map((item) => <button key={item} role="tab" aria-selected={filter === item} className={filter === item ? "filter-active" : ""} onClick={() => setFilter(item)}>{item}{item === "All tasks" && <span>{tasks.length}</span>}</button>)}</div><button className="filter-button" onClick={() => setFilter(filter === "All tasks" ? "To Do" : "All tasks")}><ListFilter size={15} /> Filter <ChevronDown size={14} /></button></div>
            {tasksLoading ? <div className="empty-state"><p>Loading your tasks…</p></div> : <div className="task-list">{filteredTasks.length ? filteredTasks.map((task) => <TaskCard key={task.id} task={task} onStatusChange={changeStatus} onUploadAttachment={attachImage} />) : <div className="empty-state"><div className="empty-icon"><ClipboardList size={24} /></div><h3>No tasks found</h3><p>{tasks.length ? "Try changing your search or filter." : "Create a task to get started."}</p><button className="button button-secondary" onClick={() => { setSearch(""); setFilter("All tasks"); }}>Clear filters</button></div>}</div>}
            <div className="tasks-footer"><span>Showing <strong>{filteredTasks.length}</strong> of <strong>{tasks.length}</strong> tasks</span><button onClick={() => setFormOpen(true)}>Add another task <ArrowUpRight size={14} /></button></div>
          </section>
          <footer className="app-footer"><span>© 2026 PulseWorks AI</span><span><i className="status-dot" /> Workspace secured with enterprise-grade protection</span></footer>
        </main>
      </div>
      {formOpen && <TaskForm onClose={() => setFormOpen(false)} onCreate={createTask} />}
    </div>
  );
}

function StatCard({ label, value, note, icon, tone }) {
  return <article className="stat-card"><div className={`stat-icon stat-${tone}`}>{icon}</div><div className="stat-label">{label}</div><div className="stat-value">{value}</div><div className="stat-note">{note}</div></article>;
}

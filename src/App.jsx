import { useMemo, useState } from "react";
import { Plus, ChevronDown, ListFilter, CheckCircle2, Clock3, CircleAlert, ClipboardList, ArrowUpRight, ArrowRight, CalendarDays } from "lucide-react";
import SystemBanner from "./components/SystemBanner.jsx";
import Navbar from "./components/Navbar.jsx";
import Sidebar from "./components/Sidebar.jsx";
import TaskCard from "./components/TaskCard.jsx";
import TaskForm from "./components/TaskForm.jsx";
import { initialTasks } from "./data/tasks.js";
import "./App.css";

const filters = ["All tasks", "To Do", "In Progress", "Completed"];

export default function App() {
  const [tasks, setTasks] = useState(initialTasks);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All tasks");
  const [activePage, setActivePage] = useState("Dashboard");
  const [formOpen, setFormOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const filteredTasks = useMemo(() => tasks.filter((task) => {
    const matchesSearch = `${task.title} ${task.description} ${task.project} ${task.assignee}`.toLowerCase().includes(search.toLowerCase());
    const matchesFilter = filter === "All tasks" || task.status === filter;
    return matchesSearch && matchesFilter;
  }), [tasks, search, filter]);

  const completed = tasks.filter((task) => task.status === "Completed").length;
  const inProgress = tasks.filter((task) => task.status === "In Progress").length;
  const overdue = tasks.filter((task) => task.status !== "Completed" && task.dueDate < new Date().toISOString().slice(0, 10)).length;

  function createTask(data) {
    const initials = data.assignee.split(" ").map((part) => part[0]).join("").slice(0, 2);
    setTasks((current) => [{ ...data, id: `PW-${1050 + current.length}`, initials }, ...current]);
    setFilter("All tasks");
  }

  function changeStatus(id, status) {
    setTasks((current) => current.map((task) => task.id === id ? { ...task, status } : task));
  }

  const dateLabel = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  return (
    <div className="app-shell">
      <SystemBanner />
      <Navbar onMenuClick={() => setSidebarOpen(true)} search={search} onSearchChange={setSearch} />
      <div className="workspace-layout">
        <Sidebar active={activePage} onNavigate={setActivePage} open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
        <main className="main-content">
          <div className="page-topline"><div className="breadcrumb">Workspace <span>/</span> <strong>{activePage}</strong></div><div className="date-label"><CalendarDays size={15} /> {dateLabel}</div></div>
          <section className="welcome-row"><div><div className="welcome-kicker"><span className="welcome-dot" /> YOUR WORKSPACE</div><h1>Good morning, Yasinta <span className="wave">✦</span></h1><p>Here’s what’s happening with your team today.</p></div><button className="button button-primary create-button" onClick={() => setFormOpen(true)}><Plus size={18} /> Create task</button></section>
          <section className="stats-grid" aria-label="Task summary">
            <StatCard label="Total tasks" value={tasks.length} note="Across all projects" icon={<ClipboardList size={18} />} tone="purple" />
            <StatCard label="In progress" value={inProgress} note="Currently being worked on" icon={<Clock3 size={18} />} tone="blue" />
            <StatCard label="Completed" value={completed} note="Tasks finished" icon={<CheckCircle2 size={18} />} tone="green" />
            <StatCard label="Overdue" value={overdue} note="Need your attention" icon={<CircleAlert size={18} />} tone="orange" />
          </section>
          <section className="tasks-section">
            <div className="section-heading"><div><h2>My tasks <span className="task-total">{tasks.length}</span></h2><p>Stay on top of your priorities.</p></div><button className="text-button" onClick={() => { setFilter("All tasks"); setSearch(""); }}>View all tasks <ArrowRight size={15} /></button></div>
            <div className="task-toolbar"><div className="filter-tabs" role="tablist" aria-label="Filter tasks">{filters.map((item) => <button key={item} role="tab" aria-selected={filter === item} className={filter === item ? "filter-active" : ""} onClick={() => setFilter(item)}>{item}{item === "All tasks" && <span>{tasks.length}</span>}</button>)}</div><button className="filter-button" onClick={() => setFilter(filter === "All tasks" ? "To Do" : "All tasks")}><ListFilter size={15} /> Filter <ChevronDown size={14} /></button></div>
            <div className="task-list">{filteredTasks.length ? filteredTasks.map((task) => <TaskCard key={task.id} task={task} onStatusChange={changeStatus} />) : <div className="empty-state"><div className="empty-icon"><ClipboardList size={24} /></div><h3>No tasks found</h3><p>Try changing your search or filter, or create a new task.</p><button className="button button-secondary" onClick={() => { setSearch(""); setFilter("All tasks"); }}>Clear filters</button></div>}</div>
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
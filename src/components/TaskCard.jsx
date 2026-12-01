import { CalendarDays, MoreHorizontal, CircleCheck, Circle } from "lucide-react";

const statusClass = { "To Do": "todo", "In Progress": "progress", Completed: "completed" };

export default function TaskCard({ task, onStatusChange }) {
  const completed = task.status === "Completed";
  return (
    <article className={`task-card ${completed ? "task-complete" : ""}`}>
      <button className={`task-check ${completed ? "checked" : ""}`} aria-label={completed ? "Mark task incomplete" : "Mark task complete"} onClick={() => onStatusChange(task.id, completed ? "To Do" : "Completed")}>
        {completed ? <CircleCheck size={20} /> : <Circle size={20} />}
      </button>
      <div className="task-main">
        <div className="task-title-row"><h3>{task.title}</h3><button className="icon-button task-more" aria-label={`More options for ${task.title}`}><MoreHorizontal size={19} /></button></div>
        <p className="task-description">{task.description}</p>
        <div className="task-meta">
          <span className={`priority-badge priority-${task.priority.toLowerCase()}`}><i />{task.priority}</span>
          <span className={`status-badge status-${statusClass[task.status]}`}>{task.status}</span>
          <span className="task-project">{task.project}</span>
        </div>
      </div>
      <div className="task-side">
        <div className="task-due"><CalendarDays size={14} /><span>{new Date(`${task.dueDate}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span></div>
        <div className="task-assignee"><span className="avatar avatar-small">{task.initials || task.assignee.split(" ").map((part) => part[0]).join("").slice(0, 2)}</span><span>{task.assignee}</span></div>
      </div>
    </article>
  );
}
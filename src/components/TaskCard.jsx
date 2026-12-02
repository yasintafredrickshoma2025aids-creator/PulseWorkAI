import { useState } from "react";
import { CalendarDays, MoreHorizontal, CircleCheck, Circle, Paperclip } from "lucide-react";

const statusClass = { "To Do": "todo", "In Progress": "progress", Completed: "completed" };

export default function TaskCard({ task, onStatusChange, onUploadAttachment }) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const completed = task.status === "Completed";
  const dueDate = task.dueDate
    ? new Date(`${task.dueDate}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })
    : null;

  async function handleFileChange(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    setUploadError("");
    if (file.size > 5 * 1024 * 1024) {
      setUploadError("Image must be 5 MB or smaller.");
      return;
    }

    setUploading(true);
    try {
      await onUploadAttachment(task.id, file);
    } catch (error) {
      setUploadError(error.message || "Attachment upload failed. Please try again.");
    } finally {
      setUploading(false);
    }
  }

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
          {task.project && <span className="task-project">{task.project}</span>}
          <label className={`attachment-upload ${uploading ? "is-uploading" : ""}`}>
            <Paperclip size={13} />
            <span>{uploading ? "Uploading…" : "Attach image"}</span>
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={uploading} onChange={handleFileChange} />
          </label>
        </div>
        {uploadError && <p className="attachment-error" role="alert">{uploadError}</p>}
        {task.attachments?.length > 0 && (
          <div className="task-attachments" aria-label="Task attachments">
            {task.attachments.map((attachment) => (
              <a key={attachment._id || attachment.publicId || attachment.url} href={attachment.url} target="_blank" rel="noreferrer">
                <Paperclip size={12} /> {attachment.originalName || "View attachment"}
              </a>
            ))}
          </div>
        )}
      </div>
      <div className="task-side">
        {dueDate && <div className="task-due"><CalendarDays size={14} /><span>{dueDate}</span></div>}
        {task.assignee && <div className="task-assignee"><span className="avatar avatar-small">{task.initials}</span><span>{task.assignee}</span></div>}
      </div>
    </article>
  );
}
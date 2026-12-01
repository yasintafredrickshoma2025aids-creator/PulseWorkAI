import { useState } from "react";
import { X, CalendarDays } from "lucide-react";
import { taskSchema } from "../schemas/taskSchema";

const blankTask = { title: "", description: "", priority: "Medium", status: "To Do", assignee: "", project: "", dueDate: "" };
const team = ["Olivia Chen", "Marcus Lee", "Ava Patel", "Noah Williams", "Sofia Garcia", "Ethan Brooks"];
const projects = ["Product launch", "Customer experience", "Security", "Analytics", "Workspace redesign", "Platform"];

export default function TaskForm({ onClose, onCreate }) {
  const [values, setValues] = useState(blankTask);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");

  function updateField(event) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
    setFormError("");
  }

  function handleSubmit(event) {
    event.preventDefault();
    const result = taskSchema.safeParse(values);
    if (!result.success) {
      const nextErrors = {};
      result.error.issues.forEach((issue) => { nextErrors[issue.path[0]] = issue.message; });
      setErrors(nextErrors);
      setFormError("Please correct the highlighted fields to continue.");
      return;
    }
    onCreate(result.data);
    setValues(blankTask);
    setErrors({});
    onClose();
  }

  const fieldClass = (name) => `form-control ${errors[name] ? "has-error" : ""}`;

  return (
    <div className="modal-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="task-modal" role="dialog" aria-modal="true" aria-labelledby="task-form-title">
        <div className="modal-header"><div><span className="modal-eyebrow">TASK MANAGEMENT</span><h2 id="task-form-title">Create a new task</h2><p>Set up a task and keep your team moving forward.</p></div><button className="icon-button" onClick={onClose} aria-label="Close form"><X size={20} /></button></div>
        <form onSubmit={handleSubmit} noValidate>
          <div className="form-body">
            <div className="form-field full-field"><label htmlFor="title">Task title <span>*</span></label><input id="title" name="title" value={values.title} onChange={updateField} placeholder="e.g. Prepare launch checklist" maxLength={100} aria-invalid={Boolean(errors.title)} />{errors.title && <small className="field-error">{errors.title}</small>}</div>
            <div className="form-field full-field"><label htmlFor="description">Description <span>*</span></label><textarea id="description" name="description" value={values.description} onChange={updateField} placeholder="Describe what needs to be done..." rows={3} maxLength={500} aria-invalid={Boolean(errors.description)} />{errors.description && <small className="field-error">{errors.description}</small>}<small className="character-count">{values.description.length}/500</small></div>
            <div className="form-field"><label htmlFor="priority">Priority</label><select id="priority" name="priority" value={values.priority} onChange={updateField}><option>Low</option><option>Medium</option><option>High</option></select>{errors.priority && <small className="field-error">{errors.priority}</small>}</div>
            <div className="form-field"><label htmlFor="status">Status</label><select id="status" name="status" value={values.status} onChange={updateField}><option>To Do</option><option>In Progress</option><option>Completed</option></select>{errors.status && <small className="field-error">{errors.status}</small>}</div>
            <div className="form-field"><label htmlFor="assignee">Assignee <span>*</span></label><select id="assignee" name="assignee" value={values.assignee} onChange={updateField}><option value="">Select teammate</option>{team.map((person) => <option key={person}>{person}</option>)}</select>{errors.assignee && <small className="field-error">{errors.assignee}</small>}</div>
            <div className="form-field"><label htmlFor="project">Project <span>*</span></label><select id="project" name="project" value={values.project} onChange={updateField}><option value="">Select project</option>{projects.map((project) => <option key={project}>{project}</option>)}</select>{errors.project && <small className="field-error">{errors.project}</small>}</div>
            <div className="form-field full-field"><label htmlFor="dueDate">Due date <span>*</span></label><div className="date-input-wrap"><input id="dueDate" type="date" name="dueDate" value={values.dueDate} onChange={updateField} /><CalendarDays size={16} /></div>{errors.dueDate && <small className="field-error">{errors.dueDate}</small>}</div>
            {formError && <p className="form-error-summary" role="alert">{formError}</p>}
          </div>
          <div className="modal-footer"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary">Create task <span>↗</span></button></div>
        </form>
      </section>
    </div>
  );
}
const today = new Date();
const dateAfter = (days) => {
  const date = new Date(today);
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
};

export const initialTasks = [
  { id: "PW-1048", title: "Finalize Q4 product roadmap", description: "Review milestones with product and engineering before the quarterly planning meeting.", priority: "High", status: "In Progress", assignee: "Olivia Chen", project: "Product launch", dueDate: dateAfter(2), initials: "OC" },
  { id: "PW-1047", title: "Update customer onboarding flow", description: "Simplify the first-run experience and verify the updated help content.", priority: "Medium", status: "To Do", assignee: "Marcus Lee", project: "Customer experience", dueDate: dateAfter(4), initials: "ML" },
  { id: "PW-1046", title: "Audit workspace permissions", description: "Check role assignments and document access for all active teams.", priority: "High", status: "To Do", assignee: "Ava Patel", project: "Security", dueDate: dateAfter(1), initials: "AP" },
  { id: "PW-1045", title: "Prepare weekly analytics report", description: "Summarize activation, retention, and task completion trends for leadership.", priority: "Low", status: "Completed", assignee: "Noah Williams", project: "Analytics", dueDate: dateAfter(-1), initials: "NW" },
  { id: "PW-1044", title: "Design mobile dashboard states", description: "Create responsive empty, loading, and error states for the dashboard.", priority: "Medium", status: "In Progress", assignee: "Sofia Garcia", project: "Workspace redesign", dueDate: dateAfter(5), initials: "SG" },
  { id: "PW-1043", title: "Review API documentation", description: "Align endpoint examples with the latest workspace API behavior.", priority: "Low", status: "Completed", assignee: "Ethan Brooks", project: "Platform", dueDate: dateAfter(-2), initials: "EB" },
];
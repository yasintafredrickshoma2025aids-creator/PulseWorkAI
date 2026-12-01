import { z } from "zod";

export const taskSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(100, "Title cannot exceed 100 characters"),
  description: z.string().trim().min(10, "Description must be at least 10 characters").max(500, "Description cannot exceed 500 characters"),
  priority: z.enum(["Low", "Medium", "High"]),
  status: z.enum(["To Do", "In Progress", "Completed"]),
  assignee: z.string().trim().min(1, "Please choose an assignee"),
  project: z.string().trim().min(1, "Please choose a project"),
  dueDate: z.string().min(1, "Please select a due date").refine((value) => !Number.isNaN(Date.parse(value)), "Enter a valid date"),
}).strict();

export function validateTask(input) {
  return taskSchema.safeParse(input);
}
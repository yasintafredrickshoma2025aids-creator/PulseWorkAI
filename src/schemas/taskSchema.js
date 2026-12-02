import { z } from "zod";

export const taskSchema = z.object({
  title: z.string().trim().min(2, "Title must be at least 2 characters").max(160, "Title cannot exceed 160 characters"),
  description: z.string().trim().min(1, "Description is required").max(5000, "Description cannot exceed 5000 characters"),
  priority: z.enum(["Low", "Medium", "High"]),
  status: z.enum(["To Do", "In Progress", "Completed"]),
  dueDate: z.string().optional().default("").refine((value) => !value || !Number.isNaN(Date.parse(value)), "Enter a valid date"),
}).strict();

export function validateTask(input) {
  return taskSchema.safeParse(input);
}
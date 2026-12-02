const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api").replace(/\/+$/, "");

async function request(path, { token, method = "GET", body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  let requestBody;
  if (body instanceof FormData) {
    requestBody = body;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    requestBody = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { method, headers, body: requestBody });
  } catch {
    throw new Error(`Cannot reach the PulseWorks API at ${API_BASE_URL}. Check that the backend is running.`);
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.message || `Request failed with status ${response.status}.`);
  }
  return data;
}

export function login(email, password) {
  return request("/auth/login", { method: "POST", body: { email, password } });
}

export function register(name, email, password) {
  return request("/auth/register", { method: "POST", body: { name, email, password } });
}

export function getTasks(token) {
  return request("/tasks", { token });
}

export function createTask(token, task) {
  return request("/tasks", { token, method: "POST", body: task });
}

export function updateTask(token, taskId, updates) {
  return request(`/tasks/${encodeURIComponent(taskId)}`, { token, method: "PATCH", body: updates });
}

export function uploadTaskAttachment(token, taskId, file) {
  const formData = new FormData();
  formData.append("attachment", file);
  return request(`/tasks/${encodeURIComponent(taskId)}/attachments`, {
    token,
    method: "POST",
    body: formData,
  });
}

const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/$/, "");

export function authRequest(path: string, options: RequestInit = {}) {
  return fetch(`${API_URL}/api/${path}`, { ...options, credentials: "include", cache: "no-store" });
}

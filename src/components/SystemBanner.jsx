import { useState } from "react";
import { X, ShieldCheck } from "lucide-react";

export default function SystemBanner() {
  const [visible, setVisible] = useState(true);
  if (!visible) return null;

  const appName = import.meta.env.VITE_APP_NAME || "PulseWorks AI";
  const environment = (import.meta.env.VITE_APP_ENV || import.meta.env.MODE || "development").toLowerCase();
  const isProduction = environment === "production";

  return (
    <div className="system-banner">
      <span className="banner-icon"><ShieldCheck size={15} /></span>
      <span><strong>{appName}</strong> workspace is running in <span className={`environment-pill ${isProduction ? "production" : "development"}`}>{environment}</span></span>
      <span className="banner-note">Your workspace is protected</span>
      <button className="icon-button banner-close" aria-label="Dismiss system banner" onClick={() => setVisible(false)}><X size={16} /></button>
    </div>
  );
}
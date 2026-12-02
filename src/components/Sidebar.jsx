import { LayoutDashboard, CheckSquare, FolderKanban, Files, Users, Settings, HelpCircle, X } from "lucide-react";

const items = [
  { label: "Dashboard", icon: LayoutDashboard },
  { label: "My Tasks", icon: CheckSquare },
  { label: "Projects", icon: FolderKanban },
  { label: "Documents", icon: Files },
  { label: "Team", icon: Users },
];

export default function Sidebar({ active, onNavigate, open, onClose, taskCount }) {
  return (
    <>
      {open && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={onClose} />}
      <aside className={`sidebar ${open ? "sidebar-open" : ""}`}>
        <div className="sidebar-mobile-heading"><span>Workspace</span><button className="icon-button" onClick={onClose} aria-label="Close sidebar"><X size={18} /></button></div>
        <div className="workspace-switcher">
          <div className="workspace-logo">P</div>
          <div><strong>PulseWorks Inc.</strong><small>Enterprise workspace</small></div>
          <span className="switcher-chevron">⌄</span>
        </div>
        <p className="sidebar-label">WORKSPACE</p>
        <nav className="sidebar-nav">
          {items.map(({ label, icon: Icon, count }) => (
            <button key={label} className={`sidebar-link ${active === label ? "active" : ""}`} onClick={() => { onNavigate(label); onClose(); }}>
              <Icon size={18} strokeWidth={1.8} /><span>{label}</span>{label === "My Tasks" ? <span className="nav-count">{taskCount}</span> : count && <span className="nav-count">{count}</span>}
            </button>
          ))}
        </nav>
        <p className="sidebar-label sidebar-label-spaced">PERSONAL</p>
        <button className={`sidebar-link ${active === "Settings" ? "active" : ""}`} onClick={() => { onNavigate("Settings"); onClose(); }}><Settings size={18} strokeWidth={1.8} /><span>Settings</span></button>
        <div className="sidebar-bottom">
          <div className="upgrade-card">
            <div className="upgrade-icon"><SparklesFallback /></div>
            <strong>Unlock your team’s potential</strong>
            <p>Get more done with advanced AI tools.</p>
            <button onClick={() => onNavigate("Plans")}>Explore plans <span>↗</span></button>
          </div>
          <button className="sidebar-link help-link" onClick={() => onNavigate("Help & support")}><HelpCircle size={18} /><span>Help &amp; support</span></button>
          <div className="sidebar-footer"><span className="status-dot" /> All systems operational</div>
        </div>
      </aside>
    </>
  );
}

function SparklesFallback() {
  return <span className="sparkles-fallback">✦</span>;
}
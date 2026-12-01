import { Bell, Search, Menu, Sparkles, ChevronDown } from "lucide-react";

export default function Navbar({ onMenuClick, search, onSearchChange }) {
  return (
    <header className="navbar">
      <button className="icon-button mobile-menu" aria-label="Open navigation" onClick={onMenuClick}><Menu size={20} /></button>
      <div className="brand-mark"><Sparkles size={19} strokeWidth={2.4} /></div>
      <div className="brand-name">PulseWorks <span>AI</span></div>
      <div className="nav-search">
        <Search size={17} />
        <input aria-label="Search tasks" placeholder="Search anything..." value={search} onChange={(event) => onSearchChange(event.target.value)} />
        <kbd>⌘ K</kbd>
      </div>
      <div className="navbar-actions">
        <button className="icon-button notification-button" aria-label="Notifications"><Bell size={19} /><i /></button>
        <div className="nav-divider" />
        <button className="profile-button" aria-label="User profile">
          <span className="avatar avatar-purple">YS</span>
          <span className="profile-copy"><strong>Yasinta Shoma</strong><small>Workspace admin</small></span>
          <ChevronDown size={15} className="profile-chevron" />
        </button>
      </div>
    </header>
  );
}
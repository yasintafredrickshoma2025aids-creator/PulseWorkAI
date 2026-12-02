import { Bell, Search, Menu, Sparkles, LogOut } from "lucide-react";

export default function Navbar({ onMenuClick, search, onSearchChange, user, onLogout }) {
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
        <button className="profile-button" aria-label={`Sign out ${user?.name || "user"}`} onClick={onLogout} title="Sign out">
          <span className="avatar avatar-purple">{(user?.name || user?.email || "U").slice(0, 1).toUpperCase()}</span>
          <span className="profile-copy"><strong>{user?.name || user?.email || "Signed in"}</strong><small>Sign out</small></span>
          <LogOut size={15} className="profile-chevron" />
        </button>
      </div>
    </header>
  );
}
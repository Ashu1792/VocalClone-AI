import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { getInitials } from '../utils/authValidation';
import UserProfileModal from './UserProfileModal';
import ThemeToggle from './ThemeToggle';
import {
  Mic,
  LayoutDashboard,
  Library,
  History,
  BarChart3,
  Database,
  Users,
  User,
} from 'lucide-react';

export default function Navbar() {
  const location = useLocation();
  const { user, isAdmin } = useAuth();
  const [isProfileOpen, setIsProfileOpen] = useState(false);

  const links = [
    { to: '/dashboard', label: 'Studio', icon: LayoutDashboard },
    { to: '/voices', label: 'Voices', icon: Library },
    { to: '/history', label: 'Vault', icon: History },
    { to: '/records', label: 'DB Records', icon: Database },
    { to: '/analytics', label: 'Analytics', icon: BarChart3 },
    ...(isAdmin ? [{ to: '/users', label: 'Users', icon: Users }] : []),
  ];

  return (
    <>
      <nav className="bg-white/90 dark:bg-dark-900/85 backdrop-blur-xl border-b border-slate-200/80 dark:border-white/10 px-4 sm:px-8 py-3 sticky top-0 z-40 transition-colors">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
          {/* Brand Logo */}
          <Link to="/dashboard" className="flex items-center gap-3 group shrink-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 via-sky-500 to-teal-400 flex items-center justify-center shadow-md shadow-sky-500/20 group-hover:scale-105 transition-transform">
              <Mic size={20} className="text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                  VocalClone <span className="gradient-text">AI</span>
                </span>
              </div>
              <p className="text-[10px] text-slate-500 dark:text-gray-400 font-medium hidden sm:block">
                Few-Shot Neural Voice Cloning Engine
              </p>
            </div>
          </Link>

          {/* Navigation Links + Theme Toggle + User Profile */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="flex items-center bg-slate-100/90 dark:bg-dark-850/80 p-1 rounded-xl border border-slate-200 dark:border-white/5">
              {links.map((link) => {
                const Icon = link.icon;
                const isActive = location.pathname === link.to;
                return (
                  <Link
                    key={link.to}
                    to={link.to}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      isActive
                        ? 'bg-gradient-to-r from-indigo-600 to-sky-500 text-white shadow-sm'
                        : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-gray-200 hover:bg-white dark:hover:bg-dark-750'
                    }`}
                  >
                    <Icon size={15} />
                    <span className="hidden md:inline">{link.label}</span>
                  </Link>
                );
              })}
            </div>

            <ThemeToggle />

            {/* User Profile Trigger Button */}
            {user ? (
              <button
                type="button"
                onClick={() => setIsProfileOpen(true)}
                className="relative flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-xl bg-white dark:bg-dark-850 hover:bg-slate-100 dark:hover:bg-dark-750 border border-slate-200 dark:border-white/10 hover:border-violet-400 dark:hover:border-primary-500/40 transition-all text-left shadow-sm"
                title="Account Settings & Profile"
              >
                <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-violet-600 to-sky-500 flex items-center justify-center text-white text-xs font-bold">
                  {getInitials(user.name)}
                </div>
                <div className="hidden xl:block">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white block leading-tight">
                    {user.name.split(' ')[0]}
                  </span>
                  <span className="text-[10px] text-slate-500 dark:text-gray-400 block leading-tight uppercase">
                    {isAdmin ? 'Admin' : 'Researcher'}
                  </span>
                </div>
              </button>
            ) : (
              <Link
                to="/login"
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-white bg-violet-600 hover:bg-violet-500 transition-colors"
              >
                <User size={15} /> Sign In
              </Link>
            )}
          </div>
        </div>
      </nav>

      {/* User Profile Modal */}
      <UserProfileModal
        isOpen={isProfileOpen}
        onClose={() => setIsProfileOpen(false)}
      />
    </>
  );
}

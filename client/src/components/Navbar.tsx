import { Link } from 'react-router-dom'
import { MessageSquare, Settings, LogOut, User } from 'react-feather'
import { useAuthStore } from '../store/authStore.ts'

export default function Navbar() {
  const { user, token, signOut } = useAuthStore()
  const isAuthenticated = !!user && !!token

  return (
    <div className="navbar bg-base-200 px-4">
      <div className="navbar-start">
        <Link to="/" className="btn btn-ghost text-xl font-bold font-mono">llm-on-demand</Link>
      </div>

      <div className="navbar-end gap-2">
        {isAuthenticated ? (
          <>
            <Link to="/chat" className="btn btn-ghost btn-sm gap-1 hidden sm:flex">
              <MessageSquare size={15} />
              Chat
            </Link>

            <div className="dropdown dropdown-end">
              <div tabIndex={0} role="button" className="btn btn-ghost btn-circle">
                <User size={20} />
              </div>
              <ul
                tabIndex={0}
                className="menu menu-sm dropdown-content mt-3 z-[1] p-2 shadow bg-base-100 rounded-box w-48"
              >
                <li className="menu-title text-xs opacity-50 truncate px-4 py-1">{user.email}</li>
                <li>
                  <Link to="/settings">
                    <Settings size={14} /> Settings
                  </Link>
                </li>
                <li>
                  <button onClick={signOut}>
                    <LogOut size={14} /> Sign out
                  </button>
                </li>
              </ul>
            </div>
          </>
        ) : (
          <>
            <Link to="/signin" className="btn btn-ghost btn-sm">Sign in</Link>
          </>
        )}
      </div>
    </div>
  )
}

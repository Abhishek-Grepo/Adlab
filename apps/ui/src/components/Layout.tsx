import { NavLink, Outlet } from 'react-router-dom'
import { BarChart3, Layers, Search } from 'lucide-react'

const navItems = [
  { to: '/', label: 'Campaigns', icon: Layers },
  { to: '/scraper', label: 'Ad Scraper', icon: Search },
]

export default function Layout() {
  return (
    <div className="flex h-screen bg-gray-50">
      {/* Sidebar */}
      <aside className="flex w-56 flex-col bg-[#1a1a2e] text-white">
        <div className="flex items-center gap-2.5 px-5 py-6">
          <BarChart3 className="h-6 w-6 text-blue-400" />
          <span className="text-lg font-bold tracking-tight">AdLab</span>
        </div>

        <nav className="mt-2 flex-1 space-y-1 px-3">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  isActive
                    ? 'bg-white/10 text-white'
                    : 'text-gray-400 hover:bg-white/5 hover:text-white'
                }`
              }
            >
              <Icon className="h-4 w-4" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-white/10 px-5 py-4">
          <p className="text-xs text-gray-500">AdLab OSS v0.1</p>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  )
}

import { Link } from 'react-router-dom'
import { MessageSquare, Zap, Shield, DollarSign } from 'react-feather'
import Navbar from '../components/Navbar.tsx'
import { useAuthStore } from '../store/authStore.ts'

export default function Home() {
  const { user, token } = useAuthStore()
  const isAuthenticated = !!user && !!token

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />

      <main className="flex-1 flex flex-col items-center justify-center px-6 py-20 text-center gap-8 max-w-2xl mx-auto w-full">
        <h1 className="text-5xl font-extrabold leading-tight">
          Your private LLM,<br />
          <span className="text-primary">on demand</span>
        </h1>

        <p className="text-lg opacity-60 leading-relaxed max-w-lg">
          Spin up a GPU pod on RunPod, chat through a private interface, shut it down when done.
          Pay for minutes, not a monthly subscription.
        </p>

        <div className="flex gap-3 flex-wrap justify-center">
          {isAuthenticated ? (
            <Link to="/chat" className="btn btn-primary btn-lg gap-2">
              <MessageSquare size={18} /> Open chat
            </Link>
          ) : (
            <Link to="/signin" className="btn btn-primary btn-lg gap-2">
              <MessageSquare size={18} /> Sign in
            </Link>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-8 w-full text-left">
          <div className="card bg-base-200 p-5">
            <DollarSign size={20} className="text-primary mb-3" />
            <h3 className="font-semibold mb-1">Pay per use</h3>
            <p className="text-sm opacity-60">RTX 3090 community cloud runs ~$0.30–0.44/hr. Use it for an hour a day, pay ~$10/month.</p>
          </div>
          <div className="card bg-base-200 p-5">
            <Shield size={20} className="text-primary mb-3" />
            <h3 className="font-semibold mb-1">Private by default</h3>
            <p className="text-sm opacity-60">No third-party logs, no training on your data. You own the hardware and the conversation history.</p>
          </div>
          <div className="card bg-base-200 p-5">
            <Zap size={20} className="text-primary mb-3" />
            <h3 className="font-semibold mb-1">Powerful models</h3>
            <p className="text-sm opacity-60">Runs Gemma 3 27B, Qwen2.5 32B, Mistral 24B and more on a 24 GB VRAM GPU.</p>
          </div>
        </div>
      </main>
    </div>
  )
}

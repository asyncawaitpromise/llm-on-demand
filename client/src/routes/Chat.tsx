import { useEffect, useRef, useState } from 'react'
import { Send, Trash2, Power, PowerOff, Loader } from 'react-feather'
import { useAuthStore } from '../store/authStore.ts'
import Navbar from '../components/Navbar.tsx'

interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  created_at?: string
}

interface PodState {
  id: string
  pod_id: string
  endpoint_url: string
  status: 'starting' | 'pulling' | 'running' | 'stopped' | 'error'
  model: string
  started_at: string
  stopped_at?: string
}

const STATUS_LABEL: Record<string, string> = {
  starting: 'Starting pod...',
  pulling:  'Pulling model...',
  running:  'Online',
  stopped:  'Offline',
  error:    'Error',
}

const STATUS_BADGE: Record<string, string> = {
  starting: 'badge-warning',
  pulling:  'badge-warning',
  running:  'badge-success',
  stopped:  'badge-ghost',
  error:    'badge-error',
}

export default function Chat() {
  const { token } = useAuthStore()
  const [pod, setPod] = useState<PodState | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [podLoading, setPodLoading] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const streamingIdRef = useRef<string | null>(null)

  // Load pod status and chat history
  useEffect(() => {
    fetchPodStatus()
    fetchHistory()
  }, [])

  // Poll pod status while starting/pulling
  useEffect(() => {
    if (!pod) return
    if (pod.status !== 'starting' && pod.status !== 'pulling') return
    const timer = setInterval(fetchPodStatus, 8_000)
    return () => clearInterval(timer)
  }, [pod?.status])

  // Scroll to bottom on new messages
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  async function fetchPodStatus() {
    const res = await fetch('/api/pod/status', {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (res.ok) {
      const data = await res.json()
      setPod(data.pod)
    }
  }

  async function fetchHistory() {
    const res = await fetch('/api/chat/messages', {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (res.ok) {
      const data = await res.json()
      setMessages(data.messages)
    }
  }

  async function startPod() {
    setPodLoading(true)
    try {
      const res = await fetch('/api/pod/start', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (res.ok) {
        const data = await res.json()
        setPod(data.pod)
      }
    } finally {
      setPodLoading(false)
    }
  }

  async function stopPod() {
    setPodLoading(true)
    try {
      const res = await fetch('/api/pod/stop', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (res.ok) {
        const data = await res.json()
        setPod(data.pod)
      }
    } finally {
      setPodLoading(false)
    }
  }

  async function clearHistory() {
    await fetch('/api/chat/history', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    })
    setMessages([])
  }

  async function sendMessage() {
    const text = input.trim()
    if (!text || isStreaming) return

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: text,
    }
    const assistantId = crypto.randomUUID()
    streamingIdRef.current = assistantId

    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: 'assistant', content: '' },
    ])
    setInput('')
    setIsStreaming(true)

    try {
      const res = await fetch('/api/chat/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: text }),
      })

      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({ error: 'Request failed' }))
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: `Error: ${err.error}` }
              : m
          )
        )
        return
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        const text = decoder.decode(value, { stream: true })
        for (const line of text.split('\n')) {
          if (line.startsWith('event: chunk')) continue
          if (line.startsWith('data: ')) {
            try {
              const data = JSON.parse(line.slice(6))
              if (data.content) {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? { ...m, content: m.content + data.content }
                      : m
                  )
                )
              }
            } catch {
              // skip
            }
          }
        }
      }
    } finally {
      setIsStreaming(false)
      streamingIdRef.current = null
      inputRef.current?.focus()
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  const podActive = pod?.status === 'running'
  const podBusy = pod?.status === 'starting' || pod?.status === 'pulling'

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />

      {/* Pod status bar */}
      <div className="bg-base-200 border-b border-base-300 px-4 py-2 flex items-center gap-3">
        <span className={`badge badge-sm ${pod ? STATUS_BADGE[pod.status] : 'badge-ghost'}`}>
          {pod ? STATUS_LABEL[pod.status] : 'No pod'}
        </span>

        {pod?.model && (
          <span className="text-xs opacity-50 font-mono">{pod.model}</span>
        )}

        {podBusy && (
          <Loader size={13} className="opacity-50 animate-spin" />
        )}

        <div className="flex-1" />

        {messages.length > 0 && (
          <button
            className="btn btn-ghost btn-xs gap-1 opacity-50 hover:opacity-100"
            onClick={clearHistory}
            disabled={isStreaming}
          >
            <Trash2 size={12} /> Clear
          </button>
        )}

        {(!pod || pod.status === 'stopped' || pod.status === 'error') && (
          <button
            className="btn btn-primary btn-sm gap-1"
            onClick={startPod}
            disabled={podLoading}
          >
            {podLoading
              ? <span className="loading loading-spinner loading-xs" />
              : <Power size={13} />}
            Start pod
          </button>
        )}

        {(podActive || podBusy) && (
          <button
            className="btn btn-error btn-sm btn-outline gap-1"
            onClick={stopPod}
            disabled={podLoading || isStreaming}
          >
            {podLoading
              ? <span className="loading loading-spinner loading-xs" />
              : <PowerOff size={13} />}
            Stop pod
          </button>
        )}
      </div>

      {/* Messages */}
      <main className="flex-1 overflow-y-auto px-4 py-6 max-w-3xl mx-auto w-full">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 opacity-40 select-none pt-20">
            <p className="text-lg font-semibold">No messages yet</p>
            <p className="text-sm">
              {podActive ? 'Type a message below to start.' : 'Start the pod, then send a message.'}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'bg-primary text-primary-content rounded-br-sm'
                      : 'bg-base-200 text-base-content rounded-bl-sm'
                  }`}
                >
                  {msg.content || (
                    <span className="inline-flex gap-1 opacity-50">
                      <span className="loading loading-dots loading-xs" />
                    </span>
                  )}
                </div>
              </div>
            ))}
            <div ref={bottomRef} />
          </div>
        )}
      </main>

      {/* Input */}
      <div className="border-t border-base-300 bg-base-100 px-4 py-3">
        <div className="max-w-3xl mx-auto flex gap-2 items-end">
          <textarea
            ref={inputRef}
            className="textarea textarea-bordered flex-1 resize-none text-sm min-h-[44px] max-h-40"
            placeholder={podActive ? 'Message… (Enter to send, Shift+Enter for newline)' : 'Start the pod to chat'}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={!podActive || isStreaming}
            rows={1}
          />
          <button
            className="btn btn-primary btn-square"
            onClick={sendMessage}
            disabled={!podActive || isStreaming || !input.trim()}
          >
            {isStreaming
              ? <span className="loading loading-spinner loading-sm" />
              : <Send size={16} />}
          </button>
        </div>
      </div>
    </div>
  )
}

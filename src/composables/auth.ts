import { ref } from 'vue'

const token = ref(localStorage.getItem('auth_token') || '')
const username = ref(localStorage.getItem('auth_username') || '')
const role = ref(localStorage.getItem('auth_role') || '')

// The router guard calls checkAuth() before every /admin navigation. Once a
// session has been verified, trust it briefly instead of adding a round trip
// to every click; API routes still verify the token on every request.
const AUTH_TTL = 60_000
let lastCheckAt = 0
let lastCheckOk = false

export function useAuth() {
  async function login(u: string, p: string): Promise<string | null> {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u, password: p }),
    })
    const data = await res.json()
    if (!res.ok) return data.error || 'Login failed'
    token.value = data.token
    username.value = data.username
    role.value = data.role || ''
    localStorage.setItem('auth_token', data.token)
    localStorage.setItem('auth_username', data.username)
    localStorage.setItem('auth_role', data.role || '')
    lastCheckAt = Date.now()
    lastCheckOk = true
    return null
  }

  async function register(u: string, p: string): Promise<string | null> {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u, password: p }),
    })
    const data = await res.json()
    if (!res.ok) return data.error || 'Registration failed'
    return null
  }

  async function logout() {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token.value}` },
    })
    token.value = ''
    username.value = ''
    role.value = ''
    lastCheckAt = 0
    lastCheckOk = false
    localStorage.removeItem('auth_token')
    localStorage.removeItem('auth_username')
    localStorage.removeItem('auth_role')
  }

  async function checkAuth(): Promise<boolean> {
    if (!token.value) return false
    if (lastCheckOk && Date.now() - lastCheckAt < AUTH_TTL) return true
    try {
      const res = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token.value}` } })
      if (!res.ok) { logout(); return false }
      const data = await res.json()
      role.value = data.role || ''
      localStorage.setItem('auth_role', data.role || '')
      lastCheckAt = Date.now()
      lastCheckOk = true
      return true
    } catch { return false }
  }

  async function changeOwnPassword(oldPassword: string, newPassword: string): Promise<string | null> {
    const res = await fetch('/api/auth/password', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token.value}` },
      body: JSON.stringify({ oldPassword, newPassword }),
    })
    if (!res.ok) {
      const data = await res.json()
      return data.error || 'Failed'
    }
    return null
  }

  return { token, username, role, login, register, logout, checkAuth, changeOwnPassword }
}

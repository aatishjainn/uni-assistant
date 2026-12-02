import { useState } from 'react';
import { api, setToken } from '../api.js';
import {
  GraduationCap,
  Compass,
  ArrowRight,
  ShieldCheck,
  AlertCircle,
} from '../components/Icons.jsx';

const DEMO_PERSONAS = [
  { name: 'Riya Patel', role: 'Student', email: 'student1@uni.test', desc: 'Foundational Track · Sem 4' },
  { name: 'Aman Singh', role: 'Student', email: 'student2@uni.test', desc: 'Foundational Track · Sem 4' },
  { name: 'Prof. Rahul Verma', role: 'Teacher', email: 'teacher@uni.test', desc: 'Cyber Defense & Operations' },
  { name: 'Dr. Meera Sharma', role: 'HOD', email: 'hod@uni.test', desc: 'Head of Cyber Defense & Ops' },
  { name: 'Maya Chen', role: 'Applicant', email: 'applicant@uni.test', desc: 'Prospective Student · Apply' },
  { name: 'System Admin', role: 'Admin', email: 'admin@uni.test', desc: 'Full System Control' },
];

export default function Login({ onLoggedIn, onMap }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'register') {
        await api.register(name, email, password);
      }
      const r = await api.login(email, password);
      setToken(r.token);
      onLoggedIn(r.user, { isNewApplicant: mode === 'register' });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function pickPersona(p) {
    setMode('login');
    setEmail(p.email);
    setPassword('Password@123');
    setError('');
  }

  const roleBadgeColor = {
    Student: 'bg-[#fff1f3] text-[#641421] border-[#bd8d94]/50',
    Teacher: 'bg-[#f8f6f3] text-[#171415] border-[#D5C9C4]',
    HOD: 'bg-[#641421] text-white border-[#641421]',
    Applicant: 'bg-amber-50 text-amber-900 border-amber-200',
    Admin: 'bg-[#171415] text-white border-[#171415]',
  };

  return (
    <div className="min-h-full flex flex-col bg-white text-[#171415]">
      {/* Slim Burgundy Announcement Strip */}
      <div className="bg-[#641421] text-[#F3E2E6] text-[11px] font-medium px-4 py-2">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#E58C9E] animate-pulse shrink-0" />
            <span>Academic Session 2026–27 · Verified Academic Records, Admissions &amp; Campus Wayfinding</span>
          </div>
          <span className="hidden sm:inline text-[#FFD1DA] tracking-wider uppercase text-[10px] font-semibold">
            Zero-Trust RBAC Portal
          </span>
        </div>
      </div>

      {/* Main White Navigation Bar */}
      <header className="bg-white border-b border-[#ECE5E2] sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-sm bg-[#641421] text-white flex items-center justify-center shadow-2xs">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <div className="font-editorial font-semibold text-base text-[#171415] tracking-tight leading-tight">
                University Smart Assistant
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#681522]">
                Institutional Portal
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onMap}
            className="inline-flex items-center gap-2 rounded-sm border border-[#641421] bg-[#FAF8F6] hover:bg-[#171415] hover:border-[#171415] hover:text-white text-[#641421] px-4 py-2 text-[11px] font-bold uppercase tracking-[0.1em] transition-all cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Campus Map</span>
          </button>
        </div>
      </header>

      {/* Soft Blush Hero Band + Sign-In Card */}
      <main className="flex-1 bg-[#fff1f3] border-b border-[#ECE5E2]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 lg:py-14 grid lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          {/* Left Editorial Intro */}
          <div className="lg:col-span-6 space-y-6 pt-2">
            <span className="sec-eyebrow">Academic &amp; Institutional AI</span>

            <h1 className="text-3xl sm:text-5xl font-semibold tracking-[-0.035em] leading-[1.12] text-[#171415]">
              Empowering students &amp; faculty with{' '}
              <span className="text-[#8B1738] font-editorial italic font-semibold">verified</span>{' '}
              university intelligence.
            </h1>

            <p className="text-sm sm:text-base text-[#686868] leading-relaxed max-w-xl">
              Access role-scoped attendance, exam schedules, grading &amp; syllabus management, approved policy documents, online admissions, and turn-by-turn campus navigation in one unified portal.
            </p>

            {/* Outlined Institutional Highlights (SecCouncil signature stroke numbers) */}
            <div className="grid grid-cols-3 gap-4 pt-4 border-t border-[#E5DDD9]">
              {[
                { num: '06', label: 'Role Portals' },
                { num: '100%', label: 'Scoped Access' },
                { num: '24/7', label: 'Campus Guide' },
              ].map((stat) => (
                <div key={stat.label}>
                  <div
                    className="text-2xl sm:text-3xl font-bold tracking-tight text-transparent select-none"
                    style={{ WebkitTextStroke: '1.3px #641421' }}
                  >
                    {stat.num}
                  </div>
                  <div className="text-[11px] font-semibold text-[#681522] uppercase tracking-wider mt-0.5">
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>

            {/* Quick Test Personas on Desktop */}
            <div className="bg-[#f8f6f3] border border-[#E5DDD9] rounded-2xl p-5 space-y-3 shadow-[0_12px_36px_rgba(100,20,33,0.06)]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#681522]">
                  <ShieldCheck className="w-4 h-4 text-[#641421]" />
                  <span>Quick Test Personas</span>
                </div>
                <span className="text-[11px] font-mono text-[#686868] bg-white px-2 py-0.5 border border-[#E5DDD9] rounded">
                  Password@123
                </span>
              </div>
              <p className="text-xs text-[#686868]">
                Select an institutional profile below to populate login credentials:
              </p>
              <div className="grid sm:grid-cols-2 gap-2">
                {DEMO_PERSONAS.map((p) => (
                  <button
                    key={p.email}
                    type="button"
                    onClick={() => pickPersona(p)}
                    className="group flex items-center justify-between p-2.5 rounded-xl border border-[#E5DDD9] bg-white hover:border-[#641421] hover:bg-[#fff1f3]/60 text-left transition-all cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-7 h-7 rounded-lg bg-[#f8f6f3] group-hover:bg-[#641421] group-hover:text-white text-[#641421] flex items-center justify-center text-xs font-bold shrink-0 transition-colors">
                        {p.name.charAt(0)}
                      </div>
                      <div className="truncate">
                        <div className="text-xs font-semibold text-[#171415] truncate">{p.name}</div>
                        <div className="text-[10px] text-[#686868] truncate">{p.desc}</div>
                      </div>
                    </div>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border shrink-0 ${roleBadgeColor[p.role]}`}>
                      {p.role}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Elevated Sign-In Card */}
          <div className="lg:col-span-6 lg:pl-4">
            <div className="bg-white border border-[#E5DDD9] rounded-3xl p-6 sm:p-8 shadow-[0_20px_60px_rgba(0,0,0,0.1)]">
              <div className="mb-6">
                <span className="sec-eyebrow mb-2">Portal Access</span>
                <h2 className="text-2xl font-semibold text-[#171415] tracking-tight">
                  {mode === 'login' ? 'Sign in to your account' : 'Create an applicant account'}
                </h2>
                <p className="text-xs text-[#686868] mt-1">
                  {mode === 'login'
                    ? 'Enter your institutional email and password to continue.'
                    : 'Prospective students can register to apply online and track admission decisions.'}
                </p>
              </div>

              {/* Segmented Auth Toggle */}
              <div className="flex p-1 bg-[#f8f6f3] border border-[#E5DDD9] rounded-xl mb-6">
                <button
                  type="button"
                  onClick={() => { setMode('login'); setError(''); }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    mode === 'login'
                      ? 'bg-[#641421] text-white shadow-xs'
                      : 'text-[#686868] hover:text-[#171415]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => { setMode('register'); setError(''); }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    mode === 'register'
                      ? 'bg-[#641421] text-white shadow-xs'
                      : 'text-[#686868] hover:text-[#171415]'
                  }`}
                >
                  New Applicant
                </button>
              </div>

              <form onSubmit={submit} className="space-y-4">
                {mode === 'register' && (
                  <div>
                    <label className="block text-xs font-semibold text-[#171415] mb-1.5" htmlFor="name">
                      Full Legal Name
                    </label>
                    <input
                      id="name"
                      type="text"
                      required
                      minLength={2}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Maya Chen"
                      className="w-full rounded-xl border border-[#D5C9C4] bg-[#FAF8F6] focus:bg-white px-3.5 py-2.5 text-sm text-[#171415] placeholder:text-[#888888] focus:outline-none focus:border-[#8B1738] focus:ring-2 focus:ring-[#641421]/10 transition-all"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[#171415] mb-1.5" htmlFor="email">
                    Institutional Email
                  </label>
                  <input
                    id="email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@uni.test"
                    className="w-full rounded-xl border border-[#D5C9C4] bg-[#FAF8F6] focus:bg-white px-3.5 py-2.5 text-sm text-[#171415] placeholder:text-[#888888] focus:outline-none focus:border-[#8B1738] focus:ring-2 focus:ring-[#641421]/10 transition-all"
                  />
                </div>

                <div>
                  <div className="flex justify-between items-center mb-1.5">
                    <label className="block text-xs font-semibold text-[#171415]" htmlFor="password">
                      Password
                    </label>
                    {mode === 'register' && (
                      <span className="text-[11px] text-[#686868]">Min. 8 characters</span>
                    )}
                  </div>
                  <input
                    id="password"
                    type="password"
                    required
                    minLength={mode === 'register' ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-[#D5C9C4] bg-[#FAF8F6] focus:bg-white px-3.5 py-2.5 text-sm text-[#171415] placeholder:text-[#888888] focus:outline-none focus:border-[#8B1738] focus:ring-2 focus:ring-[#641421]/10 transition-all"
                  />
                </div>

                {error && (
                  <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="btn-shutter w-full inline-flex justify-center items-center gap-2 rounded-xl py-3 text-xs font-bold uppercase tracking-[0.1em] shadow-xs disabled:opacity-60 cursor-pointer"
                >
                  {busy ? (
                    <span className="inline-flex items-center gap-2">
                      <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      Authenticating…
                    </span>
                  ) : mode === 'login' ? (
                    <>
                      <span>Sign In to Portal</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  ) : (
                    <span>Create Applicant Account</span>
                  )}
                </button>
              </form>

              <div className="relative my-6">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-[#ECE5E2]" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white px-3 text-[#686868] font-medium">Or explore publicly</span>
                </div>
              </div>

              <button
                type="button"
                onClick={onMap}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#D5C9C4] bg-[#FAF8F6] hover:bg-[#fff1f3] hover:border-[#641421] py-2.5 text-xs font-semibold text-[#171415] transition-all cursor-pointer"
              >
                <Compass className="w-4 h-4 text-[#641421]" />
                <span>Interactive Campus Map (No sign-in required)</span>
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* Burgundy Footer + Signature Magenta Strip */}
      <footer className="bg-[#641421] text-[#eee5e3]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px]">
          <span className="text-[#FFD1DA] font-medium">
            Protected by role-scoped access control &amp; zero-trust verification.
          </span>
          <span className="text-[#F3E2E6]">University Smart Assistant · Academic AI &amp; Wayfinding</span>
        </div>
        <div className="h-1.5 bg-[#ED1F80]" />
      </footer>
    </div>
  );
}

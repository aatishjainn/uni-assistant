import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import MessageBubble, { TypingIndicator } from '../components/MessageBubble.jsx';
import {
  GraduationCap,
  Plus,
  MessageSquare,
  Trash2,
  Compass,
  ShieldCheck,
  LogOut,
  Bot,
  Sliders,
  Send,
  Sparkles,
  BookOpen,
  Calendar,
  Layers,
  MapPin,
  Clock,
  Menu,
  X,
  ChevronRight,
  Building2,
  CheckCircle2,
  FileText,
} from '../components/Icons.jsx';

const getRoleWelcome = (role) => {
  switch (role) {
    case 'teacher':
      return {
        subtitle:
          'Check your pending tasks, teaching timetable, weekly attendance sheets, student attendance & marks in your classes, or campus directions.',
        categories: [
          {
            category: 'Teaching & Student Records',
            icon: Calendar,
            prompts: [
              { label: 'All My Pending Tasks', query: 'Are there tasks I need to do?' },
              { label: 'Student Attendance & Marks', query: "What is Riya Patel's attendance and marks in my subjects?" },
            ],
          },
          {
            category: 'Attendance & Campus',
            icon: BookOpen,
            prompts: [
              { label: 'Weekly Attendance Status', query: 'Which of my subjects are missing weekly attendance this week?' },
              { label: 'Campus Directions', query: 'Where is Cyber Lab 1 and how do I get there from the main gate?' },
            ],
          },
        ],
      };
    case 'hod':
      return {
        subtitle:
          'Review pending actions, faculty workloads & schedules, student attendance & marks in your department, courses, and analytics.',
        categories: [
          {
            category: 'Department & People',
            icon: Building2,
            prompts: [
              { label: 'Pending Actions Summary', query: 'What pending activities, missing attendance, or unscheduled subjects need my attention?' },
              { label: 'Teacher & Student Lookup', query: "Show Prof. Rahul Verma's schedule and grading tasks, or Riya Patel's attendance and marks." },
            ],
          },
          {
            category: 'Analytics & Campus',
            icon: Calendar,
            prompts: [
              { label: 'Department Analytics', query: 'Show my department analytics, pass rates, and faculty workload.' },
              { label: 'Campus Directions', query: 'Where is the Examination Department and how do I reach it from the main gate?' },
            ],
          },
        ],
      };
    case 'applicant':
      return {
        subtitle:
          'Track your submitted admission applications, ask about program eligibility, fees, and deadlines, explore campus directions, or practice study topics.',
        categories: [
          {
            category: 'Admissions & Application Status',
            icon: FileText,
            prompts: [
              { label: 'My Application Status', query: 'What is the current status of my admission application?' },
              { label: 'Programs, Fees & Deadlines', query: 'Which courses are open for admission, and what are the eligibility rules and deadlines?' },
            ],
          },
          {
            category: 'Campus & Study',
            icon: Compass,
            prompts: [
              { label: 'Campus Directions', query: 'Where is the Administrative Office and how do I get there from the main gate?' },
              { label: 'Explain a Study Topic', query: 'Explain 1NF, 2NF and 3NF with a simple practical example.' },
            ],
          },
        ],
      };
    case 'admin':
    case 'visitor':
      return {
        subtitle:
          'Ask about admission schedules, departments, published notices, approved university policies, campus directions, or academic concepts.',
        categories: [
          {
            category: 'University Information',
            icon: Layers,
            prompts: [
              { label: 'Admissions & Scholarships', query: 'What courses are open for admission, their fees, and scholarship details?' },
              { label: 'Campus Directions', query: 'Where is the Library and how do I get there from the main gate?' },
            ],
          },
          {
            category: 'Study & Explanations',
            icon: BookOpen,
            prompts: [
              { label: 'Explain Database Normalization', query: 'Explain 1NF, 2NF and 3NF with a simple practical example.' },
              { label: 'Latest Notices', query: 'What are the latest published university notices?' },
            ],
          },
        ],
      };
    default:
      return {
        subtitle:
          'I can retrieve your enrolled courses, attendance, exams, timetables, and campus walking directions, or explain academic concepts.',
        categories: [
          {
            category: 'Study & Explanations',
            icon: BookOpen,
            prompts: [
              { label: 'Explain CIA Triad & Zero Trust', query: 'Explain the CIA Triad and Zero Trust security principles with a simple practical example.' },
              { label: 'Generate 10 Practice MCQs', query: 'Generate 10 multiple-choice questions on Cybersecurity & Network Defense.' },
            ],
          },
          {
            category: 'My Records & Navigation',
            icon: Calendar,
            prompts: [
              { label: 'Attendance & Next Class', query: 'What is my current attendance percentage and where is my next class?' },
              { label: 'Campus Directions', query: 'Where is Cyber Lab 1 and how do I get there from the main gate?' },
            ],
          },
        ],
      };
  }
};

export default function Chat({ user, onLogout, onAdmin, onHod, onTeacher, onApplicant, onMap }) {
  const [sessions, setSessions] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [mode, setMode] = useState('simple');
  const [agent, setAgent] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pendingGradingCount, setPendingGradingCount] = useState(0);
  const [missingAttendanceCount, setMissingAttendanceCount] = useState(0);
  const [unreadTeacherNotifCount, setUnreadTeacherNotifCount] = useState(0);
  const [hodPendingCount, setHodPendingCount] = useState(0);
  const [pendingApplicationsCount, setPendingApplicationsCount] = useState(0);
  const [myApplicationsCount, setMyApplicationsCount] = useState(0);
  const [unseenDecisionsCount, setUnseenDecisionsCount] = useState(0);
  const bottomRef = useRef(null);
  const textareaRef = useRef(null);

  const loadSessions = () =>
    api
      .sessions()
      .then((r) => setSessions(r.sessions))
      .catch(() => {});

  useEffect(() => {
    loadSessions();
  }, []);

  useEffect(() => {
    if (user.role === 'teacher') {
      Promise.all([
        api.teacherGradingTasks().catch(() => ({ pending_count: 0 })),
        api.teacherAttendanceSheets().catch(() => ({ missing_count: 0 })),
        api.teacherNotifications().catch(() => ({ unread_count: 0 })),
      ]).then(([g, a, n]) => {
        setPendingGradingCount(g.pending_count || 0);
        setMissingAttendanceCount(a.missing_count || 0);
        setUnreadTeacherNotifCount(n.unread_count || 0);
      });
    } else if (user.role === 'hod') {
      api
        .hodPending()
        .then((p) => setHodPendingCount(p.total_pending_count || 0))
        .catch(() => {});
    } else if (user.role === 'admin') {
      api
        .adminAdmissionApplications({ status: 'pending' })
        .then((r) => setPendingApplicationsCount(r.counts?.pending || 0))
        .catch(() => {});
    } else if (user.role === 'applicant') {
      api
        .myAdmissionApplications()
        .then((r) => {
          setMyApplicationsCount(r.applications?.length || 0);
          setUnseenDecisionsCount(r.unseen_decisions_count || 0);
        })
        .catch(() => {});
    }
  }, [user.role]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  function newChat() {
    setActiveId(null);
    setMessages([]);
    setError('');
    setSidebarOpen(false);
    textareaRef.current?.focus();
  }

  async function openSession(id) {
    setSidebarOpen(false);
    setError('');
    try {
      const r = await api.session(id);
      setActiveId(id);
      setMessages(
        r.messages.map((m) => ({
          messageId: m.id,
          role: m.sender,
          text: m.message,
          sources: m.source_metadata?.sources || [],
          ui: m.source_metadata?.ui || null,
          trace: m.source_metadata?.trace || null,
          feedbackRating: m.feedback_rating || null,
        }))
      );
    } catch (e) {
      setError(e.message);
    }
  }

  async function removeSession(e, id) {
    e.stopPropagation();
    if (!window.confirm('Delete this conversation? This action cannot be undone.')) return;
    try {
      await api.deleteSession(id);
      if (id === activeId) newChat();
      loadSessions();
    } catch (e) {
      setError(e.message);
    }
  }

  async function handleFeedback(messageId, rating) {
    try {
      await api.submitFeedback(messageId, rating);
      setMessages((prev) =>
        prev.map((msg) => (msg.messageId === messageId ? { ...msg, feedbackRating: rating } : msg))
      );
    } catch (e) {
      console.error('Feedback submission failed:', e.message);
    }
  }

  async function send(text) {
    const message = (text ?? input).trim();
    if (!message || loading) return;
    setInput('');
    setError('');
    setMessages((m) => [...m, { role: 'user', text: message }]);
    setLoading(true);

    try {
      const r = await api.chat(message, activeId, mode, agent);
      setMessages((m) => [
        ...m,
        {
          messageId: r.messageId || null,
          role: 'assistant',
          text: r.answer,
          sources: r.sources || [],
          ui: r.ui || null,
          trace: r.trace || null,
          feedbackRating: null,
        },
      ]);
      if (!activeId) {
        setActiveId(r.sessionId);
        loadSessions();
      }
    } catch (e) {
      setError(e.message);
      setInput(message);
      setMessages((m) => m.slice(0, -1));
    } finally {
      setLoading(false);
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  const roleBadgeStyle = {
    student: 'bg-[#fff1f3]/15 text-[#FFD1DA] border-white/25',
    teacher: 'bg-white/15 text-white border-white/30',
    hod: 'bg-[#ED1F80]/25 text-[#FFD1DA] border-[#FFD1DA]/40',
    admin: 'bg-[#171415]/60 text-white border-white/25',
    applicant: 'bg-amber-400/20 text-amber-100 border-amber-300/30',
    visitor: 'bg-white/10 text-[#F3E2E6] border-white/20',
  }[user.role] || 'bg-white/10 text-[#F3E2E6] border-white/20';

  const rolePortal =
    user.role === 'admin' && onAdmin
      ? {
          label: 'Admin Control Panel',
          shortLabel: 'Admin Console',
          sub: 'Users, admissions, docs & analytics',
          onClick: onAdmin,
          icon: ShieldCheck,
          badge: pendingApplicationsCount,
          headerClass: 'border-[#641421] bg-[#fff1f3] hover:bg-[#641421] text-[#641421] hover:text-white',
          sideClass: 'bg-white/10 border-white/20 hover:bg-white/20 text-white',
          sideIconClass: 'text-[#FFD1DA]',
          badgeClass: 'bg-[#ED1F80] text-white',
        }
      : user.role === 'hod' && onHod
      ? {
          label: 'HOD Department Portal',
          shortLabel: 'HOD Portal',
          sub: 'Pending actions, faculty & reports',
          onClick: onHod,
          icon: Building2,
          badge: hodPendingCount,
          headerClass: 'border-[#641421] bg-[#fff1f3] hover:bg-[#641421] text-[#641421] hover:text-white',
          sideClass: 'bg-white/10 border-white/20 hover:bg-white/20 text-white',
          sideIconClass: 'text-[#FFD1DA]',
          badgeClass: 'bg-[#ED1F80] text-white',
        }
      : user.role === 'teacher' && onTeacher
      ? {
          label: 'Teacher Portal',
          shortLabel: 'Teacher Portal',
          sub: 'Grading, syllabus, attendance & schedule',
          onClick: () => onTeacher('Grading'),
          icon: GraduationCap,
          badge: pendingGradingCount + Math.max(missingAttendanceCount, unreadTeacherNotifCount),
          headerClass: 'border-[#641421] bg-[#fff1f3] hover:bg-[#641421] text-[#641421] hover:text-white',
          sideClass: 'bg-white/10 border-white/20 hover:bg-white/20 text-white',
          sideIconClass: 'text-[#FFD1DA]',
          badgeClass: 'bg-[#FFD1DA] text-[#641421]',
        }
      : user.role === 'applicant' && onApplicant
      ? {
          label: 'Admissions Portal',
          shortLabel: 'Admissions Portal',
          sub: 'Apply online & track application status',
          onClick: () => onApplicant(unseenDecisionsCount > 0 ? 'Status' : 'Apply'),
          icon: FileText,
          badge: unseenDecisionsCount,
          headerClass: 'border-[#641421] bg-[#fff1f3] hover:bg-[#641421] text-[#641421] hover:text-white',
          sideClass: 'bg-white/10 border-white/20 hover:bg-white/20 text-white',
          sideIconClass: 'text-[#FFD1DA]',
          badgeClass: 'bg-[#FFD1DA] text-[#641421]',
        }
      : null;

  return (
    <div className="h-full flex bg-[#FAF8F6] overflow-hidden">
      {/* Burgundy Institutional Sidebar */}
      <aside
        className={`fixed md:static inset-y-0 left-0 z-30 w-72 bg-[#641421] text-[#F3E2E6] flex flex-col border-r border-[#4B0E18] transition-transform duration-200 ease-in-out ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        } md:translate-x-0`}
      >
        <div className="h-1 bg-[#ED1F80] shrink-0" />
        {/* Brand & New Chat */}
        <div className="p-4 border-b border-white/15">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-sm bg-white text-[#641421] flex items-center justify-center font-bold shadow-2xs">
                <GraduationCap className="w-5 h-5" />
              </div>
              <div>
                <div className="font-editorial text-xs font-bold text-white tracking-tight leading-none">University Smart Assistant</div>
                <div className="text-[10px] text-[#FFD1DA] font-semibold uppercase tracking-[0.12em] mt-0.5">Institutional Portal</div>
              </div>
            </div>
            <button
              onClick={() => setSidebarOpen(false)}
              className="md:hidden text-[#FFD1DA] hover:text-white p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <button
            onClick={newChat}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 py-2.5 px-3 text-xs font-semibold text-white transition-all shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[#FFD1DA]" />
            <span>New Conversation</span>
          </button>
        </div>

        {/* Workspace Portals (always visible above chat history) */}
        <div className="p-3 border-b border-white/15 space-y-1.5">
          <div className="px-1.5 text-[10px] font-semibold tracking-[0.14em] text-[#FFD1DA] uppercase">
            Portals
          </div>

          {rolePortal && (() => {
            const PortalIcon = rolePortal.icon;
            return (
              <button
                type="button"
                onClick={() => { setSidebarOpen(false); rolePortal.onClick(); }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border transition-all text-left cursor-pointer ${rolePortal.sideClass}`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <PortalIcon className={`w-4 h-4 shrink-0 ${rolePortal.sideIconClass}`} />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold truncate">{rolePortal.label}</span>
                    <span className="block text-[10px] text-[#F3E2E6]/75 truncate">{rolePortal.sub}</span>
                  </span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {rolePortal.badge > 0 && (
                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${rolePortal.badgeClass}`}>
                      {rolePortal.badge}
                    </span>
                  )}
                  <ChevronRight className="w-3.5 h-3.5 text-[#FFD1DA]" />
                </span>
              </button>
            );
          })()}

          <button
            type="button"
            onClick={() => { setSidebarOpen(false); onMap(); }}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/15 text-[#F3E2E6] hover:text-white transition-all text-left cursor-pointer"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Compass className="w-4 h-4 text-[#FFD1DA] shrink-0" />
              <span className="min-w-0">
                <span className="block text-xs font-semibold truncate">Campus Map &amp; Wayfinding</span>
                <span className="block text-[10px] text-[#F3E2E6]/75 truncate">Buildings, floor plans &amp; routes</span>
              </span>
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-[#FFD1DA]/80 shrink-0" />
          </button>
        </div>

        {/* Conversation List */}
        <nav className="flex-1 overflow-y-auto p-3 space-y-1" aria-label="Recent Conversations">
          <div className="px-2 py-1 text-[10px] font-semibold tracking-[0.14em] text-[#FFD1DA] uppercase">
            Conversations
          </div>
          {sessions.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-[#F3E2E6]/70">
              No previous chats found.
            </div>
          ) : (
            sessions.map((s) => {
              const active = s.id === activeId;
              return (
                <div
                  key={s.id}
                  onClick={() => openSession(s.id)}
                  role="button"
                  tabIndex={0}
                  className={`group flex items-center justify-between px-3 py-2 rounded-xl text-xs cursor-pointer transition-colors ${
                    active
                      ? 'bg-white text-[#641421] font-semibold shadow-xs'
                      : 'text-[#F3E2E6]/85 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1 mr-1">
                    <MessageSquare className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#641421]' : 'text-[#FFD1DA]/80'}`} />
                    <span className="truncate">{s.session_title || 'Untitled Session'}</span>
                  </div>
                  <button
                    onClick={(e) => removeSession(e, s.id)}
                    aria-label="Delete conversation"
                    className={`opacity-0 group-hover:opacity-100 p-1 rounded transition-opacity ${
                      active ? 'hover:text-rose-600' : 'hover:text-[#FFD1DA]'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </nav>

        {/* User Profile & Sign Out */}
        <div className="p-3 border-t border-white/15 bg-[#4B0E18]/65 space-y-2 text-xs">
          <div className="flex items-center justify-between px-2 py-1.5 rounded-xl bg-white/10 border border-white/15">
            <div className="min-w-0 mr-2">
              <div className="font-semibold text-white truncate text-[11.5px]">{user.full_name}</div>
              <div className="text-[10.5px] text-[#FFD1DA]/85 truncate">{user.email}</div>
            </div>
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border capitalize ${roleBadgeStyle}`}>
              {user.role}
            </span>
          </div>

          <button
            onClick={onLogout}
            className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-lg text-[#F3E2E6]/85 hover:text-white hover:bg-white/10 transition-colors text-left cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-[#171415]/60 backdrop-blur-xs z-20 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Main Chat Workspace */}
      <main className="flex-1 flex flex-col min-w-0 bg-white">
        {/* Top Header Bar */}
        <header className="h-14 border-b border-[#ECE5E2] px-4 md:px-6 flex items-center justify-between gap-3 bg-white/95 backdrop-blur-md sticky top-0 z-10">
          <div className="flex items-center gap-3 min-w-0">
            <button
              className="md:hidden text-[#641421] hover:text-[#171415] p-1 rounded-lg"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#ED1F80] animate-pulse" />
              <h1 className="font-semibold text-[#171415] text-sm tracking-tight truncate">
                University Smart Assistant
              </h1>
            </div>
          </div>

          {/* Controls: Quick Portal Links, Agent Mode & Detail Switcher */}
          <div className="flex items-center gap-2">
            {rolePortal && (() => {
              const PortalIcon = rolePortal.icon;
              return (
                <button
                  type="button"
                  onClick={rolePortal.onClick}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all shadow-2xs cursor-pointer ${rolePortal.headerClass}`}
                >
                  <PortalIcon className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">{rolePortal.shortLabel}</span>
                  <span className="sm:hidden">Portal</span>
                  {rolePortal.badge > 0 && (
                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${rolePortal.badgeClass}`}>
                      {rolePortal.badge}
                    </span>
                  )}
                </button>
              );
            })()}

            <button
              type="button"
              onClick={() => onMap()}
              title="Open Campus Map & Wayfinding"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D5C9C4] bg-[#FAF8F6] hover:bg-[#fff1f3] hover:border-[#641421] text-[#171415] hover:text-[#641421] px-2.5 py-1.5 text-xs font-semibold transition-all shadow-2xs cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5 text-[#641421] shrink-0" />
              <span className="hidden md:inline">Campus Map</span>
            </button>

            {/* Agent Mode Switch */}
            <button
              onClick={() => setAgent(!agent)}
              aria-pressed={agent}
              title="Agent Mode: The assistant autonomously plans, searches records, checks classrooms and validates facts before answering."
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all shadow-2xs cursor-pointer ${
                agent
                  ? 'bg-[#641421] text-white border-[#641421]'
                  : 'bg-[#FAF8F6] border-[#D5C9C4] text-[#686868] hover:bg-[#fff1f3] hover:text-[#641421]'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              <span>Agent Mode</span>
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  agent ? 'bg-[#FFD1DA]' : 'bg-[#D5C9C4]'
                }`}
              />
            </button>

            {/* Explanation Detail Switcher */}
            <div className="hidden sm:flex p-0.5 rounded-xl border border-[#E5DDD9] bg-[#f8f6f3] text-xs font-medium">
              <button
                type="button"
                onClick={() => setMode('simple')}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  mode === 'simple'
                    ? 'bg-white text-[#641421] shadow-2xs font-semibold'
                    : 'text-[#686868] hover:text-[#171415]'
                }`}
              >
                Concise
              </button>
              <button
                type="button"
                onClick={() => setMode('detailed')}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  mode === 'detailed'
                    ? 'bg-white text-[#641421] shadow-2xs font-semibold'
                    : 'text-[#686868] hover:text-[#171415]'
                }`}
              >
                In-Depth
              </button>
            </div>
          </div>
        </header>

        {/* Message Stream */}
        <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 bg-[#FAF8F6]/50">
          <div className="max-w-3xl mx-auto space-y-6">
            {user.role === 'teacher' && pendingGradingCount > 0 && onTeacher && (
              <div className="rounded-2xl border border-[#E5DDD9] bg-[#fff1f3] px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                <div className="flex items-center gap-2.5 text-xs text-[#171415]">
                  <CheckCircle2 className="w-4 h-4 text-[#641421] shrink-0" />
                  <span>
                    You have <strong>{pendingGradingCount}</strong> assigned {pendingGradingCount === 1 ? 'examination' : 'examinations'} waiting for student marks entry.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onTeacher('Grading')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#641421] hover:bg-[#171415] text-white text-xs font-semibold px-3 py-1.5 shadow-2xs transition-all self-start sm:self-auto shrink-0 cursor-pointer"
                >
                  <span>Open Grading Portal</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {user.role === 'teacher' && missingAttendanceCount > 0 && onTeacher && (
              <div className="rounded-2xl border border-rose-200 bg-rose-50/80 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                <div className="flex items-center gap-2.5 text-xs text-rose-950">
                  <Calendar className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>
                    You have <strong>{missingAttendanceCount}</strong> {missingAttendanceCount === 1 ? 'class' : 'classes'} missing weekly attendance CSV upload for this week.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onTeacher('Attendance')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-[#171415] text-white text-xs font-semibold px-3 py-1.5 shadow-2xs transition-all self-start sm:self-auto shrink-0 cursor-pointer"
                >
                  <span>Upload Attendance CSV</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {user.role === 'applicant' && onApplicant && (
              <div className="rounded-2xl border border-[#E5DDD9] bg-[#fff1f3] px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                <div className="flex items-center gap-2.5 text-xs text-[#171415]">
                  <FileText className="w-4 h-4 text-[#641421] shrink-0" />
                  <span>
                    {myApplicationsCount > 0
                      ? `You have ${myApplicationsCount} admission ${myApplicationsCount === 1 ? 'application' : 'applications'} on file. Track status or apply for another course.`
                      : 'Ready to apply for admission? Fill out the online Admission Application Form.'}
                  </span>
                </div>
                <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                  {myApplicationsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => onApplicant('Status')}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#641421] bg-white hover:bg-[#f8f6f3] text-[#641421] text-xs font-semibold px-3 py-1.5 transition-all cursor-pointer"
                    >
                      Track Status
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onApplicant('Apply')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#641421] hover:bg-[#171415] text-white text-xs font-semibold px-3 py-1.5 shadow-2xs transition-all cursor-pointer"
                  >
                    <span>Admission Form</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {messages.length === 0 && !loading && (() => {
              const welcome = getRoleWelcome(user.role);
              return (
              <div className="pt-8 pb-4 text-center">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[#fff1f3] border border-[#E5DDD9] text-[#641421] mb-3 shadow-2xs">
                  <Sparkles className="w-6 h-6" />
                </div>
                <div>
                  <span className="sec-eyebrow mb-2">Smart Academic Assistant</span>
                </div>
                <h2 className="text-2xl font-semibold text-[#171415] tracking-tight mb-1.5">
                  Welcome, <span className="text-[#8B1738]">{user.full_name.split(' ')[0]}</span>
                </h2>
                <p className="text-xs text-[#686868] max-w-md mx-auto mb-8 leading-relaxed">
                  {welcome.subtitle}
                </p>

                {/* Categorized Suggestions */}
                <div className="grid sm:grid-cols-2 gap-4 text-left">
                  {welcome.categories.map((cat, idx) => (
                    <div key={idx} className="space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#681522] uppercase tracking-[0.1em] px-1">
                        <cat.icon className="w-3.5 h-3.5 text-[#641421]" />
                        <span>{cat.category}</span>
                      </div>
                      <div className="space-y-2">
                        {cat.prompts.map((p, pIdx) => (
                          <button
                            key={pIdx}
                            onClick={() => send(p.query)}
                            className="w-full text-left p-3.5 rounded-xl border border-[#E5DDD9] bg-white hover:border-[#641421] hover:bg-[#fff1f3]/60 shadow-2xs transition-all group cursor-pointer"
                          >
                            <div className="flex items-center justify-between text-xs font-semibold text-[#171415] group-hover:text-[#641421] mb-0.5">
                              <span>{p.label}</span>
                              <ChevronRight className="w-3.5 h-3.5 text-[#bd8d94] group-hover:text-[#641421] transition-transform group-hover:translate-x-0.5" />
                            </div>
                            <div className="text-[11px] text-[#686868] line-clamp-1">
                              {p.query}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              );
            })()}

            {messages.map((m, i) => (
              <MessageBubble
                key={i}
                role={m.role}
                text={m.text}
                sources={m.sources}
                ui={m.ui}
                trace={m.trace}
                onMap={onMap}
                messageId={m.messageId}
                feedbackRating={m.feedbackRating}
                onFeedback={handleFeedback}
              />
            ))}

            {loading && (
              <TypingIndicator
                label={agent ? 'Agent is planning and querying records…' : 'Synthesizing verified response…'}
              />
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Input Bar */}
        <div className="border-t border-[#ECE5E2] bg-white p-3 md:p-4">
          <div className="max-w-3xl mx-auto">
            {error && (
              <div
                role="alert"
                className="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800"
              >
                <span>{error}</span>
                <button onClick={() => setError('')} className="font-bold text-rose-600 cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="relative flex items-end gap-2 rounded-2xl border border-[#D5C9C4] bg-[#f8f6f3] p-1.5 focus-within:border-[#8B1738] focus-within:ring-2 focus-within:ring-[#641421]/10 focus-within:bg-white transition-all shadow-2xs">
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                maxLength={4000}
                placeholder="Ask about attendance, next classroom, exams, syllabus, admissions or study concepts…"
                className="flex-1 resize-none bg-transparent px-3 py-2 text-sm text-[#171415] placeholder:text-[#888888] focus:outline-none max-h-36 leading-relaxed"
              />
              <button
                onClick={() => send()}
                disabled={loading || !input.trim()}
                aria-label="Send message"
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[#641421] hover:bg-[#171415] disabled:opacity-40 text-white shrink-0 shadow-xs transition-all cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between mt-2 px-1 text-[11px] text-[#686868]">
              <span>
                Press <kbd className="px-1 py-0.5 rounded border border-[#E5DDD9] bg-[#f8f6f3] font-mono text-[10px]">Enter</kbd> to send, <kbd className="px-1 py-0.5 rounded border border-[#E5DDD9] bg-[#f8f6f3] font-mono text-[10px]">Shift+Enter</kbd> for newline
              </span>
              <span className="hidden sm:inline">
                {agent ? 'Agent loop enabled (ReAct planner)' : 'Standard RAG & direct routing'}
              </span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

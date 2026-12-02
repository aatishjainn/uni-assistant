import { lazy, Suspense, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api.js';
import Login from './pages/Login.jsx';
import Chat from './pages/Chat.jsx';
import { GraduationCap } from './components/Icons.jsx';

const Admin = lazy(() => import('./pages/Admin.jsx'));
const Hod = lazy(() => import('./pages/Hod.jsx'));
const Teacher = lazy(() => import('./pages/Teacher.jsx'));
const Applicant = lazy(() => import('./pages/Applicant.jsx'));
const Campus = lazy(() => import('./pages/Campus.jsx'));

const LoadingScreen = () => (
  <div className="h-full flex flex-col items-center justify-center bg-[#FAF8F6] text-[#686868] gap-3">
    <div className="w-11 h-11 rounded-xl bg-[#641421] text-white flex items-center justify-center shadow-sm animate-pulse">
      <GraduationCap className="w-5 h-5" />
    </div>
    <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-[#681522]">
      <span className="w-3.5 h-3.5 border-2 border-[#641421]/30 border-t-[#641421] rounded-full animate-spin" />
      <span>Loading University Portal…</span>
    </div>
  </div>
);

function parseMapHash() {
  const h = window.location.hash;
  if (!h.startsWith('#map')) return null;
  const q = new URLSearchParams(h.split('?')[1] || '');
  return {
    at: q.get('at') || undefined,
    from: q.get('from') || undefined,
    to: q.get('to') || undefined,
    accessible: q.get('accessible') === 'true',
  };
}

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(!!getToken());
  const [view, setView] = useState('chat');
  const [teacherTab, setTeacherTab] = useState('Grading');
  const [applicantTab, setApplicantTab] = useState('Apply');
  const [mapInit, setMapInit] = useState(parseMapHash);

  useEffect(() => {
    if (!getToken()) return;
    api
      .me()
      .then((r) => setUser(r.user))
      .catch(() => setToken(null))
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    const onExpired = () => setUser(null);
    window.addEventListener('auth-expired', onExpired);
    return () => window.removeEventListener('auth-expired', onExpired);
  }, []);

  useEffect(() => {
    const onHash = () => setMapInit(parseMapHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const openMap = (params = {}) => setMapInit({ ...params });
  const closeMap = () => {
    setMapInit(null);
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    setView('chat');
  };

  if (mapInit) {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <Campus key={JSON.stringify(mapInit)} initial={mapInit} onBack={closeMap} />
      </Suspense>
    );
  }

  if (checking) {
    return <LoadingScreen />;
  }

  if (!user) {
    return (
      <Login
        onLoggedIn={(u, opts = {}) => {
          setUser(u);
          if (opts.isNewApplicant && u.role === 'applicant') {
            setApplicantTab('Apply');
            setView('applicant');
          }
        }}
        onMap={() => openMap()}
      />
    );
  }

  if (view === 'admin' && user.role === 'admin') {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <Admin onBack={() => setView('chat')} />
      </Suspense>
    );
  }

  if (view === 'hod' && user.role === 'hod') {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <Hod onBack={() => setView('chat')} />
      </Suspense>
    );
  }

  if (view === 'teacher' && user.role === 'teacher') {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <Teacher initialTab={teacherTab} onBack={() => setView('chat')} />
      </Suspense>
    );
  }

  if (view === 'applicant' && user.role === 'applicant') {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <Applicant user={user} initialTab={applicantTab} onBack={() => setView('chat')} />
      </Suspense>
    );
  }

  return (
    <Chat
      user={user}
      onLogout={logout}
      onAdmin={() => setView('admin')}
      onHod={() => setView('hod')}
      onTeacher={(tab = 'Grading') => {
        setTeacherTab(tab);
        setView('teacher');
      }}
      onApplicant={(tab = 'Apply') => {
        setApplicantTab(tab);
        setView('applicant');
      }}
      onMap={openMap}
    />
  );
}

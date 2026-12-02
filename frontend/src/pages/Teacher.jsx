import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import {
  GraduationCap,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  AlertCircle,
  RefreshCw,
  ArrowRight,
  MapPin,
  Upload,
  Download,
  FileText,
  Users,
  Bell,
  X,
} from '../components/Icons.jsx';

const TABS = [
  { id: 'Grading', label: 'Exam Grading Tasks', icon: CheckCircle2 },
  { id: 'Exams', label: 'Exams & Syllabus', icon: BookOpen },
  { id: 'Attendance', label: 'Weekly Attendance', icon: Users },
  { id: 'Notifications', label: 'Reminders & Alerts', icon: Bell },
  { id: 'Subjects', label: 'My Subjects & Timetable', icon: Calendar },
];

function shiftIsoDate(dateStr, days) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

const btnPrimary =
  'inline-flex items-center gap-1.5 rounded-xl bg-[#641421] hover:bg-[#171415] text-white text-xs font-semibold px-3.5 py-2 shadow-2xs disabled:opacity-50 transition-all cursor-pointer';
const btnSecondary =
  'inline-flex items-center gap-1.5 rounded-xl border border-[#D5C9C4] bg-[#FAF8F6] hover:bg-[#fff1f3] hover:border-[#641421] text-[#171415] text-xs font-semibold px-3 py-1.5 shadow-2xs disabled:opacity-50 transition-all cursor-pointer';

function AttendanceRegisterTable({ loading, records }) {
  if (loading || !records) {
    return <div className="p-4 text-center text-xs text-slate-400">Loading weekly register...</div>;
  }
  return (
    <table className="w-full text-left text-xs">
      <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
        <tr>
          <th className="p-2.5">Roll No</th>
          <th className="p-2.5">Student Name</th>
          {records.scheduled_dates.map((d) => (
            <th key={d.date} className="p-2.5 text-center">
              {d.short_day} ({d.date})
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {records.students.map((st) => (
          <tr key={st.student_id} className="hover:bg-slate-50/50">
            <td className="p-2.5 font-mono font-semibold text-slate-700">{st.student_number}</td>
            <td className="p-2.5 font-medium text-slate-900">{st.full_name}</td>
            {records.scheduled_dates.map((d) => {
              const stVal = st.statuses[d.date];
              return (
                <td key={d.date} className="p-2.5 text-center">
                  {stVal === 'present' ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                      P
                    </span>
                  ) : stVal === 'absent' ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">
                      A
                    </span>
                  ) : stVal === 'leave' ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                      L
                    </span>
                  ) : (
                    <span className="text-[10px] text-slate-400 italic">Pending</span>
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function Teacher({ onBack, initialTab = 'Grading' }) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [tasksData, setTasksData] = useState(null);
  const [subjects, setSubjects] = useState([]);
  const [timetable, setTimetable] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Weekly attendance state
  const [selectedWeek, setSelectedWeek] = useState('');
  const selectedWeekRef = useRef('');
  const [attendanceData, setAttendanceData] = useState(null);
  const [attendanceHistory, setAttendanceHistory] = useState([]);
  const [historySubjectFilter, setHistorySubjectFilter] = useState('all');
  const [expandedHistoryKey, setExpandedHistoryKey] = useState(null);
  const [historyRecords, setHistoryRecords] = useState(null);
  const [loadingHistoryRecords, setLoadingHistoryRecords] = useState(false);
  const [notificationsData, setNotificationsData] = useState({ notifications: [], unread_count: 0 });
  const [markingNotifId, setMarkingNotifId] = useState(null);
  const [markingAllNotifs, setMarkingAllNotifs] = useState(false);
  const [downloadingAttId, setDownloadingAttId] = useState(null);
  const [uploadingAttId, setUploadingAttId] = useState(null);
  const [attUploadIssue, setAttUploadIssue] = useState(null);
  const [expandedAttSubjectId, setExpandedAttSubjectId] = useState(null);
  const [attRecords, setAttRecords] = useState(null);
  const [loadingAttRecords, setLoadingAttRecords] = useState(false);
  const attFileInputRefs = useRef({});

  // Active exam grading state
  const [gradingExam, setGradingExam] = useState(null);
  const [students, setStudents] = useState([]);
  const [markInputs, setMarkInputs] = useState({});
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [savingMarks, setSavingMarks] = useState(false);
  const [downloadingTemplateId, setDownloadingTemplateId] = useState(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadIssue, setUploadIssue] = useState(null);
  const fileInputRef = useRef(null);

  // Exam & Assignment syllabus state
  const [teacherExams, setTeacherExams] = useState([]);
  const [editingSyllabusId, setEditingSyllabusId] = useState(null);
  const [syllabusDraft, setSyllabusDraft] = useState('');
  const [savingSyllabusId, setSavingSyllabusId] = useState(null);

  const loadAttendance = useCallback(async (weekOverride = selectedWeekRef.current) => {
    const att = await api.teacherAttendanceSheets(weekOverride || '');
    setAttendanceData(att);
    if (att?.week_start) {
      selectedWeekRef.current = att.week_start;
      setSelectedWeek(att.week_start);
    }
    return att;
  }, []);

  const loadAll = useCallback(async (weekOverride = selectedWeekRef.current) => {
    setLoading(true);
    setError('');
    try {
      const [tasks, subRes, ttRes, attRes, histRes, notifRes, examsRes] = await Promise.all([
        api.teacherGradingTasks(),
        api.teacherSubjects().catch(() => ({ subjects: [] })),
        api.teacherTimetable().catch(() => ({ timetable: [] })),
        api.teacherAttendanceSheets(weekOverride || '').catch(() => null),
        api.teacherAttendanceHistory().catch(() => ({ history: [] })),
        api.teacherNotifications().catch(() => ({ notifications: [], unread_count: 0 })),
        api.teacherExams().catch(() => ({ exams: [] })),
      ]);
      setTasksData(tasks);
      setSubjects(subRes.subjects || []);
      setTimetable(ttRes.timetable || []);
      setAttendanceHistory(histRes?.history || []);
      setNotificationsData(notifRes || { notifications: [], unread_count: 0 });
      setTeacherExams(examsRes?.exams || []);
      if (attRes) {
        setAttendanceData(attRes);
        if (attRes.week_start) {
          selectedWeekRef.current = attRes.week_start;
          setSelectedWeek(attRes.week_start);
        }
      }
    } catch (err) {
      setError(err.message || 'Failed to load faculty portal data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll('');
  }, [loadAll]);

  const openGradingSheet = async (examId) => {
    setLoadingStudents(true);
    setError('');
    setSuccess('');
    setUploadIssue(null);
    try {
      const res = await api.teacherExamStudents(examId);
      setGradingExam(res.examination);
      setStudents(res.students || []);
      const initial = {};
      for (const s of res.students || []) {
        initial[s.student_id] = s.marks_obtained !== null && s.marks_obtained !== undefined ? String(s.marks_obtained) : '';
      }
      setMarkInputs(initial);
    } catch (err) {
      setError(err.message || 'Failed to load enrolled students');
    } finally {
      setLoadingStudents(false);
    }
  };

  const handleDownloadBlankCsv = async (exam) => {
    if (!exam?.id) return;
    setDownloadingTemplateId(exam.id);
    setError('');
    try {
      const fallback = `${exam.subject_code}_${String(exam.exam_type || 'exam').replace(/\s+/g, '_')}_blank_marks.csv`;
      const { blob, filename } = await api.downloadTeacherBlankCsv(exam.id, fallback);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Failed to download blank CSV template');
    } finally {
      setDownloadingTemplateId(null);
    }
  };

  const handleFileUpload = async (ev) => {
    const file = ev.target.files?.[0];
    if (!file || !gradingExam) return;
    setUploadingFile(true);
    setError('');
    setSuccess('');
    setUploadIssue(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await api.uploadTeacherExamMarks(gradingExam.id, formData);
      setSuccess(
        `Uploaded "${file.name}" and saved marks for ${res.saved_count} student(s) (${res.marks_entered}/${res.enrolled_students} graded).`
      );
      await Promise.all([loadAll(), openGradingSheetAfterSave(gradingExam.id)]);
    } catch (err) {
      if (err.data?.needs_reupload) {
        setUploadIssue({
          filename: file.name,
          message: err.message,
          missing_students: err.data.missing_students || [],
          invalid_rows: err.data.invalid_rows || [],
          unknown_students: err.data.unknown_students || [],
        });
      } else {
        setError(err.message || 'Failed to upload marks file');
      }
    } finally {
      setUploadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSaveMarks = async (e) => {
    e.preventDefault();
    if (!gradingExam) return;

    const payload = [];
    for (const s of students) {
      const raw = (markInputs[s.student_id] ?? '').trim();
      if (raw === '') continue;
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0 || num > 100) {
        setError(`Invalid marks for ${s.full_name} (${s.student_number}). Enter a number between 0 and 100.`);
        return;
      }
      payload.push({ student_id: s.student_id, marks_obtained: num });
    }

    if (payload.length === 0) {
      setError('Please enter marks for at least one student before saving.');
      return;
    }

    setSavingMarks(true);
    setError('');
    setSuccess('');
    try {
      const res = await api.submitTeacherExamMarks(gradingExam.id, payload);
      setSuccess(
        `Saved marks for ${res.saved_count} student(s). Progress: ${res.marks_entered}/${res.enrolled_students} graded.`
      );
      await Promise.all([loadAll(), openGradingSheetAfterSave(gradingExam.id)]);
    } catch (err) {
      setError(err.message || 'Failed to submit marks');
    } finally {
      setSavingMarks(false);
    }
  };

  const openGradingSheetAfterSave = async (examId) => {
    const res = await api.teacherExamStudents(examId);
    setGradingExam(res.examination);
    setStudents(res.students || []);
    const updated = {};
    for (const s of res.students || []) {
      updated[s.student_id] = s.marks_obtained !== null && s.marks_obtained !== undefined ? String(s.marks_obtained) : '';
    }
    setMarkInputs(updated);
  };

  const handleSelectWeek = async (nextWeek) => {
    if (!nextWeek) return;
    selectedWeekRef.current = nextWeek;
    setSelectedWeek(nextWeek);
    setExpandedAttSubjectId(null);
    setAttRecords(null);
    setAttUploadIssue(null);
    setError('');
    try {
      await loadAttendance(nextWeek);
    } catch (err) {
      setError(err.message || 'Failed to load attendance sheets for selected week');
    }
  };

  const handleDownloadAttendanceBlankCsv = async (sheet) => {
    const week = attendanceData?.week_start || selectedWeek;
    setDownloadingAttId(sheet.subject_id);
    setError('');
    try {
      const fallback = `${sheet.subject_code}_week_${week}_attendance_blank.csv`;
      const { blob, filename } = await api.downloadTeacherAttendanceBlankCsv(sheet.subject_id, week, fallback);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Failed to download blank attendance CSV');
    } finally {
      setDownloadingAttId(null);
    }
  };

  const handleUploadAttendanceCsv = async (sheet, ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const week = attendanceData?.week_start || selectedWeek;
    setUploadingAttId(sheet.subject_id);
    setError('');
    setSuccess('');
    setAttUploadIssue(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await api.uploadTeacherAttendanceCsv(sheet.subject_id, week, formData);
      setSuccess(
        `Uploaded "${file.name}" for ${sheet.subject_code} (Week of ${res.week_start}): saved ${res.records_count} attendance entries (${res.present_count} Present, ${res.absent_count} Absent).`
      );
      const refreshedAtt = await loadAttendance(week);
      api.teacherNotifications().then(setNotificationsData).catch(() => {});
      api.teacherAttendanceHistory().then((r) => setAttendanceHistory(r?.history || [])).catch(() => {});
      const effectiveWeek = refreshedAtt?.week_start || week;
      setExpandedAttSubjectId(sheet.subject_id);
      setLoadingAttRecords(true);
      try {
        const rec = await api.teacherAttendanceRecords(sheet.subject_id, effectiveWeek);
        setAttRecords(rec);
      } finally {
        setLoadingAttRecords(false);
      }
    } catch (err) {
      if (err.data?.needs_reupload) {
        setAttUploadIssue({
          subject_id: sheet.subject_id,
          subject_code: sheet.subject_code,
          filename: file.name,
          message: err.message,
          missing_students: err.data.missing_students || [],
          missing_entries: err.data.missing_entries || [],
          invalid_entries: err.data.invalid_entries || [],
          unknown_students: err.data.unknown_students || [],
        });
      } else {
        setError(err.message || 'Failed to upload attendance CSV');
      }
    } finally {
      setUploadingAttId(null);
      if (attFileInputRefs.current[sheet.subject_id]) {
        attFileInputRefs.current[sheet.subject_id].value = '';
      }
    }
  };

  const handleToggleAttendanceSheet = async (sheet) => {
    if (expandedAttSubjectId === sheet.subject_id) {
      setExpandedAttSubjectId(null);
      setAttRecords(null);
      return;
    }
    const week = attendanceData?.week_start || selectedWeek;
    setExpandedAttSubjectId(sheet.subject_id);
    setAttRecords(null);
    setLoadingAttRecords(true);
    setError('');
    try {
      const rec = await api.teacherAttendanceRecords(sheet.subject_id, week);
      setAttRecords(rec);
    } catch (err) {
      setError(err.message || 'Failed to load attendance sheet');
    } finally {
      setLoadingAttRecords(false);
    }
  };

  const handleToggleHistoryRegister = async (entry) => {
    const key = `${entry.subject_id}|${entry.week_start}`;
    if (expandedHistoryKey === key) {
      setExpandedHistoryKey(null);
      setHistoryRecords(null);
      return;
    }
    setExpandedHistoryKey(key);
    setHistoryRecords(null);
    setLoadingHistoryRecords(true);
    setError('');
    try {
      const rec = await api.teacherAttendanceRecords(entry.subject_id, entry.week_start);
      setHistoryRecords(rec);
    } catch (err) {
      setError(err.message || 'Failed to load logged attendance register');
    } finally {
      setLoadingHistoryRecords(false);
    }
  };

  const handleMarkNotificationRead = async (id) => {
    setMarkingNotifId(id);
    setError('');
    try {
      await api.markTeacherNotificationRead(id);
      const refreshed = await api.teacherNotifications();
      setNotificationsData(refreshed);
    } catch (err) {
      setError(err.message || 'Failed to mark reminder as read');
    } finally {
      setMarkingNotifId(null);
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    setMarkingAllNotifs(true);
    setError('');
    try {
      await api.markAllTeacherNotificationsRead();
      const refreshed = await api.teacherNotifications();
      setNotificationsData(refreshed);
    } catch (err) {
      setError(err.message || 'Failed to mark reminders as read');
    } finally {
      setMarkingAllNotifs(false);
    }
  };

  const handleOpenReminderWeek = async (notif) => {
    setActiveTab('Attendance');
    setGradingExam(null);
    if (notif?.week_start && notif.week_start !== (attendanceData?.week_start || selectedWeek)) {
      await handleSelectWeek(notif.week_start);
    }
  };

  const handleSaveSyllabus = async (examId) => {
    setSavingSyllabusId(examId);
    setError('');
    setSuccess('');
    try {
      await api.saveTeacherExamSyllabus(examId, syllabusDraft.trim() || null);
      setSuccess('Exam syllabus saved. Students can now ask the assistant for this syllabus.');
      setEditingSyllabusId(null);
      setSyllabusDraft('');
      const examsRes = await api.teacherExams().catch(() => ({ exams: [] }));
      setTeacherExams(examsRes?.exams || []);
    } catch (err) {
      setError(err.message || 'Failed to save exam syllabus');
    } finally {
      setSavingSyllabusId(null);
    }
  };

  const pendingExams = (tasksData?.exams || []).filter((e) => !e.is_completed);
  const completedExams = (tasksData?.exams || []).filter((e) => e.is_completed);
  const missingAttendanceCount = attendanceData?.missing_count || 0;
  const unreadNotifCount = notificationsData?.unread_count || 0;
  const unreadAttendanceReminders = (notificationsData?.notifications || []).filter(
    (n) => !n.is_read && n.notification_type === 'attendance_reminder'
  );
  const faculty = tasksData?.faculty;

  const enteredScores = students
    .map((s) => Number(markInputs[s.student_id]))
    .filter((n, idx) => (markInputs[students[idx]?.student_id] ?? '').trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 100);
  const avgScore = enteredScores.length
    ? (enteredScores.reduce((a, b) => a + b, 0) / enteredScores.length).toFixed(1)
    : '—';
  const passCount = enteredScores.filter((n) => n >= 50).length;

  return (
    <div className="h-full flex flex-col bg-[#FAF8F6] overflow-hidden text-[#171415]">
      <div className="h-1 bg-[#641421] shrink-0" />
      {/* Top Navbar */}
      <header className="h-14 border-b border-[#ECE5E2] px-4 md:px-6 flex items-center justify-between gap-3 bg-white/95 backdrop-blur-md sticky top-0 z-20">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="flex items-center gap-1.5 text-xs font-semibold text-[#686868] hover:text-[#641421] transition-colors p-1.5 rounded-lg hover:bg-[#fff1f3] cursor-pointer"
          >
            <span>&larr; Back to Chat</span>
          </button>
          <div className="h-4 w-px bg-[#E5DDD9]" />
          <div className="flex items-center gap-2">
            <span className="p-1 rounded-sm bg-[#641421] text-white">
              <GraduationCap className="w-4 h-4" />
            </span>
            <span className="font-semibold text-xs md:text-sm text-[#171415]">
              Faculty Portal &middot; <span className="text-[#8B1738]">{faculty?.department_name || 'Teaching & Grading'}</span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {unreadNotifCount > 0 && (
            <button
              onClick={() => {
                setActiveTab('Notifications');
                setGradingExam(null);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#fff1f3] text-[#641421] border border-[#bd8d94]/50 hover:bg-[#641421] hover:text-white transition-all cursor-pointer"
            >
              <Bell className="w-3 h-3" />
              <span>{unreadNotifCount} HOD Reminder{unreadNotifCount === 1 ? '' : 's'}</span>
            </button>
          )}
          {missingAttendanceCount > 0 && (
            <button
              onClick={() => {
                setActiveTab('Attendance');
                setGradingExam(null);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 transition-all cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse" />
              <span>{missingAttendanceCount} Missing Attendance</span>
            </button>
          )}
          {pendingExams.length > 0 && (
            <button
              onClick={() => {
                setActiveTab('Grading');
                setGradingExam(null);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-all cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
              <span>{pendingExams.length} Pending Grading</span>
            </button>
          )}
          <button
            onClick={() => loadAll(selectedWeekRef.current)}
            disabled={loading}
            className="p-1.5 rounded-lg text-[#686868] hover:text-[#641421] hover:bg-[#fff1f3] transition-colors cursor-pointer"
            title="Refresh data"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {/* Main Layout */}
      <div className="flex-1 flex overflow-hidden">
        {/* Sidebar */}
        <aside className="w-60 border-r border-[#ECE5E2] bg-white p-3 space-y-1 shrink-0 overflow-y-auto hidden md:block">
          <div className="px-3 py-2 text-[10px] font-bold text-[#681522] uppercase tracking-[0.12em]">
            Faculty Workspace
          </div>
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => {
                  setActiveTab(t.id);
                  if (t.id !== 'Grading') setGradingExam(null);
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                  active
                    ? 'bg-[#641421] text-white font-semibold shadow-2xs'
                    : 'text-[#686868] hover:text-[#641421] hover:bg-[#fff1f3]/70'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Icon className={`w-4 h-4 ${active ? 'text-[#FFD1DA]' : 'text-[#888888]'}`} />
                  <span>{t.label}</span>
                </div>
                {t.id === 'Grading' && pendingExams.length > 0 && (
                  <span className="w-4 h-4 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center">
                    {pendingExams.length}
                  </span>
                )}
                {t.id === 'Attendance' && missingAttendanceCount > 0 && (
                  <span className="w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {missingAttendanceCount}
                  </span>
                )}
                {t.id === 'Notifications' && unreadNotifCount > 0 && (
                  <span className={`w-4 h-4 rounded-full text-[10px] font-bold flex items-center justify-center ${active ? 'bg-[#ED1F80] text-white' : 'bg-[#641421] text-white'}`}>
                    {unreadNotifCount}
                  </span>
                )}
              </button>
            );
          })}

          {faculty && (
            <div className="mt-6 mx-1 p-3 rounded-xl bg-[#f8f6f3] border border-[#E5DDD9] text-[11px] space-y-1">
              <div className="font-semibold text-[#171415]">{faculty.full_name}</div>
              <div className="text-[#681522] font-mono">{faculty.employee_number}</div>
              <div className="text-[#686868]">{faculty.department_name}</div>
            </div>
          )}
        </aside>

        {/* Content Area */}
        <main className="flex-1 p-4 md:p-6 overflow-y-auto space-y-6">
          {/* Mobile Tabs */}
          <div className="flex md:hidden gap-1.5 overflow-x-auto pb-2">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                  activeTab === t.id
                    ? 'bg-[#641421] text-white font-semibold'
                    : 'bg-white border border-[#E5DDD9] text-[#171415]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{error}</span>
              </div>
              <button onClick={() => setError('')} className="cursor-pointer"><X className="w-3.5 h-3.5" /></button>
            </div>
          )}

          {success && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{success}</span>
              </div>
              <button onClick={() => setSuccess('')} className="cursor-pointer"><X className="w-3.5 h-3.5" /></button>
            </div>
          )}

          {/* TAB 1: GRADING TASKS */}
          {activeTab === 'Grading' && !gradingExam && (
            <div className="space-y-6 animate-fade-in">
              <div>
                <h1 className="text-lg font-bold text-slate-900">Assigned Exam Grading Tasks</h1>
                <p className="text-xs text-slate-500">
                  Examinations assigned to you by your Head of Department for student mark entry and grading.
                </p>
              </div>

              {loading && !tasksData ? (
                <div className="p-8 rounded-2xl bg-white border border-slate-200 text-center text-xs text-slate-500">
                  Loading assigned grading tasks...
                </div>
              ) : (tasksData?.exams || []).length === 0 ? (
                <div className="p-8 rounded-2xl bg-white border border-slate-200/80 text-center space-y-2">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                  <div className="font-bold text-sm text-slate-900">No grading tasks assigned</div>
                  <p className="text-xs text-slate-500">
                    When your HOD assigns an examination to you for grading, it will appear right here.
                  </p>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Pending Grading */}
                  <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 shadow-2xs space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-900 uppercase tracking-wider">
                      <Clock className="w-4 h-4 text-amber-600" />
                      <span>Pending Grading ({pendingExams.length})</span>
                    </div>

                    {pendingExams.length === 0 ? (
                      <div className="p-4 rounded-xl bg-white border border-amber-200/60 text-xs text-slate-500">
                        All assigned exams have been graded.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {pendingExams.map((ex) => (
                          <div key={ex.id} className="p-4 rounded-xl bg-white border border-amber-200 text-xs space-y-3 shadow-2xs">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="font-bold text-slate-900 text-sm">
                                  {ex.exam_type} &middot; {ex.subject_code}
                                </div>
                                <div className="text-slate-600">
                                  {ex.subject_name} ({ex.course_name}, Sem {ex.semester})
                                </div>
                              </div>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 whitespace-nowrap">
                                Action Required
                              </span>
                            </div>

                            <div className="text-[11px] text-slate-500 space-y-0.5">
                              <div>
                                Date: <strong className="text-slate-700">{ex.exam_date}</strong> &middot; {ex.start_time} - {ex.end_time}
                              </div>
                              {ex.room_number && (
                                <div>
                                  Venue: <strong className="text-slate-700">{ex.room_number}</strong> ({ex.building_name})
                                </div>
                              )}
                              {ex.assigned_by_name && (
                                <div>
                                  Assigned by: <strong className="text-slate-700">{ex.assigned_by_name}</strong>
                                  {ex.grading_assigned_at ? ` on ${ex.grading_assigned_at}` : ''}
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center justify-between pt-2 border-t border-amber-100 gap-2">
                              <span className="text-[11px] font-semibold text-amber-700">
                                Graded: {ex.marks_entered} / {ex.enrolled_students} students
                              </span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleDownloadBlankCsv(ex)}
                                  disabled={downloadingTemplateId === ex.id}
                                  className={btnSecondary}
                                  title="Download blank CSV with enrolled students to fill marks in Excel"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>{downloadingTemplateId === ex.id ? 'Downloading...' : 'Blank CSV'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openGradingSheet(ex.id)}
                                  disabled={loadingStudents}
                                  className={btnPrimary}
                                >
                                  <span>{ex.marks_entered > 0 ? 'Continue Grading' : 'Grade Exam'}</span>
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Completed Grading */}
                  {completedExams.length > 0 && (
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/30 p-4 shadow-2xs space-y-3">
                      <div className="flex items-center gap-2 text-xs font-bold text-emerald-900 uppercase tracking-wider">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <span>Completed Grading ({completedExams.length})</span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {completedExams.map((ex) => (
                          <div key={ex.id} className="p-4 rounded-xl bg-white border border-emerald-200 text-xs space-y-2 shadow-2xs">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="font-bold text-slate-900">
                                  {ex.exam_type} &middot; {ex.subject_code}
                                </div>
                                <div className="text-slate-600 text-[11px]">
                                  {ex.subject_name} ({ex.course_name}, Sem {ex.semester})
                                </div>
                              </div>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 whitespace-nowrap">
                                Completed ({ex.marks_entered}/{ex.enrolled_students})
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center justify-between pt-2 border-t border-emerald-100 gap-2">
                              <span className="text-[11px] text-slate-400">Exam Date: {ex.exam_date}</span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleDownloadBlankCsv(ex)}
                                  disabled={downloadingTemplateId === ex.id}
                                  className={btnSecondary}
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>{downloadingTemplateId === ex.id ? 'Downloading...' : 'Blank CSV'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openGradingSheet(ex.id)}
                                  className={btnSecondary}
                                >
                                  View / Edit Marks
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* GRADING SHEET VIEW */}
          {activeTab === 'Grading' && gradingExam && (
            <div className="space-y-4 animate-fade-in">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      setGradingExam(null);
                      setError('');
                    }}
                    className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 mb-1 cursor-pointer"
                  >
                    &larr; Back to Assigned Grading Tasks
                  </button>
                  <h1 className="text-lg font-bold text-slate-900">
                    Grade Examination: {gradingExam.exam_type} &middot; {gradingExam.subject_code}
                  </h1>
                  <p className="text-xs text-slate-500">
                    {gradingExam.subject_name} &middot; {gradingExam.course_name} (Sem {gradingExam.semester}) &middot;{' '}
                    {gradingExam.exam_date} ({gradingExam.start_time} - {gradingExam.end_time})
                  </p>
                </div>

                <div className="flex items-center gap-3 bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs">
                  <div>
                    <span className="text-slate-400">Graded:</span>{' '}
                    <strong className="text-slate-900">{enteredScores.length}/{students.length}</strong>
                  </div>
                  <div className="h-3.5 w-px bg-slate-200" />
                  <div>
                    <span className="text-slate-400">Avg:</span>{' '}
                    <strong className="text-slate-900">{avgScore}</strong>
                  </div>
                  <div className="h-3.5 w-px bg-slate-200" />
                  <div>
                    <span className="text-slate-400">Pass (&ge;50):</span>{' '}
                    <strong className="text-emerald-700">{passCount}</strong>
                  </div>
                </div>
              </div>

              {/* Bulk Excel / CSV Marks Upload */}
              <div className="rounded-2xl border border-emerald-200/80 bg-white p-4 shadow-2xs space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                      <FileText className="w-4 h-4 text-emerald-600" />
                      <span>Upload Marks via Excel / CSV</span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Upload a <code className="font-mono bg-slate-100 px-1 rounded">.csv</code> or{' '}
                      <code className="font-mono bg-slate-100 px-1 rounded">.xlsx</code> file with{' '}
                      <code className="font-mono bg-slate-100 px-1 rounded">student_number</code> and{' '}
                      <code className="font-mono bg-slate-100 px-1 rounded">marks_obtained</code> (0–100). All enrolled students must have marks.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleDownloadBlankCsv(gradingExam)}
                      disabled={students.length === 0 || downloadingTemplateId === gradingExam.id}
                      className={btnSecondary}
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{downloadingTemplateId === gradingExam.id ? 'Downloading...' : 'Download Blank CSV'}</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".csv,.xlsx"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploadingFile || students.length === 0}
                      className={btnPrimary}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingFile ? 'Reading & Saving...' : 'Upload CSV / Excel'}</span>
                    </button>
                  </div>
                </div>

                {uploadIssue && (
                  <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50/90 p-3.5 text-xs text-rose-900 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-bold text-rose-950">
                            Missing or Invalid Marks in &ldquo;{uploadIssue.filename}&rdquo; &mdash; Upload a New CSV
                          </div>
                          <p className="text-rose-800 mt-0.5">{uploadIssue.message} No marks were saved.</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setUploadIssue(null)}
                        className="text-rose-400 hover:text-rose-700 cursor-pointer"
                        aria-label="Dismiss upload warning"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {uploadIssue.missing_students.length > 0 && (
                      <div className="rounded-lg bg-white/80 border border-rose-200/80 p-2.5 space-y-1">
                        <div className="font-semibold text-[11px] text-rose-900 uppercase tracking-wider">
                          Students Missing Marks ({uploadIssue.missing_students.length})
                        </div>
                        <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-rose-800">
                          {uploadIssue.missing_students.map((ms, idx) => (
                            <li key={idx}>
                              <span className="font-mono font-semibold">{ms.student_number}</span> &middot; {ms.full_name} &mdash; {ms.reason}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {uploadIssue.invalid_rows.length > 0 && (
                      <div className="rounded-lg bg-white/80 border border-rose-200/80 p-2.5 space-y-1">
                        <div className="font-semibold text-[11px] text-rose-900 uppercase tracking-wider">
                          Invalid Marks Rows ({uploadIssue.invalid_rows.length})
                        </div>
                        <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-rose-800">
                          {uploadIssue.invalid_rows.map((ir, idx) => (
                            <li key={idx}>
                              Row {ir.row}{ir.student_number ? ` (${ir.student_number})` : ''}: &ldquo;{ir.value ?? ''}&rdquo; &mdash; {ir.reason}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {uploadIssue.unknown_students.length > 0 && (
                      <div className="rounded-lg bg-white/80 border border-rose-200/80 p-2.5 space-y-1">
                        <div className="font-semibold text-[11px] text-rose-900 uppercase tracking-wider">
                          Unrecognized Students ({uploadIssue.unknown_students.length})
                        </div>
                        <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-rose-800">
                          {uploadIssue.unknown_students.map((us, idx) => (
                            <li key={idx}>
                              Row {us.row}: <span className="font-mono font-semibold">{us.identifier}</span> is not enrolled in {gradingExam.subject_code}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="flex items-center justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={uploadingFile}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold px-3 py-1.5 shadow-2xs transition-all cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload New CSV</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <form onSubmit={handleSaveMarks} className="rounded-2xl border border-slate-200/80 bg-white shadow-2xs overflow-hidden">
                <div className="p-3.5 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Enrolled Students ({students.length})
                  </span>
                  <span className="text-[11px] text-slate-500">Enter marks from 0 to 100</span>
                </div>

                {students.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No students are enrolled in {gradingExam.subject_code}.
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50/50 border-b border-slate-200/80 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      <tr>
                        <th className="p-3">Roll Number</th>
                        <th className="p-3">Student Name</th>
                        <th className="p-3 text-center">Status</th>
                        <th className="p-3 text-right w-44">Marks Obtained (0–100)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {students.map((st) => {
                        const val = markInputs[st.student_id] ?? '';
                        const hasVal = val.trim() !== '';
                        return (
                          <tr key={st.student_id} className="hover:bg-slate-50/50">
                            <td className="p-3 font-mono font-semibold text-slate-700">{st.student_number}</td>
                            <td className="p-3">
                              <div className="font-semibold text-slate-900">{st.full_name}</div>
                              <div className="text-[11px] text-slate-400">{st.email}</div>
                            </td>
                            <td className="p-3 text-center">
                              {hasVal ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  Entered
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                  Pending
                                </span>
                              )}
                            </td>
                            <td className="p-3 text-right">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="0.5"
                                placeholder="0 - 100"
                                aria-label={`Marks for ${st.full_name}`}
                                value={val}
                                onChange={(e) =>
                                  setMarkInputs((prev) => ({ ...prev, [st.student_id]: e.target.value }))
                                }
                                className="w-28 text-right rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}

                <div className="p-4 bg-slate-50 border-t border-slate-200/80 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setGradingExam(null)}
                    className={btnSecondary}
                  >
                    Back to Tasks
                  </button>
                  <button
                    type="submit"
                    disabled={savingMarks || students.length === 0}
                    className={btnPrimary}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{savingMarks ? 'Saving Marks...' : 'Save Student Marks'}</span>
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* TAB 2: WEEKLY ATTENDANCE */}
          {activeTab === 'Attendance' && (
            <div className="space-y-6 animate-fade-in">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div>
                  <h1 className="text-lg font-bold text-slate-900">Weekly Attendance Sheets</h1>
                  <p className="text-xs text-slate-500">
                    Download a fresh blank CSV each week, mark <strong className="text-emerald-700">P</strong> for Present and{' '}
                    <strong className="text-rose-700">A</strong> for Absent, and upload the completed CSV.
                  </p>
                </div>

                {/* Week Picker */}
                <div className="flex flex-wrap items-center gap-1.5 bg-white border border-slate-200 rounded-xl p-1.5 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => handleSelectWeek(shiftIsoDate(attendanceData?.week_start || selectedWeek, -7))}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    &larr; Prev Week
                  </button>
                  <input
                    type="date"
                    aria-label="Select week date"
                    value={attendanceData?.week_start || selectedWeek}
                    onChange={(e) => handleSelectWeek(e.target.value)}
                    className="text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => handleSelectWeek(shiftIsoDate(attendanceData?.week_start || selectedWeek, 7))}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    Next Week &rarr;
                  </button>
                </div>
              </div>

              {attendanceData && (
                <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-950">
                  <div>
                    Active Sheet Period: <strong>{attendanceData.week_start}</strong> to <strong>{attendanceData.week_end}</strong>
                    {attendanceData.week_start === attendanceData.current_week_start && (
                      <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white">
                        Current Week
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-emerald-800">
                    Pending this week: <strong>{attendanceData.missing_count}</strong> / {attendanceData.sheets.length} classes
                  </div>
                </div>
              )}

              {unreadAttendanceReminders.length > 0 && (
                <div className="rounded-2xl border border-purple-200 bg-purple-50/70 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-purple-950">
                      <Bell className="w-4 h-4 text-purple-600" />
                      <span>HOD Attendance Reminders ({unreadAttendanceReminders.length})</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleMarkAllNotificationsRead}
                      disabled={markingAllNotifs}
                      className="text-[11px] font-semibold text-purple-700 hover:text-purple-900 cursor-pointer disabled:opacity-50"
                    >
                      {markingAllNotifs ? 'Marking...' : 'Dismiss all'}
                    </button>
                  </div>
                  <div className="space-y-2">
                    {unreadAttendanceReminders.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-xl bg-white border border-purple-200/80 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="font-bold text-slate-900">{n.title}</div>
                          <p className="text-[11px] text-slate-600">{n.message}</p>
                          <div className="text-[10px] text-slate-400">
                            {n.sender_name ? `From ${n.sender_name} · ` : ''}Sent {n.created_at}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {n.week_start && n.week_start !== (attendanceData?.week_start || selectedWeek) && (
                            <button
                              type="button"
                              onClick={() => handleOpenReminderWeek(n)}
                              className={btnSecondary}
                            >
                              Go to Week
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleMarkNotificationRead(n.id)}
                            disabled={markingNotifId === n.id}
                            className="inline-flex items-center gap-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-semibold px-2.5 py-1.5 disabled:opacity-50 cursor-pointer"
                          >
                            {markingNotifId === n.id ? 'Marking...' : 'Mark Read'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {!attendanceData?.sheets?.length ? (
                <div className="p-8 rounded-2xl bg-white border border-slate-200/80 text-center text-xs text-slate-500">
                  No subjects assigned to your faculty profile yet.
                </div>
              ) : (
                <div className="space-y-4">
                  {attendanceData.sheets.map((sheet) => {
                    const issue = attUploadIssue?.subject_id === sheet.subject_id ? attUploadIssue : null;
                    const isExpanded = expandedAttSubjectId === sheet.subject_id;
                    return (
                      <div
                        key={sheet.subject_id}
                        className={`rounded-2xl border p-4 shadow-2xs space-y-3 ${
                          sheet.is_submitted
                            ? 'border-emerald-200 bg-white'
                            : 'border-rose-200 bg-rose-50/30'
                        }`}
                      >
                        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-sm text-slate-900">
                                {sheet.subject_code} &middot; {sheet.subject_name}
                              </span>
                              {sheet.is_submitted ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200">
                                  Submitted {sheet.submitted_at ? `(${sheet.submitted_at})` : ''}
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-200">
                                  Attendance Missing
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {sheet.course_name} (Sem {sheet.semester}) &middot; {sheet.enrolled_students} enrolled students &middot; Class dates:{' '}
                              <strong className="text-slate-700">
                                {sheet.scheduled_dates.map((d) => `${d.short_day} ${d.date}`).join(', ')}
                              </strong>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleDownloadAttendanceBlankCsv(sheet)}
                              disabled={downloadingAttId === sheet.subject_id}
                              className={btnSecondary}
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>{downloadingAttId === sheet.subject_id ? 'Downloading...' : 'Download Blank CSV'}</span>
                            </button>

                            <input
                              ref={(el) => {
                                attFileInputRefs.current[sheet.subject_id] = el;
                              }}
                              type="file"
                              accept=".csv,.xlsx"
                              onChange={(ev) => handleUploadAttendanceCsv(sheet, ev)}
                              className="hidden"
                            />
                            <button
                              type="button"
                              onClick={() => attFileInputRefs.current[sheet.subject_id]?.click()}
                              disabled={uploadingAttId === sheet.subject_id}
                              className={btnPrimary}
                            >
                              <Upload className="w-3.5 h-3.5" />
                              <span>
                                {uploadingAttId === sheet.subject_id
                                  ? 'Reading CSV...'
                                  : sheet.is_submitted
                                  ? 'Re-upload CSV'
                                  : 'Upload Filled CSV'}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleToggleAttendanceSheet(sheet)}
                              className={btnSecondary}
                            >
                              <span>{isExpanded ? 'Hide Sheet' : 'View Sheet'}</span>
                            </button>
                          </div>
                        </div>

                        {/* Missing / Invalid Attendance Alert */}
                        {issue && (
                          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50/90 p-3.5 text-xs text-rose-900 space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2">
                                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                                <div>
                                  <div className="font-bold text-rose-950">
                                    Missing or Invalid Attendance in &ldquo;{issue.filename}&rdquo; &mdash; Upload a New CSV
                                  </div>
                                  <p className="text-rose-800 mt-0.5">{issue.message} No attendance was saved.</p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setAttUploadIssue(null)}
                                className="text-rose-400 hover:text-rose-700 cursor-pointer"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>

                            {issue.missing_students.length > 0 && (
                              <div className="rounded-lg bg-white/80 border border-rose-200 p-2 text-[11px]">
                                <strong>Students missing from file ({issue.missing_students.length}):</strong>{' '}
                                {issue.missing_students.map((s) => `${s.student_number} (${s.full_name})`).join(', ')}
                              </div>
                            )}

                            {issue.missing_entries.length > 0 && (
                              <div className="rounded-lg bg-white/80 border border-rose-200 p-2 text-[11px] space-y-0.5">
                                <div className="font-semibold">Blank cells ({issue.missing_entries.length}):</div>
                                <ul className="list-disc pl-4">
                                  {issue.missing_entries.slice(0, 8).map((m, idx) => (
                                    <li key={idx}>
                                      {m.student_number} ({m.full_name}) &mdash; {m.date}
                                    </li>
                                  ))}
                                  {issue.missing_entries.length > 8 && <li>...and {issue.missing_entries.length - 8} more</li>}
                                </ul>
                              </div>
                            )}

                            {issue.invalid_entries.length > 0 && (
                              <div className="rounded-lg bg-white/80 border border-rose-200 p-2 text-[11px] space-y-0.5">
                                <div className="font-semibold">Invalid entries (use P or A):</div>
                                <ul className="list-disc pl-4">
                                  {issue.invalid_entries.slice(0, 8).map((inv, idx) => (
                                    <li key={idx}>
                                      Row {inv.row}{inv.student_number ? ` (${inv.student_number})` : ''}: {inv.reason}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => attFileInputRefs.current[sheet.subject_id]?.click()}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold px-3 py-1.5 cursor-pointer"
                              >
                                <Upload className="w-3.5 h-3.5" />
                                <span>Upload New CSV</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Expanded Student x Date Grid */}
                        {isExpanded && (
                          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                            <AttendanceRegisterTable loading={loadingAttRecords} records={attRecords} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Previously Logged Attendance History */}
              <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <Clock className="w-4 h-4 text-emerald-600" />
                      <span>Previously Logged Attendance ({attendanceHistory.length})</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Every week with saved attendance across your subjects. Click <strong>View Register</strong> to inspect student P/A statuses.
                    </p>
                  </div>

                  {subjects.length > 0 && (
                    <select
                      aria-label="Filter logged attendance by subject"
                      value={historySubjectFilter}
                      onChange={(e) => setHistorySubjectFilter(e.target.value)}
                      className="text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 focus:outline-none focus:border-emerald-500"
                    >
                      <option value="all">All Assigned Subjects</option>
                      {subjects.map((s) => (
                        <option key={s.subject_code} value={s.subject_code}>
                          {s.subject_code} &middot; {s.subject_name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {(() => {
                  const filteredHistory =
                    historySubjectFilter === 'all'
                      ? attendanceHistory
                      : attendanceHistory.filter((h) => h.subject_code === historySubjectFilter);
                  if (filteredHistory.length === 0) {
                    return (
                      <div className="p-6 rounded-xl bg-slate-50 border border-slate-200/60 text-center text-xs text-slate-500">
                        No previously logged attendance found for the selected filter.
                      </div>
                    );
                  }
                  return (
                    <div className="space-y-3">
                      {filteredHistory.map((entry) => {
                        const key = `${entry.subject_id}|${entry.week_start}`;
                        const isHistoryExpanded = expandedHistoryKey === key;
                        return (
                          <div
                            key={key}
                            className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 space-y-3"
                          >
                            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-bold text-xs text-slate-900">
                                    {entry.subject_code} &middot; {entry.subject_name}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                                    {entry.attendance_pct ?? 0}% Present
                                  </span>
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white border border-slate-200 text-slate-600">
                                    Week: {entry.week_start} to {entry.week_end}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                                  <span>
                                    {entry.course_name} (Sem {entry.semester})
                                  </span>
                                  <span>
                                    Dates logged:{' '}
                                    <strong className="text-slate-700">
                                      {(entry.dates_logged || []).join(', ')}
                                    </strong>
                                  </span>
                                  <span>
                                    <strong className="text-emerald-700">{entry.present_count} P</strong> &middot;{' '}
                                    <strong className="text-rose-700">{entry.absent_count} A</strong>
                                    {entry.leave_count > 0 ? (
                                      <>
                                        {' '}
                                        &middot; <strong className="text-amber-700">{entry.leave_count} L</strong>
                                      </>
                                    ) : null}{' '}
                                    ({entry.records_count} entries)
                                  </span>
                                  {entry.submitted_at && <span>Submitted {entry.submitted_at}</span>}
                                </div>
                              </div>

                              <div className="flex items-center shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleToggleHistoryRegister(entry)}
                                  className={btnPrimary}
                                >
                                  <span>{isHistoryExpanded ? 'Hide Register' : 'View Register'}</span>
                                </button>
                              </div>
                            </div>

                            {isHistoryExpanded && (
                              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                                <AttendanceRegisterTable loading={loadingHistoryRecords} records={historyRecords} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {/* TAB 3: REMINDERS & ALERTS */}
          {activeTab === 'Notifications' && (
            <div className="space-y-6 animate-fade-in">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h1 className="text-lg font-bold text-slate-900">HOD Reminders &amp; Alerts</h1>
                  <p className="text-xs text-slate-500">
                    Direct reminders from your Head of Department for weekly attendance and academic tasks.
                  </p>
                </div>
                {unreadNotifCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllNotificationsRead}
                    disabled={markingAllNotifs}
                    className={btnSecondary}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{markingAllNotifs ? 'Marking...' : `Mark All Read (${unreadNotifCount})`}</span>
                  </button>
                )}
              </div>

              {(notificationsData?.notifications || []).length === 0 ? (
                <div className="p-8 rounded-2xl bg-white border border-slate-200/80 text-center space-y-2">
                  <Bell className="w-10 h-10 text-slate-300 mx-auto" />
                  <div className="font-bold text-sm text-slate-900">No reminders or alerts</div>
                  <p className="text-xs text-slate-500">
                    Reminders sent by your HOD will appear right here instead of on the public noticeboard.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {notificationsData.notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`rounded-2xl border p-4 shadow-2xs space-y-2 ${
                        !n.is_read
                          ? 'border-purple-200 bg-purple-50/40'
                          : 'border-slate-200/80 bg-white'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-sm text-slate-900">{n.title}</span>
                            {!n.is_read ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-200">
                                Unread
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                                Read
                              </span>
                            )}
                            {n.is_resolved && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                                Attendance Submitted
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-600">{n.message}</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/60 text-[11px] text-slate-400">
                        <span>
                          {n.sender_name ? `From ${n.sender_name} · ` : ''}
                          {n.subject_code ? `${n.subject_code} · ` : ''}
                          Sent {n.created_at}
                          {n.read_at ? ` · Read ${n.read_at}` : ''}
                        </span>
                        <div className="flex items-center gap-2">
                          {n.notification_type === 'attendance_reminder' && (
                            <button
                              type="button"
                              onClick={() => handleOpenReminderWeek(n)}
                              className={btnPrimary}
                            >
                              <span>Open Attendance Sheet</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {!n.is_read && (
                            <button
                              type="button"
                              onClick={() => handleMarkNotificationRead(n.id)}
                              disabled={markingNotifId === n.id}
                              className={btnSecondary}
                            >
                              {markingNotifId === n.id ? 'Marking...' : 'Mark as Read'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: EXAMS & SYLLABUS */}
          {activeTab === 'Exams' && (
            <div className="space-y-6 animate-fade-in">
              <div>
                <h1 className="text-lg font-bold text-slate-900">Scheduled Exams, Assignments &amp; Syllabus</h1>
                <p className="text-xs text-slate-500">
                  Set or update the syllabus for upcoming exams and assignments in your subjects. If left blank, students asking in chat will be asked to check with you.
                </p>
              </div>

              {teacherExams.length === 0 ? (
                <div className="p-8 rounded-2xl bg-white border border-slate-200/80 text-center space-y-2">
                  <BookOpen className="w-10 h-10 text-slate-300 mx-auto" />
                  <div className="font-bold text-sm text-slate-900">No exams or assignments scheduled</div>
                  <p className="text-xs text-slate-500">
                    Scheduled tests, exams, and assignments for your assigned subjects will appear here.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {teacherExams.map((ex) => {
                    const isEditing = editingSyllabusId === ex.id;
                    const isAssignment = ex.exam_category === 'assignment';
                    return (
                      <div
                        key={ex.id}
                        className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs space-y-3"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-sm text-slate-900">
                                {ex.exam_type} &middot; {ex.subject_code}
                              </span>
                              {isAssignment ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200">
                                  Assignment (No Room Needed)
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  Exam
                                </span>
                              )}
                              {ex.syllabus ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700">
                                  Syllabus Set
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                  Syllabus Not Set
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-600">
                              {ex.subject_name} ({ex.course_name}, Sem {ex.semester})
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Date: <strong className="text-slate-700">{ex.exam_date}</strong> &middot; {ex.start_time} - {ex.end_time}
                              {!isAssignment && ex.room_number ? (
                                <>
                                  {' '}
                                  &middot; Venue: <strong className="text-slate-700">{ex.room_number}</strong> ({ex.building_name})
                                </>
                              ) : null}
                            </div>
                          </div>

                          {!isEditing && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSyllabusId(ex.id);
                                setSyllabusDraft(ex.syllabus || '');
                              }}
                              className={ex.syllabus ? btnSecondary : btnPrimary}
                            >
                              <span>{ex.syllabus ? 'Edit Syllabus' : '+ Add Syllabus'}</span>
                            </button>
                          )}
                        </div>

                        {isEditing ? (
                          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2.5">
                            <label className="block text-[11px] font-semibold text-slate-700">
                              Exam / Assignment Syllabus
                            </label>
                            <textarea
                              rows={3}
                              value={syllabusDraft}
                              onChange={(ev) => setSyllabusDraft(ev.target.value)}
                              placeholder="Enter covered chapters, units, or assignment topics..."
                              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                            />
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingSyllabusId(null)}
                                className={btnSecondary}
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={savingSyllabusId === ex.id}
                                onClick={() => handleSaveSyllabus(ex.id)}
                                className={btnPrimary}
                              >
                                {savingSyllabusId === ex.id ? 'Saving...' : 'Save Syllabus'}
                              </button>
                            </div>
                          </div>
                        ) : ex.syllabus ? (
                          <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3 text-xs text-slate-700 whitespace-pre-wrap">
                            {ex.syllabus}
                            {ex.syllabus_updated_at && (
                              <div className="text-[10px] text-slate-400 mt-1.5">
                                Updated {ex.syllabus_updated_at}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="text-[11px] text-amber-800 bg-amber-50/70 border border-amber-200/70 rounded-xl px-3 py-2">
                            No syllabus added yet. If a student asks for the syllabus in chat, the assistant will ask them to contact you.
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: SUBJECTS & TIMETABLE */}
          {activeTab === 'Subjects' && (
            <div className="space-y-6 animate-fade-in">
              <div>
                <h1 className="text-lg font-bold text-slate-900">My Subjects & Teaching Schedule</h1>
                <p className="text-xs text-slate-500">
                  Curriculum subjects assigned to you and your weekly classroom timetable.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 uppercase tracking-wider">
                  <BookOpen className="w-4 h-4 text-emerald-600" />
                  <span>Assigned Subjects ({subjects.length})</span>
                </div>
                {subjects.length === 0 ? (
                  <p className="text-xs text-slate-400">No subjects assigned yet.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {subjects.map((s, idx) => (
                      <div key={idx} className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-xs">
                        <div className="font-bold text-slate-900">{s.subject_code} &middot; {s.subject_name}</div>
                        <div className="text-slate-500 text-[11px]">
                          {s.course_name} (Sem {s.semester}) &middot; {s.academic_year}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 uppercase tracking-wider">
                  <Calendar className="w-4 h-4 text-emerald-600" />
                  <span>Weekly Timetable ({timetable.length} sessions)</span>
                </div>
                {timetable.length === 0 ? (
                  <p className="text-xs text-slate-400">No weekly timetable slots scheduled.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {timetable.map((t, idx) => (
                      <div key={idx} className="p-3 rounded-xl bg-slate-50 border border-slate-200/60 text-xs space-y-1">
                        <div className="flex items-center justify-between font-semibold text-slate-900">
                          <span>{['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][t.day_of_week]}</span>
                          <span className="text-emerald-700 font-mono text-[11px]">
                            {String(t.start_time).slice(0, 5)} - {String(t.end_time).slice(0, 5)}
                          </span>
                        </div>
                        <div className="font-medium text-slate-800">{t.subject_name}</div>
                        <div className="text-slate-400 text-[11px] flex items-center gap-1 pt-1 border-t border-slate-200/40">
                          <MapPin className="w-3 h-3 text-slate-400" />
                          <span>{t.room_number} ({t.building_name}, Floor {t.floor_number})</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

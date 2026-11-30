// Decides how each chat message is handled. The AI only SUGGESTS an intent;
// this code decides whether it is allowed and what data (if any) is fetched.
const db = require('../db');
const audit = require('../audit');
const config = require('../config');
const ai = require('./ai');
const retrieval = require('./retrieval');
const agentRunner = require('./agent');
const { nowInTz } = require('./time');
const { registry, META, catalog } = require('../tools');

const PERSONAL_HINT = /\b(my|me|mine|i|i'm|tasks?|pending|todo|attendance|timetable|schedule|exams?|marks|grades?|results?|class|classes|classroom|lab|room|semester|subjects?|teach|teaching|assigned|faculty|hod|head|department|admissions?|admit|apply|application|eligib\w*|eligible|fees?|deadline|last date|courses?|documents?|contact|scholarships?|hostel|library|campus|notices?|announcements?|leave|id card|students?|syllabus|policy|policies|rules?|procedure|procedures|grievance|placements?|internships?|transport|certificates?|transcripts?|events?|calendar|where|route|directions?|reach|map|navigate|building|floor|gate|canteen|cafeteria|block|located|location|office|wheelchair)\b/i;
// Words that clearly mean "this university's admissions". The AI classifier can be wrong or unavailable, so these are
// a second opinion: such a question is never answered with generic advice.
const ADMISSION_WORDS = /\b(admissions?|eligib\w*|scholarships?)\b/i;
const DAYS = new Set(['today', 'tomorrow', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'week']);

const ROLE_CAPABILITIES = {
  student: 'check your attendance, timetable, next class, exams, and marks',
  teacher: 'check your teaching timetable, next class, pending grading/attendance tasks, and attendance or marks for students in your classes',
  hod: 'check department overview, faculty workload, individual teacher details/timetables, individual student attendance/marks in your department, courses, schedules/exams, pending actions, and notices',
  applicant: 'check your submitted admission application status as well as program eligibility, fees, and deadlines',
  admin: 'query published admissions, departments, notices, and approved university policies',
  visitor: 'explore admissions, departments, notices, and approved university policies',
};

const MSG = {
  other: "I can only share your own records. I can't look up another person's attendance, marks, timetable or personal details.",
  unclear: "I'm not sure what you're asking. Could you rephrase it? I can explain study topics, generate MCQs, answer admission and university questions from approved documents, give campus directions, and look up role-specific university records.",
  noInfo: "I don't have verified university information about that, so I won't guess. It isn't in the approved documents I have. Please check with the relevant university office.",
};
const unclearFor = (role) => {
  const cap = ROLE_CAPABILITIES[role] || ROLE_CAPABILITIES.visitor;
  return `I'm not sure what you're asking. Could you rephrase it? I can explain study topics, generate practice questions, answer admission and university questions from approved documents, give campus directions, and ${cap}.`;
};
const denied = (roles) => `I can't help with that for your account. That information is only available to ${roles.join(' / ')} accounts.`;

// Deterministic guard (does not rely on the AI): does the message name some OTHER person?
// Distinguishes students from non-student staff so teachers can look up students in their own classes
// while still blocking unauthorized lookups of other teachers/staff (or classmates for students).
async function inspectOtherPeople(message, userId) {
  const { rows } = await db.query(
    `SELECT u.full_name, s.student_number, ro.role_name AS role
       FROM users u
       JOIN roles ro ON ro.id = u.role_id
       LEFT JOIN students s ON s.user_id = u.id
      WHERE u.id <> $1 AND u.is_active LIMIT 5000`,
    [userId]
  );
  const text = message.toLowerCase();
  const words = new Set(text.match(/[a-z0-9]+/g) || []);
  let teacher = false;
  let exactTeacher = false;
  let restricted = false;
  let student = false;
  let exactStudent = false;
  const exactMatchedFirstNames = new Set();

  // Pass 1: exact student_number or full name (with or without title)
  for (const r of rows) {
    const cleanName = r.full_name.toLowerCase().replace(/^(dr|prof|mr|mrs|ms)\.?\s+/, '').trim();
    const first = (cleanName.match(/[a-z]+/) || [])[0];
    const matched =
      (r.student_number && text.includes(r.student_number.toLowerCase())) ||
      text.includes(r.full_name.toLowerCase()) ||
      (cleanName.includes(' ') && text.includes(cleanName));
    if (matched) {
      if (first) exactMatchedFirstNames.add(first);
      if (r.role === 'student') { student = true; exactStudent = true; }
      else if (r.role === 'teacher') { teacher = true; exactTeacher = true; }
      else restricted = true;
    }
  }

  // Pass 2: first-name-only token fallback (skip tokens already claimed by an exact full-name match)
  for (const r of rows) {
    const cleanName = r.full_name.toLowerCase().replace(/^(dr|prof|mr|mrs|ms)\.?\s+/, '').trim();
    const first = (cleanName.match(/[a-z]+/) || [])[0];
    if (first && first.length >= 3 && words.has(first) && !exactMatchedFirstNames.has(first)) {
      if (r.role === 'student') student = true;
      else if (r.role === 'teacher') teacher = true;
      else restricted = true;
    }
  }

  const staff = teacher || restricted;
  return { any: staff || student, staff, teacher, exactTeacher, student, exactStudent, restricted };
}

async function mentionsOtherPerson(message, userId) {
  return (await inspectOtherPeople(message, userId)).any;
}

const clip = (history, n) => history.slice(-n).map((h) => ({ role: h.role, content: String(h.content).slice(0, 3500) }));
const firstName = (user) =>
  String(user.full_name || '')
    .replace(/^(?:dr|prof|mr|mrs|ms)\.?\s+/i, '')
    .trim()
    .split(/\s+/)[0]
    .slice(0, 60);

async function refuse(user, intent, reason, message, text) {
  await audit(user.id, 'chat_access_denied', 'chat', null, { intent, reason, role: user.role, message: message.slice(0, 200) });
  return { answer: text, intent: 'denied', sources: [] };
}

// Answers from approved documents (RAG) and cites the excerpts that were used
async function answerFromDocuments({ user, message, history }) {
  // A short follow-up ("what about MCA?") is searched together with the previous question
  const lastUser = [...history].reverse().find((h) => h.role === 'user');
  const query = message.length < 40 && lastUser ? `${lastUser.content} ${message}` : message;
  const hits = await retrieval.search(query.slice(0, 500), user.role);
  if (!hits.length) return { answer: MSG.noInfo, intent: 'university_info', sources: [] };

  const excerpts = hits.map((h, i) => ({ n: i + 1, source: h.title, page: h.page_number, text: h.chunk_text }));
  const out = await ai.answer({
    kind: 'documents', message, history: clip(history, 4), data: { excerpts },
    user: { first_name: firstName(user), role: user.role },
  });
  const cited = [...new Set([...out.answer.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])))]
    .filter((n) => n >= 1 && n <= excerpts.length);
  const sources = cited.map((n) => ({ n, title: hits[n - 1].title, page: hits[n - 1].page_number, document_id: hits[n - 1].document_id }));
  return { answer: out.answer, intent: 'university_info', sources };
}

// Agent mode: the model plans and calls tools step by step (see services/agent.js)
async function runAgentFor({ user, message, history }) {
  // Deterministic guard: a request naming another person never reaches personal-data tools
  // (teachers may mention students in their classes; HODs may mention students/teachers in their department).
  const hasPersonalTools = Object.values(registry).some((t) => t.personal && t.roles.includes(user.role));
  if (hasPersonalTools) {
    const other = await inspectOtherPeople(message, user.id);
    const blocked = user.role === 'hod'
      ? other.restricted
      : user.role === 'teacher'
      ? other.staff
      : other.any;
    if (blocked) {
      return refuse(user, 'agent', 'other_person', message, MSG.other);
    }
  }
  return agentRunner.runAgent({ user, message, history, now: nowInTz(config.tz) });
}

async function handleMessage({ user, message, history, mode, lastIntent, agent = false }) {
  if (agent) return runAgentFor({ user, message, history });      // the user switched on agent mode: no classification needed

  let intent = 'general_education';
  let aboutOther = false;
  let day = null;
  let place = null;
  let fromPlace = null;
  const valid = new Set(catalog().map((c) => c.name));
  const continuing = Boolean(registry[lastIntent]) || lastIntent === 'university_info';

  // Plain study questions skip classification (saves AI quota and cannot touch any records).
  if (PERSONAL_HINT.test(message) || continuing) {
    try {
      const c = await ai.classify(message, clip(history, 4), catalog());
      intent = valid.has(c.intent) ? c.intent : 'unclear';
      aboutOther = c.about_other_person === true;
      day = DAYS.has(c.day) ? c.day : null;
      place = typeof c.place === 'string' ? c.place.slice(0, 100) : null;
      fromPlace = typeof c.from_place === 'string' ? c.from_place.slice(0, 100) : null;
    } catch (err) {
      console.error('classification failed:', err.message);
      // Do NOT quietly give a generic answer to a question about this university: that looks like a real answer but is not.
      if (ADMISSION_WORDS.test(message)) intent = 'admission_info';
      else throw new Error('classification unavailable');       // the chat route turns this into "assistant is busy, try again"
    }
  }

  // The classifier said "general question", but the message is clearly about this university's admissions
  if (intent === 'general_education' && ADMISSION_WORDS.test(message)) intent = 'admission_info';

  // Role-specific intent refinement for teacher, HOD, and applicant
  const otherPeople = user.role === 'teacher' || user.role === 'hod' ? await inspectOtherPeople(message, user.id) : null;
  if (user.role === 'teacher') {
    if (intent === 'student_next_class' || /\bnext (?:class|lecture|classroom|room)\b/i.test(message)) {
      intent = 'teacher_next_class';
    } else if (
      intent === 'teacher_student_record' ||
      (otherPeople.student &&
        !/\b(?:weekly attendance|attendance sheet|missing attendance)\b/i.test(message) &&
        (/\b(?:attendance|marks?|grades?|score|scores|results?|percentage|absent|present|performance)\b/i.test(message) ||
          intent === 'student_attendance' ||
          intent === 'student_marks'))
    ) {
      intent = 'teacher_student_record';
    } else if (/\b(?:weekly attendance|attendance sheet|missing attendance)\b/i.test(message) && !/\b(?:tasks?|pending|all|grading|marks?)\b/i.test(message)) {
      intent = 'teacher_weekly_attendance';
    } else if (/\b(?:grading|grade|marks? entry|exam marks?)\b/i.test(message) && /\b(?:task|tasks|pending|assigned|my|to grade)\b/i.test(message) && !/\b(?:attendance|all)\b/i.test(message)) {
      intent = 'teacher_grading_tasks';
    } else if (
      /\b(?:tasks?|pending|to[- ]?do|what (?:else )?(?:should|do|need) i|action items?|responsibilit(?:y|ies))\b/i.test(message) ||
      (intent === 'teacher_grading_tasks' && !/\b(?:exam|exams|grading|grade|marks?)\b/i.test(message))
    ) {
      intent = 'teacher_pending_tasks';
    } else if (intent === 'student_timetable' || /\b(?:my|teaching)\s+(?:timetable|schedule|classes)\b/i.test(message) || /\btimetable\b/i.test(message)) {
      intent = 'teacher_timetable';
    } else if (intent === 'student_subjects' || /\bmy subjects\b/i.test(message)) {
      intent = 'teacher_subjects';
    }
  }
  if (user.role === 'hod') {
    if (otherPeople.restricted) {
      return refuse(user, intent, 'other_person', message, MSG.other);
    } else if (
      intent === 'hod_faculty_detail' ||
      otherPeople.exactTeacher ||
      (/\b(?:prof|dr|teacher|faculty)\b/i.test(message) && otherPeople.teacher && !otherPeople.exactStudent) ||
      (otherPeople.teacher && !otherPeople.student && !/\b(?:all faculty|faculty list|department overview)\b/i.test(message))
    ) {
      intent = 'hod_faculty_detail';
    } else if (intent === 'hod_student_record' || (otherPeople.student && !/\b(?:overview|analytic|pass rate)\b/i.test(message))) {
      intent = 'hod_student_record';
    } else if (/\b(?:pending|without rooms?|marks? not entered|missing marks?|missing (?:weekly )?attendance|weekly attendance|unassigned|without timetable|no timetable|unscheduled)\b/i.test(message)) intent = 'hod_pending_activities';
    else if (/\b(?:analytic|aggregat|pass rate|attendance rate|workload)\b/i.test(message)) intent = 'hod_department_analytics';
    else if (/\b(?:faculty|teachers?)\b/i.test(message) && /\b(?:subject|teach|workload|list|who)\b/i.test(message)) intent = 'hod_faculty_and_subjects';
    else if (/\b(?:courses?|subjects?|offered)\b/i.test(message) && !/\b(?:admissions?)\b/i.test(message)) intent = 'hod_courses_offered';
    else if (/\b(?:schedule|timetables?|exams?)\b/i.test(message)) intent = 'hod_schedule_and_exams';
    else if (/\b(?:department notice|department notices|department bulletin)\b/i.test(message)) intent = 'hod_department_notices';
    else if (/\b(?:overview|department overview|department summary|my department)\b/i.test(message)) intent = 'hod_department_overview';
  }
  const EXAM_SYLLABUS_WORDS = /\b(exams?|examinations?|tests?|mid[- ]?sem(?:ester)?|end[- ]?sem(?:ester)?|internals?|unit\s*tests?|assignments?|viva|quiz(?:zes)?|assessments?)\b/i;
  if (user.role === 'student' && /\bsyllabus\b/i.test(message)) {
    if (EXAM_SYLLABUS_WORDS.test(message) && ['university_info', 'student_next_exam', 'unclear', 'general_education'].includes(intent)) {
      intent = 'student_exam_syllabus';
    } else if (intent === 'student_exam_syllabus' && !EXAM_SYLLABUS_WORDS.test(message)) {
      intent = 'university_info';
    }
  }
  if (user.role === 'applicant' && /\b(?:my application|application status|applications? status|track my application|submitted application)\b/i.test(message)) {
    intent = 'applicant_application_status';
  }

  // Short vague follow-ups ("is that all?", "and tomorrow?") continue the previous topic.
  // The role check and the other-person check below still apply to the reused intent.
  if (intent === 'unclear' && continuing && message.length <= 80) {
    intent = user.role === 'teacher' && lastIntent === 'teacher_grading_tasks' && /\b(?:2|two|more|other|else|missing|attendance|tasks?)\b/i.test(message)
      ? 'teacher_pending_tasks'
      : lastIntent;
  }

  if (intent === 'unclear') return { answer: unclearFor(user.role), intent, sources: [] };
  if (intent === 'agent_task') return runAgentFor({ user, message, history });
  if (intent === 'university_info') return answerFromDocuments({ user, message, history });

  const tool = registry[intent];
  if (tool) {
    if (!tool.roles.includes(user.role)) return refuse(user, intent, 'role_not_allowed', message, denied(tool.roles));
    if (tool.personal) {
      const check = otherPeople || (await inspectOtherPeople(message, user.id));
      const blocked = tool.allowsDepartmentPeopleLookup
        ? check.restricted
        : tool.allowsStudentLookup
        ? check.staff
        : aboutOther || check.any;
      if (blocked) return refuse(user, intent, 'other_person', message, MSG.other);
    }
    const result = await tool.run({ user, now: nowInTz(config.tz) }, { day, place, from_place: fromPlace, message });
    const { _ui: ui, ...data } = result;          // _ui is for the app (e.g. "show on map"), never sent to the AI
    const out = await ai.answer({
      kind: tool.kind, message, history: clip(history, 6), data,
      user: { first_name: firstName(user), role: user.role },
    });
    return { answer: out.answer, intent, sources: [], ui: ui || null };
  }

  const out = await ai.chat(message, clip(history, 20), mode);
  return { answer: out.answer, intent: 'general_education', sources: out.sources || [] };
}

module.exports = { handleMessage, MSG, META };

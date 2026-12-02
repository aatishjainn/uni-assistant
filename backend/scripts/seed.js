// Inserts DUMMY data only (never real people). Dev password for every dummy user: Password@123
//   npm run seed               -> seeds an empty database (exits if already seeded)
//   npm run seed -- --reset    -> WIPES all data (except roles) and seeds again
const bcrypt = require('bcryptjs');
const config = require('../src/config');
const db = require('../src/db');
const time = require('../src/services/time');
const seedCampus = require('./campusSeed');

const PASSWORD = 'Password@123';
const reset = process.argv.includes('--reset');

function weekdaysBefore(dateStr, n) {
  const out = [];
  let cur = time.addDays(dateStr, -1);
  while (out.length < n) {
    const [y, m, d] = cur.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (dow !== 0 && dow !== 6) out.push(cur);
    cur = time.addDays(cur, -1);
  }
  return out;
}

const SUBJECTS = {
  'Foundational Track': {
    4: [['FND401', 'Cybersecurity & CIA Triad Foundations'], ['FND402', 'Networking, TCP/IP & Packet Defense'], ['FND403', 'Windows & Linux OS Internals']],
    2: [['FND201', 'Zero Trust & Access Controls'], ['FND202', 'Malware Threats & Exploit Fundamentals'], ['FND203', 'Incident Containment & Cyber Ethics']],
  },
  'Core Engineering Track': {
    2: [['ENG201', 'Ethical Hacking & Reconnaissance'], ['ENG202', 'Network Security & Firewall Defense'], ['ENG203', 'SOC Analyst & SIEM Operations'],
        ['ENG204', 'Web Application Security & DevSecOps'], ['ENG205', 'Incident Response & Threat Handling']],
  },
  'Advanced & Strategic Track': {
    4: [['ADV401', 'Cloud Security Architecture (AWS/Azure/GCP)'], ['ADV402', 'AI & Adversarial LLM Security'], ['ADV403', 'GRC, ISO 27001 & Risk Governance']],
  },
};
// subject code -> faculty key (ENG205 intentionally omitted so HOD sees an unassigned subject)
const TEACHES = { FND401: 't1', FND402: 't1', FND403: 't2', FND203: 't2', ENG201: 't2', FND201: 't3', FND202: 't3', ENG202: 't3',
                  ENG203: 't3', ENG204: 't3', ADV401: 't4', ADV402: 't4', ADV403: 't5' };
// Subjects intentionally left without timetable slots for HOD Pending / Clash testing
const UNSCHEDULED_SUBJECTS = new Set(['ENG204', 'ENG205']);
const LAB_SUBJECTS = { FND402: 'Cyber Lab 1', FND201: 'Cyber Lab 2', ENG201: 'Cyber Lab 1', ENG203: 'Cyber Lab 2', ADV403: 'Cyber Lab 2' };
// groups of students: [course, semester, room, first names...]
const GROUPS = [
  ['Foundational Track', 4, 'Range Pod 201 (Foundational)', ['Riya Patel', 'Aman Singh', 'Ananya Gupta', 'Rohan Mehta', 'Sneha Iyer', 'Karan Malhotra', 'Priya Nair', 'Vikas Yadav']],
  ['Foundational Track', 2, 'Range Pod 202 (Foundational)', ['Isha Kapoor', 'Arjun Reddy', 'Neha Joshi', 'Sahil Khan', 'Tanvi Desai', 'Rahul Das']],
  ['Core Engineering Track', 2, 'SOC Center 203 (Core Engineering)', ['Meghna Rao', 'Harsh Vora', 'Divya Menon', 'Yash Chauhan', 'Pooja Bansal']],
  ['Advanced & Strategic Track', 4, 'Strategic Lab 301 (Advanced)', ['Nikhil Saxena', 'Aditi Pandey', 'Manish Tiwari', 'Simran Kaur', 'Dev Mishra']],
];
const TIMES = [['09:00', '10:00'], ['10:00', '11:00'], ['11:00', '12:00'], ['12:00', '13:00'], ['14:00', '15:00'], ['15:00', '16:00']];

(async () => {
  const c = await db.connect();
  try {
    if (reset) {
      await c.query('TRUNCATE users, departments, buildings, notices, knowledge_documents, admission_applications CASCADE');
      console.log('Existing data wiped.');
    } else if ((await c.query("SELECT 1 FROM users WHERE email = 'admin@uni.test'")).rowCount) {
      console.log('Already seeded. Use "npm run seed -- --reset" to wipe and reseed.');
      return;
    }
    await c.query('BEGIN');
    const hash = await bcrypt.hash(PASSWORD, 10);
    const one = async (sql, args) => (await c.query(sql, args)).rows[0].id;
    const mkUser = (role, name, email) => one(
      `INSERT INTO users (role_id, full_name, email, password_hash)
       VALUES ((SELECT id FROM roles WHERE role_name=$1), $2, $3, $4) RETURNING id`, [role, name, email, hash]);

    const adminUser = await mkUser('admin', 'Dummy Admin', 'admin@uni.test');
    const hod1 = await mkUser('hod', 'Dr. Meera Sharma', 'hod@uni.test');
    const hod2 = await mkUser('hod', 'Dr. Anil Kapoor', 'hod2@uni.test');

    const deptCyber = await one("INSERT INTO departments (department_name, hod_user_id) VALUES ('Cyber Defense & Operations', $1) RETURNING id", [hod1]);
    const deptCloud = await one("INSERT INTO departments (department_name, hod_user_id) VALUES ('Cloud, AI & Governance', $1) RETURNING id", [hod2]);

    const courses = {};
    courses['Foundational Track'] = await one("INSERT INTO courses (department_id, course_name, duration_years) VALUES ($1,'Foundational Track',1) RETURNING id", [deptCyber]);
    courses['Core Engineering Track'] = await one("INSERT INTO courses (department_id, course_name, duration_years) VALUES ($1,'Core Engineering Track',1) RETURNING id", [deptCyber]);
    courses['Advanced & Strategic Track'] = await one("INSERT INTO courses (department_id, course_name, duration_years) VALUES ($1,'Advanced & Strategic Track',1) RETURNING id", [deptCloud]);
    const deptOf = {
      'Foundational Track': deptCyber,
      'Core Engineering Track': deptCyber,
      'Advanced & Strategic Track': deptCloud,
    };

    const subjectId = {};
    for (const [course, sems] of Object.entries(SUBJECTS)) {
      for (const [sem, list] of Object.entries(sems)) {
        for (const [code, name] of list) {
          subjectId[code] = await one(
            'INSERT INTO subjects (course_id, subject_code, subject_name, semester) VALUES ($1,$2,$3,$4) RETURNING id',
            [courses[course], code, name, Number(sem)]);
        }
      }
    }

    // Faculty
    const facultyDefs = [['t1', 'Prof. Rahul Verma', 'teacher@uni.test', deptCyber], ['t2', 'Prof. Neha Gupta', 'teacher2@uni.test', deptCyber],
      ['t3', 'Prof. Sanjay Rao', 'teacher3@uni.test', deptCyber], ['t4', 'Prof. Pooja Jain', 'teacher4@uni.test', deptCloud],
      ['t5', 'Prof. Vikram Mehta', 'teacher5@uni.test', deptCloud]];
    const faculty = {};
    let e = 1;
    for (const [key, name, email, dept] of facultyDefs) {
      const u = await mkUser('teacher', name, email);
      faculty[key] = await one('INSERT INTO faculty (user_id, employee_number, department_id) VALUES ($1,$2,$3) RETURNING id',
        [u, `EMP${String(e++).padStart(3, '0')}`, dept]);
    }

    // Campus
    const main = await one("INSERT INTO buildings (building_name, latitude, longitude) VALUES ('Main Block', 23.2599, 77.4126) RETURNING id");
    const acad = await one("INSERT INTO buildings (building_name, latitude, longitude) VALUES ('Academic Block', 23.2606, 77.4135) RETURNING id");
    const room = {};
    const mkRoom = async (b, name, floor, type) => {
      room[name] = await one('INSERT INTO classrooms (building_id, room_number, floor_number, room_type) VALUES ($1,$2,$3,$4) RETURNING id', [b, name, floor, type]);
    };
    for (const [name, floor, type] of [['Cyber Lab 1', 1, 'lab'], ['Cyber Lab 2', 1, 'lab'], ['Seminar Hall', 0, 'hall'], ['Library', 0, 'library'],
      ['Administrative Office', 0, 'office'], ['Examination Department', 1, 'office'], ['HOD Office - Cyber Defense & Operations', 2, 'office']]) await mkRoom(main, name, floor, type);
    for (const [name, floor] of [['Range Pod 201 (Foundational)', 2], ['Range Pod 202 (Foundational)', 2], ['SOC Center 203 (Core Engineering)', 2], ['Strategic Lab 301 (Advanced)', 3]]) await mkRoom(acad, name, floor, 'classroom');

    // Campus map (buildings' rooms, corridors, stairs, lifts, QR codes)
    await seedCampus(c, { main, acad, rooms: room });

    // Faculty -> subjects
    const year = '2026-27';
    for (const [code, key] of Object.entries(TEACHES)) {
      await c.query('INSERT INTO faculty_subjects (faculty_id, subject_id, academic_year) VALUES ($1,$2,$3)', [faculty[key], subjectId[code], year]);
    }

    // Students, enrollments, timetable
    const todayStr = time.nowInTz(config.tz).date;
    const currentWeekStart = time.getCurrentWeekStart(config.tz);
    const prior10 = weekdaysBefore(currentWeekStart, 10);
    const prior8 = prior10.slice(0, 8);
    const counters = {};
    let studentNo = 1;
    let slotK = 0;
    const att = { s: [], sub: [], d: [], st: [] };
    const subjectsAll = [];       // {code, ids:[studentRowIds]}
    const scheduledDaysBySubject = {};
    for (const [gIdx, [course, sem, groupRoom, names]] of GROUPS.entries()) {
      const subs = SUBJECTS[course][sem];
      // Two weekly sessions per scheduled subject, each in its own unique (day, time) slot => no clashes
      for (const [code] of subs) {
        if (UNSCHEDULED_SUBJECTS.has(code)) continue;
        scheduledDaysBySubject[code] = [];
        for (let session = 0; session < 2; session++) {
          const k = slotK++;
          const dow = (k % 5) + 1;
          const [st, en] = TIMES[Math.floor(k / 5) % TIMES.length];
          await c.query(
            'INSERT INTO timetables (subject_id, faculty_id, classroom_id, day_of_week, start_time, end_time) VALUES ($1,$2,$3,$4,$5,$6)',
            [subjectId[code], faculty[TEACHES[code]], room[LAB_SUBJECTS[code] || groupRoom], dow, st, en]);
          if (!scheduledDaysBySubject[code].includes(dow)) scheduledDaysBySubject[code].push(dow);
        }
      }

      const studentRows = [];
      for (const [sIdx, fullName] of names.entries()) {
        const u = await mkUser('student', fullName, `student${studentNo}@uni.test`);
        counters[course] = (counters[course] || 0) + 1;
        const prefix = course === 'Foundational Track' ? 'FND' : course === 'Core Engineering Track' ? 'ENG' : 'ADV';
        const sid = await one(
          `INSERT INTO students (user_id, student_number, department_id, course_id, semester)
           VALUES ($1,$2,$3,$4,$5) RETURNING id`,
          [u, `${prefix}2026${String(counters[course]).padStart(3, '0')}`, deptOf[course], courses[course], sem]);
        studentRows.push(sid);
        studentNo++;
        for (const [sub] of subs) {
          await c.query('INSERT INTO student_enrollments (student_id, subject_id, academic_year) VALUES ($1,$2,$3)', [sid, subjectId[sub], year]);
        }
        // Attendance:
        // - FND402 intentionally has NO rows in the current week (and no weekly_attendance_submissions)
        //   so HOD & Teacher see it as missing current-week attendance, while still keeping 10 prior days (90% / 50%).
        // - Other scheduled subjects place 2 rows on their scheduled weekdays in currentWeekStart + 8 prior weekdays
        //   so View Sheet shows real P/A badges right away.
        subs.forEach(([code], subjIdx) => {
          if (UNSCHEDULED_SUBJECTS.has(code)) return;
          const curWeekDays = code === 'FND402'
            ? []
            : (scheduledDaysBySubject[code] || [1, 2]).slice(0, 2).map((dow) => time.addDays(currentWeekStart, dow - 1));
          const days = code === 'FND402' ? prior10 : [...curWeekDays, ...prior8];
          days.forEach((d, i) => {
            let st = 'present';
            if (gIdx === 0 && sIdx === 0) st = i === 3 ? 'absent' : 'present';
            else if (gIdx === 0 && sIdx === 1) st = i % 2 === 0 ? 'present' : 'absent';
            else if ((sIdx * 3 + subjIdx * 5 + i * 7) % 6 === 0) st = 'absent';
            else if ((sIdx + i) % 13 === 0) st = 'leave';
            att.s.push(sid); att.sub.push(subjectId[code]); att.d.push(d); att.st.push(st);
          });
        });
      }
      subjectsAll.push({ course, sem, subs, studentRows });
    }
    await c.query(
      `INSERT INTO attendance (student_id, subject_id, class_date, status)
       SELECT * FROM unnest($1::uuid[], $2::uuid[], $3::date[], $4::text[])`, [att.s, att.sub, att.d, att.st]);

    // Mark current week attendance submitted for all assigned scheduled subjects except BCA402
    // Mark current week attendance submitted for all assigned scheduled subjects except FND402
    // so HOD Pending Actions & Teacher Portal highlight FND402 as missing weekly attendance.
    await c.query(
      `INSERT INTO weekly_attendance_submissions (subject_id, faculty_id, week_start, days_recorded, records_count)
       SELECT fs.subject_id,
              fs.faculty_id,
              $1::date,
              2,
              (SELECT COUNT(DISTINCT en.student_id)::int FROM student_enrollments en WHERE en.subject_id = fs.subject_id) * 2
         FROM faculty_subjects fs
         JOIN subjects s ON s.id = fs.subject_id
        WHERE s.subject_code NOT IN ('FND402', 'ENG204', 'ENG205')
       ON CONFLICT (subject_id, week_start) DO NOTHING`,
      [currentWeekStart]
    );

    // Exams: one finished (with marks) and one upcoming (no marks yet) per subject
    const marks = { s: [], ex: [], m: [] };
    const fixed = { FND401: [78, 55], FND402: [85, 60], FND403: [72, 48] };   // Riya vs Aman (kept for tests)
    let subjCount = 0;
    for (const g of subjectsAll) {
      for (const [code] of g.subs) {
        const examRoom = room[
          g.course === 'Foundational Track'
            ? (g.sem === 4 ? 'Range Pod 201 (Foundational)' : 'Range Pod 202 (Foundational)')
            : g.course === 'Core Engineering Track'
            ? 'SOC Center 203 (Core Engineering)'
            : 'Strategic Lab 301 (Advanced)'
        ];
        const done = await one(
          `INSERT INTO examinations (subject_id, exam_type, exam_date, start_time, end_time, classroom_id)
           VALUES ($1,'Internal Test 1', CURRENT_DATE - 30, '10:00','12:00',$2) RETURNING id`, [subjectId[code], examRoom]);
        await c.query(
          `INSERT INTO examinations (subject_id, exam_type, exam_date, start_time, end_time, classroom_id)
           VALUES ($1,'Mid-Semester Exam', CURRENT_DATE + $2::int, '10:00','13:00',$3)`,
          [subjectId[code], 10 + subjCount, examRoom]);
        g.studentRows.forEach((sid, idx) => {
          let m = 40 + ((idx * 7 + subjCount * 13) % 55);
          if (fixed[code] && idx < 2 && g.course === 'Foundational Track' && g.sem === 4) m = fixed[code][idx];
          marks.s.push(sid); marks.ex.push(done); marks.m.push(m);
        });
        subjCount++;
      }
    }
    await c.query(
      `INSERT INTO student_marks (student_id, examination_id, marks_obtained)
       SELECT * FROM unnest($1::uuid[], $2::uuid[], $3::numeric[])`, [marks.s, marks.ex, marks.m]);

    // Admissions mapped to the 3 SecCouncil pricing tiers from https://www.seccouncil.com/admissions/fees
    // Advanced & Strategic Track keeps application_deadline = NULL so optional deadline handling remains tested.
    const seccouncilPayments =
      'One-Time Upfront Payment (10% instant tuition discount; debit/credit cards, wire transfers, UPI); Zero-Interest Monthly Split (3 or 4 equal installments, 0% interest, no hidden fees); Corporate Sponsorship & Invoicing (enterprise invoicing, PO support, team progress reporting)';
    const seccouncilScholarships =
      'Financial Aid & Grants (up to 35%–40% tuition waiver): Women in Cybersecurity Grant (up to 35%), SecCouncil Merit Excellence Award (up to 40%), Veterans & First Responders Fellowship (30%), Global Digital Defense Fellowship. Scholarships overview: https://www.seccouncil.com/admissions/scholarships';
    await c.query(
      `INSERT INTO admissions (course_id, track_name, duration_format, eligibility, application_deadline, fee_amount,
                              installment_info, status, required_documents, application_url, contact_info,
                              scholarship_info, included_features, payment_options) VALUES
        ($1, 'Foundational Track', '12 Weeks (Online / Hybrid)',
             'High school / 10+2 or equivalent with basic computer literacy · Foundational Track (12 Weeks Online / Hybrid) designed for beginners entering cybersecurity.',
             CURRENT_DATE + 30, 1450, 'or $390 / month (4 installments)', 'approved',
             '10th and 12th marksheets, government-issued ID proof, educational background & statement of purpose, passport-size photographs',
             'https://www.seccouncil.com/admissions/how-to-apply', 'https://www.seccouncil.com/contact, +1 (123) 456 789 00',
             $4,
             'All lecture sessions & weekly live instructor labs; Virtual Cyber Range 100-hour sandbox quota; Official course completion digital credential; Lifetime access to student Discord community & CTF squad; Two examination attempts included',
             $5),
        ($2, 'Core Engineering Track', '14-16 Weeks (Lab Intensive)',
             'Undergraduate/STEM background with networking & Linux basics and SecCouncil Technical Aptitude Screener · Core Engineering Track (14-16 Weeks Lab Intensive — Most Popular Specialization) covering Ethical Hacking, Penetration Testing, SOC Analyst, and Network Defense.',
             CURRENT_DATE + 45, 2250, 'or $590 / month (4 installments)', 'approved',
             'Academic transcripts, government-issued ID proof, technical aptitude screener, statement of purpose, passport-size photographs',
             'https://www.seccouncil.com/admissions/how-to-apply', 'https://www.seccouncil.com/contact, +1 (123) 456 789 00',
             $4,
             'All live interactive instructor & red-team sessions; 250+ hours of Virtual Cyber Range dedicated targets; Enterprise SIEM and live CVE exploitation environments; 1-on-1 technical mentorship & resume portfolio review; Tamper-evident verifiable digital certification; Industry recruitment network & internship referrals',
             $5),
        ($3, 'Advanced & Strategic Track', '14-16 Weeks (Enterprise Level)',
             '1–2+ years IT/security or Cloud/STEM background + Faculty Advisor review · Advanced & Strategic Track (14-16 Weeks Enterprise Level) covering Cloud Architecture, AI Security, Reverse Engineering, and GRC executive certifications.',
             NULL, 2950, 'or $760 / month (4 installments)', 'approved',
             'Degree/experience credentials, government-issued ID proof, portfolio or technical background, statement of purpose, passport-size photographs',
             'https://www.seccouncil.com/admissions/how-to-apply', 'https://www.seccouncil.com/contact, +1 (123) 456 789 00',
             $4,
             'Advanced multi-cloud (AWS/Azure/GCP) sandboxes; Proprietary malware detonation & LLM attack labs; Executive advisory & CISO masterclasses; Capstone project defense with industry jury; Executive badge & verified blockchain-grade certificate; Dedicated corporate career liaison support',
             $5)`,
      [courses['Foundational Track'], courses['Core Engineering Track'], courses['Advanced & Strategic Track'], seccouncilScholarships, seccouncilPayments]);

    await c.query(
      `INSERT INTO notices (title, content, category, published_at, is_published) VALUES
        ('Mid-Semester Exam Schedule Released', 'The mid-semester examination schedule is now available. (dummy notice)', 'examination', now(), true),
        ('Library Timings Extended', 'The library will remain open until 8 PM during exams. (dummy notice)', 'library', now(), true),
        ('Holiday Notice', 'The university will be closed for the festival holiday. (dummy notice)', 'general', now(), true)`);

    // Department-specific notices
    await c.query(
      `INSERT INTO notices (title, content, category, published_at, is_published, created_by, department_id) VALUES
        ('Cyber Defense CTF Hackathon 2026', 'Registrations are open for the annual SecCouncil Live Cyber Range CTF Hackathon. Open to Foundational Track and Core Engineering Track students.', 'event', now(), true, $1, $2),
        ('Enterprise CISO & Cloud Governance Summit', 'The annual leadership and GRC symposium for Advanced & Strategic Track students will take place next month.', 'conclave', now(), true, $3, $4)`,
      [hod1, deptCyber, hod2, deptCloud]);

    // Pending exams without rooms + completed exams missing marks (to test all HOD & Teacher pending workflows)
    await c.query(
      `INSERT INTO examinations (subject_id, exam_type, exam_date, start_time, end_time, classroom_id) VALUES
        ($1, 'Special Practical Assessment', $3::date, '14:00', '16:00', NULL),
        ($2, 'Executive Viva Voce', $4::date, '11:00', '13:00', NULL)`,
      [subjectId['FND401'], subjectId['ADV401'], time.addDays(todayStr, 20), time.addDays(todayStr, 25)]);

    await c.query(
      `INSERT INTO examinations (
         subject_id, exam_type, exam_date, start_time, end_time, classroom_id,
         grading_faculty_id, grading_assigned_by, grading_assigned_at
       ) VALUES
        ($1, 'Internal Assessment 2', $4::date, '10:00', '12:00', $5, $6, $7, now() - interval '2 days'),
        ($2, 'Lab Practical Evaluation', $8::date, '14:00', '16:00', $5, NULL, NULL, NULL),
        ($3, 'Case Study Viva', $9::date, '10:00', '12:00', $10, NULL, NULL, NULL)`,
      [
        subjectId['FND401'],
        subjectId['FND403'],
        subjectId['ADV401'],
        time.addDays(todayStr, -5),
        room['Range Pod 201 (Foundational)'],
        faculty.t1,
        hod1,
        time.addDays(todayStr, -3),
        time.addDays(todayStr, -4),
        room['Strategic Lab 301 (Advanced)'],
      ]
    );

    // Demo applicant + sample online admission applications (pending review + unseen approved decision)
    const applicantUser = await mkUser('applicant', 'Maya Chen', 'applicant@uni.test');
    await c.query(
      `INSERT INTO admission_applications (
         application_number, applicant_user_id, course_id, full_name, email, phone,
         date_of_birth, gender, address, previous_qualification, previous_institution,
         percentage_or_gpa, passing_year, statement_of_purpose, guardian_name, guardian_phone,
         status, admin_remarks, reviewed_by, reviewed_at, applicant_seen_at
       ) VALUES
        ($1,$2,$3,'Maya Chen','applicant@uni.test','+91-9876543210','2007-05-14','Female',
         '42 Lakeview Avenue, Bhopal','10+2 (Science with Mathematics)','Springfield Senior Secondary School',
         88.5,2026,'Passionate about cyber defense and digital forensics; eager to join the Foundational Track.',
         'David Chen','+91-9876501234','pending',NULL,NULL,NULL,NULL),
        ($4,$2,$5,'Maya Chen','applicant@uni.test','+91-9876543210','2007-05-14','Female',
         '42 Lakeview Avenue, Bhopal','B.Sc. Computer Science','Springfield College',
         86.2,2026,'Applying for specialization in ethical hacking, SOC operations, and network defense.',
         'David Chen','+91-9876501234','approved','Documents verified. Seat provisionally allotted.',$6,now() - interval '2 hours',NULL)`,
      ['APP-2026-100001', applicantUser, courses['Foundational Track'], 'APP-2026-100002', courses['Core Engineering Track'], adminUser]
    );

    await c.query('COMMIT');
    console.log(`Seeded dummy data: ${studentNo - 1} students, ${facultyDefs.length} teachers, 2 HODs, 1 applicant, 1 admin.`);
    console.log(`Logins (password for all: ${PASSWORD}):`);
    console.log('  admin@uni.test, hod@uni.test, hod2@uni.test, applicant@uni.test, teacher@uni.test ... teacher5@uni.test, student1@uni.test ... student24@uni.test');
  } catch (err) {
    await c.query('ROLLBACK');
    console.error('Seed failed:', err.message);
    process.exitCode = 1;
  } finally {
    c.release();
    await db.end();
  }
})();

-- 013_seccouncil_departments_and_catalog.sql
-- Migrates departments, courses, subjects, student numbers, classrooms, navigation nodes,
-- notices, FAQs, and admissions metadata from legacy CS/Management/BCA/BBA/MCA names
-- to Security Council (SecCouncil) departments, tracks, and cybersecurity curriculum.

-- 1. Departments
UPDATE departments
   SET department_name = 'Cyber Defense & Operations'
 WHERE department_name = 'Computer Science';

UPDATE departments
   SET department_name = 'Cloud, AI & Governance'
 WHERE department_name = 'Management';

-- 2. Courses (rename BCA -> Foundational Track, MCA -> Core Engineering Track, BBA -> Advanced & Strategic Track)
UPDATE courses
   SET course_name = 'Foundational Track',
       duration_years = 1
 WHERE course_name = 'BCA';

UPDATE courses
   SET course_name = 'Core Engineering Track',
       duration_years = 1
 WHERE course_name = 'MCA';

UPDATE courses
   SET course_name = 'Advanced & Strategic Track',
       duration_years = 1
 WHERE course_name = 'BBA';

-- 3. Subjects (codes + names aligned to SecCouncil curriculum)
UPDATE subjects SET subject_code = 'FND401', subject_name = 'Cybersecurity & CIA Triad Foundations' WHERE subject_code = 'BCA401';
UPDATE subjects SET subject_code = 'FND402', subject_name = 'Networking, TCP/IP & Packet Defense' WHERE subject_code = 'BCA402';
UPDATE subjects SET subject_code = 'FND403', subject_name = 'Windows & Linux OS Internals' WHERE subject_code = 'BCA403';
UPDATE subjects SET subject_code = 'FND201', subject_name = 'Zero Trust & Access Controls' WHERE subject_code = 'BCA201';
UPDATE subjects SET subject_code = 'FND202', subject_name = 'Malware Threats & Exploit Fundamentals' WHERE subject_code = 'BCA202';
UPDATE subjects SET subject_code = 'FND203', subject_name = 'Incident Containment & Cyber Ethics' WHERE subject_code = 'BCA203';

UPDATE subjects SET subject_code = 'ENG201', subject_name = 'Ethical Hacking & Reconnaissance' WHERE subject_code = 'MCA201';
UPDATE subjects SET subject_code = 'ENG202', subject_name = 'Network Security & Firewall Defense' WHERE subject_code = 'MCA202';
UPDATE subjects SET subject_code = 'ENG203', subject_name = 'SOC Analyst & SIEM Operations' WHERE subject_code = 'MCA203';
UPDATE subjects SET subject_code = 'ENG204', subject_name = 'Web Application Security & DevSecOps' WHERE subject_code = 'MCA204';
UPDATE subjects SET subject_code = 'ENG205', subject_name = 'Incident Response & Threat Handling' WHERE subject_code = 'MCA205';

UPDATE subjects SET subject_code = 'ADV401', subject_name = 'Cloud Security Architecture (AWS/Azure/GCP)' WHERE subject_code = 'BBA401';
UPDATE subjects SET subject_code = 'ADV402', subject_name = 'AI & Adversarial LLM Security' WHERE subject_code = 'BBA402';
UPDATE subjects SET subject_code = 'ADV403', subject_name = 'GRC, ISO 27001 & Risk Governance' WHERE subject_code = 'BBA403';

-- 4. Student IDs
UPDATE students
   SET student_number = regexp_replace(student_number, '^BCA\d{4}', 'FND2026')
 WHERE student_number ~ '^BCA\d{4}';

UPDATE students
   SET student_number = regexp_replace(student_number, '^MCA\d{4}', 'ENG2026')
 WHERE student_number ~ '^MCA\d{4}';

UPDATE students
   SET student_number = regexp_replace(student_number, '^BBA\d{4}', 'ADV2026')
 WHERE student_number ~ '^BBA\d{4}';

-- 5. Classrooms & Navigation Nodes / Buildings
UPDATE buildings
   SET description = 'Lecture halls, Cyber Range pods, SOC & Red Team labs, study hubs, and cafeteria'
 WHERE building_name = 'Academic Block';

UPDATE classrooms SET room_number = 'Cyber Lab 1' WHERE room_number = 'Computer Lab 1';
UPDATE classrooms SET room_number = 'Cyber Lab 2' WHERE room_number = 'Computer Lab 2';
UPDATE classrooms SET room_number = 'Digital Forensics Lab' WHERE room_number = 'Data Science Lab';
UPDATE classrooms SET room_number = 'AI Security & Malware Lab' WHERE room_number = 'AI & Robotics Lab';
UPDATE classrooms SET room_number = 'HOD Office - Cyber Defense & Operations' WHERE room_number = 'HOD Office - Computer Science';
UPDATE classrooms SET room_number = 'Department Head - Cloud, AI & Governance' WHERE room_number = 'Department Head - Management';
UPDATE classrooms SET room_number = 'Range Pod 201 (Foundational)' WHERE room_number = 'Room 201 (BCA)';
UPDATE classrooms SET room_number = 'Range Pod 202 (Foundational)' WHERE room_number = 'Room 202 (BCA)';
UPDATE classrooms SET room_number = 'SOC Center 203 (Core Engineering)' WHERE room_number = 'Room 203 (MCA)';
UPDATE classrooms SET room_number = 'Foundational Study Hub' WHERE room_number = 'BCA Study Hub';
UPDATE classrooms SET room_number = 'Core Engineering Cyber Range' WHERE room_number = 'MCA Innovation Lab';
UPDATE classrooms SET room_number = 'Strategic Lab 301 (Advanced)' WHERE room_number = 'Room 301 (BBA)';
UPDATE classrooms SET room_number = 'Cloud Defense Room 302 (Advanced)' WHERE room_number = 'Room 302 (BBA)';
UPDATE classrooms SET room_number = 'GRC & Compliance Room 303' WHERE room_number = 'Case Study Room 303';
UPDATE classrooms SET room_number = 'Threat Intelligence Lab' WHERE room_number = 'Business Analytics Lab';
UPDATE classrooms SET room_number = 'Executive CISO Seminar Room' WHERE room_number = 'Commerce Seminar Room';
UPDATE classrooms SET room_number = 'Security Governance Reading Room' WHERE room_number = 'Management Reading Room';

UPDATE navigation_nodes SET node_name = 'Cyber Lab 1', qr_code = 'QR-MB1-CYBER-LAB-1', keywords = 'lab1 cyber range security practical' WHERE node_name = 'Computer Lab 1';
UPDATE navigation_nodes SET node_name = 'Cyber Lab 2', qr_code = 'QR-MB1-CYBER-LAB-2', keywords = 'lab2 cyber range practical' WHERE node_name = 'Computer Lab 2';
UPDATE navigation_nodes SET node_name = 'Digital Forensics Lab', qr_code = 'QR-MB1-DIGITAL-FORENSICS-LAB', keywords = 'forensics disk memory investigation workstation' WHERE node_name = 'Data Science Lab';
UPDATE navigation_nodes SET node_name = 'AI Security & Malware Lab', qr_code = 'QR-MB1-AI-SECURITY-MALWARE-LAB', keywords = 'ai adversarial llm malware sandbox' WHERE node_name = 'AI & Robotics Lab';
UPDATE navigation_nodes SET node_name = 'HOD Office - Cyber Defense & Operations', qr_code = 'QR-MB2-HOD-OFFICE-CYBER-DEFENSE-OPERATIONS', keywords = 'hod head of department cyber defense operations' WHERE node_name = 'HOD Office - Computer Science';
UPDATE navigation_nodes SET node_name = 'Department Head - Cloud, AI & Governance', qr_code = 'QR-MB2-DEPARTMENT-HEAD-CLOUD-AI-GOVERNANCE', keywords = 'cloud ai governance grc head office' WHERE node_name = 'Department Head - Management';
UPDATE navigation_nodes SET node_name = 'Range Pod 201 (Foundational)', qr_code = 'QR-AB2-RANGE-POD-201-FOUNDATIONAL', keywords = 'foundational track classroom pod 201' WHERE node_name = 'Room 201 (BCA)';
UPDATE navigation_nodes SET node_name = 'Range Pod 202 (Foundational)', qr_code = 'QR-AB2-RANGE-POD-202-FOUNDATIONAL', keywords = 'foundational track classroom pod 202' WHERE node_name = 'Room 202 (BCA)';
UPDATE navigation_nodes SET node_name = 'SOC Center 203 (Core Engineering)', qr_code = 'QR-AB2-SOC-CENTER-203-CORE-ENGINEERING', keywords = 'core engineering track soc classroom 203' WHERE node_name = 'Room 203 (MCA)';
UPDATE navigation_nodes SET node_name = 'Foundational Study Hub', qr_code = 'QR-AB2-FOUNDATIONAL-STUDY-HUB', keywords = 'foundational study group discussion' WHERE node_name = 'BCA Study Hub';
UPDATE navigation_nodes SET node_name = 'Core Engineering Cyber Range', qr_code = 'QR-AB2-CORE-ENGINEERING-CYBER-RANGE', keywords = 'core engineering cyber range innovation workspace' WHERE node_name = 'MCA Innovation Lab';
UPDATE navigation_nodes SET node_name = 'Strategic Lab 301 (Advanced)', qr_code = 'QR-AB3-STRATEGIC-LAB-301-ADVANCED', keywords = 'advanced strategic track lab 301' WHERE node_name = 'Room 301 (BBA)';
UPDATE navigation_nodes SET node_name = 'Cloud Defense Room 302 (Advanced)', qr_code = 'QR-AB3-CLOUD-DEFENSE-ROOM-302-ADVANCED', keywords = 'advanced strategic cloud defense room 302' WHERE node_name = 'Room 302 (BBA)';
UPDATE navigation_nodes SET node_name = 'GRC & Compliance Room 303', qr_code = 'QR-AB3-GRC-COMPLIANCE-ROOM-303', keywords = 'grc compliance governance room 303' WHERE node_name = 'Case Study Room 303';
UPDATE navigation_nodes SET node_name = 'Threat Intelligence Lab', qr_code = 'QR-AB3-THREAT-INTELLIGENCE-LAB', keywords = 'threat intelligence siem analytics' WHERE node_name = 'Business Analytics Lab';
UPDATE navigation_nodes SET node_name = 'Executive CISO Seminar Room', qr_code = 'QR-AB3-EXECUTIVE-CISO-SEMINAR-ROOM', keywords = 'ciso executive governance seminar' WHERE node_name = 'Commerce Seminar Room';
UPDATE navigation_nodes SET node_name = 'Security Governance Reading Room', qr_code = 'QR-AB3-SECURITY-GOVERNANCE-READING-ROOM', keywords = 'governance compliance security reading' WHERE node_name = 'Management Reading Room';

-- 6. Admissions alignment (Foundational Track $1450, Core Engineering Track $2250, Advanced & Strategic Track $2950)
UPDATE admissions
   SET track_name = 'Foundational Track',
       duration_format = '12 Weeks (Online / Hybrid)',
       fee_amount = 1450,
       installment_info = 'or $390 / month (4 installments)',
       application_deadline = COALESCE(application_deadline, CURRENT_DATE + 30),
       eligibility = 'High school / 10+2 or equivalent with basic computer literacy · Foundational Track (12 Weeks Online / Hybrid) designed for beginners entering cybersecurity.',
       required_documents = '10th and 12th marksheets, government-issued ID proof, educational background & statement of purpose, passport-size photographs',
       included_features = 'All lecture sessions & weekly live instructor labs; Virtual Cyber Range 100-hour sandbox quota; Official course completion digital credential; Lifetime access to student Discord community & CTF squad; Two examination attempts included',
       updated_at = now()
 WHERE course_id IN (SELECT id FROM courses WHERE course_name = 'Foundational Track');

UPDATE admissions
   SET track_name = 'Core Engineering Track',
       duration_format = '14-16 Weeks (Lab Intensive)',
       fee_amount = 2250,
       installment_info = 'or $590 / month (4 installments)',
       application_deadline = CURRENT_DATE + 45,
       eligibility = 'Undergraduate/STEM background with networking & Linux basics and SecCouncil Technical Aptitude Screener · Core Engineering Track (14-16 Weeks Lab Intensive — Most Popular Specialization) covering Ethical Hacking, Penetration Testing, SOC Analyst, and Network Defense.',
       required_documents = 'Academic transcripts, government-issued ID proof, technical aptitude screener, statement of purpose, passport-size photographs',
       included_features = 'All live interactive instructor & red-team sessions; 250+ hours of Virtual Cyber Range dedicated targets; Enterprise SIEM and live CVE exploitation environments; 1-on-1 technical mentorship & resume portfolio review; Tamper-evident verifiable digital certification; Industry recruitment network & internship referrals',
       updated_at = now()
 WHERE course_id IN (SELECT id FROM courses WHERE course_name = 'Core Engineering Track');

UPDATE admissions
   SET track_name = 'Advanced & Strategic Track',
       duration_format = '14-16 Weeks (Enterprise Level)',
       fee_amount = 2950,
       installment_info = 'or $760 / month (4 installments)',
       application_deadline = NULL,
       eligibility = '1–2+ years IT/security or Cloud/STEM background + Faculty Advisor review · Advanced & Strategic Track (14-16 Weeks Enterprise Level) covering Cloud Architecture, AI Security, Reverse Engineering, and GRC executive certifications.',
       required_documents = 'Degree/experience credentials, government-issued ID proof, portfolio or technical background, statement of purpose, passport-size photographs',
       included_features = 'Advanced multi-cloud (AWS/Azure/GCP) sandboxes; Proprietary malware detonation & LLM attack labs; Executive advisory & CISO masterclasses; Capstone project defense with industry jury; Executive badge & verified blockchain-grade certificate; Dedicated corporate career liaison support',
       updated_at = now()
 WHERE course_id IN (SELECT id FROM courses WHERE course_name = 'Advanced & Strategic Track');

-- 7. Notices, Sample Applications & FAQs
UPDATE notices
   SET title = 'Cyber Defense CTF Hackathon 2026',
       content = 'Registrations are open for the annual SecCouncil Live Cyber Range CTF Hackathon. Open to Foundational Track and Core Engineering Track students.'
 WHERE title = 'CS Department Hackathon 2026';

UPDATE notices
   SET title = 'Enterprise CISO & Cloud Governance Summit',
       content = 'The annual leadership and GRC symposium for Advanced & Strategic Track students will take place next month.'
 WHERE title = 'Management Industry Conclave';

UPDATE admission_applications
   SET statement_of_purpose = 'Passionate about cyber defense and digital forensics; eager to join the Foundational Track.'
 WHERE application_number = 'APP-2026-100001';

UPDATE faqs
   SET answer = 'Navigate to the Campus Map & Wayfinding page or ask the Assistant "Where is Range Pod 201?" or "How do I reach Cyber Lab 1 from the main gate?". Step-free wheelchair routes are also available.'
 WHERE question = 'How do I get walking directions or find a classroom?';

-- 012_seccouncil_admissions_fees.sql
-- Adds SecCouncil track, installment, feature, and payment option metadata to admissions
-- and updates BCA, BBA, MCA admissions with the SecCouncil /admissions/fees pricing tiers.

ALTER TABLE admissions
  ADD COLUMN IF NOT EXISTS track_name TEXT,
  ADD COLUMN IF NOT EXISTS duration_format TEXT,
  ADD COLUMN IF NOT EXISTS installment_info TEXT,
  ADD COLUMN IF NOT EXISTS included_features TEXT,
  ADD COLUMN IF NOT EXISTS payment_options TEXT;

UPDATE admissions
   SET track_name = 'Foundational Track',
       duration_format = '12 Weeks (Online / Hybrid)',
       fee_amount = 1450,
       installment_info = 'or $390 / month (4 installments)',
       eligibility = '10+2 in any stream with at least 45% marks · Foundational Track (12 Weeks Online / Hybrid) designed for beginners and entry-level IT practitioners entering information security.',
       required_documents = '10th and 12th marksheets, government-issued ID proof, educational background & statement of purpose, passport-size photographs',
       application_url = 'https://www.seccouncil.com/admissions/how-to-apply',
       contact_info = 'https://www.seccouncil.com/contact, +1 (123) 456 789 00',
       scholarship_info = 'Financial Aid & Grants (up to 35%–40% tuition waiver): Women in Cybersecurity Grant (up to 35%), SecCouncil Merit Excellence Award (up to 40%), Veterans & First Responders Fellowship (30%), Global Digital Defense Fellowship. Scholarships overview: https://www.seccouncil.com/admissions/scholarships',
       included_features = 'All lecture sessions & weekly live instructor labs; Virtual Cyber Range 100-hour sandbox quota; Official course completion digital credential; Lifetime access to student Discord community & CTF squad; Two examination attempts included',
       payment_options = 'One-Time Upfront Payment (10% instant tuition discount; debit/credit cards, wire transfers, UPI); Zero-Interest Monthly Split (3 or 4 equal installments, 0% interest, no hidden fees); Corporate Sponsorship & Invoicing (enterprise invoicing, PO support, team progress reporting)',
       updated_at = now()
 WHERE course_id IN (SELECT id FROM courses WHERE course_name = 'BCA');

UPDATE admissions
   SET track_name = 'Core Engineering Track',
       duration_format = '14-16 Weeks (Lab Intensive)',
       fee_amount = 2250,
       installment_info = 'or $590 / month (4 installments)',
       eligibility = '10+2 in any stream with at least 50% marks · Core Engineering Track (14-16 Weeks Lab Intensive — Most Popular Specialization) covering Ethical Hacking, Penetration Testing, SOC Analyst, and Network Defense.',
       required_documents = '10th and 12th marksheets, government-issued ID proof, educational background & statement of purpose, passport-size photographs',
       application_url = 'https://www.seccouncil.com/admissions/how-to-apply',
       contact_info = 'https://www.seccouncil.com/contact, +1 (123) 456 789 00',
       scholarship_info = 'Financial Aid & Grants (up to 35%–40% tuition waiver): Women in Cybersecurity Grant (up to 35%), SecCouncil Merit Excellence Award (up to 40%), Veterans & First Responders Fellowship (30%), Global Digital Defense Fellowship. Scholarships overview: https://www.seccouncil.com/admissions/scholarships',
       included_features = 'All live interactive instructor & red-team sessions; 250+ hours of Virtual Cyber Range dedicated targets; Enterprise SIEM and live CVE exploitation environments; 1-on-1 technical mentorship & resume portfolio review; Tamper-evident verifiable digital certification; Industry recruitment network & internship referrals',
       payment_options = 'One-Time Upfront Payment (10% instant tuition discount; debit/credit cards, wire transfers, UPI); Zero-Interest Monthly Split (3 or 4 equal installments, 0% interest, no hidden fees); Corporate Sponsorship & Invoicing (enterprise invoicing, PO support, team progress reporting)',
       updated_at = now()
 WHERE course_id IN (SELECT id FROM courses WHERE course_name = 'BBA');

UPDATE admissions
   SET track_name = 'Advanced & Strategic Track',
       duration_format = '14-16 Weeks (Enterprise Level)',
       fee_amount = 2950,
       installment_info = 'or $760 / month (4 installments)',
       eligibility = 'Bachelor degree with Mathematics at 10+2 or graduation level · Advanced & Strategic Track (14-16 Weeks Enterprise Level) covering Cloud Architecture, AI Security, Reverse Engineering, and GRC executive certifications.',
       required_documents = 'Graduation marksheets, government-issued ID proof, educational background & statement of purpose, passport-size photographs',
       application_url = 'https://www.seccouncil.com/admissions/how-to-apply',
       contact_info = 'https://www.seccouncil.com/contact, +1 (123) 456 789 00',
       scholarship_info = 'Financial Aid & Grants (up to 35%–40% tuition waiver): Women in Cybersecurity Grant (up to 35%), SecCouncil Merit Excellence Award (up to 40%), Veterans & First Responders Fellowship (30%), Global Digital Defense Fellowship. Scholarships overview: https://www.seccouncil.com/admissions/scholarships',
       included_features = 'Advanced multi-cloud (AWS/Azure/GCP) sandboxes; Proprietary malware detonation & LLM attack labs; Executive advisory & CISO masterclasses; Capstone project defense with industry jury; Executive badge & verified blockchain-grade certificate; Dedicated corporate career liaison support',
       payment_options = 'One-Time Upfront Payment (10% instant tuition discount; debit/credit cards, wire transfers, UPI); Zero-Interest Monthly Split (3 or 4 equal installments, 0% interest, no hidden fees); Corporate Sponsorship & Invoicing (enterprise invoicing, PO support, team progress reporting)',
       updated_at = now()
 WHERE course_id IN (SELECT id FROM courses WHERE course_name = 'MCA');

// DUMMY campus map: buildings, rooms, corridors, stairs, lifts and the walking graph between them.
// Plan coordinates (x, y) are in metres on each floor's own plan.
const slug = (s) => s.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
const FLOOR_NAMES = ['ground floor', '1st floor', '2nd floor', '3rd floor'];
const floorName = (f) => FLOOR_NAMES[f] || `${f}th floor`;
const euclid = (a, b) => Math.max(1, Math.round(Math.hypot(a.x - b.x, a.y - b.y) * 10) / 10);

function metres(a, b) {                                   // great-circle distance between two buildings
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return Math.max(30, Math.round(2 * R * Math.asin(Math.sqrt(h))));
}

const KEYWORDS = {
  'Library': 'books reading room study',
  'Reading Room': 'quiet study tables books',
  'Seminar Hall': 'auditorium hall events seminar',
  'Administrative Office': 'admin office administration fees',
  'Admissions Office': 'admission apply enrollment helpdesk',
  'Student Helpdesk': 'helpdesk support id card general inquiry',
  'Reprographics & Print': 'print photocopy stationery xerox',
  'Computer Lab 1': 'lab1 cs computers practical',
  'Cyber Lab 1': 'lab1 cyber range security practical',
  'Cyber Lab 2': 'lab2 cyber range practical',
  'Digital Forensics Lab': 'forensics disk memory investigation workstation',
  'AI Security & Malware Lab': 'ai adversarial llm malware sandbox',
  'Examination Department': 'exam exams examination controller results hall ticket',
  'IT Support Desk': 'wifi laptop tech support',
  'Server Room': 'it servers network',
  'HOD Office - Cyber Defense & Operations': 'hod head of department cyber defense operations',
  'Department Head - Cloud, AI & Governance': 'cloud ai governance grc head office',
  'Conference Room': 'meeting boardroom conference',
  'Placement & Career Cell': 'placements jobs internships career',
  'IQAC Quality Cell': 'accreditation quality audit academic cell',
  'Staff Room': 'faculty teachers staff',
  'Faculty Lounge': 'teachers faculty break room',
  'Cafeteria': 'canteen food cafe snacks',
  'Student Common Room': 'lounge recreation indoor games hangout',
  'Bookstore & Stationery': 'books notebooks pen store',
  'Medical & First Aid Room': 'clinic health doctor nurse first aid',
  'Sports & Recreation Room': 'sports gym athletics equipment',
  'Student Counseling Cell': 'counselor wellbeing mentorship',
  'Lecture Hall 101': 'lecture classroom hall 101',
  'Lecture Hall 102': 'lecture classroom hall 102',
  'Language & Communication Lab': 'english communication audio studio',
  'Digital Studio 104': 'media recording presentation studio',
  'Tutorial Room 105': 'tutorial class 105',
  'Tutorial Room 106': 'tutorial class 106',
  'Reading Lounge 1F': 'study lounge reading',
  'Range Pod 201 (Foundational)': 'foundational track classroom pod 201',
  'Range Pod 202 (Foundational)': 'foundational track classroom pod 202',
  'SOC Center 203 (Core Engineering)': 'core engineering track soc classroom 203',
  'Seminar Room 204': 'seminar presentation room 204',
  'Project Work Studio': 'project capstone coding room',
  'Foundational Study Hub': 'foundational study group discussion',
  'Core Engineering Cyber Range': 'core engineering cyber range innovation workspace',
  'Strategic Lab 301 (Advanced)': 'advanced strategic track lab 301',
  'Cloud Defense Room 302 (Advanced)': 'advanced strategic cloud defense room 302',
  'GRC & Compliance Room 303': 'grc compliance governance room 303',
  'Threat Intelligence Lab': 'threat intelligence siem analytics',
  'Executive CISO Seminar Room': 'ciso executive governance seminar',
  'Entrepreneurship Cell': 'startup incubation ecell',
  'Security Governance Reading Room': 'governance compliance security reading',
};

module.exports = async function seedCampus(c, { main, acad, rooms }) {
  const one = async (sql, args) => (await c.query(sql, args)).rows[0].id;
  await c.query('UPDATE buildings SET description = $2 WHERE id = $1', [main, 'Administration, library, labs, examination department, and faculty offices']);
  await c.query('UPDATE buildings SET description = $2 WHERE id = $1', [acad, 'Lecture halls, Cyber Range pods, SOC & Red Team labs, study hubs, and cafeteria']);
  const gate = await one("INSERT INTO buildings (building_name, latitude, longitude, description) VALUES ('Main Gate', 23.2594, 77.4120, 'Main entrance of the campus') RETURNING id");
  const B = {
    MB: { id: main, name: 'Main Block', lat: 23.2599, lon: 77.4126 },
    AB: { id: acad, name: 'Academic Block', lat: 23.2606, lon: 77.4135 },
    GATE: { id: gate, name: 'Main Gate', lat: 23.2594, lon: 77.4120 },
  };

  const nodes = {};
  const addNode = async ({ key, b, floor, name, type, x, y, classroomId = null, qr = null, keywords = null, pub = true }) => {
    const id = await one(
      `INSERT INTO navigation_nodes (building_id, node_name, node_type, floor_number, x_coordinate, y_coordinate, classroom_id, qr_code, keywords, is_public)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [b.id, name, type, floor, x, y, classroomId, qr, keywords, pub]);
    nodes[key] = { id, x, y, floor };
    return nodes[key];
  };
  const addEdge = (a, b, dist, accessible = true) => c.query(
    'INSERT INTO navigation_edges (source_node_id, destination_node_id, distance_meters, is_accessible) VALUES ($1,$2,$3,$4)',
    [nodes[a].id, nodes[b].id, dist ?? euclid(nodes[a], nodes[b]), accessible]);
  const ensureRoom = async (b, name, floor, type) => rooms[name] || (rooms[name] = await one(
    'INSERT INTO classrooms (building_id, room_number, floor_number, room_type) VALUES ($1,$2,$3,$4) RETURNING id', [b.id, name, floor, type]));

  // one floor: a central corridor (y=15) with 4 bay junctions, stairs at west end, lift at east end, north (y=4.5) & south (y=25.5) rooms
  async function floor(bKey, f, cfg) {
    const b = B[bKey], P = `${bKey}${f}`;
    for (const [i, x] of cfg.j.entries()) {
      await addNode({ key: `${P}_J${i}`, b, floor: f, name: `${b.name} ${floorName(f)} corridor`, type: 'junction', x, y: 15 });
      if (i > 0) await addEdge(`${P}_J${i - 1}`, `${P}_J${i}`);
    }
    const last = cfg.j.length - 1;
    await addNode({ key: `${P}_ST`, b, floor: f, name: `${b.name} stairs (${floorName(f)})`, type: 'stairs', x: cfg.stairs, y: 15, qr: `QR-${P}-STAIRS` });
    await addEdge(`${P}_ST`, `${P}_J0`);
    await addNode({ key: `${P}_LIFT`, b, floor: f, name: `${b.name} lift (${floorName(f)})`, type: 'lift', x: cfg.lift, y: 15, qr: `QR-${P}-LIFT` });
    await addEdge(`${P}_LIFT`, `${P}_J${last}`);
    for (const [name, x, y, ji, opt = {}] of cfg.rooms || []) {
      const classroomId = await ensureRoom(b, name, f, opt.roomType || 'classroom');
      await addNode({ key: `${P}_${slug(name)}`, b, floor: f, name, type: 'room', x, y, classroomId, qr: `QR-${P}-${slug(name)}`,
        keywords: KEYWORDS[name] || null, pub: opt.pub !== false });
      await addEdge(`${P}_${slug(name)}`, `${P}_J${ji}`);
    }
    if (cfg.entrance) {
      const [x, y, ji] = cfg.entrance;
      await addNode({ key: `${bKey}_ENT`, b, floor: f, name: `${b.name} Entrance`, type: 'entrance', x, y, qr: `QR-${bKey}-ENTRANCE`, keywords: 'entrance door main' });
      await addEdge(`${bKey}_ENT`, `${P}_J${ji}`);
    }
  }

  await addNode({ key: 'GATE', b: B.GATE, floor: 0, name: 'Main Gate', type: 'entrance', x: 0, y: 0, qr: 'QR-GATE', keywords: 'entrance gate campus' });

  // Main Block: floors 0-2 (corridor junctions at x = 14, 28, 42, 56; north wing y = 4.5, south wing y = 25.5)
  const mbJ = [14, 28, 42, 56];
  await floor('MB', 0, {
    j: mbJ, stairs: 4, lift: 66, entrance: [28, 26, 1],
    rooms: [
      ['Library', 14, 4.5, 0, { roomType: 'library' }],
      ['Reading Room', 28, 4.5, 1, { roomType: 'library' }],
      ['Seminar Hall', 42, 4.5, 2, { roomType: 'hall' }],
      ['Administrative Office', 56, 4.5, 3, { roomType: 'office' }],
      ['Admissions Office', 14, 25.5, 0, { roomType: 'office' }],
      ['Reprographics & Print', 42, 25.5, 2, { roomType: 'office' }],
      ['Restrooms - Main G', 56, 25.5, 3, { roomType: 'restroom' }],
    ],
  });
  await floor('MB', 1, {
    j: mbJ, stairs: 4, lift: 66,
    rooms: [
      ['Cyber Lab 1', 14, 4.5, 0, { roomType: 'lab' }],
      ['Cyber Lab 2', 28, 4.5, 1, { roomType: 'lab' }],
      ['Digital Forensics Lab', 42, 4.5, 2, { roomType: 'lab' }],
      ['Examination Department', 56, 4.5, 3, { roomType: 'office' }],
      ['AI Security & Malware Lab', 14, 25.5, 0, { roomType: 'lab' }],
      ['IT Support Desk', 28, 25.5, 1, { roomType: 'office' }],
      ['Server Room', 42, 25.5, 2, { roomType: 'office', pub: false }],
      ['Restrooms - Main 1', 56, 25.5, 3, { roomType: 'restroom' }],
    ],
  });
  await floor('MB', 2, {
    j: mbJ, stairs: 4, lift: 66,
    rooms: [
      ['HOD Office - Cyber Defense & Operations', 14, 4.5, 0, { roomType: 'office' }],
      ['Department Head - Cloud, AI & Governance', 28, 4.5, 1, { roomType: 'office' }],
      ['Conference Room', 42, 4.5, 2, { roomType: 'hall' }],
      ['Placement & Career Cell', 56, 4.5, 3, { roomType: 'office' }],
      ['Staff Room', 14, 25.5, 0, { roomType: 'office', pub: false }],
      ['Faculty Lounge', 28, 25.5, 1, { roomType: 'office', pub: false }],
      ['IQAC Quality Cell', 42, 25.5, 2, { roomType: 'office' }],
      ['Restrooms - Main 2', 56, 25.5, 3, { roomType: 'restroom' }],
    ],
  });

  // Academic Block: floors 0-3 (corridor junctions at x = 13, 26, 39, 52; north wing y = 4.5, south wing y = 25.5)
  const abJ = [13, 26, 39, 52];
  await floor('AB', 0, {
    j: abJ, stairs: 4, lift: 61, entrance: [26, 26, 1],
    rooms: [
      ['Cafeteria', 13, 4.5, 0, { roomType: 'cafeteria' }],
      ['Student Common Room', 26, 4.5, 1, { roomType: 'hall' }],
      ['Bookstore & Stationery', 39, 4.5, 2, { roomType: 'office' }],
      ['Medical & First Aid Room', 52, 4.5, 3, { roomType: 'office' }],
      ['Sports & Recreation Room', 13, 25.5, 0, { roomType: 'hall' }],
      ['Student Counseling Cell', 39, 25.5, 2, { roomType: 'office' }],
      ['Restrooms - Acad G', 52, 25.5, 3, { roomType: 'restroom' }],
    ],
  });
  await floor('AB', 1, {
    j: abJ, stairs: 4, lift: 61,
    rooms: [
      ['Lecture Hall 101', 13, 4.5, 0],
      ['Lecture Hall 102', 26, 4.5, 1],
      ['Language & Communication Lab', 39, 4.5, 2, { roomType: 'lab' }],
      ['Digital Studio 104', 52, 4.5, 3, { roomType: 'lab' }],
      ['Tutorial Room 105', 13, 25.5, 0],
      ['Tutorial Room 106', 26, 25.5, 1],
      ['Reading Lounge 1F', 39, 25.5, 2, { roomType: 'library' }],
      ['Restrooms - Acad 1', 52, 25.5, 3, { roomType: 'restroom' }],
    ],
  });
  await floor('AB', 2, {
    j: abJ, stairs: 4, lift: 61,
    rooms: [
      ['Range Pod 201 (Foundational)', 13, 4.5, 0],
      ['Range Pod 202 (Foundational)', 26, 4.5, 1],
      ['SOC Center 203 (Core Engineering)', 39, 4.5, 2],
      ['Seminar Room 204', 52, 4.5, 3, { roomType: 'hall' }],
      ['Project Work Studio', 13, 25.5, 0, { roomType: 'lab' }],
      ['Foundational Study Hub', 26, 25.5, 1, { roomType: 'library' }],
      ['Core Engineering Cyber Range', 39, 25.5, 2, { roomType: 'lab' }],
      ['Restrooms - Acad 2', 52, 25.5, 3, { roomType: 'restroom' }],
    ],
  });
  await floor('AB', 3, {
    j: abJ, stairs: 4, lift: 61,
    rooms: [
      ['Strategic Lab 301 (Advanced)', 13, 4.5, 0],
      ['Cloud Defense Room 302 (Advanced)', 26, 4.5, 1],
      ['GRC & Compliance Room 303', 39, 4.5, 2],
      ['Threat Intelligence Lab', 52, 4.5, 3, { roomType: 'lab' }],
      ['Executive CISO Seminar Room', 13, 25.5, 0, { roomType: 'hall' }],
      ['Entrepreneurship Cell', 26, 25.5, 1, { roomType: 'office' }],
      ['Security Governance Reading Room', 39, 25.5, 2, { roomType: 'library' }],
      ['Restrooms - Acad 3', 52, 25.5, 3, { roomType: 'restroom' }],
    ],
  });

  // between floors: stairs (not step-free) and lifts (step-free)
  for (const [bKey, top] of [['MB', 2], ['AB', 3]]) {
    for (let f = 0; f < top; f++) {
      await addEdge(`${bKey}${f}_ST`, `${bKey}${f + 1}_ST`, 12, false);
      await addEdge(`${bKey}${f}_LIFT`, `${bKey}${f + 1}_LIFT`, 8, true);
    }
  }
  // outdoors, between buildings
  await addEdge('GATE', 'MB_ENT', metres(B.GATE, B.MB));
  await addEdge('GATE', 'AB_ENT', metres(B.GATE, B.AB));
  await addEdge('MB_ENT', 'AB_ENT', metres(B.MB, B.AB));
};

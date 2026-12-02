/**
 * Synthetic data for pharma_agent_demo, in the client's exact schema (init/mssql/07_pharma_schema.sql).
 *
 *   node init/pharma_seed.js stats
 *       Generate everything in memory and print row counts and totals. Touches no database.
 *   node init/pharma_seed.js load --on <host>
 *       Create pharma_agent_demo on the server in api/.env if it is missing, (re)create its seven
 *       tables, load them and check row counts and totals. --on must name that server's host, so
 *       the target is never a surprise. Only pharma_agent_demo is touched; a rerun rebuilds it.
 *
 * Variables already set in the environment take precedence over api/.env, and this shell may
 * export the live DB_* values: test elsewhere by setting DB_HOST, DB_PORT, DB_USER, DB_PASSWORD.
 *
 * The data is deterministic. Every code joins across tables: the rep hierarchy (DBU director down
 * to MIRO), territories, doctors, pharmacies, bricks, distributors, products and batches. Field
 * force achievement is the invoice data totalled per MIRO, product, pharmacy type and month, so
 * FieldForceSales.DerivedSaleValues adds up to InvoiceWiseData SaleValue - ReturnValue.
 * Amounts are Pakistani rupees.
 */
const fs = require('fs');
const path = require('path');

const DATABASE = 'pharma_agent_demo';
const START = Date.UTC(2025, 0, 1);
const END = Date.UTC(2026, 10, 30);
const SNAPSHOT = END;
const DAY = 86400000;

// ---------- deterministic randomness ----------

function makeRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r = {
    next,
    float: (lo, hi) => lo + next() * (hi - lo),
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    chance: (p) => next() < p,
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    weighted: (pairs) => {
      const total = pairs.reduce((s, [, w]) => s + w, 0);
      let x = next() * total;
      for (const [v, w] of pairs) if ((x -= w) < 0) return v;
      return pairs[pairs.length - 1][0];
    },
    sample: (arr, n) => {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy.slice(0, n);
    },
    poisson: (mean) => {
      const l = Math.exp(-mean);
      let k = 0;
      let p = 1;
      do {
        k++;
        p *= next();
      } while (p > l);
      return k - 1;
    },
  };
  return r;
}

// Each table draws from its own stream, so changing one table never reshuffles another.
function rngFor(name) {
  let h = 2166136261;
  for (const ch of name) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return makeRng(h);
}

// ---------- dates ----------

const MONTHS_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const pad = (n, w = 2) => String(n).padStart(w, '0');
const date = (ms) => new Date(ms);
const monthKey = (ms) => {
  const d = date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
};
// InvoiceDate is varchar(9) in the client schema: DD-MON-YY.
const invoiceDate = (ms) => {
  const d = date(ms);
  return `${pad(d.getUTCDate())}-${MONTHS_SHORT[d.getUTCMonth()]}-${pad(d.getUTCFullYear() % 100)}`;
};
const addMonths = (ms, n) => {
  const d = date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, d.getUTCDate());
};
const clock = (minutes) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

/** First day of every month in the period. */
function months() {
  const out = [];
  for (let m = START; m <= END; m = addMonths(m, 1)) out.push(m);
  return out;
}
const MONTHS = months();
const monthEnd = (m) => Math.min(addMonths(m, 1) - DAY, END);

/** Monday to Saturday: the field force works a six-day week. */
function workingDays(m) {
  const out = [];
  for (let d = m; d <= monthEnd(m); d += DAY) if (date(d).getUTCDay() !== 0) out.push(d);
  return out;
}

// ---------- reference lists ----------

const MALE = ['Ahmed', 'Ali', 'Usman', 'Bilal', 'Hamza', 'Imran', 'Kamran', 'Faisal', 'Asad', 'Saad', 'Zeeshan', 'Adnan', 'Fahad', 'Junaid', 'Omer', 'Waqas', 'Shahid', 'Tariq', 'Nadeem', 'Rizwan', 'Salman', 'Haris', 'Danish', 'Arslan', 'Noman', 'Atif', 'Yasir', 'Khurram', 'Sohail', 'Farhan', 'Talha', 'Hassan', 'Hussain', 'Zubair', 'Kashif', 'Naveed', 'Qasim', 'Raheel', 'Shoaib', 'Umair'];
const FEMALE = ['Ayesha', 'Fatima', 'Sana', 'Hina', 'Maria', 'Amna', 'Sadia', 'Rabia', 'Mehwish', 'Nida', 'Saima', 'Zainab', 'Iqra', 'Kiran', 'Asma', 'Farah', 'Sobia', 'Uzma', 'Bushra', 'Mahnoor'];
const LAST = ['Khan', 'Ahmed', 'Malik', 'Butt', 'Qureshi', 'Chaudhry', 'Sheikh', 'Siddiqui', 'Raza', 'Hussain', 'Iqbal', 'Abbasi', 'Mirza', 'Javed', 'Aslam', 'Akhtar', 'Baig', 'Rana', 'Shah', 'Bhatti', 'Awan', 'Gill', 'Hashmi', 'Zaidi', 'Rizvi', 'Memon', 'Baloch', 'Khattak', 'Yousafzai', 'Niazi', 'Cheema', 'Warraich', 'Ansari', 'Farooqi', 'Kazmi'];

const GEO = [
  { zone: 'North', region: 'Islamabad', towns: ['Islamabad', 'Rawalpindi', 'Jhelum'] },
  { zone: 'North', region: 'Peshawar', towns: ['Peshawar', 'Mardan', 'Abbottabad'] },
  { zone: 'Central', region: 'Lahore', towns: ['Lahore East', 'Lahore West', 'Sheikhupura', 'Kasur'] },
  { zone: 'Central', region: 'Faisalabad', towns: ['Faisalabad', 'Sargodha', 'Jhang'] },
  { zone: 'Central', region: 'Multan', towns: ['Multan', 'Bahawalpur', 'Sahiwal'] },
  { zone: 'South', region: 'Karachi', towns: ['Karachi East', 'Karachi West', 'Karachi Central', 'Karachi South'] },
  { zone: 'South', region: 'Hyderabad', towns: ['Hyderabad', 'Sukkur'] },
  { zone: 'South', region: 'Quetta', towns: ['Quetta'] },
];
const AREAS = ['Saddar', 'Cantt', 'Model Town', 'Gulberg', 'Satellite Town', 'Civil Lines', 'Main Bazaar', 'GT Road', 'University Road', 'Hospital Road', 'Railway Road', 'Township', 'Garden Town', 'Faisal Town', 'Shadman', 'Gulshan', 'Defence', 'Peoples Colony', 'Samanabad', 'Iqbal Town', 'Johar Town', 'Wapda Town', 'Jinnah Road', 'Liaquat Bazaar', 'Bahria Town', 'Chandni Chowk', 'Committee Chowk', 'Ghanta Ghar', 'Military Road', 'Medical Colony'];

const DBUS = [
  { code: 'DBU1', name: 'Specialty Care' },
  { code: 'DBU2', name: 'Primary Care' },
  { code: 'DBU3', name: 'Consumer Health' },
];
const TEAMS = [
  { code: 'CM', name: 'Cardiometabolic', dbu: 'DBU1', division: 'Pharma', forms: ['Tab'],
    specialties: ['Cardiologist', 'Physician', 'Endocrinologist', 'GP'],
    brands: ['Cardivex', 'Lipozen', 'Glucora', 'Atenix', 'Rosuvel', 'Metforal'] },
  { code: 'NS', name: 'Neuroscience', dbu: 'DBU1', division: 'Pharma', forms: ['Tab', 'Cap'],
    specialties: ['Neurologist', 'Psychiatrist', 'Physician', 'GP'],
    brands: ['Neurolin', 'Serenox', 'Epitam', 'Calmora', 'Mentiva'] },
  { code: 'GC', name: 'Gastro Care', dbu: 'DBU2', division: 'Pharma', forms: ['Tab', 'Cap', 'Syp', 'Sachet'],
    specialties: ['Gastroenterologist', 'Physician', 'GP', 'Paediatrician'],
    brands: ['Gastrozol', 'Lansiva', 'Digestra', 'Motilex', 'Probiora'] },
  { code: 'AI', name: 'Anti Infective', dbu: 'DBU2', division: 'Pharma', forms: ['Tab', 'Cap', 'Syp', 'Inj'],
    specialties: ['Physician', 'GP', 'ENT Specialist', 'Paediatrician', 'Urologist'],
    brands: ['Azitrex', 'Cefora', 'Levoxin', 'Amoxila', 'Fluconil', 'Clariva'] },
  { code: 'PR', name: 'Pain & Respiratory', dbu: 'DBU2', division: 'Pharma', forms: ['Tab', 'Syp', 'Inj', 'Cream'],
    specialties: ['Orthopaedic Surgeon', 'Pulmonologist', 'GP', 'Physician'],
    brands: ['Arthrozen', 'Painex', 'Brethol', 'Montera', 'Ibuflam'] },
  { code: 'CH', name: 'Consumer Health', dbu: 'DBU3', division: 'Consumer', forms: ['Tab', 'Syp', 'Sachet', 'Cream'],
    specialties: ['GP', 'Gynaecologist', 'Dermatologist', 'Paediatrician'],
    brands: ['Vitaboost', 'Calcira', 'Ferovit', 'Zincola', 'Dermasoft'] },
];
const FORMS = {
  Tab: { type: 'Tablet', price: [180, 1400], perCase: 120, life: 36, name: (b, r) => `${b} ${r.pick(['5mg', '10mg', '20mg', '50mg', '250mg', '500mg'])} Tab ${r.pick(['10s', '20s', '30s'])}` },
  Cap: { type: 'Capsule', price: [250, 1600], perCase: 120, life: 36, name: (b, r) => `${b} ${r.pick(['20mg', '40mg', '75mg', '150mg'])} Cap ${r.pick(['14s', '20s'])}` },
  Syp: { type: 'Syrup', price: [120, 450], perCase: 48, life: 24, name: (b, r) => `${b} Syp ${r.pick(['60ml', '90ml', '120ml'])}` },
  Inj: { type: 'Injection', price: [350, 2200], perCase: 100, life: 24, name: (b, r) => `${b} Inj ${r.pick(['500mg', '1g', '2ml'])} Vial` },
  Cream: { type: 'Cream', price: [150, 600], perCase: 72, life: 24, name: (b, r) => `${b} Cream ${r.pick(['15g', '30g'])}` },
  Sachet: { type: 'Sachet', price: [200, 900], perCase: 200, life: 24, name: (b, r) => `${b} Sachet ${r.pick(['10s', '20s'])}` },
};
const ELMG_WEIGHT = { Giant: 5, Mega: 3, Large: 2, Emerging: 1 };
const CUSTOMER_TYPES = [['Retail Pharmacy', 60], ['Chain Pharmacy', 15], ['Hospital Pharmacy', 10], ['Wholesale', 15]];
const ORDER = {
  'Retail Pharmacy': { invoices: 2, units: [3, 20] },
  'Chain Pharmacy': { invoices: 3, units: [10, 40] },
  'Hospital Pharmacy': { invoices: 2, units: [10, 60] },
  Wholesale: { invoices: 3, units: [30, 150] },
};
const GRADES = {
  MIRO: ['G-03', 'Officer'], DSM: ['G-05', 'Assistant Manager'], SM: ['G-06', 'Manager'], FTM: ['G-07', 'Senior Manager'],
  RBM: ['G-07', 'Senior Manager'], PM: ['G-06', 'Manager'], BUM: ['G-08', 'General Manager'], GM: ['G-08', 'General Manager'],
  DBU: ['G-09', 'Director'], CCO: ['G-10', 'Chief Officer'], COO: ['G-10', 'Chief Officer'],
};

const cityOf = (town) => town.replace(/ (East|West|Central|South|North)$/, '');
const code3 = (s) => s.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();
const round2 = (x) => Math.round(x * 100) / 100;

// ---------- master data ----------

function buildMaster() {
  const r = rngFor('master');
  const people = [];
  let nextEmp = 10001;
  const usedNames = new Set();
  const person = (fields) => {
    const female = r.chance(fields.femaleShare ?? 0.2);
    let first;
    let last;
    do {
      first = r.pick(female ? FEMALE : MALE);
      last = r.pick(LAST);
    } while (usedNames.has(`${first} ${last}`) && usedNames.size < 1200);
    usedNames.add(`${first} ${last}`);
    nextEmp += r.int(1, 9);
    const p = { id: nextEmp, name: `${first} ${last}`, first, last, female, status: 'Active', resigned: null, ...fields };
    delete p.femaleShare;
    people.push(p);
    return p;
  };

  // A position is held by one person at a time. Some change hands during the period:
  // the first holder resigns and a successor starts the next day.
  const positions = [];
  const position = (role, code, fields, changeChance) => {
    const pos = { role, code, ...fields, tenures: [] };
    const first = person({ role, position: code, appointed: Date.UTC(r.int(2012, 2024), r.int(0, 11), r.int(1, 28)) });
    if (r.chance(changeChance)) {
      const switchAt = Date.UTC(2025, 2, 1) + r.int(0, 540) * DAY;
      first.status = 'Resigned';
      first.resigned = switchAt - DAY;
      const next = person({ role, position: code, appointed: switchAt });
      pos.tenures.push({ emp: first, from: -Infinity, to: switchAt - DAY }, { emp: next, from: switchAt, to: Infinity });
    } else {
      pos.tenures.push({ emp: first, from: -Infinity, to: Infinity });
    }
    positions.push(pos);
    return pos;
  };
  const holder = (pos, at) => pos.tenures.find((t) => t.from <= at && at <= t.to).emp;

  const towns = [];
  for (const g of GEO) for (const t of g.towns) towns.push({ zone: g.zone, region: g.region, town: t, city: cityOf(t), code: code3(t) + (t.includes(' ') ? t.split(' ')[1][0] : '') });

  // Distributors: one per town. Bricks: five to seven per town, each served by the town's distributor.
  const DIST_NAMES = ['Al-Noor', 'Shifa', 'Madina', 'Crescent', 'Al-Rehman', 'Prime', 'Mehran', 'Indus', 'Khyber', 'United', 'Royal', 'Hilal', 'Faisal', 'Ittehad', 'Star', 'Paramount', 'Zam Zam', 'Green', 'National', 'Excel', 'Sitara', 'Pak', 'Iqra'];
  const distributors = towns.map((t, i) => ({
    code: String(3001 + i * 7),
    erp: `ERP-${pad(400100 + i * 13, 6)}`,
    name: `${DIST_NAMES[i % DIST_NAMES.length]} ${r.pick(['Distributors', 'Traders', 'Pharma Distribution'])} (${t.city})`,
    town: t,
  }));
  const bricks = [];
  for (const [i, t] of towns.entries()) {
    const n = r.int(5, 7);
    for (const [j, area] of r.sample(AREAS, n).entries()) {
      bricks.push({ code: `${t.code}-B${pad(j + 1)}`, name: area, type: j < Math.ceil(n * 0.6) ? 'Local' : 'Outstation', town: t, distributor: distributors[i] });
    }
  }

  // Pharmacies: six to ten per brick.
  const PHARM_PREFIX = ['Al-Shifa', 'New', 'City', 'Madina', 'Fazal', 'Sehat', 'Care', 'Ali', 'Rehman', 'Noor', 'Life', 'Green', 'Model', 'Hayat', 'Royal', 'Friends', 'Ibn-e-Sina', 'Aziz', 'Karim', 'Usman'];
  const pharmacies = [];
  let nextCustomer = 700101;
  for (const b of bricks) {
    for (let k = r.int(6, 10); k > 0; k--) {
      nextCustomer += r.int(1, 5);
      pharmacies.push({
        code: String(nextCustomer),
        crmId: `CRM-${nextCustomer}`,
        name: `${r.pick(PHARM_PREFIX)} ${r.pick(['Medical Store', 'Pharmacy', 'Chemist', 'Medicos'])}`,
        type: r.weighted(CUSTOMER_TYPES),
        brick: b,
        address: `${r.int(1, 250)} ${b.name}, ${b.town.city}`,
      });
    }
  }

  // Products: one or two SKUs per brand; per team one Giant, one Mega, two Large, the rest Emerging.
  const products = [];
  let nextProduct = 1100100;
  for (const team of TEAMS) {
    const ranks = ['Giant', 'Mega', 'Large', 'Large'];
    for (const [i, brand] of team.brands.entries()) {
      const elmg = ranks[i] || 'Emerging';
      const used = new Set();
      for (let k = r.chance(0.6) ? 2 : 1; k > 0; k--) {
        const form = r.pick(team.forms);
        const f = FORMS[form];
        let name;
        do name = f.name(brand, r);
        while (used.has(name));
        used.add(name);
        nextProduct += r.int(3, 17);
        products.push({
          id: String(nextProduct), name, brand, elmg, team, form, type: f.type,
          tp: round2(r.float(...f.price)), perCase: f.perCase, lifeMonths: f.life,
          org: team.code === 'CH' ? 'NEX Pharma' : 'CCL',
        });
      }
    }
  }

  // Batches: a new batch of every product about every two months.
  let nextBatch = 10001;
  for (const p of products) {
    p.batches = [];
    for (let at = Date.UTC(2024, 5, 1) + r.int(0, 40) * DAY; at <= SNAPSHOT; at += r.int(50, 75) * DAY) {
      nextBatch += r.int(1, 4);
      const yy = pad(date(at).getUTCFullYear() % 100);
      p.batches.push({ no: `B${yy}${nextBatch}`, mfg: at, exp: addMonths(at, p.lifeMonths), size: r.int(8, 40) * 1000 });
    }
  }
  // The batch in the market on a date: the newest made at least a month earlier.
  const batchAt = (p, at) => [...p.batches].reverse().find((b) => b.mfg <= at - 30 * DAY) || p.batches[0];

  // The organisation. Marketing runs per team and DBU; the sales line per team down to one MIRO per town.
  const cco = person({ role: 'CCO', position: 'CCO', appointed: Date.UTC(2015, 3, 1) });
  const coo = person({ role: 'COO', position: 'COO', appointed: Date.UTC(2016, 6, 1) });
  const dbuPos = {};
  const gmPos = {};
  const rbmPos = {};
  const ftmPos = {};
  for (const d of DBUS) {
    dbuPos[d.code] = position('DBU', d.code, { dbu: d }, 0);
    gmPos[d.code] = position('GM', `GM-${d.code}`, { dbu: d }, 0.05);
    for (const zone of ['North', 'Central', 'South']) {
      rbmPos[`${d.code}|${zone}`] = position('RBM', `RBM-${d.code}-${zone[0]}`, { dbu: d, zone }, 0.1);
      ftmPos[`${d.code}|${zone}`] = position('FTM', `FTM-${d.code}-${zone[0]}`, { dbu: d, zone }, 0.1);
    }
  }
  const bumPos = {};
  const pmPos = {};
  const smPos = {};
  const dsmPos = {};
  const miroPos = {};
  for (const team of TEAMS) {
    bumPos[team.code] = position('BUM', `BUM-${team.code}`, { team }, 0.05);
    pmPos[team.code] = position('PM', `PM-${team.code}`, { team }, 0.15);
    for (const zone of ['North', 'Central', 'South']) smPos[`${team.code}|${zone}`] = position('SM', `SM-${team.code}-${zone[0]}`, { team, zone }, 0.1);
    for (const g of GEO) dsmPos[`${team.code}|${g.region}`] = position('DSM', `DSM-${team.code}-${code3(g.region)}`, { team, zone: g.zone, region: g.region, town: towns.find((t) => t.town === g.towns[0]) }, 0.12);
    for (const t of towns) miroPos[`${team.code}|${t.town}`] = position('MIRO', `${team.code}-${t.code}-01`, { team, zone: t.zone, region: t.region, town: t }, 0.15);
  }
  const dbuOf = (team) => DBUS.find((d) => d.code === team.dbu);

  /** Everyone above the MIRO of a team and town, on a date. */
  function chain(team, town, at) {
    const dbu = dbuOf(team);
    const get = (pos) => ({ emp: holder(pos, at), pos });
    return {
      DBU: get(dbuPos[dbu.code]), GM: get(gmPos[dbu.code]), BUM: get(bumPos[team.code]), PMM: get(pmPos[team.code]),
      RBM: get(rbmPos[`${dbu.code}|${town.zone}`]), FTM: get(ftmPos[`${dbu.code}|${town.zone}`]),
      SM: get(smPos[`${team.code}|${town.zone}`]), DSM: get(dsmPos[`${team.code}|${town.region}`]),
      MIRO: get(miroPos[`${team.code}|${town.town}`]),
    };
  }

  // Doctors: about 22 per MIRO territory, in the specialties the team calls on.
  const HOSPITALS = ['Shifa', 'Al-Khidmat', 'City', 'National', 'Hayat', 'Fatima', 'Mercy', 'Doctors', 'Akram', 'Zainab', 'Saleem', 'Noor', 'Medicare', 'Family', 'Rehman', 'Sughra', 'Usman', 'Ibn-e-Sina'];
  const doctors = [];
  let nextDoctor = 200101;
  for (const pos of Object.values(miroPos)) {
    const townBricks = bricks.filter((b) => b.town === pos.town);
    for (let k = r.int(18, 26); k > 0; k--) {
      const female = r.chance(0.3);
      const specialty = r.pick(pos.team.specialties);
      const grade = r.weighted([['A', 20], ['B', 40], ['C', 40]]);
      const brick = r.pick(townBricks);
      const kind = r.weighted([['Private Clinic', 50], ['Hospital', 35], ['Teaching Hospital', 15]]);
      const first = r.pick(female ? FEMALE : MALE);
      const last = r.pick(LAST);
      nextDoctor += r.int(1, 9);
      doctors.push({
        id: `DR${nextDoctor}`, name: `Dr. ${first} ${last}`, gender: female ? 'Female' : 'Male', specialty, grade,
        qualification: specialty === 'GP' ? 'MBBS' : `MBBS, ${r.pick(specialty.includes('Surgeon') ? ['FCPS', 'FRCS'] : ['FCPS', 'MRCP', 'MCPS'])}`,
        frequency: { A: 4, B: 2, C: 1 }[grade], location: kind, brick, territory: pos,
        practice: kind === 'Private Clinic' ? `Dr. ${last} Clinic` : `${r.pick(HOSPITALS)} ${kind === 'Teaching Hospital' ? 'Teaching Hospital' : 'Hospital'}`,
        address: `${r.int(1, 300)} ${brick.name}, ${brick.town.city}`,
      });
    }
  }

  // Head office and plant staff, so HRMS is more than the field force.
  const OFFICE = [
    ['Marketing', 'Product Management', 'Head Office', 8], ['Marketing', 'Medical Affairs', 'Head Office', 5],
    ['Supply Chain', 'Distribution', 'Head Office', 8], ['Supply Chain', 'Warehouse', 'Plant', 10],
    ['Finance', 'Accounts', 'Head Office', 8], ['Finance', 'Commercial', 'Head Office', 5],
    ['Human Resources', 'People Operations', 'Head Office', 6], ['Quality', 'Quality Assurance', 'Plant', 10],
    ['Production', 'Manufacturing', 'Plant', 14], ['Information Technology', 'Business Systems', 'Head Office', 6],
  ];
  for (const [department, subdepartment, place, n] of OFFICE) {
    for (let k = 0; k < n; k++) {
      const p = person({ role: 'Office', department, subdepartment, place, appointed: Date.UTC(r.int(2010, 2026), r.int(0, 11), r.int(1, 28)), femaleShare: 0.35 });
      if (p.appointed > SNAPSHOT - 60 * DAY) p.appointed -= 400 * DAY;
      p.designation = r.weighted([['Officer', 4], ['Senior Officer', 3], ['Assistant Manager', 2], ['Manager', 1]]);
      if (r.chance(0.08)) {
        p.status = 'Resigned';
        p.resigned = Date.UTC(2025, 0, 1) + r.int(0, 690) * DAY;
      }
    }
  }

  return { people, positions, towns, distributors, bricks, pharmacies, products, doctors, chain, holder, batchAt, miroPos, dsmPos, smPos, cco, coo, dbuOf };
}

// ---------- tables ----------

function hrmsRows(m) {
  const r = rngFor('hrms');
  return m.people.map((p) => {
    const field = !['Office', 'CCO', 'COO'].includes(p.role);
    const [gradeCode, grade] = p.role === 'Office'
      ? { Officer: ['G-03', 'Officer'], 'Senior Officer': ['G-04', 'Senior Officer'], 'Assistant Manager': ['G-05', 'Assistant Manager'], Manager: ['G-06', 'Manager'] }[p.designation]
      : GRADES[p.role];
    const pos = m.positions.find((x) => x.code === p.position);
    const team = pos && pos.team;
    const confirm = addMonths(p.appointed, 6);
    const handle = `${p.first}.${p.last}`.toLowerCase().replace(/[^a-z.]/g, '');
    return {
      emp_id: p.id,
      emp_name: p.name,
      appt_date: date(p.appointed),
      confirm_date: confirm <= SNAPSHOT && (!p.resigned || confirm <= p.resigned) ? date(confirm) : null,
      emp_grade_code: gradeCode,
      emp_grade: grade,
      emp_division: p.role === 'Office' || !field ? 'Corporate' : (team ? team.division : (pos.dbu.code === 'DBU3' ? 'Consumer' : 'Pharma')),
      emp_department: p.role === 'Office' ? p.department : field ? (['PM', 'BUM'].includes(p.role) ? 'Marketing' : 'Sales') : 'Commercial',
      emp_subdepartment: p.role === 'Office' ? p.subdepartment : field ? (['PM', 'BUM'].includes(p.role) ? 'Product Management' : ['FTM'].includes(p.role) ? 'Field Training' : 'Field Force') : 'Leadership',
      emp_unit: team ? team.name : pos && pos.dbu ? pos.dbu.name : p.role === 'Office' ? p.subdepartment : 'Executive Office',
      emp_locationcategory: p.role === 'Office' ? p.place : field && !['PM', 'BUM', 'GM', 'DBU'].includes(p.role) ? 'Field' : 'Head Office',
      emp_locationsubcategory: pos && pos.zone ? pos.zone : 'Corporate',
      emp_location: pos && pos.town ? pos.town.city : p.place === 'Plant' ? 'Karachi' : 'Karachi',
      emp_designation: p.role === 'Office' ? p.designation : p.role,
      emp_officialemailaddress: `${handle}.${p.id}@example.com`,
      emp_personalemailaddress: `${handle.replace('.', '')}${r.int(70, 99)}@example.net`,
      employeestatus: p.status,
    };
  });
}

function hcpRows(m) {
  return m.doctors.map((d) => {
    const emp = m.holder(d.territory, SNAPSHOT);
    return {
      'Emp# ID': emp.id, 'Employee Name': emp.name, Team: d.territory.team.name,
      Zone: d.territory.zone, Region: d.territory.region, City: d.brick.town.city,
      'Distributor Code': d.brick.distributor.code, 'Distributor Name': d.brick.distributor.name,
      'Brick Code': d.brick.code, 'Brick Name': d.brick.name, 'T# Code': d.territory.code,
      'Doctor ID': d.id, 'Doctor Name': d.name, Qualification: d.qualification, Specialty: d.specialty,
      Gender: d.gender, Frequency: String(d.frequency), Location: d.location, Address: d.address, Grade: d.grade,
    };
  });
}

// Winter lifts anti-infectives and respiratory, summer lifts gastro; every team grows about 1% a month.
function demand(team, monthIndex) {
  const mo = date(MONTHS[monthIndex]).getUTCMonth();
  const winter = [11, 0, 1].includes(mo);
  const summer = [5, 6, 7].includes(mo);
  const season = { AI: winter ? 1.25 : summer ? 0.9 : 1, PR: winter ? 1.15 : 1, GC: summer ? 1.15 : 1 }[team.code] || 1;
  return season * (1 + 0.01 * monthIndex);
}

/**
 * Invoice lines, generated month by month. totals collects net sales per MIRO territory,
 * product, pharmacy type and month (for FieldForceSales) and per distributor, product and
 * month (for SecondaryStock).
 */
function* invoiceRows(m, totals) {
  const r = rngFor('invoices');
  const weights = m.products.map((p) => [p, ELMG_WEIGHT[p.elmg]]);
  let seq = 0;
  for (const [mi, month] of MONTHS.entries()) {
    const days = workingDays(month);
    const mk = monthKey(month);
    for (const ph of m.pharmacies) {
      const order = ORDER[ph.type];
      for (let n = r.poisson(order.invoices); n > 0; n--) {
        const at = r.pick(days);
        const isReturn = r.chance(0.04);
        seq++;
        const number = `${isReturn ? 'CRN' : 'INV'}-${ph.brick.distributor.code}-${pad(seq, 7)}`;
        const lines = isReturn ? 1 : r.int(1, 5);
        const chosen = new Set();
        for (let l = 0; l < lines; l++) {
          let p;
          do p = r.weighted(weights);
          while (chosen.has(p));
          chosen.add(p);
          const town = ph.brick.town;
          const c = m.chain(p.team, town, at);
          const batch = m.batchAt(p, at);
          let saleUnits = 0;
          let returnUnits = 0;
          let bonus = 0;
          let discount = 0;
          if (isReturn) returnUnits = r.int(1, 6);
          else {
            saleUnits = Math.max(1, Math.round(r.int(...order.units) * (0.6 + 0.15 * ELMG_WEIGHT[p.elmg]) * demand(p.team, mi) / 1.4));
            if (r.chance(0.15)) bonus = Math.floor(saleUnits / 10);
            if (r.chance(0.2)) discount = round2(saleUnits * p.tp * r.float(0.02, 0.08));
          }
          const saleValue = round2(saleUnits * p.tp);
          const returnValue = round2(returnUnits * p.tp);

          const ff = `${c.MIRO.pos.code}|${p.id}|${ph.type}|${mk}`;
          const acc = totals.ff.get(ff) || { units: 0, value: 0, retUnits: 0, retValue: 0 };
          acc.units += saleUnits;
          acc.value += saleValue;
          acc.retUnits += returnUnits;
          acc.retValue += returnValue;
          totals.ff.set(ff, acc);
          const st = `${ph.brick.distributor.code}|${p.id}|${mk}`;
          totals.stock.set(st, (totals.stock.get(st) || 0) + saleUnits - returnUnits);

          const row = {};
          for (const role of ['DBU', 'GM', 'BUM', 'PMM', 'RBM', 'FTM', 'SM', 'DSM', 'MIRO']) {
            row[`${role}EmpCode`] = String(c[role].emp.id);
            row[`${role}Name`] = c[role].emp.name;
            row[`${role}TCode`] = c[role].pos.code;
          }
          yield Object.assign(row, {
            Team: p.team.name, ZoneName: town.zone, RegionName: town.region, BasetownName: town.town,
            ProductReferenceId: p.id, ProductName: p.name, BrandName: p.brand, ELMG: p.elmg,
            DistributorCode: ph.brick.distributor.code, DistributorName: ph.brick.distributor.name,
            BrickCode: ph.brick.code, BrickName: ph.brick.name,
            CustomerCode: ph.code, ChemistName: ph.name, CustomerType: ph.type,
            InvoiceNumber: number, TransactionType: isReturn ? 'Sales Return' : 'Sales', BatchNumber: batch.no,
            TradePrice: p.tp, InvoiceDate: invoiceDate(at),
            SaleUnits: saleUnits, SaleValue: saleValue, ReturnUnits: returnUnits, ReturnValue: returnValue,
            Bonus: bonus, Discount: discount,
            Division: p.team.division, BrickType: ph.brick.type,
          });
        }
      }
    }
  }
}

/** Achievement vs target, one row per MIRO territory, product, pharmacy type and month. */
function* fieldForceRows(m, totals) {
  const r = rngFor('fieldforce');
  const posByCode = new Map(m.positions.map((p) => [p.code, p]));
  const productById = new Map(m.products.map((p) => [p.id, p]));
  // Some territories beat their targets and some miss: targets are set on a performance the
  // territory does not reach evenly.
  const performance = new Map(Object.values(m.miroPos).map((pos) => [pos.code, r.float(0.8, 1.2)]));
  const keys = new Map();
  for (const key of totals.ff.keys()) {
    const [pos, product, type] = key.split('|');
    keys.set(`${pos}|${product}|${type}`, { pos, product, type });
  }
  for (const { pos: posCode, product: productId, type } of keys.values()) {
    const pos = posByCode.get(posCode);
    const p = productById.get(productId);
    const net = MONTHS.map((mo) => {
      const a = totals.ff.get(`${posCode}|${productId}|${type}|${monthKey(mo)}`);
      return a ? a.units - a.retUnits : 0;
    });
    const baseline = net.reduce((s, x) => s + x, 0) / MONTHS.length;
    for (const [mi, month] of MONTHS.entries()) {
      const a = totals.ff.get(`${posCode}|${productId}|${type}|${monthKey(month)}`) || { units: 0, value: 0, retUnits: 0, retValue: 0 };
      const mid = month + 14 * DAY;
      const c = m.chain(p.team, pos.town, mid);
      const targetUnits = Math.round(baseline * demand(p.team, mi) / demand(p.team, Math.floor(MONTHS.length / 2)) * r.float(0.92, 1.15) / performance.get(posCode));
      yield {
        ZoneName: pos.zone, RegionName: pos.region, BasetownName: pos.town.town,
        SMEmpCode: String(c.SM.emp.id), SMName: c.SM.emp.name, SMTCode: c.SM.pos.code,
        DSMEmpCode: String(c.DSM.emp.id), DSMName: c.DSM.emp.name, DSMTCode: c.DSM.pos.code,
        MIROEmpCode: String(c.MIRO.emp.id), MIROName: c.MIRO.emp.name, MIROTCode: c.MIRO.pos.code,
        Division: p.team.division, DBU: m.dbuOf(p.team).name, Team: p.team.name,
        BrandName: p.brand, ELMG: p.elmg, ProductReferenceId: p.id, ProductName: p.name,
        CustomerType: type, Month: monthKey(month),
        SaleUnits: a.units, SaleValue: round2(a.value),
        TargetUnits: targetUnits, TargetValues: round2(targetUnits * p.tp),
        DerivedSaleUnits: a.units - a.retUnits, DerivedSaleValues: round2(a.value - a.retValue),
      };
    }
  }
}

/** Closing stock at each distributor at every month end, about a month of its sales. */
function* secondaryStockRows(m, totals) {
  const r = rngFor('secondarystock');
  for (const month of MONTHS) {
    const close = monthEnd(month);
    const mk = monthKey(month);
    for (const d of m.distributors) {
      for (const p of m.products) {
        const sold = totals.stock.get(`${d.code}|${p.id}|${mk}`) || 0;
        if (sold <= 0) continue;
        const units = Math.max(1, Math.round(sold * r.float(0.5, 1.6)));
        const batch = m.batchAt(p, close);
        yield {
          ClosingDate: date(close), Zone: d.town.zone, District: d.town.region, City: d.town.city,
          DistributorCode: d.code, 'Distributor ERP': d.erp, DistributorName: d.name,
          DBU: m.dbuOf(p.team).name, TeamName: p.team.name, BrandName: p.brand, ELMG: p.elmg,
          ERPID: p.id, ProductName: p.name, ProductType: p.type, Division: p.team.division,
          Batch: batch.no, ExpiryDate: date(batch.exp),
          StockUnits: units, StockValue: round2(units * p.tp),
        };
      }
    }
  }
}

/** Warehouse stock on the snapshot date, by lot and subinventory. */
function* finishedGoodsRows(m) {
  const r = rngFor('finishedgoods');
  for (const p of m.products) {
    for (const b of p.batches) {
      if (b.mfg > SNAPSHOT || b.exp <= SNAPSHOT) continue;
      const ageMonths = (SNAPSHOT - b.mfg) / (30.4 * DAY);
      let left;
      if (ageMonths < 3) left = r.float(0.6, 0.95);
      else if (ageMonths < 9) left = r.float(0.2, 0.6);
      else if (r.chance(0.3)) left = r.float(0.02, 0.15);
      else continue;
      const onHand = Math.round(b.size * left);
      const places = [['PK', 'Pakistan', 'FG-KHI-01', 1]];
      if (r.chance(0.4)) places.push(['PK', 'Pakistan', 'FG-LHR-02', r.float(0.2, 0.4)]);
      if (['AI', 'CH'].includes(p.team.code) && r.chance(0.3)) places.push(['AF', 'Afghanistan', 'FG-EXP-AF', r.float(0.1, 0.25)]);
      const share = places.reduce((s, x) => s + x[3], 0);
      const lifeDays = Math.round((b.exp - b.mfg) / DAY);
      const remainingDays = Math.round((b.exp - SNAPSHOT) / DAY);
      for (const [countryId, country, sub, w] of places) {
        yield {
          organization_name: p.org, country_id: countryId, country, subinventory_code: sub,
          concatenated_segments: p.id, item_name: p.name, business_group: p.team.division,
          lot_number: b.no, uom: 'Pack',
          batch_price: round2(p.tp * 0.55), tp: p.tp, unit_per_case: p.perCase,
          qty: Math.round(onHand * w / share),
          mfg_date: date(b.mfg), expiration_date: date(b.exp),
          remaining_shelf_life: Math.round(remainingDays / 30.4 * 10) / 10,
          total_product_life_days: lifeDays,
          total_qty: b.size, total_so_issue: b.size - onHand, remaining_days: remainingDays,
          remain_per: `${Math.round(remainingDays / lifeDays * 100)}%`,
        };
      }
    }
  }
}

const ACCOMPANY = [['DSM', 0.12], ['SM', 0.04], ['FTM', 0.02], ['RBM', 0.01], ['PM', 0.01], ['BUM', 0.005], ['GM', 0.002], ['DBU', 0.001]];

/**
 * Calls: each MIRO sees every doctor in the territory as often as the doctor's grade asks
 * (A four times a month, B twice, C once), plus a few unplanned calls and about one chemist call a
 * day. DSMs make their own calls in their region, usually with the territory MIRO along.
 */
function* callRows(m) {
  const r = rngFor('calls');
  const byTerritory = new Map();
  for (const d of m.doctors) {
    if (!byTerritory.has(d.territory.code)) byTerritory.set(d.territory.code, []);
    byTerritory.get(d.territory.code).push(d);
  }
  const pharmaciesByTown = new Map();
  for (const ph of m.pharmacies) {
    if (!pharmaciesByTown.has(ph.brick.town.town)) pharmaciesByTown.set(ph.brick.town.town, []);
    pharmaciesByTown.get(ph.brick.town.town).push(ph);
  }
  const brandsOf = new Map(TEAMS.map((t) => [t.code, t.brands]));
  let callId = 5000001;
  const blank = Object.fromEntries(['MIRO', 'DSM', 'SM', 'FTM', 'RBM', 'PM', 'BUM', 'GM', 'DBU', 'CCO', 'COO'].map((k) => [`Accompnied By ${k}`, null]));

  for (const month of MONTHS) {
    const days = workingDays(month);
    // [day, shift, actor role, territory, doctor | pharmacy, planned]
    const visits = [];
    for (const pos of Object.values(m.miroPos)) {
      for (const d of byTerritory.get(pos.code)) {
        for (let k = 0; k < d.frequency; k++) visits.push([r.pick(days), r.chance(0.6) ? 'Evening' : 'Morning', 'MIRO', pos, d, true]);
        if (r.chance(0.1)) visits.push([r.pick(days), 'Evening', 'MIRO', pos, d, false]);
      }
      const chemists = pharmaciesByTown.get(pos.town.town);
      for (const day of days) if (r.chance(0.9)) visits.push([day, 'Morning', 'MIRO', pos, r.pick(chemists), r.chance(0.7)]);
    }
    for (const pos of Object.values(m.dsmPos)) {
      const regionMiros = Object.values(m.miroPos).filter((p) => p.team === pos.team && p.region === pos.region);
      for (const day of days) {
        if (!r.chance(0.7)) continue;
        const territory = r.pick(regionMiros);
        visits.push([day, 'Evening', 'DSM', territory, r.pick(byTerritory.get(territory.code)), true]);
      }
    }
    visits.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));

    const nextSlot = new Map();
    for (const [day, shift, role, territory, target, planned] of visits) {
      const c = m.chain(territory.team, territory.town, day);
      const actorPos = role === 'MIRO' ? territory : m.dsmPos[`${territory.team.code}|${territory.region}`];
      const actor = m.holder(actorPos, day);
      const isDoctor = Boolean(target.specialty);
      const happened = !planned || r.chance(actor.resigned && actor.resigned - day < 30 * DAY ? 0.7 : 0.88);
      const slotKey = `${actor.id}|${day}|${shift}`;
      const start = nextSlot.get(slotKey) ?? (shift === 'Morning' ? 9 * 60 + 30 : 17 * 60) + r.int(0, 10);
      const minutes = isDoctor ? r.int(6, 18) : r.int(8, 25);
      if (happened) nextSlot.set(slotKey, start + minutes + r.int(10, 30));

      const accompany = { ...blank };
      if (happened) {
        if (role === 'DSM' && r.chance(0.7)) accompany['Accompnied By MIRO'] = c.MIRO.emp.name;
        if (role === 'MIRO') {
          for (const [who, p] of ACCOMPANY) {
            if (!r.chance(p)) continue;
            const key = who === 'PM' ? 'PMM' : who;
            accompany[`Accompnied By ${who}`] = c[key].emp.name;
          }
          if (r.chance(0.0005)) accompany['Accompnied By CCO'] = m.cco.name;
          if (r.chance(0.0005)) accompany['Accompnied By COO'] = m.coo.name;
        }
      }
      const brick = target.brick;
      const brands = r.sample(brandsOf.get(territory.team.code), isDoctor ? 2 : r.int(1, 2));
      yield {
        'Call ID': callId++, Date: date(day),
        'Start Time': happened ? clock(start) : null, 'End Time': happened ? clock(start + minutes) : null,
        Duration: happened ? `00:${pad(minutes)}:00` : null,
        'T# Code': actorPos.code, 'Emp# ID': String(actor.id), 'Employee Name': actor.name, 'Designation Name': role,
        Zone: territory.zone, Region: territory.region, 'Employee BaseTown': actorPos.town.town, Team: territory.team.name,
        Status: actor.status, 'Event Status': happened ? 'Happened' : 'UnHappened', 'Event Type': planned ? 'planned' : 'Unplanned',
        'Meeting Type': isDoctor ? 'Doctor Call' : 'Chemist Call',
        'Doctor ID': isDoctor ? target.id : null, 'Doctor Name': isDoctor ? target.name : null,
        Specialty: isDoctor ? target.specialty : null, Grade: isDoctor ? target.grade : null,
        'Hospital / Clinic Name': isDoctor ? target.practice : null,
        'Brick Code': brick.code, 'Brick Name': brick.name, Shift: shift,
        'Product Name - Focus': happened ? brands.join(', ') : null,
        'Chemist ID': isDoctor ? null : target.crmId, 'Chemist Code': isDoctor ? null : target.code,
        'Chemist Name': isDoctor ? null : target.name, 'Chemist Address': isDoctor ? null : target.address,
        'Chemist Brick Name': isDoctor ? null : brick.name,
        'Distributor Code': Number(brick.distributor.code), 'Distributor Name': brick.distributor.name,
        ...accompany,
      };
    }
  }
}

/** Every table in load order. Invoices fill totals, which the field force and stock tables read. */
function tables() {
  const m = buildMaster();
  const totals = { ff: new Map(), stock: new Map() };
  return {
    master: m,
    totals,
    list: [
      ['HRMS', () => hrmsRows(m)],
      ['HCPDatabase', () => hcpRows(m)],
      ['InvoiceWiseData', () => invoiceRows(m, totals)],
      ['FieldForceSales', () => fieldForceRows(m, totals)],
      ['SecondaryStock', () => secondaryStockRows(m, totals)],
      ['FinishedGoods', () => finishedGoodsRows(m)],
      ['CallData', () => callRows(m)],
    ],
  };
}

/** Row count and the money totals the load is checked against. */
function summarise(name, row, s) {
  s.rows++;
  if (name === 'InvoiceWiseData') s.net += row.SaleValue - row.ReturnValue;
  if (name === 'FieldForceSales') s.net += row.DerivedSaleValues;
  if (name === 'SecondaryStock') s.net += row.StockValue;
}

// ---------- database ----------

function connect(database) {
  const sql = require('../api/node_modules/mssql');
  return new sql.ConnectionPool({
    server: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT, 10),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database,
    requestTimeout: 900000,
    connectionTimeout: 60000,
    pool: { max: 1 },
    options: { trustServerCertificate: true, encrypt: true },
  }).connect();
}

function sqlType(sql, c) {
  const len = c.CHARACTER_MAXIMUM_LENGTH === -1 ? sql.MAX : c.CHARACTER_MAXIMUM_LENGTH;
  switch (c.DATA_TYPE) {
    case 'varchar': return sql.VarChar(len);
    case 'nvarchar': return sql.NVarChar(len);
    case 'float': return sql.Float;
    case 'money': return sql.Money;
    case 'datetime': return sql.DateTime;
    case 'date': return sql.Date;
    case 'int': return sql.Int;
    default: throw new Error(`No bulk type for ${c.DATA_TYPE}`);
  }
}

async function load() {
  const sql = require('../api/node_modules/mssql');
  const master = await connect('master');
  await master.request().query(`IF DB_ID('${DATABASE}') IS NULL CREATE DATABASE [${DATABASE}]`);
  await master.request().query(`ALTER DATABASE [${DATABASE}] SET RECOVERY SIMPLE`);
  await master.close();

  const db = await connect(DATABASE);
  await db.request().batch(fs.readFileSync(path.join(__dirname, 'mssql/07_pharma_schema.sql'), 'utf8'));
  const columns = (await db.request().query(
    `SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS ORDER BY TABLE_NAME, ORDINAL_POSITION`
  )).recordset;

  const t = tables();
  const expected = {};
  for (const [name, rows] of t.list) {
    const cols = columns.filter((c) => c.TABLE_NAME === name);
    const s = { rows: 0, net: 0 };
    let chunk = [];
    const flush = async () => {
      if (!chunk.length) return;
      const table = new sql.Table(`dbo.${name}`);
      table.create = false;
      for (const c of cols) table.columns.add(c.COLUMN_NAME, sqlType(sql, c), { nullable: true });
      for (const row of chunk) table.rows.add(...cols.map((c) => row[c.COLUMN_NAME] ?? null));
      await db.request().bulk(table);
      chunk = [];
    };
    const started = Date.now();
    for (const row of rows()) {
      const unknown = Object.keys(row).filter((k) => !cols.some((c) => c.COLUMN_NAME === k));
      if (unknown.length) throw new Error(`${name} has no column ${unknown.join(', ')}`);
      summarise(name, row, s);
      chunk.push(row);
      if (chunk.length === 5000) await flush();
    }
    await flush();
    expected[name] = s;
    console.log(`${name}: ${s.rows} rows in ${Math.round((Date.now() - started) / 1000)} s`);
  }

  // Check what landed against what was generated.
  let ok = true;
  for (const [name, s] of Object.entries(expected)) {
    const got = (await db.request().query(`SELECT COUNT(*) n FROM dbo.[${name}]`)).recordset[0].n;
    if (got !== s.rows) {
      ok = false;
      console.error(`${name}: expected ${s.rows} rows, found ${got}`);
    }
  }
  const sums = (await db.request().query(`SELECT
    (SELECT SUM(SaleValue - ReturnValue) FROM dbo.InvoiceWiseData) invoice_net,
    (SELECT SUM(DerivedSaleValues) FROM dbo.FieldForceSales) fieldforce_net`)).recordset[0];
  if (Math.abs(sums.invoice_net - sums.fieldforce_net) > 1 || Math.abs(sums.invoice_net - expected.InvoiceWiseData.net) > 1) {
    ok = false;
    console.error('Net sales do not reconcile', sums, expected.InvoiceWiseData.net);
  }
  console.log(`Net sales PKR ${Math.round(sums.invoice_net).toLocaleString('en-US')} in invoices and in field force achievement`);
  await db.close();
  if (!ok) process.exit(1);
  console.log(`${DATABASE} loaded and checked.`);
}

function stats() {
  const t = tables();
  for (const [name, rows] of t.list) {
    const s = { rows: 0, net: 0 };
    for (const row of rows()) summarise(name, row, s);
    console.log(`${name.padEnd(16)} ${String(s.rows).padStart(8)} rows${s.net ? `  PKR ${Math.round(s.net).toLocaleString('en-US')}` : ''}`);
  }
}

if (require.main === module) {
  require('../api/node_modules/dotenv').config({ path: path.join(__dirname, '../api/.env') });
  const args = process.argv.slice(2);
  const on = args[args.indexOf('--on') + 1];
  if (args[0] === 'stats') stats();
  else if (args[0] === 'load' && on && on === process.env.DB_HOST) {
    load().catch((err) => {
      console.error(err);
      process.exit(1);
    });
  } else if (args[0] === 'load') {
    console.error(`load would write ${DATABASE} on ${process.env.DB_HOST}. Add --on ${process.env.DB_HOST} to confirm.`);
    process.exit(1);
  } else {
    console.error('usage: node init/pharma_seed.js stats | load --on <host>');
    process.exit(1);
  }
}

module.exports = { tables, buildMaster, invoiceDate, monthKey, MONTHS, DATABASE };

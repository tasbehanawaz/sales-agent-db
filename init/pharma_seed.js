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
    normal: () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()),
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

const MALE = ['Ahmed', 'Ali', 'Usman', 'Bilal', 'Hamza', 'Imran', 'Kamran', 'Faisal', 'Asad', 'Saad', 'Zeeshan', 'Adnan', 'Fahad', 'Junaid', 'Omer', 'Waqas', 'Shahid', 'Tariq', 'Nadeem', 'Rizwan', 'Salman', 'Haris', 'Danish', 'Arslan', 'Noman', 'Atif', 'Yasir', 'Khurram', 'Sohail', 'Farhan', 'Talha', 'Hassan', 'Hussain', 'Zubair', 'Kashif', 'Naveed', 'Qasim', 'Raheel', 'Shoaib', 'Umair', 'Abdullah', 'Ammar', 'Awais', 'Babar', 'Ehsan', 'Ejaz', 'Fawad', 'Ghulam Abbas', 'Haider', 'Ibrahim', 'Iftikhar', 'Irfan', 'Jamil', 'Jawad', 'Khalid', 'Mansoor', 'Masood', 'Mubashir', 'Mudassar', 'Muneeb', 'Nasir', 'Nauman', 'Obaid', 'Owais', 'Rashid', 'Sajid', 'Saqib', 'Shahbaz', 'Shakeel', 'Sharjeel', 'Tahir', 'Taimoor', 'Usama', 'Waheed', 'Waleed', 'Wasim', 'Zafar', 'Zahid', 'Zain', 'Aamir', 'Akbar', 'Anwar', 'Arif', 'Azhar', 'Bashir', 'Muhammad Ali', 'Abdul Rehman', 'Furqan', 'Hammad', 'Moiz'];
const FEMALE = ['Ayesha', 'Fatima', 'Sana', 'Hina', 'Maria', 'Amna', 'Sadia', 'Rabia', 'Mehwish', 'Nida', 'Saima', 'Zainab', 'Iqra', 'Kiran', 'Asma', 'Farah', 'Sobia', 'Uzma', 'Bushra', 'Mahnoor', 'Aliya', 'Ambreen', 'Anam', 'Areeba', 'Arooj', 'Fizza', 'Hafsa', 'Hira', 'Javeria', 'Khadija', 'Laiba', 'Madiha', 'Maham', 'Maryam', 'Misbah', 'Nadia', 'Naila', 'Nazia', 'Rida', 'Rubina', 'Saba', 'Sadaf', 'Samina', 'Shazia', 'Sidra', 'Sumaira', 'Tahira', 'Tayyaba', 'Unaiza', 'Yusra'];
const LAST = ['Khan', 'Ahmed', 'Malik', 'Butt', 'Qureshi', 'Chaudhry', 'Sheikh', 'Siddiqui', 'Raza', 'Hussain', 'Iqbal', 'Abbasi', 'Mirza', 'Javed', 'Aslam', 'Akhtar', 'Baig', 'Rana', 'Shah', 'Bhatti', 'Awan', 'Gill', 'Hashmi', 'Zaidi', 'Rizvi', 'Memon', 'Baloch', 'Khattak', 'Yousafzai', 'Niazi', 'Cheema', 'Warraich', 'Ansari', 'Farooqi', 'Kazmi', 'Bajwa', 'Durrani', 'Afridi', 'Lodhi', 'Tiwana', 'Gondal', 'Jatoi', 'Soomro', 'Bukhari', 'Gilani', 'Naqvi', 'Jafri', 'Abbas', 'Haider', 'Nawaz', 'Saleem', 'Rafiq', 'Anjum', 'Mughal', 'Rajput', 'Arain', 'Dogar', 'Khokhar', 'Sandhu', 'Virk', 'Sial', 'Leghari', 'Mazari', 'Talpur', 'Junejo', 'Kalhoro', 'Chandio', 'Panhwar', 'Magsi', 'Jamali', 'Achakzai', 'Kakar', 'Marwat', 'Wazir', 'Bangash', 'Orakzai', 'Paracha', 'Sethi', 'Chughtai', 'Usmani'];

// [town, weight]: weight sets bricks, pharmacies and how many MIROs a team puts there.
const GEO = [
  { zone: 'North', region: 'Islamabad', towns: [['Islamabad', 2], ['Rawalpindi', 2], ['Jhelum', 1], ['Attock', 1]] },
  { zone: 'North', region: 'Peshawar', towns: [['Peshawar', 2], ['Mardan', 1], ['Abbottabad', 1], ['Swat', 1]] },
  { zone: 'Central', region: 'Lahore', towns: [['Lahore East', 3], ['Lahore West', 2], ['Sheikhupura', 1], ['Kasur', 1]] },
  { zone: 'Central', region: 'Gujranwala', towns: [['Gujranwala', 2], ['Sialkot', 1], ['Gujrat', 1]] },
  { zone: 'Central', region: 'Faisalabad', towns: [['Faisalabad', 2], ['Sargodha', 1], ['Jhang', 1]] },
  { zone: 'Central', region: 'Multan', towns: [['Multan', 2], ['Bahawalpur', 1], ['Sahiwal', 1], ['Dera Ghazi Khan', 1]] },
  { zone: 'South', region: 'Karachi', towns: [['Karachi East', 3], ['Karachi West', 2], ['Karachi Central', 3], ['Karachi South', 2]] },
  { zone: 'South', region: 'Hyderabad', towns: [['Hyderabad', 2], ['Sukkur', 1], ['Larkana', 1], ['Nawabshah', 1]] },
  { zone: 'South', region: 'Quetta', towns: [['Quetta', 1], ['Turbat', 1]] },
];
const ZONE_HUB = { North: 'Islamabad', Central: 'Lahore', South: 'Karachi' };
// Neighbourhoods per city, so bricks carry the places people know. Other towns use COMMON_AREAS.
const CITY_AREAS = {
  Karachi: ['Saddar', 'Clifton', 'Defence', 'Gulshan-e-Iqbal', 'Gulistan-e-Jauhar', 'North Nazimabad', 'Nazimabad', 'Federal B Area', 'PECHS', 'Tariq Road', 'Korangi', 'Landhi', 'Malir', 'Shah Faisal Colony', 'Orangi Town', 'Baldia Town', 'SITE Area', 'Lyari', 'Kharadar', 'Garden East', 'Liaquatabad', 'North Karachi', 'New Karachi', 'Surjani Town', 'Gulberg Town', 'Bahadurabad', 'Model Colony', 'Keamari', 'Soldier Bazaar', 'Jamshed Road'],
  Lahore: ['Gulberg', 'Model Town', 'Johar Town', 'Iqbal Town', 'Garden Town', 'Faisal Town', 'Shadman', 'Samanabad', 'DHA Phase 5', 'Cantt', 'Township', 'Wapda Town', 'Valencia', 'Bahria Town', 'Shahdara', 'Mughalpura', 'Baghbanpura', 'Ichhra', 'Anarkali', 'Mozang', 'Raiwind Road', 'Thokar Niaz Baig', 'Harbanspura', 'Walton', 'Green Town', 'Sabzazar', 'Gulshan-e-Ravi', 'Krishan Nagar'],
  Islamabad: ['Blue Area', 'F-6 Markaz', 'F-7 Markaz', 'F-8 Markaz', 'F-10 Markaz', 'F-11 Markaz', 'G-6', 'G-9 Markaz', 'G-10', 'G-11', 'I-8 Markaz', 'I-10', 'E-11', 'Bahria Enclave', 'Bani Gala', 'Tarnol', 'Barakahu'],
  Rawalpindi: ['Saddar', 'Raja Bazaar', 'Committee Chowk', 'Satellite Town', 'Chaklala', 'Westridge', 'Peshawar Road', 'Murree Road', 'Adyala Road', 'Dhok Kala Khan', 'Commercial Market', 'Tench Bhata', 'Gawalmandi'],
  Peshawar: ['Saddar', 'Hayatabad', 'University Town', 'Qissa Khwani', 'Board Bazaar', 'Gulbahar', 'Ring Road', 'Dalazak Road', 'Warsak Road', 'Charsadda Road', 'Faqirabad', 'Tehkal'],
  Faisalabad: ['D Ground', 'Peoples Colony', 'Madina Town', 'Susan Road', 'Jinnah Colony', 'Ghulam Muhammad Abad', 'Samanabad', 'Clock Tower', 'Jaranwala Road', 'Satiana Road', 'Millat Town', 'Kohinoor City'],
  Multan: ['Cantt', 'Gulgasht Colony', 'Shah Rukn-e-Alam', 'Bosan Road', 'Hussain Agahi', 'Mumtazabad', 'Nishtar Road', 'Shujabad Road', 'Wapda Town', 'Chungi No 9', 'New Multan'],
  Hyderabad: ['Latifabad', 'Qasimabad', 'Saddar', 'Hirabad', 'Paretabad', 'Citizen Colony', 'Auto Bhan Road', 'Hala Naka', 'Tilak Incline'],
  Gujranwala: ['Satellite Town', 'Model Town', 'Peoples Colony', 'GT Road', 'Sialkoti Gate', 'Wapda Town', 'Garden Town', 'Rahwali'],
  Quetta: ['Jinnah Road', 'Satellite Town', 'Samungli Road', 'Sariab Road', 'Brewery Road', 'Cantt', 'Shahbaz Town', 'Zarghoon Road'],
};
const COMMON_AREAS = ['Saddar', 'Cantt', 'Main Bazaar', 'Civil Lines', 'Model Town', 'Satellite Town', 'Railway Road', 'Hospital Road', 'College Road', 'Kutchery Road', 'GT Road', 'Circular Road', 'Station Road', 'City Centre', 'Peoples Colony', 'Officers Colony', 'Gulshan Colony', 'Allama Iqbal Road', 'Jinnah Road', 'Liaquat Bazaar', 'Islampura', 'Ghalla Mandi', 'Chowk Bazaar', 'Medical Colony', 'Housing Colony', 'Farooq Colony', 'Eidgah Road', 'Canal Road', 'Bypass Road', 'New City'];

const DBUS = [
  { code: 'DBU1', name: 'Specialty Care' },
  { code: 'DBU2', name: 'Primary Care' },
  { code: 'DBU3', name: 'Consumer Health' },
];
// specialties: [name, weight]. forms repeat to weight them.
const TEAMS = [
  { code: 'CM', name: 'Cardiometabolic', dbu: 'DBU1', division: 'Pharma', forms: ['Tab', 'Tab', 'Tab', 'Cap'],
    specialties: [['Cardiologist', 3], ['Physician', 4], ['Endocrinologist', 2], ['Diabetologist', 2], ['GP', 4], ['Nephrologist', 1], ['Family Physician', 2]],
    brands: ['Cardivex', 'Lipozen', 'Glucora', 'Atenix', 'Rosuvel', 'Metforal', 'Telmora', 'Amlopin', 'Clopirex', 'Sitagra'] },
  { code: 'NS', name: 'Neuroscience', dbu: 'DBU1', division: 'Pharma', forms: ['Tab', 'Tab', 'Cap', 'Drops'],
    specialties: [['Neurologist', 3], ['Psychiatrist', 3], ['Physician', 3], ['GP', 3], ['Neurosurgeon', 1], ['Family Physician', 1]],
    brands: ['Neurolin', 'Serenox', 'Epitam', 'Calmora', 'Mentiva', 'Duloxa', 'Pregaba', 'Sertrin', 'Quetiva'] },
  { code: 'GC', name: 'Gastro Care', dbu: 'DBU2', division: 'Pharma', forms: ['Tab', 'Cap', 'Syp', 'Sachet', 'Inj'],
    specialties: [['Gastroenterologist', 3], ['Physician', 3], ['GP', 4], ['Paediatrician', 3], ['Hepatologist', 1], ['General Surgeon', 1]],
    brands: ['Gastrozol', 'Lansiva', 'Digestra', 'Motilex', 'Probiora', 'Esomex', 'Hepatone', 'Rifaxa', 'Ondansa'] },
  { code: 'AI', name: 'Anti Infective', dbu: 'DBU2', division: 'Pharma', forms: ['Tab', 'Cap', 'Syp', 'Inj', 'Drops'],
    specialties: [['Physician', 4], ['GP', 5], ['ENT Specialist', 2], ['Paediatrician', 3], ['Urologist', 1], ['Chest Specialist', 1], ['General Surgeon', 1]],
    brands: ['Azitrex', 'Cefora', 'Levoxin', 'Amoxila', 'Fluconil', 'Clariva', 'Cefixa', 'Moxiflo', 'Metrozen', 'Doxicil'] },
  { code: 'PR', name: 'Pain & Respiratory', dbu: 'DBU2', division: 'Pharma', forms: ['Tab', 'Syp', 'Inj', 'Cream', 'Gel', 'Inhaler'],
    specialties: [['Orthopaedic Surgeon', 3], ['Pulmonologist', 2], ['Rheumatologist', 1], ['GP', 4], ['Physician', 3], ['Chest Specialist', 1]],
    brands: ['Arthrozen', 'Painex', 'Brethol', 'Montera', 'Ibuflam', 'Diclora', 'Celecora', 'Tramex', 'Salbuvent', 'Budesa'] },
  { code: 'CH', name: 'Consumer Health', dbu: 'DBU3', division: 'Consumer', forms: ['Tab', 'Syp', 'Sachet', 'Cream', 'Drops'],
    specialties: [['GP', 4], ['Gynaecologist', 3], ['Dermatologist', 2], ['Paediatrician', 3], ['Family Physician', 2], ['Nutritionist', 1]],
    brands: ['Vitaboost', 'Calcira', 'Ferovit', 'Zincola', 'Dermasoft', 'Omegaplus', 'Kidzvit', 'Glowderm', 'Hydrasol', 'Multivita'] },
];
const FORMS = {
  Tab: { type: 'Tablet', uom: 'Pack', price: [90, 1600], perCase: [100, 120, 150, 200], life: [24, 30, 36],
    name: (b, r) => `${b} ${r.pick(['2.5mg', '5mg', '10mg', '20mg', '25mg', '40mg', '50mg', '75mg', '100mg', '250mg', '400mg', '500mg', '625mg', '1g'])} Tab ${r.pick(['10s', '14s', '20s', '28s', '30s', '100s'])}` },
  Cap: { type: 'Capsule', uom: 'Pack', price: [150, 1800], perCase: [100, 120, 150], life: [24, 36],
    name: (b, r) => `${b} ${r.pick(['20mg', '40mg', '75mg', '150mg', '200mg', '300mg'])} Cap ${r.pick(['7s', '14s', '20s', '30s'])}` },
  Syp: { type: 'Syrup', uom: 'Bottle', price: [95, 520], perCase: [24, 36, 48], life: [18, 24],
    name: (b, r) => `${b} ${r.pick(['Syp', 'Susp', 'DS Susp'])} ${r.pick(['60ml', '90ml', '100ml', '120ml', '450ml'])}` },
  Inj: { type: 'Injection', uom: 'Vial', price: [220, 3500], perCase: [50, 100], life: [18, 24, 36],
    name: (b, r) => `${b} ${r.pick(['250mg', '500mg', '1g', '2g', '40mg/2ml', '75mg/3ml'])} Inj ${r.pick(['1s', '5s', '10s'])}` },
  Cream: { type: 'Cream', uom: 'Tube', price: [110, 750], perCase: [48, 72, 96], life: [24, 30],
    name: (b, r) => `${b} ${r.pick(['Cream', 'Ointment'])} ${r.pick(['10g', '15g', '20g', '30g', '50g'])}` },
  Sachet: { type: 'Sachet', uom: 'Box', price: [150, 950], perCase: [100, 200], life: [18, 24],
    name: (b, r) => `${b} ${r.pick(['Sachet', 'Granules'])} ${r.pick(['10s', '20s', '30s'])}` },
  Drops: { type: 'Drops', uom: 'Bottle', price: [120, 480], perCase: [100, 200], life: [18, 24],
    name: (b, r) => `${b} ${r.pick(['Oral Drops', 'Eye Drops', 'Ear Drops', 'Drops'])} ${r.pick(['10ml', '15ml', '30ml'])}` },
  Gel: { type: 'Gel', uom: 'Tube', price: [180, 700], perCase: [48, 72], life: [24, 30],
    name: (b, r) => `${b} Gel ${r.pick(['20g', '30g', '50g'])}` },
  Inhaler: { type: 'Inhaler', uom: 'Inhaler', price: [450, 2400], perCase: [50, 60], life: [24],
    name: (b, r) => `${b} ${r.pick(['100mcg', '200mcg', '250mcg'])} Inhaler 200 Doses` },
};
const ELMG_WEIGHT = { Giant: 6, Mega: 3.5, Large: 2, Emerging: 1 };
const CUSTOMER_TYPES = [['Retail Pharmacy', 55], ['Chain Pharmacy', 14], ['Hospital Pharmacy', 11], ['Wholesale', 12], ['Clinic Dispensary', 8]];
const ORDER = {
  'Retail Pharmacy': { invoices: 1.6, lines: 4, units: [2, 18], discount: 0.12 },
  'Chain Pharmacy': { invoices: 2.4, lines: 6, units: [8, 40], discount: 0.35 },
  'Hospital Pharmacy': { invoices: 1.8, lines: 5, units: [10, 70], discount: 0.25 },
  Wholesale: { invoices: 2.2, lines: 8, units: [30, 180], discount: 0.55 },
  'Clinic Dispensary': { invoices: 1.0, lines: 3, units: [2, 12], discount: 0.05 },
};
const GRADES = {
  MIRO: ['G-03', 'Officer'], DSM: ['G-05', 'Assistant Manager'], SM: ['G-06', 'Manager'], FTM: ['G-07', 'Senior Manager'],
  RBM: ['G-07', 'Senior Manager'], PM: ['G-06', 'Manager'], BUM: ['G-08', 'General Manager'], GM: ['G-08', 'General Manager'],
  DBU: ['G-09', 'Director'], CCO: ['G-10', 'Chief Officer'], COO: ['G-10', 'Chief Officer'],
};
const OFFICE_GRADES = {
  Executive: 'G-02', 'Senior Executive': 'G-03', Officer: 'G-03', 'Assistant Manager': 'G-05', Manager: 'G-06', 'Senior Manager': 'G-07', 'Head of Department': 'G-08',
};
const HOSPITALS = ['Shifa', 'Al-Khidmat', 'City', 'National', 'Hayat', 'Fatima', 'Mercy', 'Doctors', 'Akram', 'Zainab', 'Saleem', 'Noor', 'Medicare', 'Family', 'Rehman', 'Sughra', 'Usman', 'Ibn-e-Sina', 'Al-Mustafa', 'Al-Hayat', 'Bismillah', 'Crescent', 'Anwar', 'Kausar', 'Mumtaz', 'Nasir', 'Rafay', 'Taj', 'Zubaida', 'Life Care', 'Prime Care', 'Medlife', 'Healthway', 'Sunrise', 'Green Crescent', 'Westwood', 'Eastside', 'Madina', 'Ittefaq', 'Farooq'];
const PRACTICE_KINDS = [['Private Clinic', 30], ['Hospital', 25], ['Teaching Hospital', 10], ['Medical Centre', 15], ['Polyclinic', 10], ['Nursing Home', 10]];
const QUALIFICATIONS = {
  GP: ['MBBS', 'MBBS', 'MBBS', 'MBBS, MCPS (Family Medicine)', 'MBBS, DFM', 'MBBS, MRCGP'],
  'Family Physician': ['MBBS, FCPS (Family Medicine)', 'MBBS, MRCGP', 'MBBS, MCPS (Family Medicine)'],
  Physician: ['MBBS, FCPS (Medicine)', 'MBBS, MRCP (UK)', 'MBBS, MD (Medicine)', 'MBBS, FCPS, FRCP'],
  surgeon: ['MBBS, FCPS (Surgery)', 'MBBS, FRCS', 'MBBS, MS', 'MBBS, FRCS (Edin)'],
  specialist: ['MBBS, FCPS', 'MBBS, MCPS', 'MBBS, MRCP (UK)', 'MBBS, MD', 'MBBS, Diplomate American Board', 'MBBS, FCPS, MRCP', 'MBBS, DCH', 'MBBS, PhD'],
  Nutritionist: ['BSc (Hons) Human Nutrition', 'MPhil Nutrition', 'MBBS, MSc Nutrition'],
};
const RETAIL_PREFIX = ['Al-Shifa', 'New', 'City', 'Madina', 'Fazal', 'Sehat', 'Care', 'Rehman', 'Noor', 'Life', 'Green', 'Model', 'Hayat', 'Royal', 'Friends', 'Ibn-e-Sina', 'Aziz', 'Karim', 'Usman', 'Al-Hamd', 'Al-Fazal', 'Al-Mustafa', 'Bismillah', 'Mashallah', 'Faisal', 'Ittefaq', 'Pak', 'Quaid', 'Iqbal', 'Al-Madina', 'Makkah', 'Haq', 'Saeed', 'Sadiq', 'Rafiq', 'Ghani', 'Anwar', 'Akbar', 'Hamza', 'Bilal', 'Zam Zam', 'Hilal', 'Khyber', 'Mehran', 'Ravi', 'Chenab', 'Indus', 'Fatima', 'Afzal', 'Ahsan', 'Sabir', 'Shaheen', 'Sitara', 'Crescent', 'Prime', 'Unique', 'Wellcare', 'Al-Karim', 'Jamal', 'Nadeem'];
const RETAIL_SUFFIX = ['Medical Store', 'Pharmacy', 'Chemist', 'Medicos', 'Medical Hall', 'Drug Store', 'Pharma', 'Medicine Centre', 'Chemists & Druggists', 'Medical Centre'];
const CHAINS = ['MediPlus', 'CureWell', 'HealthHub', 'Wellness Mart', 'Care Point', 'PharmaOne', 'LifeLine', 'Remedy Plus'];
const DIST_PREFIX = ['Al-Noor', 'Shifa', 'Madina', 'Crescent', 'Al-Rehman', 'Prime', 'Mehran', 'Indus', 'Khyber', 'United', 'Royal', 'Hilal', 'Faisal', 'Ittehad', 'Star', 'Paramount', 'Zam Zam', 'Green', 'National', 'Excel', 'Sitara', 'Iqra', 'Haq', 'Sadiq', 'Muslim', 'New Life', 'Medisure', 'Pharmalink', 'Healthline', 'Unicare', 'Allied', 'Frontier', 'Kohinoor', 'Jubilee', 'Ravi', 'Chenab', 'Margalla', 'Bolan', 'Sutlej', 'Kaghan', 'Mustafa', 'Hamdard Line', 'Liberty', 'Capital', 'Metro', 'Pioneer', 'Alpha', 'Orient'];
const DIST_SUFFIX = ['Distributors', 'Traders', 'Pharma Distribution', 'Enterprises', 'Associates', '& Co.', 'Agencies', 'Medical Distributors'];

const cityOf = (town) => town.replace(/ (East|West|Central|South|North)$/, '');
const code3 = (s) => s.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();
const round2 = (x) => Math.round(x * 100) / 100;
const PRICE_RISES = [Date.UTC(2025, 6, 1), Date.UTC(2026, 6, 1)];
// Trade price on a date: each product takes its own rise every July, as the regulator allows.
const tpAt = (p, at) => round2(p.tp0 * PRICE_RISES.reduce((f, d, i) => (at >= d ? f * (1 + p.rises[i]) : f), 1));

// ---------- master data ----------

function buildMaster() {
  const r = rngFor('master');
  const people = [];
  let nextEmp = 10001;
  const usedNames = new Set();
  const uniqueName = (female) => {
    for (let i = 0; ; i++) {
      const first = r.pick(female ? FEMALE : MALE);
      const last = r.pick(LAST);
      if (!usedNames.has(`${first} ${last}`) || i > 50) {
        usedNames.add(`${first} ${last}`);
        return { first, last };
      }
    }
  };
  const person = (fields) => {
    const female = r.chance(fields.femaleShare ?? 0.18);
    const { first, last } = uniqueName(female);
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
    const first = person({ role, position: code, appointed: Date.UTC(r.int(2008, 2024), r.int(0, 11), r.int(1, 28)) });
    if (r.chance(changeChance)) {
      const switchAt = Date.UTC(2025, 1, 1) + r.int(0, 600) * DAY;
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
  for (const g of GEO) {
    for (const [t, weight] of g.towns) {
      const suffix = t.includes(' ') ? t.split(' ').slice(1).map((w) => w[0]).join('') : '';
      let code = code3(t) + suffix;
      if (towns.some((x) => x.code === code)) code = (t[0] + t.slice(-2)).toUpperCase() + suffix;
      towns.push({ zone: g.zone, region: g.region, town: t, city: cityOf(t), weight, code });
    }
  }

  // Distributors: one per town, two in the bigger ones. Bricks: 3 + 2 x weight per town, each served
  // by one of the town's distributors. Each distributor returns more or less stock.
  const distributors = [];
  const usedDist = new Set();
  let nextDist = 3001;
  for (const t of towns) {
    t.distributors = [];
    for (let k = t.weight >= 2 ? 2 : 1; k > 0; k--) {
      let name;
      do name = `${r.pick(DIST_PREFIX)} ${r.pick(DIST_SUFFIX)}`;
      while (usedDist.has(name));
      usedDist.add(name);
      nextDist += r.int(3, 19);
      const d = { code: String(nextDist), erp: `ERP-${pad(r.int(400000, 499999), 6)}`, name: `${name} (${t.city})`, town: t, returnRate: r.float(0.01, 0.07), cover: r.float(0.4, 1.9) };
      t.distributors.push(d);
      distributors.push(d);
    }
  }
  const usedAreas = new Map();
  const bricks = [];
  for (const t of towns) {
    const pool = CITY_AREAS[t.city] || COMMON_AREAS;
    if (!usedAreas.has(t.city)) usedAreas.set(t.city, new Set());
    const used = usedAreas.get(t.city);
    const n = Math.min(3 + 2 * t.weight + r.int(-1, 1), pool.length - used.size);
    const areas = r.sample(pool.filter((a) => !used.has(a)), n);
    for (const [j, area] of areas.entries()) {
      used.add(area);
      bricks.push({ code: `${t.code}-B${pad(j + 1)}`, name: area, type: r.chance(0.65) ? 'Local' : 'Outstation', town: t, distributor: t.distributors[j % t.distributors.length], miros: {} });
    }
  }

  // Pharmacies: five to twelve per brick, of very different sizes.
  const pharmacies = [];
  const usedPharm = new Set();
  let nextCustomer = 700101;
  for (const b of bricks) {
    for (let k = r.int(5, 12); k > 0; k--) {
      nextCustomer += r.int(1, 7);
      const type = r.weighted(CUSTOMER_TYPES);
      let name;
      if (type === 'Chain Pharmacy') name = `${r.pick(CHAINS)} Pharmacy - ${b.name}`;
      else if (type === 'Hospital Pharmacy') name = `${r.pick(HOSPITALS)} ${r.pick(['Hospital', 'Medical Complex', 'Medical Centre'])} Pharmacy`;
      else if (type === 'Wholesale') name = `${r.pick(RETAIL_PREFIX)} ${r.pick(['Medicine Wholesale', 'Pharma Traders', 'Medical Agency', 'Drug House'])}`;
      else if (type === 'Clinic Dispensary') name = `Dr. ${r.pick(LAST)} Clinic Dispensary`;
      else name = `${r.pick(RETAIL_PREFIX)} ${r.pick(RETAIL_SUFFIX)}`;
      if (usedPharm.has(`${name}|${b.town.city}`)) name = `${name} ${b.name}`;
      usedPharm.add(`${name}|${b.town.city}`);
      pharmacies.push({
        code: String(nextCustomer),
        crmId: `CRM-${r.int(100000, 999999)}`,
        name, type, brick: b,
        size: Math.min(4, Math.max(0.2, Math.exp(0.6 * r.normal()))),
        address: `${r.pick(['Shop', 'Plot', 'House', 'Office', 'Unit'])} ${r.int(1, 480)}, ${r.pick(['Main Road', 'Street ' + r.int(1, 40), 'Block ' + String.fromCharCode(65 + r.int(0, 7)), 'Market', 'Chowk'])}, ${b.name}, ${b.town.city}`,
      });
    }
  }

  // Products: one to three SKUs per brand; per team one Giant, two Mega, three Large, the rest
  // Emerging. Each has its own price rises, growth or decline, and some launch during the period.
  const products = [];
  let nextProduct = 1100100;
  for (const team of TEAMS) {
    const ranks = ['Giant', 'Mega', 'Mega', 'Large', 'Large', 'Large'];
    for (const [i, brand] of r.sample(team.brands, team.brands.length).entries()) {
      const elmg = ranks[i] || 'Emerging';
      const used = new Set();
      for (let k = r.weighted([[1, 7], [2, 3], [3, 1]]); k > 0; k--) {
        const form = r.pick(team.forms);
        const f = FORMS[form];
        let name;
        do name = f.name(brand, r);
        while (used.has(name));
        used.add(name);
        nextProduct += r.int(3, 41);
        const launch = elmg === 'Emerging' && r.chance(0.3) ? r.int(3, 17) : 0;
        products.push({
          id: String(nextProduct), name, brand, elmg, team, form, type: f.type, uom: f.uom,
          tp0: round2(r.float(...f.price)), rises: PRICE_RISES.map(() => (r.chance(0.15) ? 0 : r.float(0.03, 0.16))),
          costRatio: r.float(0.35, 0.7), perCase: r.pick(f.perCase), lifeMonths: r.pick(f.life),
          trend: launch ? r.float(0.03, 0.08) : r.float(-0.03, 0.04), launch,
          org: team.code === 'CH' || r.chance(0.08) ? 'NEX Pharma' : 'CCL',
        });
      }
    }
  }

  // Batches: a new batch of every product every six to twelve weeks, of varying size.
  let nextBatch = 10001;
  for (const p of products) {
    p.batches = [];
    const first = p.launch ? MONTHS[p.launch] - r.int(45, 80) * DAY : Date.UTC(2024, 3, 1) + r.int(0, 60) * DAY;
    for (let at = first; at <= SNAPSHOT; at += r.int(40, 85) * DAY) {
      nextBatch += r.int(1, 6);
      const yy = pad(date(at).getUTCFullYear() % 100);
      p.batches.push({ no: `${p.form === 'Inj' ? 'S' : 'B'}${yy}${r.pick(['A', 'B', 'C', 'K', 'L'])}${nextBatch}`, mfg: at, exp: addMonths(at, p.lifeMonths), size: r.int(80, 1200) * 50 });
    }
  }
  // The batch in the market on a date: the newest made at least a month earlier.
  const batchAt = (p, at) => [...p.batches].reverse().find((b) => b.mfg <= at - 30 * DAY) || p.batches[0];

  // The organisation. Marketing runs per team and DBU; the sales line per team down to MIROs,
  // one to three per town by its size, each covering some of the town's bricks.
  const cco = person({ role: 'CCO', position: 'CCO', appointed: Date.UTC(2014, 3, 1) });
  const coo = person({ role: 'COO', position: 'COO', appointed: Date.UTC(2016, 6, 1) });
  const dbuPos = {};
  const gmPos = {};
  const rbmPos = {};
  const ftmPos = {};
  for (const d of DBUS) {
    dbuPos[d.code] = position('DBU', d.code, { dbu: d }, 0);
    gmPos[d.code] = position('GM', `GM-${d.code}`, { dbu: d }, 0.08);
    for (const zone of ['North', 'Central', 'South']) {
      rbmPos[`${d.code}|${zone}`] = position('RBM', `RBM-${d.code}-${zone[0]}`, { dbu: d, zone }, 0.12);
      ftmPos[`${d.code}|${zone}`] = position('FTM', `FTM-${d.code}-${zone[0]}`, { dbu: d, zone }, 0.15);
    }
  }
  const bumPos = {};
  const pmPos = {};
  const smPos = {};
  const dsmPos = {};
  const miros = [];
  for (const team of TEAMS) {
    bumPos[team.code] = position('BUM', `BUM-${team.code}`, { team }, 0.08);
    pmPos[team.code] = position('PM', `PM-${team.code}`, { team }, 0.2);
    for (const zone of ['North', 'Central', 'South']) smPos[`${team.code}|${zone}`] = position('SM', `SM-${team.code}-${zone[0]}`, { team, zone }, 0.12);
    for (const g of GEO) {
      const town = towns.find((t) => t.town === g.towns[0][0]);
      dsmPos[`${team.code}|${g.region}`] = position('DSM', `DSM-${team.code}-${code3(g.region)}`, { team, zone: g.zone, region: g.region, town }, 0.15);
    }
    for (const t of towns) {
      const n = team.code === 'CH' ? 1 : Math.min(2, t.weight);
      const townBricks = bricks.filter((b) => b.town === t);
      for (let k = 0; k < n; k++) {
        const pos = position('MIRO', `${team.code}-${t.code}-${pad(k + 1)}`, { team, zone: t.zone, region: t.region, town: t, bricks: townBricks.filter((_, j) => j % n === k) }, r.float(0.08, 0.25));
        for (const b of pos.bricks) b.miros[team.code] = pos;
        miros.push(pos);
      }
    }
  }
  const dbuOf = (team) => DBUS.find((d) => d.code === team.dbu);

  /** The MIRO and everyone above them, on a date. */
  function chain(miro, at) {
    const team = miro.team;
    const dbu = dbuOf(team);
    const get = (pos) => ({ emp: holder(pos, at), pos });
    return {
      DBU: get(dbuPos[dbu.code]), GM: get(gmPos[dbu.code]), BUM: get(bumPos[team.code]), PMM: get(pmPos[team.code]),
      RBM: get(rbmPos[`${dbu.code}|${miro.zone}`]), FTM: get(ftmPos[`${dbu.code}|${miro.zone}`]),
      SM: get(smPos[`${team.code}|${miro.zone}`]), DSM: get(dsmPos[`${team.code}|${miro.region}`]),
      MIRO: get(miro),
    };
  }

  // Doctors: 10 to 18 per MIRO, in the specialties the team calls on.
  const doctors = [];
  const usedDoctors = new Set();
  let nextDoctor = 200101;
  for (const pos of miros) {
    for (let k = r.int(10, 18); k > 0; k--) {
      const female = r.chance(0.32);
      const specialty = r.weighted(pos.team.specialties);
      const kind = r.weighted(PRACTICE_KINDS);
      const grade = r.weighted(kind === 'Teaching Hospital' ? [['A', 45], ['B', 40], ['C', 15]] : [['A', 18], ['B', 42], ['C', 40]]);
      const brick = r.pick(pos.bricks);
      let first;
      let last;
      do {
        first = r.pick(female ? FEMALE : MALE);
        last = r.pick(LAST);
      } while (usedDoctors.has(`${first} ${last}`) && usedDoctors.size < 9000);
      usedDoctors.add(`${first} ${last}`);
      const qualifications = QUALIFICATIONS[specialty] || QUALIFICATIONS[/Surgeon/.test(specialty) ? 'surgeon' : 'specialist'];
      let practice;
      if (kind === 'Private Clinic') practice = r.pick([`Dr. ${last} Clinic`, `${last} Clinic`, `${brick.name} Clinic`, `${first} ${specialty === 'Paediatrician' ? 'Child Care' : 'Health'} Clinic`]);
      else if (kind === 'Teaching Hospital') practice = `${r.pick(HOSPITALS)} Teaching Hospital ${brick.town.city}`;
      else practice = `${r.pick(HOSPITALS)} ${kind}${r.chance(0.4) ? `, ${brick.name}` : ''}`;
      nextDoctor += r.int(1, 9);
      doctors.push({
        id: `DR${nextDoctor}`, name: `Dr. ${first} ${last}`, gender: female ? 'Female' : 'Male', specialty, grade,
        qualification: r.pick(qualifications),
        frequency: { A: 4, B: r.pick([2, 3]), C: r.pick([1, 1, 2]) }[grade], location: kind, brick, territory: pos, practice,
        address: `${r.pick(['Room', 'Suite', 'Plot', 'House', 'Floor'])} ${r.int(1, 320)}, ${practice}, ${brick.name}, ${brick.town.city}`,
      });
    }
  }

  // Head office, regional office and plant staff, so HRMS is more than the field force.
  const OFFICE = [
    ['Marketing', 'Product Management', 'Head Office', 'Karachi', 10], ['Marketing', 'Digital Marketing', 'Head Office', 'Karachi', 4],
    ['Medical', 'Medical Affairs', 'Head Office', 'Karachi', 6], ['Medical', 'Pharmacovigilance', 'Head Office', 'Karachi', 3],
    ['Regulatory Affairs', 'Registrations', 'Regional Office', 'Islamabad', 5], ['Supply Chain', 'Distribution', 'Regional Office', 'Lahore', 6],
    ['Supply Chain', 'Demand Planning', 'Head Office', 'Karachi', 4], ['Supply Chain', 'Warehouse', 'Plant', 'Karachi', 12],
    ['Procurement', 'Sourcing', 'Plant', 'Karachi', 5], ['Finance', 'Accounts', 'Head Office', 'Karachi', 8],
    ['Finance', 'Treasury', 'Head Office', 'Karachi', 3], ['Finance', 'Sales Accounting', 'Regional Office', 'Lahore', 4],
    ['Human Resources', 'People Operations', 'Head Office', 'Karachi', 5], ['Human Resources', 'Talent Acquisition', 'Regional Office', 'Lahore', 3],
    ['Quality', 'Quality Assurance', 'Plant', 'Karachi', 9], ['Quality', 'Quality Control', 'Plant', 'Lahore', 8],
    ['Production', 'Manufacturing', 'Plant', 'Karachi', 14], ['Production', 'Packaging', 'Plant', 'Lahore', 10],
    ['Engineering', 'Maintenance', 'Plant', 'Karachi', 7], ['Information Technology', 'Business Systems', 'Head Office', 'Karachi', 6],
    ['Legal', 'Corporate Legal', 'Head Office', 'Karachi', 2], ['Administration', 'Facilities', 'Regional Office', 'Islamabad', 4],
    ['Sales Operations', 'Sales Excellence', 'Head Office', 'Karachi', 5],
  ];
  for (const [department, subdepartment, place, city, n] of OFFICE) {
    for (let k = 0; k < n; k++) {
      const p = person({ role: 'Office', department, subdepartment, place, city, appointed: Date.UTC(r.int(2006, 2026), r.int(0, 11), r.int(1, 28)), femaleShare: 0.38 });
      if (p.appointed > SNAPSHOT - 45 * DAY) p.appointed -= r.int(200, 900) * DAY;
      p.designation = r.weighted([['Executive', 4], ['Senior Executive', 3], ['Officer', 3], ['Assistant Manager', 2], ['Manager', 1.5], ['Senior Manager', 0.6], ['Head of Department', 0.3]]);
      if (r.chance(0.1)) {
        p.status = 'Resigned';
        p.resigned = Math.max(p.appointed + 90 * DAY, Date.UTC(2025, 0, 1) + r.int(0, 690) * DAY);
      }
    }
  }

  return { people, positions, towns, distributors, bricks, pharmacies, products, doctors, chain, holder, batchAt, miros, dsmPos, smPos, cco, coo, dbuOf };
}

// ---------- tables ----------

function hrmsRows(m) {
  const r = rngFor('hrms');
  const posByCode = new Map(m.positions.map((p) => [p.code, p]));
  return m.people.map((p) => {
    const office = p.role === 'Office';
    const executive = ['CCO', 'COO'].includes(p.role);
    const pos = posByCode.get(p.position);
    const team = pos && pos.team;
    const marketing = ['PM', 'BUM'].includes(p.role);
    const headOffice = executive || ['PM', 'BUM', 'GM', 'DBU'].includes(p.role);
    const handle = `${p.first}.${p.last}`.toLowerCase().replace(/[^a-z.]/g, '');
    const city = office ? p.city : headOffice ? 'Karachi' : pos.town ? pos.town.city : ZONE_HUB[pos.zone];
    return {
      emp_id: p.id,
      emp_name: p.name,
      appt_date: date(p.appointed),
      confirm_date: date(addMonths(p.appointed, r.pick([3, 6, 6, 6, 12]))),
      emp_grade_code: office ? OFFICE_GRADES[p.designation] : GRADES[p.role][0],
      emp_grade: office ? p.designation : GRADES[p.role][1],
      emp_division: office || executive ? 'Corporate' : team ? team.division : pos.dbu.code === 'DBU3' ? 'Consumer' : 'Pharma',
      emp_department: office ? p.department : executive ? 'Executive Management' : marketing ? 'Marketing' : 'Sales',
      emp_subdepartment: office ? p.subdepartment : executive ? 'Leadership' : marketing ? 'Product Management' : p.role === 'FTM' ? 'Field Training' : ['GM', 'DBU', 'RBM'].includes(p.role) ? 'Business Unit Management' : 'Field Force',
      emp_unit: team ? team.name : pos && pos.dbu ? pos.dbu.name : office ? p.subdepartment : 'Executive Office',
      emp_locationcategory: office ? p.place : headOffice ? 'Head Office' : 'Field',
      emp_locationsubcategory: office
        ? { 'Head Office': 'Corporate Office', 'Regional Office': `${p.city} Regional Office`, Plant: p.city === 'Karachi' ? 'Korangi Plant' : 'Sundar Plant' }[p.place]
        : headOffice ? 'Corporate Office' : `${pos.zone} Zone`,
      emp_location: city,
      emp_designation: office ? `${p.designation}${p.designation === 'Head of Department' ? ` - ${p.subdepartment}` : ''}` : p.role,
      emp_officialemailaddress: `${handle}${r.chance(0.3) ? p.id % 100 : ''}@example.com`,
      emp_personalemailaddress: `${handle.replace('.', r.pick(['', '.', '_']))}${r.int(1, 99)}@${r.pick(['example.net', 'example.org'])}`,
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

// Winter lifts anti-infectives and respiratory, summer lifts gastro, Ramadan dips everything a little.
// Each product grows or declines at its own rate from launch, and each team does better in some towns.
function demand(p, monthIndex, local) {
  const mo = date(MONTHS[monthIndex]).getUTCMonth();
  const winter = [11, 0, 1].includes(mo);
  const summer = [5, 6, 7].includes(mo);
  const season = { AI: winter ? 1.3 : summer ? 0.85 : 1, PR: winter ? 1.2 : 1, GC: summer ? 1.2 : 1, CH: [3, 4].includes(mo) ? 1.1 : 1 }[p.team.code] || 1;
  const ramadan = MONTHS[monthIndex] === Date.UTC(2025, 2, 1) || MONTHS[monthIndex] === Date.UTC(2026, 1, 1) ? 0.9 : 1;
  const ramp = p.launch ? Math.min(1, 0.25 + 0.15 * (monthIndex - p.launch)) : 1;
  return season * ramadan * ramp * (1 + p.trend) ** (monthIndex - p.launch) * local;
}

/**
 * Invoice lines, generated month by month. totals collects net sales per MIRO territory,
 * product, pharmacy type and month (for FieldForceSales) and per distributor, product and
 * month (for SecondaryStock).
 */
function* invoiceRows(m, totals) {
  const r = rngFor('invoices');
  const local = new Map();
  for (const t of m.towns) for (const team of TEAMS) local.set(`${t.town}|${team.code}`, r.float(0.75, 1.3));
  const seq = new Map();
  for (const [mi, month] of MONTHS.entries()) {
    const days = workingDays(month);
    const mk = monthKey(month);
    const onSale = m.products.filter((p) => mi >= p.launch);
    const weightsFor = (type) => onSale.map((p) => [p, ELMG_WEIGHT[p.elmg]
      * (type === 'Hospital Pharmacy' && (p.form === 'Inj' || p.team.code === 'AI') ? 2.5 : 1)
      * (['Retail Pharmacy', 'Chain Pharmacy'].includes(type) && p.team.code === 'CH' ? 1.6 : 1)]);
    const weights = Object.fromEntries(Object.keys(ORDER).map((t) => [t, weightsFor(t)]));
    for (const ph of m.pharmacies) {
      const order = ORDER[ph.type];
      const dist = ph.brick.distributor;
      for (let n = r.poisson(order.invoices * Math.sqrt(ph.size)); n > 0; n--) {
        const at = r.pick(days);
        const isReturn = r.chance(dist.returnRate);
        const s = (seq.get(dist.code) || 0) + r.int(1, 3);
        seq.set(dist.code, s);
        const number = `${isReturn ? 'CRN' : 'INV'}-${dist.code}-${date(at).getUTCFullYear() % 100}${pad(s, 6)}`;
        const lines = isReturn ? r.int(1, 2) : r.int(1, order.lines);
        const chosen = new Set();
        for (let l = 0; l < lines; l++) {
          let p;
          do p = r.weighted(weights[ph.type]);
          while (chosen.has(p));
          chosen.add(p);
          const miro = ph.brick.miros[p.team.code];
          const c = m.chain(miro, at);
          const batch = m.batchAt(p, at);
          const tp = tpAt(p, at);
          let saleUnits = 0;
          let returnUnits = 0;
          let bonus = 0;
          let discount = 0;
          const base = r.int(...order.units) * ph.size * (0.5 + 0.12 * ELMG_WEIGHT[p.elmg]) * demand(p, mi, local.get(`${ph.brick.town.town}|${p.team.code}`));
          if (isReturn) returnUnits = Math.max(1, Math.round(base * r.float(0.05, 0.3)));
          else {
            saleUnits = Math.max(1, Math.round(base));
            if (r.chance(0.12)) bonus = Math.floor(saleUnits / r.pick([5, 10, 12]));
            if (r.chance(order.discount)) discount = round2(saleUnits * tp * r.float(0.01, 0.1));
          }
          const saleValue = round2(saleUnits * tp);
          const returnValue = round2(returnUnits * tp);

          const ff = `${miro.code}|${p.id}|${ph.type}|${mk}`;
          const acc = totals.ff.get(ff) || { units: 0, value: 0, retUnits: 0, retValue: 0 };
          acc.units += saleUnits;
          acc.value += saleValue;
          acc.retUnits += returnUnits;
          acc.retValue += returnValue;
          totals.ff.set(ff, acc);
          const st = `${dist.code}|${p.id}|${mk}`;
          totals.stock.set(st, (totals.stock.get(st) || 0) + saleUnits - returnUnits);

          const row = {};
          for (const role of ['DBU', 'GM', 'BUM', 'PMM', 'RBM', 'FTM', 'SM', 'DSM', 'MIRO']) {
            row[`${role}EmpCode`] = String(c[role].emp.id);
            row[`${role}Name`] = c[role].emp.name;
            row[`${role}TCode`] = c[role].pos.code;
          }
          const town = ph.brick.town;
          yield Object.assign(row, {
            Team: p.team.name, ZoneName: town.zone, RegionName: town.region, BasetownName: town.town,
            ProductReferenceId: p.id, ProductName: p.name, BrandName: p.brand, ELMG: p.elmg,
            DistributorCode: dist.code, DistributorName: dist.name,
            BrickCode: ph.brick.code, BrickName: ph.brick.name,
            CustomerCode: ph.code, ChemistName: ph.name, CustomerType: ph.type,
            InvoiceNumber: number, TransactionType: isReturn ? 'Sales Return' : 'Sales', BatchNumber: batch.no,
            TradePrice: tp, InvoiceDate: invoiceDate(at),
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
  // Some territories beat their targets and some miss, and every product has its own push:
  // targets are set on a performance the territory does not reach evenly.
  const performance = new Map(m.miros.map((pos) => [pos.code, r.float(0.72, 1.3)]));
  const push = new Map(m.products.map((p) => [p.id, r.float(0.85, 1.25)]));
  const keys = new Map();
  for (const key of totals.ff.keys()) {
    const [pos, product, type] = key.split('|');
    keys.set(`${pos}|${product}|${type}`, { pos, product, type });
  }
  for (const { pos: posCode, product: productId, type } of keys.values()) {
    const pos = posByCode.get(posCode);
    const p = productById.get(productId);
    const months = MONTHS.map((mo) => totals.ff.get(`${posCode}|${productId}|${type}|${monthKey(mo)}`));
    const live = MONTHS.length - p.launch;
    const baseline = months.reduce((s, a) => s + (a ? a.units - a.retUnits : 0), 0) / live;
    for (const [mi, month] of MONTHS.entries()) {
      if (mi < p.launch) continue;
      const a = months[mi] || { units: 0, value: 0, retUnits: 0, retValue: 0 };
      const mid = month + 14 * DAY;
      const c = m.chain(pos, mid);
      const shape = (1 + p.trend * 0.5) ** (mi - p.launch - live / 2);
      const targetUnits = Math.max(1, Math.round(baseline * shape * push.get(productId) * r.float(0.9, 1.15) / performance.get(posCode)));
      yield {
        ZoneName: pos.zone, RegionName: pos.region, BasetownName: pos.town.town,
        SMEmpCode: String(c.SM.emp.id), SMName: c.SM.emp.name, SMTCode: c.SM.pos.code,
        DSMEmpCode: String(c.DSM.emp.id), DSMName: c.DSM.emp.name, DSMTCode: c.DSM.pos.code,
        MIROEmpCode: String(c.MIRO.emp.id), MIROName: c.MIRO.emp.name, MIROTCode: c.MIRO.pos.code,
        Division: p.team.division, DBU: m.dbuOf(p.team).name, Team: p.team.name,
        BrandName: p.brand, ELMG: p.elmg, ProductReferenceId: p.id, ProductName: p.name,
        CustomerType: type, Month: monthKey(month),
        SaleUnits: a.units, SaleValue: round2(a.value),
        TargetUnits: targetUnits, TargetValues: round2(targetUnits * tpAt(p, mid)),
        DerivedSaleUnits: a.units - a.retUnits, DerivedSaleValues: round2(a.value - a.retValue),
      };
    }
  }
}

/** Closing stock at each distributor at every month end: weeks to two months of its sales. */
function* secondaryStockRows(m, totals) {
  const r = rngFor('secondarystock');
  for (const month of MONTHS) {
    const close = monthEnd(month);
    const mk = monthKey(month);
    for (const d of m.distributors) {
      for (const p of m.products) {
        const sold = totals.stock.get(`${d.code}|${p.id}|${mk}`) || 0;
        if (sold <= 0) continue;
        const units = r.chance(0.03) ? 0 : Math.max(1, Math.round(sold * d.cover * r.float(0.6, 1.4)));
        const batch = m.batchAt(p, close - r.int(0, 50) * DAY);
        yield {
          ClosingDate: date(close), Zone: d.town.zone, District: d.town.region, City: d.town.city,
          DistributorCode: d.code, 'Distributor ERP': d.erp, DistributorName: d.name,
          DBU: m.dbuOf(p.team).name, TeamName: p.team.name, BrandName: p.brand, ELMG: p.elmg,
          ERPID: p.id, ProductName: p.name, ProductType: p.type, Division: p.team.division,
          Batch: batch.no, ExpiryDate: date(batch.exp),
          StockUnits: units, StockValue: round2(units * tpAt(p, close)),
        };
      }
    }
  }
}

const SUBINVENTORIES = [
  ['PK', 'Pakistan', 'FG-KHI-01', 1, 1], ['PK', 'Pakistan', 'FG-LHR-02', 0.45, 0.35], ['PK', 'Pakistan', 'FG-ISB-03', 0.3, 0.2],
  ['PK', 'Pakistan', 'FG-MUL-04', 0.25, 0.15], ['PK', 'Pakistan', 'QRN-KHI-09', 0.06, 0.05],
];

/** Warehouse stock on the snapshot date, by lot and subinventory. */
function* finishedGoodsRows(m) {
  const r = rngFor('finishedgoods');
  for (const p of m.products) {
    for (const b of p.batches) {
      if (b.mfg > SNAPSHOT || b.exp <= SNAPSHOT) continue;
      const ageMonths = (SNAPSHOT - b.mfg) / (30.4 * DAY);
      let left;
      if (ageMonths < 2) left = r.float(0.7, 0.98);
      else if (ageMonths < 6) left = r.float(0.25, 0.7);
      else if (ageMonths < 12) left = r.chance(0.5) ? r.float(0.05, 0.3) : null;
      else left = r.chance(0.25) ? r.float(0.01, 0.12) : null;
      if (left == null) continue;
      const onHand = Math.round(b.size * left);
      const places = SUBINVENTORIES.filter(([, , , chance]) => r.chance(chance)).map(([id, country, sub, , w]) => [id, country, sub, w * r.float(0.6, 1.4)]);
      if (['AI', 'CH', 'GC'].includes(p.team.code) && r.chance(0.25)) places.push(['AF', 'Afghanistan', 'FG-EXP-AF', r.float(0.1, 0.3)]);
      const share = places.reduce((s, x) => s + x[3], 0);
      const lifeDays = Math.round((b.exp - b.mfg) / DAY);
      const remainingDays = Math.round((b.exp - SNAPSHOT) / DAY);
      for (const [countryId, country, sub, w] of places) {
        yield {
          organization_name: p.org, country_id: countryId, country, subinventory_code: sub,
          concatenated_segments: p.id, item_name: p.name, business_group: p.team.division,
          lot_number: b.no, uom: p.uom,
          batch_price: round2(tpAt(p, b.mfg) * p.costRatio), tp: tpAt(p, SNAPSHOT), unit_per_case: p.perCase,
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

const ACCOMPANY = ['SM', 'FTM', 'RBM', 'PM', 'BUM', 'GM', 'DBU'];
// Every Accompnied By column is filled: the companion's name on a joint call, otherwise this.
const SOLO = 'Not Accompanied';

/**
 * Calls. Each MIRO sees every doctor in the territory as often as the doctor's frequency asks,
 * plus unplanned calls and chemist calls, with their own habits: when they start, how often they
 * miss, how many evening clinics. DSMs and SMs make their own calls with the territory MIRO along.
 * Every column is filled. A doctor call names the pharmacy in the doctor's brick where the rep
 * checks the doctor's prescriptions; a chemist call names a doctor whose prescriptions that
 * pharmacy fills. A call that did not happen keeps its planned times, with duration 00:00:00.
 */
function* callRows(m) {
  const r = rngFor('calls');
  const byTerritory = new Map();
  for (const d of m.doctors) {
    if (!byTerritory.has(d.territory.code)) byTerritory.set(d.territory.code, []);
    byTerritory.get(d.territory.code).push(d);
  }
  const pharmaciesByBrick = new Map();
  for (const ph of m.pharmacies) {
    if (!pharmaciesByBrick.has(ph.brick.code)) pharmaciesByBrick.set(ph.brick.code, []);
    pharmaciesByBrick.get(ph.brick.code).push(ph);
  }
  const chemistOf = new Map(m.doctors.map((d) => [d.id, r.pick(pharmaciesByBrick.get(d.brick.code))]));
  const habits = new Map(m.miros.map((pos) => [pos.code, {
    happen: r.float(0.74, 0.96), unplanned: r.float(0.03, 0.22), evening: r.float(0.35, 0.8),
    morning: r.int(8 * 60 + 40, 10 * 60 + 20), afternoon: r.int(16 * 60, 18 * 60 + 20), chemists: r.float(0.3, 1.1),
    joint: r.float(0.1, 0.55), seniors: r.float(0.3, 2),
  }]));
  const managerHabits = new Map([...Object.values(m.dsmPos), ...Object.values(m.smPos)].map((pos) => [pos.code, { days: pos.role === 'DSM' ? r.float(0.4, 0.9) : r.float(0.15, 0.45), withMiro: r.float(0.5, 0.95) }]));
  const brandsOn = (team, at) => [...new Set(m.products.filter((p) => p.team === team && MONTHS[p.launch] <= at).map((p) => p.brand))];
  let callId = 5000001;
  const blank = Object.fromEntries(['MIRO', 'DSM', 'SM', 'FTM', 'RBM', 'PM', 'BUM', 'GM', 'DBU', 'CCO', 'COO'].map((k) => [`Accompnied By ${k}`, SOLO]));

  for (const month of MONTHS) {
    const days = workingDays(month);
    // [day, shift, actor role, actor position, territory, doctor | pharmacy, planned]
    const visits = [];
    for (const pos of m.miros) {
      const h = habits.get(pos.code);
      for (const d of byTerritory.get(pos.code)) {
        for (let k = 0; k < d.frequency; k++) visits.push([r.pick(days), r.chance(h.evening) ? 'Evening' : 'Morning', 'MIRO', pos, pos, d, true]);
        if (r.chance(h.unplanned)) visits.push([r.pick(days), r.chance(h.evening) ? 'Evening' : 'Morning', 'MIRO', pos, pos, d, false]);
      }
      const chemists = pos.bricks.flatMap((b) => pharmaciesByBrick.get(b.code));
      for (const day of days) for (let k = r.poisson(h.chemists); k > 0; k--) visits.push([day, 'Morning', 'MIRO', pos, pos, r.pick(chemists), r.chance(0.7)]);
    }
    for (const managerPos of [...Object.values(m.dsmPos), ...Object.values(m.smPos)]) {
      const mh = managerHabits.get(managerPos.code);
      const covered = m.miros.filter((p) => p.team === managerPos.team && (managerPos.role === 'DSM' ? p.region === managerPos.region : p.zone === managerPos.zone));
      for (const day of days) {
        if (!r.chance(mh.days)) continue;
        const territory = r.pick(covered);
        for (let k = r.int(1, 3); k > 0; k--) visits.push([day, r.chance(0.6) ? 'Evening' : 'Morning', managerPos.role, managerPos, territory, r.pick(byTerritory.get(territory.code)), true]);
      }
    }
    visits.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));

    const nextSlot = new Map();
    for (const [day, shift, role, actorPos, territory, target, planned] of visits) {
      const h = habits.get(territory.code);
      const c = m.chain(territory, day);
      const actor = m.holder(actorPos, day);
      const isDoctor = Boolean(target.specialty);
      const doctors = byTerritory.get(territory.code);
      const sameBrick = isDoctor ? null : doctors.filter((d) => d.brick === target.brick);
      const doctor = isDoctor ? target : r.pick(sameBrick.length ? sameBrick : doctors);
      const chemist = isDoctor ? chemistOf.get(target.id) : target;
      const leaving = actor.resigned && actor.resigned - day < 45 * DAY;
      const happened = !planned || r.chance(role === 'MIRO' ? (leaving ? h.happen - 0.2 : h.happen) : 0.93);
      const slotKey = `${actor.id}|${day}|${shift}`;
      const start = nextSlot.get(slotKey) ?? (shift === 'Morning' ? h.morning : h.afternoon) + r.int(-25, 25);
      const minutes = isDoctor ? r.int(doctor.grade === 'A' ? 8 : 4, doctor.grade === 'A' ? 28 : 18) : r.int(5, 30);
      const seconds = r.int(0, 59);
      nextSlot.set(slotKey, start + minutes + r.int(8, 45));

      const accompany = { ...blank };
      if (happened) {
        if (role === 'MIRO') {
          if (r.chance(h.joint)) accompany['Accompnied By DSM'] = c.DSM.emp.name;
          for (const [i, who] of ACCOMPANY.entries()) {
            if (!r.chance(h.seniors * 0.12 / (i + 1) ** 1.3)) continue;
            accompany[`Accompnied By ${who}`] = c[who === 'PM' ? 'PMM' : who].emp.name;
          }
          if (r.chance(0.004)) accompany['Accompnied By CCO'] = m.cco.name;
          if (r.chance(0.004)) accompany['Accompnied By COO'] = m.coo.name;
        } else {
          const mh = managerHabits.get(actorPos.code);
          if (r.chance(mh.withMiro)) accompany['Accompnied By MIRO'] = c.MIRO.emp.name;
          if (role === 'SM' && r.chance(0.5)) accompany['Accompnied By DSM'] = c.DSM.emp.name;
          if (r.chance(0.08)) accompany['Accompnied By FTM'] = c.FTM.emp.name;
        }
      }
      const brick = target.brick;
      const brands = r.sample(brandsOn(territory.team, day), r.weighted([[1, 2], [2, 5], [3, 3]]));
      yield {
        'Call ID': callId, Date: date(day),
        'Start Time': clock(start), 'End Time': clock(start + minutes + (seconds > 30 ? 1 : 0)),
        Duration: happened ? `00:${pad(minutes)}:${pad(seconds)}` : '00:00:00',
        'T# Code': actorPos.code, 'Emp# ID': String(actor.id), 'Employee Name': actor.name, 'Designation Name': role,
        Zone: territory.zone, Region: territory.region, 'Employee BaseTown': actorPos.town ? actorPos.town.town : ZONE_HUB[actorPos.zone], Team: territory.team.name,
        Status: actor.status, 'Event Status': happened ? 'Happened' : 'UnHappened', 'Event Type': planned ? 'planned' : 'Unplanned',
        'Meeting Type': isDoctor ? 'Doctor Call' : 'Chemist Call',
        'Doctor ID': doctor.id, 'Doctor Name': doctor.name,
        Specialty: doctor.specialty, Grade: doctor.grade,
        'Hospital / Clinic Name': doctor.practice,
        'Brick Code': brick.code, 'Brick Name': brick.name, Shift: shift,
        'Product Name - Focus': brands.join(', '),
        'Chemist ID': chemist.crmId, 'Chemist Code': chemist.code,
        'Chemist Name': chemist.name, 'Chemist Address': chemist.address,
        'Chemist Brick Name': chemist.brick.name,
        'Distributor Code': Number(brick.distributor.code), 'Distributor Name': brick.distributor.name,
        ...accompany,
      };
      callId += r.int(1, 3);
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

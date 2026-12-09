import {
  Activity, QrCode, Shield, Code2,
  Layers, Server, Globe, CheckCircle
} from 'lucide-react';

const TECH_STACK = [
  { layer: 'Frontend', items: ['React 18', 'TypeScript', 'Vite', 'Tailwind CSS', 'React Router', 'ZXing (barcode decoder)', 'Axios'] },
  { layer: 'Backend', items: ['Node.js', 'Express.js', 'TypeScript', 'Mongoose', 'Winston', 'Joi', 'Helmet'] },
  { layer: 'Database', items: ['MongoDB Atlas', 'Mongoose ODM', 'GS1 DataMatrix schema'] },
  { layer: 'Scanning', items: ['@zxing/library', 'QR Code', 'GS1 DataMatrix', 'Camera API', 'File upload'] },
];

const GS1_AIS = [
  { ai: '(01)', name: 'GTIN', desc: '14-digit Global Trade Item Number — identifies the product type' },
  { ai: '(17)', name: 'Expiry Date', desc: 'YYMMDD format, day 00 means last day of month per GS1 spec' },
  { ai: '(10)', name: 'Batch/Lot No.', desc: 'Identifies the manufacturing batch — variable length, up to 20 chars' },
  { ai: '(21)', name: 'Serial Number', desc: 'Individual item serialisation — variable length, up to 20 chars' },
];

export function About() {
  return (
    <div className="page-container max-w-3xl">
      {/* Hero */}
      <div className="card bg-gradient-to-br from-brand-900 to-teal-800 text-white p-8 mb-8">
        <div className="flex items-center gap-4 mb-5">
          <div className="w-14 h-14 rounded-2xl bg-white/20 flex items-center justify-center">
            <Activity className="w-8 h-8 text-white" />
          </div>
          <div>
            <h1 className="font-display text-3xl font-bold">SmartMed</h1>
            <p className="text-white/60 text-sm mt-0.5">Version 1.0.0 — Medicine Identification System</p>
          </div>
        </div>
        <p className="text-white/80 leading-relaxed">
          SmartMed solves a real pharmaceutical problem: when tablets are removed from blister strips,
          the printed expiry date can be cut off or become unreadable. SmartMed reads the machine-readable
          GS1 QR or DataMatrix code — which stays intact even on individual strips — to retrieve the
          batch details and expiry information from a database.
        </p>
      </div>

      {/* Problem statement */}
      <div className="card p-6 mb-5">
        <div className="flex items-center gap-2 mb-4">
          <QrCode className="w-5 h-5 text-brand-500" />
          <h2 className="font-display font-bold text-xl text-slate-900">The Problem SmartMed Solves</h2>
        </div>
        <div className="space-y-3 text-sm text-slate-700">
          <p>
            Blister-packed medicines carry expiry information printed in human-readable text on the foil or box.
            When a tablet is dispensed individually or removed from its original strip, that text is often cut off.
          </p>
          <p>
            GS1 DataMatrix barcodes — mandated on pharmaceutical packaging in many markets — encode the same
            information in a machine-readable format using Application Identifiers. These codes survive cutting
            because they are printed in a compact grid pattern that remains fully decodable even on a small fragment.
          </p>
          <p>
            SmartMed reads these codes, extracts the GS1 identifiers, and looks up the matching batch record in a
            database to display the full medicine and expiry information.
          </p>
        </div>
      </div>

      {/* GS1 AIs */}
      <div className="card p-6 mb-5">
        <div className="flex items-center gap-2 mb-4">
          <Code2 className="w-5 h-5 text-teal-500" />
          <h2 className="font-display font-bold text-xl text-slate-900">GS1 Application Identifiers</h2>
        </div>
        <div className="space-y-3">
          {GS1_AIS.map(({ ai, name, desc }) => (
            <div key={ai} className="flex items-start gap-3 p-3 bg-slate-50 rounded-xl">
              <code className="font-mono text-xs bg-brand-100 text-brand-700 px-2 py-1 rounded shrink-0 mt-0.5">
                {ai}
              </code>
              <div>
                <p className="text-sm font-medium text-slate-800">{name}</p>
                <p className="text-xs text-slate-500 mt-0.5">{desc}</p>
              </div>
            </div>
          ))}
        </div>
        <p className="text-xs text-slate-400 mt-3">
          Variable-length fields (10, 21) are delimited by FNC1 (ASCII 29) separators in the encoded data.
          Fixed-length fields (01, 17) are read by position. Both bracket format <code>(01)...</code> and
          raw concatenated format are supported.
        </p>
      </div>

      {/* Tech stack */}
      <div className="card p-6 mb-5">
        <div className="flex items-center gap-2 mb-4">
          <Layers className="w-5 h-5 text-brand-500" />
          <h2 className="font-display font-bold text-xl text-slate-900">Technology Stack</h2>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          {TECH_STACK.map(({ layer, items }) => (
            <div key={layer} className="bg-slate-50 rounded-xl p-4">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">{layer}</p>
              <div className="space-y-1">
                {items.map((item) => (
                  <div key={item} className="flex items-center gap-2 text-sm text-slate-700">
                    <CheckCircle className="w-3.5 h-3.5 text-teal-500 shrink-0" />
                    {item}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Architecture */}
      <div className="card p-6 mb-5">
        <div className="flex items-center gap-2 mb-4">
          <Server className="w-5 h-5 text-slate-500" />
          <h2 className="font-display font-bold text-xl text-slate-900">Architecture</h2>
        </div>
        <div className="space-y-3 text-sm text-slate-700">
          <div className="bg-slate-50 rounded-xl p-4 font-mono text-xs space-y-1 text-slate-600">
            <p>Browser (React + ZXing)</p>
            <p className="pl-4">→ Camera / File input</p>
            <p className="pl-4">→ ZXing decodes raw barcode bytes</p>
            <p className="pl-4">→ GS1 parser extracts GTIN, batch, expiry</p>
            <p className="pl-4">→ POST /api/scan/decode</p>
            <p className="pl-8">→ Backend GS1 parser (authoritative)</p>
            <p className="pl-8">→ MongoDB lookup by GTIN + batch</p>
            <p className="pl-8">→ Record scan in history</p>
            <p className="pl-4">← Medicine record + expiry status returned</p>
            <p className="pl-4">→ Results displayed in UI</p>
          </div>
        </div>
      </div>

      {/* Security */}
      <div className="card p-6 mb-5">
        <div className="flex items-center gap-2 mb-4">
          <Shield className="w-5 h-5 text-brand-500" />
          <h2 className="font-display font-bold text-xl text-slate-900">Security</h2>
        </div>
        <ul className="space-y-2 text-sm text-slate-700">
          {[
            'MongoDB credentials kept in backend .env — never exposed to browser',
            'Helmet.js security headers on all API responses',
            'Rate limiting: 100 requests per 15-minute window',
            'Joi validation on all API inputs',
            'CORS restricted to configured frontend origins',
            '.env excluded from Git via .gitignore',
          ].map((item) => (
            <li key={item} className="flex items-start gap-2">
              <CheckCircle className="w-4 h-4 text-success-500 shrink-0 mt-0.5" />
              {item}
            </li>
          ))}
        </ul>
      </div>

      {/* Data notice */}
      <div className="rounded-xl bg-warning-50 border border-warning-200 p-5 flex items-start gap-3">
        <Globe className="w-5 h-5 text-warning-500 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold text-warning-800 text-sm mb-1">Data Notice</p>
          <p className="text-xs text-warning-700">
            All medicine records in this system are <strong>synthetic test data</strong> created solely for
            development and demonstration purposes. They do not represent real pharmaceutical products,
            real batch numbers, or real expiry dates. SmartMed must not be used to make clinical or safety
            decisions based on these records.
          </p>
        </div>
      </div>
    </div>
  );
}

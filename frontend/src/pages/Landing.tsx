import { Link } from 'react-router-dom';
import {
  Scan, Shield, Zap, Database, ChevronRight, Activity,
  QrCode, Eye, Clock, CheckCircle
} from 'lucide-react';

const FEATURES = [
  {
    icon: QrCode,
    title: 'QR & DataMatrix Scanning',
    desc: 'Scan GS1-compliant QR codes and DataMatrix barcodes from medicine packaging using your camera or by uploading an image.',
    color: 'brand',
  },
  {
    icon: Eye,
    title: 'Instant Expiry Verification',
    desc: 'Know immediately whether a medicine is valid, expiring soon, or already expired — even when the blister strip is cut.',
    color: 'teal',
  },
  {
    icon: Database,
    title: 'Batch Traceability',
    desc: 'GS1 Application Identifiers (GTIN, batch, serial, expiry) are extracted and matched against a pharmaceutical database.',
    color: 'success',
  },
  {
    icon: Shield,
    title: 'Secure & Private',
    desc: 'No medicine data is stored in the browser. All lookups are server-side, with credentials kept securely in the backend.',
    color: 'brand',
  },
  {
    icon: Zap,
    title: 'Real-time Results',
    desc: 'Decoding, GS1 parsing, and database lookup happen in seconds. Results include full medicine and batch information.',
    color: 'teal',
  },
  {
    icon: Clock,
    title: 'Scan History',
    desc: 'Every scan is recorded with its result, timestamp, and symbology type for audit and review purposes.',
    color: 'brand',
  },
];

const STEPS = [
  { step: '01', title: 'Open Scanner', desc: 'Start the camera or upload an image' },
  { step: '02', title: 'Scan Code', desc: 'Point at QR or DataMatrix on packaging' },
  { step: '03', title: 'GS1 Extraction', desc: 'GTIN, batch, expiry are parsed automatically' },
  { step: '04', title: 'Database Lookup', desc: 'Matched against pharmaceutical records' },
  { step: '05', title: 'View Results', desc: 'Full medicine and expiry information displayed' },
];

export function Landing() {
  return (
    <div className="min-h-screen">
      {/* Hero */}
      <section className="relative overflow-hidden bg-gradient-to-br from-brand-900 via-brand-800 to-teal-800 text-white">
        {/* Background decoration */}
        <div className="absolute inset-0 opacity-10">
          <div className="absolute top-20 right-20 w-72 h-72 rounded-full border border-white/20" />
          <div className="absolute top-40 right-32 w-48 h-48 rounded-full border border-white/20" />
          <div className="absolute -bottom-20 -left-20 w-96 h-96 rounded-full border border-white/20" />
        </div>

        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 py-20 md:py-28">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 bg-white/10 backdrop-blur-sm rounded-full px-4 py-2 mb-6">
              <Activity className="w-4 h-4 text-teal-300" />
              <span className="text-sm text-white/90 font-medium">Medicine Identification System</span>
            </div>

            <h1 className="font-display text-4xl md:text-5xl lg:text-6xl font-bold mb-6 leading-[1.1]">
              Identify medicines{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-teal-300 to-brand-200">
                even when the label is cut
              </span>
            </h1>

            <p className="text-lg text-white/70 mb-8 max-w-2xl leading-relaxed">
              SmartMed reads machine-readable GS1 QR codes and DataMatrix barcodes from blister strips
              to retrieve batch details and expiry information — even when printed text is unreadable.
            </p>

            <div className="flex flex-wrap gap-4">
              <Link to="/scanner" className="btn-teal btn-lg">
                <Scan className="w-5 h-5" />
                Start Scanning
                <ChevronRight className="w-5 h-5" />
              </Link>
              <Link to="/dashboard" className="btn bg-white/10 backdrop-blur-sm text-white hover:bg-white/20 btn-lg border border-white/20">
                View Dashboard
              </Link>
            </div>

            <div className="flex flex-wrap gap-6 mt-10 text-sm text-white/60">
              {['QR Code Support', 'GS1 DataMatrix', 'Live Camera', 'Image Upload'].map((f) => (
                <span key={f} className="flex items-center gap-1.5">
                  <CheckCircle className="w-4 h-4 text-teal-400" />
                  {f}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="py-16 bg-white border-b border-slate-100">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="text-center mb-12">
            <h2 className="font-display text-3xl font-bold text-slate-900 mb-3">How SmartMed works</h2>
            <p className="text-slate-500">From camera to result in seconds</p>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            {STEPS.map(({ step, title, desc }, i) => (
              <div key={step} className="relative">
                <div className="text-center">
                  <div className="w-12 h-12 rounded-2xl bg-brand-600 text-white font-display font-bold text-sm flex items-center justify-center mx-auto mb-3">
                    {step}
                  </div>
                  <h3 className="font-semibold text-slate-800 text-sm mb-1">{title}</h3>
                  <p className="text-xs text-slate-500">{desc}</p>
                </div>
                {i < STEPS.length - 1 && (
                  <ChevronRight className="hidden md:block absolute top-5 -right-2 w-4 h-4 text-slate-300" />
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="py-16 bg-slate-50">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="text-center mb-12">
            <h2 className="font-display text-3xl font-bold text-slate-900 mb-3">Built for real pharmaceutical use</h2>
            <p className="text-slate-500 max-w-xl mx-auto">
              Proper GS1 parsing, real barcode decoding, and actual database lookups — no simulated results.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {FEATURES.map(({ icon: Icon, title, desc, color }) => (
              <div key={title} className="card p-6 group hover:shadow-card-hover transition-all duration-200">
                <div className={`w-11 h-11 rounded-xl flex items-center justify-center mb-4 bg-${color}-50`}>
                  <Icon className={`w-5 h-5 text-${color}-600`} />
                </div>
                <h3 className="font-display font-semibold text-slate-900 mb-2">{title}</h3>
                <p className="text-sm text-slate-500 leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-16 bg-gradient-to-r from-brand-600 to-teal-600 text-white">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 text-center">
          <h2 className="font-display text-3xl font-bold mb-4">Ready to identify a medicine?</h2>
          <p className="text-white/70 mb-8">
            Open the scanner and point your camera at any GS1 QR or DataMatrix code on the packaging.
          </p>
          <Link to="/scanner" className="btn-teal btn-lg">
            <Scan className="w-5 h-5" />
            Open Scanner
          </Link>
        </div>
      </section>
    </div>
  );
}

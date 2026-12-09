import { type ReactNode } from 'react';
import { Navbar } from './Navbar';

interface LayoutProps {
  children: ReactNode;
}

export function Layout({ children }: LayoutProps) {
  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <Navbar />
      <main className="flex-1 animate-fade-in">
        {children}
      </main>
      <footer className="border-t border-slate-100 bg-white py-6 mt-auto">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-sm text-slate-400">
          <span>© 2024 SmartMed — Medicine Identification System</span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-warning-500 inline-block" />
            All medicine data shown is synthetic test data only
          </span>
        </div>
      </footer>
    </div>
  );
}

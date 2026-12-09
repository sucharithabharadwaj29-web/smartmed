import { useEffect, useState, useCallback } from 'react';
import { Search, Pill, ChevronLeft, ChevronRight } from 'lucide-react';
import { listMedicines } from '../services/api';
import type { Medicine } from '../types';
import { MedicineCard } from '../components/ui/MedicineCard';
import { PageLoading } from '../components/ui/LoadingSpinner';
import { EmptyState } from '../components/ui/EmptyState';
import { TestDataBanner } from '../components/ui/ErrorAlert';

export function Medicines() {
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listMedicines(page, 12, debouncedSearch || undefined);
      setMedicines(data.medicines);
      setTotalPages(data.pages);
      setTotal(data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load medicines');
    } finally {
      setLoading(false);
    }
  }, [page, debouncedSearch]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="page-container">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Medicine Records</h1>
          <p className="text-slate-500 mt-1">{total} records in database</p>
        </div>
        {/* Search */}
        <div className="relative sm:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search by name, GTIN, batch…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="input pl-10"
          />
        </div>
      </div>

      <div className="mb-5">
        <TestDataBanner />
      </div>

      {error && (
        <div className="rounded-xl bg-danger-50 border border-danger-200 p-4 text-sm text-danger-700 mb-4">
          {error}
        </div>
      )}

      {loading ? (
        <PageLoading />
      ) : medicines.length === 0 ? (
        <EmptyState
          icon={Pill}
          title={debouncedSearch ? 'No matching medicines' : 'No medicines in database'}
          description={
            debouncedSearch
              ? `No results for "${debouncedSearch}". Try a different search term.`
              : 'Run the seed script to populate test medicine records.'
          }
          action={
            debouncedSearch ? (
              <button onClick={() => setSearch('')} className="btn-secondary">
                Clear search
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {medicines.map((med) => (
              <MedicineCard key={med._id} medicine={med} />
            ))}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 mt-8">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1}
                className="btn-secondary btn-sm disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
                Previous
              </button>
              <span className="text-sm text-slate-500">
                Page {page} of {totalPages}
              </span>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page === totalPages}
                className="btn-secondary btn-sm disabled:opacity-40"
              >
                Next
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { QrCode } from 'lucide-react';

export function LandingPage() {
  const navigate = useNavigate();
  const [slug, setSlug] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = slug.trim().toLowerCase().replace(/^\/+/, '');
    if (cleaned) {
      navigate(`/${cleaned}`);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-stone-50 px-4">
      <div className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-7 text-center shadow-sm">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-100 text-brand-700">
          <QrCode className="h-7 w-7" />
        </div>
        <h1 className="mt-4 text-2xl font-extrabold text-zinc-900">
          Restora Direct Ordering
        </h1>
        <p className="mt-2 text-sm text-zinc-600">
          Scan your restaurant&apos;s QR code or enter the restaurant web address slug
          below to browse the menu and order directly.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-3">
          <input
            type="text"
            required
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="e.g. prabhu-egg-center"
            aria-label="Restaurant slug"
            className="w-full rounded-xl border border-stone-300 px-3.5 py-3 text-sm focus:border-brand-600 focus:outline-none"
          />
          <button
            type="submit"
            className="min-h-[44px] w-full rounded-xl bg-brand-600 px-4 text-sm font-bold text-white hover:bg-brand-700"
          >
            Open Restaurant Menu
          </button>
        </form>
      </div>
    </main>
  );
}

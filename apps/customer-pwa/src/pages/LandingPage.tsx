import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { QrCode } from 'lucide-react';
import { ThemePicker } from '../components/ThemePicker';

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
    <main className="relative flex min-h-screen items-center justify-center bg-base-200 px-4">
      <ThemePicker className="absolute right-3 top-3" />
      <div className="w-full max-w-md card card-border border-base-300 bg-base-100 p-7 text-center shadow-sm">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-box bg-primary text-primary-content">
          <QrCode className="h-7 w-7" />
        </div>
        <h1 className="mt-4 text-2xl font-extrabold text-base-content">
          Restora Direct Ordering
        </h1>
        <p className="mt-2 text-sm text-base-content/70">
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
            className="input input-lg w-full text-base"
          />
          <button
            type="submit"
            className="btn btn-primary btn-lg w-full"
          >
            Open Restaurant Menu
          </button>
        </form>
      </div>
    </main>
  );
}

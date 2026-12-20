import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  ShieldCheck,
  Folder,
  Sparkles,
  Play,
  X,
  Lock,
  Search,
  Share2,
  History,
  Check,
  Mail,
  Sun,
  Moon,
} from 'lucide-react';
import {
  formatFirebaseAuthError,
  registerWithEmail,
  requestPasswordReset,
  signInWithEmail,
  signInWithGoogle,
} from '../lib/firebase.ts';

interface AuthScreenProps {
  isDark: boolean;
  onToggleTheme: () => void;
}

type AuthMode = 'signin' | 'register' | 'reset';

const TOUR_STEPS = [
  {
    title: 'Client-side AES-256-GCM Encryption',
    description:
      'Optionally encrypt files right in your browser using PBKDF2-SHA256 before uploading. Your passphrase never leaves your device, and every upload is verified with SHA-256 integrity checksums.',
    icon: Lock,
  },
  {
    title: 'AI Semantic Search & Summaries',
    description:
      'Find documents using plain natural language. Generate summaries, categories, keywords, and ask direct questions grounded strictly in your own authorized files.',
    icon: Search,
  },
  {
    title: 'Expiring, Password-Protected Sharing',
    description:
      'Share read-only or downloadable links with optional expiration dates and scrypt-hashed passwords. Raw share tokens are never stored in the database—only SHA-256 hashes.',
    icon: Share2,
  },
  {
    title: 'Full File Version History',
    description:
      'Upload updated revisions without overwriting older drafts. Compare sizes, checksums, and timestamps, download any historical version, or restore instantly.',
    icon: History,
  },
];

const BLOG_ARTICLES = [
  {
    date: 'Dec 2026',
    title: 'How client-side AES-256-GCM keeps sensitive archives private',
    summary:
      'A practical look at deriving encryption keys with PBKDF2-SHA256 in the browser and separating ciphertext storage from passphrases.',
    readTime: '4 min read',
  },
  {
    date: 'Nov 2026',
    title: 'Natural-language search over personal PDFs, notes, and datasets',
    summary:
      'How structured extraction and permission-scoped AI indexing turn cluttered folders into an instantly searchable knowledge vault.',
    readTime: '5 min read',
  },
  {
    date: 'Oct 2026',
    title: 'Designing expiring share links with hashed tokens and audit logs',
    summary:
      'Why modern cloud platforms should hash share tokens at rest, enforce server-side expiration, and record every recipient access event.',
    readTime: '3 min read',
  },
];

export function AuthScreen({ isDark, onToggleTheme }: AuthScreenProps) {
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [watchModalOpen, setWatchModalOpen] = useState(false);
  const [tourIndex, setTourIndex] = useState(0);
  const [mode, setMode] = useState<AuthMode>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [contactSent, setContactSent] = useState(false);
  const [contactEmail, setContactEmail] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const openAuth = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setNotice(null);
    setAuthModalOpen(true);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAuthModalOpen(false);
        setWatchModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleGoogle = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email.trim(), password);
      } else if (mode === 'register') {
        await registerWithEmail(email.trim(), password, displayName);
        setNotice('Account created. Check your inbox if email verification is enabled.');
      } else {
        await requestPasswordReset(email.trim());
        setNotice('Password reset link sent to your email address.');
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleContactSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!contactEmail.trim() || !contactMessage.trim()) return;
    setContactSent(true);
    setContactEmail('');
    setContactMessage('');
  };

  const activeTour = TOUR_STEPS[tourIndex];
  const ActiveTourIcon = activeTour.icon;

  return (
    <div className="min-h-screen bg-[#020336] text-white overflow-x-hidden">
      {/* Hero section matching attached deep-blue 3D vault visual */}
      <div
        className="relative min-h-[720px] lg:min-h-[780px] flex flex-col overflow-hidden"
        style={{
          background:
            'radial-gradient(circle at 22% 72%, rgba(21, 56, 198, 0.45) 0%, rgba(4, 9, 82, 0.15) 42%, transparent 70%), radial-gradient(circle at 76% 46%, rgba(16, 86, 224, 0.34) 0%, rgba(3, 8, 66, 0.2) 48%, transparent 72%), linear-gradient(135deg, #020338 0%, #03074D 52%, #020330 100%)',
        }}
      >
        {/* Top Bar (strict 3-zone layout matching reference) */}
        <header className="relative z-20 w-full max-w-[1320px] mx-auto px-6 sm:px-10 h-20 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#4B8BFF]"
          >
            <svg width="30" height="30" viewBox="0 0 32 32" fill="none" aria-hidden="true">
              <path
                d="M7 11.5C7 8.46 9.46 6 12.5 6H14.2C15.2 6 16 6.8 16 7.8V9.2C16 10.2 15.2 11 14.2 11H12.5C12.22 11 12 11.22 12 11.5V19.5C12 20.88 10.88 22 9.5 22C8.12 22 7 20.88 7 19.5V11.5Z"
                fill="#E2E8F0"
              />
              <path
                d="M13 15.5C13 13.01 15.01 11 17.5 11C19.99 11 22 13.01 22 15.5V20.5C22 22.99 19.99 25 17.5 25C15.01 25 13 22.99 13 20.5V15.5Z"
                fill="#FFFFFF"
              />
              <rect x="23.5" y="7" width="3.5" height="7.5" rx="1.75" fill="#C7D2FE" />
            </svg>
            <span className="font-display text-[15px] font-bold tracking-tight">CLOUDVAULT SM</span>
          </a>

          <nav className="hidden md:flex items-center gap-8 text-[14px] font-medium text-[#DBE4FF]">
            <a href="#technology" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Technology
            </a>
            <a href="#about" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              About
            </a>
            <a href="#blog" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Blog
            </a>
            <a href="#contact" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Contact
            </a>
          </nav>

          <button
            type="button"
            onClick={() => openAuth('signin')}
            className="px-6 py-2 rounded-lg border border-[#3B61C8]/80 hover:border-[#6EA0FF] hover:bg-[#1E40AF]/25 text-white text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4B8BFF]"
          >
            Log In
          </button>
        </header>

        {/* Main Hero Grid */}
        <div
          id="top"
          className="relative z-10 flex-1 w-full max-w-[1320px] mx-auto px-6 sm:px-10 pt-8 pb-16 grid lg:grid-cols-12 gap-8 items-center"
        >
          {/* Left Copy & CTA */}
          <div className="lg:col-span-6 space-y-7 max-w-xl relative z-20">
            <h1 className="font-display text-[clamp(2.5rem,4.5vw,3.9rem)] font-bold leading-[1.09] tracking-[-0.02em] text-white [text-wrap:balance]">
              Experience Files
              <br />
              Beyond Cloud
            </h1>

            <p className="text-[15px] sm:text-[16px] leading-[1.65] text-[#CBD5FF] max-w-md">
              Your files encrypted with AI for maximum access and privacy, from anywhere to everything.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <button
                type="button"
                onClick={() => openAuth('register')}
                className="px-8 py-3 rounded-xl bg-gradient-to-r from-[#2D6BFF] to-[#3B82F6] hover:from-[#255CE0] hover:to-[#2F72E0] text-white text-[14px] font-semibold shadow-[0_10px_30px_rgba(45,107,255,0.35)] transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6EA0FF]"
              >
                Sign Up
              </button>

              <button
                type="button"
                onClick={() => {
                  setTourIndex(0);
                  setWatchModalOpen(true);
                }}
                className="inline-flex items-center gap-3 px-6 py-2.5 rounded-xl border border-[#3B71E8]/80 hover:border-[#6EA0FF] hover:bg-[#1E40AF]/20 text-white text-[14px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6EA0FF]"
              >
                <span>Watch</span>
                <span className="inline-flex items-center justify-center w-8 h-6 rounded-md border border-[#5B8EFF]/80">
                  <Play className="w-3 h-3 fill-white text-white ml-0.5" aria-hidden="true" />
                </span>
              </button>
            </div>

            {/* 3-Column Icon Highlight Strip matching mockup structure */}
            <div className="grid grid-cols-3 gap-4 sm:gap-8 pt-6 max-w-md">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-5 h-5 text-[#CBD5FF] shrink-0 mt-1" aria-hidden="true" />
                <div>
                  <p className="font-display text-lg sm:text-xl font-bold leading-tight text-white tabular-nums">
                    AES-256
                  </p>
                  <p className="text-xs text-[#9FB0E8] mt-0.5">Encryption</p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <Folder className="w-5 h-5 text-[#CBD5FF] shrink-0 mt-1" aria-hidden="true" />
                <div>
                  <p className="font-display text-lg sm:text-xl font-bold leading-tight text-white tabular-nums">
                    500 MB
                  </p>
                  <p className="text-xs text-[#9FB0E8] mt-0.5">Free Vault</p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <Sparkles className="w-5 h-5 text-[#CBD5FF] shrink-0 mt-1" aria-hidden="true" />
                <div>
                  <p className="font-display text-lg sm:text-xl font-bold leading-tight text-white">
                    AI Search
                  </p>
                  <p className="text-xs text-[#9FB0E8] mt-0.5">Included</p>
                </div>
              </div>
            </div>
          </div>

          {/* Right 3D Vault Sculpture directly from attached image (/assets/aistudio/image_fb6683a1.png) */}
          <div className="lg:col-span-6 relative flex items-center justify-center lg:justify-end">
            {!heroImgFailed ? (
              <div
                className="relative w-full max-w-[610px] aspect-[134/156] overflow-hidden select-none"
                style={{
                  WebkitMaskImage:
                    'linear-gradient(to right, transparent 0%, black 15%, black 98%, transparent 100%), linear-gradient(to bottom, transparent 0%, black 10%, black 96%, transparent 100%)',
                  WebkitMaskComposite: 'source-in',
                  maskImage:
                    'linear-gradient(to right, transparent 0%, black 15%, black 98%, transparent 100%), linear-gradient(to bottom, transparent 0%, black 10%, black 96%, transparent 100%)',
                  maskComposite: 'intersect',
                }}
              >
                <img
                  src="/assets/aistudio/image_fb6683a1.png"
                  alt="CLOUDVAULT SM 3D encrypted cloud storage vault"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="absolute pointer-events-none select-none"
                  style={{
                    width: '179%',
                    height: '115.5%',
                    left: '-79%',
                    top: '-15%',
                    maxWidth: 'none',
                    maxHeight: 'none',
                    objectFit: 'fill',
                  }}
                />
              </div>
            ) : (
              <div className="w-full max-w-[520px] aspect-square rounded-3xl border border-[#2C55C9]/40 bg-gradient-to-br from-[#0E2B9A]/40 to-[#020538]/80 flex items-center justify-center">
                <ShieldCheck className="w-20 h-20 text-[#4B8BFF]" aria-hidden="true" />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Technology section */}
      <section id="technology" className="border-t border-white/10 bg-[#020438]">
        <div className="max-w-[1320px] mx-auto px-6 sm:px-10 py-20 space-y-12">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-medium text-[#6EA0FF]">Technology</p>
            <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight [text-wrap:balance]">
              Security-first storage paired with intelligent document discovery
            </h2>
            <p className="text-[15px] text-[#B4C3F0] leading-relaxed">
              Every uploaded file is stored persistently in PostgreSQL with SHA-256 checksum verification, optional client-side Web Crypto encryption, and permission-scoped AI indexing.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            <div className="p-6 rounded-2xl border border-white/10 bg-[#060C4D]/55 space-y-3">
              <Lock className="w-5 h-5 text-[#6EA0FF]" aria-hidden="true" />
              <h3 className="font-display text-lg font-semibold">Zero-knowledge option</h3>
              <p className="text-sm text-[#B4C3F0] leading-relaxed">
                Encrypt sensitive files in your browser with AES-256-GCM and PBKDF2-SHA256 before upload. Your passphrase stays exclusively on your device.
              </p>
            </div>
            <div className="p-6 rounded-2xl border border-white/10 bg-[#060C4D]/55 space-y-3">
              <Search className="w-5 h-5 text-[#6EA0FF]" aria-hidden="true" />
              <h3 className="font-display text-lg font-semibold">Semantic AI search</h3>
              <p className="text-sm text-[#B4C3F0] leading-relaxed">
                Locate certificates, invoices, reports, and project media using plain language—results are filtered strictly to your authenticated vault.
              </p>
            </div>
            <div className="p-6 rounded-2xl border border-white/10 bg-[#060C4D]/55 space-y-3">
              <Share2 className="w-5 h-5 text-[#6EA0FF]" aria-hidden="true" />
              <h3 className="font-display text-lg font-semibold">Audited share links</h3>
              <p className="text-sm text-[#B4C3F0] leading-relaxed">
                Generate expiring read-only or downloadable links with optional scrypt password protection, hashed tokens, instant revocation, and access logs.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* About section */}
      <section id="about" className="border-t border-white/10 bg-[#030645]">
        <div className="max-w-[1320px] mx-auto px-6 sm:px-10 py-20 grid lg:grid-cols-12 gap-12 items-start">
          <div className="lg:col-span-6 space-y-4">
            <p className="text-xs font-medium text-[#6EA0FF]">About CLOUDVAULT SM</p>
            <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight [text-wrap:balance]">
              Built for students, developers, teams, and professionals
            </h2>
            <p className="text-[15px] text-[#B4C3F0] leading-relaxed">
              Instead of scattering documents across folders, downloads, and chat threads, CLOUDVAULT SM unifies encrypted file management, version history, secure sharing, storage analytics, and an AI vault assistant inside one clean workspace.
            </p>
          </div>
          <div className="lg:col-span-6 divide-y divide-white/10 border-t border-b border-white/10">
            {[
              ['Folder & version control', 'Organize files hierarchically, preserve older drafts, compare checksums, and restore prior versions anytime.'],
              ['Consent-based AI processing', 'Documents are sent for AI summarization or Q&A only when you explicitly grant AI Processing Consent in Settings.'],
              ['Live PostgreSQL analytics', 'Track exact used capacity, free space, category distribution, monthly upload activity, and download counts.'],
            ].map(([title, copy]) => (
              <div key={title} className="py-5 flex items-start gap-3">
                <Check className="w-4 h-4 text-[#6EA0FF] shrink-0 mt-1" aria-hidden="true" />
                <div>
                  <h3 className="font-display text-sm font-semibold text-white">{title}</h3>
                  <p className="text-xs text-[#B4C3F0] leading-relaxed mt-1">{copy}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Blog section */}
      <section id="blog" className="border-t border-white/10 bg-[#020438]">
        <div className="max-w-[1320px] mx-auto px-6 sm:px-10 py-20 space-y-10">
          <div className="space-y-2">
            <p className="text-xs font-medium text-[#6EA0FF]">Blog</p>
            <h2 className="font-display text-3xl font-semibold tracking-tight">Security & engineering notes</h2>
          </div>
          <div className="grid md:grid-cols-3 gap-6">
            {BLOG_ARTICLES.map((post) => (
              <article
                key={post.title}
                className="p-6 rounded-2xl border border-white/10 bg-[#060C4D]/45 flex flex-col justify-between space-y-5"
              >
                <div className="space-y-3">
                  <p className="text-xs text-[#8DA4E8]">
                    {post.date} · {post.readTime}
                  </p>
                  <h3 className="font-display text-base font-semibold leading-snug text-white">
                    {post.title}
                  </h3>
                  <p className="text-xs text-[#B4C3F0] leading-relaxed">{post.summary}</p>
                </div>
                <button
                  type="button"
                  onClick={() => openAuth('register')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6EA0FF] hover:text-white transition-colors w-fit"
                >
                  <span>Try it in your vault</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Contact section */}
      <section id="contact" className="border-t border-white/10 bg-[#030645]">
        <div className="max-w-[1320px] mx-auto px-6 sm:px-10 py-20 grid lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 space-y-3">
            <p className="text-xs font-medium text-[#6EA0FF]">Contact</p>
            <h2 className="font-display text-3xl font-semibold tracking-tight">Get in touch</h2>
            <p className="text-sm text-[#B4C3F0] leading-relaxed">
              Questions about vault quotas, encryption architecture, or institutional deployment? Leave a note and our team will respond.
            </p>
          </div>
          <form
            onSubmit={handleContactSubmit}
            className="lg:col-span-7 p-6 sm:p-8 rounded-2xl border border-white/10 bg-[#060C4D]/55 space-y-4"
          >
            {contactSent ? (
              <div className="py-6 text-center space-y-2">
                <Mail className="w-6 h-6 text-[#6EA0FF] mx-auto" aria-hidden="true" />
                <p className="font-display text-base font-semibold">Message received</p>
                <p className="text-xs text-[#B4C3F0]">Thanks for reaching out about CLOUDVAULT SM.</p>
                <button
                  type="button"
                  onClick={() => setContactSent(false)}
                  className="mt-2 text-xs text-[#6EA0FF] hover:underline"
                >
                  Send another message
                </button>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <label htmlFor="contact-email" className="block text-xs font-medium text-[#CBD5FF]">
                    Your email
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    required
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="you@organization.com"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-white/15 bg-[#020438] text-sm text-white placeholder:text-[#7E92CC] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/40 focus:border-[#3B82F6]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="contact-msg" className="block text-xs font-medium text-[#CBD5FF]">
                    Message
                  </label>
                  <textarea
                    id="contact-msg"
                    required
                    rows={3}
                    value={contactMessage}
                    onChange={(e) => setContactMessage(e.target.value)}
                    placeholder="Tell us how you plan to use CLOUDVAULT SM…"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-white/15 bg-[#020438] text-sm text-white placeholder:text-[#7E92CC] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/40 focus:border-[#3B82F6]"
                  />
                </div>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-lg bg-[#2D6BFF] hover:bg-[#2358D6] text-white text-sm font-medium transition-colors"
                >
                  Send message
                </button>
              </>
            )}
          </form>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-white/10 bg-[#010229]">
        <div className="max-w-[1320px] mx-auto px-6 sm:px-10 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#8DA4E8]">
          <span>CLOUDVAULT SM · Store Smarter. Search Faster. Share Securely.</span>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => openAuth('signin')}
              className="hover:text-white transition-colors"
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => openAuth('register')}
              className="hover:text-white transition-colors"
            >
              Sign Up
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch workspace to light theme' : 'Switch workspace to dark theme'}
              className="inline-flex items-center gap-1.5 hover:text-white transition-colors"
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{isDark ? 'Dark workspace' : 'Light workspace'}</span>
            </button>
          </div>
        </div>
      </footer>

      {/* Watch / Interactive Product Tour Modal */}
      {watchModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#010226]/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tour-modal-title"
        >
          <div className="w-full max-w-xl rounded-2xl bg-[#070E52] border border-white/15 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <h2 id="tour-modal-title" className="font-display text-base font-semibold text-white">
                CLOUDVAULT SM Overview
              </h2>
              <button
                type="button"
                onClick={() => setWatchModalOpen(false)}
                aria-label="Close overview"
                className="p-1.5 rounded-lg text-[#9FB0E8] hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 sm:p-8 space-y-6">
              <div className="flex items-start gap-4">
                <div className="w-11 h-11 rounded-xl bg-[#2D6BFF]/20 border border-[#3B82F6]/40 flex items-center justify-center shrink-0">
                  <ActiveTourIcon className="w-5 h-5 text-[#6EA0FF]" aria-hidden="true" />
                </div>
                <div className="space-y-2">
                  <p className="text-xs font-mono tabular-nums text-[#8DA4E8]">
                    Step {tourIndex + 1} of {TOUR_STEPS.length}
                  </p>
                  <h3 className="font-display text-xl font-semibold text-white">{activeTour.title}</h3>
                  <p className="text-sm text-[#CBD5FF] leading-relaxed">{activeTour.description}</p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {TOUR_STEPS.map((s, idx) => (
                  <button
                    key={s.title}
                    type="button"
                    aria-label={`View step ${idx + 1}: ${s.title}`}
                    onClick={() => setTourIndex(idx)}
                    className={`h-1.5 flex-1 rounded-full transition-colors ${
                      idx === tourIndex ? 'bg-[#3B82F6]' : 'bg-white/15 hover:bg-white/30'
                    }`}
                  />
                ))}
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  disabled={tourIndex === 0}
                  onClick={() => setTourIndex((i) => Math.max(0, i - 1))}
                  className="px-4 py-2 rounded-lg text-xs font-medium text-[#CBD5FF] hover:text-white disabled:opacity-40"
                >
                  Previous
                </button>
                {tourIndex < TOUR_STEPS.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setTourIndex((i) => i + 1)}
                    className="px-5 py-2 rounded-lg bg-[#2D6BFF] hover:bg-[#2358D6] text-white text-xs font-semibold"
                  >
                    Next feature
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setWatchModalOpen(false);
                      openAuth('register');
                    }}
                    className="px-5 py-2 rounded-lg bg-[#2D6BFF] hover:bg-[#2358D6] text-white text-xs font-semibold"
                  >
                    Create free vault
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Real Firebase Auth Modal (Sign In / Sign Up / Password Reset) */}
      {authModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#010226]/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-modal-title"
        >
          <div className="w-full max-w-[420px] rounded-2xl bg-[#070E4F] border border-white/15 shadow-2xl overflow-hidden">
            <div className="px-6 pt-6 pb-4 flex items-start justify-between gap-4">
              <div className="space-y-1">
                <h2 id="auth-modal-title" className="font-display text-xl font-semibold text-white">
                  {mode === 'signin'
                    ? 'Sign in to your vault'
                    : mode === 'register'
                      ? 'Create your vault account'
                      : 'Reset your password'}
                </h2>
                <p className="text-xs text-[#9FB0E8]">
                  {mode === 'signin'
                    ? 'Access your files, folders, shares, and AI workspace.'
                    : mode === 'register'
                      ? 'Start with 500 MB of private relational cloud storage.'
                      : 'Enter your email address to receive a reset link.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                aria-label="Close sign in dialog"
                className="p-1.5 rounded-lg text-[#9FB0E8] hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-6 pb-6 space-y-5">
              {mode !== 'reset' && (
                <>
                  <button
                    type="button"
                    onClick={handleGoogle}
                    disabled={busy}
                    className="w-full flex items-center justify-center gap-3 px-4 py-2.5 rounded-xl bg-white text-[#0F172A] text-sm font-semibold hover:bg-[#F1F5F9] disabled:opacity-50 transition-colors"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                    <span>Continue with Google</span>
                  </button>

                  <div className="relative flex items-center">
                    <div className="flex-1 border-t border-white/15" />
                    <span className="px-3 text-xs text-[#9FB0E8]">or with email</span>
                    <div className="flex-1 border-t border-white/15" />
                  </div>
                </>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'register' && (
                  <div className="space-y-1.5">
                    <label htmlFor="modal-name" className="block text-xs font-medium text-[#CBD5FF]">
                      Full name
                    </label>
                    <input
                      id="modal-name"
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Alex Morgan"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-white/15 bg-[#020438] text-sm text-white placeholder:text-[#7E92CC] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/40 focus:border-[#3B82F6]"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="modal-email" className="block text-xs font-medium text-[#CBD5FF]">
                    Email address
                  </label>
                  <input
                    id="modal-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@organization.com"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-white/15 bg-[#020438] text-sm text-white placeholder:text-[#7E92CC] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/40 focus:border-[#3B82F6]"
                  />
                </div>

                {mode !== 'reset' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label htmlFor="modal-password" className="block text-xs font-medium text-[#CBD5FF]">
                        Password
                      </label>
                      {mode === 'signin' && (
                        <button
                          type="button"
                          onClick={() => openAuth('reset')}
                          className="text-xs text-[#6EA0FF] hover:underline"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <input
                      id="modal-password"
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-white/15 bg-[#020438] text-sm text-white placeholder:text-[#7E92CC] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/40 focus:border-[#3B82F6]"
                    />
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="px-3.5 py-2.5 rounded-lg bg-[#451A1A] border border-[#7F1D1D] text-xs text-[#FCA5A5] leading-relaxed"
                  >
                    {error}
                  </div>
                )}

                {notice && (
                  <div
                    role="status"
                    className="px-3.5 py-2.5 rounded-lg bg-[#143322] border border-[#166534] text-xs text-[#86EFAC] leading-relaxed"
                  >
                    {notice}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#2D6BFF] to-[#3B82F6] hover:from-[#2358D6] hover:to-[#2F72E0] text-white text-sm font-semibold disabled:opacity-50 transition-all"
                >
                  <span>
                    {busy
                      ? 'Please wait…'
                      : mode === 'signin'
                        ? 'Sign in'
                        : mode === 'register'
                          ? 'Create account'
                          : 'Send reset link'}
                  </span>
                  {!busy && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
                </button>
              </form>

              <div className="pt-1 text-center text-xs text-[#9FB0E8]">
                {mode === 'signin' ? (
                  <>
                    New to CLOUDVAULT SM?{' '}
                    <button
                      type="button"
                      onClick={() => openAuth('register')}
                      className="font-medium text-[#6EA0FF] hover:underline"
                    >
                      Create an account
                    </button>
                  </>
                ) : (
                  <>
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => openAuth('signin')}
                      className="font-medium text-[#6EA0FF] hover:underline"
                    >
                      Back to sign in
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

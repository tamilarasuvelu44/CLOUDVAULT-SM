import { useState } from 'react';
import {
  Play,
  ShieldCheck,
  FolderSearch,
  Lock,
  Share2,
  GitBranch,
  FileText,
  X,
  CheckCircle2,
  ArrowRight,
  Mail,
  Send,
  Menu,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { PWAInstallButton } from './PWAInstallButton';
import { isValidEmailFormat } from '../lib/validation';

interface LandingPageProps {
  authLoading: boolean;
  authError: string;
  onSignIn: () => void;
  onClearAuthError: () => void;
}

export function LandingPage({
  authLoading,
  authError,
  onSignIn,
  onClearAuthError,
}: LandingPageProps) {
  const [watchOpen, setWatchOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [contactEmail, setContactEmail] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactWebsite, setContactWebsite] = useState('');
  const [contactSent, setContactSent] = useState(false);
  const [contactError, setContactError] = useState('');
  const [contactCooldown, setContactCooldown] = useState(false);

  function handleContactSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (contactCooldown) return;
    // Invisible honeypot field stops automated spam bots silently
    if (contactWebsite.trim().length > 0) {
      setContactSent(true);
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setContactError('You appear to be offline. Please reconnect and try again.');
      return;
    }
    if (!isValidEmailFormat(contactEmail) || contactMessage.trim().length < 8) {
      setContactError('Please enter a valid email address and a brief message (at least 8 characters).');
      return;
    }
    setContactError('');
    setContactSent(true);
    setContactCooldown(true);
    setContactEmail('');
    setContactMessage('');
    window.setTimeout(() => setContactCooldown(false), 5000);
  }

  return (
    <div className="min-h-screen bg-[#020144] text-white selection:bg-sky-400/30">
      {/* ------------------------------------------------------------ */}
      {/* HERO SECTION — Faithfully built around the uploaded artwork  */}
      {/* ------------------------------------------------------------ */}
      <div className="relative overflow-hidden min-h-[100svh] flex flex-col bg-[radial-gradient(ellipse_70%_70%_at_72%_46%,#06187A_0%,#030656_42%,#01013B_100%)]">
        {/* Top Navigation Bar (clean 3-zone contract matching reference) */}
        <header className="relative z-20 w-full max-w-[1380px] mx-auto px-6 md:px-10 h-20 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-lg"
            aria-label="CLOUDVAULT SM home"
          >
            <BrandLogo tone="light" />
          </a>

          <nav
            className="hidden md:flex items-center gap-10 text-[15px] font-medium text-white/85"
            aria-label="Primary navigation"
          >
            <a
              href="#technology"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 underline-offset-8 hover:underline"
            >
              Technology
            </a>
            <a
              href="#about"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 underline-offset-8 hover:underline"
            >
              About
            </a>
            <a
              href="#security"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 underline-offset-8 hover:underline"
            >
              Security
            </a>
            <a
              href="#contact"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 underline-offset-8 hover:underline"
            >
              Contact
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden sm:block">
              <PWAInstallButton variant="landing" />
            </div>
            <button
              type="button"
              onClick={onSignIn}
              disabled={authLoading}
              className="px-6 py-2 rounded-lg border border-sky-300/60 text-white text-sm font-medium hover:bg-white/10 hover:border-sky-300 transition-all cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              {authLoading ? 'Signing in...' : 'Log In'}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2 rounded-lg border border-white/20 text-white hover:bg-white/10 cursor-pointer"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </header>

        {/* Mobile Nav Drawer */}
        {mobileMenuOpen && (
          <nav className="md:hidden relative z-30 mx-6 rounded-xl border border-white/15 bg-[#05094D]/95 backdrop-blur-md p-4 flex flex-col gap-3 text-sm font-medium">
            <a href="#technology" onClick={() => setMobileMenuOpen(false)} className="py-1.5 text-white/90 hover:text-white">
              Technology
            </a>
            <a href="#about" onClick={() => setMobileMenuOpen(false)} className="py-1.5 text-white/90 hover:text-white">
              About
            </a>
            <a href="#security" onClick={() => setMobileMenuOpen(false)} className="py-1.5 text-white/90 hover:text-white">
              Security
            </a>
            <a href="#contact" onClick={() => setMobileMenuOpen(false)} className="py-1.5 text-white/90 hover:text-white">
              Contact
            </a>
            <div className="pt-2 border-t border-white/10">
              <PWAInstallButton variant="mobile-menu" />
            </div>
          </nav>
        )}

        {/* Uploaded 3D Glowing Vault Artwork (right-cropped & edge-masked seamlessly so zero baked-in text appears) */}
        <div
          aria-hidden="true"
          className="pointer-events-none hidden lg:block absolute inset-y-0 right-0 w-[62%] max-w-[920px] z-0 overflow-hidden"
        >
          <div className="relative w-full h-full hero-vault-mask">
            <img
              src="/assets/aistudio/image_fb6683a1.png"
              alt="CLOUDVAULT SM encrypted 3D cloud vault architecture"
              referrerPolicy="no-referrer"
              className="absolute top-[-3%] right-[-1%] w-[178%] max-w-none h-auto select-none"
              style={{ transformOrigin: 'top right' }}
            />
          </div>
        </div>

        {/* Soft ambient sapphire glow beneath artwork */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 left-[5%] w-[460px] h-[460px] rounded-full bg-blue-600/20 blur-[110px] z-0"
        />

        {/* Hero Main Content */}
        <main
          id="top"
          className="relative z-10 flex-1 w-full max-w-[1380px] mx-auto px-6 md:px-10 py-10 md:py-16 flex flex-col justify-center"
        >
          <div className="max-w-[560px]">
            <h1
              className="font-display font-bold text-white leading-[1.12] tracking-[-0.02em]"
              style={{ fontSize: 'clamp(2.5rem, 4.6vw, 3.85rem)', textWrap: 'balance' }}
            >
              Experience Files
              <br />
              Beyond Cloud
            </h1>

            <p className="mt-6 text-[16px] md:text-[17px] leading-[1.68] text-slate-200/90 max-w-[490px]">
              Your files encrypted with AI for maximum access and privacy, from anywhere to everything. Store smarter, search faster, and share securely with CLOUDVAULT SM.
            </p>

            {authError && (
              <div
                role="alert"
                className="mt-5 rounded-xl border border-rose-400/40 bg-rose-950/60 px-4 py-3 text-sm text-rose-100 flex items-start justify-between gap-3"
              >
                <span>{authError}</span>
                <button
                  type="button"
                  onClick={onClearAuthError}
                  className="text-rose-200 hover:text-white cursor-pointer"
                  aria-label="Dismiss error"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Primary CTA Buttons matching uploaded reference layout */}
            <div className="mt-9 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={onSignIn}
                disabled={authLoading}
                className="px-9 py-3.5 rounded-xl bg-gradient-to-r from-[#2D7BFF] to-[#3B82F6] hover:from-[#3B87FF] hover:to-[#60A5FA] text-white font-semibold text-[15px] shadow-[0_10px_30px_rgba(45,123,255,0.35)] transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
              >
                {authLoading ? 'Connecting...' : 'Sign Up'}
              </button>

              <button
                type="button"
                onClick={() => setWatchOpen(true)}
                className="inline-flex items-center gap-3 px-6 py-3 rounded-xl border border-sky-300/60 hover:border-sky-200 hover:bg-white/10 text-white font-semibold text-[15px] transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
              >
                <span>Watch</span>
                <span className="inline-flex items-center justify-center w-7 h-6 rounded border border-sky-300/70">
                  <Play className="w-3.5 h-3.5 fill-white text-white ml-0.5" />
                </span>
              </button>
            </div>

            {/* Bottom 3-Metric Highlights (faithful visual geometry to reference image) */}
            <div className="mt-14 pt-2 flex flex-wrap items-center gap-x-10 gap-y-5">
              <div className="flex items-center gap-3">
                <Lock className="w-6 h-6 text-sky-200/90 shrink-0" strokeWidth={1.6} />
                <div>
                  <p className="font-display text-lg font-bold text-white leading-tight tabular-nums">
                    AES-256
                  </p>
                  <p className="text-sm text-slate-300 leading-tight mt-0.5">Encryption</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <FolderSearch className="w-6 h-6 text-sky-200/90 shrink-0" strokeWidth={1.6} />
                <div>
                  <p className="font-display text-lg font-bold text-white leading-tight">
                    AI Search
                  </p>
                  <p className="text-sm text-slate-300 leading-tight mt-0.5">Semantic</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <ShieldCheck className="w-6 h-6 text-sky-200/90 shrink-0" strokeWidth={1.6} />
                <div>
                  <p className="font-display text-lg font-bold text-white leading-tight tabular-nums">
                    SHA-256
                  </p>
                  <p className="text-sm text-slate-300 leading-tight mt-0.5">Verified</p>
                </div>
              </div>
            </div>
          </div>

          {/* Mobile / Tablet Preview of the uploaded starting page artwork */}
          <div className="lg:hidden mt-12 relative rounded-2xl overflow-hidden border border-white/10 bg-[#030656]">
            <img
              src="/assets/aistudio/image_fb6683a1.png"
              alt="CLOUDVAULT SM encrypted vault visual"
              referrerPolicy="no-referrer"
              className="w-full h-64 sm:h-80 object-cover object-[85%_45%]"
            />
          </div>
        </main>
      </div>

      {/* ------------------------------------------------------------ */}
      {/* TECHNOLOGY SECTION                                           */}
      {/* ------------------------------------------------------------ */}
      <section
        id="technology"
        className="w-full border-t border-white/10 bg-[#030738] py-20 md:py-24"
      >
        <div className="max-w-[1200px] mx-auto px-6 md:px-10">
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-sky-300">Core Architecture</p>
            <h2 className="mt-2 font-display text-3xl md:text-4xl font-bold tracking-tight text-white">
              Intelligent cloud storage built for privacy and speed
            </h2>
            <p className="mt-4 text-slate-300 leading-relaxed">
              Every file uploaded to CLOUDVAULT SM receives an integrity checksum, optional browser-side encryption, version preservation, and consent-gated AI indexing.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="rounded-xl border border-white/10 bg-[#070E4A]/70 p-6">
              <Lock className="w-6 h-6 text-sky-300" />
              <h3 className="mt-4 font-display text-lg font-semibold text-white">
                01. Zero-Key Encryption
              </h3>
              <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                Optional AES-256-GCM encryption runs directly in your browser using PBKDF2-SHA-256. Passphrases never touch the database.
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#070E4A]/70 p-6">
              <FolderSearch className="w-6 h-6 text-sky-300" />
              <h3 className="mt-4 font-display text-lg font-semibold text-white">
                02. Semantic AI Search
              </h3>
              <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                Ask for certificates, invoices, code, or project notes in natural language and rank results strictly inside your own vault.
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#070E4A]/70 p-6">
              <Share2 className="w-6 h-6 text-sky-300" />
              <h3 className="mt-4 font-display text-lg font-semibold text-white">
                03. Expiring Share Links
              </h3>
              <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                Generate 256-bit secret links hashed with SHA-256, add optional passwords, restrict downloads, and revoke access instantly.
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#070E4A]/70 p-6">
              <GitBranch className="w-6 h-6 text-sky-300" />
              <h3 className="mt-4 font-display text-lg font-semibold text-white">
                04. Version Control
              </h3>
              <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                Upload updated revisions without overwriting earlier work. Compare file sizes, timestamps, checksums, and restore anytime.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ */}
      {/* ABOUT & SECURITY SECTION                                     */}
      {/* ------------------------------------------------------------ */}
      <section
        id="about"
        className="w-full border-t border-white/10 bg-[#02052E] py-20 md:py-24"
      >
        <div className="max-w-[1200px] mx-auto px-6 md:px-10 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          <div>
            <p className="text-sm font-medium text-sky-300">About CLOUDVAULT SM</p>
            <h2 className="mt-2 font-display text-3xl md:text-4xl font-bold tracking-tight text-white">
              One workspace for students, developers, and teams
            </h2>
            <p className="mt-4 text-slate-300 leading-relaxed">
              Organize research papers, design exports, source files, invoices, and certificates inside nested folders with drag-and-drop uploads, previews, document summaries, and an AI assistant scoped strictly to your account.
            </p>
            <div className="mt-8 space-y-3 text-sm text-slate-200">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
                <span>Supported formats include PDF, DOCX, TXT, CSV, JSON, spreadsheets, presentations, images, audio, video, and archives.</span>
              </div>
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
                <span>Consent-first AI document summarization, classification, keyword extraction, and grounded Q&amp;A.</span>
              </div>
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
                <span>Light and dark themes with live storage analytics backed directly by your database records.</span>
              </div>
            </div>
            <button
              type="button"
              onClick={onSignIn}
              className="mt-8 inline-flex items-center gap-2 px-7 py-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
            >
              Open Your Vault
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div
            id="security"
            className="rounded-2xl border border-white/10 bg-[#070E4A]/65 p-8 space-y-6"
          >
            <div className="flex items-center gap-3">
              <ShieldCheck className="w-6 h-6 text-sky-300" />
              <h3 className="font-display text-xl font-semibold text-white">Security Model</h3>
            </div>
            <div className="divide-y divide-white/10 text-sm">
              <div className="py-3.5 flex items-center justify-between gap-4">
                <span className="text-slate-300">Client-Side Encryption</span>
                <span className="font-mono text-white tabular-nums">AES-256-GCM</span>
              </div>
              <div className="py-3.5 flex items-center justify-between gap-4">
                <span className="text-slate-300">Key Derivation</span>
                <span className="font-mono text-white tabular-nums">PBKDF2 · 100k</span>
              </div>
              <div className="py-3.5 flex items-center justify-between gap-4">
                <span className="text-slate-300">Integrity Verification</span>
                <span className="font-mono text-white tabular-nums">SHA-256</span>
              </div>
              <div className="py-3.5 flex items-center justify-between gap-4">
                <span className="text-slate-300">Share Link Storage</span>
                <span className="font-mono text-white">Hashed Tokens</span>
              </div>
              <div className="py-3.5 flex items-center justify-between gap-4">
                <span className="text-slate-300">Tenant Isolation</span>
                <span className="font-mono text-white">Strict Owner Rules</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ */}
      {/* CONTACT SECTION                                              */}
      {/* ------------------------------------------------------------ */}
      <section
        id="contact"
        className="w-full border-t border-white/10 bg-[#030738] py-20"
      >
        <div className="max-w-[1200px] mx-auto px-6 md:px-10 grid grid-cols-1 lg:grid-cols-2 gap-12">
          <div>
            <p className="text-sm font-medium text-sky-300">Get in Touch</p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-white">
              Ready to modernize how you store and search files?
            </h2>
            <p className="mt-4 text-slate-300 leading-relaxed max-w-md">
              Launch your private CLOUDVAULT SM workspace in seconds with Google sign-in, or send us a question about institutional deployments and security rules.
            </p>
            <div className="mt-6 flex items-center gap-2.5 text-sm text-slate-200">
              <Mail className="w-4 h-4 text-sky-300" />
              <span>security@cloudvault-sm.app</span>
            </div>
          </div>

          <form
            onSubmit={handleContactSubmit}
            className="rounded-2xl border border-white/10 bg-[#070E4A]/65 p-6 md:p-8 space-y-4"
          >
            {/* Hidden honeypot input for bot/spam filtering */}
            <div className="hidden" aria-hidden="true">
              <label htmlFor="contact-website">Leave this blank</label>
              <input
                id="contact-website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={contactWebsite}
                onChange={(e) => setContactWebsite(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="contact-email" className="block text-xs font-medium text-slate-300 mb-1.5">
                Work or student email
              </label>
              <input
                id="contact-email"
                type="email"
                required
                maxLength={254}
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="you@organization.com"
                className="w-full rounded-lg border border-white/15 bg-[#02052E] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
            </div>
            <div>
              <label htmlFor="contact-message" className="block text-xs font-medium text-slate-300 mb-1.5">
                How can we help?
              </label>
              <textarea
                id="contact-message"
                rows={4}
                required
                maxLength={1500}
                value={contactMessage}
                onChange={(e) => setContactMessage(e.target.value)}
                placeholder="Tell us about your team size or storage needs..."
                className="w-full rounded-lg border border-white/15 bg-[#02052E] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400 resize-none"
              />
            </div>
            {contactError && <p className="text-xs text-rose-300">{contactError}</p>}
            {contactSent && (
              <p className="text-xs text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                Message noted. Sign in above to start using CLOUDVAULT SM right away.
              </p>
            )}
            <button
              type="submit"
              disabled={contactCooldown}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-gradient-to-r from-[#2D7BFF] to-[#3B82F6] hover:from-[#3B87FF] hover:to-[#60A5FA] text-white font-semibold text-sm transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <Send className="w-4 h-4" />
              {contactCooldown ? 'Message Sent' : 'Send Message'}
            </button>
          </form>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-white/10 bg-[#010136] py-8">
        <div className="max-w-[1200px] mx-auto px-6 md:px-10 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <div className="flex items-center gap-3">
            <BrandLogo tone="light" showWordmark={true} />
            <span aria-hidden="true">·</span>
            <span>Store Smarter. Search Faster. Share Securely.</span>
          </div>
          <p>© {new Date().getFullYear()} CLOUDVAULT SM. All rights reserved.</p>
        </div>
      </footer>

      {/* Interactive Product Walkthrough Modal (opened by "Watch" button) */}
      {watchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="watch-modal-title"
          onClick={() => setWatchOpen(false)}
        >
          <div
            className="cv-animate-in max-w-2xl w-full rounded-2xl border border-white/15 bg-[#060C44] overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <FileText className="w-5 h-5 text-sky-300" />
                <h2 id="watch-modal-title" className="font-display font-semibold text-white">
                  Inside CLOUDVAULT SM
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setWatchOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
                aria-label="Close walkthrough"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative bg-[#020144]">
              <img
                src="/assets/aistudio/image_fb6683a1.png"
                alt="CLOUDVAULT SM platform preview"
                referrerPolicy="no-referrer"
                className="w-full h-56 sm:h-72 object-cover object-right opacity-90"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#060C44] via-[#060C44]/40 to-transparent" />
              <div className="absolute bottom-4 left-6 right-6">
                <p className="font-display text-xl font-bold text-white">
                  Store, encrypt, analyze, and share from one private workspace.
                </p>
              </div>
            </div>

            <div className="p-6 grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
              <div className="rounded-xl border border-white/10 bg-[#0A1354] p-4">
                <p className="font-semibold text-white">1. Upload &amp; Lock</p>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Drag files in with instant SHA-256 verification and optional AES-256-GCM passphrase encryption.
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-[#0A1354] p-4">
                <p className="font-semibold text-white">2. Ask &amp; Search</p>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Summarize PDFs, extract keywords, and locate documents using natural language queries.
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-[#0A1354] p-4">
                <p className="font-semibold text-white">3. Share Securely</p>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Create expiring, password-protected links with full revocation and version history.
                </p>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-white/10 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setWatchOpen(false)}
                className="px-4 py-2 rounded-lg text-sm text-slate-300 hover:text-white cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setWatchOpen(false);
                  onSignIn();
                }}
                className="px-5 py-2 rounded-lg bg-gradient-to-r from-[#2D7BFF] to-[#3B82F6] text-white text-sm font-semibold hover:brightness-110 transition cursor-pointer"
              >
                Create Free Vault
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

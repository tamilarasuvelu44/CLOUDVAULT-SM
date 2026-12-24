interface BrandLogoProps {
  className?: string;
  showWordmark?: boolean;
  tone?: 'light' | 'dark' | 'auto';
  size?: 'sm' | 'md' | 'lg';
}

export function BrandLogo({
  className = '',
  showWordmark = true,
  tone = 'auto',
  size = 'md',
}: BrandLogoProps) {
  const textClass =
    tone === 'light'
      ? 'text-white'
      : tone === 'dark'
        ? 'text-slate-900'
        : 'text-slate-900 dark:text-white';

  const badgeSize =
    size === 'sm' ? 'w-8 h-8 rounded-lg' : size === 'lg' ? 'w-12 h-12 rounded-xl' : 'w-9 h-9 rounded-xl';

  const textSize = size === 'sm' ? 'text-[15px]' : size === 'lg' ? 'text-xl' : 'text-[17px]';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0 ${className}`}>
      <span
        className={`${badgeSize} overflow-hidden bg-black ring-1 ring-sky-400/30 shadow-[0_0_14px_rgba(56,189,248,0.22)] shrink-0 inline-flex items-center justify-center`}
      >
        <img
          src="/assets/aistudio/image_f601e179.png"
          alt="CLOUDVAULT SM logo"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-[50%_26%] scale-[1.28] select-none"
        />
      </span>
      {showWordmark && (
        <span className={`font-display font-bold tracking-tight leading-none ${textSize} ${textClass}`}>
          CLOUDVAULT <span className="text-sky-400">SM</span>
        </span>
      )}
    </span>
  );
}

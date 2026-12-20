interface BrandLogoProps {
  compact?: boolean;
}

export function BrandLogo({ compact = false }: BrandLogoProps) {
  return (
    <div className="flex items-center gap-2.5 shrink-0 select-none">
      <svg
        width="28"
        height="28"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="32" height="32" rx="8" className="fill-[#0F172A] dark:fill-[#1E293B]" />
        <path d="M16 6.5L25.5 11.75L16 17L6.5 11.75L16 6.5Z" fill="#FFFFFF" />
        <path
          d="M6.5 16L16 21.25L25.5 16"
          stroke="#5B7CFA"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M6.5 20.4L16 25.6L25.5 20.4"
          stroke="#94A3B8"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {!compact && (
        <span className="font-display text-[15px] font-bold tracking-tight text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap">
          CLOUDVAULT SM
        </span>
      )}
    </div>
  );
}

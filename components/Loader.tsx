import { SkeletonBlock } from "@/components/Skeleton";

export function Loader({ size = 18, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`animate-spin text-accent ${className}`}
      role="status"
      aria-label="Loading"
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" opacity="0.18" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/** Content loading: a skeleton shimmer shaped like text (see Skeleton.tsx). */
export function LoadingState({ label = "Loading", lines = 5 }: { label?: string; lines?: number }) {
  return <SkeletonBlock label={label} lines={lines} />;
}

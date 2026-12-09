import { forwardRef } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "md" | "lg";
  children: ReactNode;
}

const variants = {
  primary: [
    "bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] active:bg-[var(--accent-primary-active)]",
    "text-[var(--accent-primary-ink)] font-semibold",
    "border border-transparent",
  ].join(" "),
  secondary: [
    "text-stone-100 font-medium",
    "bg-surface-2 hover:bg-surface-3 active:bg-surface-4",
    "border border-surface-border",
  ].join(" "),
  ghost: [
    "bg-transparent hover:bg-surface-2 active:bg-surface-3",
    "text-stone-200 hover:text-white font-medium",
    "border border-transparent",
  ].join(" "),
  danger: [
    "text-white font-semibold",
    "bg-rose-700 hover:bg-rose-600 active:bg-rose-800",
    "border border-rose-500/40",
  ].join(" "),
};

const sizes = {
  md: "px-4 py-3 text-base",
  lg: "px-6 py-4 text-lg",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "primary",
    size = "md",
    className = "",
    children,
    ...props
  },
  ref
) {
  return (
    <button
      ref={ref}
      className={`
        min-h-touch min-w-touch
        rounded-xl
        transition-colors duration-150
        focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0
        disabled:opacity-50 disabled:cursor-not-allowed
        ${variants[variant]}
        ${sizes[size]}
        ${className}
      `}
      {...props}
    >
      {children}
    </button>
  );
});

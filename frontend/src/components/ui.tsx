import { useState, type InputHTMLAttributes, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { SeverityLevel } from "../types";

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <Link to="/" className="logo">
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
        <rect width="32" height="32" rx="9" fill="#ff4d3d" />
        <path d="M16 5c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-4 3-6 .5 2 1.5 2.5 2.5 2.5C15 11 14.5 8 16 5z" fill="#fff" />
      </svg>
      <span>Agni-Rakshak</span>
    </Link>
  );
}

export function Spinner({ full }: { full?: boolean }) {
  return (
    <div className={full ? "spinner-full" : undefined}>
      <div className="spinner" />
    </div>
  );
}

export function SeverityBadge({ level, score }: { level: SeverityLevel; score: number }) {
  return (
    <span
      className={`severity-badge severity-${level.toLowerCase()}`}
      aria-label={`Severity ${level}, score ${score.toFixed(1)}`}
      title={`Severity score ${score.toFixed(1)}`}
    >
      {level}<small>{score.toFixed(1)}</small>
    </span>
  );
}

export function Field({ label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="field">
      <input {...rest} placeholder=" " />
      <span>{label}</span>
    </label>
  );
}

export function PasswordField({ label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const [show, setShow] = useState(false);
  return (
    <label className="field">
      <input {...rest} type={show ? "text" : "password"} placeholder=" " />
      <span>{label}</span>
      <button type="button" className="eye" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 12s3.500-7 10-7 10 7 10 7-3.500 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
          {show && <path d="M3 3l18 18" />}
        </svg>
      </button>
    </label>
  );
}

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle: ReactNode; children: ReactNode }) {
  return (
    <div className="auth">
      <div className="auth-left">
        <div className="auth-box">
          <div className="auth-badge"><Logo size={36} /></div>
          <h1>{title}</h1>
          <p className="auth-sub">{subtitle}</p>
          {children}
        </div>
      </div>
      <div className="auth-right" aria-hidden>
        {Array.from({ length: 12 }).map((_, i) => (
          <svg key={i} viewBox="0 0 100 100" preserveAspectRatio="none">
            <path d="M0 100 C 55 95, 98 55, 100 0 L100 100 Z" />
          </svg>
        ))}
      </div>
    </div>
  );
}

export function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.500c3.500 0 6.600 1.200 9.100 3.600l6.800-6.800C35.800 2.400 30.300 0 24 0 14.600 0 6.500 5.400 2.600 13.200l7.900 6.100C12.400 13.600 17.700 9.500 24 9.500z" />
      <path fill="#4285F4" d="M46.500 24.500c0-1.600-.1-3.100-.4-4.500H24v9h12.700c-.6 3-2.300 5.500-4.800 7.200l7.500 5.800c4.400-4.100 7.100-10.100 7.100-17.500z" />
      <path fill="#FBBC05" d="M10.500 28.700A14.500 14.500 0 0 1 9.500 24c0-1.600.3-3.200.8-4.700l-7.900-6.100A24 24 0 0 0 0 24c0 3.900.9 7.500 2.600 10.800l7.900-6.100z" />
      <path fill="#34A853" d="M24 48c6.500 0 11.900-2.100 15.900-5.800l-7.500-5.800c-2.100 1.400-4.800 2.300-8.400 2.300-6.300 0-11.600-4.100-13.500-9.800l-7.900 6.100C6.500 42.600 14.600 48 24 48z" />
    </svg>
  );
}

export function clerkError(e: unknown): string {
  const err = e as { errors?: { longMessage?: string; message: string }[]; message?: string };
  return err?.errors?.[0]?.longMessage ?? err?.errors?.[0]?.message ?? err?.message ?? "Something went wrong. Please try again.";
}

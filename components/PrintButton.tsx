"use client";

export default function PrintButton({ className }: { className?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={className ?? "rounded-md bg-primary px-4 py-2 text-sm font-semibold text-dark-100 print:hidden"}>
      Print or save as PDF
    </button>
  );
}

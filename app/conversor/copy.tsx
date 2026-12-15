"use client";
import { useState } from "react";

/** Botão "Copiar" do link convertido */
export default function Copy({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" className="sm" onClick={async () => {
      await navigator.clipboard.writeText(text).catch(() => {});
      setOk(true); setTimeout(() => setOk(false), 1500);
    }}>{ok ? "Copiado ✓" : "Copiar"}</button>
  );
}

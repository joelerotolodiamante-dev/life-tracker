import { useState, type FormEvent } from "react";
import { Activity, ArrowRight, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { authClient } from "../lib/auth-client";

type Props = { onAuthenticated: () => void };

export default function AuthScreen({ onAuthenticated }: Props) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      if (mode === "signup") {
        const result = await authClient.signUp.email({ name: name.trim(), email: email.trim(), password });
        if (result.error) throw new Error(result.error.message || "Registrazione non riuscita.");
      } else {
        const result = await authClient.signIn.email({ email: email.trim(), password });
        if (result.error) throw new Error(result.error.message || "Email o password non corretti.");
      }
      onAuthenticated();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Non è stato possibile completare l'accesso.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-page">
    <div className="auth-visual" aria-hidden="true">
      <div className="auth-visual-top"><span className="brand-symbol"><Activity size={20} /></span><span>LIFE TRACKER</span></div>
      <div className="auth-quote"><span className="eyebrow">IL TEMPO È TUO</span><h2>Vivi con<br /><em>intenzione.</em></h2><p>Uno spazio per vedere con chiarezza dove va il tuo tempo e come stai crescendo.</p></div>
      <div className="auth-visual-foot"><span className="visual-line" /> PRESENZA · EQUILIBRIO · PROGRESSO</div>
    </div>
    <div className="auth-panel">
      <div className="auth-form-wrap">
        <div className="mobile-brand"><span className="brand-symbol"><Activity size={18} /></span> LIFE TRACKER</div>
        <span className="eyebrow">IL TUO SPAZIO PERSONALE</span>
        <h1>{mode === "signin" ? "Bentornato." : "Comincia da te."}</h1>
        <p className="auth-subtitle">{mode === "signin" ? "Accedi e ritrova il filo della tua giornata." : "Crea il tuo spazio privato, un giorno alla volta."}</p>
        <form className="auth-form" onSubmit={submit}>
          {mode === "signup" && <label>Nome completo<input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} placeholder="Il tuo nome" /></label>}
          <label>Email<input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="nome@esempio.it" /></label>
          <label>Password<div className="password-field"><input type={showPassword ? "text" : "password"} autoComplete={mode === "signin" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={12} maxLength={128} placeholder={mode === "signup" ? "Almeno 12 caratteri" : "La tua password"} /><button className="icon-button password-toggle" type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Nascondi password" : "Mostra password"}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></label>
          {message && <p className="form-error" role="alert">{message}</p>}
          <button className="primary-button auth-submit" type="submit" disabled={busy}>{busy ? "Attendi…" : mode === "signin" ? "Accedi" : "Crea account"}<ArrowRight size={16} /></button>
        </form>
        <p className="auth-switch">{mode === "signin" ? "Non hai ancora un account?" : "Hai già un account?"} <button type="button" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setMessage(""); }}>{mode === "signin" ? "Crea account" : "Accedi"}</button></p>
        <div className="privacy-note"><ShieldCheck size={15} /><span>I tuoi dati sono privati e accessibili solo dal tuo account.</span></div>
      </div>
    </div>
  </main>;
}

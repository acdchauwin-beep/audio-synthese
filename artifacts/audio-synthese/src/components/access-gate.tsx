import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { KeyRound } from 'lucide-react';
import { AUTH_REQUIRED_EVENT, checkCredentials, hasCredentials, storeGeminiKey } from '@/lib/api';
import { DEFAULT_MODEL, getModel, setModel } from '@/lib/gemini';

export function AccessGate({ children }: { children: ReactNode }) {
  const [unlocked, setUnlocked] = useState(hasCredentials);
  const [value, setValue] = useState('');
  const [model, setModelValue] = useState(getModel);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const lock = () => {
      setUnlocked(false);
      setError('');
    };
    window.addEventListener(AUTH_REQUIRED_EVENT, lock);
    return () => window.removeEventListener(AUTH_REQUIRED_EVENT, lock);
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed || checking) return;
    setChecking(true);
    setError('');
    setModel(model);
    const check = await checkCredentials(trimmed);
    setChecking(false);
    if (check.ok) {
      storeGeminiKey(trimmed);
      setValue('');
      setUnlocked(true);
    } else {
      setError(check.message);
    }
  };

  if (unlocked) return <>{children}</>;

  return (
    <main className="gate-page">
      <form className="panel gate-card" onSubmit={(event) => void submit(event)} data-testid="form-access">
        <KeyRound size={26} />
        <h1 className="panel-title">Votre clé Gemini</h1>
        <p className="panel-subtitle">
          Les analyses utilisent votre clé Gemini personnelle (et son quota). Créez-la gratuitement sur Google AI Studio (aistudio.google.com/apikey).
          Elle reste enregistrée sur cet appareil et n’est envoyée qu’à Google, pour vos propres analyses.
        </p>
        <input
          className="rec-title-input"
          type="password"
          autoComplete="off"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Clé Gemini (commence souvent par AIza…)"
          data-testid="input-access-code"
        />
        <details>
          <summary className="panel-subtitle">Réglages avancés</summary>
          <label className="rec-template">
            <span>Modèle Gemini utilisé</span>
            <input className="rec-title-input" type="text" value={model} onChange={(event) => setModelValue(event.target.value)} placeholder={DEFAULT_MODEL} />
          </label>
        </details>
        {error && <div className="error-box" role="alert"><span>{error}</span></div>}
        <button className="primary-button" type="submit" disabled={!value.trim() || checking} data-testid="button-access-submit">
          {checking ? 'Vérification…' : 'Entrer'}
        </button>
      </form>
    </main>
  );
}

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { spDay } from "@/lib/achado";
import { getSettings } from "@/lib/settings";
import { choiceFor, clearThemeCache, dayTheme, loadCfg, saveCfg, themeLabel, WEEKDAYS } from "@/lib/day-theme";

/** Valores aceitos: "auto", "off" ou uma categoria com palavras-chave de coleta */
async function valid(choice: string): Promise<boolean> {
  if (choice === "auto" || choice === "off") return true;
  return Object.keys((await getSettings()).nicheKeywords).includes(choice);
}

/** Troca só o tema de hoje ("plan" = volta ao plano da semana) */
async function saveToday(form: FormData) {
  "use server";
  const choice = String(form.get("choice") || "plan");
  if (choice !== "plan" && !(await valid(choice))) redirect("/fila?erro=tema");
  const cfg = await loadCfg(), day = spDay(new Date());
  const history = { ...cfg.history }; delete history[day]; // o automático escolhe de novo, se for o caso
  await saveCfg({ ...cfg, history, today: choice === "plan" ? null : { day, choice } });
  clearThemeCache();
  revalidatePath("/fila");
  redirect("/fila");
}

async function saveWeek(form: FormData) {
  "use server";
  const week = WEEKDAYS.map((_, i) => String(form.get(`d${i}`) || "auto"));
  for (const w of week) if (!(await valid(w))) redirect("/fila?erro=tema");
  const cfg = await loadCfg(), day = spDay(new Date());
  const history = { ...cfg.history };
  if (!cfg.today || cfg.today.day !== day) delete history[day]; // hoje segue o plano novo
  await saveCfg({ ...cfg, week, history });
  clearThemeCache();
  revalidatePath("/fila");
  redirect("/fila");
}

const NAME: Record<string, string> = { auto: "automático", off: "sem tema" };

export default async function ThemeCard({ themeCount }: { themeCount: number }) {
  const [theme, cfg, settings] = await Promise.all([dayTheme(), loadCfg(), getSettings()]);
  const day = spDay(new Date());
  const cats = Object.keys(settings.nicheKeywords).sort((a, b) => themeLabel(a).localeCompare(themeLabel(b), "pt-BR"));
  const opt = (c: string) => <option key={c} value={c}>{themeLabel(c)}</option>;
  const changedToday = cfg.today?.day === day;
  const source = changedToday ? "trocado só hoje" : choiceFor(cfg, day) === "auto" ? "escolha automática" : "plano da semana";
  const todayWd = new Date(`${day}T12:00:00Z`).getUTCDay();

  return (
    <div className="card" style={{ display: "grid", gap: 10, marginBottom: 14 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div>
          <b>Tema de hoje: {theme.cat ? themeLabel(theme.cat) : "sem tema"}</b>
          <span className="mut"> · {source}{theme.cat ? ` · ${themeCount} na fila` : ""}</span>
        </div>
        <form action={saveToday} className="row">
          <select name="choice" defaultValue={changedToday ? cfg.today!.choice : "plan"} aria-label="Tema de hoje">
            <option value="plan">seguir o plano ({NAME[cfg.week[todayWd]] ?? themeLabel(cfg.week[todayWd])})</option>
            <option value="auto">automático</option>
            <option value="off">sem tema hoje</option>
            {cats.map(opt)}
          </select>
          <button className="sm">Trocar só hoje</button>
        </form>
      </div>
      <div className="mut">
        Os produtos do tema ficam com cerca de metade dos posts do dia, alternando com os outros (nunca dois seguidos).
        A coleta busca mais coisas do tema sem fazer buscas a mais. Sem produto do tema na fila, segue normal.
        {theme.cat && themeCount < 5 && <> <b>Pouco estoque do tema agora</b>: a coleta vai trazendo nas próximas horas.</>}
      </div>
      <details>
        <summary style={{ cursor: "pointer" }}>Plano da semana</summary>
        <form action={saveWeek} style={{ display: "grid", gap: 8, marginTop: 10 }}>
          <div className="mut">Automático escolhe a categoria que o grupo mais clica e que tem estoque na fila, sem repetir a dos últimos 2 dias.</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 8 }}>
            {WEEKDAYS.map((w, i) => (
              <label key={w} style={{ display: "grid", gap: 4 }}>
                <span>{w}{i === todayWd ? " (hoje)" : ""}</span>
                <select name={`d${i}`} defaultValue={cfg.week[i]}>
                  <option value="auto">automático</option>
                  <option value="off">sem tema</option>
                  {[...new Set([...cats, ...(cfg.week[i] !== "auto" && cfg.week[i] !== "off" ? [cfg.week[i]] : [])])].map(opt)}
                </select>
              </label>
            ))}
          </div>
          <div><button className="primary sm">Salvar plano</button></div>
        </form>
      </details>
    </div>
  );
}

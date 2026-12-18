import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { spDay } from "@/lib/achado";
import { getSettings } from "@/lib/settings";
import { clearThemeCache, dayTheme, loadCfg, saveCfg, themeLabel, validChoice, weekdayOf, WEEKDAYS } from "@/lib/day-theme";

/** Valores aceitos: "auto" (todas as categorias) ou uma categoria com palavras-chave de coleta */
async function valid(choice: string): Promise<boolean> {
  if (choice === "auto") return true;
  return Object.keys((await getSettings()).nicheKeywords).includes(choice);
}

/** Troca só o tema de hoje ("plan" = volta ao plano da semana) */
async function saveToday(form: FormData) {
  "use server";
  const choice = String(form.get("choice") || "plan");
  if (choice !== "plan" && !(await valid(choice))) redirect("/fila?erro=tema");
  const cfg = await loadCfg(), day = spDay(new Date());
  await saveCfg({ ...cfg, today: choice === "plan" ? null : { day, choice } });
  clearThemeCache();
  revalidatePath("/fila");
  redirect("/fila");
}

async function saveWeek(form: FormData) {
  "use server";
  // categoria que saiu da lista de palavras-chave vira "automático" (não trava o formulário)
  const cats = Object.keys((await getSettings()).nicheKeywords);
  const week = WEEKDAYS.map((_, i) => validChoice(String(form.get(`d${i}`) || "auto"), cats));
  await saveCfg({ ...(await loadCfg()), week });
  clearThemeCache();
  revalidatePath("/fila");
  redirect("/fila");
}

const AUTO = "Automático (todas as categorias)";
const nameOf = (c: string) => (c === "auto" ? "automático" : themeLabel(c));

export default async function ThemeCard({ themeCount }: { themeCount: number }) {
  const [theme, cfg, settings] = await Promise.all([dayTheme(), loadCfg(), getSettings()]);
  const day = spDay(new Date());
  const cats = Object.keys(settings.nicheKeywords).sort((a, b) => themeLabel(a).localeCompare(themeLabel(b), "pt-BR"));
  const opt = (c: string) => <option key={c} value={c}>{themeLabel(c)}</option>;
  const week = cfg.week.map((w) => validChoice(w, cats)); // dia com categoria que saiu da lista aparece como automático
  const changedToday = cfg.today?.day === day;
  const todayWd = weekdayOf(day);
  const source = changedToday ? "trocado só hoje" : "plano da semana";

  return (
    <div className="card" style={{ display: "grid", gap: 10, marginBottom: 14 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div>
          <b>Tema de hoje: {theme.cat ? themeLabel(theme.cat) : "Automático — mistura todas as categorias"}</b>
          <span className="mut"> · {source}{theme.cat ? ` · ${themeCount} na fila` : ""}</span>
        </div>
        <form action={saveToday} className="row">
          <select name="choice" defaultValue={changedToday ? validChoice(cfg.today!.choice, cats) : "plan"} aria-label="Tema de hoje">
            <option value="plan">seguir o plano ({nameOf(week[todayWd])})</option>
            <option value="auto">{AUTO}</option>
            {cats.map(opt)}
          </select>
          <button className="sm">Trocar só hoje</button>
        </form>
      </div>
      <div className="mut">
        {theme.cat ? <>
          Os produtos do tema ficam com cerca de metade dos posts do dia, alternando com os outros (nunca dois seguidos),
          e continuam na frente no horário de pico. A coleta busca mais coisas do tema sem fazer buscas a mais.
          Sem produto do tema na fila, segue normal.
          {themeCount < 5 && <> <b>Pouco estoque do tema agora</b>: a coleta vai trazendo nas próximas horas.</>}
        </> : <>
          Sem tema: os posts misturam todas as categorias e a coleta segue normal. Escolha uma categoria para dar destaque a ela
          (cerca de metade dos posts).
        </>}
      </div>
      <details>
        <summary style={{ cursor: "pointer" }}>Plano da semana</summary>
        <form action={saveWeek} style={{ display: "grid", gap: 8, marginTop: 10 }}>
          <div className="mut">Automático mistura todas as categorias, sem destaque. Escolha uma categoria nos dias em que quiser tema.</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 8 }}>
            {WEEKDAYS.map((w, i) => (
              <label key={w} style={{ display: "grid", gap: 4 }}>
                <span>{w}{i === todayWd ? " (hoje)" : ""}</span>
                <select name={`d${i}`} defaultValue={week[i]}>
                  <option value="auto">{AUTO}</option>
                  {cats.map(opt)}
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

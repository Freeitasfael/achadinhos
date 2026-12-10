/** Datas fortes de venda no Brasil (fixas e móveis) para o calendário */
export interface BigDate { md: string; name: string }

function easter(y: number): Date {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(y, month - 1, day));
}
const md = (d: Date) => `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 864e5);
/** n-ésimo dia da semana (0=domingo) do mês */
function nthWeekday(y: number, month: number, weekday: number, n: number) {
  const first = new Date(Date.UTC(y, month - 1, 1));
  return addDays(first, ((weekday - first.getUTCDay() + 7) % 7) + (n - 1) * 7);
}

export function bigDates(y: number): BigDate[] {
  const e = easter(y);
  // Black Friday: sexta depois da 4ª quinta-feira de novembro
  const bf = addDays(nthWeekday(y, 11, 4, 4), 1);
  const list: BigDate[] = [
    { md: md(addDays(e, -47)), name: "Carnaval" },
    { md: "03-15", name: "Dia do Consumidor" },
    { md: md(e), name: "Páscoa" },
    { md: md(nthWeekday(y, 5, 0, 2)), name: "Dia das Mães" },
    { md: "06-12", name: "Dia dos Namorados" },
    { md: md(nthWeekday(y, 8, 0, 2)), name: "Dia dos Pais" },
    { md: "10-12", name: "Dia das Crianças" },
    { md: md(bf), name: "Black Friday" },
    { md: md(addDays(bf, 3)), name: "Cyber Monday" },
    { md: "12-25", name: "Natal" },
    { md: "12-31", name: "Réveillon" },
  ];
  // datas duplas (1.1 … 12.12): dias de promoção grande na Shopee e no ML
  for (let m = 1; m <= 12; m++) {
    const k = `${String(m).padStart(2, "0")}-${String(m).padStart(2, "0")}`;
    if (!list.some((x) => x.md === k)) list.push({ md: k, name: `${m}.${m} — dia de ofertas` });
  }
  return list;
}

import { beneficiaryOf, type Expense } from "./calc";
import type { PersonId, Section } from "./config";
import type { MonthKey } from "./periods";

/**
 * Datos de los quesitos de la sección «Gráficos».
 *  - Por persona: su parte de cada gasto (lo que le toca tras el reparto).
 *  - Pareja: solo los gastos comunes (el ocio individual no cuenta).
 * El ocio se divide por concepto («Cine», «Cena japonés»…).
 */

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Parte de un gasto que le corresponde a una persona. */
export function shareOf(e: Expense, p: PersonId): number {
  const share1 = (e.importe * e.porcentaje1) / 100;
  return p === 1 ? share1 : e.importe - share1;
}

export type SliceGroup = "fijos" | "comida" | "ocio";

export type PieSlice = {
  key: string;
  label: string;
  value: number;
  group: SliceGroup;
  /** Número de gastos que forman la porción. */
  count: number;
};

export type PieData = { total: number; slices: PieSlice[]; ocioTotal: number };

/** Como máximo 4 porciones de ocio; el resto se agrupa en «Otro ocio» para que el quesito se lea. */
export const MAX_OCIO_SLICES = 4;

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

export function pieFor(all: Expense[], month: MonthKey, who: PersonId | "pareja"): PieData {
  const valueOf = (e: Expense) => (who === "pareja" ? e.importe : shareOf(e, who));
  const list = all
    .filter((e) => e.fecha.startsWith(month))
    .filter((e) => (who === "pareja" ? beneficiaryOf(e) === "pareja" : shareOf(e, who) > 0.004));

  const fijos = { value: 0, count: 0 };
  const comida = { value: 0, count: 0 };
  const ocio = new Map<string, { label: string; value: number; count: number }>();

  for (const e of list) {
    const v = valueOf(e);
    if (e.seccion === "fijos") {
      fijos.value += v;
      fijos.count++;
    } else if (e.seccion === "comida") {
      comida.value += v;
      comida.count++;
    } else {
      // «Cine», «cine » y «CINE» son el mismo concepto; se muestra como se escribió la primera vez.
      const k = normalize(e.concepto);
      const name = e.concepto.trim();
      const row = ocio.get(k) ?? { label: name.charAt(0).toUpperCase() + name.slice(1), value: 0, count: 0 };
      row.value += v;
      row.count++;
      ocio.set(k, row);
    }
  }

  const slices: PieSlice[] = [];
  if (fijos.value > 0) slices.push({ key: "fijos", label: "Gastos fijos", value: round2(fijos.value), group: "fijos", count: fijos.count });
  if (comida.value > 0) slices.push({ key: "comida", label: "Comida", value: round2(comida.value), group: "comida", count: comida.count });

  const ocioRows = [...ocio.entries()]
    .map(([k, r]) => ({ key: `ocio:${k}`, label: r.label, value: round2(r.value), group: "ocio" as const, count: r.count }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value);
  if (ocioRows.length > MAX_OCIO_SLICES) {
    const rest = ocioRows.slice(MAX_OCIO_SLICES);
    slices.push(...ocioRows.slice(0, MAX_OCIO_SLICES), {
      key: "ocio:otros",
      label: `Otro ocio (${rest.length === 1 ? "1 plan" : `${rest.length} planes`})`,
      value: round2(rest.reduce((a, r) => a + r.value, 0)),
      group: "ocio",
      count: rest.reduce((a, r) => a + r.count, 0),
    });
  } else {
    slices.push(...ocioRows);
  }

  return {
    total: round2(slices.reduce((a, s) => a + s.value, 0)),
    ocioTotal: round2(slices.filter((s) => s.group === "ocio").reduce((a, s) => a + s.value, 0)),
    slices,
  };
}

// ---------- Desglose de lo que ha pagado una persona ----------

export type PaidItem = { id: number; fecha: string; concepto: string; importe: number };
export type PaidGroup = {
  total: number;
  count: number;
  items: PaidItem[];
  /** Solo en «para la pareja»: lo que le toca a quien pagó y lo que adelantó por la otra persona. */
  selfShare?: number;
  otherShare?: number;
};
export type PaidBreakdown = {
  total: number;
  /** Pagado por esta persona para ella misma. */
  self: PaidGroup;
  /** Pagado por esta persona para la otra persona (queda como deuda de la otra). */
  other: PaidGroup;
  /** Pagado por esta persona para los dos (se reparte). */
  couple: PaidGroup;
};

/** Qué ha pagado una persona en un mes y para quién era cada gasto. */
export function paidBreakdown(all: Expense[], month: MonthKey, who: PersonId): PaidBreakdown {
  const paid = all.filter((e) => e.fecha.startsWith(month) && e.pagadoPor === who);
  const empty = (): PaidGroup => ({ total: 0, count: 0, items: [] });
  const out: PaidBreakdown = { total: 0, self: empty(), other: empty(), couple: empty() };
  out.couple.selfShare = 0;
  out.couple.otherShare = 0;
  const otherId: PersonId = who === 1 ? 2 : 1;
  for (const e of paid) {
    const b = beneficiaryOf(e);
    const g = b === "pareja" ? out.couple : b === who ? out.self : out.other;
    g.total += e.importe;
    g.count++;
    g.items.push({ id: e.id, fecha: e.fecha, concepto: e.concepto.trim(), importe: e.importe });
    if (g === out.couple) {
      out.couple.selfShare! += shareOf(e, who);
      out.couple.otherShare! += shareOf(e, otherId);
    }
    out.total += e.importe;
  }
  for (const g of [out.self, out.other, out.couple]) {
    g.total = round2(g.total);
    g.items.sort((a, b) => b.importe - a.importe || a.fecha.localeCompare(b.fecha));
  }
  out.total = round2(out.total);
  if (out.couple.selfShare !== undefined) {
    out.couple.selfShare = round2(out.couple.selfShare);
    out.couple.otherShare = round2(out.couple.otherShare ?? 0);
  }
  return out;
}

// ---------- Desglose por apartado (fijos, compra, ocio) ----------

export type SectionItem = {
  id: number;
  fecha: string;
  concepto: string;
  /** Lo que cuenta en esta vista: la parte de la persona, o el importe completo en «En pareja». */
  valor: number;
  /** Importe total del gasto, si este vista solo cuenta una parte. */
  importe: number;
};
export type SectionGroup = { section: Section; total: number; count: number; items: SectionItem[] };

/** Los gastos del mes de cada apartado, con los mismos criterios que el quesito. */
export function sectionBreakdown(all: Expense[], month: MonthKey, who: PersonId | "pareja"): SectionGroup[] {
  const valueOf = (e: Expense) => (who === "pareja" ? e.importe : shareOf(e, who));
  const list = all
    .filter((e) => e.fecha.startsWith(month))
    .filter((e) => (who === "pareja" ? beneficiaryOf(e) === "pareja" : shareOf(e, who) > 0.004));
  return (["fijos", "comida", "ocio"] as const).map((section) => {
    const items = list
      .filter((e) => e.seccion === section)
      .map((e) => ({ id: e.id, fecha: e.fecha, concepto: e.concepto.trim(), valor: round2(valueOf(e)), importe: e.importe }))
      .sort((a, b) => b.valor - a.valor || a.fecha.localeCompare(b.fecha));
    return { section, total: round2(items.reduce((a, i) => a + i.valor, 0)), count: items.length, items };
  });
}
